import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { message: { findMany: vi.fn() }, user: { findMany: vi.fn() } },
}));
vi.mock('../../config/prisma', () => ({ default: prismaMock, prisma: prismaMock }));

import { ChatService } from '../../services/chat.service';
import { lessonForStudent } from '../../utils/student-lesson';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

beforeEach(() => vi.clearAllMocks());

describe('lessonForStudent', () => {
  const lesson = (content: string) =>
    ({ id: 'l1', title: 'Cells', content, activities: [{ name: 'Lab', teacherNotes: 'secret' }] }) as never;

  it('removes notes to the teacher wherever the plan stores them', () => {
    const seen = lessonForStudent(lesson(JSON.stringify({ summary: 'Cells', teacherNotes: 'secret', notes: 'secret' })));
    expect(JSON.stringify(seen)).not.toContain('secret');
    expect(JSON.parse(seen.content)).toEqual({ summary: 'Cells' });
    expect(seen.activities).toEqual([{ name: 'Lab' }]);
  });

  it('leaves plain text content alone', () => {
    expect(lessonForStudent(lesson('Read chapter 3.')).content).toBe('Read chapter 3.');
  });
});

describe('ChatService', () => {
  it('returns the newest messages, oldest first', async () => {
    prismaMock.message.findMany.mockResolvedValue([{ id: 'm3' }, { id: 'm2' }]);
    const messages = await ChatService.getMessages(`dm_${[A, B].sort().join('_')}`, A, 2);
    expect(messages.map((m) => m.id)).toEqual(['m2', 'm3']);
    expect(prismaMock.message.findMany.mock.calls[0][0]).toMatchObject({ take: 2, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  });

  it('does not offer people who cannot read direct messages', async () => {
    prismaMock.user.findMany.mockResolvedValue([]);
    await ChatService.getOrgUsers('org', A);
    expect(prismaMock.user.findMany.mock.calls[0][0].where).toMatchObject({ organizationId: 'org', role: { not: 'TEACHER' } });
  });
});
