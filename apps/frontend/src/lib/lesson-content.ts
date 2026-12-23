export type LessonSection = { title: string } & ({ kind: 'markdown'; body: string } | { kind: 'list'; items: string[] });

/**
 * Parts of a generated lesson plan that are written for students, in reading order.
 * Teacher notes and classroom-management parts are left out on purpose.
 */
const STUDENT_SECTIONS: readonly [key: string, title: string][] = [
  ['introduction', 'Introduction'],
  ['prerequisites', 'Before you start'],
  ['coreConcepts', 'Core concepts'],
  ['materials', 'Materials'],
  ['practicalExercises', 'Practice exercises'],
  ['homework', 'Homework'],
  ['outcomes', 'What you should be able to do'],
];

/** Accepts an array, a JSON array in a string, or one item per line. */
export function toLines(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
  if (typeof value !== 'string') return [];
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return toLines(parsed);
    } catch {
      // Not JSON after all: read it as plain lines.
    }
  }
  return trimmed.split('\n').map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
}

/** `content` is either markdown or the JSON written by the lesson copilot. */
export function lessonSections(content: unknown): LessonSection[] {
  if (typeof content !== 'string' || !content.trim()) return [];
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    let plan: unknown;
    try {
      plan = JSON.parse(trimmed);
    } catch {
      // Raw JSON-like text could contain teacher notes, so it is not shown.
      return [];
    }
    const record = plan as Record<string, unknown>;
    return STUDENT_SECTIONS.flatMap(([key, title]): LessonSection[] => {
      const value = record[key];
      if (Array.isArray(value)) {
        const items = toLines(value);
        return items.length > 0 ? [{ kind: 'list', title, items }] : [];
      }
      return typeof value === 'string' && value.trim() ? [{ kind: 'markdown', title, body: value.trim() }] : [];
    });
  }
  return [{ kind: 'markdown', title: 'Lesson', body: trimmed }];
}

/** Minutes are stored as a number in a string; other plans store DAILY, WEEKLY or MONTHLY. */
export function lessonDuration(duration: unknown): string | null {
  const raw = String(duration ?? '').trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw) > 0 ? `${Number(raw)} min` : null;
  return /^[A-Z]+$/.test(raw) ? `${raw.charAt(0)}${raw.slice(1).toLowerCase()} plan` : raw;
}
