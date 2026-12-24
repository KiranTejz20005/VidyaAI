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
import { retryableSubmissionIds, toBulkEvaluateJob } from '@/lib/grading-review';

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

const JOBS = '/bulk-assessment/jobs';

export async function getBulkJob(jobId: string): Promise<BulkEvaluateJob> {
  const res = await api.get(`${JOBS}/${jobId}`);
  return toBulkEvaluateJob(res.data.data);
}

/** The most recent bulk run of an assessment, or null when there has been none. */
export async function getLatestBulkJob(assignmentId: string): Promise<BulkEvaluateJob | null> {
  const res = await api.get(JOBS, { params: { assignmentId, limit: 1 } });
  const job = (res.data.data ?? [])[0];
  return job ? toBulkEvaluateJob(job) : null;
}

export async function cancelBulkJob(jobId: string): Promise<BulkEvaluateJob> {
  const res = await api.post(`${JOBS}/${jobId}/cancel`);
  return toBulkEvaluateJob(res.data.data);
}

/** Queues every failed or cancelled submission of a job again. The job keeps its id. */
export async function retryBulkJob(jobId: string): Promise<{ retried: number; failed: number }> {
  const res = await api.get(`${JOBS}/${jobId}`);
  const ids = retryableSubmissionIds(res.data.data);
  let retried = 0;
  // One at a time: each retry reopens and recounts the same job.
  for (const submissionId of ids) {
    try {
      await api.post(`${JOBS}/${jobId}/submissions/${submissionId}/retry`);
      retried += 1;
    } catch (err) {
      if (retried === 0 && submissionId === ids[ids.length - 1]) throw err;
    }
  }
  return { retried, failed: ids.length - retried };
}
