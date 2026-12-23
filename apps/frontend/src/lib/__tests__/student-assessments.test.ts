import { describe, expect, it } from 'vitest';
import { assessmentOutcome, dueLabel, isAttemptOpen } from '../student-assessments';

const base = { attemptStatus: 'AVAILABLE', dashboardCategory: 'UPCOMING', totalMarks: 50 };

describe('assessmentOutcome', () => {
  it('shows a score only for a released result, including 0', () => {
    const released = { ...base, attemptStatus: 'RESULT_PUBLISHED', dashboardCategory: 'COMPLETED' };
    expect(assessmentOutcome({ ...released, score: 0, evaluatedMarks: 40 }).score).toBe('0 / 40');
    expect(assessmentOutcome({ ...released, score: null }).score).toBeNull();
    expect(assessmentOutcome({ ...released, attemptStatus: 'GRADED', score: 30 })).toMatchObject({
      label: 'Awaiting result', released: false, score: null,
    });
  });
  it('labels open, new and missed work', () => {
    expect(assessmentOutcome({ ...base, attemptStatus: 'IN_PROGRESS', dashboardCategory: 'LIVE NOW' }).label).toBe('In progress');
    expect(assessmentOutcome(base).label).toBe('Not started');
    expect(assessmentOutcome({ ...base, attemptStatus: 'IN_PROGRESS', dashboardCategory: 'MISSED' }).label).toBe('Missed');
  });
});

it('treats a saved draft as an open attempt', () => {
  expect(['STARTED', 'IN_PROGRESS', 'SUBMITTED', 'AVAILABLE'].map(isAttemptOpen)).toEqual([true, true, false, false]);
});

it('shows no time for a due date chosen as a day', () => {
  expect(dueLabel('2026-05-10T00:00:00.000Z')).toBe('May 10, 2026');
  expect(dueLabel('2026-05-10T09:30:00.000Z')).toContain(':');
  expect(dueLabel('nope')).toBe('date not set');
});
