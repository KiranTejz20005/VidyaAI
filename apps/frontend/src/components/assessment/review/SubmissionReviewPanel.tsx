'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, FileText, Pencil, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { getEvaluationResult } from '@/services/grading.service';
import { approveSubmission, updateCriteria } from '@/services/grading-review.service';
import type { Evaluation } from '@/types/grading.types';
import type { ReviewQueueItem } from '@/types/grading-review.types';
import { Button } from '@/design-system/Button';
import { Card } from '@/design-system/Card';
import { Badge } from '@/design-system/Badge';
import { Skeleton } from '@/design-system/LoadingState';
import { ErrorState } from '@/design-system/ErrorState';
import { resolveAssetUrl } from '@/utils/url';
import {
  buildCriteriaDraft,
  confidenceTier,
  formatConfidence,
  formatDelta,
  isAlreadyPublished,
  isVersionConflict,
  reasonLabel,
  scoreDelta,
  type DraftEdit,
} from '@/lib/grading-review';

interface PanelProps {
  item: ReviewQueueItem;
  /** Called with the new queue snapshot fields after a successful save/approve. */
  onItemChanged: (patch: Partial<ReviewQueueItem>) => void;
  /** Ask the parent to reload the queue (after a version conflict). */
  onReloadQueue: () => void;
  registerActions: (a: { approve: () => void; edit: () => void } | null) => void;
}

type EvalDetail = Evaluation & {
  pages?: unknown;
  submission?: { id: string; fileUrl: string; fileType: string };
  isOverridden?: boolean;
};

const CONF_VARIANT = { low: 'error', medium: 'warning', high: 'success', unknown: 'draft' } as const;

export function SubmissionReviewPanel({ item, onItemChanged, onReloadQueue, registerActions }: PanelProps) {
  const [detail, setDetail] = useState<EvalDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, DraftEdit>>({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setDetail((await getEvaluationResult(item.submissionId)) as EvalDetail);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      setLoadError(status === 404 ? 'No evaluation exists for this submission yet.' : 'Failed to load evaluation details.');
    } finally {
      setLoading(false);
    }
  }, [item.submissionId]);

  // Reset local state when switching submissions or when the version changes server-side.
  useEffect(() => {
    setEditing(false);
    setDrafts({});
    setReason('');
    setConflict(false);
    setShowErrors(false);
    void load();
  }, [item.submissionId, load]);

  const criteria = useMemo(() => {
    if (!detail) return [];
    return (detail.criteriaGrades ?? []).map((cg, idx) => {
      const rc = detail.rubricCriteria?.find((r) => r.id === cg.criterionId);
      return {
        criterionId: cg.criterionId,
        name: cg.criterionName || rc?.name || `Criterion ${idx + 1}`,
        maxScore: cg.maxScore || rc?.maxMarks || 0,
        score: cg.score,
        explanation: cg.explanation ?? '',
      };
    });
  }, [detail]);

  const draft = useMemo(() => buildCriteriaDraft(criteria, editing ? drafts : {}), [criteria, drafts, editing]);
  const hasErrors = Object.keys(draft.errors).length > 0;
  const finalTotal = editing ? draft.total : item.score;
  const delta = scoreDelta(item.aiScore, finalTotal);
  const isPublished = item.reviewStatus === 'PUBLISHED';

  const startEdit = useCallback(() => {
    if (isPublished || criteria.length === 0) return;
    setDrafts(Object.fromEntries(criteria.map((c) => [c.criterionId, { score: String(c.score), comment: c.explanation }])));
    setEditing(true);
    setShowErrors(false);
    setTimeout(() => firstInputRef.current?.focus(), 0);
  }, [criteria, isPublished]);

  const handleSave = useCallback(async () => {
    setShowErrors(true);
    if (hasErrors) return;
    if (draft.changed.length === 0) {
      toast('No changes to save');
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const updated = await updateCriteria(item.submissionId, {
        expectedVersion: item.version,
        reason: reason.trim() || undefined,
        criteria: draft.changed,
      });
      onItemChanged({
        score: updated.score ?? draft.total,
        version: updated.version ?? item.version + 1,
        isOverridden: true,
        reviewStatus: 'PENDING_REVIEW',
      });
      toast.success('Grade updated. Approve it when you are happy.');
      setEditing(false);
      setConflict(false);
      void load();
    } catch (err) {
      if (isVersionConflict(err)) {
        setConflict(true);
      } else if (isAlreadyPublished(err)) {
        toast.error('This result is already published and cannot be edited.');
        onReloadQueue();
      } else {
        const e = err as { response?: { data?: { error?: string; message?: string } } };
        toast.error(e.response?.data?.message || (typeof e.response?.data?.error === 'string' ? e.response.data.error : '') || 'Failed to save grade');
      }
    } finally {
      setSaving(false);
    }
  }, [draft, hasErrors, item.submissionId, item.version, load, onItemChanged, onReloadQueue, reason]);

  const handleApprove = useCallback(async () => {
    if (editing || isPublished || item.reviewStatus === 'APPROVED') return;
    try {
      await approveSubmission(item.submissionId, item.version);
      onItemChanged({ reviewStatus: 'APPROVED', version: item.version + 1 });
      toast.success(`Approved ${item.studentName}`);
    } catch (err) {
      if (isVersionConflict(err)) setConflict(true);
      else toast.error('Failed to approve');
    }
  }, [editing, isPublished, item, onItemChanged]);

  useEffect(() => {
    registerActions({ approve: () => void handleApprove(), edit: startEdit });
    return () => registerActions(null);
  }, [handleApprove, startEdit, registerActions]);

  const reloadAfterConflict = () => {
    setConflict(false);
    setEditing(false);
    onReloadQueue();
    void load();
  };

  if (loading) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading submission" style={{ display: 'grid', gap: 16 }}>
        <Skeleton height={28} width="50%" radius={8} />
        <Skeleton height={320} radius={12} />
      </div>
    );
  }
  if (loadError) return <ErrorState message={loadError} onRetry={() => void load()} />;
  if (!detail) return null;

  const fileUrl = detail.submission?.fileUrl ? resolveAssetUrl(detail.submission.fileUrl) : '';
  const fileType = (detail.submission?.fileType ?? '').toLowerCase();
  const isImage = fileType.startsWith('image') || /\.(png|jpe?g|webp|gif)$/i.test(fileUrl);
  const tier = confidenceTier(item.aiConfidence);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 700 }}>{item.studentName}</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            <Badge variant={CONF_VARIANT[tier]}>AI confidence {formatConfidence(item.aiConfidence)}</Badge>
            {item.flaggedReasons.map((r) => (
              <Badge key={r} variant="warning">
                <AlertTriangle size={11} aria-hidden /> {reasonLabel(r)}
              </Badge>
            ))}
            {item.isOverridden && <Badge variant="info">Edited by teacher</Badge>}
            {item.reviewStatus === 'APPROVED' && <Badge variant="success">Approved</Badge>}
            {isPublished && <Badge variant="success">Published</Badge>}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="tabular-nums" style={{ fontSize: 24, fontWeight: 800 }} aria-label="Final score">
            {finalTotal} / {item.totalMarks}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
            AI {item.aiScore ?? 'n/a'} · change {formatDelta(delta)}
          </div>
        </div>
      </div>

      {conflict && (
        <div
          role="alert"
          style={{ border: '1px solid #F59E0B', background: '#FFFBEB', borderRadius: 8, padding: 12, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}
        >
          <AlertTriangle size={18} color="#B45309" aria-hidden />
          <div style={{ flex: '1 1 220px', fontSize: 'var(--text-sm)', color: '#92400E' }}>
            Someone else changed this grade while you were editing. Your edits were not saved. Reload to see the latest
            version, then re-apply your changes.
          </div>
          <Button size="sm" variant="primary" onClick={reloadAfterConflict}>
            <RefreshCw size={14} style={{ marginRight: 6 }} aria-hidden /> Reload latest
          </Button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16, alignItems: 'start' }}>
        <Card padding="0" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600, fontSize: 'var(--text-sm)' }}>
            <FileText size={16} aria-hidden /> Student answer
          </div>
          <div style={{ maxHeight: 'min(60vh, 560px)', overflowY: 'auto' }}>
            {fileUrl &&
              (isImage ? (
                <img src={fileUrl} alt={`Scanned answer sheet from ${item.studentName}`} style={{ width: '100%', display: 'block' }} />
              ) : (
                <iframe title={`Answer sheet from ${item.studentName}`} src={fileUrl} style={{ width: '100%', height: 360, border: 0 }} />
              ))}
            <div style={{ padding: 16, borderTop: fileUrl ? '1px solid var(--border)' : undefined }}>
              <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                Extracted text
              </div>
              <div style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)', lineHeight: 1.6 }}>
                {detail.studentText || <span style={{ color: 'var(--text-muted)' }}>No text could be extracted.</span>}
              </div>
            </div>
          </div>
        </Card>

        <Card padding="0" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600, fontSize: 'var(--text-sm)' }}>
              <Bot size={16} aria-hidden /> Score by criterion
            </span>
            {!editing && !isPublished && criteria.length > 0 && (
              <Button size="sm" variant="outline" onClick={startEdit} aria-keyshortcuts="e">
                <Pencil size={14} style={{ marginRight: 6 }} aria-hidden /> Edit scores
              </Button>
            )}
          </div>
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 'min(60vh, 560px)', overflowY: 'auto' }}>
            {criteria.length === 0 && (
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>
                No per-criterion breakdown is available for this evaluation.
              </p>
            )}
            {criteria.map((c, idx) => {
              const d = drafts[c.criterionId];
              const err = editing ? draft.errors[c.criterionId] : undefined;
              const errId = `err-${c.criterionId}`;
              return (
                <div key={c.criterionId} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>{c.name}</span>
                    <span className="tabular-nums" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                      AI: {c.score} / {c.maxScore}
                    </span>
                  </div>
                  {c.explanation && !editing && (
                    <p style={{ margin: '8px 0 0', fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      {c.explanation}
                    </p>
                  )}
                  {editing && d && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(80px, 110px) 1fr', gap: 10, marginTop: 10 }}>
                      <div>
                        <label htmlFor={`score-${c.criterionId}`} style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: 4 }}>
                          Score (max {c.maxScore})
                        </label>
                        <input
                          id={`score-${c.criterionId}`}
                          ref={idx === 0 ? firstInputRef : undefined}
                          inputMode="decimal"
                          value={d.score}
                          aria-invalid={err ? true : undefined}
                          aria-describedby={err ? errId : undefined}
                          onChange={(e) => setDrafts((p) => ({ ...p, [c.criterionId]: { ...d, score: e.target.value } }))}
                          style={{ width: '100%', padding: '8px 10px', border: `1px solid ${err ? '#DC2626' : 'var(--border)'}`, borderRadius: 6 }}
                        />
                        {err && (
                          <div id={errId} role="alert" style={{ color: '#B91C1C', fontSize: 'var(--text-xs)', marginTop: 4 }}>
                            {err}
                          </div>
                        )}
                      </div>
                      <div>
                        <label htmlFor={`comment-${c.criterionId}`} style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: 4 }}>
                          Feedback
                        </label>
                        <textarea
                          id={`comment-${c.criterionId}`}
                          rows={2}
                          value={d.comment}
                          onChange={(e) => setDrafts((p) => ({ ...p, [c.criterionId]: { ...d, comment: e.target.value } }))}
                          style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, resize: 'vertical' }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {editing && (
              <div>
                <label htmlFor="override-reason" style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: 4 }}>
                  Reason for change (recommended)
                </label>
                <input
                  id="override-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. valid alternate method"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6 }}
                />
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
                  <Button size="sm" variant="outline" onClick={() => setEditing(false)} disabled={saving}>
                    Cancel
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => void handleSave()} loading={saving} disabled={saving || (showErrors && hasErrors)}>
                    Save changes
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {!editing && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button
            variant="primary"
            onClick={() => void handleApprove()}
            disabled={isPublished || item.reviewStatus === 'APPROVED'}
            aria-keyshortcuts="a"
          >
            <CheckCircle2 size={16} style={{ marginRight: 8 }} aria-hidden />
            {item.reviewStatus === 'APPROVED' ? 'Approved' : isPublished ? 'Published' : 'Approve'}
          </Button>
          {item.reviewStatus === 'PENDING_REVIEW' && item.isOverridden && (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>Edited grades need re-approval.</span>
          )}
        </div>
      )}
    </div>
  );
}
