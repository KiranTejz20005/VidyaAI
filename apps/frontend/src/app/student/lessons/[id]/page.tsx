'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Award, BookOpen, ChevronLeft, Clock, Sparkles } from 'lucide-react';
import { MessageMarkdown } from '@/components/ui/Message';
import { EmptyState, ErrorState, LoadingState } from '@/design-system';
import { LinkButton } from '@/app/student/_components/LinkButton';
import { api } from '@/lib/api';
import { lessonDuration, lessonSections, toLines } from '@/lib/lesson-content';
import { practiceLink } from '@/lib/practice';

interface LessonDetail {
  id: string;
  title: string;
  subject: string;
  grade?: string | null;
  duration?: string | null;
  objectives?: unknown;
  activities?: unknown;
  content?: string | null;
}

const card = 'rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-xs';

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-neutral-700 marker:text-(--brand)">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

export default function StudentLessonDetailPage() {
  const lessonId = useParams<{ id: string }>().id;
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setMissing(false);
    try {
      const res = await api.get<{ data: LessonDetail }>(`/student/lessons/${lessonId}`);
      setLesson(res.data.data);
    } catch (err) {
      if ((err as { response?: { status?: number } })?.response?.status === 404) setMissing(true);
      else setError(err instanceof Error && err.message ? err.message : 'This lesson could not be loaded.');
    }
  }, [lessonId]);

  useEffect(() => {
    void load();
  }, [load]);

  const back = (
    <Link href="/student/lessons" className="ds-focus inline-flex min-h-10 items-center gap-1 self-start text-sm font-medium text-neutral-600 hover:text-neutral-900">
      <ChevronLeft size={16} aria-hidden /> All lessons
    </Link>
  );

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (missing) {
    return (
      <div className="mx-auto flex max-w-[1200px] flex-col p-4 md:p-8">
        {back}
        <EmptyState icon={<BookOpen size={40} aria-hidden />} title="Lesson not found" description="It may have been removed by your teacher." />
      </div>
    );
  }
  if (!lesson) return <LoadingState lines={8} />;

  const objectives = toLines(lesson.objectives);
  const activities = toLines(lesson.activities);
  const sections = lessonSections(lesson.content);
  const duration = lessonDuration(lesson.duration);
  const tutorLink = `/student/tutor?topic=${encodeURIComponent(lesson.title)}`;

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 p-4 md:p-8">
      {back}
      <header className={`${card} flex flex-col gap-4 md:flex-row md:items-end md:justify-between`}>
        <div className="min-w-0">
          <p className="mb-2 flex flex-wrap items-center gap-3 text-xs font-semibold text-neutral-600">
            <span className="rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-orange-800">{lesson.subject}</span>
            {duration && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" aria-hidden /> {duration}
              </span>
            )}
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-neutral-900 md:text-3xl">{lesson.title}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={tutorLink} icon={<Sparkles className="size-4" aria-hidden />}>
            Ask the AI tutor
          </LinkButton>
          <LinkButton href={practiceLink(lesson.title, lesson.subject)} variant="secondary" icon={<Award className="size-4" aria-hidden />}>
            Practise this lesson
          </LinkButton>
        </div>
      </header>

      {objectives.length > 0 && (
        <section className={card}>
          <h2 className="mb-3 text-base font-bold text-neutral-900">Learning objectives</h2>
          <BulletList items={objectives} />
        </section>
      )}

      {sections.map((section) => (
        <section key={section.title} className={card}>
          <h2 className="mb-3 text-base font-bold text-neutral-900">{section.title}</h2>
          {section.kind === 'list' ? (
            <BulletList items={section.items} />
          ) : (
            <MessageMarkdown className="text-sm text-neutral-700">{section.body}</MessageMarkdown>
          )}
        </section>
      ))}

      {activities.length > 0 && (
        <section className={card}>
          <h2 className="mb-3 text-base font-bold text-neutral-900">Class activities</h2>
          <BulletList items={activities} />
        </section>
      )}

      {objectives.length === 0 && sections.length === 0 && activities.length === 0 && (
        <section className={card}>
          <p className="text-sm text-neutral-600">Your teacher has not added any content to this lesson yet.</p>
        </section>
      )}
    </div>
  );
}
