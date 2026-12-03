import type { Request, Response } from 'express';
import prisma from '../../config/prisma';
import { ApiError } from '../common/errors';
import { sendAccepted, sendSuccess } from '../common/response';
import { getRequestUserId, requireRequestOrgId } from '../../security/request-context';
import {
  AccessDeniedError,
  NotFoundError as AccessNotFoundError,
  assertCanGradeAssignment,
} from '../../security/assignment-access';
import { AuditService } from '../../services/audit.service';
import { BulkJobError, requestCancelBulkJob, retryBulkSubmission } from '../../services/bulk-assessment.service';

async function assertAccess(req: Request, assignmentId: string): Promise<void> {
  try {
    await assertCanGradeAssignment(req, assignmentId);
  } catch (err) {
    if (err instanceof AccessNotFoundError) throw ApiError.notFound(err.message);
    if (err instanceof AccessDeniedError) throw ApiError.forbidden(err.message);
    throw err;
  }
}

function mapBulkError(err: unknown): never {
  if (err instanceof BulkJobError) {
    throw err.status === 404 ? ApiError.notFound(err.message) : ApiError.conflict(err.message);
  }
  throw err;
}

async function loadJob(req: Request) {
  const orgId = requireRequestOrgId(req);
  const job = await prisma.bulkAssessmentJob.findFirst({
    where: { id: req.params.jobId, organizationId: orgId },
  });
  if (!job) throw ApiError.notFound('Bulk evaluation job not found');
  await assertAccess(req, job.assignmentId);
  return job;
}

type JobRow = NonNullable<Awaited<ReturnType<typeof loadJob>>>;

function serializeJob(job: JobRow) {
  return {
    id: job.id,
    assignmentId: job.assignmentId,
    status: job.status,
    progress: job.progress,
    counts: {
      total: job.total,
      succeeded: job.succeeded,
      failed: job.failed,
      pending: job.pending,
      awaitingReview: job.awaitingReview,
      cancelled: job.cancelled,
    },
    cancelRequested: job.cancelRequested,
    force: job.force,
    error: job.error,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export const getBulkJob = async (req: Request, res: Response): Promise<void> => {
  const job = await loadJob(req);
  const items = await prisma.bulkAssessmentItem.findMany({
    where: { jobId: job.id },
    orderBy: { createdAt: 'asc' },
    select: {
      submissionId: true,
      status: true,
      runNo: true,
      attempts: true,
      reasonCodes: true,
      error: true,
      startedAt: true,
      finishedAt: true,
    },
  });
  sendSuccess(res, { data: { ...serializeJob(job), submissions: items } });
};

export const listBulkJobs = async (req: Request, res: Response): Promise<void> => {
  const orgId = requireRequestOrgId(req);
  const assignmentId = String(req.query.assignmentId);
  await assertAccess(req, assignmentId);
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  const jobs = await prisma.bulkAssessmentJob.findMany({
    where: { assignmentId, organizationId: orgId },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  sendSuccess(res, { data: jobs.map(serializeJob) });
};

export const cancelBulkJob = async (req: Request, res: Response): Promise<void> => {
  const job = await loadJob(req);
  let updated: JobRow | null = null;
  try {
    updated = await requestCancelBulkJob(job.id, job.organizationId);
  } catch (err) {
    mapBulkError(err);
  }
  await AuditService.logAuditEvent({
    userId: getRequestUserId(req),
    organizationId: job.organizationId,
    action: 'BULK_EVALUATION_CANCELLED',
    entity: 'BulkAssessmentJob',
    entityId: job.id,
    metadata: { assignmentId: job.assignmentId },
  });
  sendAccepted(res, { data: serializeJob(updated ?? job) });
};

export const retryBulkSubmissionHandler = async (req: Request, res: Response): Promise<void> => {
  const job = await loadJob(req);
  let result: { jobId: string; submissionId: string; runNo: number } | undefined;
  try {
    result = await retryBulkSubmission(job.id, req.params.submissionId, job.organizationId);
  } catch (err) {
    mapBulkError(err);
  }
  await AuditService.logAuditEvent({
    userId: getRequestUserId(req),
    organizationId: job.organizationId,
    action: 'BULK_EVALUATION_RETRY',
    entity: 'BulkAssessmentJob',
    entityId: job.id,
    metadata: { submissionId: req.params.submissionId, runNo: result?.runNo },
  });
  sendAccepted(res, { data: result });
};
