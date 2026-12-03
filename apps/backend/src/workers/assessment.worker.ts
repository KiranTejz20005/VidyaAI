import { Worker, Job, UnrecoverableError } from 'bullmq';
import { getBullRedisClient } from '../config/redis';
import {
  ASSESSMENT_QUEUE_NAME,
  BULK_ITEM_STATUS,
  BULK_JOB_STATUS,
  evaluationKey,
  type AssessmentJobData,
  type BulkAssessmentCoordinatorData,
  type BulkAssessmentSubmissionData,
} from '../queues/assessment.queue';
import { evaluateSubmission } from '../services/grader.service';
import {
  cancelQueuedItems,
  collectReviewReasons,
  enqueueSubmission,
  reconcileStuckBulkJobs,
  refreshBulkJobCounters,
} from '../services/bulk-assessment.service';
import prisma from '../config/prisma';
import { logger } from '../utils/logger';

let assessmentWorker: Worker<AssessmentJobData> | null = null;
let reconcileTimer: NodeJS.Timeout | null = null;

const RECONCILE_INTERVAL_MS = 5 * 60 * 1000;

export function getAssessmentWorker(): Worker<AssessmentJobData> | null {
  return assessmentWorker;
}

async function isCancelRequested(jobId: string): Promise<boolean> {
  const job = await prisma.bulkAssessmentJob.findUnique({
    where: { id: jobId },
    select: { cancelRequested: true },
  });
  return job?.cancelRequested === true;
}

export async function processCoordinator(data: BulkAssessmentCoordinatorData): Promise<void> {
  const job = await prisma.bulkAssessmentJob.findFirst({
    where: { id: data.jobRecordId, organizationId: data.organizationId, assignmentId: data.assignmentId },
  });
  if (!job) throw new UnrecoverableError(`BulkAssessmentJob ${data.jobRecordId} not found`);

  if (job.cancelRequested) {
    await cancelQueuedItems(job.id);
    await refreshBulkJobCounters(job.id);
    return;
  }

  await prisma.bulkAssessmentJob.updateMany({
    where: { id: job.id, status: BULK_JOB_STATUS.QUEUED },
    data: { status: BULK_JOB_STATUS.PROCESSING, startedAt: new Date() },
  });

  // Fan out from the DB, not the payload: a coordinator retry resumes where it stopped, and
  // deterministic BullMQ job ids make re-adding an already enqueued submission a no-op.
  const items = await prisma.bulkAssessmentItem.findMany({
    where: { jobId: job.id, status: BULK_ITEM_STATUS.QUEUED },
    select: { submissionId: true, runNo: true },
    orderBy: { createdAt: 'asc' },
  });

  for (const item of items) {
    // Honor cancel between every submission so a cancel takes effect within one enqueue.
    if (await isCancelRequested(job.id)) {
      const n = await cancelQueuedItems(job.id);
      logger.info({ jobId: job.id, cancelled: n }, '[assessment.worker] coordinator stopped by cancelRequested');
      await refreshBulkJobCounters(job.id);
      return;
    }
    await enqueueSubmission(job, item.submissionId, item.runNo);
  }
  await refreshBulkJobCounters(job.id);
}

/** Marks an item terminal and refreshes job counters. Only transitions out of RUNNING. */
async function finishItem(
  data: BulkAssessmentSubmissionData,
  patch: { status: string; error?: string | null; reasonCodes?: string[] },
): Promise<void> {
  await prisma.bulkAssessmentItem.updateMany({
    where: { jobId: data.jobRecordId, submissionId: data.submissionId, runNo: data.runNo, status: BULK_ITEM_STATUS.RUNNING },
    data: { ...patch, finishedAt: new Date() },
  });
  await refreshBulkJobCounters(data.jobRecordId);
}

export async function processSubmission(
  data: BulkAssessmentSubmissionData,
  attempt: { made: number; max: number },
): Promise<void> {
  const key = evaluationKey(data.jobRecordId, data.submissionId, data.runNo);

  // Idempotent claim: only one delivery can move QUEUED -> RUNNING for this run. Duplicate
  // deliveries, double-clicked retries and stalled-job redeliveries all see count 0 and stop.
  const claim = await prisma.bulkAssessmentItem.updateMany({
    where: { jobId: data.jobRecordId, submissionId: data.submissionId, runNo: data.runNo, status: BULK_ITEM_STATUS.QUEUED },
    data: {
      status: BULK_ITEM_STATUS.RUNNING,
      evaluationKey: key,
      startedAt: new Date(),
      attempts: { increment: 1 },
      error: null,
    },
  });
  if (claim.count === 0) {
    logger.info({ key }, '[assessment.worker] submission already claimed or finished; skipping');
    return;
  }

  try {
    if (await isCancelRequested(data.jobRecordId)) {
      await finishItem(data, { status: BULK_ITEM_STATUS.CANCELLED });
      return;
    }

    const submission = await prisma.studentSubmission.findFirst({
      where: { id: data.submissionId, assignmentId: data.assignmentId, organizationId: data.organizationId },
      include: { evaluations: { select: { teacherOverride: true, isOverridden: true } } },
    });
    if (!submission) {
      await finishItem(data, {
        status: BULK_ITEM_STATUS.FAILED,
        error: `Submission ${data.submissionId} not found in org scope`,
      });
      throw new UnrecoverableError(`Submission ${data.submissionId} not found in org scope`);
    }

    const evaluation = submission.evaluations[0];
    if (!data.force && (submission.status === 'GRADED' || submission.status === 'RESULT_PUBLISHED' || evaluation?.isOverridden || evaluation?.teacherOverride)) {
      // Never overwrite teacher work or re-grade finished submissions unless force is set.
      await finishItem(data, { status: BULK_ITEM_STATUS.SUCCEEDED });
      return;
    }

    await evaluateSubmission(data.submissionId);

    const reasons = await collectReviewReasons(data.submissionId);
    await prisma.studentSubmission.update({
      where: { id: data.submissionId },
      data: { reviewReasons: reasons, reviewFlaggedAt: reasons.length > 0 ? new Date() : null },
    });
    await finishItem(data, {
      status: reasons.length > 0 ? BULK_ITEM_STATUS.NEEDS_REVIEW : BULK_ITEM_STATUS.SUCCEEDED,
      reasonCodes: reasons,
    });
  } catch (err) {
    if (err instanceof UnrecoverableError) throw err;
    const message = err instanceof Error ? err.message : 'Evaluation failed';
    const willRetry = attempt.made + 1 < attempt.max;
    logger.error({ err, submissionId: data.submissionId, willRetry }, '[assessment.worker] evaluate failed');
    if (willRetry) {
      // Release the claim so BullMQ's next attempt can re-claim it.
      await prisma.bulkAssessmentItem.updateMany({
        where: { jobId: data.jobRecordId, submissionId: data.submissionId, runNo: data.runNo, status: BULK_ITEM_STATUS.RUNNING },
        data: { status: BULK_ITEM_STATUS.QUEUED, error: message },
      });
    } else {
      await finishItem(data, { status: BULK_ITEM_STATUS.FAILED, error: message });
    }
    throw err;
  }
}

async function processJob(job: Job<AssessmentJobData>): Promise<void> {
  const data = job.data;
  if (data.kind === 'coordinator') return processCoordinator(data);
  return processSubmission(data, { made: job.attemptsMade, max: job.opts.attempts ?? 1 });
}

/** Records the failure reason on the job row when a BullMQ job exhausts its attempts. */
async function recordJobFailure(job: Job<AssessmentJobData> | undefined, err: Error): Promise<void> {
  if (!job) return;
  const exhausted = job.attemptsMade >= (job.opts.attempts ?? 1);
  if (!exhausted) return;
  const data = job.data;
  try {
    if (data.kind === 'coordinator') {
      await prisma.bulkAssessmentJob.update({ where: { id: data.jobRecordId }, data: { error: `Coordinator failed: ${err.message}` } });
      await prisma.bulkAssessmentItem.updateMany({
        where: { jobId: data.jobRecordId, status: BULK_ITEM_STATUS.QUEUED },
        data: { status: BULK_ITEM_STATUS.FAILED, error: `Coordinator failed: ${err.message}`, finishedAt: new Date() },
      });
      await refreshBulkJobCounters(data.jobRecordId);
    } else {
      await prisma.bulkAssessmentItem.updateMany({
        where: {
          jobId: data.jobRecordId,
          submissionId: data.submissionId,
          runNo: data.runNo,
          status: { in: [BULK_ITEM_STATUS.QUEUED, BULK_ITEM_STATUS.RUNNING] },
        },
        data: { status: BULK_ITEM_STATUS.FAILED, error: err.message, finishedAt: new Date() },
      });
      await refreshBulkJobCounters(data.jobRecordId);
    }
  } catch (dbErr) {
    logger.error({ dbErr, jobId: job.id }, '[assessment.worker] failed to record job failure');
  }
}

export function createAssessmentWorker(): Worker<AssessmentJobData> {
  if (assessmentWorker) return assessmentWorker;

  assessmentWorker = new Worker<AssessmentJobData>(ASSESSMENT_QUEUE_NAME, processJob, {
    connection: getBullRedisClient(),
    concurrency: Number(process.env.ASSESSMENT_WORKER_CONCURRENCY) || 3,
    // OCR + LLM grading of a long scan can exceed the 30s default lock.
    lockDuration: 5 * 60 * 1000,
    stalledInterval: 60 * 1000,
    maxStalledCount: 1,
  });

  assessmentWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message, attemptsMade: job?.attemptsMade }, '[assessment.worker] job failed');
    void recordJobFailure(job, err);
  });
  assessmentWorker.on('error', (err) => {
    logger.error({ err: err.message }, '[assessment.worker] worker error');
  });

  reconcileTimer = setInterval(() => {
    reconcileStuckBulkJobs().then(
      (r) => {
        if (r.requeuedCoordinators || r.requeuedItems || r.finalizedJobs) {
          logger.warn(r, '[assessment.worker] reconciled stuck bulk jobs');
        }
      },
      (err) => logger.error({ err }, '[assessment.worker] reconcile failed'),
    );
  }, RECONCILE_INTERVAL_MS);
  reconcileTimer.unref();
  assessmentWorker.on('closing', () => {
    if (reconcileTimer) clearInterval(reconcileTimer);
    reconcileTimer = null;
  });

  return assessmentWorker;
}
