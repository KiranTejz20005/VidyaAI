import type { Assignment } from '@/types/assignment.types';

/** An attempt in one of these states has been handed in and can no longer change. */
const HANDED_IN = ['SUBMITTED', 'UNDER_REVIEW', 'GRADED', 'RESULT_PUBLISHED', 'ARCHIVED'];

type Exam = Pick<Assignment, 'dueDate' | 'studentSubmission'> & { status: string };

export function isHandedIn(submission: Assignment['studentSubmission']): boolean {
  return Boolean(submission && HANDED_IN.includes(submission.status));
}

/** A due date without a time (midnight UTC) means the end of that day. The server applies the same rule. */
export function isPastDeadline(dueDate: string, now = new Date()): boolean {
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return false;
  const dateOnly = due.getTime() % 86_400_000 === 0;
  return now.getTime() >= due.getTime() + (dateOnly ? 86_400_000 : 0);
}

/** Why a student cannot answer right now, or null when they can. */
export function closedReason(exam: Exam, now = new Date()): string | null {
  if (!['PUBLISHED', 'ACTIVE'].includes(exam.status)) return 'This assessment is closed.';
  if (isPastDeadline(exam.dueDate, now)) return 'The deadline for this assessment has passed.';
  return null;
}

export function attemptLabel(exam: Exam, now = new Date()): string {
  const status = exam.studentSubmission?.status;
  if (status === 'RESULT_PUBLISHED') return 'Result ready';
  if (isHandedIn(exam.studentSubmission)) return 'Submitted';
  if (closedReason(exam, now)) return 'Closed';
  return status === 'IN_PROGRESS' ? 'In progress' : 'Ready to attempt';
}

/** What a student is told before handing in, which cannot be undone. */
export function handInWarning(mode: 'ONLINE' | 'UPLOAD', answered: number, questions: number): string {
  const final = 'You cannot change anything after handing in.';
  if (mode === 'UPLOAD') {
    return answered > 0 ? `Only the file is handed in, not the answers you typed. ${final}` : final;
  }
  const missing = questions - answered;
  if (missing <= 0) return final;
  return `${missing} of ${questions} questions still ${missing === 1 ? 'has' : 'have'} no answer. ${final}`;
}

const STATUS_LABELS: Record<string, string> = {
  COMPLETED: 'Paper ready',
  PARTIALLY_GENERATED: 'Paper incomplete',
  PENDING_APPROVAL: 'Awaiting approval',
  FAILED: 'Generation failed',
};

/** `COMPLETED` means the paper was generated, not that the exam is over, so it needs its own wording. */
export function assignmentStatusLabel(status: string): string {
  const upper = status.toUpperCase();
  return STATUS_LABELS[upper] ?? upper.charAt(0) + upper.slice(1).toLowerCase().replace(/_/g, ' ');
}
