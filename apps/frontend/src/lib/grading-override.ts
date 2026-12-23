import { sumScores, validateCriterionScore } from '@/lib/grading-review';
import type { UpdateCriteriaPayload } from '@/types/grading-review.types';
import type { EvaluationDetail, GradeOverrideData } from '@/types/grading.types';

export interface EditableCriterion {
  criterionId: string;
  name: string;
  score: number;
  maxScore: number;
  explanation: string;
}

export interface ReviewDraft {
  scores: Record<string, string>;
  /** Used only when the criteria cannot be edited one by one. */
  total: string;
  feedback: string;
  reason: string;
}

export type ReviewSave =
  | { kind: 'invalid'; errors: Record<string, string>; totalError?: string }
  | { kind: 'unchanged' }
  | { kind: 'criteria'; payload: UpdateCriteriaPayload }
  | { kind: 'override'; payload: GradeOverrideData };

const DEFAULT_REASON = 'Changed by the teacher during review';

export function reviewCriteria(evaluation: EvaluationDetail): EditableCriterion[] {
  return (evaluation.criteriaGrades ?? []).map((grade, i) => {
    const rubric = evaluation.rubricCriteria?.find((r) => r.id === grade.criterionId);
    return {
      criterionId: grade.criterionId,
      name: grade.criterionName || rubric?.name || `Criterion ${i + 1}`,
      score: grade.score,
      maxScore: grade.maxScore || rubric?.maxMarks || 0,
      explanation: grade.explanation ?? '',
    };
  });
}

/** Marks can be edited per criterion only when every criterion says how much it is worth. */
export function canEditCriteria(criteria: readonly EditableCriterion[]): boolean {
  return criteria.length > 0 && criteria.every((c) => c.maxScore > 0);
}

export function initialDraft(evaluation: EvaluationDetail): ReviewDraft {
  return {
    scores: Object.fromEntries(reviewCriteria(evaluation).map((c) => [c.criterionId, String(c.score)])),
    total: String(evaluation.score),
    feedback: evaluation.teacherFeedback ?? '',
    reason: '',
  };
}

/** The total as it would be saved, or null while a mark is invalid. */
export function draftTotal(evaluation: EvaluationDetail, draft: ReviewDraft): number | null {
  const criteria = reviewCriteria(evaluation);
  if (!canEditCriteria(criteria)) {
    const total = validateCriterionScore(draft.total, evaluation.totalMarks);
    return total.ok ? total.value : null;
  }
  const scores: number[] = [];
  let changed = false;
  for (const c of criteria) {
    const score = validateCriterionScore(draft.scores[c.criterionId] ?? '', c.maxScore);
    if (!score.ok) return null;
    changed ||= score.value !== c.score;
    scores.push(score.value);
  }
  // An untouched evaluation keeps its stored total, which need not equal the sum of its criteria.
  return changed ? sumScores(scores) : evaluation.score;
}

/**
 * Decides how a review is saved. Marks alone go through the versioned endpoint, which refuses to
 * overwrite another grader. Feedback, a bare total and published work need the override endpoint.
 */
export function planReviewSave(evaluation: EvaluationDetail, draft: ReviewDraft): ReviewSave {
  const criteria = reviewCriteria(evaluation);
  const byCriterion = canEditCriteria(criteria);
  const errors: Record<string, string> = {};
  const edits: Array<{ criterionId: string; score: number }> = [];
  if (byCriterion) {
    for (const c of criteria) {
      const score = validateCriterionScore(draft.scores[c.criterionId] ?? '', c.maxScore);
      if (!score.ok) errors[c.criterionId] = score.error;
      else if (score.value !== c.score) edits.push({ criterionId: c.criterionId, score: score.value });
    }
  }
  const total = draftTotal(evaluation, draft);
  if (Object.keys(errors).length > 0) return { kind: 'invalid', errors };
  if (total === null) {
    const result = validateCriterionScore(draft.total, evaluation.totalMarks);
    return { kind: 'invalid', errors, totalError: result.ok ? 'Enter a valid total' : result.error };
  }
  if (total > evaluation.totalMarks) {
    return { kind: 'invalid', errors, totalError: `The total cannot exceed ${evaluation.totalMarks}` };
  }

  const feedback = draft.feedback.trim();
  const feedbackChanged = feedback !== (evaluation.teacherFeedback ?? '').trim();
  const scoreChanged = edits.length > 0 || total !== evaluation.score;
  if (!scoreChanged && !feedbackChanged) return { kind: 'unchanged' };

  const reason = draft.reason.trim();
  if (byCriterion && !feedbackChanged && evaluation.version && evaluation.reviewStatus !== 'PUBLISHED') {
    return {
      kind: 'criteria',
      payload: { expectedVersion: evaluation.version, reason: reason || undefined, criteria: edits },
    };
  }
  const edited = new Map(edits.map((e) => [e.criterionId, e.score]));
  return {
    kind: 'override',
    payload: {
      score: total,
      reason: reason || DEFAULT_REASON,
      // Without feedback the server would show the student the reason in place of the AI's feedback.
      teacherFeedback: feedback || evaluation.generalFeedback || undefined,
      criteriaGrades: evaluation.criteriaGrades.map((g) => ({ ...g, score: edited.get(g.criterionId) ?? g.score })),
    },
  };
}
