import { describe, expect, it } from 'vitest';
import {
  applySavedMark,
  buildAssessment,
  clampMarks,
  gradingFailureMessage,
  indexAnswerRegions,
  isGraded,
  matchQuestions,
  questionCriterionIds,
  questionKey,
  studentLabel,
  submissionStatus,
} from '../grading-assessment';
import type { EvaluationDetail } from '@/types/grading.types';
import type { GeneratedPaper } from '@/types/paper.types';

const paper = {
  id: 'p',
  sections: [
    { title: 'Section A', instruction: '', questions: [{ id: 'a', question: 'Name the gas.', type: 'mcq', marks: 1, answer: 'B', options: [{ key: 'A', text: 'x' }] }] },
    { title: 'Section B', instruction: '', questions: [{ id: 'b', question: 'Explain osmosis.', type: 'short-answer', marks: 3, answer: { text: 'Water moves', explanation: 'across a membrane' } }] },
  ],
} as unknown as GeneratedPaper;

const evaluation = (extra: Partial<EvaluationDetail> = {}): EvaluationDetail => ({
  id: 'e',
  submissionId: 's',
  score: 3,
  totalMarks: 4,
  generalFeedback: 'Good work',
  evaluatedAt: '',
  version: 2,
  reviewStatus: 'PENDING_REVIEW',
  questions: [
    { questionNumber: 'Q2', score: 2, maxMarks: 3, studentAnswer: 'water', reason: 'Membrane missing' },
    { questionNumber: '1', score: 1, maxMarks: 1, studentAnswer: 'B' },
  ],
  criteriaGrades: [
    { criterionId: 'question-2', criterionName: 'Question 2', score: 2, maxScore: 3, explanation: '' },
    { criterionId: 'question-1', criterionName: 'Question 1', score: 1, maxScore: 1, explanation: '' },
  ],
  ...extra,
});

const build = (ev: EvaluationDetail, p: GeneratedPaper | null = paper) =>
  buildAssessment({
    assignment: { id: 'as', title: 'Biology test', subject: 'Biology' },
    submission: { id: 's', studentId: 'u', studentName: 'Asha Rao', fileType: 'application/pdf' },
    evaluation: ev,
    paper: p,
  });

describe('buildAssessment', () => {
  it('pairs marks by question number even when the AI lists them in another order', () => {
    const { questions, score, totalMarks } = build(evaluation());
    expect(questions.map((q) => [q.number, q.marksAwarded, q.maxMarks, q.status, q.criterionId])).toEqual([
      ['1', 1, 1, 'answered', 'question-1'],
      ['2', 2, 3, 'partial', 'question-2'],
    ]);
    expect(questions[1].suggestedSolution).toBe('Water moves\n\nacross a membrane');
    expect({ score, totalMarks }).toEqual({ score: 3, totalMarks: 4 });
  });

  it('shows the mark a teacher saved, not the original AI mark', () => {
    const ev = evaluation();
    ev.criteriaGrades[0].score = 3;
    expect(build(ev).questions[1]).toMatchObject({ marksAwarded: 3, status: 'answered' });
  });

  it('leaves missing marks missing instead of inventing them', () => {
    const { questions } = build(evaluation({ questions: [], criteriaGrades: [] }));
    expect(questions).toHaveLength(2);
    expect(questions.every((q) => q.marksAwarded === null && q.status === 'unmatched' && !q.criterionId)).toBe(true);
    expect(questions[0].aiFeedback).toMatch(/no mark/);
  });

  it('works from the AI items alone when there is no generated paper', () => {
    const { questions } = build(evaluation(), null);
    expect(questions.map((q) => q.number)).toEqual(['Q2', '1']);
    expect(build(evaluation({ questions: undefined, criteriaGrades: [] }), null).questions).toEqual([]);
  });

  it('keeps marks for questions that are not on the paper', () => {
    const ev = evaluation();
    ev.questions = [...ev.questions!, { questionNumber: '9', score: 0, maxMarks: 2, studentAnswer: 'x' }];
    const extra = build(ev).questions[2];
    expect(extra).toMatchObject({ number: '9', marksAwarded: 0, status: 'incorrect' });
  });

  it('does not offer per-question edits when a rubric was used', () => {
    const view = build(
      evaluation({
        criteriaGrades: [{ criterionId: 'rubric-1', criterionName: 'Clarity', score: 3, maxScore: 4, explanation: '' }],
        rubricCriteria: [{ id: 'rubric-1', name: 'Clarity', maxMarks: 4 }],
      }),
    );
    expect(view.usesRubric).toBe(true);
    expect(view.questions.every((q) => q.criterionId === undefined)).toBe(true);
    expect(view.questions[1].marksAwarded).toBe(2);
  });

  it('never highlights multiple choice answers and reports typed work as having no pages', () => {
    const region = (questionNumber: string) => ({ questionNumber, page: 1, topPercent: 5, leftPercent: 5, widthPercent: 50, heightPercent: 9 });
    const view = build(evaluation({ answerRegions: [region('1'), region('2')] }));
    expect(view.questions.map((q) => Boolean(q.answerRegion))).toEqual([false, true]);
    expect(view.pages).toEqual([{ pageNumber: 1, title: 'Answer sheet' }]);
    const typed = buildAssessment({ assignment: { id: 'a', title: '', subject: '' }, submission: { id: 's', studentId: 'u', fileType: 'text/plain' }, evaluation: evaluation(), paper });
    expect(typed.pages).toEqual([]);
  });
});

describe('matching helpers', () => {
  it('reads question numbers the way the server does', () => {
    expect(['Q 11 (a)', '11a', 'Answer 11.a'].map(questionKey)).toEqual(['11a', '11a', '11a']);
    expect(questionCriterionIds([{ questionNumber: 1 }, { questionNumber: '1' }, {}])).toEqual(['question-1', 'question-1-2', 'question-3']);
  });

  it('falls back to position only when numbers repeat and the lists are equally long', () => {
    expect(matchQuestions(['1', '2'], [{ questionNumber: 1 }, { questionNumber: 1 }])).toEqual([0, 1]);
    expect(matchQuestions(['1', '2', '3'], [{ questionNumber: 1 }, { questionNumber: 1 }])).toEqual([null, null, null]);
    expect(matchQuestions(['1', '2'], [{ questionNumber: 2 }, { questionNumber: 3 }])).toEqual([null, 0]);
  });

  it('ignores uncertain or broken regions and joins continuations', () => {
    const box = { topPercent: 1, leftPercent: 1, widthPercent: 10, heightPercent: 10 };
    const regions = indexAnswerRegions([
      { questionNumber: '2', page: 1, ...box },
      { questionNumber: 'Q2', page: 2, ...box },
      { questionNumber: '3', page: 1, ...box, confidence: 0.3 },
      { questionNumber: '4', page: 1, topPercent: 1 },
    ]);
    expect([...regions.keys()]).toEqual(['2']);
    expect(regions.get('2')).toMatchObject({ page: 1, spansMultiplePages: true, additionalRegions: [{ page: 2 }] });
  });
});

describe('saving a mark', () => {
  it('uses the total and version the server returned', () => {
    const next = applySavedMark(build(evaluation()), 'q-2', 0, { score: 1, version: 3 });
    expect(next).toMatchObject({ score: 1, version: 3, isOverridden: true });
    expect(next.questions[1]).toMatchObject({ marksAwarded: 0, status: 'incorrect' });
  });

  it('keeps marks between zero and the maximum', () => {
    expect([clampMarks(-1, 3), clampMarks(4, 3), clampMarks(1.256, 3), clampMarks(7, null)]).toEqual([0, 3, 1.26, 7]);
  });

  it('labels sheets uploaded without a student account', () => {
    expect(studentLabel({ studentId: 'uploaded:asha' })).toBe('asha (uploaded sheet)');
    expect(studentLabel({ studentId: 'u1', studentName: 'Asha Rao' })).toBe('Asha Rao');
  });
});

describe('grading a list of submissions', () => {
  it('treats a sheet uploaded again as ungraded even though its old evaluation exists', () => {
    expect(isGraded({ status: 'UNDER_REVIEW', evaluations: [{}] })).toBe(true);
    expect(isGraded({ status: 'SUBMITTED', evaluations: [{}] })).toBe(false);
    expect(isGraded({ status: 'GRADED', evaluations: [] })).toBe(false);
  });

  it('labels every status the server sends', () => {
    expect(['SUBMITTED', 'UNDER_REVIEW', 'GRADED', 'RESULT_PUBLISHED'].map((s) => submissionStatus(s).label)).toEqual([
      'Not graded',
      'Needs review',
      'Graded',
      'Published',
    ]);
  });

  it('names failures and says a shared reason once', () => {
    const failures = ['A', 'B', 'C', 'D'].map((name) => ({ name, reason: 'AI is unavailable.' }));
    expect(gradingFailureMessage(failures, 5)).toBe('4 of 5 could not be graded (A, B, C and 1 more): AI is unavailable.');
  });
});
