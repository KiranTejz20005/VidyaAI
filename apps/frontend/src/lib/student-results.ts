export interface StudentResult {
  id: string;
  assignmentId: string;
  title: string;
  subject: string;
  totalMarks: number;
  /** Null until the teacher releases the result. */
  score: number | null;
  percentage: number | null;
  feedback: string | null;
  status: string;
  submittedAt: string | null;
  gradedAt: string | null;
}

export type ReleasedResult = StudentResult & { score: number; percentage: number };

export function isReleased(result: StudentResult): result is ReleasedResult {
  return result.status === 'RESULT_PUBLISHED' && result.score !== null && result.percentage !== null;
}

export interface ResultsSummary {
  released: number;
  awaiting: number;
  average: number | null;
  best: number | null;
}

export function summarizeResults(results: readonly StudentResult[]): ResultsSummary {
  const percentages = results.filter(isReleased).map((result) => result.percentage);
  return {
    released: percentages.length,
    awaiting: results.length - percentages.length,
    average: percentages.length
      ? Math.round(percentages.reduce((sum, value) => sum + value, 0) / percentages.length)
      : null,
    best: percentages.length ? Math.round(Math.max(...percentages)) : null,
  };
}

/** Average released percentage per calendar month, oldest first, at most the last six months with results. */
export function monthlyAverages(results: readonly StudentResult[]): { key: string; label: string; average: number }[] {
  const months = new Map<string, number[]>();
  for (const result of results) {
    if (!isReleased(result) || !result.submittedAt) continue;
    const date = new Date(result.submittedAt);
    if (Number.isNaN(date.getTime())) continue;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    months.set(key, [...(months.get(key) ?? []), result.percentage]);
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-6)
    .map(([key, values]) => {
      const [year, month] = key.split('-').map(Number);
      return {
        key,
        label: new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
        average: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
      };
    });
}
