'use client';

import { Loader2, RefreshCw, XCircle, CheckCircle2, AlertCircle } from 'lucide-react';
import type { BulkEvaluateJob } from '@/types/grading.types';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Badge } from '@/design-system/Badge';
import { reasonLabel } from '@/lib/grading-review';

interface BulkJobPanelProps {
  job: BulkEvaluateJob;
  busy?: boolean;
  onCancel: () => void;
  onRetry: () => void;
}

export function jobPercent(job: Pick<BulkEvaluateJob, 'total' | 'completed' | 'failed' | 'progress'>): number {
  if (job.total > 0) return Math.min(100, Math.round(((job.completed + job.failed) / job.total) * 100));
  return Math.min(100, Math.max(0, Math.round(job.progress || 0)));
}

export function BulkJobPanel({ job, busy, onCancel, onRetry }: BulkJobPanelProps) {
  const active = job.status === 'queued' || job.status === 'processing' || job.status === 'cancelling';
  const pct = jobPercent(job);
  const canRetry = !active && (job.failed > 0 || job.status === 'failed' || job.status === 'cancelled');

  const heading =
    job.status === 'cancelling'
      ? 'Cancelling bulk grading'
      : job.status === 'cancelled'
        ? 'Bulk grading cancelled'
        : job.status === 'completed'
          ? job.failed > 0
            ? 'Bulk grading finished with failures'
            : 'Bulk grading complete'
          : job.status === 'failed'
            ? 'Bulk grading failed'
            : 'Bulk grading in progress';

  const reasons = Object.entries(job.reasonCounts ?? {});

  return (
    <Card data-testid="bulk-job-status" style={{ background: 'var(--bg-muted)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <span aria-hidden style={{ marginTop: 2, display: 'flex' }}>
          {active ? <Loader2 size={18} /> : job.failed > 0 || job.status !== 'completed' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
        </span>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div role="status" aria-live="polite" style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
            {heading}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: 4 }}>
            {job.completed} of {job.total} completed
            {job.failed > 0 ? ` · ${job.failed} failed` : ''} · {pct}%
          </div>
          <div
            role="progressbar"
            aria-label="Bulk grading progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            style={{ marginTop: 8, height: 6, borderRadius: 4, background: 'var(--border)', overflow: 'hidden' }}
          >
            <div
              style={{
                height: '100%',
                width: '100%',
                background: 'var(--brand)',
                transformOrigin: 'left center',
                transform: `scaleX(${pct / 100})`,
              }}
            />
          </div>
          {reasons.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {reasons.map(([code, n]) => (
                <Badge key={code} variant="warning">
                  {reasonLabel(code)}: {n}
                </Badge>
              ))}
            </div>
          )}
          {job.errors && job.errors.length > 0 && (
            <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
              {job.errors.slice(0, 3).map((e, i) => (
                <li key={i}>{e}</li>
              ))}
              {job.errors.length > 3 && <li>and {job.errors.length - 3} more</li>}
            </ul>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {(job.status === 'queued' || job.status === 'processing') && (
            <Button variant="outline" size="sm" onClick={onCancel} disabled={busy} aria-label="Cancel bulk grading job">
              <XCircle size={14} style={{ marginRight: 6 }} aria-hidden />
              Cancel
            </Button>
          )}
          {canRetry && (
            <Button variant="outline" size="sm" onClick={onRetry} disabled={busy} aria-label="Retry failed submissions">
              <RefreshCw size={14} style={{ marginRight: 6 }} aria-hidden />
              Retry failed
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
