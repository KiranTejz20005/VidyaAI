'use client';

import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Building2, Clock, Layers } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Card, Dialog, EmptyState, ErrorState, LoadingState, MetricCard, PageHeader } from '@/design-system';
import { api } from '@/lib/api';
import { orgQuery, plural, serverMessage } from '@/lib/admin-accounts';
import { formatCount } from '@/lib/admin-format';
import { useAdminAuthStore } from '@/store/admin-auth.store';

interface CourseRow {
  id: string;
  departmentId: string | null;
  _count?: { outcomes: number; blueprints: number };
}

interface PendingBlueprint {
  id: string;
  title: string;
  totalMarks: number;
  course?: { name: string };
  _count?: { items: number };
}

interface DepartmentRow {
  id: string;
  name: string;
  courses: number;
  outcomes: number;
  blueprints: number;
}

function byDepartment(courses: CourseRow[], names: Map<string, string>): DepartmentRow[] {
  const rows = new Map<string, DepartmentRow>();
  for (const course of courses) {
    const id = course.departmentId ?? 'none';
    const row = rows.get(id) ?? {
      id,
      name: course.departmentId ? names.get(course.departmentId) ?? 'Unnamed department' : 'No department',
      courses: 0,
      outcomes: 0,
      blueprints: 0,
    };
    row.courses += 1;
    row.outcomes += course._count?.outcomes ?? 0;
    row.blueprints += course._count?.blueprints ?? 0;
    rows.set(id, row);
  }
  return Array.from(rows.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export default function AdminOBEPage() {
  const activeOrganizationId = useAdminAuthStore((s) => s.activeOrganizationId);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [pending, setPending] = useState<PendingBlueprint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PendingBlueprint | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const [courses, blueprints, departmentList] = await Promise.all([
        api.get('/obe/courses'),
        api.get('/obe/blueprints/pending'),
        api.get(`/admin/departments${orgQuery(activeOrganizationId)}`),
      ]);
      const names = new Map<string, string>((departmentList.data.data ?? []).map((d: { id: string; name: string }) => [d.id, d.name]));
      setDepartments(byDepartment(courses.data.data ?? [], names));
      setPending(blueprints.data.data ?? []);
    } catch (err) {
      setError(serverMessage(err, 'Outcome data could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [activeOrganizationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (blueprint: PendingBlueprint, action: 'approve' | 'reject') => {
    setBusyId(blueprint.id);
    try {
      await api.post(`/obe/blueprints/${blueprint.id}/${action}`, action === 'approve' ? { comments: 'Approved by admin' } : { reason: reason.trim() });
      toast.success(action === 'approve' ? 'Blueprint approved' : 'Blueprint rejected');
      setRejecting(null);
      await load();
    } catch (err) {
      toast.error(serverMessage(err, `The blueprint could not be ${action === 'approve' ? 'approved' : 'rejected'}.`));
    } finally {
      setBusyId(null);
    }
  };

  const total = (key: 'outcomes' | 'blueprints') => departments.reduce((sum, d) => sum + d[key], 0);

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader title="Outcome-based education" subtitle="Course outcomes and exam blueprints by department." />

      {loading ? (
        <LoadingState lines={6} />
      ) : error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            setLoading(true);
            void load();
          }}
        />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard icon={<Building2 size={18} />} label="Departments with courses" value={formatCount(departments.filter((d) => d.id !== 'none').length)} />
            <MetricCard icon={<BarChart3 size={18} />} label="Course outcomes" value={formatCount(total('outcomes'))} />
            <MetricCard icon={<Layers size={18} />} label="Blueprints" value={formatCount(total('blueprints'))} />
            <MetricCard icon={<Clock size={18} />} label="Waiting for approval" value={formatCount(pending.length)} badgeText={pending.length > 0 ? 'Needs review' : undefined} badgeVariant="warning" />
          </div>

          {pending.length > 0 && (
            <Card padding="24px">
              <h2 className="text-base font-bold text-gray-900">Waiting for approval</h2>
              <ul className="mt-2 divide-y divide-gray-100">
                {pending.map((bp) => (
                  <li key={bp.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-900">{bp.title}</h3>
                      <p className="text-sm text-gray-600">
                        {bp.course?.name ?? 'Unknown course'}, {plural(bp.totalMarks, 'mark')}, {plural(bp._count?.items ?? 0, 'item')}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="primary" loading={busyId === bp.id && !rejecting} disabled={busyId !== null} onClick={() => void decide(bp, 'approve')}>
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId !== null}
                        onClick={() => {
                          setReason('');
                          setRejecting(bp);
                        }}
                      >
                        Reject
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card padding="24px">
            <h2 className="text-base font-bold text-gray-900">Departments</h2>
            {departments.length === 0 ? (
              <EmptyState icon={<Building2 size={24} />} title="No courses yet" description="Departments are listed here once a course has been created." />
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-gray-500">
                      <th scope="col" className="py-3 pr-4 font-semibold">Department</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Courses</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Outcomes</th>
                      <th scope="col" className="py-3 pl-4 text-right font-semibold">Blueprints</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => (
                      <tr key={d.id} className="border-b border-gray-50 last:border-0">
                        <th scope="row" className="py-3 pr-4 font-semibold text-gray-900">{d.name}</th>
                        <td className="px-4 py-3 text-right tabular-nums">{formatCount(d.courses)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatCount(d.outcomes)}</td>
                        <td className="py-3 pl-4 text-right tabular-nums">{formatCount(d.blueprints)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      <Dialog
        open={rejecting !== null}
        onClose={() => setRejecting(null)}
        title="Reject this blueprint?"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejecting(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busyId !== null} disabled={!reason.trim()} onClick={() => rejecting && void decide(rejecting, 'reject')}>
              Reject
            </Button>
          </>
        }
      >
        <label htmlFor="reject-reason" className="text-sm font-semibold text-gray-900">
          What needs to change?
        </label>
        <textarea id="reject-reason" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} className="ds-focus mt-2 w-full rounded-lg border border-gray-200 p-3 text-sm" />
      </Dialog>
    </div>
  );
}
