import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    aiFeedback: { upsert: vi.fn(), findUnique: vi.fn() },
    tutorMessage: { findUnique: vi.fn() },
    lessonPlan: { findUnique: vi.fn() },
    assignment: { findUnique: vi.fn() },
    promptExecution: { findFirst: vi.fn() },
  },
}));

vi.mock('../config/prisma', () => ({ default: m.prisma }));

import { getMyFeedback, submitFeedback } from '../services/feedback.service';

const actor = { id: 'u1', organizationId: 'org1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.aiFeedback.upsert.mockResolvedValue({ id: 'f1' });
  // Default: every target exists and is owned by the caller.
  const owned = { userId: 'u1', organizationId: 'org1', createdAt: new Date('2026-01-01T00:00:00Z') };
  m.prisma.tutorMessage.findUnique.mockResolvedValue({
    createdAt: owned.createdAt,
    session: { studentId: 'u1', organizationId: 'org1' },
  });
  m.prisma.lessonPlan.findUnique.mockResolvedValue(owned);
  m.prisma.assignment.findUnique.mockResolvedValue({
    createdById: 'u1', organizationId: 'org1', updatedAt: owned.createdAt, generationMeta: { providerName: 'groq' },
  });
  m.prisma.promptExecution.findFirst.mockResolvedValue(null);
});

describe('submitFeedback', () => {
  it('upserts on the (user, target) key so a changed mind updates instead of duplicating', async () => {
    await submitFeedback(actor, { targetType: 'tutor_message', targetId: 'm1', rating: 'POSITIVE' });

    const args = m.prisma.aiFeedback.upsert.mock.calls[0][0];
    expect(args.where).toEqual({
      userId_targetType_targetId: { userId: 'u1', targetType: 'tutor_message', targetId: 'm1' },
    });
    expect(args.create).toMatchObject({ userId: 'u1', targetType: 'tutor_message', targetId: 'm1' });
  });

  it('stamps the caller organization, and null when they have none', async () => {
    await submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'NEGATIVE' });
    expect(m.prisma.aiFeedback.upsert.mock.calls[0][0].create.organizationId).toBe('org1');

    m.prisma.lessonPlan.findUnique.mockResolvedValue({ userId: 'u2', organizationId: null, createdAt: new Date() });
    await submitFeedback({ id: 'u2', organizationId: null }, { targetType: 'lesson_plan', targetId: 'p1', rating: 'NEGATIVE' });
    expect(m.prisma.aiFeedback.upsert.mock.calls[1][0].create.organizationId).toBeNull();
  });

  it('trims and de-duplicates tags and drops empty ones', async () => {
    await submitFeedback(actor, {
      targetType: 'lesson_plan',
      targetId: 'p1',
      rating: 'NEGATIVE',
      tags: [' Inaccurate ', 'Inaccurate', '', '  '],
    });
    expect(m.prisma.aiFeedback.upsert.mock.calls[0][0].create.tags).toEqual(['Inaccurate']);
  });

  it('stores a blank comment as null', async () => {
    await submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'POSITIVE', comment: '   ' });
    expect(m.prisma.aiFeedback.upsert.mock.calls[0][0].create.comment).toBeNull();
  });

  it('applies the same values on update as on create', async () => {
    await submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'POSITIVE', tags: ['Clear'] });
    const { create, update } = m.prisma.aiFeedback.upsert.mock.calls[0][0];
    expect(update).toEqual({
      organizationId: create.organizationId,
      rating: create.rating,
      tags: create.tags,
      comment: create.comment,
      promptTemplateId: create.promptTemplateId,
      promptVersionId: create.promptVersionId,
      model: create.model,
    });
  });
});

describe('target validation', () => {
  it('404s when the target does not exist and never writes', async () => {
    m.prisma.tutorMessage.findUnique.mockResolvedValue(null);
    await expect(
      submitFeedback(actor, { targetType: 'tutor_message', targetId: 'nope', rating: 'POSITIVE' })
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(m.prisma.aiFeedback.upsert).not.toHaveBeenCalled();
  });

  it('403s when the target belongs to someone in another organization', async () => {
    m.prisma.lessonPlan.findUnique.mockResolvedValue({ userId: 'other', organizationId: 'org2', createdAt: new Date() });
    await expect(
      submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'POSITIVE' })
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(m.prisma.aiFeedback.upsert).not.toHaveBeenCalled();
  });

  it('allows a colleague in the same organization', async () => {
    m.prisma.lessonPlan.findUnique.mockResolvedValue({ userId: 'other', organizationId: 'org1', createdAt: new Date() });
    await expect(
      submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'POSITIVE' })
    ).resolves.toBeDefined();
  });

  it('allows the owner even when neither side has an organization', async () => {
    m.prisma.lessonPlan.findUnique.mockResolvedValue({ userId: 'u2', organizationId: null, createdAt: new Date() });
    await expect(
      submitFeedback({ id: 'u2', organizationId: null }, { targetType: 'lesson_plan', targetId: 'p1', rating: 'POSITIVE' })
    ).resolves.toBeDefined();
  });

  it('does not let org-less users match org-less targets they do not own', async () => {
    m.prisma.lessonPlan.findUnique.mockResolvedValue({ userId: 'x', organizationId: null, createdAt: new Date() });
    await expect(
      submitFeedback({ id: 'u2', organizationId: null }, { targetType: 'lesson_plan', targetId: 'p1', rating: 'POSITIVE' })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('resolves ai_generation through the assignment and tutor_message through its session', async () => {
    await submitFeedback(actor, { targetType: 'ai_generation', targetId: 'a1', rating: 'POSITIVE' });
    expect(m.prisma.assignment.findUnique.mock.calls[0][0].where).toEqual({ id: 'a1' });
    m.prisma.tutorMessage.findUnique.mockResolvedValue({
      createdAt: new Date(), session: { studentId: 'other', organizationId: 'org9' },
    });
    await expect(
      submitFeedback(actor, { targetType: 'tutor_message', targetId: 't1', rating: 'POSITIVE' })
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('prompt attribution', () => {
  it('stores template, version and model from the nearest prompt execution', async () => {
    m.prisma.promptExecution.findFirst.mockResolvedValue({
      promptVersionId: 'v1', modelName: 'llama-3', promptVersion: { templateId: 't1' },
    });
    await submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'NEGATIVE' });
    const { create, update } = m.prisma.aiFeedback.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ promptTemplateId: 't1', promptVersionId: 'v1', model: 'llama-3' });
    expect(update).toMatchObject({ promptTemplateId: 't1', promptVersionId: 'v1', model: 'llama-3' });
    expect(m.prisma.promptExecution.findFirst.mock.calls[0][0].where.userId).toBe('u1');
  });

  it('leaves columns null when nothing matches, falling back to the generation provider', async () => {
    await submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'NEGATIVE' });
    expect(m.prisma.aiFeedback.upsert.mock.calls[0][0].create).toMatchObject({
      promptTemplateId: null, promptVersionId: null, model: null,
    });
    await submitFeedback(actor, { targetType: 'ai_generation', targetId: 'a1', rating: 'NEGATIVE' });
    expect(m.prisma.aiFeedback.upsert.mock.calls[1][0].create.model).toBe('groq');
  });

  it('never fails the submit when the lookup throws', async () => {
    m.prisma.promptExecution.findFirst.mockRejectedValue(new Error('boom'));
    await expect(
      submitFeedback(actor, { targetType: 'lesson_plan', targetId: 'p1', rating: 'NEGATIVE' })
    ).resolves.toEqual({ id: 'f1' });
    expect(m.prisma.aiFeedback.upsert.mock.calls[0][0].create.promptVersionId).toBeNull();
  });
});

describe('submitFeedback concurrency', () => {
  it('retries as an update when a concurrent first submission wins the unique key', async () => {
    m.prisma.aiFeedback.upsert.mockRejectedValueOnce({ code: 'P2002' }).mockResolvedValueOnce({ id: 'f1' });
    await expect(
      submitFeedback(actor, { targetType: 'tutor_message', targetId: 't1', rating: 'POSITIVE' })
    ).resolves.toEqual({ id: 'f1' });
    expect(m.prisma.aiFeedback.upsert).toHaveBeenCalledTimes(2);
  });

  it('does not swallow other errors', async () => {
    m.prisma.aiFeedback.upsert.mockRejectedValueOnce(new Error('db down'));
    await expect(
      submitFeedback(actor, { targetType: 'tutor_message', targetId: 't1', rating: 'POSITIVE' })
    ).rejects.toThrow('db down');
  });
});

describe('getMyFeedback', () => {
  it('only ever reads the caller’s own row', async () => {
    m.prisma.aiFeedback.findUnique.mockResolvedValue(null);
    await getMyFeedback(actor, 'tutor_message', 'm1');
    expect(m.prisma.aiFeedback.findUnique.mock.calls[0][0].where).toEqual({
      userId_targetType_targetId: { userId: 'u1', targetType: 'tutor_message', targetId: 'm1' },
    });
  });
});
