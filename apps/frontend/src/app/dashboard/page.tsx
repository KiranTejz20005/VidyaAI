'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getDashboardRoute } from '@/utils/navigation';
import { api } from '@/lib/api';
import Link from 'next/link';
import { GraduationCap, Users, BookOpen, Clock, Plus, UserPlus, CheckCircle } from 'lucide-react';
import { PageHeader } from '@/design-system/PageHeader';
import { MetricCard } from '@/design-system/MetricCard';
import { ActionCard } from '@/design-system/ActionCard';
import { Card } from '@/design-system/Card';
import { LoadingState } from '@/design-system/LoadingState';
import { ErrorState } from '@/design-system/ErrorState';
import { useAdminAuthStore } from '@/store/admin-auth.store';
import { useAuthStore } from '@/store/auth.store';
import { apiErrorMessage } from '@/lib/api-error';
import { adminDashboardStats, type AdminDashboardInput } from '@/lib/dashboard-stats';

interface DashboardData extends AdminDashboardInput {
  recentActivity?: Array<{
    id: string;
    action: string;
    createdAt: string;
    target?: string;
    userName?: string;
    type?: string;
  }>;
}

export default function AdminDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const activeOrganizationId = useAdminAuthStore((s) => s.activeOrganizationId);
  const user = useAuthStore((s) => s.user);
  
  // Check if user is an admin
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'ORG_ADMIN';
  const router = useRouter();

  useEffect(() => {
    if (!user) return;
    if (!isAdmin) {
      router.replace(getDashboardRoute(user.role));
      return;
    }

    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await api.get('/admin/analytics/dashboard');
        if (res.data?.success) {
          setData(res.data.data);
        } else {
          setError('Failed to load analytics');
        }
      } catch (err) {
        setError(apiErrorMessage(err, 'Failed to load dashboard'));
      } finally {
        setLoading(false);
      }
    })();
  }, [activeOrganizationId, isAdmin, user, router, reloadKey]);

  if (loading) return <LoadingState lines={8} />;
  if (error) return <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />;

  // Non-admin roles are redirected to their own dashboard in the effect above.
  if (!isAdmin) return <LoadingState lines={4} />;

  const stats = adminDashboardStats(data);
  const activity = data?.recentActivity || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, position: 'relative' }}>
      <PageHeader
        title="Organization Admin Dashboard"
        subtitle="Monitor your institution at a glance and manage key educational assets."
      />

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 16,
      }}>
        <MetricCard
          icon={<GraduationCap size={20} color="var(--text-muted)" />}
          label="Total Faculty"
          value={stats.totalFaculty}
        />
        <MetricCard
          icon={<Users size={20} color="var(--text-muted)" />}
          label="Total Students"
          value={stats.totalStudents}
        />
        <MetricCard
          icon={<BookOpen size={20} color="var(--text-muted)" />}
          label="Total Classes"
          value={stats.totalClasses}
        />
        <MetricCard
          icon={<Clock size={20} color="var(--text-muted)" />}
          label="Pending Approvals"
          value={stats.pendingApprovals}
          badgeText={stats.pendingApprovals > 0 ? 'Needs review' : undefined}
          badgeVariant="warning"
        />
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
        gap: 16,
      }}>
        <Card padding="clamp(16px, 2vw, 24px)" style={{ display: 'flex', flexDirection: 'column', minHeight: 320 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
            <h3 style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Recent Activity
            </h3>
            <Link href="/admin/audit" style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--brand)', textDecoration: 'none' }}>
              View audit log
            </Link>
          </div>
          
          <div style={{ position: 'relative', flex: 1, paddingLeft: 8, overflowY: 'auto', maxHeight: 200, paddingRight: 8 }}>
            <div style={{ position: 'absolute', top: 12, bottom: 12, left: 13, width: 2, background: 'var(--border)' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24, position: 'relative' }}>
              {activity.map((item, i) => {
                const dotColors = ['#111827', '#E8531D', '#9CA3AF', '#D1D5DB'];
                return (
                  <div key={item.id} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                    <div style={{ width: 12, height: 12, borderRadius: '50%', background: dotColors[i % dotColors.length], zIndex: 1, flexShrink: 0, marginTop: 4, marginLeft: -1 }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)', lineHeight: 1.4, fontWeight: 500 }}>
                        <strong>{item.action}</strong>
                        {item.target ? `: ${item.target}` : ''}
                        {/* Submissions arrive without the student's name, only a stock label. */}
                        {item.userName && item.type !== 'SUBMISSION' ? ` by ${item.userName}` : ''}
                      </p>
                      <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}
                      </p>
                    </div>
                  </div>
                );
              })}
              {activity.length === 0 && (
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>No recent activity</p>
              )}
            </div>
          </div>
        </Card>

        <Card padding="clamp(16px, 2vw, 24px)" style={{ display: 'flex', flexDirection: 'column', minHeight: 320 }}>
          <h3 style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 24 }}>
            Quick Actions
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <ActionCard
              icon={<UserPlus size={18} />}
              label="Create Faculty"
              href="/admin/users"
              variant="admin-primary"
            />
            <ActionCard
              icon={<Users size={18} />}
              label="Manage Users"
              href="/admin/users"
              variant="admin-primary"
            />
            <ActionCard
              icon={<Plus size={18} />}
              label="Create Class"
              href="/admin/classes"
            />
            <ActionCard
              icon={<CheckCircle size={18} />}
              label="View Approvals"
              href="/admin/approvals"
              variant="admin-warning"
            />
          </div>
        </Card>

        <Card padding="clamp(16px, 2vw, 24px)" style={{ display: 'flex', flexDirection: 'column', minHeight: 320 }}>
          <h3 style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 24 }}>
            Stats Summary
          </h3>
          <dl style={{ display: 'flex', flexDirection: 'column', gap: 16, margin: 0 }}>
            {[
              { label: 'Published Assessments', value: stats.publishedAssessments },
              { label: 'All Assessments', value: stats.totalAssessments },
              { label: 'Lessons', value: stats.totalLessons },
              { label: 'Student Submissions', value: stats.totalSubmissions },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingBottom: 12,
                  borderBottom: '1px solid var(--border)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                }}
              >
                <dt style={{ color: 'var(--text-secondary)' }}>{item.label}</dt>
                <dd style={{ margin: 0, color: 'var(--text-primary)', fontSize: 'var(--text-base)' }}>{item.value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

    </div>
  );
}
