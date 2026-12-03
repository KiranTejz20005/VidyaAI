import prisma from '../config/prisma';
import { logger } from '../utils/logger';
import {
  BULK_ITEM_STATUS,
  BULK_JOB_STATUS,
  COORDINATOR_JOB_OPTIONS,
  SUBMISSION_JOB_OPTIONS,
  TERMINAL_BULK_JOB_STATUSES,
  coordinatorJobId,
  getAssessmentQueue,
  submissionJobId,
  type BulkJobStatus,
} from '../queues/assessment.queue';

/** Reason codes written to BulkAssessmentItem.reasonCodes and StudentSubmission.reviewReasons. */
export const REVIEW_REASON = {
  LOW_OCR_CONFIDENCE: 'LOW_OCR_CONFIDENCE',
  UNMAPPED_ANSWER: 'UNMAPPED_ANSWER',
  LOW_REGION_CONFIDENCE: 'LOW_REGION_CONFIDENCE',
  AMBIGUOUS_ANSWER_MATCH: 'AMBIGUOUS_ANSWER_MATCH',
  EVALUATOR_FLAGGED: 'EVALUATOR_FLAGGED',
  MAPPING_FAILED: 'MAPPING_FAILED',
} as const;
export type ReviewReason = (typeof REVIEW_REASON)[keyof typeof REVIEW_REASON];

export const MIN_OCR_CONFIDENCE = 0.6;
export const MIN_REGION_CONFIDENCE = 0.7;
/** RUNNING items older than this are presumed orphaned by a crashed worker. */
export const STALE_RUNNING_MS = 15 * 60 * 1000;
/** QUEUED jobs with no progress for this long are presumed lost from Redis. */
export const STALE_QUEUED_MS = 10 * 60 * 1000;

export interface ItemCounts {
  total: number;
  queued: number;
  running: number;
  succeeded: number;
  needsReview: number;
  failed: number;
  cancelled: number;
}

export interface DerivedJobState {
  status: BulkJobStatus;
  progress: number;
  pending: number;
  succeeded: number;
  done: boolean;
}

/** Pure: job-level status and counters from item counts. */
export function deriveJobState(counts: ItemCounts, cancelRequested: boolean): DerivedJobState {
  const pending = counts.queued + counts.running;
  const succeeded = counts.succeeded + counts.needsReview;
  const settled = counts.total - pending;
  const progress = counts.total > 0 ? Math.round((settled / counts.total) * 1000) / 10 : 100;
  let status: BulkJobStatus;
  if (pending > 0) {
    if (cancelRequested) status = BULK_JOB_STATUS.CANCELLING;
    else if (settled > 0 || counts.running > 0) status = BULK_JOB_STATUS.PROCESSING;
    else status = BULK_JOB_STATUS.QUEUED;
  } else if (cancelRequested && counts.cancelled > 0) {
    status = BULK_JOB_STATUS.CANCELLED;
  } else if (counts.total > 0 && counts.failed === counts.total) {
    status = BULK_JOB_STATUS.FAILED;
  } else {
    status = BULK_JOB_STATUS.COMPLETED;
  }
  return { status, progress, pending, succeeded, done: pending === 0 };
}

export function toItemCounts(groups: Array<{ status: string; _count: { _all: number } }>): ItemCounts {
  const c: ItemCounts = { total: 0, queued: 0, running: 0, succeeded: 0, needsReview: 0, failed: 0, cancelled: 0 };
  for (const g of groups) {
    const n = g._count._all;
    c.total += n;
    if (g.status === BULK_ITEM_STATUS.QUEUED) c.queued += n;
    else if (g.status === BULK_ITEM_STATUS.RUNNING) c.running += n;
    else if (g.status === BULK_ITEM_STATUS.SUCCEEDED) c.succeeded += n;
    else if (g.status === BULK_ITEM_STATUS.NEEDS_REVIEW) c.needsReview += n;
    else if (g.status === BULK_ITEM_STATUS.FAILED) c.failed += n;
    else if (g.status === BULK_ITEM_STATUS.CANCELLED) c.cancelled += n;
  }
  return c;
}

/**
 * Recomputes counters from BulkAssessmentItem rows (the source of truth), so concurrent workers
 * cannot lose updates: every call derives state from current items, never from a read-modify-write.
 */
export async function refreshBulkJobCounters(jobId: string): Promise<DerivedJobState | null> {
  const job = await prisma.bulkAssessmentJob.findUnique({
    where: { id: jobId },
    select: { id: true, cancelRequested: true, status: true },
  });
  if (!job) return null;
  const groups = await prisma.bulkAssessmentItem.groupBy({
    by: ['status'],
    where: { jobId },
    _count: { _all: true },
  });
  const counts = toItemCounts(groups);
  const state = deriveJobState(counts, job.cancelRequested);
  await prisma.bulkAssessmentJob.update({
    where: { id: jobId },
    data: {
      status: state.status,
      total: counts.total,
      succeeded: state.succeeded,
      failed: counts.failed,
      cancelled: counts.cancelled,
      pending: state.pending,
      awaitingReview: counts.needsReview,
      progress: state.progress,
      completedAt: state.done ? new Date() : null,
    },
  });
  return state;
}

export interface StartBulkRunInput {
  assignmentId: string;
  organizationId: string;
  createdById: string;
  submissionIds: string[];
  force?: boolean;
}

/**
 * Creates the BulkAssessmentJob + one item per submission, then enqueues the coordinator.
 * Every bulk run goes through here; nothing is written to GenerationJob.
 */
export async function startBulkAssessmentRun(
  input: StartBulkRunInput,
): Promise<{ jobId: string; submissionCount: number }> {
  const ids = [...new Set(input.submissionIds)];
  if (ids.length === 0) throw new Error('No submissions to evaluate');

  const job = await prisma.bulkAssessmentJob.create({
    data: {
      assignmentId: input.assignmentId,
      organizationId: input.organizationId,
      createdById: input.createdById,
      status: BULK_JOB_STATUS.QUEUED,
      total: ids.length,
      succeeded: 0,
      failed: 0,
      pending: ids.length,
      awaitingReview: 0,
      progress: 0,
      force: input.force === true,
      items: { create: ids.map((submissionId) => ({ submissionId })) },
    },
    select: { id: true },
  });

  try {
    await enqueueCoordinator({
      jobId: job.id,
      assignmentId: input.assignmentId,
      organizationId: input.organizationId,
      force: input.force,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.bulkAssessmentItem.updateMany({
      where: { jobId: job.id },
      data: { status: BULK_ITEM_STATUS.FAILED, error: 'Failed to enqueue bulk evaluation', finishedAt: new Date() },
    });
    await refreshBulkJobCounters(job.id);
    await prisma.bulkAssessmentJob.update({ where: { id: job.id }, data: { error: `Enqueue failed: ${msg}` } });
    throw err;
  }
  return { jobId: job.id, submissionCount: ids.length };
}

async function enqueueCoordinator(p: {
  jobId: string;
  assignmentId: string;
  organizationId: string;
  force?: boolean;
}): Promise<void> {
  const bullmqJobId = coordinatorJobId(p.jobId);
  await getAssessmentQueue().add(
    'bulk-assessment-coordinator',
    {
      kind: 'coordinator',
      jobRecordId: p.jobId,
      assignmentId: p.assignmentId,
      organizationId: p.organizationId,
      force: p.force === true,
    },
    { ...COORDINATOR_JOB_OPTIONS, jobId: bullmqJobId },
  );
  await prisma.bulkAssessmentJob.update({ where: { id: p.jobId }, data: { bullmqJobId } });
}

export async function enqueueSubmission(
  job: { id: string; assignmentId: string; organizationId: string; force: boolean },
  submissionId: string,
  runNo: number,
): Promise<void> {
  const queue = getAssessmentQueue();
  const id = submissionJobId(job.id, submissionId, runNo);
  // A finished BullMQ job with the same id would turn add() into a silent no-op.
  const existing = await queue.getJob(id);
  if (existing && ((await existing.isFailed()) || (await existing.isCompleted()))) {
    await existing.remove();
  }
  await queue.add(
    'bulk-assessment-submission',
    {
      kind: 'submission',
      jobRecordId: job.id,
      assignmentId: job.assignmentId,
      organizationId: job.organizationId,
      submissionId,
      runNo,
      force: job.force,
    },
    { ...SUBMISSION_JOB_OPTIONS, jobId: id },
  );
}

export class BulkJobError extends Error {
  constructor(
    public readonly status: 404 | 409,
    message: string,
  ) {
    super(message);
    this.name = 'BulkJobError';
  }
}

export async function cancelQueuedItems(jobId: string): Promise<number> {
  const res = await prisma.bulkAssessmentItem.updateMany({
    where: { jobId, status: BULK_ITEM_STATUS.QUEUED },
    data: { status: BULK_ITEM_STATUS.CANCELLED, finishedAt: new Date() },
  });
  return res.count;
}

/** Sets cancelRequested (honored by coordinator and workers) and cancels every not-yet-started item. */
export async function requestCancelBulkJob(jobId: string, organizationId: string) {
  const job = await prisma.bulkAssessmentJob.findFirst({ where: { id: jobId, organizationId } });
  if (!job) throw new BulkJobError(404, 'Bulk evaluation job not found');
  if (TERMINAL_BULK_JOB_STATUSES.includes(job.status as BulkJobStatus)) {
    throw new BulkJobError(409, `Job already ${job.status.toLowerCase()}`);
  }
  // Conditional update: a job that just became terminal cannot be flipped back.
  const flagged = await prisma.bulkAssessmentJob.updateMany({
    where: { id: jobId, organizationId, status: { notIn: TERMINAL_BULK_JOB_STATUSES } },
    data: { cancelRequested: true },
  });
  if (flagged.count === 0) throw new BulkJobError(409, 'Job already finished');
  await cancelQueuedItems(jobId);
  await refreshBulkJobCounters(jobId);
  return prisma.bulkAssessmentJob.findUnique({ where: { id: jobId } });
}

/**
 * Retries one FAILED/CANCELLED item. The status flip is a single conditional update, so a
 * double-click (or two operators) enqueues exactly one run; the loser gets a 409.
 */
export async function retryBulkSubmission(jobId: string, submissionId: string, organizationId: string) {
  const job = await prisma.bulkAssessmentJob.findFirst({ where: { id: jobId, organizationId } });
  if (!job) throw new BulkJobError(404, 'Bulk evaluation job not found');
  if (job.status === BULK_JOB_STATUS.CANCELLING) throw new BulkJobError(409, 'Job is being cancelled');
  const item = await prisma.bulkAssessmentItem.findUnique({
    where: { jobId_submissionId: { jobId, submissionId } },
  });
  if (!item) throw new BulkJobError(404, 'Submission is not part of this job');

  const nextRunNo = item.runNo + 1;
  const claimed = await prisma.bulkAssessmentItem.updateMany({
    where: {
      jobId,
      submissionId,
      runNo: item.runNo,
      status: { in: [BULK_ITEM_STATUS.FAILED, BULK_ITEM_STATUS.CANCELLED] },
    },
    data: {
      status: BULK_ITEM_STATUS.QUEUED,
      runNo: nextRunNo,
      attempts: 0,
      error: null,
      reasonCodes: [],
      evaluationKey: null,
      startedAt: null,
      finishedAt: null,
    },
  });
  if (claimed.count === 0) {
    throw new BulkJobError(
      409,
      `Submission is ${item.status.toLowerCase()}; only failed or cancelled submissions can be retried`,
    );
  }

  // Reopen the job (clears a stale cancel flag from an earlier cancelled run).
  await prisma.bulkAssessmentJob.update({
    where: { id: jobId },
    data: { cancelRequested: false, completedAt: null },
  });

  try {
    await enqueueSubmission(job, submissionId, nextRunNo);
  } catch (err) {
    await prisma.bulkAssessmentItem.updateMany({
      where: { jobId, submissionId, runNo: nextRunNo, status: BULK_ITEM_STATUS.QUEUED },
      data: {
        status: BULK_ITEM_STATUS.FAILED,
        error: `Re-enqueue failed: ${err instanceof Error ? err.message : String(err)}`,
        finishedAt: new Date(),
      },
    });
    await refreshBulkJobCounters(jobId);
    throw err;
  }
  await refreshBulkJobCounters(jobId);
  return { jobId, submissionId, runNo: nextRunNo };
}

// ── review flags ──

export interface ReviewFlagInput {
  extractedAnswers: Array<{ questionLabel: string; ocrConfidence: number | null }>;
  /** SubmissionEvaluation.answerRegions as stored (payload object or legacy array). */
  answerRegions: unknown;
}

/** Pure: derive reason codes from OCR rows and the stored evaluation.answerRegions payload. */
export function deriveReviewReasons(input: ReviewFlagInput): ReviewReason[] {
  const reasons = new Set<ReviewReason>();
  if (input.extractedAnswers.some((a) => a.ocrConfidence !== null && a.ocrConfidence < MIN_OCR_CONFIDENCE)) {
    reasons.add(REVIEW_REASON.LOW_OCR_CONFIDENCE);
  }
  const raw = input.answerRegions;
  const payload = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const regions = Array.isArray(raw)
    ? (raw as Array<Record<string, unknown>>)
    : Array.isArray(payload.regions)
      ? (payload.regions as Array<Record<string, unknown>>)
      : [];
  if (regions.some((r) => typeof r.confidence === 'number' && r.confidence < MIN_REGION_CONFIDENCE)) {
    reasons.add(REVIEW_REASON.LOW_REGION_CONFIDENCE);
  }
  if (payload.mappingFailed === true) reasons.add(REVIEW_REASON.MAPPING_FAILED);
  if (Array.isArray(payload.unmappedQuestions) && payload.unmappedQuestions.length > 0) {
    reasons.add(REVIEW_REASON.UNMAPPED_ANSWER);
  }
  const segments = Array.isArray(payload.answerSegments) ? (payload.answerSegments as Array<Record<string, unknown>>) : [];
  if (segments.some((s) => s.ambiguous === true)) reasons.add(REVIEW_REASON.AMBIGUOUS_ANSWER_MATCH);
  const routing = payload.reviewRouting as { status?: string } | undefined;
  if (routing?.status === 'NEEDS_REVIEW' || payload.evaluationStatus === 'NEEDS_REVIEW') {
    reasons.add(REVIEW_REASON.EVALUATOR_FLAGGED);
  }
  return [...reasons];
}

/** Reads the stored evaluation/OCR rows for a submission and returns its reason codes. */
export async function collectReviewReasons(submissionId: string): Promise<ReviewReason[]> {
  const [evaluation, extractedAnswers] = await Promise.all([
    prisma.submissionEvaluation.findUnique({ where: { submissionId }, select: { answerRegions: true } }),
    prisma.extractedAnswer.findMany({ where: { submissionId }, select: { questionLabel: true, ocrConfidence: true } }),
  ]);
  return deriveReviewReasons({ extractedAnswers, answerRegions: evaluation?.answerRegions ?? null });
}

// ── reconciliation ──

export interface ReconcileResult {
  requeuedCoordinators: number;
  requeuedItems: number;
  finalizedJobs: number;
}

/**
 * Repairs DB/Redis drift: RUNNING items orphaned by a crashed worker go back to QUEUED and are
 * re-enqueued (deterministic jobIds make this safe); QUEUED jobs whose coordinator vanished get a
 * fresh one; jobs with no pending items are finalized. Cancelled jobs are never resurrected.
 */
export async function reconcileStuckBulkJobs(now: Date = new Date()): Promise<ReconcileResult> {
  const result: ReconcileResult = { requeuedCoordinators: 0, requeuedItems: 0, finalizedJobs: 0 };
  const staleRunning = new Date(now.getTime() - STALE_RUNNING_MS);
  const staleQueued = new Date(now.getTime() - STALE_QUEUED_MS);

  const jobs = await prisma.bulkAssessmentJob.findMany({
    where: { status: { notIn: TERMINAL_BULK_JOB_STATUSES } },
    take: 200,
  });

  for (const job of jobs) {
    try {
      if (job.cancelRequested) {
        await cancelQueuedItems(job.id);
        await refreshBulkJobCounters(job.id);
        continue;
      }

      const orphaned = await prisma.bulkAssessmentItem.findMany({
        where: { jobId: job.id, status: BULK_ITEM_STATUS.RUNNING, startedAt: { lt: staleRunning } },
        select: { submissionId: true, runNo: true },
      });
      for (const o of orphaned) {
        const reset = await prisma.bulkAssessmentItem.updateMany({
          where: { jobId: job.id, submissionId: o.submissionId, runNo: o.runNo, status: BULK_ITEM_STATUS.RUNNING },
          data: { status: BULK_ITEM_STATUS.QUEUED, startedAt: null },
        });
        if (reset.count === 1) {
          await enqueueSubmission(job, o.submissionId, o.runNo);
          result.requeuedItems++;
        }
      }

      if (job.status === BULK_JOB_STATUS.QUEUED && job.updatedAt < staleQueued) {
        const existing = await getAssessmentQueue().getJob(coordinatorJobId(job.id));
        if (!existing) {
          await enqueueCoordinator({
            jobId: job.id,
            assignmentId: job.assignmentId,
            organizationId: job.organizationId,
            force: job.force,
          });
          result.requeuedCoordinators++;
        }
      }

      const state = await refreshBulkJobCounters(job.id);
      if (state?.done) result.finalizedJobs++;
    } catch (err) {
      logger.error({ err, jobId: job.id }, '[bulk-assessment] reconcile failed for job');
    }
  }
  return result;
}
