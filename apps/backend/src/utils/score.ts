export interface MarkedWork {
  score: number;
  totalMarks: number;
}

/**
 * Mean percentage of marked work, to two decimals. Null when nothing has been marked: that is not the
 * same as an average of 0. Work out of 0 marks has no percentage and is left out.
 */
export function averagePercentage(rows: readonly MarkedWork[]): number | null {
  const marked = rows.filter((row) => row.totalMarks > 0);
  if (marked.length === 0) return null;
  const mean = marked.reduce((sum, row) => sum + (row.score / row.totalMarks) * 100, 0) / marked.length;
  return Math.round(mean * 100) / 100;
}
