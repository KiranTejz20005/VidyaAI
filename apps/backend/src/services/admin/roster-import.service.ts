import * as xlsx from 'xlsx';
import type { SystemRole } from '@prisma/client';
import prisma from '../../config/prisma';
import { ValidationError } from '../../api/common/errors';
import { logger } from '../../utils/logger';
import { UserService } from './user.service';

const MAX_ROWS = 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ImportedAccount {
  name: string;
  email: string;
  /** Shown to the administrator once; only its hash is stored. */
  tempPassword: string;
}

export interface RosterImportResult {
  created: number;
  accounts: ImportedAccount[];
  errors: Array<{ row: number; email?: string; error: string }>;
}

/** "First Name", "firstName" and "first_name" all become "firstname". */
const normalizeHeader = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, '');

function readRows(filePath: string): Array<Record<string, string>> {
  const workbook = xlsx.readFile(filePath, { raw: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = sheet ? xlsx.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false }) : [];
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [normalizeHeader(key), String(value ?? '').trim()])),
  );
}

/** Puts a student on a class roster, which is what class-targeted assessments and attendance use. */
export async function addToClassRoster(student: { classId: string; name: string; rollNo?: string | null; email: string }) {
  return prisma.classStudent.create({
    data: { classId: student.classId, name: student.name, rollNo: student.rollNo || '', email: student.email },
  });
}

/**
 * Keeps class rosters in step with a student's account. The roster is matched by e-mail and decides
 * which assessments a student sees, so a leftover entry keeps a former class's papers visible.
 * `classId`: undefined leaves the class alone, null takes the student out of every class.
 */
export async function syncClassRoster(input: {
  organizationId: string;
  previousEmail: string;
  student: { name: string; email: string; rollNo?: string };
  classId?: string | null;
}): Promise<void> {
  const { organizationId, previousEmail, student, classId } = input;
  const entriesOfStudent = {
    email: { equals: previousEmail, mode: 'insensitive' as const },
    class: { organizationId },
  };
  await prisma.$transaction(async (tx) => {
    if (classId === null) {
      await tx.classStudent.deleteMany({ where: entriesOfStudent });
      return;
    }
    if (classId === undefined) {
      await tx.classStudent.updateMany({ where: entriesOfStudent, data: student });
      return;
    }
    const entries = await tx.classStudent.findMany({ where: entriesOfStudent, orderBy: { joinedAt: 'asc' } });
    const kept = entries.find((entry) => entry.classId === classId) ?? entries[0];
    if (!kept) {
      await tx.classStudent.create({ data: { ...student, classId, rollNo: student.rollNo ?? '' } });
      return;
    }
    await tx.classStudent.update({ where: { id: kept.id }, data: { ...student, classId, isActive: true } });
    await tx.classStudent.deleteMany({ where: { id: { in: entries.filter((e) => e.id !== kept.id).map((e) => e.id) } } });
  });
}

/**
 * Creates one account per row, each with its own temporary password that must be changed at first
 * sign-in. A bad row is reported and skipped; it never stops the others.
 * Columns: firstName, lastName, email; optional phone and, for students, rollNo, grade, section.
 */
export async function importRoster(
  filePath: string,
  organizationId: string,
  role: Extract<SystemRole, 'STUDENT' | 'TEACHER'>,
): Promise<RosterImportResult> {
  const rows = readRows(filePath);
  if (rows.length === 0) throw new ValidationError('The file has no data rows.');
  if (rows.length > MAX_ROWS) throw new ValidationError(`Import at most ${MAX_ROWS} people at a time.`);
  const missing = ['firstname', 'lastname', 'email'].filter((column) => !(column in rows[0]));
  if (missing.length > 0) throw new ValidationError('The file must include firstName, lastName and email columns.');

  const classes = role === 'STUDENT' ? await prisma.class.findMany({ where: { organizationId } }) : [];
  const findClass = (grade: string, section: string) =>
    classes.find(
      (c) => c.grade.toLowerCase() === grade.toLowerCase() && c.section.toLowerCase() === (section || 'A').toLowerCase(),
    );

  const result: RosterImportResult = { created: 0, accounts: [], errors: [] };
  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 2; // 1-based, after the header row
    const email = row.email.toLowerCase();
    const fail = (error: string) => result.errors.push({ row: rowNumber, ...(email ? { email } : {}), error });

    if (!row.firstname || !row.lastname || !email) {
      fail('First name, last name and email are required.');
      continue;
    }
    if (!EMAIL.test(email)) {
      fail('This is not a valid email address.');
      continue;
    }
    const cls = role === 'STUDENT' && row.grade ? findClass(row.grade, row.section ?? '') : undefined;
    if (role === 'STUDENT' && row.grade && !cls) {
      fail(`Class ${row.grade} ${row.section || 'A'} does not exist. Create it first.`);
      continue;
    }

    try {
      const { user, tempPassword } = await UserService.createUser({
        email,
        firstName: row.firstname,
        lastName: row.lastname,
        phone: row.phone || null,
        role,
        organizationId,
        hasCompletedOnboarding: true,
        ...(role === 'STUDENT' ? { preferences: { rollNo: row.rollno || undefined, classId: cls?.id, section: cls?.section } } : {}),
      });
      const name = `${user.firstName} ${user.lastName}`;
      result.created += 1;
      result.accounts.push({ name, email, tempPassword: tempPassword ?? '' });
      if (cls) await addToClassRoster({ classId: cls.id, name, rollNo: row.rollno, email });
    } catch (err) {
      const known = (err as { statusCode?: number }).statusCode;
      if (!known) logger.error({ err, row: rowNumber }, '[importRoster] row failed');
      fail(known ? (err as Error).message : 'This person could not be added. Try again.');
    }
  }
  return result;
}
