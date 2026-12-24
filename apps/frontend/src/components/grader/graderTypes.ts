export interface AdditionalAnswerRegion {
  page: number;
  topPercent: number;
  leftPercent: number;
  widthPercent: number;
  heightPercent: number;
  label?: string;
}

export interface AnswerRegion {
  page: number; // 1-indexed page
  topPercent: number; // 0 to 100
  leftPercent: number; // 0 to 100
  widthPercent: number; // 0 to 100
  heightPercent: number; // 0 to 100
  label?: string;
  spansMultiplePages?: boolean;
  additionalRegions?: AdditionalAnswerRegion[];
}

export type QuestionStatus = 'answered' | 'unanswered' | 'partial' | 'incorrect' | 'unmatched';

export interface QuestionItem {
  id: string;
  number: string; // e.g. "1", "11 (a)"
  text: string;
  /** null when neither the grade nor the paper states a maximum. */
  maxMarks: number | null;
  /** null when the grader returned no mark for this question. */
  marksAwarded: number | null;
  status: QuestionStatus;
  aiFeedback: string;
  suggestedSolution?: string;
  studentAnswerText?: string;
  answerRegion?: AnswerRegion;
  section?: string;
  isMcq: boolean;
  /** Set only when this question's mark is stored on its own and can be edited on its own. */
  criterionId?: string;
}

export interface AnswerSheetPage {
  pageNumber: number;
  title: string;
}

export interface AssessmentData {
  submissionId: string;
  assignmentId: string;
  title: string;
  subject: string;
  studentName: string;
  submittedAt?: string;
  /** Stored total. It is not the sum of the questions when a rubric was used. */
  score: number;
  totalMarks: number;
  generalFeedback: string;
  /** Sent back when saving a mark, so two graders cannot overwrite each other. */
  version: number | null;
  isPublished: boolean;
  isOverridden: boolean;
  usesRubric: boolean;
  questions: QuestionItem[];
  /** Empty for work without page images (typed answers, Word files). */
  pages: AnswerSheetPage[];
  studentText?: string;
  studentTextError?: string;
}
