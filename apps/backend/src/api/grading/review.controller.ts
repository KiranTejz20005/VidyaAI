import type { Request, Response } from 'express';
import prisma from '../../config/prisma';
import { sendSuccess } from '../common/response';
import { ApiError } from '../common/errors';
import { getRequestUserId, requireRequestOrgId, orgScope } from '../../security/request-context';
import {
  loadAssignmentForRequest,
  assertFacultyOwnsAssignment,
  AccessDeniedError,
  NotFoundError as AccessNotFoundError,
} from '../../security/assignment-access';
import { AuditService } from '../../services/audit.service';
import {
  getReviewQueue,
  applyCriterionOverride,
  approveEvaluations,
  publishEvaluations,
  listMyPublishedResults,
  getMyPublishedResult,
  getReviewMetrics,
} from '../../services/grading-review.service';
import { reviewQueueQuerySchema, myResultsQuerySchema } from './review.validators';

/** Tenant + ownership gate: 404 for other tenants' assignments, 403 for teachers who do not own it. */
async function resolveAssignment(req: Request, assignmentId: string) {
  try {
    const assignment = await loadAssignmentForRequest(req, assignmentId);
    assertFacultyOwnsAssignment(req, assignment);
    return assignment;
  } catch (err) {
    if (err instanceof AccessNotFoundError) throw ApiError.notFound(err.message);
    if (err instanceof AccessDeniedError) throw ApiError.forbidden(err.message);
    throw err;
  }
}

/** Resolves a submission id (within the caller's tenant only) to its authorized assignment. */
async function resolveSubmissionAssignment(req: Request, submissionId: string) {
  const submission = await prisma.studentSubmission.findFirst({
    where: { id: submissionId, ...orgScope(req) },
    select: { id: true, assignmentId: true },
  });
  if (!submission) throw ApiError.notFound('Submission not found');
  const assignment = await resolveAssignment(req, submission.assignmentId);
  return { submission, assignment };
}

const audit = (req: Request, action: string, entityId: string, metadata: Record<string, unknown>) =>
  AuditService.logAuditEvent({
    userId: getRequestUserId(req),
    organizationId: requireRequestOrgId(req),
    action,
    entity: 'SubmissionEvaluation',
    entityId,
    metadata,
  });

export const getQueue = async (req: Request, res: Response): Promise<void> => {
  const { assignmentId } = req.params;
  const q = reviewQueueQuerySchema.shape.query.parse(req.query);
  const assignment = await resolveAssignment(req, assignmentId);
  const result = await getReviewQueue(assignment.id, orgScope(req), {
    status: q.status,
    flaggedOnly: q.flaggedOnly === 'true',
    page: q.page,
    pageSize: q.pageSize,
  });
  sendSuccess(res, { data: result.data, meta: result.meta });
};

export const getMetrics = async (req: Request, res: Response): Promise<void> => {
  const assignment = await resolveAssignment(req, req.params.assignmentId);
  sendSuccess(res, { data: await getReviewMetrics(assignment.id, orgScope(req)) });
};

export const overrideCriteria = async (req: Request, res: Response): Promise<void> => {
  const { submissionId } = req.params;
  const { expectedVersion, criteria, reason } = req.body;
  const { assignment } = await resolveSubmissionAssignment(req, submissionId);
  const evaluation = await applyCriterionOverride({
    submissionId,
    assignmentId: assignment.id,
    org: orgScope(req),
    actorId: getRequestUserId(req),
    expectedVersion,
    edits: criteria,
    reason,
  });
  await audit(req, 'GRADE_CRITERIA_OVERRIDDEN', submissionId, { assignmentId: assignment.id, reason });
  sendSuccess(res, { data: evaluation });
};

export const approveSubmission = async (req: Request, res: Response): Promise<void> => {
  const { submissionId } = req.params;
  const { assignment } = await resolveSubmissionAssignment(req, submissionId);
  const result = await approveEvaluations({
    assignmentId: assignment.id,
    org: orgScope(req),
    actorId: getRequestUserId(req),
    submissionIds: [submissionId],
    skipFlagged: false,
    expectedVersion: req.body?.expectedVersion,
  });
  if (result.skipped.length > 0) throw ApiError.notFound('Evaluation not found for this submission');
  await audit(req, 'GRADE_APPROVED', submissionId, { assignmentId: assignment.id });
  sendSuccess(res, { data: result });
};

export const approveBulk = async (req: Request, res: Response): Promise<void> => {
  const assignment = await resolveAssignment(req, req.params.assignmentId);
  const result = await approveEvaluations({
    assignmentId: assignment.id,
    org: orgScope(req),
    actorId: getRequestUserId(req),
    submissionIds: Array.from(new Set<string>(req.body.submissionIds)),
    skipFlagged: req.body.skipFlagged !== false,
  });
  await audit(req, 'GRADE_APPROVED_BULK', assignment.id, { approved: result.approved.length, skipped: result.skipped.length });
  sendSuccess(res, { data: result });
};

export const publishAssignment = async (req: Request, res: Response): Promise<void> => {
  const assignment = await resolveAssignment(req, req.params.assignmentId);
  const result = await publishEvaluations({
    assignmentId: assignment.id,
    org: orgScope(req),
    actorId: getRequestUserId(req),
    force: req.body?.force === true,
  });
  await audit(req, 'GRADES_PUBLISHED', assignment.id, {
    published: result.published.length,
    blocked: result.blocked.length,
    force: req.body?.force === true,
  });
  sendSuccess(res, { data: result });
};

export const publishSubmission = async (req: Request, res: Response): Promise<void> => {
  const { submissionId } = req.params;
  const { assignment } = await resolveSubmissionAssignment(req, submissionId);
  const result = await publishEvaluations({
    assignmentId: assignment.id,
    org: orgScope(req),
    actorId: getRequestUserId(req),
    submissionIds: [submissionId],
    force: req.body?.force === true,
  });
  const blocked = result.blocked[0];
  if (blocked) {
    if (blocked.reason === 'NOT_FOUND') throw ApiError.notFound('Evaluation not found for this submission');
    throw new ApiError(422, 'NOT_APPROVED', 'Evaluation must be approved before publishing', result);
  }
  if (result.published.length > 0) {
    await audit(req, 'GRADE_PUBLISHED', submissionId, { assignmentId: assignment.id, force: req.body?.force === true });
  }
  sendSuccess(res, { data: result });
};

// Student-facing: identity always comes from the token, never from request input.
export const listMyResults = async (req: Request, res: Response): Promise<void> => {
  const q = myResultsQuerySchema.shape.query.parse(req.query);
  const result = await listMyPublishedResults(getRequestUserId(req), requireRequestOrgId(req), q.page, q.pageSize);
  sendSuccess(res, { data: result.data, meta: result.meta });
};

export const getMyResult = async (req: Request, res: Response): Promise<void> => {
  const data = await getMyPublishedResult(getRequestUserId(req), requireRequestOrgId(req), req.params.submissionId);
  sendSuccess(res, { data });
};
