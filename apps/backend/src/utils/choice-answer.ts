const LETTERS = 'ABCDEFGH';

const optionText = (value: string): string => value.replace(/^\s*\(?[A-H]\s*[).:]\s*/i, '').trim().toLowerCase();

/**
 * Turns an answer as written ("B", "b)", "B. Osmosis" or "Osmosis") into the option letter.
 * Returns null when it matches no option, so a wrong answer key is never invented.
 */
export function toChoiceLetter(answer: unknown, options: readonly string[]): string | null {
  const raw = String(answer ?? '').trim();
  if (!raw) return null;
  const available = LETTERS.slice(0, options.length);

  const byText = options.findIndex((option) => optionText(option) === optionText(raw) && optionText(raw) !== '');
  if (byText >= 0) return available[byText] ?? null;

  const letter = /^\(?([A-H])(?:\s*[).:].*)?$/is.exec(raw)?.[1]?.toUpperCase();
  return letter && available.includes(letter) ? letter : null;
}

export interface GradableChoice {
  options: unknown;
  answer: string;
}

/** Marks a quiz from the stored questions. `attempts` maps a question's position to the chosen option. */
export function scoreChoices(questions: readonly GradableChoice[], attempts: unknown): number {
  const chosen = attempts && typeof attempts === 'object' ? (attempts as Record<string, unknown>) : {};
  return questions.filter((question, index) => {
    const options = Array.isArray(question.options) ? question.options.map(String) : [];
    const key = toChoiceLetter(question.answer, options);
    return key !== null && key === toChoiceLetter(chosen[index], options);
  }).length;
}
