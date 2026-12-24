'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Award, CheckCircle2, ChevronRight, Hourglass, Trophy } from 'lucide-react';
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader } from '@/design-system';
import { StatCard } from '@/app/student/_components/StatCard';
import { api } from '@/lib/api';
import { isReleased, monthlyAverages, summarizeResults, type StudentResult } from '@/lib/student-results';

function submittedOn(result: StudentResult): string {
  return result.submittedAt ? ` · handed in ${new Date(result.submittedAt).toLocaleDateString()}` : '';
}

const rowClass = 'flex min-h-16 items-center justify-between gap-4 rounded-xl border border-neutral-200/90 p-4';

export default function StudentResultsPage() {
  const [results, setResults] = useState<StudentResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.get<{ data: StudentResult[] | null }>('/student/results');
      setResults(res.data.data ?? []);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Your results could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(() => summarizeResults(results ?? []), [results]);
  const months = useMemo(() => monthlyAverages(results ?? []), [results]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!results) return <LoadingState lines={8} />;

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 md:p-8">
      <PageHeader title="Results" subtitle="Marks appear here once your teacher releases them" />

      <section aria-label="Results summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Average score"
          value={summary.average === null ? '–' : `${summary.average}%`}
          hint={summary.average === null ? 'No released results yet' : 'Across released results'}
          icon={<Award className="size-4" />}
        />
        <StatCard
          label="Best score"
          value={summary.best === null ? '–' : `${summary.best}%`}
          hint={summary.best === null ? 'No released results yet' : 'Your highest released result'}
          icon={<Trophy className="size-4" />}
        />
        <StatCard label="Released" value={summary.released} hint="Results you can open" icon={<CheckCircle2 className="size-4" />} />
        <StatCard label="Under review" value={summary.awaiting} hint="Waiting for your teacher" icon={<Hourglass className="size-4" />} />
      </section>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-neutral-900">Average by month</h2>
          <p className="mb-5 text-xs text-neutral-500">Released results only</p>
          {months.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {months.map((month) => (
                <li key={month.key} className="grid grid-cols-[4rem_1fr_3rem] items-center gap-3 text-xs font-semibold text-neutral-700">
                  <span>{month.label}</span>
                  <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-neutral-100">
                    <span className="block h-full rounded-full bg-neutral-900" style={{ width: `${Math.min(100, month.average)}%` }} />
                  </span>
                  <span className="text-right tabular-nums">{month.average}%</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-neutral-500">No released results yet.</p>
          )}
        </section>

        <section className="rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-xs lg:col-span-2">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">All assessments</h2>
          {results.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 size={32} aria-hidden />}
              title="No results yet"
              description="Work you hand in appears here while it is marked, and shows its score once released."
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {results.map((result) =>
                isReleased(result) ? (
                  <li key={result.id}>
                    <Link
                      href={`/student/results/published/${result.id}`}
                      className={`${rowClass} ds-focus transition-colors hover:border-neutral-400`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-neutral-900">{result.title}</span>
                        <span className="mt-0.5 block truncate text-xs text-neutral-500">
                          {result.subject}
                          {submittedOn(result)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="text-right tabular-nums">
                          <span className="block text-base font-extrabold text-neutral-900">
                            {result.score} <span className="text-xs font-semibold text-neutral-500">/ {result.totalMarks}</span>
                          </span>
                          <span className="text-xs font-semibold text-neutral-600">{Math.round(result.percentage)}%</span>
                        </span>
                        <ChevronRight className="size-4 text-neutral-400" aria-hidden />
                      </span>
                    </Link>
                  </li>
                ) : (
                  <li key={result.id} className={rowClass}>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-neutral-900">{result.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-neutral-500">
                        {result.subject}
                        {submittedOn(result)}
                      </span>
                    </span>
                    <Badge variant="pending">Under review</Badge>
                  </li>
                ),
              )}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
