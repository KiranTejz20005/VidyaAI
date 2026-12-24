'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Bot } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';
import { canEditCriteria, draftTotal, initialDraft, planReviewSave, reviewCriteria, type ReviewDraft } from '@/lib/grading-override';
import { isAlreadyPublished, isVersionConflict, requestErrorMessage } from '@/lib/grading-review';
import { updateCriteria } from '@/services/grading-review.service';
import { evaluateSubmission, getEvaluationResult, overrideGrade } from '@/services/grading.service';
import type { EvaluationDetail } from '@/types/grading.types';
import { SubmissionSheet } from './SubmissionSheet';

interface EvaluationReviewProps {
  submissionId: string;
  backHref: string;
  backLabel: string;
}

/** One graded submission: the student's work beside the marks, which the teacher can change. */
export function EvaluationReview({ submissionId, backHref, backLabel }: EvaluationReviewProps) {
  const router = useRouter();
  const [evaluation, setEvaluation] = useState<EvaluationDetail | null>(null);
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await getEvaluationResult(submissionId);
      setEvaluation(loaded);
      setDraft(initialDraft(loaded));
      setSubmitted(false);
    } catch (err) {
      setEvaluation(null);
      if ((err as { response?: { status?: number } })?.response?.status !== 404) {
        setLoadError(requestErrorMessage(err, 'The evaluation could not be loaded.'));
      }
    } finally {
      setLoading(false);
    }
  }, [submissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runEvaluation = async () => {
    setRunning(true);
    try {
      await evaluateSubmission(submissionId);
      await load();
    } catch (err) {
      toast.error(requestErrorMessage(err, 'The AI could not grade this submission.'));
    } finally {
      setRunning(false);
    }
  };

  const back = (
    <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={() => router.push(backHref)} style={{ paddingLeft: 0 }}>
      {backLabel}
    </Button>
  );

  if (loading) return <LoadingState lines={8} />;
  if (!evaluation || !draft) {
    return (
      <div>
        {back}
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void load()} />
        ) : running ? (
          <div role="status" className="p-12 text-center text-sm">Grading with AI. Handwritten sheets can take a minute or more.</div>
        ) : (
          <EmptyState
            icon={<Bot size={40} aria-hidden />}
            title="Not graded yet"
            description="The AI has not graded this submission, or it does not exist."
            action={() => void runEvaluation()}
            actionLabel="Grade with AI"
          />
        )}
      </div>
    );
  }

  const criteria = reviewCriteria(evaluation);
  const byCriterion = canEditCriteria(criteria);
  const total = draftTotal(evaluation, draft);
  const plan = planReviewSave(evaluation, draft);
  const invalid = submitted && plan.kind === 'invalid' ? plan : null;
  const published = evaluation.reviewStatus === 'PUBLISHED';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (plan.kind === 'invalid') return;
    if (plan.kind === 'unchanged') {
      toast('Nothing has changed');
      return;
    }
    setSaving(true);
    try {
      if (plan.kind === 'criteria') await updateCriteria(submissionId, plan.payload);
      else await overrideGrade(submissionId, plan.payload);
      toast.success('Marks saved');
      await load();
    } catch (err) {
      if (isVersionConflict(err) || isAlreadyPublished(err)) {
        toast.error('These marks changed while you were editing. Yours were not saved; the latest are shown now.', { duration: 8000 });
        await load();
      } else {
        toast.error(requestErrorMessage(err, 'The marks were not saved.'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        {back}
        <PageHeader
          title="Review marks"
          subtitle="Check the AI's marks against the student's work."
          actions={
            <>
              {evaluation.isOverridden && <Badge variant="info">Edited by teacher</Badge>}
              {published && <Badge variant="success">Published</Badge>}
              <span className="text-2xl font-bold tabular-nums" aria-label="Total marks">
                {total ?? '–'} / {evaluation.totalMarks}
              </span>
            </>
          }
        />
      </div>

      {published && (
        <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This result is published. Saving a change means it has to be approved and published again.
        </p>
      )}

      <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))]">
        <Card padding="0" style={{ overflow: 'hidden' }}>
          <h2 className="border-b border-neutral-200 p-4 text-sm font-bold">Student&apos;s work</h2>
          <SubmissionSheet
            submissionId={submissionId}
            fileUrl={evaluation.submission?.fileUrl}
            fileType={evaluation.submission?.fileType}
            pages={evaluation.pages}
            studentText={evaluation.studentText}
            studentTextError={evaluation.studentTextError}
          />
        </Card>

        <Card>
          <form onSubmit={save} noValidate className="flex flex-col gap-5">
            <h2 className="text-sm font-bold">Marks</h2>
            {!byCriterion && (
              <Input
                label={`Total marks (out of ${evaluation.totalMarks})`}
                inputMode="decimal"
                value={draft.total}
                error={invalid?.totalError}
                onChange={(e) => setDraft({ ...draft, total: e.target.value })}
              />
            )}
            {criteria.map((c) => (
              <section key={c.criterionId} aria-label={c.name} className="border-b border-neutral-200 pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="min-w-0 flex-1 text-sm font-semibold">{c.name}</h3>
                  {byCriterion ? (
                    <div className="flex items-start gap-2">
                      <div className="w-24">
                        <Input
                          aria-label={`Marks for ${c.name}, out of ${c.maxScore}`}
                          inputMode="decimal"
                          value={draft.scores[c.criterionId] ?? ''}
                          error={invalid?.errors[c.criterionId]}
                          onChange={(e) => setDraft({ ...draft, scores: { ...draft.scores, [c.criterionId]: e.target.value } })}
                        />
                      </div>
                      <span className="pt-2.5 text-sm tabular-nums text-neutral-600">/ {c.maxScore}</span>
                    </div>
                  ) : (
                    <span className="text-sm tabular-nums">{c.score}{c.maxScore > 0 && ` / ${c.maxScore}`}</span>
                  )}
                </div>
                {c.explanation && <p className="mt-2 text-sm leading-relaxed text-neutral-600">{c.explanation}</p>}
              </section>
            ))}
            {byCriterion && invalid?.totalError && <p role="alert" className="text-sm font-medium text-red-700">{invalid.totalError}</p>}

            {evaluation.generalFeedback && (
              <section>
                <h3 className="text-sm font-semibold">Current feedback</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-neutral-600">{evaluation.generalFeedback}</p>
              </section>
            )}
            <div>
              <label className="label" htmlFor="teacher-feedback">Your feedback to the student</label>
              <textarea
                id="teacher-feedback"
                className="input"
                rows={3}
                value={draft.feedback}
                onChange={(e) => setDraft({ ...draft, feedback: e.target.value })}
              />
              <p className="mt-1 text-sm text-neutral-600">Shown to the student in place of the current feedback.</p>
            </div>
            <Input
              label="Reason for the change (kept in the grading history)"
              value={draft.reason}
              onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
            />
            <Button type="submit" loading={saving}>Save marks</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
