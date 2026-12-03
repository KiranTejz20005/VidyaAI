import type { ReviewQueueItem, ReviewStatus } from '@/types/grading-review.types';

/** Low-confidence reason codes -> human labels. Unknown codes are humanised, never dropped. */
const REASON_LABELS: Record<string, string> = {
  LOW_OCR_CONFIDENCE: 'Hard-to-read handwriting',
  LOW_CONFIDENCE: 'Low AI confidence',
  LOW_AI_CONFIDENCE: 'Low AI confidence',
  MISSING_ANSWER: 'Answer missing',
  UNMAPPED_ANSWER: 'Answer not matched to a question',
  RUBRIC_AMBIGUOUS: 'Ambiguous rubric match',
  PARSE_FAILURE: 'Could not parse AI output',
  MODEL_DISAGREEMENT: 'Models disagree',
};

export function reasonLabel(code: string): string {
  const known = REASON_LABELS[code];
  if (known) return known;
  const words = code.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Flagged';
}

export function confidenceTier(c: number | null): 'unknown' | 'low' | 'medium' | 'high' {
  if (c === null || !Number.isFinite(c)) return 'unknown';
  if (c < 0.5) return 'low';
  if (c < 0.75) return 'medium';
  return 'high';
}

export function formatConfidence(c: number | null): string {
  return c === null || !Number.isFinite(c) ? 'n/a' : `${Math.round(c * 100)}%`;
}

/** Lowest confidence first, unknown (null) confidence first of all, then stable by submissionId. */
export function sortReviewQueue(items: readonly ReviewQueueItem[]): ReviewQueueItem[] {
  return [...items].sort((a, b) => {
    const ac = a.aiConfidence;
    const bc = b.aiConfidence;
    if (ac === null && bc !== null) return -1;
    if (ac !== null && bc === null) return 1;
    if (ac !== null && bc !== null && ac !== bc) return ac - bc;
    return a.submissionId.localeCompare(b.submissionId);
  });
}

export type ScoreValidation = { ok: true; value: number } | { ok: false; error: string };

/** Validate raw text input for a criterion score. Allows decimals up to 2dp. */
export function validateCriterionScore(raw: string, maxScore: number): ScoreValidation {
  const text = raw.trim();
  if (text === '') return { ok: false, error: 'Enter a score' };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, error: 'Use a non-negative number (max 2 decimals)' };
  const value = Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: 'Enter a valid number' };
  if (value > maxScore) return { ok: false, error: `Cannot exceed ${maxScore}` };
  return { ok: true, value };
}

export function roundMarks(n: number): number {
  return Math.round(n * 100) / 100;
}

export function sumScores(scores: readonly number[]): number {
  return roundMarks(scores.reduce((a, b) => a + b, 0));
}

/** Signed difference between the teacher's total and the AI's original total. null when no AI score. */
export function scoreDelta(aiScore: number | null | undefined, finalScore: number): number | null {
  if (aiScore === null || aiScore === undefined || !Number.isFinite(aiScore)) return null;
  return roundMarks(finalScore - aiScore);
}

export function formatDelta(delta: number | null): string {
  if (delta === null) return 'n/a';
  if (delta === 0) return 'no change';
  return `${delta > 0 ? '+' : ''}${delta}`;
}

export function meanAbsDelta(pairs: ReadonlyArray<{ aiScore: number | null; score: number }>): number {
  const deltas = pairs
    .map((p) => scoreDelta(p.aiScore, p.score))
    .filter((d): d is number => d !== null)
    .map(Math.abs);
  return deltas.length ? roundMarks(deltas.reduce((a, b) => a + b, 0) / deltas.length) : 0;
}

export interface DraftEdit {
  score: string;
  comment: string;
}

export interface DraftBuildResult {
  errors: Record<string, string>;
  /** Only criteria whose score/comment differ from the original. */
  changed: Array<{ criterionId: string; score?: number; comment?: string }>;
  total: number;
}

export function buildCriteriaDraft(
  criteria: ReadonlyArray<{ criterionId: string; maxScore: number; score: number; explanation?: string }>,
  drafts: Readonly<Record<string, DraftEdit | undefined>>,
): DraftBuildResult {
  const errors: Record<string, string> = {};
  const changed: DraftBuildResult['changed'] = [];
  const totals: number[] = [];
  for (const c of criteria) {
    const d = drafts[c.criterionId];
    let score = c.score;
    const entry: { criterionId: string; score?: number; comment?: string } = { criterionId: c.criterionId };
    if (d) {
      const v = validateCriterionScore(d.score, c.maxScore);
      if (!v.ok) errors[c.criterionId] = v.error;
      else {
        score = v.value;
        if (v.value !== c.score) entry.score = v.value;
      }
      if (d.comment.trim() !== (c.explanation ?? '').trim()) entry.comment = d.comment.trim();
    }
    totals.push(score);
    if (entry.score !== undefined || entry.comment !== undefined) changed.push(entry);
  }
  return { errors, changed, total: sumScores(totals) };
}

type HttpErr = { response?: { status?: number; data?: { code?: string; error?: { code?: string } | string } } };

function errCode(err: unknown): string | undefined {
  const data = (err as HttpErr)?.response?.data;
  if (!data) return undefined;
  if (typeof data.code === 'string') return data.code;
  if (data.error && typeof data.error === 'object') return data.error.code;
  return undefined;
}

export function isAlreadyPublished(err: unknown): boolean {
  return (err as HttpErr)?.response?.status === 409 && errCode(err) === 'ALREADY_PUBLISHED';
}

/** Optimistic-lock failure: 409 that is not the already-published guard. */
export function isVersionConflict(err: unknown): boolean {
  return (err as HttpErr)?.response?.status === 409 && !isAlreadyPublished(err);
}

export function indexAfterMove(current: number, delta: 1 | -1, length: number): number {
  if (length === 0) return -1;
  if (current < 0) return delta === 1 ? 0 : length - 1;
  return Math.min(length - 1, Math.max(0, current + delta));
}

export type ReviewShortcut = 'next' | 'prev' | 'approve' | 'edit' | null;

/** Map a key event to a review action. Ignored while typing in a field or with modifiers. */
export function shortcutFor(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: { tagName?: string; isContentEditable?: boolean } | null;
}): ReviewShortcut {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const tag = e.target?.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || e.target?.isContentEditable) {
    return null;
  }
  switch (e.key) {
    case 'j':
    case 'ArrowDown':
      return 'next';
    case 'k':
    case 'ArrowUp':
      return 'prev';
    case 'a':
      return 'approve';
    case 'e':
      return 'edit';
    default:
      return null;
  }
}

export function approvableIds(
  items: readonly ReviewQueueItem[],
  selected: ReadonlySet<string>,
  skipFlagged: boolean,
): string[] {
  return items
    .filter((i) => selected.has(i.submissionId) && i.reviewStatus === 'PENDING_REVIEW')
    .filter((i) => !(skipFlagged && i.flaggedReasons.length > 0))
    .map((i) => i.submissionId);
}

export function countByStatus(items: readonly ReviewQueueItem[]): Record<ReviewStatus, number> {
  const out: Record<ReviewStatus, number> = { PENDING_REVIEW: 0, APPROVED: 0, PUBLISHED: 0 };
  for (const i of items) out[i.reviewStatus] += 1;
  return out;
}

export function publishSummaryText(r: {
  published: unknown[];
  alreadyPublished: unknown[];
  blocked: unknown[];
}): string {
  const parts = [`${r.published.length} published`];
  if (r.alreadyPublished.length) parts.push(`${r.alreadyPublished.length} already published`);
  if (r.blocked.length) parts.push(`${r.blocked.length} blocked`);
  return parts.join(', ');
}
