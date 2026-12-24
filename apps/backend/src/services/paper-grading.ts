import { toChoiceLetter } from '../utils/choice-answer';

/**
 * Lines the grading up with the generated paper: the questions, the answer key and the student's
 * answers all carry the same numbers, and marks per question come from the paper, not from the AI.
 */
export interface NumberedQuestion {
  number: number;
  type: string;
  text: string;
  marks: number;
  options: { key: string; text: string }[];
  answer: string;
}

type RawItem = Record<string, unknown>;

/** The paper's questions, numbered through all sections like students see them. */
export function numberedQuestions(sections: unknown): NumberedQuestion[] {
  return (Array.isArray(sections) ? sections : [])
    .flatMap((section) => (Array.isArray(section?.questions) ? section.questions : []))
    .map((question: any, index) => ({
      number: index + 1,
      type: String(question?.type ?? ''),
      text: String(question?.question ?? ''),
      marks: Number(question?.marks) || 0,
      options: (Array.isArray(question?.options) ? question.options : []).map((option: any, i: number) => ({
        key: String(option?.key ?? 'ABCDEFGH'[i]),
        text: String(option?.text ?? option),
      })),
      answer: String(question?.answer?.text ?? '').trim(),
    }));
}

export function questionPaperText(questions: NumberedQuestion[]): string {
  return questions
    .map((q) => [`Q${q.number} (${q.marks} marks): ${q.text}`, ...q.options.map((o) => `   ${o.key}. ${o.text}`)].join('\n'))
    .join('\n');
}

/** Answers typed into the online exam (`{"q_1": "B"}`) by question number, or null for any other file. */
export function readTypedAnswers(fileType: string, text: string): Map<number, string> | null {
  if (fileType !== 'ONLINE_SUBMISSION') return null;
  try {
    const entries = Object.entries(JSON.parse(text) as Record<string, unknown>).map(
      ([key, value]) => [Number(/^q_(\d+)$/.exec(key)?.[1]), String(value ?? '').trim()] as const,
    );
    return entries.length > 0 && entries.every(([number]) => number > 0) ? new Map(entries) : null;
  } catch {
    return null;
  }
}

export function typedAnswersText(answers: Map<number, string>, questions: NumberedQuestion[]): string {
  const numbers = questions.length > 0 ? questions.map((q) => q.number) : [...answers.keys()].sort((a, b) => a - b);
  return numbers.map((number) => `Q${number}: ${answers.get(number) || '(no answer)'}`).join('\n\n');
}

const questionNumber = (item: RawItem, index: number): number =>
  Number(/\d+/.exec(String(item.questionNumber ?? item.number ?? item.questionNo ?? item.qNo ?? index + 1))?.[0]);

/**
 * One item per question of the paper. Blank answers and multiple choice answers with a known key
 * are marked here; for the rest the AI's marks are used, within the question's maximum.
 * `unmarked` lists questions the AI skipped, so a teacher looks at them.
 */
export function gradePaperQuestions(
  questions: NumberedQuestion[],
  aiItems: RawItem[],
  options: { typed?: Map<number, string> | null; useGeneratedKey: boolean },
): { items: RawItem[]; unmarked: number[] } {
  const unmarked: number[] = [];
  const items = questions.map((question) => {
    const found = aiItems.filter((item, index) => questionNumber(item, index) === question.number);
    const written = options.typed ? options.typed.get(question.number) ?? '' : undefined;
    const item: RawItem = {
      ...found[0],
      questionNumber: String(question.number),
      maxMarks: question.marks,
      studentAnswer: written ?? found[0]?.studentAnswer ?? '',
      correctAnswer: (options.useGeneratedKey && question.answer) || found[0]?.correctAnswer || '',
    };
    if (written === '') return { ...item, score: 0, reason: 'No answer was given.' };

    const choices = question.options.map((option) => option.text);
    const key = options.useGeneratedKey && question.type === 'mcq' ? toChoiceLetter(question.answer, choices) : null;
    if (written && key) {
      const right = toChoiceLetter(written, choices) === key;
      const reason = right ? 'The correct option was chosen.' : `The correct option is ${question.answer}.`;
      return { ...item, score: right ? question.marks : 0, reason };
    }

    const marks = found.map((entry) => Number(entry.score ?? entry.marksAwarded ?? entry.marks));
    if (marks.length === 0 || marks.some((mark) => !Number.isFinite(mark))) {
      unmarked.push(question.number);
      return { ...item, score: 0, reason: 'The AI did not mark this question. Please mark it yourself.' };
    }
    // Parts of one question ("2 a", "2 b") are added up.
    const score = Math.min(question.marks, Math.max(0, marks.reduce((sum, mark) => sum + mark, 0)));
    return { ...item, score };
  });
  return { items, unmarked };
}
