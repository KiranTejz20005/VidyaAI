import type { Assignment } from '@/types/assignment.types';

export interface AssignmentForm {
  title: string;
  description: string;
  subject: string;
  /** YYYY-MM-DD */
  dueDate: string;
}

/** The server refuses edits in these states with a 409. */
const LOCKED = ['GENERATING', 'GENERATED', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED'];

export function isAssignmentLocked(status: string): boolean {
  return LOCKED.includes(status);
}

export function assignmentForm(a: Pick<Assignment, 'title' | 'description' | 'subject' | 'dueDate'>): AssignmentForm {
  const due = a.dueDate ? new Date(a.dueDate) : null;
  return {
    title: a.title ?? '',
    description: a.description ?? '',
    subject: a.subject ?? '',
    dueDate: due && !Number.isNaN(due.getTime()) ? due.toISOString().slice(0, 10) : '',
  };
}

/** Only what was changed. Sending an untouched due date back would drop its time of day. */
export function assignmentChanges(original: AssignmentForm, form: AssignmentForm): Partial<AssignmentForm> {
  const changes: Partial<AssignmentForm> = {};
  for (const key of ['title', 'description', 'subject', 'dueDate'] as const) {
    const value = key === 'description' ? form[key] : form[key].trim();
    if (value !== original[key]) changes[key] = value;
  }
  return changes;
}
