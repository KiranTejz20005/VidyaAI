'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ClipboardCheck, GraduationCap, Printer, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Button, Card, ErrorState, LoadingState, MetricCard, PageHeader } from '@/design-system';
import { api } from '@/lib/api';
import { orgQuery, plural, serverMessage } from '@/lib/admin-accounts';
import { formatCount, formatPct, NO_VALUE } from '@/lib/admin-format';
import { useAdminAuthStore } from '@/store/admin-auth.store';

interface AnalyticsData {
  totals: {
    students: number;
    teachers: number;
    paperApprovals: number;
    avgAssessmentScore: number | null;
    facultyEngagement: number;
  };
  /** Enrollment is new student accounts, Completion is submissions received, both per calendar month. */
  chartData: { month: string; Enrollment: number; Completion: number }[];
  departmentPerformance: { departmentId: string; name: string; papersCount: number; averageScore: number | null }[];
  recentActivity: { id: string; event: string; dept: string; initiator: string; time: string; status: string }[];
  topContributors: { id: string; name: string; count: number }[];
}

export default function AnalyticsPage() {
  const activeOrganizationId = useAdminAuthStore((s) => s.activeOrganizationId);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/admin/analytics${orgQuery(activeOrganizationId)}`);
      setData(res.data.data);
    } catch (err) {
      setError(serverMessage(err, 'Analytics could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [activeOrganizationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const chart = data?.chartData ?? [];
  const hasTrend = chart.some((m) => m.Enrollment > 0 || m.Completion > 0);
  const departments = data?.departmentPerformance ?? [];
  const activity = data?.recentActivity ?? [];
  const contributors = data?.topContributors ?? [];

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader
        title="Analytics"
        subtitle="How students, teachers and assessments are doing across your institution."
        actions={
          <Button variant="outline" size="sm" icon={<Printer size={16} />} onClick={() => window.print()}>
            Print
          </Button>
        }
      />

      {loading ? (
        <LoadingState lines={8} />
      ) : error || !data ? (
        <ErrorState message={error ?? undefined} onRetry={load} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard icon={<Users size={18} />} label="Students" value={formatCount(data.totals.students)} />
            <MetricCard
              icon={<ClipboardCheck size={18} />}
              label="Average score"
              value={data.totals.avgAssessmentScore !== null ? formatPct(data.totals.avgAssessmentScore) : NO_VALUE}
              description={data.totals.avgAssessmentScore !== null ? 'Across graded submissions' : 'No scores yet'}
            />
            <MetricCard
              icon={<GraduationCap size={18} />}
              label="Teachers creating assessments"
              value={data.totals.teachers > 0 ? formatPct(Math.min(100, data.totals.facultyEngagement)) : NO_VALUE}
              description={`Of ${plural(data.totals.teachers, 'teacher')}`}
            />
            <MetricCard icon={<CheckCircle2 size={18} />} label="Published assessments" value={formatCount(data.totals.paperApprovals)} />
          </div>

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
            <Card padding="24px" className="lg:col-span-2">
              <h2 className="text-base font-bold text-gray-900">Last six months</h2>
              <p className="mt-1 text-sm text-gray-600">New student accounts and submissions received each month.</p>
              {hasTrend ? (
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chart} margin={{ top: 10, right: 10, left: -20, bottom: 0 }} barGap={4}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                      <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                      <Tooltip cursor={{ fill: '#f8fafc' }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="Enrollment" name="New students" fill="#0284c7" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Completion" name="Submissions" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mt-6 text-sm text-gray-600">No new students or submissions in this period.</p>
              )}
            </Card>

            <Card padding="24px">
              <h2 className="text-base font-bold text-gray-900">Average score by department</h2>
              {departments.length === 0 ? (
                <p className="mt-4 text-sm text-gray-600">No departments have been created yet.</p>
              ) : (
                <ul className="mt-4 flex flex-col gap-4">
                  {departments.map((dept) => (
                    <li key={dept.departmentId}>
                      <div className="flex justify-between gap-4 text-sm">
                        <span className="text-gray-700">{dept.name}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-gray-900">{dept.averageScore !== null ? formatPct(dept.averageScore) : 'No scores yet'}</span>
                      </div>
                      {dept.averageScore !== null && (
                        <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-100">
                          <div className="h-full rounded-full bg-gray-900" style={{ width: `${Math.min(dept.averageScore, 100)}%` }} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card padding="24px" className="lg:col-span-2">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-bold text-gray-900">Latest decisions</h2>
                <Link href="/admin/approvals" className="ds-focus rounded text-sm font-semibold underline underline-offset-4">
                  Open approvals
                </Link>
              </div>
              {activity.length === 0 ? (
                <p className="mt-4 text-sm text-gray-600">No assessment has been published or rejected yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-gray-100">
                  {activity.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
                      <span className="min-w-0">
                        <span className="block font-semibold text-gray-900">{item.event}</span>
                        <span className="text-gray-600">
                          {item.initiator}, <time dateTime={item.time}>{new Date(item.time).toLocaleString()}</time>
                        </span>
                      </span>
                      <Badge variant={item.status === 'REJECTED' ? 'error' : 'success'}>{item.status === 'REJECTED' ? 'Rejected' : 'Published'}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card padding="24px">
              <h2 className="text-base font-bold text-gray-900">Most assessments created</h2>
              {contributors.length === 0 ? (
                <p className="mt-4 text-sm text-gray-600">No assessments have been created yet.</p>
              ) : (
                <ol className="mt-2 divide-y divide-gray-100">
                  {contributors.map((person) => (
                    <li key={person.id} className="flex justify-between gap-4 py-3 text-sm">
                      <span className="text-gray-700">{person.name}</span>
                      <span className="font-semibold tabular-nums text-gray-900">{formatCount(person.count)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
