import type { Request } from 'express';
import { AuthError, ForbiddenError, NotFoundError } from '../api/common/errors';
import { ROLES, ROLE_ALIASES, isRole, type Role } from './permissions';

/** Role spellings accepted on input; `normalizeRole` maps them to a canonical `Role`. */
export type SystemRole = Role | 'FACULTY' | 'ORG_ADMIN';

/**
 * The single role normalizer for the backend: case-insensitive, trims
 * whitespace and collapses aliases (FACULTY -> TEACHER, ORG_ADMIN -> ADMIN).
 * Unknown values come back upper-cased so they never match a real role.
 */
export function normalizeRole(role: string | undefined | null): string {
  if (typeof role !== 'string') return '';
  const upper = role.trim().toUpperCase();
  return ROLE_ALIASES[upper] ?? upper;
}

/** Canonical role, or null when the value is not a known role or alias. */
export function toRole(role: string | undefined | null): Role | null {
  const normalized = normalizeRole(role);
  return isRole(normalized) ? normalized : null;
}

/**
 * Sentinel organization the auth middleware assigns to accounts without one.
 * It never matches a real tenant. This is the ONE place it is interpreted:
 * `realOrgId` maps it to undefined, and every org helper goes through it.
 */
export const NO_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000000';

/** Returns the id, or undefined for missing/sentinel values. */
export function realOrgId(id: string | null | undefined): string | undefined {
  return id && id !== NO_ORGANIZATION_ID ? id : undefined;
}

export function getRequestUserId(req: Request): string {
  const userId = req.user?.id;
  if (!userId) throw new AuthError();
  return userId;
}

/**
 * Tenant the request acts on. Derived only from the verified access token —
 * never from the request body, query or headers. A SUPER_ADMIN acts on the
 * organization selected through /auth/me/switch-organization (if any).
 */
export function getRequestOrgId(req: Request): string | undefined {
  const active = realOrgId(req.user?.activeOrganizationId);
  const own = realOrgId(req.user?.organizationId);
  if (isSuperAdmin(req.user?.role)) return active ?? own;
  return own ?? active;
}

export function requireRequestOrgId(req: Request): string {
  const orgId = getRequestOrgId(req);
  if (!orgId) throw new ForbiddenError('Organization scope required', 'ORG_SCOPE_REQUIRED');
  return orgId;
}

/**
 * Prisma `where` fragment that confines a query to the caller's tenant.
 * A SUPER_ADMIN without a selected organization gets platform-wide scope;
 * every other caller is always constrained to exactly one organization.
 */
export function orgScope(req: Request): { organizationId?: string } {
  if (isSuperAdmin(req.user?.role) && !getRequestOrgId(req)) return {};
  return { organizationId: requireRequestOrgId(req) };
}

/**
 * Throws 404 unless the record belongs to the caller's tenant. Records with a
 * null organization are only reachable by a SUPER_ADMIN (fail closed). A 404
 * rather than 403 avoids confirming that an id exists in another tenant.
 */
export function assertSameOrg(req: Request, recordOrgId: string | null | undefined, entity = 'Resource'): void {
  if (isSuperAdmin(req.user?.role)) return;
  const orgId = getRequestOrgId(req);
  if (!orgId || !recordOrgId || recordOrgId !== orgId) {
    throw new NotFoundError(`${entity} not found`);
  }
}

/** Throws 404 when `record` is missing or belongs to another tenant; returns it narrowed otherwise. */
export function requireInOrg<T extends { organizationId?: string | null }>(
  req: Request,
  record: T | null | undefined,
  entity = 'Resource',
): T {
  if (!record) throw new NotFoundError(`${entity} not found`);
  assertSameOrg(req, record.organizationId, entity);
  return record;
}

export function isSuperAdmin(role: string | undefined | null): boolean {
  return normalizeRole(role) === ROLES.SUPER_ADMIN;
}

/** True for org ADMINs and SUPER_ADMINs. */
export function isAdminRole(role: string | undefined | null): boolean {
  const r = normalizeRole(role);
  return r === ROLES.SUPER_ADMIN || r === ROLES.ADMIN;
}

export function isFacultyRole(role: string | undefined | null): boolean {
  return normalizeRole(role) === ROLES.TEACHER;
}

export function isStudentRole(role: string | undefined | null): boolean {
  return normalizeRole(role) === ROLES.STUDENT;
}
