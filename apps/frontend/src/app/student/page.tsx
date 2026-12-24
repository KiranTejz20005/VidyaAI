'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, ArrowUpRight, BookOpen, Calendar, CheckCircle2, ClipboardCheck, Flame, Sparkles, Target, TrendingUp, Trophy, Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { greeting, inDays, insightText, type DashboardInsight } from '@/lib/student-dashboard';
import { ErrorState } from '@/design-system/ErrorState';
import { Skeleton } from '@/design-system/LoadingState';
import { PageHeader } from '@/design-system/PageHeader';
import { LinkButton } from './_components/LinkButton';
import { StatCard } from './_components/StatCard';

interface DashboardData {
  user: { firstName: string };
  nextTest: { title: string; daysLeft: number } | null;
  monthlyAttendance: number;
  /** Empty when last month has no records to compare with. */
  attendanceTrend: '' | 'Improving' | 'Declining' | 'Stable';
  attendanceRecorded: boolean;
  globalRank: { current: number; total: number };
  activeAssignments: { id: string; title: string; subject: string; teacher: string; progress: number; dueDateStatus: string }[];
  upcomingTests: { id: string; dateStr: string; title: string }[];
  aiInsight: DashboardInsight | null;
  currentStreak: number;
  pendingSubmissions: number;
  completedItems: number;
}

const QUICK_LINKS = [
  { href: '/student/practice', title: 'Practice quizzes', note: 'Test yourself', icon: BookOpen, tone: 'bg-orange-50 text-orange-700' },
  { href: '/student/mastery', title: 'Topic mastery', note: 'Strong and weak topics', icon: Target, tone: 'bg-indigo-50 text-indigo-700' },
  { href: '/student/community', title: 'Community', note: 'Groups and discussions', icon: Users, tone: 'bg-emerald-50 text-emerald-700' },
  { href: '/student/results', title: 'Results', note: 'Released marks', icon: TrendingUp, tone: 'bg-blue-50 text-blue-700' },
];

const TREND_HINTS: Record<string, string> = {
  Improving: 'Better than last month',
  Declining: 'Lower than last month',
  Stable: 'About the same as last month',
};

const card = 'rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-xs';

export default function StudentDashboard() {
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.get<{ data: DashboardData }>('/student/dashboard');
      setDash(res.data.data);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Your dashboard could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!dash) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading dashboard" className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 md:p-8">
        <Skeleton height={32} width="min(320px, 70%)" radius={12} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} height={136} radius={16} />
          ))}
        </div>
        <Skeleton height={280} radius={16} />
      </div>
    );
  }

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const insight = insightText(dash.aiInsight);
  const rank = dash.globalRank;

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 md:p-8">
      <PageHeader
        title={`${greeting()}, ${dash.user.firstName}`}
        subtitle={`${today}${dash.nextTest ? ` · ${dash.nextTest.title} is due ${inDays(dash.nextTest.daysLeft)}` : ''}`}
        actions={
          <>
            <LinkButton href="/student/tutor" variant="secondary" icon={<BookOpen className="size-4" aria-hidden />}>
              AI tutor
            </LinkButton>
            <LinkButton href="/student/practice" icon={<Sparkles className="size-4" aria-hidden />}>
              Practise
            </LinkButton>
          </>
        }
      />

      <section aria-label="Summary" className="ds-stagger grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Attendance this month"
          value={dash.attendanceRecorded ? `${dash.monthlyAttendance}%` : '–'}
          hint={dash.attendanceRecorded ? TREND_HINTS[dash.attendanceTrend] ?? 'No records last month to compare' : 'Nothing recorded yet'}
          icon={<Calendar className="size-4" />}
        />
        <StatCard
          label="School rank"
          value={rank.current > 0 ? `#${rank.current}` : '–'}
          hint={rank.current > 0 ? `Out of ${rank.total} ranked students` : 'Ranked after your first released result'}
          icon={<Trophy className="size-4" />}
        />
        <StatCard
          label="Study streak"
          value={`${dash.currentStreak} ${dash.currentStreak === 1 ? 'day' : 'days'}`}
          hint={dash.currentStreak > 0 ? 'Days in a row' : 'Study today to start one'}
          icon={<Flame className="size-4" />}
        />
        <StatCard
          label="Results released"
          value={dash.completedItems}
          hint={dash.pendingSubmissions > 0 ? `${dash.pendingSubmissions} still being marked` : 'Nothing waiting to be marked'}
          icon={<ClipboardCheck className="size-4" />}
        />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <section className={card}>
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-neutral-900">Work to hand in</h2>
              <Link href="/student/assessments" className="ds-focus inline-flex min-h-10 items-center gap-1 text-xs font-bold text-(--brand) hover:underline">
                View all <ArrowUpRight className="size-3.5" aria-hidden />
              </Link>
            </div>
            {dash.activeAssignments.length > 0 ? (
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {dash.activeAssignments.map((assignment) => (
                  <li key={assignment.id}>
                    <Link
                      href={`/assignments/${assignment.id}`}
                      className="ds-focus flex h-full flex-col gap-3 rounded-xl border border-neutral-200/90 p-4 transition-colors hover:border-neutral-400"
                    >
                      <span
                        className={`self-start rounded-full border px-2 py-0.5 text-xs font-bold ${
                          assignment.dueDateStatus === 'DUE TODAY'
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-neutral-200 bg-neutral-100 text-neutral-700'
                        }`}
                      >
                        {assignment.dueDateStatus === 'DUE TODAY' ? 'Due today' : `Due ${assignment.dueDateStatus.toLowerCase()}`}
                      </span>
                      <span>
                        <span className="line-clamp-2 block text-sm font-bold text-neutral-900">{assignment.title}</span>
                        <span className="mt-0.5 block text-xs font-medium text-neutral-500">
                          {assignment.subject} &middot; {assignment.teacher}
                        </span>
                      </span>
                      {/* The API only knows whether an attempt was opened, so no percentage is shown. */}
                      <span className="mt-auto text-xs font-semibold text-neutral-700">
                        {assignment.progress > 0 ? 'Started. Continue' : 'Not started'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-dashed border-neutral-200 py-10 text-center">
                <CheckCircle2 className="mx-auto mb-2 size-8 text-emerald-600" aria-hidden />
                <p className="text-sm font-semibold text-neutral-700">Nothing to hand in right now</p>
              </div>
            )}
          </section>

          <nav aria-label="Quick links" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {QUICK_LINKS.map(({ href, title, note, icon: Icon, tone }) => (
              <Link
                key={href}
                href={href}
                className="ds-focus flex flex-col items-center rounded-2xl border border-neutral-200/90 bg-white p-4 text-center shadow-xs transition-colors hover:border-neutral-400"
              >
                <span className={`mb-2 flex size-10 items-center justify-center rounded-xl ${tone}`} aria-hidden>
                  <Icon className="size-5" />
                </span>
                <span className="text-xs font-bold text-neutral-800">{title}</span>
                <span className="mt-0.5 text-xs text-neutral-500">{note}</span>
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex flex-col gap-6">
          <section className={card}>
            <h2 className="mb-4 text-base font-semibold text-neutral-900">Next deadlines</h2>
            {dash.upcomingTests.length > 0 ? (
              <ul className="mb-5 flex flex-col gap-3">
                {dash.upcomingTests.map((test) => {
                  const [month, day] = test.dateStr.split('\n');
                  return (
                    <li key={test.id}>
                      <Link
                        href={`/assignments/${test.id}`}
                        className="ds-focus flex items-center gap-3.5 rounded-xl border border-neutral-200/90 p-3 transition-colors hover:border-neutral-400"
                      >
                        <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl border border-neutral-200">
                          <span className="text-xs leading-tight font-bold text-neutral-500">{month}</span>
                          <span className="text-base leading-tight font-extrabold text-neutral-900">{day}</span>
                        </span>
                        <span className="min-w-0 truncate text-sm font-bold text-neutral-900">{test.title}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mb-5 py-4 text-sm text-neutral-500">No upcoming deadlines.</p>
            )}
            <LinkButton href="/student/assessments" variant="secondary" className="w-full">
              See all assessments
            </LinkButton>
          </section>

          <section className="rounded-2xl bg-neutral-900 p-6 text-white shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-amber-300">
              <Sparkles className="size-4" aria-hidden /> What to study next
            </h2>
            <p className="mb-6 text-sm leading-relaxed text-neutral-200">
              {insight ? (
                <>
                  {insight.before}
                  <strong className="font-semibold text-white">{insight.topic}</strong>
                  {insight.after}
                </>
              ) : (
                'Finish a practice quiz to see which topics need work.'
              )}
            </p>
            <Link
              href="/student/study-plan"
              className="ds-focus flex min-h-11 items-center justify-between rounded-xl border border-neutral-700 bg-neutral-800 px-4 text-xs font-bold transition-colors hover:bg-neutral-700"
            >
              Open my study plan <ArrowRight className="size-4 text-amber-300" aria-hidden />
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
