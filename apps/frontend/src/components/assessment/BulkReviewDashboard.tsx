'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  User,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  bulkEvaluate,
  listSubmissionsForGrading,
} from '@/services/grading.service';
import type { BulkEvaluateJob, BulkReviewBucket, Submission } from '@/types/grading.types';
import { bulkReviewCounts, isJobActive, requestErrorMessage } from '@/lib/grading-review';
import { isGraded, studentLabel } from '@/lib/grading-assessment';
import { PageHeader } from '@/design-system/PageHeader';
import { Card } from '@/design-system/Card';
import { Button } from '@/design-system/Button';
import { Badge } from '@/design-system/Badge';
import { Input } from '@/design-system/Input';
import { Select } from '@/design-system/Select';
import { StatsCard } from '@/design-system/StatsCard';
import { DataTable } from '@/design-system/DataTable';
import { LoadingState } from '@/design-system/LoadingState';
import { ErrorState } from '@/design-system/ErrorState';
import { EmptyState } from '@/design-system/EmptyState';
import { BulkJobPanel } from './review/BulkJobPanel';
import { cancelBulkJob, getBulkJob, getLatestBulkJob, retryBulkJob } from '@/services/grading-review.service';

const POLL_MS = 2500;
/** A run goes on in the background, so a few missed status checks do not mean that it stopped. */
const MAX_MISSED_POLLS = 5;

export interface BulkReviewRow {
  id: string;
  studentId: string;
  studentName: string;
  status: string;
  submittedAt: string;
  score?: number;
  totalMarks?: number;
  bucket: BulkReviewBucket;
  needsReview: boolean;
  confidence: number | null;
  isOverridden: boolean;
}

interface BulkReviewDashboardProps {
  assignmentId: string;
}

const BUCKETS: Record<Submission['status'], BulkReviewBucket> = {
  SUBMITTED: 'pending_processing',
  UNDER_REVIEW: 'awaiting_review',
  GRADED: 'evaluated',
  RESULT_PUBLISHED: 'finalized',
};

function toRow(s: Submission): BulkReviewRow {
  const evaluation = isGraded(s) ? s.evaluations?.[0] : undefined;
  return {
    id: s.id,
    studentId: s.studentId,
    studentName: studentLabel(s),
    status: s.status,
    submittedAt: s.submittedAt,
    score: evaluation?.score,
    totalMarks: evaluation?.totalMarks,
    bucket: BUCKETS[s.status] ?? 'pending_processing',
    needsReview: s.status === 'UNDER_REVIEW',
    confidence: evaluation?.aiConfidence ?? null,
    isOverridden: evaluation?.isOverridden === true,
  };
}

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'pending_processing', label: 'Not graded' },
  { value: 'evaluated', label: 'Evaluated' },
  { value: 'awaiting_review', label: 'Awaiting review' },
  { value: 'finalized', label: 'Finalized' },
];

const REVIEW_FILTER_OPTIONS = [
  { value: 'all', label: 'All confidence' },
  { value: 'needs_review', label: 'Needs review' },
  { value: 'high_confidence', label: 'High confidence (≥70%)' },
  { value: 'low_confidence', label: 'Low confidence (<70%)' },
];

function bucketBadgeVariant(bucket: BulkReviewBucket): 'pending' | 'success' | 'warning' | 'error' | 'info' | 'draft' {
  switch (bucket) {
    case 'finalized':
      return 'success';
    case 'evaluated':
      return 'info';
    case 'awaiting_review':
      return 'warning';
    case 'failed':
      return 'error';
    case 'processing':
      return 'info';
    default:
      return 'pending';
  }
}

function bucketLabel(bucket: BulkReviewBucket): string {
  const labels: Record<BulkReviewBucket, string> = {
    pending_processing: 'Not graded',
    processing: 'Processing',
    evaluated: 'Evaluated',
    failed: 'Failed',
    awaiting_review: 'Awaiting review',
    finalized: 'Finalized',
  };
  return labels[bucket];
}

export function BulkReviewDashboard({ assignmentId }: BulkReviewDashboardProps) {
  const router = useRouter();
  const [rows, setRows] = useState<BulkReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [reviewFilter, setReviewFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [bulkJob, setBulkJob] = useState<BulkEvaluateJob | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkGradeError, setBulkGradeError] = useState<string | null>(null);
  const [jobActionBusy, setJobActionBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Raised whenever polling stops or restarts, so that a late answer from an earlier run is ignored.
  const pollRun = useRef(0);

  const clearPoll = useCallback(() => {
    pollRun.current += 1;
    if (pollRef.current) clearTimeout(pollRef.current);
    pollRef.current = null;
  }, []);

  const fetchSubmissions = useCallback(async (quiet = false) => {
    try {
      if (!quiet) setLoading(true);
      setError(null);
      const data = await listSubmissionsForGrading(assignmentId);
      setRows(data.map(toRow));
    } catch (err) {
      if (!quiet) setError(requestErrorMessage(err, 'Failed to load submissions'));
    } finally {
      setLoading(false);
    }
  }, [assignmentId]);

  const startJobPolling = useCallback(
    (jobId: string) => {
      clearPoll();
      const run = pollRun.current;
      let missed = 0;
      let finished = -1;
      const poll = async () => {
        try {
          const job = await getBulkJob(jobId);
          if (run !== pollRun.current) return;
          missed = 0;
          setBulkJob(job);
          if (!isJobActive(job.status)) {
            setBulkRunning(false);
            await fetchSubmissions(true);
            if (job.status === 'cancelled') toast('Bulk grading cancelled');
            else if (job.failed > 0 || job.status === 'failed') toast.error(`Bulk grading finished: ${job.completed} graded, ${job.failed} failed`);
            else toast.success(`Bulk grading finished: ${job.completed} graded`);
            return;
          }
          if (finished !== -1 && finished !== job.completed) void fetchSubmissions(true);
          finished = job.completed;
        } catch {
          if (run !== pollRun.current) return;
          missed += 1;
          if (missed >= MAX_MISSED_POLLS) {
            setBulkRunning(false);
            setBulkGradeError('The progress of this run could not be read. Grading may still be going on; reload the page to check.');
            return;
          }
        }
        if (run === pollRun.current) pollRef.current = setTimeout(() => void poll(), POLL_MS);
      };
      void poll();
    },
    [clearPoll, fetchSubmissions],
  );

  const handleBulkGrade = async () => {
    if (ungraded === 0) {
      toast.error('No pending submissions to grade');
      return;
    }
    toast.loading('Queuing bulk AI grading…', { id: 'bulk-review-grade' });
    setBulkRunning(true);
    setBulkGradeError(null);
    try {
      const { jobId } = await bulkEvaluate(assignmentId);
      toast.success('Bulk grading started', { id: 'bulk-review-grade' });
      startJobPolling(jobId);
    } catch (err: unknown) {
      setBulkRunning(false);
      const errorText = requestErrorMessage(err, 'Bulk grading could not be started.');
      setBulkGradeError(errorText);
      toast.error(errorText, { id: 'bulk-review-grade' });
    }
  };

  const handleCancelJob = async () => {
    if (!bulkJob) return;
    setJobActionBusy(true);
    try {
      setBulkJob(await cancelBulkJob(bulkJob.jobId));
      toast.success('Cancellation requested');
    } catch (err) {
      toast.error(requestErrorMessage(err, 'Could not cancel the job'));
    } finally {
      setJobActionBusy(false);
    }
  };

  const handleRetryJob = async () => {
    if (!bulkJob) return;
    setJobActionBusy(true);
    try {
      const { retried, failed } = await retryBulkJob(bulkJob.jobId);
      if (retried === 0) {
        toast('There is nothing left to retry in this run');
        return;
      }
      if (failed > 0) toast.error(`${failed} could not be queued again`);
      setBulkRunning(true);
      setBulkGradeError(null);
      startJobPolling(bulkJob.jobId);
    } catch (err) {
      toast.error(requestErrorMessage(err, 'Could not retry the job'));
    } finally {
      setJobActionBusy(false);
    }
  };

  useEffect(() => {
    if (!assignmentId) return;
    void fetchSubmissions();
    // Pick up a run that was started from another page or before a reload.
    let current = true;
    getLatestBulkJob(assignmentId)
      .then((job) => {
        if (!current || !job || !isJobActive(job.status)) return;
        setBulkJob(job);
        setBulkRunning(true);
        startJobPolling(job.jobId);
      })
      .catch(() => {
        if (current) toast.error('Could not check whether bulk grading is already running.');
      });
    return () => {
      current = false;
      clearPoll();
    };
  }, [assignmentId, fetchSubmissions, clearPoll, startJobPolling]);

  const counts = useMemo(() => bulkReviewCounts(rows.map((r) => r.bucket), bulkJob), [rows, bulkJob]);
  const ungraded = rows.filter((r) => r.bucket === 'pending_processing').length;

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.bucket !== statusFilter) return false;
      if (reviewFilter === 'needs_review' && !row.needsReview) return false;
      if (reviewFilter === 'high_confidence' && (row.confidence === null || row.confidence < 0.7)) return false;
      if (reviewFilter === 'low_confidence' && (row.confidence === null || row.confidence >= 0.7)) return false;
      if (q) {
        const hay = `${row.studentName} ${row.studentId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, statusFilter, reviewFilter, search]);

  const openSubmission = (row: BulkReviewRow) => {
    router.push(`/teacher/assessments/${assignmentId}/submissions/${row.id}`);
  };

  const tableColumns = [
    {
      key: 'studentName',
      header: 'Student',
      render: (_: unknown, row: BulkReviewRow) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              background: 'var(--brand)',
              color: 'white',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 600,
              fontSize: 12,
              flexShrink: 0,
            }}
            aria-hidden
          >
            {row.studentName.charAt(0).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{row.studentName}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'bucket',
      header: 'Status',
      render: (_: unknown, row: BulkReviewRow) => (
        <Badge variant={bucketBadgeVariant(row.bucket)}>{bucketLabel(row.bucket)}</Badge>
      ),
    },
    {
      key: 'score',
      header: 'Score',
      render: (_: unknown, row: BulkReviewRow) =>
        row.score != null && row.totalMarks != null ? (
          <span style={{ fontWeight: 600 }}>
            {row.score} / {row.totalMarks}
          </span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'needsReview',
      header: 'Review',
      render: (_: unknown, row: BulkReviewRow) =>
        row.needsReview ? (
          <Badge variant="warning">
            <AlertCircle size={12} aria-hidden /> Review
          </Badge>
        ) : row.confidence != null ? (
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
            {Math.round(row.confidence * 100)}% conf.
          </span>
        ) : row.isOverridden ? (
          <Badge variant="success">Override</Badge>
        ) : (
          <span style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>—</span>
        ),
    },
    {
      key: 'submittedAt',
      header: 'Submitted',
      render: (val: string) => (
        <time dateTime={val} style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
          {new Date(val).toLocaleString()}
        </time>
      ),
    },
    {
      key: 'action',
      header: '',
      align: 'right' as const,
      render: () => <ChevronRight size={16} color="var(--text-muted)" aria-hidden />,
    },
  ];

  if (error && !loading && rows.length === 0) {
    return (
      <div data-testid="bulk-review-root">
        <Card>
          <ErrorState message={error} onRetry={() => void fetchSubmissions()} />
        </Card>
      </div>
    );
  }

  return (
    <div data-testid="bulk-review-root" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 16,
        }}
      >
        <PageHeader
          title="Bulk assessment review"
          subtitle="Monitor grading progress, filter by status, and open individual submissions for review."
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchSubmissions()}
            disabled={loading}
            aria-label="Refresh submissions"
          >
            <RefreshCw size={14} style={{ marginRight: 6 }} aria-hidden />
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => router.push(`/teacher/assessments/${assignmentId}/review`)}
          >
            Review queue
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push(`/teacher/assessments/${assignmentId}/submissions`)}
          >
            Submissions list
          </Button>
          <Button
            data-testid="bulk-evaluate-btn"
            variant="primary"
            size="sm"
            onClick={() => void handleBulkGrade()}
            disabled={bulkRunning || ungraded === 0}
            aria-busy={bulkRunning}
          >
            {bulkRunning ? (
              <Loader2 size={16} style={{ marginRight: 8 }} className="animate-spin" aria-hidden />
            ) : (
              <Sparkles size={16} style={{ marginRight: 8 }} aria-hidden />
            )}
            Bulk AI Grade ({ungraded})
          </Button>
        </div>
      </div>

      {bulkGradeError && !bulkRunning && (
        <p role="alert" style={{ margin: 0, fontSize: 'var(--text-sm)', color: '#B91C1C' }}>{bulkGradeError}</p>
      )}

      {bulkJob && (
        <BulkJobPanel job={bulkJob} busy={jobActionBusy} onCancel={() => void handleCancelJob()} onRetry={() => void handleRetryJob()} />
      )}

      <div
        data-testid="bulk-bucket-tabs"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
          gap: 12,
        }}
        role="region"
        aria-label="Submission status counts"
      >
        <StatsCard icon={<FileText size={18} />} label="Total" value={counts.total} />
        <StatsCard icon={<Clock size={18} />} label="Pending processing" value={counts.pendingProcessing} />
        <StatsCard icon={<Loader2 size={18} />} label="Processing" value={counts.processing} />
        <StatsCard icon={<CheckCircle2 size={18} />} label="Evaluated" value={counts.evaluated} />
        <StatsCard icon={<XCircle size={18} />} label="Failed" value={counts.failed} />
        <StatsCard icon={<AlertCircle size={18} />} label="Awaiting review" value={counts.awaitingReview} />
        <StatsCard icon={<User size={18} />} label="Finalized" value={counts.finalized} />
      </div>

      <Card padding="clamp(16px, 2vw, 20px)">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
            alignItems: 'flex-end',
          }}
        >
          <div style={{ flex: '1 1 220px', minWidth: 180 }}>
            <Input
              label="Search student"
              placeholder="Name or student ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              icon={<Search size={16} aria-hidden />}
              aria-label="Search by student name or ID"
            />
          </div>
          <div style={{ flex: '1 1 180px', minWidth: 160 }}>
            <Select
              label="Status"
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            />
          </div>
          <div style={{ flex: '1 1 180px', minWidth: 160 }}>
            <Select
              label="Confidence / review"
              options={REVIEW_FILTER_OPTIONS}
              value={reviewFilter}
              onChange={(e) => setReviewFilter(e.target.value)}
              aria-label="Filter by review or confidence"
            />
          </div>
        </div>
        <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>
          <Filter size={14} aria-hidden />
          {filteredRows.length} of {rows.length} submissions shown
        </div>
      </Card>

      <Card padding="0">
        {loading ? (
          <LoadingState lines={8} />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={<FileText size={48} aria-hidden />}
            title={rows.length === 0 ? 'No submissions yet' : 'No matches'}
            description={
              rows.length === 0
                ? 'Students have not submitted work for this assessment.'
                : 'Try adjusting filters or search terms.'
            }
            action={rows.length === 0 ? () => void fetchSubmissions() : undefined}
            actionLabel={rows.length === 0 ? 'Refresh' : undefined}
          />
        ) : (
          <DataTable
            columns={tableColumns}
            data={filteredRows}
            getRowDataTestId={(row: BulkReviewRow) => `bulk-row-${row.id}`}
            onRowClick={(row: BulkReviewRow) => openSubmission(row)}
          />
        )}
      </Card>
    </div>
  );
}