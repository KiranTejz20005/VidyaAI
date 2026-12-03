import { api } from '@/lib/api';
import type {
  ApproveBulkResult,
  PublishResult,
  PublishedResult,
  ReviewMetrics,
  ReviewQueueParams,
  ReviewQueueResponse,
  UpdateCriteriaPayload,
} from '@/types/grading-review.types';
import type { BulkEvaluateJob, Evaluation } from '@/types/grading.types';

const BASE = '/grading/review';

export async function getReviewQueue(assignmentId: string, params: ReviewQueueParams = {}): Promise<ReviewQueueResponse> {
  const res = await api.get(`${BASE}/assessments/${assignmentId}/queue`, {
    params: {
      status: params.status ?? 'ALL',
      flaggedOnly: params.flaggedOnly || undefined,
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 50,
    },
  });
  const meta = res.data.meta ?? {};
  const items = res.data.data ?? [];
  return {
    items,
    meta: {
      page: meta.page ?? 1,
      pageSize: meta.pageSize ?? items.length,
      total: meta.total ?? items.length,
      totalPages: meta.totalPages ?? 1,
    },
  };
}

export async function getReviewMetrics(assignmentId: string): Promise<ReviewMetrics> {
  const res = await api.get(`${BASE}/assessments/${assignmentId}/metrics`);
  return res.data.data;
}

export async function updateCriteria(
  submissionId: string,
  payload: UpdateCriteriaPayload,
): Promise<Evaluation & { version: number }> {
  const res = await api.patch(`${BASE}/submissions/${submissionId}/criteria`, payload);
  return res.data.data;
}

export async function approveSubmission(submissionId: string, expectedVersion?: number): Promise<void> {
  await api.post(`${BASE}/submissions/${submissionId}/approve`, { expectedVersion });
}

export async function approveSubmissions(
  assignmentId: string,
  submissionIds: string[],
  skipFlagged = false,
): Promise<ApproveBulkResult> {
  const res = await api.post(`${BASE}/assessments/${assignmentId}/approve`, { submissionIds, skipFlagged });
  return res.data.data;
}

export async function publishAssessment(assignmentId: string, force = false): Promise<PublishResult> {
  const res = await api.post(`${BASE}/assessments/${assignmentId}/publish`, { force });
  return res.data.data;
}

export async function listMyResults(): Promise<PublishedResult[]> {
  const res = await api.get(`${BASE}/my-results`);
  return res.data.data ?? [];
}

export async function getMyResult(submissionId: string): Promise<PublishedResult> {
  const res = await api.get(`${BASE}/my-results/${submissionId}`);
  return res.data.data;
}

/**
 * ASSUMED endpoints (pipeline contract not available when written): cancel/retry a bulk job.
 * Adjust paths here if the backend lands different routes.
 */
export async function cancelBulkJob(jobId: string): Promise<BulkEvaluateJob> {
  const res = await api.post(`/grading/bulk-evaluate/${jobId}/cancel`);
  return res.data.data;
}

export async function retryBulkJob(jobId: string): Promise<{ jobId: string }> {
  const res = await api.post(`/grading/bulk-evaluate/${jobId}/retry`);
  return res.data.data;
}
