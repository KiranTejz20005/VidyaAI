'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCheck, ClipboardCheck, Keyboard, RefreshCw, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  approveSubmissions,
  getReviewMetrics,
  getReviewQueue,
  publishAssessment,
} from '@/services/grading-review.service';
import type { PublishResult, ReviewMetrics, ReviewQueueItem, ReviewStatus } from '@/types/grading-review.types';
import { PageHeader } from '@/design-system/PageHeader';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Badge } from '@/design-system/Badge';
import { Dialog } from '@/design-system/Dialog';
import { EmptyState } from '@/design-system/EmptyState';
import { ErrorState } from '@/design-system/ErrorState';
import { LoadingState } from '@/design-system/LoadingState';
import { Select } from '@/design-system/Select';
import {
  approvableIds,
  confidenceTier,
  countByStatus,
  formatConfidence,
  indexAfterMove,
  publishSummaryText,
  reasonLabel,
  requestErrorMessage,
  shortcutFor,
  sortReviewQueue,
} from '@/lib/grading-review';
import { SubmissionReviewPanel } from './SubmissionReviewPanel';

const STATUS_OPTIONS = [
  { value: 'PENDING_REVIEW', label: 'Needs review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'ALL', label: 'All' },
];

const STATUS_BADGE: Record<ReviewStatus, { label: string; variant: 'pending' | 'success' | 'info' }> = {
  PENDING_REVIEW: { label: 'Needs review', variant: 'pending' },
  APPROVED: { label: 'Approved', variant: 'info' },
  PUBLISHED: { label: 'Published', variant: 'success' },
};

const CONF_COLOR = { low: '#B91C1C', medium: '#B45309', high: '#047857', unknown: 'var(--text-muted)' } as const;

function MetricTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div style={{ padding: '12px 16px', border: '1px solid var(--border)', borderRadius: 10, background: 'white' }}>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', fontWeight: 600 }}>{label}</div>
      <div className="tabular-nums" style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>
        {value}
      </div>
      {hint && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>{hint}</div>}
    </div>
  );
}

export function ReviewWorkspace({ assignmentId }: { assignmentId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [metrics, setMetrics] = useState<ReviewMetrics | null>(null);
  const [metricsError, setMetricsError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<ReviewStatus | 'ALL'>('PENDING_REVIEW');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [skipFlagged, setSkipFlagged] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<PublishResult | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const actionsRef = useRef<{ approve: () => void; edit: () => void } | null>(null);
  const requestSeq = useRef(0);

  const loadMetrics = useCallback(async () => {
    try {
      setMetrics(await getReviewMetrics(assignmentId));
      setMetricsError(false);
    } catch {
      setMetricsError(true);
    }
  }, [assignmentId]);

  const loadQueue = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getReviewQueue(assignmentId, { status, flaggedOnly, page, pageSize: 100 });
      if (seq !== requestSeq.current) return;
      // Approving a whole page can leave the current page number past the end.
      if (res.items.length === 0 && page > 1) {
        setPage(1);
        return;
      }
      setItems(sortReviewQueue(res.items));
      setTotal(res.meta.total);
      setTotalPages(res.meta.totalPages);
      setSelected(new Set());
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(requestErrorMessage(err, 'Failed to load the review queue.'));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [assignmentId, status, flaggedOnly, page]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);
  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  // Keep a valid active item.
  useEffect(() => {
    if (items.length === 0) {
      setActiveId(null);
    } else if (!activeId || !items.some((i) => i.submissionId === activeId)) {
      setActiveId(items[0].submissionId);
    }
  }, [items, activeId]);

  const activeIndex = items.findIndex((i) => i.submissionId === activeId);
  const active = activeIndex >= 0 ? items[activeIndex] : null;

  const move = useCallback(
    (delta: 1 | -1) => {
      const idx = indexAfterMove(activeIndex, delta, items.length);
      if (idx >= 0) setActiveId(items[idx].submissionId);
    },
    [activeIndex, items],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (publishOpen) return;
      const action = shortcutFor({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, target: e.target as HTMLElement | null });
      if (!action) return;
      e.preventDefault();
      if (action === 'next') move(1);
      else if (action === 'prev') move(-1);
      else if (action === 'approve') actionsRef.current?.approve();
      else if (action === 'edit') actionsRef.current?.edit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, publishOpen]);

  const registerActions = useCallback((a: { approve: () => void; edit: () => void } | null) => {
    actionsRef.current = a;
  }, []);

  const patchItem = useCallback(
    (patch: Partial<ReviewQueueItem>) => {
      if (!activeId) return;
      setItems((prev) => prev.map((i) => (i.submissionId === activeId ? { ...i, ...patch } : i)));
      void loadMetrics();
    },
    [activeId, loadMetrics],
  );

  const counts = useMemo(() => countByStatus(items), [items]);
  const toApprove = useMemo(() => approvableIds(items, selected, skipFlagged), [items, selected, skipFlagged]);
  const selectablePending = items.filter((i) => i.reviewStatus === 'PENDING_REVIEW');

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleBulkApprove = async () => {
    if (toApprove.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await approveSubmissions(assignmentId, toApprove.slice(0, 200), skipFlagged);
      const skipped = res.skipped.length;
      toast.success(`Approved ${res.approved.length}${skipped ? `, skipped ${skipped}` : ''}`);
      await Promise.all([loadQueue(), loadMetrics()]);
    } catch (err) {
      toast.error(requestErrorMessage(err, 'Bulk approve failed.'));
    } finally {
      setBulkBusy(false);
    }
  };

  const openPublish = () => {
    setPublishResult(null);
    setPublishError(null);
    setPublishOpen(true);
  };

  const confirmPublish = async () => {
    setPublishing(true);
    setPublishError(null);
    try {
      setPublishResult(await publishAssessment(assignmentId));
      void Promise.all([loadQueue(), loadMetrics()]);
    } catch (err) {
      setPublishError(requestErrorMessage(err, 'Publishing failed.'));
    } finally {
      setPublishing(false);
    }
  };

  const approvedWaiting = metrics ? Math.max(0, metrics.reviewed - metrics.published) : counts.APPROVED;

  const header = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <PageHeader title="Review queue" subtitle="Lowest AI confidence first. Approve, adjust, then publish to students." />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button variant="outline" size="sm" onClick={() => router.push(`/teacher/assessments/${assignmentId}/bulk`)}>
          Bulk grading
        </Button>
        <Button variant="outline" size="sm" onClick={() => { void loadQueue(); void loadMetrics(); }} disabled={loading} aria-label="Refresh review queue">
          <RefreshCw size={14} style={{ marginRight: 6 }} aria-hidden /> Refresh
        </Button>
        <Button variant="primary" size="sm" onClick={openPublish} disabled={approvedWaiting === 0 && !metricsError}>
          <Send size={14} style={{ marginRight: 6 }} aria-hidden /> Publish approved{approvedWaiting ? ` (${approvedWaiting})` : ''}
        </Button>
      </div>
    </div>
  );

  return (
    <div data-testid="review-workspace" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {header}

      <section aria-label="Grading quality metrics">
        {metricsError ? (
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
            Metrics are unavailable right now.{' '}
            <button type="button" onClick={() => void loadMetrics()} style={{ color: 'var(--brand)', background: 'none', border: 0, cursor: 'pointer', textDecoration: 'underline' }}>
              Retry
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
            <MetricTile label="Accepted unchanged" value={!metrics ? '...' : metrics.acceptedUnchangedPct === null ? '—' : `${Math.round(metrics.acceptedUnchangedPct)}%`} hint={metrics ? `${metrics.acceptedUnchanged} of ${metrics.reviewed} reviewed` : undefined} />
            <MetricTile label="Avg score change" value={!metrics ? '...' : metrics.meanAbsDelta === null ? '—' : metrics.meanAbsDelta.toFixed(1)} hint={metrics?.meanAbsDeltaPct != null ? `${Math.round(metrics.meanAbsDeltaPct)}% of total marks` : undefined} />
            <MetricTile label="Evaluated" value={metrics ? String(metrics.evaluated) : '...'} />
            <MetricTile label="Published" value={metrics ? String(metrics.published) : '...'} hint={metrics?.avgReviewMinutes != null ? `~${Math.round(metrics.avgReviewMinutes)} min avg review` : undefined} />
          </div>
        )}
      </section>

      <Card padding="12px 16px">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
          <div style={{ flex: '0 1 200px', minWidth: 160 }}>
            <Select label="Show" options={STATUS_OPTIONS} value={status} onChange={(e) => { setStatus(e.target.value as ReviewStatus | 'ALL'); setPage(1); }} />
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--text-sm)', minHeight: 40 }}>
            <input type="checkbox" checked={flaggedOnly} onChange={(e) => { setFlaggedOnly(e.target.checked); setPage(1); }} />
            Flagged only
          </label>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
            <Keyboard size={14} aria-hidden />
            <span>
              <kbd>j</kbd>/<kbd>k</kbd> next/prev · <kbd>a</kbd> approve · <kbd>e</kbd> edit
            </span>
          </div>
        </div>
      </Card>

      {loading && items.length === 0 ? (
        <LoadingState lines={8} />
      ) : error ? (
        <Card>
          <ErrorState message={error} onRetry={() => void loadQueue()} />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardCheck size={48} aria-hidden />}
            title={status === 'PENDING_REVIEW' ? 'Nothing waiting for review' : 'No submissions match'}
            description={
              status === 'PENDING_REVIEW'
                ? 'AI-graded submissions will show up here once they are evaluated.'
                : 'Try a different filter.'
            }
          />
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 20, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, gridColumn: 'span 1', maxWidth: '100%' }}>
            <Card padding="0">
              <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--text-sm)' }}>
                  <input
                    type="checkbox"
                    aria-label="Select all pending submissions"
                    checked={selectablePending.length > 0 && selectablePending.every((i) => selected.has(i.submissionId))}
                    disabled={selectablePending.length === 0}
                    onChange={(e) => setSelected(e.target.checked ? new Set(selectablePending.map((i) => i.submissionId)) : new Set())}
                  />
                  {items.length}
                  {total > items.length ? ` of ${total}` : ''} shown
                </label>
                <Button size="sm" variant="outline" onClick={() => void handleBulkApprove()} disabled={toApprove.length === 0 || bulkBusy} loading={bulkBusy}>
                  <CheckCheck size={14} style={{ marginRight: 6 }} aria-hidden /> Approve selected ({toApprove.length})
                </Button>
              </div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 14px', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border)' }}>
                <input type="checkbox" checked={skipFlagged} onChange={(e) => setSkipFlagged(e.target.checked)} />
                Skip flagged submissions when bulk approving
              </label>
              <ul role="listbox" aria-label="Submissions to review" style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 'min(70vh, 640px)', overflowY: 'auto' }}>
                {items.map((i) => {
                  const tier = confidenceTier(i.aiConfidence);
                  const isActive = i.submissionId === activeId;
                  const badge = STATUS_BADGE[i.reviewStatus];
                  return (
                    <li key={i.submissionId} role="option" aria-selected={isActive} style={{ borderBottom: '1px solid var(--border)', background: isActive ? 'var(--bg-muted)' : undefined, display: 'flex', alignItems: 'stretch' }}>
                      <label style={{ padding: '0 0 0 14px', display: 'flex', alignItems: 'center' }}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${i.studentName}`}
                          checked={selected.has(i.submissionId)}
                          disabled={i.reviewStatus !== 'PENDING_REVIEW'}
                          onChange={() => toggle(i.submissionId)}
                        />
                      </label>
                      <button
                        type="button"
                        data-testid={`review-row-${i.submissionId}`}
                        onClick={() => setActiveId(i.submissionId)}
                        style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 0, padding: '12px 14px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6 }}
                      >
                        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.studentName}</span>
                          <span className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: CONF_COLOR[tier], fontWeight: 700 }}>
                            {formatConfidence(i.aiConfidence)}
                          </span>
                        </span>
                        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          {i.flaggedReasons.slice(0, 2).map((r) => (
                            <Badge key={r} variant="warning">
                              <AlertTriangle size={10} aria-hidden /> {reasonLabel(r)}
                            </Badge>
                          ))}
                          {i.flaggedReasons.length > 2 && <Badge variant="draft">+{i.flaggedReasons.length - 2}</Badge>}
                        </span>
                        <span className="tabular-nums" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                          {i.score} / {i.totalMarks}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {totalPages > 1 && (
                <nav aria-label="Review queue pages" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 14px', fontSize: 'var(--text-xs)' }}>
                  <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</Button>
                  <span className="tabular-nums">Page {page} of {totalPages}</span>
                  <Button size="sm" variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)}>Next</Button>
                </nav>
              )}
            </Card>
          </div>

          <div style={{ minWidth: 0, gridColumn: 'span 1' }}>
            {active ? (
              <SubmissionReviewPanel
                key={active.submissionId}
                item={active}
                onItemChanged={patchItem}
                onReloadQueue={() => { void loadQueue(); void loadMetrics(); }}
                registerActions={registerActions}
              />
            ) : null}
          </div>
        </div>
      )}

      <Dialog
        open={publishOpen}
        onClose={() => { if (!publishing) setPublishOpen(false); }}
        title={publishResult ? 'Publish summary' : 'Publish approved results?'}
        size="sm"
        footer={
          publishResult ? (
            <Button variant="primary" onClick={() => setPublishOpen(false)}>Done</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setPublishOpen(false)} disabled={publishing}>Cancel</Button>
              <Button variant="primary" onClick={() => void confirmPublish()} loading={publishing} disabled={publishing}>
                Publish
              </Button>
            </>
          )
        }
      >
        <div role="alertdialog" aria-label="Publish results" aria-live="polite" style={{ fontSize: 'var(--text-sm)', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {publishResult ? (
            <>
              <p style={{ margin: '0 0 8px', fontWeight: 600, color: 'var(--text-primary)' }}>{publishSummaryText(publishResult)}</p>
              {publishResult.blocked.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {publishResult.blocked.slice(0, 5).map((b) => (
                    <li key={b.submissionId}>{items.find((i) => i.submissionId === b.submissionId)?.studentName ?? b.submissionId}: {b.reason}</li>
                  ))}
                  {publishResult.blocked.length > 5 && <li>and {publishResult.blocked.length - 5} more</li>}
                </ul>
              )}
            </>
          ) : (
            <>
              <p style={{ margin: '0 0 8px' }}>
                {approvedWaiting} approved result{approvedWaiting === 1 ? '' : 's'} will become visible to students, who will be notified.
                Submissions still awaiting review are not published.
              </p>
              <p style={{ margin: 0 }}>Published results cannot be edited.</p>
              {publishError && <p role="alert" style={{ margin: '8px 0 0', color: '#B91C1C' }}>{publishError}</p>}
            </>
          )}
        </div>
      </Dialog>
    </div>
  );
}
