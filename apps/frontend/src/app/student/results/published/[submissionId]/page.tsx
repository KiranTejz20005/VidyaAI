'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronLeft, Hourglass } from 'lucide-react';
import { getMyResult } from '@/services/grading-review.service';
import type { PublishedResult } from '@/types/grading-review.types';
import { PageHeader } from '@/design-system/PageHeader';
import { Card } from '@/design-system/Card';
import { EmptyState } from '@/design-system/EmptyState';
import { ErrorState } from '@/design-system/ErrorState';
import { LoadingState } from '@/design-system/LoadingState';

export default function PublishedResultDetailPage() {
  const params = useParams();
  const submissionId = params.submissionId as string;
  const [result, setResult] = useState<PublishedResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notPublished, setNotPublished] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotPublished(false);
    try {
      setResult(await getMyResult(submissionId));
    } catch (err) {
      // The API returns 404 for anything unpublished or not yours; never distinguish.
      if ((err as { response?: { status?: number } })?.response?.status === 404) setNotPublished(true);
      else setError('Failed to load this result.');
    } finally {
      setLoading(false);
    }
  }, [submissionId]);

  useEffect(() => {
    if (submissionId) void load();
  }, [submissionId, load]);

  const back = (
    <Link href="/student/results/published" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
      <ChevronLeft size={14} aria-hidden /> All results
    </Link>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 840, margin: '0 auto', padding: 'clamp(16px, 3vw, 32px)' }}>
      {back}
      {loading ? (
        <LoadingState lines={6} />
      ) : error ? (
        <Card><ErrorState message={error} onRetry={() => void load()} /></Card>
      ) : notPublished || !result ? (
        <Card>
          <EmptyState
            icon={<Hourglass size={48} aria-hidden />}
            title="Results not yet published"
            description="Your teacher is still reviewing this work. You will be notified as soon as your result is released."
          />
        </Card>
      ) : (
        <>
          <PageHeader title={result.assignmentTitle} subtitle={`Published ${new Date(result.publishedAt).toLocaleDateString()}`} />
          <Card>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 12 }}>
              <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', fontWeight: 600 }}>Total score</span>
              <span className="tabular-nums" style={{ fontSize: 36, fontWeight: 800 }}>
                {result.score} <span style={{ fontSize: 20, color: 'var(--text-muted)' }}>/ {result.totalMarks}</span>
              </span>
            </div>
            {result.feedback && (
              <p style={{ margin: '12px 0 0', fontSize: 'var(--text-sm)', lineHeight: 1.6, color: 'var(--text-secondary)' }}>{result.feedback}</p>
            )}
          </Card>
          <section aria-label="Score by criterion">
            <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 700, margin: '0 0 12px' }}>Score by criterion</h2>
            {result.criteria.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>No criterion breakdown was provided.</p>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
                {result.criteria.map((c) => (
                  <li key={c.criterionId} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 16, background: 'white' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600 }}>{c.criterionName}</span>
                      <span className="tabular-nums" style={{ fontWeight: 700 }}>
                        {c.score} / {c.maxScore}
                      </span>
                    </div>
                    {c.feedback && (
                      <p style={{ margin: '8px 0 0', fontSize: 'var(--text-sm)', lineHeight: 1.6, color: 'var(--text-secondary)' }}>{c.feedback}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
