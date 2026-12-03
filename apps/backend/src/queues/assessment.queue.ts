import { Queue, type JobsOptions } from 'bullmq';
import { getBullRedisClient } from '../config/redis';

export const ASSESSMENT_QUEUE_NAME = 'assessment';

/** BulkAssessmentJob.status values. */
export const BULK_JOB_STATUS = {
  QUEUED: 'QUEUED',
  PROCESSING: 'PROCESSING',
  CANCELLING: 'CANCELLING',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
} as const;
export type BulkJobStatus = (typeof BULK_JOB_STATUS)[keyof typeof BULK_JOB_STATUS];
export const TERMINAL_BULK_JOB_STATUSES: BulkJobStatus[] = ['CANCELLED', 'COMPLETED', 'FAILED'];

/** BulkAssessmentItem.status values. */
export const BULK_ITEM_STATUS = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
} as const;
export type BulkItemStatus = (typeof BULK_ITEM_STATUS)[keyof typeof BULK_ITEM_STATUS];

export interface BulkAssessmentCoordinatorData {
  kind: 'coordinator';
  /** BulkAssessmentJob.id */
  jobRecordId: string;
  assignmentId: string;
  organizationId: string;
  force?: boolean;
}

export interface BulkAssessmentSubmissionData {
  kind: 'submission';
  jobRecordId: string;
  assignmentId: string;
  organizationId: string;
  submissionId: string;
  /** BulkAssessmentItem.runNo at enqueue time; part of the idempotent evaluation key. */
  runNo: number;
  force?: boolean;
}

export type AssessmentJobData = BulkAssessmentCoordinatorData | BulkAssessmentSubmissionData;

/** Deterministic BullMQ ids: re-adding the same id is a no-op, which makes fan-out and retry idempotent. */
export const coordinatorJobId = (jobRecordId: string) => `bulk-assessment-${jobRecordId}`;
export const submissionJobId = (jobRecordId: string, submissionId: string, runNo: number) =>
  `bulk-assessment-sub-${jobRecordId}-${submissionId}-${runNo}`;

/** Idempotency key for one evaluation run of one submission. */
export const evaluationKey = (jobRecordId: string, submissionId: string, runNo: number) =>
  `${jobRecordId}:${submissionId}:${runNo}`;

export const SUBMISSION_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
};
export const COORDINATOR_JOB_OPTIONS: JobsOptions = {
  attempts: 2,
  backoff: { type: 'exponential', delay: 3000 },
};

export const ASSESSMENT_DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { age: 24 * 3600, count: 500 },
  // Failed jobs are kept (7 days / 1000) as the DLQ; the reason is also on BulkAssessmentItem.error.
  removeOnFail: { age: 7 * 24 * 3600, count: 1000 },
};

let assessmentQueue: Queue<AssessmentJobData> | null = null;

export function getAssessmentQueue(): Queue<AssessmentJobData> {
  if (!assessmentQueue) {
    assessmentQueue = new Queue<AssessmentJobData>(ASSESSMENT_QUEUE_NAME, {
      connection: getBullRedisClient(),
      skipVersionCheck: true,
      defaultJobOptions: ASSESSMENT_DEFAULT_JOB_OPTIONS,
    });
  }
  return assessmentQueue;
}
