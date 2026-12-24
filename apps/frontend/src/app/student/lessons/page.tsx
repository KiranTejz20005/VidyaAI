'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, Clock, Search, Sparkles } from 'lucide-react';
import { EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';
import { LinkButton } from '@/app/student/_components/LinkButton';
import { api } from '@/lib/api';
import { lessonDuration } from '@/lib/lesson-content';

interface StudentLesson {
  id: string;
  title: string;
  subject: string;
  duration: string | null;
  createdAt: string;
}

export default function StudentLessonsPage() {
  const [lessons, setLessons] = useState<StudentLesson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.get<{ data: StudentLesson[] | null }>('/student/lessons');
      setLessons(res.data.data ?? []);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Your lessons could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const subjects = useMemo(() => [...new Set((lessons ?? []).map((lesson) => lesson.subject))].sort(), [lessons]);
  const shown = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    return (lessons ?? []).filter(
      (lesson) =>
        (!subject || lesson.subject === subject) &&
        (!wanted || lesson.title.toLowerCase().includes(wanted) || lesson.subject.toLowerCase().includes(wanted)),
    );
  }, [lessons, query, subject]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!lessons) return <LoadingState lines={8} />;

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 md:p-8">
      <PageHeader
        title="Lessons"
        subtitle={lessons.length > 0 ? `${lessons.length} ${lessons.length === 1 ? 'lesson' : 'lessons'} from your teachers` : undefined}
        actions={
          <LinkButton href="/student/tutor" variant="secondary" icon={<Sparkles className="size-4" aria-hidden />}>
            Ask the AI tutor
          </LinkButton>
        }
      />

      {lessons.length === 0 ? (
        <section className="rounded-2xl border border-neutral-200/90 bg-white shadow-xs">
          <EmptyState icon={<BookOpen size={40} aria-hidden />} title="No lessons yet" description="Lessons your teachers share with your class appear here." />
        </section>
      ) : (
        <>
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-neutral-200/90 bg-white p-4 shadow-xs sm:flex-row sm:items-center">
            <div role="group" aria-label="Filter by subject" className="flex flex-wrap gap-2">
              {['', ...subjects].map((name) => (
                <button
                  key={name || 'all'}
                  type="button"
                  aria-pressed={subject === name}
                  onClick={() => setSubject(name)}
                  className={`ds-focus min-h-10 rounded-xl px-3 text-xs font-bold transition-colors ${
                    subject === name ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                  }`}
                >
                  {name || 'All subjects'}
                </button>
              ))}
            </div>
            <div className="sm:w-64">
              <Input
                type="search"
                aria-label="Search lessons"
                placeholder="Search lessons"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                icon={<Search size={16} aria-hidden />}
              />
            </div>
          </div>

          {shown.length === 0 ? (
            <p role="status" className="rounded-2xl border border-dashed border-neutral-200 bg-white py-12 text-center text-sm text-neutral-500">
              No lesson matches your search.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {shown.map((lesson) => {
                const duration = lessonDuration(lesson.duration);
                return (
                  <li key={lesson.id}>
                    <Link
                      href={`/student/lessons/${lesson.id}`}
                      className="ds-focus flex h-full flex-col gap-4 rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-xs transition-colors hover:border-neutral-400"
                    >
                      <span className="self-start rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 text-xs font-bold text-neutral-700">
                        {lesson.subject}
                      </span>
                      <span className="line-clamp-2 text-base font-bold text-neutral-900">{lesson.title}</span>
                      <span className="mt-auto flex items-center justify-between gap-3 border-t border-neutral-100 pt-3 text-xs">
                        <span className="flex items-center gap-1 text-neutral-500">
                          {duration ? (
                            <>
                              <Clock className="size-3.5" aria-hidden /> {duration}
                            </>
                          ) : (
                            `Added ${new Date(lesson.createdAt).toLocaleDateString()}`
                          )}
                        </span>
                        <span className="flex items-center gap-1 font-bold text-(--brand)">
                          Open <ArrowRight className="size-3.5" aria-hidden />
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
