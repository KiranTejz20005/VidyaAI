'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { PageHeader } from '@/design-system/PageHeader';
import { Card } from '@/design-system/Card';
import { DataTable } from '@/design-system/DataTable';
import { ErrorState } from '@/design-system/ErrorState';
import { EmptyState } from '@/design-system/EmptyState';
import { Button } from '@/design-system/Button';
import { Badge } from '@/design-system/Badge';
import { ChevronRight, ClipboardCheck, FileText, LayoutDashboard, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { bulkEvaluate, listSubmissionsForGrading } from '@/services/grading.service';
import { isGraded, studentLabel, submissionStatus } from '@/lib/grading-assessment';
import { requestErrorMessage } from '@/lib/grading-review';
import type { Submission } from '@/types/grading.types';

export default function SubmissionsListPage() {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const router = useRouter();
  const params = useParams();
  const assignmentId = params.id as string;

  const fetchSubmissions = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setSubmissions(await listSubmissionsForGrading(assignmentId));
    } catch (err) {
      setLoadError(requestErrorMessage(err, 'Failed to load submissions'));
    } finally {
      setLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    if (assignmentId) void fetchSubmissions();
  }, [assignmentId, fetchSubmissions]);

  const handleBulkGrade = async () => {
    setStarting(true);
    try {
      await bulkEvaluate(assignmentId);
      // The dashboard picks up the run that was just started and follows it to the end.
      router.push(`/teacher/assessments/${assignmentId}/bulk`);
    } catch (err) {
      toast.error(requestErrorMessage(err, 'Bulk grading could not be started.'));
      setStarting(false);
    }
  };

  const pendingCount = submissions.filter((s) => s.status === 'SUBMITTED').length;

  const columns = [
    {
      key: 'studentName',
      header: 'Student Name',
      render: (_: unknown, sub: Submission) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div aria-hidden style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--brand)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: 12, flexShrink: 0 }}>
            {studentLabel(sub).charAt(0).toUpperCase()}
          </div>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{studentLabel(sub)}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (_: unknown, sub: Submission) => {
        const status = submissionStatus(sub.status);
        return <Badge variant={status.variant}>{status.label}</Badge>;
      },
    },
    {
      key: 'score',
      header: 'Score',
      render: (_: unknown, sub: Submission) => {
        const latestEval = isGraded(sub) ? sub.evaluations?.[0] : undefined;
        return <span style={{ fontWeight: 600 }}>{latestEval ? `${latestEval.score} / ${latestEval.totalMarks}` : '-'}</span>;
      },
    },
    {
      key: 'submittedAt',
      header: 'Submitted At',
      render: (_: unknown, sub: Submission) => (
        <span style={{ color: 'var(--text-secondary)' }}>{new Date(sub.submittedAt).toLocaleString()}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right' as const,
      render: (_: unknown, sub: Submission) => (
        <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); router.push(`/teacher/assessments/${assignmentId}/submissions/${sub.id}`); }}>
          View Details <ChevronRight size={14} style={{ marginLeft: 4 }} aria-hidden />
        </Button>
      ),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <PageHeader
        title="Student Submissions"
        subtitle="Manage and grade student work."
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <Button variant="outline" onClick={() => router.push(`/teacher/assessments/${assignmentId}/bulk`)}>
              <LayoutDashboard size={16} style={{ marginRight: 8 }} aria-hidden />
              Bulk review dashboard
            </Button>
            <Button variant="outline" onClick={() => router.push(`/teacher/assessments/${assignmentId}/review`)}>
              <ClipboardCheck size={16} style={{ marginRight: 8 }} aria-hidden />
              Review and publish
            </Button>
            {pendingCount > 0 && (
              <Button variant="outline" onClick={() => void handleBulkGrade()} loading={starting}>
                <Sparkles size={16} style={{ marginRight: 8, color: 'var(--brand)' }} aria-hidden />
                Bulk AI Grade ({pendingCount})
              </Button>
            )}
            <Button variant="outline" onClick={() => router.push('/assignments')}>Back to Assignments</Button>
          </div>
        }
      />

      <Card padding="0">
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void fetchSubmissions()} />
        ) : !loading && submissions.length === 0 ? (
          <EmptyState
            icon={<FileText size={48} aria-hidden />}
            title="No submissions yet"
            description="No submissions found for this assignment."
          />
        ) : (
          <DataTable
            caption="Student submissions"
            columns={columns}
            data={submissions}
            loading={loading}
            onRowClick={(sub: Submission) => router.push(`/teacher/assessments/${assignmentId}/submissions/${sub.id}`)}
          />
        )}
      </Card>
    </div>
  );
}
