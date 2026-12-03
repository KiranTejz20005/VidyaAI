'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, ChevronRight } from 'lucide-react';
import { listMyResults } from '@/services/grading-review.service';
import type { PublishedResult } from '@/types/grading-review.types';
import { PageHeader } from '@/design-system/PageHeader';
import { Card } from '@/design-system/Card';
import { EmptyState } from '@/design-system/EmptyState';
import { ErrorState } from '@/design-system/ErrorState';
import { LoadingState } from '@/design-system/LoadingState';

export default function PublishedResultsPage() {
  const [results, setResults] = useState<PublishedResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setResults(await listMyResults());
    } catch {
      setError('Failed to load your results.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 840, margin: '0 auto', padding: 'clamp(16px, 3vw, 32px)' }}>
      <PageHeader title="Published results" subtitle="Results your teachers have finalised and released." />
      {loading ? (
        <LoadingState lines={5} />
      ) : error ? (
        <Card><ErrorState message={error} onRetry={() => void load()} /></Card>
      ) : results.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Award size={48} aria-hidden />}
            title="No published results yet"
            description="Your teacher is still reviewing your work. Results appear here once they are published, and you will be notified."
          />
        </Card>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
          {results.map((r) => (
            <li key={r.submissionId}>
              <Link
                href={`/student/results/published/${r.submissionId}`}
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16, border: '1px solid var(--border)', borderRadius: 12, background: 'white', color: 'inherit', textDecoration: 'none' }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{r.assignmentTitle}</div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    Published <time dateTime={r.publishedAt}>{new Date(r.publishedAt).toLocaleDateString()}</time>
                  </div>
                </div>
                <div className="tabular-nums" style={{ fontWeight: 800, fontSize: 18 }}>
                  {r.score} / {r.totalMarks}
                </div>
                <ChevronRight size={16} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
