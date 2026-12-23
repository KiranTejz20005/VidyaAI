/** Display helpers for admin screens. A missing measurement reads as missing, never as zero. */

export const NO_VALUE = '–';

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatCount(value: number | null | undefined): string {
  return isNumber(value) ? value.toLocaleString('en-US') : NO_VALUE;
}

export function formatPct(value: number | null | undefined): string {
  return isNumber(value) ? `${Math.round(value)}%` : NO_VALUE;
}

export function formatMs(value: number | null | undefined): string {
  if (!isNumber(value)) return NO_VALUE;
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`;
}

export function formatUsd(value: number | null | undefined): string {
  if (!isNumber(value)) return NO_VALUE;
  const digits = value !== 0 && Math.abs(value) < 1 ? 4 : 2;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
}

/** Time since the API process started, for example "3d 4h". */
export function formatDuration(seconds: number | null | undefined): string {
  if (!isNumber(seconds) || seconds < 0) return NO_VALUE;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return `${Math.floor(seconds)}s`;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/** Share of a plan limit that is used, clamped to 0–100; null when there is no limit to compare with. */
export function usedPercent(used: number | null | undefined, limit: number | null | undefined): number | null {
  if (!isNumber(used) || !isNumber(limit) || limit <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

export type HealthTone = 'success' | 'warning' | 'neutral';

/** Tone for a provider status. "Configured" only means a key exists, so it is not shown as healthy. */
export function providerTone(status: string | null | undefined): HealthTone {
  const s = (status ?? '').toUpperCase();
  if (s === 'OPERATIONAL' || s === 'ACTIVE') return 'success';
  if (s === 'HIGH LATENCY' || s === 'DEGRADED' || s === 'UNCONFIGURED' || s === 'SETUP_REQUIRED') return 'warning';
  return 'neutral';
}

export function humanize(value: string | null | undefined): string {
  if (!value) return NO_VALUE;
  const text = value.replace(/_/g, ' ').trim().toLowerCase();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : NO_VALUE;
}

/** Audit actions that record a refused or failed attempt. */
export function isFailedAction(action: string | null | undefined): boolean {
  return /FAIL|DENIED|BLOCKED|INVALID|LOCKED|UNAUTHORI[SZ]ED/i.test(action ?? '');
}

/** CSV text that spreadsheets read as data: cells are quoted, and a leading formula character is neutralised. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell ?? '');
          const safe = typeof cell === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
          return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(','),
    )
    .join('\r\n');
}

/** How many entries happened in the last 24 hours before `now`. */
export function countLastDay(entries: { createdAt: string }[], now: number = Date.now()): number {
  const dayAgo = now - 24 * 60 * 60 * 1000;
  return entries.filter((e) => {
    const at = new Date(e.createdAt).getTime();
    return at >= dayAgo && at <= now;
  }).length;
}

export function greeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}

const STATUS_LABELS: Record<string, string> = {
  COMPLETED: 'Generated, waiting for approval',
  PENDING_APPROVAL: 'Submitted for approval',
};

/**
 * Assessments by status, largest first. The API adds a PENDING total on top of the statuses
 * it is made of, so only the part that is not already listed is kept.
 */
export function assessmentStatusRows(byStatus: Record<string, number> | null | undefined): { status: string; label: string; count: number }[] {
  const counts = { ...(byStatus ?? {}) };
  counts.PENDING = Math.max(0, (counts.PENDING ?? 0) - (counts.PENDING_APPROVAL ?? 0) - (counts.COMPLETED ?? 0));
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => ({ status, label: STATUS_LABELS[status] ?? humanize(status), count }))
    .sort((a, b) => b.count - a.count);
}
