import { beforeEach, describe, expect, it, vi } from 'vitest';

const tx = vi.hoisted(() => ({
  group: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  groupStudent: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
  communityGroup: { upsert: vi.fn() },
  groupMember: { upsert: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
  user: { findMany: vi.fn() },
}));

vi.mock('../../config/prisma', () => ({
  default: { ...tx, $transaction: (run: (client: typeof tx) => unknown) => run(tx) },
}));

import { GroupService } from '../../services/admin/group.service';

const group = (over: object = {}) => ({
  name: 'Set A', description: null, facultyId: 't1', organizationId: 'org', students: [{ email: 'asha@s.in' }], ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  tx.group.findUnique.mockResolvedValue(group());
  tx.groupStudent.findMany.mockResolvedValue([]);
  tx.groupStudent.createMany.mockResolvedValue({ count: 1 });
  tx.user.findMany.mockResolvedValue([{ id: 'u-asha' }]);
});

describe('group chat membership', () => {
  it('gives pupils added in bulk access to the chat, only within the school', async () => {
    await GroupService.bulkImportStudents('g', [{ name: 'Asha', email: 'Asha@s.in' }]);
    expect(tx.user.findMany.mock.calls[0][0].where).toMatchObject({ role: 'STUDENT', organizationId: 'org' });
    expect(tx.groupMember.createMany.mock.calls[0][0].data).toEqual([{ groupId: 'g', userId: 'u-asha', role: 'MEMBER' }]);
  });

  it('does not list the same pupil twice', async () => {
    tx.groupStudent.findMany.mockResolvedValue([{ email: 'asha@s.in' }]);
    await GroupService.bulkImportStudents('g', [
      { name: 'Asha', email: 'ASHA@s.in' },
      { name: 'Ravi', email: 'ravi@s.in' },
      { name: 'Ravi', email: 'ravi@s.in' },
    ]);
    expect(tx.groupStudent.createMany.mock.calls[0][0].data.map((r: { name: string }) => r.name)).toEqual(['Ravi']);
  });

  it('ends chat access for a pupil dropped when the roster is replaced', async () => {
    tx.groupStudent.findMany.mockResolvedValue([{ email: 'Asha@s.in' }, { email: 'old@s.in' }]);
    await GroupService.assignStudents('g', [{ name: 'Asha', email: 'asha@s.in' }]);
    expect(tx.groupMember.deleteMany.mock.calls[0][0].where).toMatchObject({
      groupId: 'g', role: { not: 'OWNER' }, user: { email: { in: ['old@s.in'] } },
    });
  });

  it('hands the chat to the new teacher and removes the previous one', async () => {
    tx.group.findUnique.mockResolvedValue(group({ facultyId: 't2', students: [] }));
    await GroupService.updateGroup('g', { facultyId: 't2' });
    expect(tx.communityGroup.upsert.mock.calls[0][0].update.ownerId).toBe('t2');
    expect(tx.groupMember.deleteMany).toHaveBeenCalledWith({ where: { groupId: 'g', role: 'OWNER', userId: { not: 't2' } } });
  });

  it('creates no chat for a group without a teacher', async () => {
    tx.group.findUnique.mockResolvedValue(group({ facultyId: null }));
    await GroupService.bulkImportStudents('g', [{ name: 'Asha', email: 'asha@s.in' }]);
    expect(tx.communityGroup.upsert).not.toHaveBeenCalled();
  });
});
