export interface GradingConfig {
  id: string;
  assignmentId: string;
  answerKeyText: string;
  questionPaperName?: string;
  autoEvaluate?: boolean;
  rubricId?: string;
  aiModel?: string;
  passingScore?: number;
  maxAttempts?: number;
  gradingType: 'AUTO' | 'MANUAL' | 'HYBRID';
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
}

export interface CreateGradingConfigData {
  answerKeyText: string;
  rubricId?: string | null;
  autoEvaluate?: boolean;
  aiModel?: string;
  passingScore?: number;
  maxAttempts?: number;
  gradingType?: 'AUTO' | 'MANUAL' | 'HYBRID';
}

export interface Submission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName?: string;
  fileUrl: string;
  fileType: string;
  status: 'SUBMITTED' | 'UNDER_REVIEW' | 'GRADED' | 'RESULT_PUBLISHED';
  submittedAt: string;
  evaluatedAt?: string;
  score?: number;
  totalMarks?: number;
  evaluations?: Array<{ score: number; totalMarks?: number; aiConfidence?: number | null; isOverridden?: boolean }>;
}

export interface CriteriaGrade {
  criterionId: string;
  criterionName: string;
  score: number;
  maxScore: number;
  explanation: string;
}

export interface Evaluation {
  id: string;
  submissionId: string;
  score: number;
  totalMarks: number;
  generalFeedback: string;
  criteriaGrades: CriteriaGrade[];
  evaluatedAt: string;
  overriddenAt?: string;
  overrideReason?: string;
  teacherFeedback?: string;
  /** Staff-only: extracted student answer text. */
  studentText?: string;
  /** Staff-only: criteria of the rubric attached to the assignment. */
  rubricCriteria?: Array<{ id: string; name: string; maxMarks: number }>;
}

/** What GET /grading/submissions/:id/evaluation returns to staff. */
export interface EvaluationDetail extends Evaluation {
  /** Send back as `expectedVersion` when editing marks. */
  version?: number;
  reviewStatus?: string;
  isOverridden?: boolean;
  /** The AI's own items, one per question. Teacher edits live in `criteriaGrades`. */
  questions?: Array<Record<string, unknown>>;
  answerRegions?: unknown;
  pages?: unknown;
  submission?: { id: string; fileUrl: string; fileType: string };
  /** Why `studentText` is empty, when the submitted file could not be read. */
  studentTextError?: string;
}

export interface GradeOverrideData {
  score: number;
  reason: string;
  teacherFeedback?: string;
  criteriaGrades?: CriteriaGrade[];
}

export interface BulkEvaluateJob {
  jobId: string;
  assignmentId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelling' | 'cancelled';
  progress: number;
  total: number;
  completed: number;
  failed: number;
  errors?: string[];
  /** Low-confidence / failure reason codes aggregated by the pipeline, when provided. */
  reasonCounts?: Record<string, number>;
  createdAt: string;
  completedAt?: string;
}

/** Aggregated buckets for the teacher bulk review dashboard */
export interface BulkReviewStatusCounts {
  total: number;
  pendingProcessing: number;
  processing: number;
  evaluated: number;
  failed: number;
  awaitingReview: number;
  finalized: number;
}

export type BulkReviewBucket =
  | 'pending_processing'
  | 'processing'
  | 'evaluated'
  | 'failed'
  | 'awaiting_review'
  | 'finalized';
