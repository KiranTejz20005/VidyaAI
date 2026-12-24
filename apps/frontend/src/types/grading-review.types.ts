export type ReviewStatus = 'PENDING_REVIEW' | 'APPROVED' | 'PUBLISHED';

export interface ReviewQueueItem {
  submissionId: string;
  studentId: string;
  studentName: string;
  submissionStatus: string;
  evaluationId: string;
  aiConfidence: number | null;
  aiScore: number | null;
  score: number;
  totalMarks: number;
  reviewStatus: ReviewStatus;
  flaggedReasons: string[];
  isOverridden: boolean;
  version: number;
  evaluatedAt: string;
}

export interface ReviewQueueResponse {
  items: ReviewQueueItem[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface ReviewQueueParams {
  status?: ReviewStatus | 'ALL';
  flaggedOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CriterionEdit {
  criterionId: string;
  score?: number;
  comment?: string;
}

export interface UpdateCriteriaPayload {
  expectedVersion: number;
  reason?: string;
  criteria: CriterionEdit[];
}

export interface ApproveBulkResult {
  approved: string[];
  skipped: Array<{ submissionId: string; reason: string }>;
  alreadyApproved?: string[];
}

export interface PublishResult {
  published: string[];
  alreadyPublished: string[];
  blocked: Array<{ submissionId: string; reason: string }>;
}

export interface ReviewMetrics {
  evaluated: number;
  reviewed: number;
  published: number;
  acceptedUnchanged: number;
  /** These three are null until work graded by the AI has been reviewed. */
  acceptedUnchangedPct: number | null;
  meanAbsDelta: number | null;
  meanAbsDeltaPct: number | null;
  avgReviewMinutes: number | null;
}

export interface PublishedResultCriterion {
  criterionId: string;
  criterionName: string;
  score: number;
  maxScore: number;
  feedback: string;
}

export interface PublishedResult {
  submissionId: string;
  assignmentId: string;
  assignmentTitle: string;
  score: number;
  totalMarks: number;
  feedback: string;
  criteria: PublishedResultCriterion[];
  publishedAt: string;
}
