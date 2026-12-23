'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, Tabs, useConfirm } from '@/design-system';
import { AssessmentUploadView } from '@/components/grader/AssessmentUploadView';
import { ExtractionLoadingView } from '@/components/grader/ExtractionLoadingView';
import { DashboardView } from '@/components/grader/GradingDashboardView';
import { GradingSetupPanel } from '@/components/grader/GradingSetupPanel';
import { RubricsPanel } from '@/components/grader/RubricsPanel';
import type { AssessmentData, QuestionItem } from '@/components/grader/graderTypes';
import {
  applySavedMark,
  buildAssessment,
  gradingFailureMessage,
  isGraded,
  studentLabel,
  type GradingFailure,
} from '@/lib/grading-assessment';
import { isAlreadyPublished, isVersionConflict, requestErrorMessage } from '@/lib/grading-review';
import { fetchAssignments } from '@/services/assignment.service';
import { updateCriteria } from '@/services/grading-review.service';
import { evaluateSubmission, getEvaluationResult, listSubmissionsForGrading } from '@/services/grading.service';
import { fetchPaper } from '@/services/paper.service';
import { listRubrics } from '@/services/rubrics.service';
import type { Assignment } from '@/types/assignment.types';
import type { Submission } from '@/types/grading.types';
import type { GeneratedPaper } from '@/types/paper.types';
import type { Rubric } from '@/types/rubric.types';

const PAGE_SIZE = 24;

type View = 'submissions' | 'setup' | 'grading' | 'assessment';

export default function GraderPage() {
  const [tab, setTab] = useState('assignments');
  const [selected, setSelected] = useState<Assignment | null>(null);
  const [rubrics, setRubrics] = useState<Rubric[]>([]);
  const [rubricsLoading, setRubricsLoading] = useState(true);
  const [rubricsError, setRubricsError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const loadRubrics = useCallback(async () => {
    setRubricsLoading(true);
    setRubricsError(null);
    try {
      setRubrics((await listRubrics(1, 100)).data);
    } catch (err) {
      setRubricsError(requestErrorMessage(err, 'The rubrics could not be loaded.'));
    } finally {
      setRubricsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRubrics();
  }, [loadRubrics]);

  if (selected) {
    return (
      <AssignmentGrader
        key={selected.id}
        assignment={selected}
        rubrics={rubrics}
        rubricsError={rubricsError}
        onRetryRubrics={() => void loadRubrics()}
        onBack={() => setSelected(null)}
      />
    );
  }

  return (
    <div className="dashboard-view" style={{ width: '100%', maxWidth: 'var(--page-max-w)', margin: '0 auto' }}>
      <PageHeader title="AI Grader" subtitle="Grade submissions with AI, then check and adjust the marks." />
      <Tabs
        tabs={[
          { id: 'assignments', label: 'Assignments' },
          { id: 'rubrics', label: 'Rubrics' },
        ]}
        activeTab={tab}
        onChange={setTab}
      />
      {tab === 'assignments' ? (
        <AssignmentList page={page} onPage={setPage} onSelect={setSelected} />
      ) : (
        <RubricsPanel
          rubrics={rubrics}
          loading={rubricsLoading}
          error={rubricsError}
          onRetry={() => void loadRubrics()}
          onChange={setRubrics}
        />
      )}
    </div>
  );
}

function AssignmentList({ page, onPage, onSelect }: {
  page: number;
  onPage: (page: number) => void;
  onSelect: (assignment: Assignment) => void;
}) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    fetchAssignments(page, PAGE_SIZE)
      .then((res) => {
        if (!current) return;
        setAssignments(res.data);
        setPages(Math.max(1, res.pagination.pages));
        setTotal(res.pagination.total);
      })
      .catch((err) => {
        if (current) setError(requestErrorMessage(err, 'The assignments could not be loaded.'));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [page, attempt]);

  if (loading) return <LoadingState lines={6} />;
  if (error) return <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (total === 0) {
    return (
      <EmptyState
        icon={<ClipboardCheck size={32} />}
        title="No assignments to grade"
        description="Assignments you create will appear here."
      />
    );
  }

  return (
    <>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr))]">
        {assignments.map((a) => (
          <Card key={a.id} onClick={() => onSelect(a)} style={{ minHeight: 140, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="text-sm text-neutral-600">{a.subject}</span>
            <h2 className="text-base font-bold">{a.title}</h2>
            <span className="mt-auto flex items-center justify-between pt-3 text-sm text-neutral-600">
              {a.totalMarks} marks
              <ChevronRight size={16} aria-hidden />
            </span>
          </Card>
        ))}
      </div>
      {pages > 1 && (
        <nav aria-label="Assignment pages" className="mt-6 flex flex-wrap items-center justify-center gap-4">
          <Button variant="secondary" size="sm" icon={<ChevronLeft size={16} />} disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Previous
          </Button>
          <span className="text-sm tabular-nums">Page {page} of {pages} ({total} assignments)</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Next <ChevronRight size={16} aria-hidden />
          </Button>
        </nav>
      )}
    </>
  );
}

interface AssignmentGraderProps {
  assignment: Assignment;
  rubrics: Rubric[];
  rubricsError: string | null;
  onRetryRubrics: () => void;
  onBack: () => void;
}

function AssignmentGrader({ assignment, rubrics, rubricsError, onRetryRubrics, onBack }: AssignmentGraderProps) {
  const confirm = useConfirm();
  const [view, setView] = useState<View>('submissions');
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(true);
  const [submissionsError, setSubmissionsError] = useState<string | null>(null);
  const [paper, setPaper] = useState<GeneratedPaper | null>(null);
  const [paperLoading, setPaperLoading] = useState(true);
  const [paperError, setPaperError] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<AssessmentData | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [runError, setRunError] = useState<string | null>(null);
  const retryRef = useRef<() => void>(() => {});
  // "Try again" runs a handler from an earlier render; it must still see what has been graded since.
  const submissionsRef = useRef<Submission[]>([]);

  const loadSubmissions = useCallback(async () => {
    setSubmissionsLoading(true);
    setSubmissionsError(null);
    try {
      submissionsRef.current = await listSubmissionsForGrading(assignment.id);
      setSubmissions(submissionsRef.current);
    } catch (err) {
      setSubmissionsError(requestErrorMessage(err, 'The submissions could not be loaded.'));
    } finally {
      setSubmissionsLoading(false);
    }
  }, [assignment.id]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  useEffect(() => {
    let current = true;
    fetchPaper(assignment.id)
      .then((loaded) => {
        if (current) setPaper(loaded);
      })
      .catch((err: { response?: { status?: number } }) => {
        // 404 only means that no paper was generated for this assignment.
        if (current && err?.response?.status !== 404) {
          setPaperError('The question paper could not be loaded. Questions will be shown as the AI returned them.');
        }
      })
      .finally(() => {
        if (current) setPaperLoading(false);
      });
    return () => {
      current = false;
    };
  }, [assignment.id]);

  /** Grades one at a time and keeps going past a failure, so one bad file does not stop the rest. */
  const gradeEach = async (targets: Submission[]) => {
    const failures: Array<GradingFailure & { id: string }> = [];
    setRunError(null);
    setProgress({ done: 0, total: targets.length });
    setView('grading');
    for (const [index, submission] of targets.entries()) {
      try {
        await evaluateSubmission(submission.id);
      } catch (err) {
        failures.push({ id: submission.id, name: studentLabel(submission), reason: requestErrorMessage(err, 'The AI could not grade it.') });
      }
      setProgress({ done: index + 1, total: targets.length });
    }
    if (targets.length > 0) await loadSubmissions();
    return failures;
  };

  const loadAssessment = async (submission: Submission) => {
    const evaluation = await getEvaluationResult(submission.id);
    setAssessment(buildAssessment({ assignment, submission, evaluation, paper }));
  };

  const handleOpen = async (ids: string[]) => {
    const chosen = submissionsRef.current.filter((s) => ids.includes(s.id));
    if (chosen.length === 0) return;
    retryRef.current = () => void handleOpen(ids);
    // Work that already has marks is opened as it is: grading it again would discard teacher edits.
    const targets = chosen.filter((s) => !isGraded(s));
    const failures = await gradeEach(targets);
    const first = chosen.find((s) => !failures.some((f) => f.id === s.id));
    if (!first) {
      setRunError(gradingFailureMessage(failures, targets.length));
      return;
    }
    try {
      await loadAssessment(first);
    } catch (err) {
      setRunError(requestErrorMessage(err, 'The evaluation could not be opened.'));
      return;
    }
    setView('assessment');
    if (failures.length > 0) toast.error(gradingFailureMessage(failures, targets.length), { duration: 8000 });
    else if (chosen.length > 1) toast.success(`Showing ${studentLabel(first)}. Open the others from the list.`);
  };

  const handleGrade = async (ids: string[]) => {
    const targets = submissionsRef.current.filter((s) => ids.includes(s.id));
    const already = targets.filter(isGraded).length;
    if (already > 0) {
      const ok = await confirm({
        title: 'Grade again?',
        message: `${already} of ${targets.length} already ${already === 1 ? 'has' : 'have'} marks. Grading again replaces them, including marks changed by a teacher, and withdraws published results until they are approved and published again.`,
        confirmLabel: 'Grade again',
        danger: true,
      });
      if (!ok) return;
    }
    retryRef.current = () => void handleGrade(ids);
    const failures = await gradeEach(targets);
    if (failures.length === targets.length) {
      setRunError(gradingFailureMessage(failures, targets.length));
      return;
    }
    setView('submissions');
    if (failures.length > 0) toast.error(gradingFailureMessage(failures, targets.length), { duration: 8000 });
    else toast.success(`${targets.length} graded`);
  };

  const handleSaveMark = async (question: QuestionItem, marks: number) => {
    if (!assessment || !question.criterionId || assessment.version === null) {
      toast.error('This mark cannot be changed on its own. Open the full review instead.');
      return;
    }
    try {
      const saved = await updateCriteria(assessment.submissionId, {
        expectedVersion: assessment.version,
        criteria: [{ criterionId: question.criterionId, score: marks }],
      });
      setAssessment((current) => (current ? applySavedMark(current, question.id, marks, saved) : current));
      toast.success(`Question ${question.number} saved`);
    } catch (err) {
      const published = isAlreadyPublished(err);
      if (!published && !isVersionConflict(err)) {
        toast.error(requestErrorMessage(err, 'The mark was not saved.'));
        return;
      }
      toast.error(
        published
          ? 'This result is already published, so the mark was not changed.'
          : 'Someone else changed these marks. Yours was not saved; the latest marks are being loaded.',
      );
      const submission = submissionsRef.current.find((s) => s.id === assessment.submissionId);
      if (!submission) return;
      try {
        await loadAssessment(submission);
      } catch (reloadError) {
        toast.error(requestErrorMessage(reloadError, 'The latest marks could not be loaded.'));
      }
    }
  };

  const backToSubmissions = () => {
    setAssessment(null);
    setRunError(null);
    setView('submissions');
    void loadSubmissions();
  };

  const wide = view === 'assessment';
  return (
    <div
      className="dashboard-view"
      style={{ width: '100%', maxWidth: wide ? 1800 : 'var(--page-max-w)', margin: '0 auto', padding: wide ? '0 12px' : undefined }}
    >
      {view === 'grading' ? (
        <ExtractionLoadingView
          progress={progress}
          errorMessage={runError}
          onRetry={() => retryRef.current()}
          onCancel={backToSubmissions}
        />
      ) : view === 'assessment' && assessment ? (
        <DashboardView key={assessment.submissionId} assessment={assessment} onSaveMark={handleSaveMark} onBack={backToSubmissions} />
      ) : view === 'setup' ? (
        <GradingSetupPanel
          assignment={assignment}
          rubrics={rubrics}
          rubricsError={rubricsError}
          onRetryRubrics={onRetryRubrics}
          onBack={() => setView('submissions')}
          onSheetsUploaded={() => void loadSubmissions()}
        />
      ) : (
        <AssessmentUploadView
          assignment={assignment}
          paper={paper}
          paperLoading={paperLoading}
          paperError={paperError}
          submissions={submissions}
          submissionsLoading={submissionsLoading}
          submissionsError={submissionsError}
          busy={submissionsLoading}
          onBack={onBack}
          onOpenSetup={() => setView('setup')}
          onRetrySubmissions={() => void loadSubmissions()}
          onOpen={(ids) => void handleOpen(ids)}
          onGrade={(ids) => void handleGrade(ids)}
        />
      )}
    </div>
  );
}
