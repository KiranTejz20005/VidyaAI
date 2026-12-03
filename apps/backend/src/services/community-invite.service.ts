import prisma from '../config/prisma';
import { createInvitation } from './invitation.service';
import { logger } from '../utils/logger';

/** Most pending invitations a single member may have outstanding (caps outbound email volume). */
export const MAX_PENDING_PER_MEMBER = 25;
/** Most addresses accepted in one request. */
export const MAX_EMAILS_PER_REQUEST = 10;

export class CommunityInviteError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

export type InviteStatus = 'sent' | 'skipped';

export interface InviteResult {
  email: string;
  status: InviteStatus;
  /** False when the invitation exists but the email could not be delivered. */
  emailSent?: boolean;
}

interface Actor {
  id: string;
  organizationId?: string | null;
}

function requireOrganization(actor: Actor): string {
  if (!actor.organizationId) {
    throw new CommunityInviteError('Join an organization before inviting members.', 403);
  }
  return actor.organizationId;
}

/**
 * Invite peers into the caller's own organization.
 *
 * Member-issued invitations are deliberately narrow:
 *  - always the STUDENT role and always the caller's organization (admins use the admin flow for anything else);
 *  - capped per member so the endpoint cannot be used to spam addresses;
 *  - never replace an invitation somebody else issued (createInvitation cancels earlier pending ones);
 *  - "already registered" and "already invited" are reported identically, so the endpoint cannot be used
 *    to discover which email addresses have accounts.
 */
export async function inviteToOrganization(actor: Actor, emails: string[]): Promise<InviteResult[]> {
  const organizationId = requireOrganization(actor);
  const unique = [...new Set(emails.map((email) => email.trim().toLowerCase()))];

  const outstanding = await prisma.invitation.count({
    where: { createdById: actor.id, organizationId, status: 'PENDING', expiresAt: { gt: new Date() } },
  });
  if (outstanding + unique.length > MAX_PENDING_PER_MEMBER) {
    throw new CommunityInviteError(
      `You can have at most ${MAX_PENDING_PER_MEMBER} pending invitations. Cancel some before inviting more.`,
      429
    );
  }

  const heldRows = await prisma.invitation.findMany({
    where: {
      email: { in: unique },
      organizationId,
      status: 'PENDING',
      expiresAt: { gt: new Date() },
      createdById: { not: actor.id },
    },
    select: { email: true },
  });
  const held = new Set(heldRows.map((row) => row.email));

  const results: InviteResult[] = [];
  for (const email of unique) {
    if (held.has(email)) {
      results.push({ email, status: 'skipped' });
      continue;
    }

    try {
      const invitation = await createInvitation({
        email,
        role: 'STUDENT',
        organizationId,
        createdById: actor.id,
      });
      results.push({ email, status: 'sent', emailSent: invitation.emailSent });
    } catch (error) {
      // Includes "user already exists"; see the enumeration note above.
      logger.info({ err: error }, '[communityInvite] invitation skipped');
      results.push({ email, status: 'skipped' });
    }
  }
  return results;
}

/** Invitations the caller issued that are still awaiting a response. */
export async function listMyPendingInvitations(actor: Actor) {
  const organizationId = requireOrganization(actor);
  return prisma.invitation.findMany({
    where: { createdById: actor.id, organizationId, status: 'PENDING', expiresAt: { gt: new Date() } },
    select: { id: true, email: true, createdAt: true, expiresAt: true },
    orderBy: { createdAt: 'desc' },
  });
}

/** Cancel one of the caller's own pending invitations. Returns false when there was nothing to cancel. */
export async function cancelMyInvitation(actor: Actor, email: string): Promise<boolean> {
  const organizationId = requireOrganization(actor);
  const { count } = await prisma.invitation.updateMany({
    where: {
      email: email.trim().toLowerCase(),
      createdById: actor.id,
      organizationId,
      status: 'PENDING',
    },
    data: { status: 'CANCELLED' },
  });
  return count > 0;
}

/** Active members of the caller's organization (for the invite dialog's "team" list). */
export async function listOrganizationMembers(actor: Actor, limit = 8) {
  const organizationId = requireOrganization(actor);
  return prisma.user.findMany({
    where: { organizationId, status: 'ACTIVE' },
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
    orderBy: { createdAt: 'asc' },
    take: Math.min(Math.max(limit, 1), 25),
  });
}
