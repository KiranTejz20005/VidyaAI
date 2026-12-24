export interface TeacherStats {
  totalStudents: number;
  /** False until at least one register was taken today; the present/absent counts mean nothing before that. */
  attendanceTaken?: boolean;
  presentToday: number;
  absent: number;
  testsConducted: number;
  assignmentsCreated: number;
  averageClassScore: number | null;
  pendingEvaluations: number;
  recentTests?: Array<{ id: string; name: string; date: string; score: number | null }>;
  topStudents?: Array<{ id: string; name: string; rollNo?: string | null; average: number }>;
}

export function attendanceSummary(stats: Pick<TeacherStats, 'attendanceTaken' | 'presentToday' | 'absent'>): string {
  if (!stats.attendanceTaken) return 'Attendance not taken today';
  return `${stats.presentToday} present, ${stats.absent} absent today`;
}

/** "—" for a missing score; a real 0 stays "0%". */
export function formatPercent(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}%` : '—';
}

export interface AdminDashboardInput {
  totalFaculty?: number;
  totalStudents?: number;
  totalClasses?: number;
  assessmentsByStatus?: Record<string, number>;
  totalAssessments?: number;
  totalLessons?: number;
  totalSubmissions?: number;
}

export function adminDashboardStats(data: AdminDashboardInput | null | undefined) {
  const byStatus = data?.assessmentsByStatus ?? {};
  return {
    totalFaculty: data?.totalFaculty ?? 0,
    totalStudents: data?.totalStudents ?? 0,
    totalClasses: data?.totalClasses ?? 0,
    pendingApprovals: byStatus.PENDING_APPROVAL ?? 0,
    publishedAssessments: byStatus.PUBLISHED ?? 0,
    totalAssessments: data?.totalAssessments ?? 0,
    totalLessons: data?.totalLessons ?? 0,
    totalSubmissions: data?.totalSubmissions ?? 0,
  };
}
