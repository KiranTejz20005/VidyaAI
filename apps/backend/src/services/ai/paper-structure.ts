import type { IAssignment } from '../../types/models.types';
import type { QuestionType } from '../../types/assignment.types';
import type { QuestionTypeBreakdown } from '../../prompts/generation.prompt';
import type { ValidatedPaper } from '../../validators/paper.validator';
import { toChoiceLetter } from '../../utils/choice-answer';

/**
 * What a paper must contain. The AI writes the questions; how many there are, of which
 * type and for how many marks is decided here, so it always matches what the teacher asked.
 */
export type PaperQuestion = ValidatedPaper['sections'][number]['questions'][number];

export interface PlannedSection {
  title: string;
  type: QuestionType;
  /** Marks of each question, in order. Its length is the number of questions. */
  marks: number[];
}

/** Part of one section, small enough for a single AI answer. */
export interface QuestionRequest {
  section: number;
  type: QuestionType;
  title: string;
  marks: number[];
}

const TYPE_TITLES: Record<QuestionType, string> = {
  mcq: 'Multiple Choice Questions',
  'true-false': 'True or False',
  'fill-blank': 'Fill in the Blanks',
  'short-answer': 'Short Answer Questions',
  'long-answer': 'Long Answer Questions',
};
const TYPES = Object.keys(TYPE_TITLES) as QuestionType[];

const isType = (value: unknown): value is QuestionType => TYPES.includes(value as QuestionType);
const wholeNumber = (value: unknown): number => Math.max(0, Math.round(Number(value)) || 0);

/** `total` split over `parts` whole numbers of at least 1; what does not divide evenly goes to the last ones. */
function spread(total: number, parts: number): number[] {
  const base = Math.max(1, Math.floor(total / parts));
  const extra = Math.max(0, total - base * parts);
  return Array.from({ length: parts }, (_, i) => base + (i >= parts - extra ? 1 : 0));
}

export function planSections(
  assignment: Pick<IAssignment, 'questionConfig' | 'totalMarks'>,
  breakdown?: QuestionTypeBreakdown[],
): PlannedSection[] {
  const rows = (Array.isArray(breakdown) ? breakdown : []).filter((row) => isType(row?.type) && wholeNumber(row.count) > 0);
  const title = (index: number, name: string) => `Section ${String.fromCharCode(65 + index)}: ${name}`;

  if (rows.length > 0) {
    return rows.map((row, i) => ({
      title: title(i, row.displayType?.trim() || TYPE_TITLES[row.type as QuestionType]),
      type: row.type as QuestionType,
      marks: Array.from({ length: wholeNumber(row.count) }, () => Math.max(1, wholeNumber(row.marksPerQuestion))),
    }));
  }

  const chosen = TYPES.filter((type) => assignment.questionConfig?.types?.includes(type));
  const count = Math.max(1, wholeNumber(assignment.questionConfig?.count) || 10);
  const types = (chosen.length > 0 ? chosen : (['short-answer'] as QuestionType[])).slice(0, count);
  const marks = spread(Math.max(1, wholeNumber(assignment.totalMarks)), count);
  let used = 0;
  return types.map((type, i) => {
    const size = Math.floor(count / types.length) + (i < count % types.length ? 1 : 0);
    const section = { title: title(i, TYPE_TITLES[type]), type, marks: marks.slice(used, used + size) };
    used += size;
    return section;
  });
}

const textKey = (question: PaperQuestion): string => question.question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The questions collected so far, placed into the planned sections. */
export class PaperDraft {
  private readonly placed: PaperQuestion[][];
  private readonly seen = new Set<string>();

  constructor(readonly plan: PlannedSection[]) {
    this.placed = plan.map(() => []);
  }

  /** Keeps the questions that fit. Wrong types, repeats and extras are left out. */
  add(questions: PaperQuestion[]): void {
    for (const question of questions) {
      const key = textKey(question);
      if (this.seen.has(key)) continue;
      const section = this.plan.findIndex((s, i) => s.type === question.type && this.placed[i].length < s.marks.length);
      if (section < 0) continue;
      this.seen.add(key);
      this.placed[section].push(question);
    }
  }

  get count(): number {
    return this.placed.reduce((sum, questions) => sum + questions.length, 0);
  }

  get requested(): number {
    return this.plan.reduce((sum, section) => sum + section.marks.length, 0);
  }

  /** What still has to be written, in requests of at most `size` questions. */
  missing(size: number): QuestionRequest[] {
    return this.plan.flatMap((section, index) => {
      const open = section.marks.slice(this.placed[index].length);
      const requests: QuestionRequest[] = [];
      for (let from = 0; from < open.length; from += size) {
        requests.push({ section: index, type: section.type, title: section.title, marks: open.slice(from, from + size) });
      }
      return requests;
    });
  }

  texts(): string[] {
    return this.placed.flat().map((question) => question.question);
  }

  build(title: string): ValidatedPaper {
    const sections = this.plan
      .map((section, index) => {
        const questions = this.placed[index].map((question, i) => ({ ...question, marks: section.marks[i] }));
        const same = questions.every((question) => question.marks === questions[0]?.marks);
        const each = questions[0]?.marks ?? 0;
        return {
          title: section.title,
          instruction: `Attempt all questions.${same ? ` Each question carries ${each} ${each === 1 ? 'mark' : 'marks'}.` : ''}`,
          questions,
        };
      })
      .filter((section) => section.questions.length > 0);
    const totalMarks = sections.flatMap((s) => s.questions).reduce((sum, question) => sum + question.marks, 0);
    return { title, totalMarks, sections } as ValidatedPaper;
  }
}

/** An AI answer in the stored form, or null when it cannot be used as an answer key. */
export function readAnswerKey(question: PaperQuestion, raw: unknown): NonNullable<PaperQuestion['answer']> | null {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : { text: raw };
  let text = String(source.text ?? '').trim();
  if (!text) return null;

  if (question.type === 'mcq') {
    const options = question.options ?? [];
    const letter = toChoiceLetter(text, options.map((option) => option.text));
    const option = options.find((o) => o.key === letter);
    if (!option) return null;
    text = `${option.key}. ${option.text}`;
  }

  const explanation = String(source.explanation ?? '').trim();
  return {
    text,
    ...(explanation ? { explanation } : {}),
    ...(Array.isArray(source.expectedConcepts) ? { expectedConcepts: source.expectedConcepts.map(String) } : {}),
    ...(Array.isArray(source.rubricCriteria) ? { rubricCriteria: source.rubricCriteria } : {}),
  };
}

export const hasAnswer = (question: { answer?: { text?: string } }): boolean => Boolean(question.answer?.text?.trim());

/** The key generated with the paper, numbered like the questions students see. */
export function answerKeyText(sections: unknown): string {
  const questions = (Array.isArray(sections) ? sections : []).flatMap((s) => (Array.isArray(s?.questions) ? s.questions : []));
  return questions
    .map((question, index) =>
      hasAnswer(question) ? `Q${index + 1} (${question.marks} marks): ${[question.answer.text, question.answer.explanation].filter(Boolean).join(' ')}` : '',
    )
    .filter(Boolean)
    .join('\n');
}

const typeOf = (name: string, options: number): QuestionType => {
  if (/mcq|multiple/i.test(name) && options > 1) return 'mcq';
  if (/true/i.test(name)) return 'true-false';
  if (/blank/i.test(name)) return 'fill-blank';
  return /long|essay|case/i.test(name) ? 'long-answer' : 'short-answer';
};

/** Sections of a paper the AI structured itself ("MCQ", "A. Osmosis"), in the form papers are stored in. */
export function readAiSections(raw: unknown): ValidatedPaper['sections'] {
  const list = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object') : [];
  let number = 0;
  return list(raw)
    .map((section) => ({
      title: String(section.title ?? '').trim() || 'Questions',
      instruction: String(section.instructions ?? section.instruction ?? '').trim(),
      questions: list(section.questions)
        .filter((q) => String(q.question ?? '').trim())
        .map((q) => {
          const options = (Array.isArray(q.options) ? q.options : []).slice(0, 4).map((option, i) => ({
            key: 'ABCD'[i],
            text: String(option?.text ?? option).replace(/^\s*\(?[A-D]\s*[).:]\s*/i, '').trim(),
          }));
          const type = typeOf(String(q.type ?? ''), options.length);
          number += 1;
          const question = {
            id: `q_${number}`,
            type,
            question: String(q.question).trim(),
            marks: Number(q.marks) > 0 ? Number(q.marks) : 1,
            difficulty: 'medium',
            bloomLevel: String(q.bloomLevel ?? 'UNDERSTAND'),
            ...(type === 'mcq' ? { options } : {}),
          } as PaperQuestion;
          const answer = readAnswerKey(question, q.answer);
          return answer ? { ...question, answer } : question;
        }),
    }))
    .filter((section) => section.questions.length > 0) as ValidatedPaper['sections'];
}
