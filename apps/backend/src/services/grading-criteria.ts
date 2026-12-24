/**
 * Every graded item needs a stable id so a teacher's edit reaches the right row. Rubric items use
 * the rubric's criterion id; work graded without a rubric is identified by question number.
 */

type RawGrade = Record<string, unknown>;

const slug = (value: unknown) =>
  String(value ?? '')
    .trim()
    .replace(/^(?:q(?:uestion)?|ans(?:wer)?)\s*[:.\-)]?\s*(?=\d)/i, '')
    .replace(/[^0-9a-z]/gi, '')
    .toLowerCase();

const firstDefined = (item: RawGrade, keys: string[]) => keys.map((k) => item[k]).find((v) => v !== undefined && v !== null && v !== '');

export function questionCriterionId(questionNumber: unknown): string {
  return `question-${slug(questionNumber)}`;
}

/** Fills in missing ids and names. Ids are unique within the list and stable for the same input. */
export function withCriterionIds(raw: unknown): RawGrade[] {
  if (!Array.isArray(raw)) return [];
  const used = new Set<string>();
  return raw
    .filter((item): item is RawGrade => Boolean(item) && typeof item === 'object')
    .map((item, index) => {
      const number = firstDefined(item, ['questionNumber', 'number', 'questionNo', 'qNo']) ?? index + 1;
      const known = firstDefined(item, ['criterionId', 'criteriaId']);
      const base = known !== undefined ? String(known) : questionCriterionId(number);
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
      used.add(id);
      return {
        ...item,
        criterionId: id,
        criterionName: String(firstDefined(item, ['criterionName', 'name']) ?? `Question ${number}`),
      };
    });
}

/**
 * Turns the AI's per-question marks into gradeable items, each kept within 0..max.
 * Returns null when any question lacks a usable maximum, because a total could not be trusted.
 */
export function gradeByQuestion(questions: unknown): { grades: RawGrade[]; total: number } | null {
  const items = withCriterionIds(questions);
  if (items.length === 0) return null;
  let total = 0;
  const grades: RawGrade[] = [];
  for (const item of items) {
    const max = Number(firstDefined(item, ['maxMarks', 'maxScore']));
    if (!Number.isFinite(max) || max <= 0) return null;
    const awarded = Number(firstDefined(item, ['score', 'marksAwarded', 'marks'])) || 0;
    const score = Math.min(max, Math.max(0, awarded));
    total += score;
    grades.push({
      criterionId: item.criterionId,
      criterionName: item.criterionName,
      score,
      maxScore: max,
      maxMarks: max,
      explanation: String(firstDefined(item, ['reason', 'explanation', 'feedback']) ?? ''),
    });
  }
  return { grades, total: Math.round(total * 100) / 100 };
}
