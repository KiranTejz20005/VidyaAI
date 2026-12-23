import { describe, expect, it } from 'vitest';
import { isReleased, monthlyAverages, summarizeResults, type StudentResult } from '../student-results';

const result = (overrides: Partial<StudentResult> = {}): StudentResult => ({
  id: 'r', assignmentId: 'a', title: 'Test', subject: 'Physics', totalMarks: 50, score: 40, percentage: 80, feedback: null,
  status: 'RESULT_PUBLISHED', submittedAt: '2026-05-10T09:00:00.000Z', gradedAt: null, ...overrides,
});
const hidden = result({ status: 'UNDER_REVIEW', score: null, percentage: null });

it('treats only a published result with marks as released', () => {
  expect(isReleased(result())).toBe(true);
  expect(isReleased(result({ score: 0, percentage: 0 }))).toBe(true);
  expect(isReleased(hidden)).toBe(false);
});

describe('summarizeResults', () => {
  it('does not count a result under review as 0%', () => {
    expect(summarizeResults([result(), hidden])).toEqual({ released: 1, awaiting: 1, average: 80, best: 80 });
  });
  it('has no average before the first release', () => {
    expect(summarizeResults([hidden])).toEqual({ released: 0, awaiting: 1, average: null, best: null });
  });
});

describe('monthlyAverages', () => {
  it('keeps years apart and sorts oldest first', () => {
    const months = monthlyAverages([
      result({ submittedAt: '2026-05-10T09:00:00.000Z', percentage: 60 }),
      result({ submittedAt: '2026-05-20T09:00:00.000Z', percentage: 81 }),
      result({ submittedAt: '2025-05-10T09:00:00.000Z', percentage: 40 }),
      hidden,
    ]);
    expect(months.map(({ key, average }) => [key, average])).toEqual([['2025-05', 40], ['2026-05', 71]]);
  });
});
