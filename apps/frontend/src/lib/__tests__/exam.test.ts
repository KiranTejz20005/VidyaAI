import { describe, expect, it } from 'vitest';
import { assignmentStatusLabel, attemptLabel, closedReason, handInWarning, isHandedIn, isPastDeadline } from '../exam';

const now = new Date('2026-03-10T18:00:00Z');
const exam = (status: string, submission?: string, dueDate = '2026-03-10T00:00:00.000Z') => ({
  status,
  dueDate,
  studentSubmission: submission ? { id: 's', status: submission, createdAt: '' } : null,
});

describe('exam state', () => {
  it.each(['SUBMITTED', 'UNDER_REVIEW', 'GRADED', 'RESULT_PUBLISHED'])('%s locks the answers', (status) => {
    expect(isHandedIn(exam('PUBLISHED', status).studentSubmission)).toBe(true);
  });

  it('opening or drafting an exam is not submitting it', () => {
    expect(isHandedIn(exam('PUBLISHED', 'IN_PROGRESS').studentSubmission)).toBe(false);
    expect(attemptLabel(exam('PUBLISHED', 'IN_PROGRESS'), now)).toBe('In progress');
    expect(attemptLabel(exam('PUBLISHED'), now)).toBe('Ready to attempt');
  });

  it('a due date is open until the end of that day; an exact time is exact', () => {
    expect(isPastDeadline('2026-03-10T00:00:00.000Z', now)).toBe(false);
    expect(isPastDeadline('2026-03-09T00:00:00.000Z', now)).toBe(true);
    expect(isPastDeadline('2026-03-10T17:30:00.000Z', now)).toBe(true);
  });

  it('says why answering is closed', () => {
    expect(closedReason(exam('PUBLISHED'), now)).toBeNull();
    expect(closedReason(exam('ARCHIVED'), now)).toMatch(/closed/);
    expect(closedReason(exam('ACTIVE', undefined, '2026-03-01T00:00:00.000Z'), now)).toMatch(/deadline/);
  });

  it('does not call a generated paper completed', () => {
    expect(assignmentStatusLabel('COMPLETED')).toBe('Paper ready');
    expect(assignmentStatusLabel('published')).toBe('Published');
  });
});

describe('warning before handing in', () => {
  it('counts the questions without an answer', () => {
    expect(handInWarning('ONLINE', 1, 3)).toMatch(/^2 of 3 questions still have no answer\./);
    expect(handInWarning('ONLINE', 2, 3)).toMatch(/^1 of 3 questions still has no answer\./);
    expect(handInWarning('ONLINE', 3, 3)).toBe('You cannot change anything after handing in.');
  });

  it('says typed answers are left out when a file is handed in', () => {
    expect(handInWarning('UPLOAD', 2, 3)).toMatch(/not the answers you typed/);
    expect(handInWarning('UPLOAD', 0, 3)).not.toMatch(/typed/);
  });
});
