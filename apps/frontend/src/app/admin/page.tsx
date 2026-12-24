'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BookOpen, Clock, GraduationCap, Users } from 'lucide-react';
import { Card, ErrorState, LoadingState, MetricCard, PageHeader } from '@/design-system';
import { api } from '@/lib/api';
import { orgQuery, plural, serverMessage } from '@/lib/admin-accounts';
import { assessmentStatusRows, formatCount, greeting } from '@/lib/admin-format';
import { useAuthStore } from '@/store/auth.store';
import { useAdminAuthStore } from '@/store/admin-auth.store';

interface DashboardData {
  totalFaculty: number;
  totalStudents: number;
  totalClasses: number;
  totalAssessments: number;
  totalSubmissions: number;
  pendingApprovals: number;
  assessmentsByStatus: Record<string, number>;
  recentActivity: { id: string; action: string; createdAt: string; target?: string; userName?: string; type?: string }[];
  departments: { id: string; name: string; _count?: { users: number; courses: number } }[];
  facultyList: { id: string; firstName: string; lastName: string | null; email: string; department?: { name: string } | null }[];
}

const linkClass = 'ds-focus rounded text-sm font-semibold underline underline-offset-4';

function SectionHeading({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 className="text-base font-bold text-gray-900">{title}</h2>
      {href && (
        <Link href={href} className={linkClass}>
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

export default function AdminDashboard() {
  const user = useAuthStore((s) => s.user);
  const activeOrganizationId = useAdminAuthStore((s) => s.activeOrganizationId);
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'ORG_ADMIN';

  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/admin/analytics/dashboard${orgQuery(activeOrganizationId)}`);
      setData(res.data.data);
    } catch (err) {
      setError(serverMessage(err, 'The dashboard could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [activeOrganizationId, isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isAdmin && !loading) {
    return (
      <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
        <PageHeader title="Dashboard" subtitle="Only administrators can see this page." />
      </div>
    );
  }

  const statusRows = assessmentStatusRows(data?.assessmentsByStatus);
  const now = new Date();

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader
        title={`${greeting(now.getHours())}${user?.firstName ? `, ${user.firstName}` : ''}`}
        subtitle={now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        actions={
          <Link href="/admin/users" className={linkClass}>
            Add people
          </Link>
        }
      />

      {loading ? (
        <LoadingState lines={8} />
      ) : error || !data ? (
        <ErrorState message={error ?? undefined} onRetry={load} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard icon={<GraduationCap size={18} />} label="Teachers" value={formatCount(data.totalFaculty)} />
            <MetricCard icon={<Users size={18} />} label="Students" value={formatCount(data.totalStudents)} />
            <MetricCard icon={<BookOpen size={18} />} label="Classes" value={formatCount(data.totalClasses)} />
            <MetricCard
              icon={<Clock size={18} />}
              label="Waiting for approval"
              value={formatCount(data.pendingApprovals)}
              badgeText={data.pendingApprovals > 0 ? 'Needs review' : undefined}
              badgeVariant="warning"
            />
          </div>

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
            <Card padding="24px">
              <SectionHeading title="Assessments" href="/admin/approvals" linkLabel="Open approvals" />
              <p className="text-sm text-gray-600">
                {plural(data.totalAssessments, 'assessment')} created and {plural(data.totalSubmissions, 'submission')} received.
              </p>
              {statusRows.length > 0 && (
                <ul className="mt-5 flex flex-col gap-4">
                  {statusRows.map((row) => (
                    <li key={row.status}>
                      <div className="flex justify-between gap-4 text-sm">
                        <span className="text-gray-700">{row.label}</span>
                        <span className="font-semibold tabular-nums text-gray-900">{formatCount(row.count)}</span>
                      </div>
                      <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-100">
                        <div className="h-full rounded-full bg-gray-900" style={{ width: `${(row.count / Math.max(data.totalAssessments, 1)) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card padding="24px">
              <SectionHeading title="Departments" />
              {data.departments.length === 0 ? (
                <p className="text-sm text-gray-600">No departments have been created yet.</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {data.departments.map((dept) => (
                    <li key={dept.id} className="flex flex-wrap items-center justify-between gap-x-4 py-3 text-sm">
                      <span className="font-semibold text-gray-900">{dept.name}</span>
                      <span className="tabular-nums text-gray-600">
                        {plural(dept._count?.users ?? 0, 'person', 'people')}, {plural(dept._count?.courses ?? 0, 'course')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card padding="24px">
              <SectionHeading title="Recent activity" href="/admin/sessions" linkLabel="Open activity log" />
              {data.recentActivity.length === 0 ? (
                <p className="text-sm text-gray-600">Nothing has happened yet.</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {data.recentActivity.map((item) => (
                    <li key={item.id} className="py-3 text-sm">
                      <div className="font-semibold text-gray-900">{item.target || item.action}</div>
                      <div className="text-gray-600">
                        {item.action}
                        {/* The API does not name the student behind a submission. */}
                        {item.type !== 'SUBMISSION' && item.userName ? ` by ${item.userName}` : ''},{' '}
                        <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card padding="24px">
              <SectionHeading title="Teachers" href="/admin/users" linkLabel="Manage people" />
              {data.facultyList.length === 0 ? (
                <p className="text-sm text-gray-600">No teachers have been added yet.</p>
              ) : (
                <>
                  <ul className="divide-y divide-gray-100">
                    {data.facultyList.map((teacher) => (
                      <li key={teacher.id} className="flex flex-wrap items-center justify-between gap-x-4 py-3 text-sm">
                        <span className="min-w-0">
                          <span className="block font-semibold text-gray-900">{`${teacher.firstName} ${teacher.lastName ?? ''}`.trim()}</span>
                          <a href={`mailto:${teacher.email}`} className="block truncate text-gray-600 underline-offset-4 hover:underline">
                            {teacher.email}
                          </a>
                        </span>
                        <span className="text-gray-600">{teacher.department?.name ?? 'No department'}</span>
                      </li>
                    ))}
                  </ul>
                  {data.totalFaculty > data.facultyList.length && (
                    <p className="mt-3 text-sm text-gray-500">
                      Showing {data.facultyList.length} of {formatCount(data.totalFaculty)}.
                    </p>
                  )}
                </>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
