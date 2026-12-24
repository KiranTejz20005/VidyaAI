export type OutcomeTone = 'success' | 'info' | 'warning' | 'error' | 'draft';

interface AssessmentState {
  attemptStatus: string;
  dashboardCategory: string;
  totalMarks: number;
  score?: number | null;
  evaluatedMarks?: number | null;
}

/** Opened but not handed in. Saving the first answer moves an attempt from STARTED to IN_PROGRESS. */
export function isAttemptOpen(attemptStatus: string): boolean {
  return attemptStatus === 'STARTED' || attemptStatus === 'IN_PROGRESS';
}

/** What a student may know about their work. A score is only given once the result is released. */
export function assessmentOutcome(a: AssessmentState): { label: string; tone: OutcomeTone; released: boolean; score: string | null } {
  if (a.attemptStatus === 'RESULT_PUBLISHED') {
    const score = a.score === null || a.score === undefined ? null : `${a.score} / ${a.evaluatedMarks || a.totalMarks}`;
    return { label: 'Result released', tone: 'success', released: true, score };
  }
  const plain = { released: false, score: null };
  if (a.dashboardCategory === 'MISSED') return { ...plain, label: 'Missed', tone: 'error' };
  if (a.dashboardCategory === 'COMPLETED') return { ...plain, label: 'Awaiting result', tone: 'info' };
  if (isAttemptOpen(a.attemptStatus)) return { ...plain, label: 'In progress', tone: 'warning' };
  return { ...plain, label: 'Not started', tone: 'draft' };
}

/** A due date chosen as a day is stored as midnight UTC and means the end of that day, so no time is shown. */
export function dueLabel(dueDate: string): string {
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return 'date not set';
  const day: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
  if (due.getTime() % 86_400_000 === 0) return due.toLocaleDateString('en-US', { ...day, timeZone: 'UTC' });
  return due.toLocaleString('en-US', { ...day, hour: 'numeric', minute: '2-digit' });
}
