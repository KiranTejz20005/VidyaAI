import type {
  AnswerRegion,
  AnswerSheetPage,
  AssessmentData,
  QuestionItem,
  QuestionStatus,
} from '@/components/grader/graderTypes';
import type { EvaluationDetail } from '@/types/grading.types';
import type { GeneratedPaper, Question } from '@/types/paper.types';

type Raw = Record<string, unknown>;

/** Answer regions the AI was less sure of than this are not drawn on the sheet. */
const MIN_REGION_CONFIDENCE = 0.6;
const BLANK_ANSWERS = ['unanswered', 'blank', 'left blank', 'not attempted', 'none', 'n/a'];

const first = (item: Raw, keys: string[]) =>
  keys.map((k) => item[k]).find((v) => v !== undefined && v !== null && v !== '');

const text = (item: Raw | undefined, keys: string[]): string => {
  const value = item ? first(item, keys) : undefined;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
};

const number = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** "Q 11 (a)", "11a" and "Answer 11.a" are the same question. The server builds criterion ids the same way. */
export function questionKey(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^(?:q(?:uestion)?|ans(?:wer)?)\s*[:.\-)]?\s*(?=\d)/i, '')
    .replace(/[^0-9a-z]/gi, '')
    .toLowerCase();
}

const NUMBER_KEYS = ['questionNumber', 'number', 'questionNo', 'qNo'];

/** Ids the server gives per-question marks (see `withCriterionIds` in the backend's grading-criteria). */
export function questionCriterionIds(items: readonly Raw[]): string[] {
  const used = new Set<string>();
  return items.map((item, index) => {
    const known = first(item, ['criterionId', 'criteriaId']);
    const base = known !== undefined ? String(known) : `question-${questionKey(first(item, NUMBER_KEYS) ?? index + 1)}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  });
}

/** Usable, image-anchored regions by question. Further regions of the same question become continuations. */
export function indexAnswerRegions(regions: unknown): Map<string, AnswerRegion> {
  const mapped = new Map<string, AnswerRegion>();
  if (!Array.isArray(regions)) return mapped;
  for (const raw of regions as Array<AnswerRegion & { questionNumber?: string; confidence?: number }>) {
    const key = questionKey(raw?.questionNumber);
    const box = [raw?.topPercent, raw?.leftPercent, raw?.widthPercent, raw?.heightPercent];
    if (!key || !box.every(Number.isFinite) || (raw.confidence ?? 1) < MIN_REGION_CONFIDENCE) continue;
    const region: AnswerRegion = {
      page: raw.page || 1,
      topPercent: raw.topPercent,
      leftPercent: raw.leftPercent,
      widthPercent: raw.widthPercent,
      heightPercent: raw.heightPercent,
      label: raw.label,
      additionalRegions: [...(raw.additionalRegions ?? [])],
    };
    const existing = mapped.get(key);
    if (existing) existing.additionalRegions!.push(region, ...region.additionalRegions!.splice(0));
    else mapped.set(key, region);
  }
  for (const region of mapped.values()) {
    region.spansMultiplePages = region.additionalRegions!.some((r) => r.page !== region.page);
  }
  return mapped;
}

/**
 * Pairs each paper question with the AI's item for it. Numbers decide; position is used only when
 * numbers cannot (restarting in each section, or missing) and both lists have the same length.
 */
export function matchQuestions(paperNumbers: readonly string[], items: readonly Raw[]): Array<number | null> {
  const itemKeys = items.map((item) => questionKey(first(item, [...NUMBER_KEYS, 'questionId'])));
  const paperKeys = paperNumbers.map(questionKey);
  const unambiguous = (keys: string[]) => keys.every(Boolean) && new Set(keys).size === keys.length;
  if (!unambiguous(itemKeys) || !unambiguous(paperKeys)) {
    return items.length === paperNumbers.length ? paperNumbers.map((_, i) => i) : paperNumbers.map(() => null);
  }
  return paperKeys.map((key) => {
    const index = itemKeys.indexOf(key);
    return index >= 0 ? index : null;
  });
}

function questionStatus(awarded: number | null, max: number | null, answer: string): QuestionStatus {
  if (awarded === null) return 'unmatched';
  if (max !== null && max > 0 && awarded >= max) return 'answered';
  if (awarded > 0) return 'partial';
  return !answer || BLANK_ANSWERS.includes(answer.toLowerCase()) ? 'unanswered' : 'incorrect';
}

const paperAnswer = (answer: Question['answer']): string => {
  if (!answer) return '';
  if (typeof answer === 'string') return answer;
  return [answer.text, answer.explanation].filter(Boolean).join('\n\n');
};

interface PaperQuestion {
  number: string;
  section: string;
  question: Question;
}

/** The server numbers paper questions the same way when it asks the AI for answer regions. */
function paperQuestions(paper: GeneratedPaper | null): PaperQuestion[] {
  const list: PaperQuestion[] = [];
  for (const section of paper?.sections ?? []) {
    for (const question of section.questions ?? []) {
      const own = (question as Question & { number?: string | number }).number;
      list.push({ number: String(own || list.length + 1), section: section.title, question });
    }
  }
  return list;
}

export interface BuildAssessmentInput {
  assignment: { id: string; title: string; subject: string };
  submission: { id: string; studentId: string; studentName?: string; submittedAt?: string; fileType?: string };
  evaluation: EvaluationDetail;
  paper: GeneratedPaper | null;
}

/**
 * Turns a stored evaluation into the grading view. Anything the grader did not return stays
 * visibly missing; nothing is filled in with a guess.
 */
export function buildAssessment({ assignment, submission, evaluation, paper }: BuildAssessmentInput): AssessmentData {
  const items = (evaluation.questions ?? []).filter((q): q is Raw => Boolean(q) && typeof q === 'object');
  const itemIds = questionCriterionIds(items);
  const grades = new Map(evaluation.criteriaGrades.map((g) => [g.criterionId, g]));
  const regions = indexAnswerRegions(evaluation.answerRegions);

  const toQuestion = (source: PaperQuestion | null, itemIndex: number | null, position: number): QuestionItem => {
    const item = itemIndex === null ? undefined : items[itemIndex];
    const grade = itemIndex === null ? undefined : grades.get(itemIds[itemIndex]);
    // A teacher's edit is stored on the grade; the AI's own item keeps the original mark.
    const maxMarks =
      grade && grade.maxScore > 0
        ? grade.maxScore
        : (number(item && first(item, ['maxMarks', 'maxScore'])) ?? number(source?.question.marks));
    const rawScore = grade
      ? grade.score
      : number(item && first(item, ['score', 'marksAwarded', 'awardedMarks', 'marks', 'obtainedMarks']));
    const marksAwarded = rawScore === null ? null : Math.max(0, maxMarks === null ? rawScore : Math.min(maxMarks, rawScore));
    const answer = text(item, ['studentAnswer', 'studentAnswerText', 'extractedAnswer', 'answer']);
    const questionNumber = source?.number ?? (text(item, NUMBER_KEYS) || String(position + 1));
    const questionText = source?.question.question ?? text(item, ['questionText', 'question', 'text']);
    const isMcq =
      source?.question.type === 'mcq' ||
      Boolean(source?.question.options?.length) ||
      item?.questionType === 'mcq' ||
      /\b(multiple choice|mcq|choose the correct|select one)\b/i.test(questionText);
    return {
      id: `q-${position + 1}`,
      number: questionNumber,
      text: questionText || `Question ${questionNumber}`,
      section: source?.section || undefined,
      maxMarks,
      marksAwarded,
      status: questionStatus(marksAwarded, maxMarks, answer),
      isMcq,
      aiFeedback:
        text(item, ['reason', 'explanation', 'feedback', 'aiFeedback', 'comment']) ||
        (marksAwarded === null
          ? 'The AI returned no mark for this question. Check it on the answer sheet.'
          : 'The AI gave no reason for this mark.'),
      suggestedSolution: paperAnswer(source?.question.answer) || text(item, ['correctAnswer', 'suggestedSolution']) || undefined,
      studentAnswerText: answer || undefined,
      answerRegion: isMcq ? undefined : regions.get(questionKey(questionNumber)),
      criterionId: grade && grade.maxScore > 0 ? grade.criterionId : undefined,
    };
  };

  const fromPaper = paperQuestions(paper);
  const matches = matchQuestions(fromPaper.map((q) => q.number), items);
  const matched = new Set(matches);
  const questions = fromPaper.map((q, i) => toQuestion(q, matches[i], i));
  // Items that fit no paper question still carry marks, so they are shown rather than dropped.
  items.forEach((_, i) => {
    if (!matched.has(i)) questions.push(toQuestion(null, i, questions.length));
  });

  return {
    submissionId: submission.id,
    assignmentId: assignment.id,
    title: assignment.title,
    subject: assignment.subject,
    studentName: studentLabel(submission),
    submittedAt: submission.submittedAt,
    score: evaluation.score,
    totalMarks: evaluation.totalMarks,
    generalFeedback: evaluation.generalFeedback ?? '',
    version: evaluation.version ?? null,
    isPublished: evaluation.reviewStatus === 'PUBLISHED',
    isOverridden: evaluation.isOverridden === true,
    usesRubric: (evaluation.rubricCriteria?.length ?? 0) > 0,
    questions,
    pages: sheetPages(evaluation.pages, submission.fileType),
    studentText: evaluation.studentText || undefined,
    studentTextError: evaluation.studentTextError,
  };
}

export function sheetPages(pages: unknown, fileType = ''): AnswerSheetPage[] {
  const known = Array.isArray(pages)
    ? (pages as Raw[]).map((p, i) => ({
        pageNumber: number(p?.pageNumber) ?? i + 1,
        title: text(p, ['title']) || `Page ${i + 1}`,
      }))
    : [];
  if (known.length > 0) return known;
  return /^image\/|pdf/i.test(fileType) ? [{ pageNumber: 1, title: 'Answer sheet' }] : [];
}

/** Sheets a teacher uploaded are filed under "uploaded:<file name>" because no account is attached. */
export function studentLabel(submission: { studentId: string; studentName?: string }): string {
  const name = submission.studentName?.trim() || submission.studentId;
  return name.startsWith('uploaded:') ? `${name.slice('uploaded:'.length)} (uploaded sheet)` : name;
}

/** The view after one mark was saved. The total and version come from the server's answer. */
export function applySavedMark(
  assessment: AssessmentData,
  questionId: string,
  marks: number,
  saved: { score: number; version: number },
): AssessmentData {
  return {
    ...assessment,
    score: saved.score,
    version: saved.version,
    isOverridden: true,
    questions: assessment.questions.map((q) =>
      q.id === questionId
        ? { ...q, marksAwarded: marks, status: questionStatus(marks, q.maxMarks, q.studentAnswerText ?? '') }
        : q,
    ),
  };
}

export function clampMarks(value: number, max: number | null): number {
  const rounded = Math.round(value * 100) / 100;
  return Math.max(0, max === null ? rounded : Math.min(max, rounded));
}

type GradedSubmission = { status: string; evaluations?: readonly unknown[] };

/** A sheet uploaded again goes back to SUBMITTED while its old evaluation still exists. */
export function isGraded(submission: GradedSubmission): boolean {
  return submission.status !== 'SUBMITTED' && (submission.evaluations?.length ?? 0) > 0;
}

export function submissionStatus(status: string): { label: string; variant: 'draft' | 'pending' | 'info' | 'success' } {
  switch (status) {
    case 'UNDER_REVIEW':
      return { label: 'Needs review', variant: 'pending' };
    case 'GRADED':
      return { label: 'Graded', variant: 'info' };
    case 'RESULT_PUBLISHED':
      return { label: 'Published', variant: 'success' };
    default:
      return { label: 'Not graded', variant: 'draft' };
  }
}

export interface GradingFailure {
  name: string;
  reason: string;
}

/** Names who could not be graded and why. Identical reasons are said once. */
export function gradingFailureMessage(failures: readonly GradingFailure[], total: number): string {
  const reasons = [...new Set(failures.map((f) => f.reason))];
  const shown = failures.slice(0, 3).map((f) => f.name);
  const names = failures.length > 3 ? `${shown.join(', ')} and ${failures.length - 3} more` : shown.join(', ');
  return `${failures.length} of ${total} could not be graded (${names}): ${reasons.slice(0, 2).join(' ')}`;
}
