import { describe, it, expect } from 'vitest';
import {
  sortReviewQueue,
  validateCriterionScore,
  scoreDelta,
  meanAbsDelta,
  buildCriteriaDraft,
  shortcutFor,
  indexAfterMove,
  approvableIds,
  reasonLabel,
  isVersionConflict,
  isAlreadyPublished,
  publishSummaryText,
  formatDelta,
} from '../grading-review';
import type { ReviewQueueItem } from '@/types/grading-review.types';

const item = (id: string, conf: number | null, extra: Partial<ReviewQueueItem> = {}): ReviewQueueItem => ({
  submissionId: id,
  studentId: 's',
  studentName: 'S',
  submissionStatus: 'UNDER_REVIEW',
  evaluationId: 'e' + id,
  aiConfidence: conf,
  aiScore: 5,
  score: 5,
  totalMarks: 10,
  reviewStatus: 'PENDING_REVIEW',
  flaggedReasons: [],
  isOverridden: false,
  version: 1,
  evaluatedAt: '',
  ...extra,
});

describe('sortReviewQueue', () => {
  it('orders lowest confidence first, nulls first, stable by id, without mutating', () => {
    const input = [item('d', 0.9), item('b', 0.2), item('a', null), item('c', 0.2)];
    const out = sortReviewQueue(input);
    expect(out.map((i) => i.submissionId)).toEqual(['a', 'b', 'c', 'd']);
    expect(input[0].submissionId).toBe('d');
  });
});

describe('validateCriterionScore', () => {
  it('accepts valid values', () => {
    expect(validateCriterionScore('3.5', 5)).toEqual({ ok: true, value: 3.5 });
    expect(validateCriterionScore(' 0 ', 5)).toEqual({ ok: true, value: 0 });
    expect(validateCriterionScore('5', 5)).toEqual({ ok: true, value: 5 });
  });
  it('rejects empty, negative, non-numeric, too precise, and over max', () => {
    for (const bad of ['', '-1', 'abc', '1.234', '1e3', '6']) {
      expect(validateCriterionScore(bad, 5).ok).toBe(false);
    }
  });
});

describe('delta', () => {
  it('computes signed delta and null when no AI score', () => {
    expect(scoreDelta(6, 8)).toBe(2);
    expect(scoreDelta(8.1, 8)).toBe(-0.1);
    expect(scoreDelta(null, 8)).toBeNull();
    expect(formatDelta(2)).toBe('+2');
    expect(formatDelta(0)).toBe('no change');
  });
  it('mean abs delta ignores missing ai scores', () => {
    expect(meanAbsDelta([{ aiScore: 5, score: 7 }, { aiScore: 6, score: 5 }, { aiScore: null, score: 9 }])).toBe(1.5);
    expect(meanAbsDelta([])).toBe(0);
  });
});

describe('buildCriteriaDraft', () => {
  const criteria = [
    { criterionId: 'c1', maxScore: 5, score: 3, explanation: 'ok' },
    { criterionId: 'c2', maxScore: 5, score: 4, explanation: '' },
  ];
  it('reports only changed criteria and recomputes total', () => {
    const r = buildCriteriaDraft(criteria, { c1: { score: '5', comment: 'ok' }, c2: { score: '4', comment: '' } });
    expect(r.errors).toEqual({});
    expect(r.changed).toEqual([{ criterionId: 'c1', score: 5 }]);
    expect(r.total).toBe(9);
  });
  it('collects per-criterion errors', () => {
    const r = buildCriteriaDraft(criteria, { c2: { score: '9', comment: '' } });
    expect(r.errors.c2).toMatch(/exceed/);
  });
  it('detects comment-only changes', () => {
    const r = buildCriteriaDraft(criteria, { c1: { score: '3', comment: 'better' } });
    expect(r.changed).toEqual([{ criterionId: 'c1', comment: 'better' }]);
  });
});

describe('navigation and shortcuts', () => {
  it('clamps index moves', () => {
    expect(indexAfterMove(0, -1, 3)).toBe(0);
    expect(indexAfterMove(2, 1, 3)).toBe(2);
    expect(indexAfterMove(-1, 1, 3)).toBe(0);
    expect(indexAfterMove(-1, -1, 3)).toBe(2);
    expect(indexAfterMove(0, 1, 0)).toBe(-1);
  });
  it('maps keys and ignores typing and modifiers', () => {
    expect(shortcutFor({ key: 'j', target: { tagName: 'DIV' } })).toBe('next');
    expect(shortcutFor({ key: 'k' })).toBe('prev');
    expect(shortcutFor({ key: 'a' })).toBe('approve');
    expect(shortcutFor({ key: 'a', target: { tagName: 'INPUT' } })).toBeNull();
    expect(shortcutFor({ key: 'a', ctrlKey: true })).toBeNull();
    expect(shortcutFor({ key: 'x' })).toBeNull();
  });
});

describe('misc', () => {
  it('approvableIds respects status, selection and skipFlagged', () => {
    const items = [
      item('a', 0.1, { flaggedReasons: ['X'] }),
      item('b', 0.5),
      item('c', 0.6, { reviewStatus: 'APPROVED' }),
    ];
    const sel = new Set(['a', 'b', 'c']);
    expect(approvableIds(items, sel, false)).toEqual(['a', 'b']);
    expect(approvableIds(items, sel, true)).toEqual(['b']);
  });
  it('labels reasons', () => {
    expect(reasonLabel('LOW_OCR_CONFIDENCE')).toBe('Hard-to-read handwriting');
    expect(reasonLabel('SOME_NEW_CODE')).toBe('Some new code');
  });
  it('classifies 409s', () => {
    expect(isVersionConflict({ response: { status: 409, data: { code: 'VERSION_CONFLICT' } } })).toBe(true);
    expect(isVersionConflict({ response: { status: 409, data: { code: 'ALREADY_PUBLISHED' } } })).toBe(false);
    expect(isAlreadyPublished({ response: { status: 409, data: { code: 'ALREADY_PUBLISHED' } } })).toBe(true);
    expect(isVersionConflict(new Error('x'))).toBe(false);
  });
  it('summarises publish', () => {
    expect(publishSummaryText({ published: [1, 2], alreadyPublished: [], blocked: [1] })).toBe('2 published, 1 blocked');
  });
});
