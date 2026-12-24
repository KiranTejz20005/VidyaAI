'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, Award, Check, CheckCircle, ChevronLeft, Clock, Lightbulb, X } from 'lucide-react';
import { Button, EmptyState, ErrorState, LoadingState } from '@/design-system';
import { apiClient } from '@/services/api.client';
import { LinkButton } from '@/app/student/_components/LinkButton';
import {
  formatClock,
  isFinished,
  optionLetter,
  optionText,
  parseSession,
  scorePercent,
  toChoiceLetter,
  type PracticeSession,
} from '@/lib/practice';

const LAST_SECONDS = 30;

const errorMessage = (err: unknown, fallback: string): string => (err instanceof Error && err.message ? err.message : fallback);

function AttemptPage({ sessionId, retake }: { sessionId: string; retake: boolean }) {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    apiClient
      .get<{ data: unknown }>(`/generate/session/${encodeURIComponent(sessionId)}`)
      .then((res) => {
        if (!active) return;
        const parsed = parseSession(res.data?.data);
        if (parsed) setSession(parsed);
        else setLoadError('This quiz could not be read.');
      })
      .catch((err: unknown) => {
        if (active) setLoadError(errorMessage(err, 'This quiz could not be loaded.'));
      });
    return () => {
      active = false;
    };
  }, [sessionId, reload]);

  if (loadError) {
    return (
      <ErrorState
        message={loadError}
        onRetry={() => {
          setLoadError(null);
          setReload((value) => value + 1);
        }}
      />
    );
  }
  if (!session) return <LoadingState lines={8} />;
  if (session.questions.length === 0) {
    return (
      <EmptyState title="This quiz has no questions" description="Generate a new quiz from the practice page." />
    );
  }
  return <Quiz initial={session} startOver={retake} />;
}

function Quiz({ initial, startOver }: { initial: PracticeSession; startOver: boolean }) {
  // Set once the server has marked the quiz. Its score is the only one shown.
  const [result, setResult] = useState<PracticeSession | null>(isFinished(initial) && !startOver ? initial : null);
  const [answers, setAnswers] = useState<Record<number, string>>(startOver ? {} : initial.attempts);
  const [shownHints, setShownHints] = useState<Record<number, boolean>>({});
  const [elapsed, setElapsed] = useState(0);
  const [timeUp, setTimeUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justFinished, setJustFinished] = useState(false);

  // The timer fires outside React's render cycle, so what gets submitted is read from refs, never from a closure.
  const answersRef = useRef(answers);
  const startedAtRef = useRef(0);
  const submittingRef = useRef(false);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);

  const limit = initial.timeLimitSeconds;
  const finished = result !== null;

  const submit = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const seconds = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    try {
      const res = await apiClient.put<{ data: unknown }>(`/generate/session/${encodeURIComponent(initial.id)}`, {
        timeTakenSeconds: limit > 0 ? Math.min(limit, seconds) : seconds,
        attempts: answersRef.current,
      });
      const marked = parseSession(res.data?.data);
      if (!marked) throw new Error('The server did not return a result.');
      setResult(marked);
      setAnswers(marked.attempts);
      setJustFinished(true);
    } catch (err) {
      setSaveError(errorMessage(err, 'Your quiz could not be submitted.'));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }, [initial.id, limit]);

  useEffect(() => {
    if (finished || timeUp) return;
    if (startedAtRef.current === 0) startedAtRef.current = Date.now();
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setElapsed(seconds);
      if (limit > 0 && seconds >= limit) {
        clearInterval(timer);
        setTimeUp(true);
        void submit();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [finished, timeUp, limit, submit]);

  useEffect(() => {
    if (justFinished) resultHeadingRef.current?.focus();
  }, [justFinished]);

  const choose = (index: number, letter: string) => {
    const next = { ...answersRef.current, [index]: letter };
    answersRef.current = next;
    setAnswers(next);
  };

  const quiz = result ?? initial;
  const locked = finished || saving || timeUp;
  const secondsLeft = Math.max(0, limit - elapsed);
  const nearlyOut = limit > 0 && secondsLeft <= LAST_SECONDS;
  const unanswered = quiz.questions.length - Object.keys(answers).length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-2 py-2 pb-20 sm:px-4 sm:py-4">
      <div className="sticky top-20 z-20 flex items-center justify-between gap-4 rounded-2xl border border-neutral-200/90 bg-white p-3.5 shadow-xs sm:p-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <Link
            href="/student/practice"
            className="ds-focus inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
          >
            <ChevronLeft size={16} aria-hidden /> {finished ? 'Practice' : 'Exit'}
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold tracking-tight text-neutral-900 sm:text-lg">{quiz.topic} quiz</h1>
            <p className="truncate text-xs font-medium text-neutral-500">
              {quiz.subject} &middot; {quiz.questions.length} {quiz.questions.length === 1 ? 'question' : 'questions'}
            </p>
          </div>
        </div>
        {!finished && (
          <div
            role="timer"
            aria-label={limit > 0 ? 'Time left' : 'Time spent'}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-1.5 text-sm font-bold ${
              nearlyOut ? 'border-red-200 bg-red-50 text-red-700' : 'border-blue-200 bg-blue-50 text-blue-800'
            }`}
          >
            <Clock size={16} aria-hidden />
            <span className="font-mono tabular-nums">{formatClock(limit > 0 ? secondsLeft : elapsed)}</span>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {!finished && nearlyOut && !timeUp ? `Less than ${LAST_SECONDS} seconds left` : ''}
        {timeUp && saving ? 'Time is up. Submitting your answers.' : ''}
      </p>

      {result && (
        <section className="rounded-2xl border border-emerald-300 bg-emerald-50/70 p-8 text-center shadow-xs">
          <Award size={44} className="mx-auto mb-3 text-emerald-600" aria-hidden />
          <h2 ref={resultHeadingRef} tabIndex={-1} className="mb-1 text-2xl font-extrabold text-neutral-900 outline-none">
            You scored {result.score} out of {result.questions.length}
          </h2>
          <p className="mb-6 text-sm text-neutral-600">
            {scorePercent(result)}% correct in {formatClock(result.timeTakenSeconds)}. Check each answer below.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <LinkButton href="/student/practice">Back to practice</LinkButton>
            <LinkButton href="/student/mastery" variant="secondary">
              View my mastery
            </LinkButton>
          </div>
        </section>
      )}

      {quiz.questions.map((question, index) => {
        const chosen = answers[index];
        const correct = toChoiceLetter(question.answer, question.options);
        const hintId = `hint-${index}`;
        return (
          <fieldset
            key={question.id || index}
            disabled={locked}
            className="min-w-0 rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs sm:p-6"
          >
            <legend className="sr-only">
              Question {index + 1}: {question.questionText}
            </legend>
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-neutral-200 pb-3">
              <div className="flex items-center gap-2" aria-hidden>
                <CheckCircle size={20} className={chosen ? 'text-emerald-600' : 'text-neutral-300'} />
                <span className="text-[15px] font-bold">Question {index + 1}</span>
              </div>
              {finished && (
                <span
                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold ${
                    chosen && chosen === correct ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                  }`}
                >
                  {chosen && chosen === correct ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}
                  {chosen ? (chosen === correct ? 'Correct' : 'Incorrect') : 'Not answered'}
                </span>
              )}
            </div>

            <p aria-hidden className="mb-5 text-[15px] leading-relaxed font-medium whitespace-pre-wrap text-neutral-900">
              {question.questionText}
            </p>

            <div className="flex flex-col gap-2.5">
              {question.options.map((option, optionIndex) => {
                const letter = optionLetter(optionIndex);
                const selected = chosen === letter;
                const isKey = finished && correct === letter;
                const isWrongPick = finished && selected && !isKey;
                const tone = isKey
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold'
                  : isWrongPick
                    ? 'border-red-500 bg-red-50 text-red-900 font-semibold'
                    : selected
                      ? 'border-blue-500 bg-blue-50 text-blue-900 font-semibold'
                      : 'border-neutral-200 bg-neutral-50 text-neutral-800';
                return (
                  <label
                    key={letter}
                    className={`flex min-h-11 items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-blue-600 has-focus-visible:ring-offset-2 ${tone} ${
                      locked ? '' : 'cursor-pointer hover:border-neutral-400'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <input
                        type="radio"
                        name={`question-${index}`}
                        value={letter}
                        checked={selected}
                        onChange={() => choose(index, letter)}
                        className="size-4 shrink-0 accent-blue-600"
                      />
                      <span>{optionText(option)}</span>
                    </span>
                    {isKey && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs">
                        <Check size={16} aria-hidden /> Correct answer
                      </span>
                    )}
                    {isWrongPick && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs">
                        <X size={16} aria-hidden /> Your answer
                      </span>
                    )}
                  </label>
                );
              })}
            </div>

            {question.hint && !finished && (
              <div className="mt-4">
                <button
                  type="button"
                  aria-expanded={!!shownHints[index]}
                  aria-controls={hintId}
                  onClick={() => setShownHints((shown) => ({ ...shown, [index]: !shown[index] }))}
                  className="ds-focus inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-800"
                >
                  <Lightbulb size={14} aria-hidden /> {shownHints[index] ? 'Hide hint' : 'Show hint'}
                </button>
                <p id={hintId} hidden={!shownHints[index]} className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  {question.hint}
                </p>
              </div>
            )}
          </fieldset>
        );
      })}

      {!finished && (
        <section className="rounded-2xl border border-neutral-200/90 bg-white p-6 text-center shadow-xs sm:p-8">
          <h2 className="mb-2 text-lg font-bold text-neutral-900">{timeUp ? 'Time is up' : 'Ready to submit?'}</h2>
          <p className="mb-6 text-sm text-neutral-500">
            {unanswered > 0
              ? `${unanswered} of ${quiz.questions.length} questions still ${unanswered === 1 ? 'has' : 'have'} no answer.`
              : 'All questions are answered.'}{' '}
            You cannot change your answers after submitting.
          </p>
          {saveError && (
            <p role="alert" className="mb-5 flex items-start justify-center gap-2 text-sm text-red-700">
              <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
              <span>Not submitted: {saveError} Your answers are still on this page.</span>
            </p>
          )}
          <Button onClick={() => void submit()} loading={saving} icon={<CheckCircle size={16} aria-hidden />}>
            {saving ? 'Submitting' : saveError ? 'Try again' : 'Submit quiz'}
          </Button>
        </section>
      )}
    </div>
  );
}

function AttemptRoute() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('sessionId');
  const retake = searchParams.get('retake') === 'true';
  if (!sessionId) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center py-12">
        <EmptyState title="No quiz selected" description="Start or continue a quiz from the practice page." />
        <LinkButton href="/student/practice">Go to practice</LinkButton>
      </div>
    );
  }
  // The key gives every quiz its own answers, timer and result.
  return <AttemptPage key={`${sessionId}:${retake}`} sessionId={sessionId} retake={retake} />;
}

export default function PracticeAttemptPage() {
  return (
    <Suspense fallback={<LoadingState lines={8} />}>
      <AttemptRoute />
    </Suspense>
  );
}
