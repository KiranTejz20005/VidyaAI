import { describe, expect, it } from 'vitest';
import { draftTotal, initialDraft, planReviewSave, reviewCriteria } from '../grading-override';
import type { EvaluationDetail } from '@/types/grading.types';

const evaluation = (extra: Partial<EvaluationDetail> = {}): EvaluationDetail => ({
  id: 'e',
  submissionId: 's',
  score: 7,
  totalMarks: 10,
  generalFeedback: 'Good work.',
  version: 3,
  reviewStatus: 'PENDING_REVIEW',
  evaluatedAt: '2026-01-01T00:00:00.000Z',
  criteriaGrades: [
    { criterionId: 'a', criterionName: 'Accuracy', score: 4, maxScore: 5, explanation: '' },
    { criterionId: 'b', criterionName: '', score: 3, maxScore: 5, explanation: '' },
  ],
  ...extra,
});

describe('planReviewSave', () => {
  it('saves changed marks alone through the versioned endpoint', () => {
    const e = evaluation();
    const draft = initialDraft(e);
    draft.scores.a = '2.5';
    expect(draftTotal(e, draft)).toBe(5.5);
    expect(planReviewSave(e, draft)).toEqual({
      kind: 'criteria',
      payload: { expectedVersion: 3, reason: undefined, criteria: [{ criterionId: 'a', score: 2.5 }] },
    });
  });

  it('rejects a mark above its own maximum and an empty mark', () => {
    const e = evaluation();
    const draft = { ...initialDraft(e), scores: { a: '6', b: '' } };
    const plan = planReviewSave(e, draft);
    expect(plan).toMatchObject({ kind: 'invalid', errors: { a: 'Cannot exceed 5', b: 'Enter a score' } });
  });

  it('rejects criteria that add up to more than the total marks', () => {
    const e = evaluation({ totalMarks: 8 });
    const draft = initialDraft(e);
    draft.scores.b = '5';
    expect(planReviewSave(e, draft)).toMatchObject({ kind: 'invalid', totalError: 'The total cannot exceed 8' });
  });

  it('does nothing when nothing changed, even if the stored total is not the sum', () => {
    const e = evaluation({ score: 9 });
    expect(draftTotal(e, initialDraft(e))).toBe(9);
    expect(planReviewSave(e, initialDraft(e))).toEqual({ kind: 'unchanged' });
  });

  it('keeps the stored total when only feedback changed', () => {
    const e = evaluation({ score: 9 });
    const plan = planReviewSave(e, { ...initialDraft(e), feedback: 'Show your steps.' });
    expect(plan).toMatchObject({ kind: 'override', payload: { score: 9, teacherFeedback: 'Show your steps.' } });
  });

  it('asks for a total when there are no criteria, instead of saving 0', () => {
    const e = evaluation({ criteriaGrades: [] });
    expect(planReviewSave(e, initialDraft(e))).toEqual({ kind: 'unchanged' });
    expect(planReviewSave(e, { ...initialDraft(e), total: '11' })).toMatchObject({ kind: 'invalid', totalError: 'Cannot exceed 10' });
    expect(planReviewSave(e, { ...initialDraft(e), total: '8' })).toMatchObject({
      kind: 'override',
      payload: { score: 8, teacherFeedback: 'Good work.' },
    });
  });

  it('uses the override for published work, which the versioned endpoint refuses', () => {
    const e = evaluation({ reviewStatus: 'PUBLISHED' });
    const draft = initialDraft(e);
    draft.scores.a = '5';
    expect(planReviewSave(e, draft)).toMatchObject({
      kind: 'override',
      payload: { score: 8, criteriaGrades: [{ criterionId: 'a', score: 5 }, { criterionId: 'b', score: 3 }] },
    });
  });
});

it('takes a missing name and maximum from the rubric', () => {
  const e = evaluation({
    criteriaGrades: [{ criterionId: 'r', criterionName: '', score: 1, maxScore: 0, explanation: '' }],
    rubricCriteria: [{ id: 'r', name: 'Method', maxMarks: 4 }],
  });
  expect(reviewCriteria(e)[0]).toMatchObject({ name: 'Method', maxScore: 4 });
});
