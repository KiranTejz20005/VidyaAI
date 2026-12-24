export interface DashboardStatsDto {
  totalUsers: number;
  totalSessions: number;
  activeUsers: number;
  papersGenerated: number;
  assignmentsCreated: number;
  aiTokensUsed: number;
  aiCostUsd: number;
}

export interface AssignmentAnalyticsDto {
  totalAssignments: number;
  /** Null until something has been graded. */
  averageScore: number | null;
  submissionRate: number;
  gradeDistribution: Record<string, number>;
}

export interface QuizAnalyticsDto {
  totalQuizzes: number;
  /** Null until something has been graded. */
  averageScore: number | null;
  completionRate: number;
  questionDistribution: Record<string, number>;
}

export interface StudentPerformanceDto {
  studentId: string;
  /** Null until something has been graded. */
  averageScore: number | null;
  totalSubmissions: number;
  growthTrend: string;
  topicMastery: Array<{ topic: string; mastery: number }>;
  weakAreas: string[];
}

export interface TeacherPerformanceDto {
  teacherId: string;
  name: string;
  totalAssignments: number;
  /** Null until something has been graded. */
  averageClassScore: number | null;
  papersGenerated: number;
}

export interface UsageStatsDto {
  totalRequests: number;
  uniqueUsers: number;
  endpointBreakdown: Record<string, number>;
  dailyAverage: number;
}

export interface AiUsageStatsDto {
  totalTokens: number;
  totalCost: number;
  providerUsage: Record<string, { tokens: number; cost: number }>;
  topModels: Array<{ model: string; usage: number }>;
}
