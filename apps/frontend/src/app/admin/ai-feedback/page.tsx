'use client';

import React, { useState } from 'react';
import { QueryClient, QueryClientProvider, keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, Card, EmptyState, ErrorState, MetricCard, PageHeader, Skeleton } from '@/design-system';
import { useAuthStore } from '@/store/auth.store';
import {
  EMPTY_FILTERS,
  TARGET_TYPES,
  describeSync,
  errorMessage,
  fetchLowRated,
  fetchSummary,
  formatAverageRating,
  formatPercent,
  modelLabel,
  promptRowLabel,
  sortWorstFirst,
  syncRegressionCases,
  targetTypeLabel,
  trendChartData,
  truncate,
  type Filters,
  type FeedbackSummary,
  type PromptRow,
} from '@/lib/ai-feedback-admin';

const fieldStyle: React.CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-sm)',
  padding: '7px 10px',
  fontSize: 'var(--text-sm)',
  background: 'white',
  color: 'var(--text-primary)',
  fontFamily: 'var(--font-sans)',
  minWidth: 0,
};
const th: React.CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  fontSize: 'var(--text-xs)',
  fontWeight: 700,
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  borderBottom: '1px solid var(--border)',
  whiteSpace: 'nowrap',
};
const td: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: 'var(--text-sm)',
  color: 'var(--text-primary)',
  borderBottom: '1px solid var(--border)',
  verticalAlign: 'top',
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)' }}>
      {label}
      {children}
    </label>
  );
}

function BreakdownTable({
  caption,
  rows,
}: {
  caption: string;
  rows: { key: string; label: string; sub?: string; total: number; positive: number; negative: number; positiveRate: number }[];
}) {
  return (
    <Card>
      <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 700, margin: '0 0 12px' }}>{caption}</h2>
      {rows.length === 0 ? (
        <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>No data in this window.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
              {caption}, worst positive rate first
            </caption>
            <thead>
              <tr>
                <th scope="col" style={th}>Name</th>
                <th scope="col" style={th}>Total</th>
                <th scope="col" style={th}>Negative</th>
                <th scope="col" style={th}>Positive rate</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td style={{ ...td, wordBreak: 'break-word' }}>
                    {r.label}
                    {r.sub && <div style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>{r.sub}</div>}
                  </td>
                  <td className="tabular-nums" style={td}>{r.total}</td>
                  <td className="tabular-nums" style={td}>{r.negative}</td>
                  <td className="tabular-nums" style={td}>{formatPercent(r.positiveRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function promptRows(rows: PromptRow[]) {
  return sortWorstFirst(rows).map((r, i) => ({
    key: `${r.promptTemplateId}-${r.promptVersionId}-${r.model}-${i}`,
    label: promptRowLabel(r),
    sub: modelLabel(r.model),
    total: r.total,
    positive: r.positive,
    negative: r.negative,
    positiveRate: r.positiveRate,
  }));
}

function SummarySection({ summary }: { summary: FeedbackSummary }) {
  const trend = trendChartData(summary.trend);
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 16 }}>
        <MetricCard
          label="Average rating"
          value={formatAverageRating(summary.averageRating)}
          description="Mean of +1 / -1 ratings"
        />
        <MetricCard label="Volume" value={summary.total} description={`${summary.positive} positive, ${summary.negative} negative`} />
        <MetricCard label="Positive rate" value={formatPercent(summary.positiveRate)} />
        {summary.byTargetType.map((t) => (
          <MetricCard
            key={t.targetType}
            label={targetTypeLabel(t.targetType)}
            value={t.total}
            description={`${formatPercent(t.positiveRate)} positive`}
          />
        ))}
      </div>

      <Card style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 700, margin: '0 0 12px' }}>Daily feedback trend</h2>
        {trend.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>No feedback in this window.</p>
        ) : (
          <>
            <div role="img" aria-label={`Stacked bar chart of positive and negative feedback per day across ${trend.length} days`} style={{ width: '100%', height: 260 }}>
              <ResponsiveContainer>
                <BarChart data={trend}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={32} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="positive" name="Positive" stackId="a" fill="#10B981" isAnimationActive={false} />
                  <Bar dataKey="negative" name="Negative" stackId="a" fill="#EF4444" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <details style={{ marginTop: 8, fontSize: 'var(--text-sm)' }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>View chart data as table</summary>
              <table style={{ borderCollapse: 'collapse', marginTop: 8 }}>
                <thead>
                  <tr>
                    <th scope="col" style={th}>Date</th>
                    <th scope="col" style={th}>Positive</th>
                    <th scope="col" style={th}>Negative</th>
                    <th scope="col" style={th}>Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {trend.map((p) => (
                    <tr key={p.date}>
                      <td style={td}>{p.date}</td>
                      <td className="tabular-nums" style={td}>{p.positive}</td>
                      <td className="tabular-nums" style={td}>{p.negative}</td>
                      <td className="tabular-nums" style={td}>{p.positiveRate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, marginBottom: 16 }}>
        <BreakdownTable caption="By prompt template and version" rows={promptRows(summary.byPromptTemplate)} />
        <BreakdownTable
          caption="By model"
          rows={sortWorstFirst(summary.byModel).map((m, i) => ({
            key: `${m.model}-${i}`,
            label: modelLabel(m.model),
            total: m.total,
            positive: m.positive,
            negative: m.negative,
            positiveRate: m.positiveRate,
          }))}
        />
      </div>
    </>
  );
}

function LowRatedSection({ filters }: { filters: Filters }) {
  const [page, setPage] = useState(1);
  const [prevFilters, setPrevFilters] = useState(filters);
  if (prevFilters !== filters) {
    setPrevFilters(filters);
    setPage(1);
  }
  const q = useQuery({
    queryKey: ['admin-ai-feedback', 'low-rated', filters, page],
    queryFn: () => fetchLowRated(filters, page),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 700, margin: '0 0 12px' }}>Low-rated outputs</h2>
      {q.isPending ? (
        <div aria-busy="true" aria-label="Loading low-rated outputs" style={{ display: 'grid', gap: 8 }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={40} />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState message={errorMessage(q.error, 'Could not load low-rated outputs')} onRetry={() => q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <EmptyState title="No low-rated outputs" description="Nothing matches these filters." />
      ) : (
        <>
          <div style={{ overflowX: 'auto', opacity: q.isPlaceholderData ? 0.6 : 1 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
              <caption style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                Low-rated AI outputs, newest first
              </caption>
              <thead>
                <tr>
                  <th scope="col" style={th}>When</th>
                  <th scope="col" style={th}>Type</th>
                  <th scope="col" style={th}>Output preview</th>
                  <th scope="col" style={th}>Comment</th>
                  <th scope="col" style={th}>Tags</th>
                  <th scope="col" style={th}>Prompt / model</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((it) => (
                  <tr key={it.id}>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      <time dateTime={it.createdAt}>{new Date(it.createdAt).toLocaleDateString()}</time>
                    </td>
                    <td style={td}>{targetTypeLabel(it.targetType)}</td>
                    <td style={{ ...td, maxWidth: 280, wordBreak: 'break-word' }}>
                      {it.targetPreview ? truncate(it.targetPreview, 160) : <em style={{ color: 'var(--text-muted)' }}>Target deleted</em>}
                    </td>
                    <td style={{ ...td, maxWidth: 240, wordBreak: 'break-word' }}>
                      {it.comment ? truncate(it.comment, 200) : <span style={{ color: 'var(--text-muted)' }}>No comment</span>}
                    </td>
                    <td style={td}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {it.tags.map((t) => (
                          <span key={t} style={{ background: 'var(--bg-hover)', borderRadius: 'var(--radius-pill)', padding: '2px 8px', fontSize: 'var(--text-xs)' }}>
                            {t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td style={{ ...td, fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                      {promptRowLabel(it)}
                      <div>{modelLabel(it.model)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="Low-rated pagination" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
            <span aria-live="polite" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
              Page {q.data.page} of {Math.max(q.data.totalPages, 1)} ({q.data.total} total)
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="secondary" size="sm" disabled={page <= 1 || q.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={page >= q.data.totalPages || q.isFetching} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </nav>
        </>
      )}
    </Card>
  );
}

function FeedbackDashboard() {
  const user = useAuthStore((s) => s.user);
  const canSync = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const queryClient = useQueryClient();

  const summary = useQuery({
    queryKey: ['admin-ai-feedback', 'summary', filters.from, filters.to, filters.targetType],
    queryFn: () => fetchSummary(filters),
    placeholderData: keepPreviousData,
  });

  const sync = useMutation({
    mutationFn: syncRegressionCases,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-ai-feedback'] }),
  });

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <main style={{ padding: 'clamp(16px, 3vw, 32px)', maxWidth: 1280, margin: '0 auto', fontFamily: 'var(--font-sans)' }}>
      <PageHeader
        title="AI Feedback"
        subtitle="How users rate AI output, and where it falls short."
        actions={
          canSync ? (
            <Button variant="secondary" size="sm" loading={sync.isPending} onClick={() => sync.mutate()}>
              Sync to regression cases
            </Button>
          ) : undefined
        }
      />

      <div role="status" aria-live="polite" style={{ marginBottom: sync.isSuccess || sync.isError ? 12 : 0 }}>
        {sync.isSuccess && (
          <p style={{ margin: 0, padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: '#D1FAE5', color: '#065F46', fontSize: 'var(--text-sm)' }}>
            {describeSync(sync.data)}
          </p>
        )}
        {sync.isError && (
          <p style={{ margin: 0, padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: '#FEF2F2', color: '#991B1B', fontSize: 'var(--text-sm)' }}>
            {errorMessage(sync.error, 'Sync failed')}
          </p>
        )}
      </div>

      <form
        aria-label="Feedback filters"
        onSubmit={(e) => {
          e.preventDefault();
          setFilters(draft);
        }}
        style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', marginBottom: 16 }}
      >
        <Field label="From">
          <input type="date" style={fieldStyle} value={draft.from} onChange={(e) => set('from', e.target.value)} />
        </Field>
        <Field label="To">
          <input type="date" style={fieldStyle} value={draft.to} onChange={(e) => set('to', e.target.value)} />
        </Field>
        <Field label="Target type">
          <select style={fieldStyle} value={draft.targetType} onChange={(e) => set('targetType', e.target.value)}>
            <option value="">All</option>
            {TARGET_TYPES.map((t) => (
              <option key={t} value={t}>{targetTypeLabel(t)}</option>
            ))}
          </select>
        </Field>
        <Field label="Model (table)">
          <input type="text" style={fieldStyle} value={draft.model} onChange={(e) => set('model', e.target.value)} placeholder="Any" />
        </Field>
        <Field label="Tag (table)">
          <input type="text" style={fieldStyle} value={draft.tag} onChange={(e) => set('tag', e.target.value)} placeholder="Any" />
        </Field>
        <Field label="Comment (table)">
          <select style={fieldStyle} value={draft.hasComment} onChange={(e) => set('hasComment', e.target.value as Filters['hasComment'])}>
            <option value="">Any</option>
            <option value="true">Has comment</option>
            <option value="false">No comment</option>
          </select>
        </Field>
        <Button type="submit" size="sm">Apply</Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setDraft(EMPTY_FILTERS);
            setFilters(EMPTY_FILTERS);
          }}
        >
          Reset
        </Button>
      </form>

      {summary.isPending ? (
        <div aria-busy="true" aria-label="Loading feedback summary" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 16 }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={120} />
          ))}
        </div>
      ) : summary.isError ? (
        <Card style={{ marginBottom: 16 }}>
          <ErrorState message={errorMessage(summary.error, 'Could not load feedback summary')} onRetry={() => summary.refetch()} />
        </Card>
      ) : summary.data.total === 0 ? (
        <Card style={{ marginBottom: 16 }}>
          <EmptyState title="No feedback yet" description="No ratings were recorded in this window." />
        </Card>
      ) : (
        <SummarySection summary={summary.data} />
      )}

      <LowRatedSection filters={filters} />
    </main>
  );
}

export default function AdminAiFeedbackPage() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={client}>
      <FeedbackDashboard />
    </QueryClientProvider>
  );
}
