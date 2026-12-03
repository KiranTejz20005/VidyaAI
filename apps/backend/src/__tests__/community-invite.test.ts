import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    invitation: { count: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
  createInvitation: vi.fn(),
}));

vi.mock('../config/prisma', () => ({ default: m.prisma }));
vi.mock('../services/invitation.service', () => ({ createInvitation: m.createInvitation }));
vi.mock('../utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  CommunityInviteError,
  MAX_PENDING_PER_MEMBER,
  cancelMyInvitation,
  inviteToOrganization,
  listMyPendingInvitations,
  listOrganizationMembers,
} from '../services/community-invite.service';

const actor = { id: 'u1', organizationId: 'org1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.invitation.count.mockResolvedValue(0);
  m.prisma.invitation.findMany.mockResolvedValue([]);
  m.createInvitation.mockResolvedValue({ emailSent: true });
});

describe('inviteToOrganization', () => {
  it('always invites as STUDENT into the caller organization', async () => {
    const results = await inviteToOrganization(actor, ['New.Person@Uni.edu']);

    expect(m.createInvitation).toHaveBeenCalledWith({
      email: 'new.person@uni.edu',
      role: 'STUDENT',
      organizationId: 'org1',
      createdById: 'u1',
    });
    expect(results).toEqual([{ email: 'new.person@uni.edu', status: 'sent', emailSent: true }]);
  });

  it('reports a created invitation whose email failed to send', async () => {
    m.createInvitation.mockResolvedValue({ emailSent: false });
    const [result] = await inviteToOrganization(actor, ['a@uni.edu']);
    expect(result).toEqual({ email: 'a@uni.edu', status: 'sent', emailSent: false });
  });

  it('de-duplicates addresses case-insensitively', async () => {
    await inviteToOrganization(actor, ['a@uni.edu', 'A@UNI.EDU']);
    expect(m.createInvitation).toHaveBeenCalledTimes(1);
  });

  it('refuses callers without an organization', async () => {
    await expect(inviteToOrganization({ id: 'u1', organizationId: null }, ['a@uni.edu'])).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(m.createInvitation).not.toHaveBeenCalled();
  });

  it('does not replace an invitation issued by somebody else', async () => {
    m.prisma.invitation.findMany.mockResolvedValue([{ email: 'a@uni.edu' }]);
    const [result] = await inviteToOrganization(actor, ['a@uni.edu']);

    expect(result).toEqual({ email: 'a@uni.edu', status: 'skipped' });
    expect(m.createInvitation).not.toHaveBeenCalled();
    expect(m.prisma.invitation.findMany.mock.calls[0][0].where.createdById).toEqual({ not: 'u1' });
  });

  it('reports an existing account exactly like an existing invitation (no account enumeration)', async () => {
    m.createInvitation.mockRejectedValue(new Error('User with email a@uni.edu already exists.'));
    const [existingAccount] = await inviteToOrganization(actor, ['a@uni.edu']);

    m.prisma.invitation.findMany.mockResolvedValue([{ email: 'a@uni.edu' }]);
    const [alreadyInvited] = await inviteToOrganization(actor, ['a@uni.edu']);

    expect(existingAccount).toEqual(alreadyInvited);
  });

  it('checks other members invitations with one batched query, not one per address', async () => {
    await inviteToOrganization(actor, ['a@uni.edu', 'b@uni.edu', 'c@uni.edu']);
    expect(m.prisma.invitation.findMany).toHaveBeenCalledTimes(1);
    expect(m.prisma.invitation.findMany.mock.calls[0][0].where.email).toEqual({
      in: ['a@uni.edu', 'b@uni.edu', 'c@uni.edu'],
    });
  });

  it('keeps going when one address fails', async () => {
    m.createInvitation.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ emailSent: true });
    const results = await inviteToOrganization(actor, ['a@uni.edu', 'b@uni.edu']);
    expect(results.map((r) => r.status)).toEqual(['skipped', 'sent']);
  });

  it('enforces the per-member pending cap before sending anything', async () => {
    m.prisma.invitation.count.mockResolvedValue(MAX_PENDING_PER_MEMBER);
    const error = await inviteToOrganization(actor, ['a@uni.edu']).catch((e) => e);

    expect(error).toBeInstanceOf(CommunityInviteError);
    expect(error.statusCode).toBe(429);
    expect(m.createInvitation).not.toHaveBeenCalled();
  });
});

describe('cancelMyInvitation', () => {
  it('only cancels the caller’s own pending invitation in their organization', async () => {
    m.prisma.invitation.updateMany.mockResolvedValue({ count: 1 });
    await expect(cancelMyInvitation(actor, 'A@Uni.edu')).resolves.toBe(true);

    expect(m.prisma.invitation.updateMany).toHaveBeenCalledWith({
      where: { email: 'a@uni.edu', createdById: 'u1', organizationId: 'org1', status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
  });

  it('returns false when nothing matched', async () => {
    m.prisma.invitation.updateMany.mockResolvedValue({ count: 0 });
    await expect(cancelMyInvitation(actor, 'a@uni.edu')).resolves.toBe(false);
  });
});

describe('listings', () => {
  it('lists only the caller’s pending, unexpired invitations', async () => {
    m.prisma.invitation.findMany.mockResolvedValue([]);
    await listMyPendingInvitations(actor);
    const where = m.prisma.invitation.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ createdById: 'u1', organizationId: 'org1', status: 'PENDING' });
    expect(where.expiresAt.gt).toBeInstanceOf(Date);
  });

  it('scopes the member list to the caller’s organization and bounds the page size', async () => {
    m.prisma.user.findMany.mockResolvedValue([]);
    await listOrganizationMembers(actor, 9999);
    const args = m.prisma.user.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ organizationId: 'org1', status: 'ACTIVE' });
    expect(args.take).toBe(25);
  });
});
