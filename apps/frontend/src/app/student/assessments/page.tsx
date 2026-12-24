'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { AlertCircle, BarChart3, Calendar, ClipboardCheck, Clock, Plus, Search, Timer, Zap } from 'lucide-react';
import { api } from '@/lib/api';
import { RescheduleModal } from '@/components/student/RescheduleModal';
import { Badge, Button, EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';
import { LinkButton } from '@/app/student/_components/LinkButton';
import { StatCard } from '@/app/student/_components/StatCard';
import { assessmentOutcome, dueLabel, isAttemptOpen } from '@/lib/student-assessments';

type DashboardCategory = 'UPCOMING' | 'COMPLETED' | 'MISSED' | 'LIVE NOW';

interface StudentAssessment {
  id: string;
  title: string;
  subject: string;
  dueDate: string;
  totalMarks: number;
  duration: number;
  attemptStatus: string;
  dashboardCategory: DashboardCategory;
  submittedAt?: string | null;
  /** Null until the result is released. */
  score?: number | null;
  evaluatedMarks?: number | null;
  teacherId?: string;
}

export default function StudentAssessmentsPage() {
  const router = useRouter();
  const [assessments, setAssessments] = useState<StudentAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [rescheduleItem, setRescheduleItem] = useState<StudentAssessment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [startingId, setStartingId] = useState<string | null>(null);

  const fetchAssessments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/student/assessments');
      setAssessments(res.data?.data ?? []);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Your assessments could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAssessments();
  }, [fetchAssessments]);

  const handleStart = async (id: string) => {
    setStartingId(id);
    try {
      await api.post(`/student/assessments/${id}/start`);
      router.push(`/assignments/${id}`);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'The assessment could not be started.');
      setStartingId(null);
    }
  };

  const counts = useMemo(() => {
    return {
      all: assessments.length,
      live: assessments.filter(a => a.dashboardCategory === 'LIVE NOW').length,
      upcoming: assessments.filter(a => a.dashboardCategory === 'UPCOMING').length,
      completed: assessments.filter(a => a.dashboardCategory === 'COMPLETED').length,
      released: assessments.filter((a) => a.attemptStatus === 'RESULT_PUBLISHED').length,
      missed: assessments.filter(a => a.dashboardCategory === 'MISSED').length,
    };
  }, [assessments]);

  const filteredAssessments = useMemo(() => {
    return assessments.filter(a => {
      const matchesCat =
        selectedCategory === 'ALL' ||
        a.dashboardCategory === selectedCategory;

      const matchesSearch =
        searchQuery === '' ||
        a.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.subject.toLowerCase().includes(searchQuery.toLowerCase());

      return matchesCat && matchesSearch;
    });
  }, [assessments, selectedCategory, searchQuery]);

  if (loading) return <LoadingState lines={8} />;
  if (error) return <ErrorState message={error} onRetry={fetchAssessments} />;

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 md:p-8">
      <PageHeader
        title="Assessments"
        subtitle="Work set by your teachers"
        actions={
          <LinkButton href="/student/practice" variant="secondary" icon={<Plus className="size-4" aria-hidden />}>
            Practice quiz
          </LinkButton>
        }
      />

      <section aria-label="Assessment summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="To do" value={counts.upcoming} hint="Not started yet" icon={<Zap className="size-4" />} />
        <StatCard label="In progress" value={counts.live} hint="Started, not handed in" icon={<Timer className="size-4" />} />
        <StatCard label="Handed in" value={counts.completed} hint={`${counts.released} with a released result`} icon={<ClipboardCheck className="size-4" />} />
        <StatCard label="Missed" value={counts.missed} hint="Deadline passed" icon={<AlertCircle className="size-4" />} />
      </section>

      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-neutral-200/90 bg-white p-4 shadow-xs sm:flex-row sm:items-center">
        <div role="group" aria-label="Filter assessments" className="flex flex-wrap gap-2">
          {[
            { key: 'ALL', label: 'All', count: counts.all },
            { key: 'UPCOMING', label: 'To do', count: counts.upcoming },
            { key: 'LIVE NOW', label: 'In progress', count: counts.live },
            { key: 'COMPLETED', label: 'Handed in', count: counts.completed },
            { key: 'MISSED', label: 'Missed', count: counts.missed },
          ].map((category) => (
            <button
              key={category.key}
              type="button"
              aria-pressed={selectedCategory === category.key}
              onClick={() => setSelectedCategory(category.key)}
              className={`ds-focus inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors ${
                selectedCategory === category.key ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              {category.label} <span className="tabular-nums opacity-80">{category.count}</span>
            </button>
          ))}
        </div>
        <div className="sm:w-64">
          <Input
            type="search"
            aria-label="Search assessments"
            placeholder="Search by title or subject"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            icon={<Search size={16} aria-hidden />}
          />
        </div>
      </div>

      {filteredAssessments.length === 0 ? (
        <section className="rounded-2xl border border-neutral-200/90 bg-white shadow-xs">
          <EmptyState
            icon={<ClipboardCheck size={40} aria-hidden />}
            title={assessments.length === 0 ? 'No assessments yet' : 'Nothing matches'}
            description={
              assessments.length === 0
                ? 'Assessments appear here when a teacher publishes them for your class.'
                : 'Try another filter or search.'
            }
          />
        </section>
      ) : (
        <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredAssessments.map((a) => {
            const open = isAttemptOpen(a.attemptStatus);
            const missed = a.dashboardCategory === 'MISSED';
            const completed = a.dashboardCategory === 'COMPLETED';
            const outcome = assessmentOutcome(a);
            return (
              <li
                key={a.id}
                className={`flex flex-col justify-between gap-4 rounded-2xl border bg-white p-6 shadow-xs ${
                  open && !missed ? 'border-orange-400' : 'border-neutral-200/90'
                }`}
              >
                <div>
                  <Badge variant={outcome.tone}>{outcome.label}</Badge>
                  <h2 className="mt-3 line-clamp-2 text-base font-bold text-neutral-900">{a.title}</h2>
                  <p className="mt-0.5 text-xs font-semibold text-neutral-500">
                    {a.subject} &middot; {a.totalMarks} marks
                  </p>
                  <dl className="mt-4 space-y-2 border-t border-neutral-100 pt-3 text-xs font-medium text-neutral-600">
                    <div className="flex items-center gap-2">
                      <Calendar className="size-3.5 text-neutral-400" aria-hidden />
                      <dt className="sr-only">Due</dt>
                      <dd>Due {dueLabel(a.dueDate)}</dd>
                    </div>
                    {a.duration > 0 && (
                      <div className="flex items-center gap-2">
                        <Clock className="size-3.5 text-neutral-400" aria-hidden />
                        <dt className="sr-only">Planned time</dt>
                        <dd>{a.duration} minutes</dd>
                      </div>
                    )}
                    {outcome.score && (
                      <div className="flex items-center gap-2 font-bold text-neutral-900">
                        <BarChart3 className="size-3.5" aria-hidden />
                        <dt className="sr-only">Score</dt>
                        <dd>{outcome.score}</dd>
                      </div>
                    )}
                  </dl>
                </div>

                {missed ? (
                  <Button variant="outline" onClick={() => setRescheduleItem(a)}>
                    Ask to reschedule
                  </Button>
                ) : completed ? (
                  <LinkButton href={outcome.released ? '/student/results' : `/assignments/${a.id}`} variant="secondary">
                    {outcome.released ? 'See my result' : 'Open'}
                  </LinkButton>
                ) : open ? (
                  <LinkButton href={`/assignments/${a.id}`}>Continue</LinkButton>
                ) : (
                  <Button loading={startingId === a.id} disabled={startingId !== null} onClick={() => void handleStart(a.id)}>
                    Start
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rescheduleItem && (
        <RescheduleModal
          isOpen={!!rescheduleItem}
          onClose={() => setRescheduleItem(null)}
          assessmentId={rescheduleItem.id}
          courseTitle={rescheduleItem.title}
          originalDate={rescheduleItem.dueDate}
          teacherId={rescheduleItem.teacherId || ''}
        />
      )}
    </div>
  );
}
