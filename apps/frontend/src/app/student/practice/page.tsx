'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Calculator,
  Thermometer,
  Globe,
  Microscope,
  ChevronRight,
  BarChart2,
  Flame,
  Clock,
  CheckCircle2,
  Award,
  BookOpen,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { apiClient } from '@/services/api.client';
import { Button, Dialog, EmptyState, ErrorState, LoadingState, AiThinking } from '@/design-system';
import { StatCard } from '@/app/student/_components/StatCard';
import { isFinished, parseSession, practiceStats, scorePercent, type PracticeSession } from '@/lib/practice';

const TEMPLATE_QUESTIONS = 5;

interface GeneratedQuestion {
  id: string;
  question_text: string;
  options?: string[];
  answer?: string;
  difficulty: string;
  bloomLevel: string;
  ai_confidence_score: number;
  hint?: string;
}

const TEMPLATES = [
  {
    id: 't1',
    title: 'Algebra & Polynomials',
    subject: 'MATHEMATICS',
    topic: 'Quadratic equations and polynomials',
    description: 'Quadratic equations, polynomials, and complex numbers with step-by-step AI hints.',
    icon: <Calculator className="w-5 h-5 text-amber-600" />,
    badgeBg: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    id: 't2',
    title: 'Thermodynamics & Heat',
    subject: 'PHYSICS',
    topic: 'Heat transfer and entropy',
    description: 'Heat transfer, laws of thermodynamics, and entropy visualization challenges.',
    icon: <Thermometer className="w-5 h-5 text-orange-600" />,
    badgeBg: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  {
    id: 't3',
    title: 'Modern World History',
    subject: 'HISTORY',
    topic: 'WWII to Digital Age',
    description: 'World War II to the Digital Age. Chronology, treaties, and thematic analysis.',
    icon: <Globe className="w-5 h-5 text-blue-600" />,
    badgeBg: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  {
    id: 't4',
    title: 'Cellular Biology',
    subject: 'BIOLOGY',
    topic: 'Organelles and transcription',
    description: 'Micro-interactions, organelles, and genetic transcription practice questions.',
    icon: <Microscope className="w-5 h-5 text-emerald-600" />,
    badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
];

export default function PracticeDashboard() {
  const router = useRouter();

  const [history, setHistory] = useState<PracticeSession[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [generatingTemplateId, setGeneratingTemplateId] = useState<string | null>(null);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);

  const stats = useMemo(() => practiceStats(history), [history]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await apiClient.get<{ data: unknown }>('/generate/history');
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      setHistory(rows.map(parseSession).filter((session): session is PracticeSession => session !== null));
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Your practice history could not be loaded.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleStartPractice = async (template: (typeof TEMPLATES)[0]) => {
    setGeneratingTemplateId(template.id);
    try {
      const count = TEMPLATE_QUESTIONS;
      const res = await apiClient.post<{ success: boolean; data: GeneratedQuestion[] }>(
        '/generate/questions',
        {
          topic: template.topic,
          subject: template.subject,
          difficulty: 'MEDIUM',
          bloomLevel: 'APPLY',
          count,
        }
      );
      const questions = res.data.data;
      const timeLimit = count * 60;
      const newQuiz = {
        topic: template.topic,
        subject: template.subject,
        difficulty: 'MEDIUM',
        bloomLevel: 'APPLY',
        timeLimitSeconds: timeLimit,
        timeTakenSeconds: 0,
        score: 0,
        attempts: {},
        questions,
      };

      const saveRes = await apiClient.post<{ success: boolean; data: { id: string } }>(
        '/generate/session',
        newQuiz
      );
      router.push(`/student/practice/attempt?sessionId=${saveRes.data.data.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The practice quiz could not be created.');
    } finally {
      setGeneratingTemplateId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 p-4 md:p-8 max-w-[1600px] mx-auto text-slate-900 font-sans">
      {/* ── 1. Header Section ── */}
      <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-neutral-900">
            Practice quizzes
          </h1>
          <div className="flex items-center gap-2 text-sm text-neutral-500 font-medium">
            <span>Create a quiz on any topic, or start from a ready-made topic</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setIsTemplateModalOpen(true)}
            icon={<BookOpen className="size-4" />}
          >
            Ready-made topics
          </Button>
          <Button
            type="button"
            onClick={() => router.push('/student/practice/generate')}
            icon={<Sparkles className="size-4" />}
          >
            Create a quiz
          </Button>
        </div>
      </section>

      {/* ── 2. Stats from finished quizzes ── */}
      {!historyLoading && !historyError && (
        <section aria-label="Practice summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Average accuracy"
            value={stats.accuracy === null ? '–' : `${stats.accuracy}%`}
            hint={stats.accuracy === null ? 'No finished quizzes yet' : 'Across finished quizzes'}
            icon={<CheckCircle2 className="size-4" />}
          />
          <StatCard
            label="Time per question"
            value={stats.secondsPerQuestion === null ? '–' : `${stats.secondsPerQuestion}s`}
            hint={stats.secondsPerQuestion === null ? 'No answered questions yet' : 'Average for answered questions'}
            icon={<Clock className="size-4" />}
          />
          <StatCard
            label="Practice streak"
            value={`${stats.streakDays} ${stats.streakDays === 1 ? 'day' : 'days'}`}
            hint={stats.streakDays > 0 ? 'Days in a row with a finished quiz' : 'Finish a quiz to start one'}
            icon={<Flame className="size-4" />}
          />
          <StatCard
            label="Finished quizzes"
            value={stats.finished}
            hint={history.length === 0 ? 'No quizzes yet' : history.length > stats.finished ? `${history.length - stats.finished} not finished` : 'Every quiz you started'}
            icon={<Award className="size-4" />}
          />
        </section>
      )}

      {/* ── 3. Topic Templates & History Grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Available Topics (Span 2) */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-neutral-200/90 p-6 shadow-xs">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-semibold text-neutral-900">Ready-made topics</h2>
              <p className="text-xs text-neutral-500">AI writes a new set of questions each time you start</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {TEMPLATES.map((t) => (
              <div
                key={t.id}
                className="p-5 rounded-xl border border-neutral-200/90 bg-white hover:border-neutral-300 transition flex flex-col justify-between shadow-2xs group"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center shadow-2xs">
                      {t.icon}
                    </div>
                    <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded-full border ${t.badgeBg}`}>
                      {t.subject}
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-neutral-900 group-hover:text-[#e05934] transition-colors mb-1">
                    {t.title}
                  </h3>
                  <p className="text-xs text-neutral-500 mb-4 line-clamp-2 leading-relaxed">
                    {t.description}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-neutral-100">
                  <span className="text-xs font-semibold text-neutral-500 flex items-center gap-1">
                    <BarChart2 className="w-3.5 h-3.5" aria-hidden /> {TEMPLATE_QUESTIONS} questions
                  </span>
                  {generatingTemplateId === t.id ? (
                    <AiThinking label="Generating" />
                  ) : (
                    <Button size="sm" disabled={generatingTemplateId !== null} onClick={() => handleStartPractice(t)}>
                      Start<span className="sr-only"> {t.title}</span>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Practice History (Span 1) */}
        <div className="bg-white rounded-2xl border border-neutral-200/90 p-6 shadow-xs flex flex-col justify-between">
          <div>
            <h2 className="mb-4 text-base font-semibold text-neutral-900">Recent quizzes</h2>

            <div className="space-y-3 mb-4">
              {historyLoading ? (
                <LoadingState lines={3} />
              ) : historyError ? (
                <ErrorState message={historyError} onRetry={() => void loadHistory()} />
              ) : history.length > 0 ? (
                history.slice(0, 5).map((session) => {
                  const finished = isFinished(session);
                  const pct = scorePercent(session);
                  return (
                    <Link
                      key={session.id}
                      href={`/student/practice/attempt?sessionId=${session.id}`}
                      className="ds-focus flex items-center justify-between gap-3 rounded-xl border border-neutral-100 bg-neutral-50/60 p-3.5 transition-colors hover:border-neutral-200 hover:bg-white"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-neutral-900">{session.topic}</span>
                        <span className="mt-0.5 block text-xs text-neutral-500">
                          {new Date(session.createdAt).toLocaleDateString()} &middot; {session.questions.length} questions
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
                          !finished
                            ? 'bg-neutral-100 text-neutral-700'
                            : pct >= 80
                              ? 'bg-emerald-50 text-emerald-800'
                              : pct >= 50
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-50 text-rose-800'
                        }`}
                      >
                        {finished ? `${pct}%` : 'Not finished'}
                      </span>
                    </Link>
                  );
                })
              ) : (
                <EmptyState
                  icon={<Award size={28} />}
                  title="No quizzes yet"
                  description="Quizzes you start will appear here."
                />
              )}
            </div>
          </div>

          <Button
            variant="secondary"
            onClick={() => router.push('/student/practice/generate')}
            style={{ width: '100%' }}
          >
            Create a quiz
          </Button>
        </div>
      </div>

      {/* ── 4. Template Selection Modal ── */}
      <Dialog open={isTemplateModalOpen} onClose={() => setIsTemplateModalOpen(false)} title="Ready-made topics">
        <p className="text-xs mb-4" style={{ color: 'var(--text-secondary)', marginTop: 0 }}>Choose a topic. AI writes 5 new questions for it.</p>
        <div className="space-y-3">
          {TEMPLATES.map((t) => (
            <button
              type="button"
              key={`modal-${t.id}`}
              onClick={() => {
                setIsTemplateModalOpen(false);
                handleStartPractice(t);
              }}
              className="w-full text-left flex items-center gap-3.5 p-3.5 rounded-xl border border-neutral-200 bg-neutral-50 hover:bg-white hover:border-neutral-300 transition-colors cursor-pointer group"
            >
              <div className="w-10 h-10 rounded-xl bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                {t.icon}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-bold text-neutral-900 group-hover:text-[#e05934] transition-colors">
                  {t.title}
                </h4>
                <p className="text-xs text-neutral-500 truncate">{t.description}</p>
              </div>
              <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-neutral-900" />
            </button>
          ))}
        </div>
      </Dialog>
    </div>
  );
}