'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, ListChecks, Play, Sparkles, Target } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, EmptyState, ErrorState, LoadingState, PageHeader } from '@/design-system';
import { LinkButton } from '@/app/student/_components/LinkButton';
import { StatCard } from '@/app/student/_components/StatCard';
import { practiceLink } from '@/lib/practice';
import { readDoneTasks, type StudyPlan } from '@/lib/study-plan';
import { learningService } from '@/services/learning.service';
import { useAuthStore } from '@/store/auth.store';

const DIFFICULTY_LABELS: Record<string, string> = { EASY: 'Easy', MEDIUM: 'Medium', HARD: 'Hard' };

const messageOf = (err: unknown, fallback: string): string => (err instanceof Error && err.message ? err.message : fallback);

export default function StudyPlanPage() {
  const userId = useAuthStore((state) => state.user?.id);
  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const savedTicks: unknown = useAuthStore((state) => state.user?.preferences?.studyPlanDone);
  const done = plan ? readDoneTasks(savedTicks, plan) : [];
  const lastSave = useRef<Promise<void>>(Promise.resolve());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setLoadError(null);
    try {
      setPlan(await learningService.getStudyPlan(userId));
    } catch (err) {
      setLoadError(messageOf(err, 'Your study plan could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const createPlan = async () => {
    if (!userId || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      setPlan(await learningService.generateStudyPlan(userId));
      toast.success('Your new study plan is ready');
    } catch (err) {
      setCreateError(messageOf(err, 'The study plan could not be created.'));
    } finally {
      setCreating(false);
    }
  };

  const toggle = (title: string) => {
    if (!plan) return;
    const next = done.includes(title) ? done.filter((item) => item !== title) : [...done, title];
    const show = (ticks: string[]) =>
      useAuthStore.setState((state) =>
        state.user
          ? { user: { ...state.user, preferences: { ...state.user.preferences, studyPlanDone: { planId: plan.id, done: ticks } } } }
          : state,
      );
    show(next);
    // One save at a time, so that quick ticks cannot arrive in the wrong order.
    lastSave.current = lastSave.current.then(() => learningService.saveDoneTasks(plan.id, next)).catch(() => {
      show(done);
      toast.error('Your tick could not be saved. Check your connection and try again.', { id: 'study-plan-save' });
    });
  };

  if (loading) return <LoadingState lines={8} />;
  if (loadError) return <ErrorState message={loadError} onRetry={() => void load()} />;

  const minutesLeft = plan
    ? plan.tasks.filter((task) => !done.includes(task.title)).reduce((sum, task) => sum + task.estimatedMinutes, 0)
    : 0;

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 p-4 md:p-8">
      <PageHeader
        title="Study plan"
        subtitle={
          plan
            ? `${plan.title}${plan.createdAt ? ` · created ${new Date(plan.createdAt).toLocaleDateString()}` : ''}`
            : 'Topics to review, chosen from your weakest results'
        }
        actions={
          plan && (
            <Button loading={creating} onClick={() => void createPlan()} icon={<Sparkles size={16} aria-hidden />}>
              {creating ? 'Creating plan' : 'Create a new plan'}
            </Button>
          )
        }
      />

      {createError && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden />
          {createError}
        </p>
      )}

      {!plan ? (
        <section className="flex flex-col items-center rounded-2xl border border-neutral-200/90 bg-white shadow-xs">
          <EmptyState
            icon={<ListChecks size={40} aria-hidden />}
            title="You have no study plan yet"
            description="AI looks at the topics where your quiz and exam results were low and lists what to review first."
          />
          <div className="pb-10">
            <Button loading={creating} onClick={() => void createPlan()} icon={<Sparkles size={16} aria-hidden />}>
              {creating ? 'Creating plan' : 'Create my study plan'}
            </Button>
          </div>
        </section>
      ) : (
        <>
          <section aria-label="Plan summary" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Topics reviewed"
              value={`${done.length} of ${plan.tasks.length}`}
              hint="Saved with your account"
              icon={<CheckCircle2 className="size-4" />}
            />
            <StatCard
              label="Time left"
              value={`${minutesLeft} min`}
              hint={`${plan.estimatedTimeMins} min for the whole plan`}
              icon={<Clock className="size-4" />}
            />
            <StatCard
              label="Practice level"
              value={DIFFICULTY_LABELS[plan.difficultyTarget] ?? '–'}
              hint="Suggested for your next quiz"
              icon={<Target className="size-4" />}
            />
          </section>

          <section className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs sm:p-6">
            <h2 className="mb-4 text-base font-semibold text-neutral-900">Topics to review</h2>
            {plan.tasks.length === 0 ? (
              <p className="text-sm text-neutral-500">This plan has no topics. Create a new plan to try again.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {plan.tasks.map((task, index) => {
                  const checked = done.includes(task.title);
                  return (
                    <li
                      key={`${task.title}-${index}`}
                      className="flex flex-col gap-4 rounded-xl border border-neutral-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <label className="flex min-w-0 cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(task.title)}
                          className="mt-1 size-4 shrink-0 accent-emerald-600"
                        />
                        <span className="min-w-0">
                          <span className={`block text-sm font-bold ${checked ? 'text-neutral-500 line-through' : 'text-neutral-900'}`}>
                            {task.title}
                          </span>
                          {task.learningOutcome && <span className="mt-0.5 block text-xs text-neutral-500">{task.learningOutcome}</span>}
                          {task.estimatedMinutes > 0 && (
                            <span className="mt-1 block text-xs font-medium text-neutral-500">About {task.estimatedMinutes} min</span>
                          )}
                        </span>
                      </label>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <LinkButton
                          href={`/student/tutor?topic=${encodeURIComponent(task.subject || task.title)}`}
                          variant="secondary"
                          icon={<Sparkles size={14} aria-hidden />}
                        >
                          Ask the tutor
                        </LinkButton>
                        <LinkButton
                          href={practiceLink(task.subject || task.title)}
                          variant="secondary"
                          icon={<Play size={14} aria-hidden />}
                        >
                          Practise
                        </LinkButton>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
