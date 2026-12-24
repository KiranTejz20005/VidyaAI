import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ status: 'DRAFT', paper: true as boolean, data: {} as any }));
vi.mock('../../config/prisma', () => ({
  default: {
    generatedPaper: { findFirst: async () => (db.paper ? { id: 'p' } : null) },
    assignment: {
      updateMany: async ({ where, data }: any) => {
        if (where.status !== db.status) return { count: 0 };
        db.status = data.status;
        db.data = { ...db.data, ...data };
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ id: 'a', status: db.status }),
    },
  },
}));

import { approveAndPublish, transitionAssignment } from '../../services/assignment-workflow.service';

const at = (status: string) => ({ id: 'a', status }) as any;
beforeEach(() => Object.assign(db, { status: 'DRAFT', paper: true, data: {} }));

describe('assignment review workflow', () => {
  it('goes from draft to approval to students', async () => {
    await transitionAssignment(at('DRAFT'), 'PENDING_APPROVAL');
    const done = await approveAndPublish(at('PENDING_APPROVAL'), 'admin');
    expect(done.status).toBe('PUBLISHED');
    expect(db.data).toMatchObject({ approvedBy: 'admin', approvedAt: expect.any(Date), publishedAt: expect.any(Date) });
  });

  it('refuses skipping approval, repeating a step, and releasing without a paper', async () => {
    await expect(transitionAssignment(at('DRAFT'), 'APPROVED')).rejects.toMatchObject({ statusCode: 409 });
    await expect(transitionAssignment(at('DRAFT'), 'DRAFT')).rejects.toMatchObject({ statusCode: 409 });
    db.paper = false;
    await expect(transitionAssignment(at('DRAFT'), 'PENDING_APPROVAL')).rejects.toThrow(/Generate the question paper/);
    expect(db.status).toBe('DRAFT');
  });

  it('lets only the first of two reviewers decide', async () => {
    db.status = 'PENDING_APPROVAL';
    await transitionAssignment(at('PENDING_APPROVAL'), 'REJECTED');
    await expect(approveAndPublish(at('PENDING_APPROVAL'), 'late')).rejects.toThrow(/Someone else/);
    expect(db.status).toBe('REJECTED');
  });
});
