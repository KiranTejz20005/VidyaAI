import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const m = vi.hoisted(() => ({ assignmentFind: vi.fn(), classFind: vi.fn(), userFind: vi.fn() }));
vi.mock('../../config/prisma', () => ({
  default: {
    assignment: { findFirst: m.assignmentFind },
    class: { findFirst: m.classFind },
    user: { findUnique: m.userFind },
    enrollment: { findFirst: vi.fn(async () => null) },
  },
}));

import {
  AccessDeniedError,
  assertCanGradeAssignment,
  assertStudentCanViewAssignment,
  studentVisibleAssignmentWhere,
} from '../../security/assignment-access';
import { redactPaperForStudent } from '../../controllers/paper.controller';
import { canSubscribeToAssignment } from '../../sockets/socket.server';

const req = (role: string, id = 'u1') =>
  ({ user: { id, role, email: 'Asha@School.in', organizationId: 'org' }, body: {} }) as unknown as Request;
const assignment = (over = {}) => ({ id: 'a1', organizationId: 'org', status: 'PUBLISHED', classId: null, createdById: 'owner', ...over }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  m.userFind.mockResolvedValue({ organizationId: 'org', activeOrganizationId: null });
});

describe('what a student may see', () => {
  const where = studentVisibleAssignmentWhere({ id: 'u1', email: 'asha@school.in', organizationId: 'org' });
  const [released, attempted] = where.OR as any[];

  it('requires release: a paper that merely finished generating (COMPLETED) or is only APPROVED is hidden', () => {
    expect(released.status.in).toEqual(['PUBLISHED', 'ACTIVE']);
  });

  it('limits class papers to students on that class roster', () => {
    expect(released.OR).toEqual([
      { classId: null },
      { class: { students: { some: { email: { equals: 'asha@school.in', mode: 'insensitive' }, isActive: true } } } },
    ]);
  });

  it('keeps access to work the student already attempted', () => {
    expect(attempted.submissions).toEqual({ some: { studentId: 'u1' } });
    expect(attempted.status.in).toContain('COMPLETED');
    expect(attempted.status.in).not.toContain('DRAFT');
  });

  it('never crosses organizations', () => {
    expect(where.organizationId).toBe('org');
  });

  it('is enforced for a single assignment, not just in lists', async () => {
    m.assignmentFind.mockResolvedValue(null);
    await expect(assertStudentCanViewAssignment(req('STUDENT'), assignment())).rejects.toBeInstanceOf(AccessDeniedError);
    m.assignmentFind.mockResolvedValue({ id: 'a1' });
    await expect(assertStudentCanViewAssignment(req('STUDENT'), assignment())).resolves.toBeUndefined();
  });

  it('never includes answers, hints or the PDF that contains the key', () => {
    const paper = redactPaperForStudent({
      pdfUrl: 'x', pdfPath: 'y', sections: [{ title: 'A', questions: [{ question: 'Q', answer: { text: '42' }, hint: 'forty-two' }] }],
    });
    expect(paper).toEqual({ pdfUrl: null, pdfPath: null, sections: [{ title: 'A', questions: [{ question: 'Q' }] }] });
  });

  it('cannot listen to generation events, which carry answer-key PDF links', async () => {
    m.assignmentFind.mockResolvedValue({ id: 'a1' });
    expect(await canSubscribeToAssignment({ role: 'STUDENT', organizationId: 'org' }, 'a1')).toBe(false);
    expect(await canSubscribeToAssignment({ role: 'TEACHER', organizationId: 'org' }, 'a1')).toBe(true);
  });
});

describe('who may grade', () => {
  it('the author, the class teacher and admins, but not other teachers', async () => {
    m.assignmentFind.mockResolvedValue(assignment({ classId: 'c1' }));
    await expect(assertCanGradeAssignment(req('TEACHER', 'owner'), 'a1')).resolves.toBeTruthy();
    m.classFind.mockResolvedValue({ id: 'c1' });
    await expect(assertCanGradeAssignment(req('TEACHER', 'class-teacher'), 'a1')).resolves.toBeTruthy();
    m.classFind.mockResolvedValue(null);
    await expect(assertCanGradeAssignment(req('TEACHER', 'stranger'), 'a1')).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(assertCanGradeAssignment(req('ADMIN', 'admin'), 'a1')).resolves.toBeTruthy();
  });
});
