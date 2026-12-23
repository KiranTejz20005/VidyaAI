import type { Prisma } from '@prisma/client';
import prisma from '../config/prisma';

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export type AttendanceErrorCode =
  | 'INVALID_DATE'
  | 'FUTURE_DATE'
  | 'ATTENDANCE_LOCKED'
  | 'CLASS_NOT_FOUND'
  | 'STUDENT_NOT_FOUND';

const HTTP_STATUS: Record<AttendanceErrorCode, number> = {
  INVALID_DATE: 400,
  FUTURE_DATE: 400,
  ATTENDANCE_LOCKED: 403,
  CLASS_NOT_FOUND: 404,
  STUDENT_NOT_FOUND: 404,
};

export class AttendanceError extends Error {
  readonly status: number;
  constructor(
    readonly code: AttendanceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AttendanceError';
    this.status = HTTP_STATUS[code];
  }
}

const HOUR_MS = 60 * 60 * 1000;

/** Late and excused pupils are not counted as absent. Every attendance rate in the app uses this rule. */
export function countsAsPresent(status: string): boolean {
  return status === 'PRESENT' || status === 'LATE' || status === 'EXCUSED';
}

/** Percentage to one decimal place, or 0 when nothing has been recorded. */
export function attendanceRate(records: ReadonlyArray<{ status: string }>): number {
  if (records.length === 0) return 0;
  const present = records.filter((r) => countsAsPresent(r.status)).length;
  return Math.round((present / records.length) * 1000) / 10;
}

/** A school day is a calendar date, stored as midnight UTC whatever the server's own timezone is. */
export function attendanceDay(value: unknown): Date {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  const day = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (!match || !day || day.toISOString().slice(0, 10) !== match[0]) {
    throw new AttendanceError('INVALID_DATE', 'date must be a valid YYYY-MM-DD date');
  }
  return day;
}

/**
 * Attendance is open for "today" only. The server does not know the school's timezone,
 * so any date that is currently today somewhere (UTC-12 to UTC+14) is accepted.
 */
export function assertDayIsOpen(day: Date, options: { adminOverride: boolean }, now = new Date()): void {
  const date = day.toISOString().slice(0, 10);
  const latest = new Date(now.getTime() + 14 * HOUR_MS).toISOString().slice(0, 10);
  const earliest = new Date(now.getTime() - 12 * HOUR_MS).toISOString().slice(0, 10);
  if (date > latest) throw new AttendanceError('FUTURE_DATE', 'Cannot record attendance for a future date.');
  if (date < earliest && !options.adminOverride) {
    throw new AttendanceError(
      'ATTENDANCE_LOCKED',
      'Attendance for past dates is locked. Admin permission required to modify.',
    );
  }
}

/** Whole-day attendance is stored as '' because NULL never matches in a unique constraint. */
function normalizeSubject(subject: string | null | undefined): string {
  return subject?.trim() ?? '';
}

/** Rows saved before subjects were normalized may hold NULL for whole-day attendance. */
function subjectFilter(subject: string): Prisma.AttendanceRecordWhereInput {
  return subject ? { subject } : { OR: [{ subject: '' }, { subject: null }] };
}

interface RosterPupil {
  id: string;
  name: string;
  email: string;
  rollNo: string;
}

export interface ClassRoster {
  pupils: RosterPupil[];
  /** On the class roster, but with no student account to record attendance against. */
  withoutAccount: string[];
}

/** Links a class roster (kept by e-mail) to student accounts, which attendance and submissions refer to. */
export async function getClassRoster(organizationId: string, classId: string): Promise<ClassRoster> {
  const cls = await prisma.class.findFirst({
    where: { id: classId, organizationId },
    select: { students: { where: { isActive: true }, select: { name: true, email: true, rollNo: true } } },
  });
  if (!cls) throw new AttendanceError('CLASS_NOT_FOUND', 'Class not found');

  const byEmail = new Map(cls.students.map((s) => [s.email.trim().toLowerCase(), s]));
  if (byEmail.size === 0) return { pupils: [], withoutAccount: [] };

  const users = await prisma.user.findMany({
    where: {
      organizationId,
      role: 'STUDENT',
      OR: [...byEmail.keys()].map((email) => ({ email: { equals: email, mode: 'insensitive' as const } })),
    },
    select: { id: true, email: true, firstName: true, lastName: true },
  });

  const pupils = users.map((user) => {
    const email = user.email.toLowerCase();
    const entry = byEmail.get(email);
    byEmail.delete(email);
    return {
      id: user.id,
      email: user.email,
      name: `${user.firstName} ${user.lastName}`.trim() || entry?.name || user.email,
      rollNo: entry?.rollNo ?? '',
    };
  });
  pupils.sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }) || a.name.localeCompare(b.name));
  return { pupils, withoutAccount: [...byEmail.values()].map((s) => s.name) };
}

/** Classes a teacher can take attendance for (their own first), with the subjects already used in each. */
export async function listAttendanceClasses(organizationId: string, teacherId: string) {
  const [classes, recorded, taught] = await Promise.all([
    prisma.class.findMany({
      where: { organizationId },
      select: {
        id: true,
        grade: true,
        section: true,
        academicYear: true,
        facultyId: true,
        _count: { select: { students: { where: { isActive: true } } } },
      },
      orderBy: [{ grade: 'asc' }, { section: 'asc' }],
    }),
    prisma.attendanceRecord.findMany({
      where: { organizationId, subject: { not: null } },
      distinct: ['classId', 'subject'],
      select: { classId: true, subject: true },
    }),
    prisma.assignment.findMany({
      where: { organizationId, classId: { not: null } },
      distinct: ['classId', 'subject'],
      select: { classId: true, subject: true },
    }),
  ]);

  return classes
    .map((c) => ({
      id: c.id,
      name: `Grade ${c.grade} - ${c.section}`,
      academicYear: c.academicYear,
      isOwn: c.facultyId === teacherId,
      studentCount: c._count.students,
      subjects: [
        ...new Set([...recorded, ...taught].filter((r) => r.classId === c.id && r.subject).map((r) => r.subject as string)),
      ].sort(),
    }))
    .sort((a, b) => Number(b.isOwn) - Number(a.isOwn));
}

/** The register for one class, subject and day. `status` is null for pupils not marked yet. */
export async function getRegister(input: { organizationId: string; classId: string; date: string; subject?: string }) {
  const date = attendanceDay(input.date);
  const roster = await getClassRoster(input.organizationId, input.classId);
  const records = await prisma.attendanceRecord.findMany({
    where: {
      organizationId: input.organizationId,
      classId: input.classId,
      date,
      ...subjectFilter(normalizeSubject(input.subject)),
    },
    select: { studentId: true, status: true },
  });
  const statusOf = new Map(records.map((r) => [r.studentId, r.status]));
  return {
    students: roster.pupils.map(({ id, name, rollNo }) => ({ id, name, rollNo, status: statusOf.get(id) ?? null })),
    withoutAccount: roster.withoutAccount,
    alreadyTaken: records.length > 0,
  };
}

export interface SaveRegisterInput {
  organizationId: string;
  classId: string;
  date: string;
  subject?: string | null;
  recordedById: string;
  /** True only for an administrator who explicitly asked to change a past date. */
  adminOverride?: boolean;
  records: Array<{ studentId: string; status: AttendanceStatus; topics?: string[] }>;
}

/** Saves a register all-or-nothing. Saving again replaces the marks for that class, subject and day only. */
export async function saveRegister(input: SaveRegisterInput): Promise<number> {
  const date = attendanceDay(input.date);
  assertDayIsOpen(date, { adminOverride: input.adminOverride === true });

  const roster = await getClassRoster(input.organizationId, input.classId);
  const onRoster = new Set(roster.pupils.map((p) => p.id));
  const byStudent = new Map(input.records.map((r) => [r.studentId, r]));
  if ([...byStudent.keys()].some((id) => !onRoster.has(id))) {
    throw new AttendanceError('STUDENT_NOT_FOUND', 'Student not found in this class');
  }

  const subject = normalizeSubject(input.subject);
  const { classId, organizationId, recordedById } = input;
  await prisma.$transaction([
    ...(subject
      ? []
      : [
          prisma.attendanceRecord.deleteMany({
            where: { organizationId, classId, date, subject: null, studentId: { in: [...byStudent.keys()] } },
          }),
        ]),
    ...[...byStudent.values()].map(({ studentId, status, topics }) =>
      prisma.attendanceRecord.upsert({
        where: { studentId_classId_date_subject: { studentId, classId, date, subject } },
        create: { studentId, classId, date, subject, status, topics: topics ?? [], organizationId, recordedById },
        update: { status, recordedById, ...(topics ? { topics } : {}) },
      }),
    ),
  ]);
  return byStudent.size;
}
