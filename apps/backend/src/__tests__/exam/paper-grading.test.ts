import { describe, expect, it } from 'vitest';
import { gradePaperQuestions, numberedQuestions, readTypedAnswers, typedAnswersText } from '../../services/paper-grading';

const options = ['Osmosis', 'Fusion'].map((text, i) => ({ key: 'AB'[i], text }));
const questions = numberedQuestions([
  { questions: [{ type: 'mcq', question: 'Which?', marks: 1, options, answer: { text: 'B. Fusion' } }] },
  { questions: [{ type: 'long-answer', question: 'Why?', marks: 5, answer: { text: 'Light' } }] },
]);
const grade = (ai: any[], typed?: Record<string, string>, useGeneratedKey = true) => {
  const answers = typed ? readTypedAnswers('ONLINE_SUBMISSION', JSON.stringify(typed)) : null;
  const { items, unmarked } = gradePaperQuestions(questions, ai, { typed: answers, useGeneratedKey });
  return { scores: items.map((item) => [item.score, item.maxMarks]), unmarked };
};

describe('marking against the paper', () => {
  it('uses the marks of the paper and adds up parts of a question', () => {
    const ai = [{ questionNumber: 'Q1', score: 4, maxMarks: 10 }, { questionNumber: '2 (a)', score: 2 }, { questionNumber: '2 (b)', score: 1.5 }];
    expect(grade(ai)).toEqual({ scores: [[1, 1], [3.5, 5]], unmarked: [] });
  });

  it('marks multiple choice from the key, whatever the AI says, unless the teacher has their own key', () => {
    const ai = [{ questionNumber: 1, score: 1 }, { questionNumber: 2, score: 5 }];
    expect(grade(ai, { q_1: 'A', q_2: 'Sun' }).scores).toEqual([[0, 1], [5, 5]]);
    expect(grade(ai, { q_1: 'A', q_2: 'Sun' }, false).scores).toEqual([[1, 1], [5, 5]]);
  });

  it('gives a blank answer nothing and reports a question the AI skipped', () => {
    expect(grade([{ questionNumber: 2, score: 5 }], { q_1: 'B' })).toEqual({ scores: [[1, 1], [0, 5]], unmarked: [] });
    expect(grade([{ questionNumber: 1, score: 1 }], { q_1: 'B', q_2: 'Sun' })).toEqual({ scores: [[1, 1], [0, 5]], unmarked: [2] });
  });

  it('reads typed answers only from the online exam', () => {
    const typed = readTypedAnswers('ONLINE_SUBMISSION', '{"q_2":"Sun"}')!;
    expect(typedAnswersText(typed, questions)).toBe('Q1: (no answer)\n\nQ2: Sun');
    expect(readTypedAnswers('PDF', '{"q_2":"Sun"}')).toBeNull();
    expect(readTypedAnswers('ONLINE_SUBMISSION', '{"note":"Sun"}')).toBeNull();
    expect(readTypedAnswers('ONLINE_SUBMISSION', 'Sun')).toBeNull();
  });
});
