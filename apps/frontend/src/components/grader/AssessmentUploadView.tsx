'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, FileText, Settings2, Users } from 'lucide-react';
import { Badge, Button, Card, ErrorState, LoadingState } from '@/design-system';
import { isGraded, studentLabel, submissionStatus } from '@/lib/grading-assessment';
import type { Submission } from '@/types/grading.types';
import type { GeneratedPaper } from '@/types/paper.types';

interface AssessmentUploadViewProps {
  assignment: { id: string; title: string };
  paper: GeneratedPaper | null;
  paperLoading: boolean;
  paperError: string | null;
  submissions: Submission[];
  submissionsLoading: boolean;
  submissionsError: string | null;
  busy: boolean;
  onBack: () => void;
  onOpenSetup: () => void;
  onRetrySubmissions: () => void;
  /** Grades whatever is not graded yet, then opens the first of these submissions. */
  onOpen: (submissionIds: string[]) => void;
  /** Runs the AI on these submissions, replacing marks they already have. */
  onGrade: (submissionIds: string[]) => void;
}

export function AssessmentUploadView({
  assignment,
  paper,
  paperLoading,
  paperError,
  submissions,
  submissionsLoading,
  submissionsError,
  busy,
  onBack,
  onOpenSetup,
  onRetrySubmissions,
  onOpen,
  onGrade,
}: AssessmentUploadViewProps) {
  const [showPaper, setShowPaper] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const selected = submissions.filter((s) => selectedIds.includes(s.id));
  const selectedUngraded = selected.filter((s) => !isGraded(s));
  const allUngraded = submissions.filter((s) => !isGraded(s));
  const questionCount = paper?.sections.reduce((n, s) => n + s.questions.length, 0) ?? 0;

  const toggle = (id: string, checked: boolean) =>
    setSelectedIds((current) => (checked ? [...current, id] : current.filter((other) => other !== id)));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 pb-10" id="assessment-upload-view">
      <div>
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={onBack} style={{ paddingLeft: 0 }}>
          Back to assignments
        </Button>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="page-title">{assignment.title}</h1>
            <p className="page-subtitle">Choose the submissions to grade with AI, then check the marks.</p>
          </div>
          <Button variant="secondary" icon={<Settings2 size={16} />} onClick={onOpenSetup}>
            Grading setup and uploads
          </Button>
        </div>
        <nav aria-label="Assessment pages" className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          {[
            ['submissions', 'All submissions'],
            ['bulk', 'Bulk grading'],
            ['review', 'Review and publish'],
          ].map(([path, label]) => (
            <Link key={path} href={`/teacher/assessments/${assignment.id}/${path}`} className="ds-focus py-1 underline underline-offset-4">
              {label}
            </Link>
          ))}
        </nav>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <FileText size={20} aria-hidden />
            <div className="min-w-0">
              <h2 className="text-sm font-bold">Question paper</h2>
              <p className="text-sm text-neutral-600">
                {paperLoading
                  ? 'Loading the paper…'
                  : paper
                    ? `${paper.title} · ${questionCount} questions`
                    : (paperError ?? 'No paper was generated here. Upload one, or an answer key, in Grading setup.')}
              </p>
            </div>
          </div>
          {paper && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showPaper}
              onClick={() => setShowPaper((open) => !open)}
              icon={showPaper ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            >
              {showPaper ? 'Hide' : 'Preview'}
            </Button>
          )}
        </div>
        {showPaper && paper && (
          <div className="mt-4 max-h-72 overflow-y-auto rounded-lg border border-neutral-200 p-4 text-sm">
            {paper.sections.map((section, i) => (
              <div key={`${section.title}-${i}`} className="mb-4 last:mb-0">
                <h3 className="font-bold">{section.title}</h3>
                <ol className="mt-1 list-decimal space-y-1 pl-5">
                  {section.questions.map((q, j) => (
                    <li key={j}>
                      {q.question} <span className="text-neutral-600">({q.marks})</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Users size={20} aria-hidden />
            <h2 className="text-sm font-bold">Submissions ({submissions.length})</h2>
          </div>
          {submissions.length > 0 && (
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={selected.length === submissions.length}
                onChange={(e) => setSelectedIds(e.target.checked ? submissions.map((s) => s.id) : [])}
              />
              Select all
            </label>
          )}
        </div>

        {submissionsError ? (
          <ErrorState message={submissionsError} onRetry={onRetrySubmissions} />
        ) : submissionsLoading && submissions.length === 0 ? (
          <LoadingState lines={4} />
        ) : submissions.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-600">
            Nobody has submitted yet. You can upload scanned answer sheets in Grading setup.
          </p>
        ) : (
          <ul className="max-h-96 divide-y divide-neutral-200 overflow-y-auto">
            {submissions.map((s) => {
              const status = submissionStatus(s.status);
              const evaluation = isGraded(s) ? s.evaluations?.[0] : undefined;
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <label className="inline-flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                    <input type="checkbox" checked={selectedIds.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
                    <span className="truncate font-medium">{studentLabel(s)}</span>
                  </label>
                  <div className="flex items-center gap-3">
                    {evaluation && (
                      <span className="text-sm font-semibold tabular-nums">
                        {evaluation.score}
                        {evaluation.totalMarks !== undefined && ` / ${evaluation.totalMarks}`}
                      </span>
                    )}
                    <Badge variant={status.variant}>{status.label}</Badge>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy || paperLoading}
                      onClick={() => onOpen([s.id])}
                      aria-label={`${evaluation ? 'Open' : 'Grade'} ${studentLabel(s)}`}
                    >
                      {evaluation ? 'Open' : 'Grade'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {submissions.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-neutral-200 pt-4">
            <Button
              variant="secondary"
              disabled={busy || allUngraded.length === 0}
              onClick={() => onGrade(allUngraded.map((s) => s.id))}
            >
              Grade all ungraded ({allUngraded.length})
            </Button>
            <Button variant="secondary" disabled={busy || selected.length === 0} onClick={() => onGrade(selected.map((s) => s.id))}>
              {selected.length > 0 && selectedUngraded.length === 0 ? 'Grade selected again' : 'Grade selected'}
            </Button>
            <Button
              disabled={busy || paperLoading || selected.length === 0}
              loading={busy}
              icon={<ArrowRight size={16} />}
              onClick={() => onOpen(selected.map((s) => s.id))}
            >
              {selectedUngraded.length > 0 ? `Grade ${selectedUngraded.length} and open` : 'Open'}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
