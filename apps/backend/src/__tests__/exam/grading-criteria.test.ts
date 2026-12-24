import { describe, expect, it } from 'vitest';
import { gradeByQuestion, questionCriterionId, withCriterionIds } from '../../services/grading-criteria';
import { normalizeCriteria } from '../../services/grading-review.service';
import { serializeEvaluation } from '../../api/grading/serializers';
import { toCsv } from '../../utils/csv';

describe('grading without a rubric', () => {
  const questions = [
    { questionNumber: '1', score: 1, maxMarks: 1, reason: 'Right' },
    { questionNumber: 'Q2', score: 9, maxMarks: 5 },
    { questionNumber: '3 (a)', score: -2, maxMarks: 4 },
  ];

  it('gives each question a stable id and keeps marks within its maximum', () => {
    const result = gradeByQuestion(questions)!;
    expect(result.grades.map((g) => [g.criterionId, g.score, g.maxScore])).toEqual([
      ['question-1', 1, 1],
      ['question-2', 5, 5],
      ['question-3a', 0, 4],
    ]);
    expect(result.total).toBe(6);
  });

  it('declines to total questions with no maximum', () => {
    expect(gradeByQuestion([{ questionNumber: 1, score: 3 }])).toBeNull();
    expect(gradeByQuestion([])).toBeNull();
  });

  it('gives old rows saved without ids the same distinct ids everywhere', () => {
    const saved = [{ questionNumber: 1, score: 1 }, { questionNumber: 1, score: 2 }, { name: 'Clarity', score: 3 }];
    const ids = ['question-1', 'question-1-2', 'question-3'];
    expect(withCriterionIds(saved).map((g) => g.criterionId)).toEqual(ids);
    expect(normalizeCriteria(saved).map((g) => g.criterionId)).toEqual(ids);
    expect(serializeEvaluation({ id: 'e', criteriaGrades: saved }).criteriaGrades.map((g) => g.criterionId)).toEqual(ids);
  });

  it('leaves rubric ids alone', () => {
    expect(withCriterionIds([{ criteriaId: 'abc', name: 'Logic' }])).toMatchObject([{ criterionId: 'abc', criterionName: 'Logic' }]);
    expect(questionCriterionId('Question 11 b.')).toBe('question-11b');
  });
});

describe('CSV export', () => {
  it('quotes values and stops names being run as formulas', () => {
    expect(toCsv([['A "B"', '=cmd()', -5]])).toBe(`"A ""B""","'=cmd()","-5"\r\n`);
  });
});
