import prisma from '../config/prisma';
import { attendanceDay, countsAsPresent } from './attendance.service';

const HANDED_IN = ['SUBMITTED', 'UNDER_REVIEW', 'GRADED', 'RESULT_PUBLISHED', 'ARCHIVED'] as const;

/** Null when nothing has been graded: that is not a score of 0. */
const average = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);

/** Everything on the teacher's home page, limited to their own classes and their own assessments. */
export async function getTeacherDashboard(userId: string, organizationId: string, now = new Date()) {
  const [enrollments, classStudents] = await Promise.all([
    prisma.enrollment.findMany({
      where: { section: { teacherId: userId } },
      select: { studentId: true },
      distinct: ['studentId'],
    }),
    prisma.classStudent.findMany({
      where: { isActive: true, class: { facultyId: userId, organizationId } },
      select: { email: true, rollNo: true },
    }),
  ]);

  const students = await prisma.user.findMany({
    where: {
      role: 'STUDENT',
      organizationId,
      OR: [
        { id: { in: enrollments.map((e) => e.studentId) } },
        ...classStudents.map((s) => ({ email: { equals: s.email, mode: 'insensitive' as const } })),
      ],
    },
    select: { id: true },
  });
  const studentIds = students.map((s) => s.id);

  const own = { createdById: userId, organizationId };
  const [todaysMarks, assignmentsCreated, testsConducted, ongoingExams, pendingEvaluations, recent, evaluations] =
    await Promise.all([
      prisma.attendanceRecord.findMany({
        where: { organizationId, studentId: { in: studentIds }, date: attendanceDay(now.toISOString()) },
        select: { studentId: true, status: true },
      }),
      prisma.assignment.count({ where: own }),
      prisma.assignment.count({ where: { ...own, submissions: { some: { status: { in: [...HANDED_IN] } } } } }),
      prisma.assignment.count({ where: { ...own, status: 'ACTIVE' } }),
      prisma.studentSubmission.count({ where: { status: 'SUBMITTED', assignment: own } }),
      prisma.assignment.findMany({
        where: { ...own, status: { in: ['PUBLISHED', 'ACTIVE'] } },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: { id: true, title: true, createdAt: true },
      }),
      prisma.submissionEvaluation.findMany({
        where: { totalMarks: { gt: 0 }, submission: { assignment: own } },
        orderBy: { createdAt: 'desc' },
        take: 2000,
        select: { score: true, totalMarks: true, submission: { select: { assignmentId: true, studentId: true } } },
      }),
    ]);

  // A pupil who attended any lesson today is present; absent means marked, and absent from all of them.
  const marked = new Set(todaysMarks.map((r) => r.studentId));
  const present = new Set(todaysMarks.filter((r) => countsAsPresent(r.status)).map((r) => r.studentId));

  const scores = evaluations.map((e) => ({ ...e.submission, percentage: (e.score / e.totalMarks) * 100 }));
  const byStudent = new Map<string, number[]>();
  for (const s of scores) byStudent.set(s.studentId, [...(byStudent.get(s.studentId) ?? []), s.percentage]);
  const top = [...byStudent]
    .map(([id, values]) => ({ id, average: average(values) ?? 0 }))
    .sort((a, b) => b.average - a.average)
    .slice(0, 3);

  const topUsers = await prisma.user.findMany({
    where: { id: { in: top.map((t) => t.id) } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const rollNoOf = new Map(classStudents.map((s) => [s.email.toLowerCase(), s.rollNo]));

  return {
    totalStudents: studentIds.length,
    attendanceTaken: marked.size > 0,
    presentToday: present.size,
    absent: marked.size - present.size,
    testsConducted,
    assignmentsCreated,
    averageClassScore: average(scores.map((s) => s.percentage)),
    ongoingExams,
    pendingEvaluations,
    recentTests: recent.map((t) => ({
      id: t.id,
      name: t.title,
      date: t.createdAt.toISOString().split('T')[0],
      score: average(scores.filter((s) => s.assignmentId === t.id).map((s) => s.percentage)),
    })),
    topStudents: top.map((t) => {
      const user = topUsers.find((u) => u.id === t.id);
      return {
        id: t.id,
        name: user ? `${user.firstName} ${user.lastName}` : 'Unknown Student',
        rollNo: (user && rollNoOf.get(user.email.toLowerCase())) || 'N/A',
        average: t.average,
      };
    }),
  };
}
