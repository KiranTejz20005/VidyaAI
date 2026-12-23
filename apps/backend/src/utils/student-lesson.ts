import type { LessonPlan } from '@prisma/client';

const TEACHER_ONLY = ['teacherNotes', 'notes'];

function withoutTeacherNotes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutTeacherNotes);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !TEACHER_ONLY.includes(key))
      .map(([key, entry]) => [key, withoutTeacherNotes(entry)]),
  );
}

/** A lesson as students may see it. `content` often holds the whole AI plan as JSON, notes to the teacher included. */
export function lessonForStudent(lesson: LessonPlan) {
  let content = lesson.content;
  try {
    content = JSON.stringify(withoutTeacherNotes(JSON.parse(lesson.content)));
  } catch {
    // Plain text written by a teacher.
  }
  return { ...lesson, content, activities: withoutTeacherNotes(lesson.activities) };
}
