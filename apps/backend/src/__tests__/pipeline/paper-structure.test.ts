import { describe, expect, it } from 'vitest';
import { PaperDraft, answerKeyText, planSections, readAnswerKey, type PaperQuestion } from '../../services/ai/paper-structure';

const config = (types: string[], count: number, totalMarks: number) =>
  ({ questionConfig: { types, count, difficulty: { easy: 34, medium: 33, hard: 33 } }, totalMarks }) as any;
const question = (type: string, text: string, extra: object = {}) =>
  ({ id: text, type, question: text, marks: 50, difficulty: 'easy', bloomLevel: 'APPLY', ...extra }) as unknown as PaperQuestion;
const mcq = question('mcq', 'Which?', { options: ['Osmosis', 'Fusion', 'Decay', 'Boiling'].map((text, i) => ({ key: 'ABCD'[i], text })) });

describe('planning a paper', () => {
  it('follows the breakdown and leaves out empty or unknown rows', () => {
    const plan = planSections(config(['mcq'], 9, 9), [
      { type: 'mcq', count: 2, marksPerQuestion: 1 },
      { type: 'essay', count: 3, marksPerQuestion: 1 },
      { type: 'long-answer', count: 0, marksPerQuestion: 5 },
      { type: 'short-answer', count: 1, marksPerQuestion: 4, displayType: 'Explain' },
    ] as any);
    expect(plan.map((s) => [s.title, s.type, s.marks])).toEqual([
      ['Section A: Multiple Choice Questions', 'mcq', [1, 1]],
      ['Section B: Explain', 'short-answer', [4]],
    ]);
  });

  it('spreads questions and marks exactly when there is no breakdown', () => {
    const plan = planSections(config(['short-answer', 'mcq'], 7, 20));
    expect(plan.map((s) => [s.type, s.marks.length])).toEqual([['mcq', 4], ['short-answer', 3]]);
    expect(plan.flatMap((s) => s.marks).reduce((a, b) => a + b)).toBe(20);
  });
});

describe('collecting questions', () => {
  it('drops wrong types, repeats and extras, and asks only for what is missing', () => {
    const draft = new PaperDraft(planSections(config(['short-answer'], 3, 7)));
    draft.add([question('short-answer', 'Why?'), question('short-answer', ' why ? '), question('true-false', 'Is it?')]);
    expect(draft.count).toBe(1);
    expect(draft.missing(8)).toMatchObject([{ type: 'short-answer', marks: [2, 3] }]);
    expect(draft.missing(1)).toHaveLength(2);
    draft.add(['How?', 'When?', 'Where?'].map((text) => question('short-answer', text)));
    expect(draft.missing(8)).toEqual([]);
    const paper = draft.build('Test');
    expect(paper.totalMarks).toBe(7);
    expect(paper.sections[0].questions.map((q) => [q.question, q.marks])).toEqual([['Why?', 2], ['How?', 2], ['When?', 3]]);
  });
});

describe('answer keys', () => {
  it('turns a letter or the option text into the full option, and refuses anything else', () => {
    expect(readAnswerKey(mcq, 'b)')?.text).toBe('B. Fusion');
    expect(readAnswerKey(mcq, { text: 'osmosis', explanation: 'Water moves.' })).toMatchObject({ text: 'A. Osmosis', explanation: 'Water moves.' });
    expect(readAnswerKey(mcq, 'Gravity')).toBeNull();
    expect(readAnswerKey(question('short-answer', 'Why?'), '  ')).toBeNull();
  });

  it('numbers the key like the paper, skipping questions without an answer', () => {
    const sections = [
      { questions: [{ marks: 1, answer: { text: 'B. Fusion' } }, { marks: 1 }] },
      { questions: [{ marks: 3, answer: { text: 'Light', explanation: 'From the sun.' } }] },
    ];
    expect(answerKeyText(sections)).toBe('Q1 (1 marks): B. Fusion\nQ3 (3 marks): Light From the sun.');
    expect(answerKeyText(null)).toBe('');
  });
});
