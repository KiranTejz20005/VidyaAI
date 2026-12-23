import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ create: vi.fn(async (_args: any) => ({})), findUser: vi.fn() }));
vi.mock('../config/prisma', () => ({ default: { auditLog: { create: m.create }, user: { findUnique: m.findUser } } }));

import { AuditService } from '../services/audit.service';

const savedOrganization = () => m.create.mock.calls[0][0].data.organizationId;

describe('the organization of an audit entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.findUser.mockResolvedValue({ organizationId: 'org-of-actor' });
  });

  it.each([
    ['logAuditEvent', () => AuditService.logAuditEvent({ userId: 'u', action: 'X' })],
    ['logAction', () => AuditService.logAction({ userId: 'u', action: 'X' })],
  ])('%s falls back to the organization of the acting user, so its administrators can see it', async (_name, log) => {
    await log();
    expect(savedOrganization()).toBe('org-of-actor');
  });

  it('the organization given by the caller wins, for example when a super admin changes a school', async () => {
    await AuditService.logAuditEvent({ userId: 'super', organizationId: 'target', action: 'X' });
    expect(savedOrganization()).toBe('target');
    expect(m.findUser).not.toHaveBeenCalled();
  });

  it('is still written when the lookup fails', async () => {
    m.findUser.mockRejectedValue(new Error('down'));
    await AuditService.logAuditEvent({ userId: 'u', action: 'X' });
    expect(savedOrganization()).toBeNull();
  });
});
