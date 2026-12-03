import { api } from '@/lib/api';

export type TargetType = 'tutor_message' | 'lesson_plan' | 'ai_generation';
export const TARGET_TYPES: TargetType[] = ['tutor_message', 'lesson_plan', 'ai_generation'];

export interface Counts {
  total: number;
  positive: number;
  negative: number;
  positiveRate: number;
}
export interface TargetTypeRow extends Counts {
  targetType: string;
}
export interface PromptRow extends Counts {
  promptTemplateId: string | null;
  promptVersionId: string | null;
  model: string | null;
}
export interface ModelRow extends Counts {
  model: string | null;
}
export interface TrendPoint {
  date: string;
  total: number;
  positive: number;
  negative: number;
}
export interface FeedbackSummary {
  window: { from: string; to: string };
  total: number;
  positive: number;
  negative: number;
  positiveRate: number;
  averageRating: number | null;
  byTargetType: TargetTypeRow[];
  byPromptTemplate: PromptRow[];
  byModel: ModelRow[];
  trend: TrendPoint[];
}
export interface LowRatedItem {
  id: string;
  createdAt: string;
  targetType: string;
  targetId: string;
  tags: string[];
  comment: string | null;
  promptTemplateId: string | null;
  promptVersionId: string | null;
  model: string | null;
  targetPreview: string | null;
}
export interface LowRatedPage {
  items: LowRatedItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
export interface SyncResult {
  created: number;
  skipped: number;
}

export interface Filters {
  from: string; // yyyy-mm-dd or ''
  to: string;
  targetType: string;
  model: string;
  tag: string;
  hasComment: '' | 'true' | 'false';
}
export const EMPTY_FILTERS: Filters = { from: '', to: '', targetType: '', model: '', tag: '', hasComment: '' };

/** Drops empty values so they are not sent as blank query params. */
export function compactParams(
  input: Record<string, string | number | undefined | null>
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    out[k] = typeof v === 'string' ? v.trim() : v;
  }
  return out;
}

/** `to` is an inclusive calendar day, so send the end of that day. */
export function toIsoRange(f: Pick<Filters, 'from' | 'to'>): { from?: string; to?: string } {
  const from = f.from ? new Date(`${f.from}T00:00:00.000Z`) : null;
  const to = f.to ? new Date(`${f.to}T23:59:59.999Z`) : null;
  return {
    from: from && !Number.isNaN(from.getTime()) ? from.toISOString() : undefined,
    to: to && !Number.isNaN(to.getTime()) ? to.toISOString() : undefined,
  };
}

export function summaryParams(f: Filters) {
  return compactParams({ ...toIsoRange(f), targetType: f.targetType });
}

export function lowRatedParams(f: Filters, page: number, limit = 20) {
  return compactParams({
    ...toIsoRange(f),
    targetType: f.targetType,
    model: f.model,
    tag: f.tag,
    hasComment: f.hasComment,
    page,
    limit,
  });
}

/** Mean of +1/-1 ratings, range -1..1. */
export function formatAverageRating(avg: number | null | undefined): string {
  if (avg === null || avg === undefined || Number.isNaN(avg)) return '—';
  const sign = avg > 0 ? '+' : '';
  return `${sign}${avg.toFixed(2)}`;
}

export function formatPercent(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return '—';
  return `${Math.round(rate * 1000) / 10}%`;
}

export function targetTypeLabel(t: string): string {
  return t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

const shortId = (id: string | null) => (id ? id.slice(0, 8) : null);

export function promptRowLabel(r: Pick<PromptRow, 'promptTemplateId' | 'promptVersionId'>): string {
  if (!r.promptTemplateId && !r.promptVersionId) return 'Unattributed';
  const tpl = shortId(r.promptTemplateId) ?? 'unknown';
  const ver = shortId(r.promptVersionId);
  return ver ? `${tpl} / v ${ver}` : tpl;
}

export function modelLabel(m: string | null): string {
  return m ?? 'Unknown model';
}

/** Lowest positive rate first, so the worst performers surface; ties broken by volume. */
export function sortWorstFirst<T extends Counts>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.positiveRate - b.positiveRate || b.total - a.total);
}

export function trendChartData(trend: TrendPoint[]) {
  return trend.map((p) => ({
    date: p.date,
    label: p.date.slice(5),
    positive: p.positive,
    negative: p.negative,
    positiveRate: p.total > 0 ? Math.round((p.positive / p.total) * 1000) / 10 : 0,
  }));
}

export function truncate(text: string | null | undefined, max = 140): string {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function parseSyncResult(raw: unknown): SyncResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return { created: num(r.created), skipped: num(r.skipped) };
}

export function describeSync(r: SyncResult): string {
  return `${r.created} regression case${r.created === 1 ? '' : 's'} created, ${r.skipped} skipped.`;
}

export function errorMessage(err: unknown, fallback = 'Something went wrong'): string {
  const e = err as { response?: { data?: { message?: string } }; message?: string };
  return e?.response?.data?.message ?? e?.message ?? fallback;
}

export async function fetchSummary(f: Filters): Promise<FeedbackSummary> {
  const res = await api.get('/admin/feedback/summary', { params: summaryParams(f) });
  return res.data.data;
}
export async function fetchLowRated(f: Filters, page: number): Promise<LowRatedPage> {
  const res = await api.get('/admin/feedback/low-rated', { params: lowRatedParams(f, page) });
  return res.data.data;
}
export async function syncRegressionCases(): Promise<SyncResult> {
  const res = await api.post('/admin/feedback/regression/sync');
  return parseSyncResult(res.data?.data);
}
