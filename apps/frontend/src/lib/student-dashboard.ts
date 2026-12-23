export interface DashboardInsight {
  performanceArea: string;
  recommendedTopic: string;
}

export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function inDays(days: number): string {
  if (days <= 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/** The API marks where a suggestion comes from: a weak result, the next assessment, or no data at all. */
export function insightText(insight: DashboardInsight | null): { before: string; topic: string; after: string } | null {
  if (!insight?.recommendedTopic) return null;
  if (insight.performanceArea === 'quiz') {
    return { before: 'Your lowest recent result was in ', topic: insight.recommendedTopic, after: '. A short review would help.' };
  }
  if (insight.performanceArea === 'course') {
    return { before: 'Your next assessment is ', topic: insight.recommendedTopic, after: '. Practise its topics before the deadline.' };
  }
  return null;
}
