'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Award, BarChart3, CheckCircle2, Sparkles, Target, TrendingUp } from 'lucide-react';
import { ErrorState, LoadingState, PageHeader } from '@/design-system';
import { LinkButton } from '@/app/student/_components/LinkButton';
import { StatCard } from '@/app/student/_components/StatCard';
import { practiceLink } from '@/lib/practice';
import { learningService, type StudentLearningProfile } from '@/services/learning.service';
import { useAuthStore } from '@/store/auth.store';

export default function MasteryPage() {
  const userId = useAuthStore((state) => state.user?.id);
  const [profile, setProfile] = useState<StudentLearningProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setError(null);
    try {
      setProfile(await learningService.getStudentProfile(userId));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Your mastery data could not be loaded.');
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!profile) return <LoadingState lines={8} />;

  const strong = profile.strongConcepts ?? [];
  const weak = profile.weakConcepts ?? [];
  // A profile starts at 0 with no topics, which means "nothing measured yet", not a score of 0%.
  const measured = profile.overallMasteryScore > 0 || strong.length > 0 || weak.length > 0;

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 md:p-8">
      <PageHeader
        title="Topic mastery"
        subtitle="Built from your finished practice quizzes and released results"
        actions={
          <LinkButton href={weak[0] ? practiceLink(weak[0]) : '/student/practice'} icon={<Sparkles size={16} aria-hidden />}>
            {weak[0] ? 'Practise my weakest topic' : 'Start a practice quiz'}
          </LinkButton>
        }
      />

      <section aria-label="Mastery summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Overall mastery"
          value={measured ? `${profile.overallMasteryScore}%` : '–'}
          hint={measured ? 'Recent scores count the most' : 'Finish a quiz to measure it'}
          icon={<Target className="size-4" />}
        />
        <StatCard
          label="Latest change"
          value={measured ? profile.learningVelocity || '–' : '–'}
          hint="Compared with before your last result"
          icon={<TrendingUp className="size-4" />}
        />
        <StatCard label="Strong topics" value={strong.length} hint="Last score of 80% or more" icon={<BarChart3 className="size-4" />} />
        <StatCard
          label="Exam readiness"
          value={measured ? `${profile.predictedReadiness}%` : '–'}
          hint="An estimate, not a grade"
          icon={<Award className="size-4" />}
        />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-xs">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-neutral-900">
            <CheckCircle2 className="size-5 text-emerald-600" aria-hidden /> Strong topics
          </h2>
          {strong.length > 0 ? (
            <ul className="flex flex-col gap-2.5">
              {strong.map((topic) => (
                <li key={topic} className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5 text-sm font-semibold text-emerald-950">
                  {topic}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-neutral-500">A topic appears here once you score 80% or more on it.</p>
          )}
        </section>

        <section className="rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-xs">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-neutral-900">
            <AlertTriangle className="size-5 text-rose-600" aria-hidden /> Topics to practise
          </h2>
          {weak.length > 0 ? (
            <ul className="flex flex-col gap-2.5">
              {weak.map((topic) => (
                <li key={topic} className="flex items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50/60 p-3.5">
                  <span className="text-sm font-semibold text-rose-950">{topic}</span>
                  <Link
                    href={practiceLink(topic)}
                    className="ds-focus inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-bold text-rose-800 hover:underline"
                  >
                    Practise<span className="sr-only"> {topic}</span>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-neutral-500">
              {measured
                ? 'None of your recent topics scored below 60%.'
                : 'Nothing has been measured yet. Finish a practice quiz to see which topics need work.'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
