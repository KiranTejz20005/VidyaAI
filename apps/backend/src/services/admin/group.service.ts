import type { Prisma } from '@prisma/client';
import prisma from '../../config/prisma';
import { ValidationError } from '../../api/common/errors';

/** Checks every row before anything is written. Missing roll numbers and emails stay empty; they are never invented. */
export function parseGroupStudents(groupId: string, rows: unknown) {
  if (!Array.isArray(rows)) throw new ValidationError('students must be a list.');
  return rows.map((row: { name?: unknown; rollNo?: unknown; email?: unknown; classStudentId?: unknown } | null, index) => {
    const name = String(row?.name ?? '').trim();
    if (!name) throw new ValidationError(`Student ${index + 1} has no name.`);
    return {
      groupId,
      classStudentId: typeof row?.classStudentId === 'string' && row.classStudentId ? row.classStudentId : null,
      name,
      rollNo: String(row?.rollNo ?? '').trim(),
      email: String(row?.email ?? '').trim().toLowerCase(),
    };
  });
}

/**
 * The group's chat is a separate record with its own members. Keeps its owner in step with the group's
 * teacher and gives every pupil on the roster access. A group without a teacher has nobody to own a chat.
 */
export async function syncGroupChat(tx: Prisma.TransactionClient, groupId: string): Promise<void> {
  const group = await tx.group.findUnique({
    where: { id: groupId },
    select: { name: true, description: true, facultyId: true, organizationId: true, students: { select: { email: true } } },
  });
  if (!group?.facultyId) return;
  const { name, description, facultyId: ownerId, organizationId } = group;

  await tx.communityGroup.upsert({
    where: { id: groupId },
    create: { id: groupId, name, description, ownerId, type: 'PRIVATE', organizationId },
    update: { name, ownerId },
  });
  await tx.groupMember.deleteMany({ where: { groupId, role: 'OWNER', userId: { not: ownerId } } });
  await tx.groupMember.upsert({
    where: { groupId_userId: { groupId, userId: ownerId } },
    create: { groupId, userId: ownerId, role: 'OWNER' },
    update: { role: 'OWNER' },
  });

  const emails = group.students.map((s) => s.email).filter(Boolean);
  if (emails.length === 0) return;
  const pupils = await tx.user.findMany({
    where: { role: 'STUDENT', organizationId, email: { in: emails, mode: 'insensitive' } },
    select: { id: true },
  });
  await tx.groupMember.createMany({
    data: pupils.map((u) => ({ groupId, userId: u.id, role: 'MEMBER' })),
    skipDuplicates: true,
  });
}

export class GroupService {
  static async createGroup(data: {
    name: string;
    subject?: string;
    organizationId: string;
    facultyId?: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const group = await tx.group.create({
        data: {
          name: data.name,
          subject: data.subject || 'General',
          organizationId: data.organizationId,
          facultyId: data.facultyId || null,
        },
        include: {
          faculty: { select: { firstName: true, lastName: true } },
        },
      });
      await syncGroupChat(tx, group.id);
      return group;
    });
  }

  static async getGroups(organizationId?: string) {
    return prisma.group.findMany({
      where: organizationId ? { organizationId } : {},
      orderBy: { createdAt: 'desc' },
      include: {
        faculty: { select: { firstName: true, lastName: true } },
        _count: { select: { students: true } },
      },
    });
  }

  static async getGroupById(id: string) {
    return prisma.group.findUnique({
      where: { id },
      include: {
        faculty: { select: { id: true, firstName: true, lastName: true } },
        students: true,
      },
    });
  }

  static async updateGroup(
    id: string,
    data: {
      name?: string;
      subject?: string;
      facultyId?: string;
    }
  ) {
    return prisma.$transaction(async (tx) => {
      const group = await tx.group.update({ where: { id }, data });
      await syncGroupChat(tx, id);
      return group;
    });
  }

  /** Replaces the roster in one step: if any row is invalid, the existing roster is left untouched. */
  static async assignStudents(groupId: string, studentsList: unknown) {
    const data = parseGroupStudents(groupId, studentsList);
    return prisma.$transaction(async (tx) => {
      const before = await tx.groupStudent.findMany({ where: { groupId }, select: { email: true } });
      await tx.groupStudent.deleteMany({ where: { groupId } });
      const created = await tx.groupStudent.createMany({ data });

      const kept = new Set(data.map((row) => row.email));
      const removed = before.map((s) => s.email).filter((email) => email && !kept.has(email.toLowerCase()));
      if (removed.length > 0) {
        await tx.groupMember.deleteMany({
          where: { groupId, role: { not: 'OWNER' }, user: { email: { in: removed, mode: 'insensitive' } } },
        });
      }
      await syncGroupChat(tx, groupId);
      return created;
    });
  }

  /** Adds pupils to the roster and the chat. A pupil already on the roster is skipped, matched by email. */
  static async bulkImportStudents(groupId: string, studentsList: unknown) {
    const rows = parseGroupStudents(groupId, studentsList);

    return prisma.$transaction(async (tx) => {
      const existing = await tx.groupStudent.findMany({ where: { groupId }, select: { email: true } });
      const seen = new Set(existing.map((s) => s.email.toLowerCase()));
      const data = rows.filter((row) => {
        if (!row.email) return true;
        if (seen.has(row.email)) return false;
        seen.add(row.email);
        return true;
      });
      const created = await tx.groupStudent.createMany({ data });
      await syncGroupChat(tx, groupId);
      return created;
    });
  }
}
