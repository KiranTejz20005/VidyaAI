'use client';

import { useEffect, useState, useCallback } from 'react';
import { api } from '@/lib/api';
import {
  Building2,
  Users,
  FileText,
  BarChart3,
  TrendingUp,
  RefreshCw,
  ExternalLink,
  Award,
  ArrowUpRight,
  Download,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, ErrorState } from '@/design-system';
import { serverMessage } from '@/lib/admin-accounts';
import { humanize, toCsv } from '@/lib/admin-format';
import { motion } from 'framer-motion';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import Link from 'next/link';

interface PlatformAnalytics {
  totals: {
    organizations: number;
    activeOrganizations: number;
    users: number;
    students: number;
    teachers: number;
    assessments: number;
    papers: number;
    questions?: number;
  };
  usageTrends: Array<{
    month: string;
    users: number;
    assessments: number;
  }>;
  topOrganizations: Array<{
    id: string;
    name: string;
    code: string;
    status: string;
    plan: string;
    papersCount: number;
    userCount: number;
    assessmentCount: number;
    activityScore: number;
    createdAt?: string;
  }>;
}

export default function SuperAdminAnalytics() {
  const [data, setData] = useState<PlatformAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeMetric, setActiveMetric] = useState<'all' | 'users' | 'assessments'>('all');
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await api.get('/super-admin/analytics');
      if (res.data?.success) {
        setData(res.data.data);
        setError(null);
      }
    } catch (err) {
      setError(serverMessage(err, 'Analytics could not be loaded.'));
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 60000);
    return () => clearInterval(interval);
  }, [loadData]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  const handleExport = () => {
    if (!data) return;
    const csvRows: (string | number)[][] = [
      ['Metric', 'Value'],
      ['Total Organizations', data.totals.organizations],
      ['Active Organizations', data.totals.activeOrganizations],
      ['Total Users', data.totals.users],
      ['Total Students', data.totals.students || 0],
      ['Total Faculty', data.totals.teachers || 0],
      ['Total Assessments', data.totals.assessments],
      ['Papers Generated', data.totals.papers],
      [],
      ['Top Organizations by Activity'],
      ['Rank', 'Name', 'Code', 'Users', 'Papers', 'Assessments', 'Plan'],
      ...data.topOrganizations.map((org, i) => [
        i + 1,
        org.name,
        org.code,
        org.userCount,
        org.papersCount,
        org.assessmentCount,
        org.plan,
      ]),
    ];

    const url = URL.createObjectURL(new Blob([toCsv(csvRows)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `vidyaai-platform-analytics-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success('CSV downloaded');
  };

  if (loading && !data) {
    return (
      <div className="max-w-[1600px] mx-auto p-4 md:p-6 flex flex-col gap-6 text-slate-900 font-sans">
        <div className="flex flex-col gap-2">
          <div className="skeleton h-8 w-64 rounded-xl" />
          <div className="skeleton h-4 w-96 rounded-lg" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-32 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="skeleton h-80 rounded-2xl col-span-2" />
          <div className="skeleton h-80 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!data) {
    return <ErrorState message={error ?? 'Analytics could not be loaded.'} onRetry={handleRefresh} />;
  }
  const d = data;

  return (
    <div className="max-w-[1600px] mx-auto text-slate-900 font-sans flex flex-col gap-6 pb-16">
      {/* ── 1. Top Page Header (Light Theme) ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-neutral-900 tracking-tight">
            Platform Analytics & Usage
          </h1>
          <p className="text-xs md:text-sm text-neutral-500 font-medium mt-1">
            Totals across every organization on the platform
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleRefresh}
            className="p-2.5 rounded-xl bg-white border border-neutral-200/90 hover:bg-neutral-50 text-neutral-700 transition shadow-2xs"
            title="Refresh Analytics"
            aria-label="Refresh analytics"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleExport}
            icon={<Download className="w-4 h-4 text-neutral-500" />}
          >
            Export CSV
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          The latest refresh failed: {error} These figures are from the last successful load.
        </p>
      )}

      {/* ── 2. Top Summary KPI Cards (Light Design) ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          {
            title: 'ORGANIZATIONS',
            value: d.totals.organizations,
            icon: Building2,
            color: 'text-blue-600',
            bg: 'bg-blue-50',
            border: 'border-blue-100',
            sub: `${d.totals.activeOrganizations ?? 0} active`,
          },
          {
            title: 'PEOPLE',
            value: d.totals.users,
            icon: Users,
            color: 'text-emerald-600',
            bg: 'bg-emerald-50',
            border: 'border-emerald-100',
            sub: `${d.totals.students || 0} Students • ${d.totals.teachers || 0} Faculty`,
          },
          {
            title: 'ASSESSMENTS',
            value: d.totals.assessments,
            icon: BarChart3,
            color: 'text-purple-600',
            bg: 'bg-purple-50',
            border: 'border-purple-100',
            sub: `${d.totals.questions || 0} Question Bank Items`,
          },
          {
            title: 'PAPERS GENERATED',
            value: d.totals.papers,
            icon: FileText,
            color: 'text-[#e05934]',
            bg: 'bg-orange-50',
            border: 'border-orange-100',
            sub: 'All time',
          },
        ].map((item, idx) => {
          const Icon = item.icon;
          return (
            <motion.div
              key={item.title}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.04 }}
              className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs flex flex-col justify-between hover:shadow-md transition group"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-[11px] font-bold tracking-wider text-neutral-400 uppercase">
                  {item.title}
                </span>
                <div className={`w-8 h-8 rounded-xl ${item.bg} ${item.color} flex items-center justify-center`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div>
                <div className="text-2xl md:text-3xl font-extrabold text-neutral-900 tracking-tight group-hover:text-[#e05934] transition-colors">
                  {item.value}
                </div>
                <div className="flex items-center justify-between gap-1 mt-1.5">
                  <span className="text-[11px] text-neutral-500 font-medium truncate">
                    {item.sub}
                  </span>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* ── 3. Ecosystem Growth & Generation Trends Interactive Chart ── */}
      <div>
        {/* The API's monthly paper series also counts unrelated audit events, so it is not charted. */}
        <div className="rounded-3xl border border-neutral-200/90 bg-white p-6 shadow-xs flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4 pb-4 border-b border-neutral-100">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#e05934]" />
                <h2 className="text-base font-extrabold text-neutral-900">
                  Last six months
                </h2>
              </div>
              <p className="text-xs text-neutral-500 font-medium mt-0.5">
                New accounts, and assignments plus student submissions, by month
              </p>
            </div>

            {/* Metric Toggle */}
            <div className="flex items-center bg-neutral-100 p-1 rounded-xl gap-1">
              <button
                onClick={() => setActiveMetric('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeMetric === 'all'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                Both
              </button>
              <button
                onClick={() => setActiveMetric('users')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeMetric === 'users'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                New accounts
              </button>
              <button
                onClick={() => setActiveMetric('assessments')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeMetric === 'assessments'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                Assessments
              </button>
            </div>
          </div>

          {/* Chart Container */}
          <div className="h-72 w-full">
            {d.usageTrends.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-xs text-neutral-400">
                No trend data recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                {activeMetric === 'all' ? (
                  <AreaChart data={d.usageTrends} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="colorAssessments" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                        color: '#0f172a',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      }}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }}
                      formatter={(val) => <span className="text-neutral-600 font-semibold">{val}</span>}
                    />
                    <Area type="monotone" dataKey="users" name="New accounts" stroke="#10b981" strokeWidth={2.5} fillOpacity={1} fill="url(#colorUsers)" />
                    <Area type="monotone" dataKey="assessments" name="Assignments and submissions" stroke="#8b5cf6" strokeWidth={2.5} fillOpacity={1} fill="url(#colorAssessments)" />
                  </AreaChart>
                ) : activeMetric === 'users' ? (
                  <BarChart data={d.usageTrends} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="users" name="New accounts" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                ) : (
                  <BarChart data={d.usageTrends} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="assessments" name="Assignments and submissions" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </div>

      </div>

      {/* ── 4. Top Institutional Tenants by Activity (Leaderboard Matrix) ── */}
      <div className="rounded-3xl border border-neutral-200/90 bg-white p-6 shadow-xs flex flex-col justify-between">
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 mb-4 border-b border-neutral-100">
            <div>
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-500" />
                <h3 className="text-base font-extrabold text-neutral-900">
                  Most active organizations
                </h3>
              </div>
              <p className="text-xs text-neutral-500 font-medium mt-0.5">
                Ranked by people, papers and assessments
              </p>
            </div>

            <Link
              href="/super-admin/organizations"
              className="px-4 py-2 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-bold text-neutral-800 transition shadow-2xs flex items-center gap-1.5 self-start sm:self-auto"
            >
              <span>Manage All Organizations</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {d.topOrganizations.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-400">
              No organization activity recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-100 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                    <th className="pb-3 px-3">Rank</th>
                    <th className="pb-3 px-3">Institution Name</th>
                    <th className="pb-3 px-3">Code</th>
                    <th className="pb-3 px-3">Plan</th>
                    <th className="pb-3 px-3">Enrolled Users</th>
                    <th className="pb-3 px-3">AI Papers</th>
                    <th className="pb-3 px-3">Assessments</th>
                    <th className="pb-3 px-3">Status</th>
                    <th className="pb-3 px-3 text-right">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {d.topOrganizations.map((org, index) => (
                    <tr key={org.id} className="hover:bg-neutral-50/60 transition-colors">
                      <td className="py-3.5 px-3">
                        <span className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-[11px] ${
                          index === 0
                            ? 'bg-amber-100 text-amber-800 font-extrabold'
                            : index === 1
                            ? 'bg-slate-200 text-slate-800'
                            : index === 2
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-neutral-100 text-neutral-600'
                        }`}>
                          #{index + 1}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-bold text-neutral-900 text-xs">{org.name}</div>
                        <div className="text-[11px] text-neutral-400">Activity score {org.activityScore}</div>
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-700">
                          {org.code}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="font-bold text-[11px] px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                          {humanize(org.plan)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-neutral-800">
                        {org.userCount}
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-[#e05934]">
                        {org.papersCount}
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-neutral-800">
                        {org.assessmentCount}
                      </td>
                      <td className="py-3.5 px-3">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          org.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {org.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <Link
                          href={`/super-admin/organizations/${org.id}`}
                          className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-600 hover:text-neutral-900 inline-flex items-center transition"
                          title="Open Organization Profile"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
