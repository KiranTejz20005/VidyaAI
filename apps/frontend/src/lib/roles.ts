/**
 * Role vocabulary and role-area access rules for the frontend.
 *
 * Mirrors apps/backend/src/security/permissions.ts (ROLES) and
 * request-context.ts (normalizeRole). These checks only decide what the UI
 * shows and where it navigates; the API enforces every permission on its own,
 * so nothing here is a security boundary.
 */

export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  TEACHER: 'TEACHER',
  STUDENT: 'STUDENT',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LIST: readonly Role[] = [ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.TEACHER, ROLES.STUDENT];

/** Alternate names still sent by older tokens and screens. */
const ROLE_ALIASES: Readonly<Record<string, Role>> = {
  FACULTY: ROLES.TEACHER,
  ORG_ADMIN: ROLES.ADMIN,
};

/**
 * Case-insensitive, whitespace-tolerant, alias-collapsing (FACULTY -> TEACHER,
 * ORG_ADMIN -> ADMIN). Unknown values come back upper-cased so they never
 * match a real role.
 */
export function normalizeRole(role: string | null | undefined): string {
  if (typeof role !== 'string') return '';
  const upper = role.trim().toUpperCase();
  return ROLE_ALIASES[upper] ?? upper;
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLE_LIST as readonly string[]).includes(value);
}

/** Canonical role, or null for a missing or unknown role. */
export function toRole(role: string | null | undefined): Role | null {
  const normalized = normalizeRole(role);
  return isRole(normalized) ? normalized : null;
}

export function isSuperAdminRole(role: string | null | undefined): boolean {
  return toRole(role) === ROLES.SUPER_ADMIN;
}

/**
 * True when `role` is one of `allowed` after normalization. Like the backend's
 * `authorize`, a SUPER_ADMIN passes unless `superAdminBypass` is false.
 */
export function hasAnyRole(
  role: string | null | undefined,
  allowed: readonly string[],
  { superAdminBypass = true }: { superAdminBypass?: boolean } = {},
): boolean {
  const canonical = toRole(role);
  if (!canonical) return false;
  if (superAdminBypass && canonical === ROLES.SUPER_ADMIN) return true;
  return allowed.some((candidate) => normalizeRole(candidate) === canonical);
}

export type RoleArea = 'superAdmin' | 'admin' | 'teacher' | 'student';

interface RoleAreaRule {
  /** Route roots that belong to the area (the first is its home). */
  readonly roots: readonly string[];
  /** Exactly the roles admitted; there is no implicit SUPER_ADMIN bypass here. */
  readonly roles: readonly Role[];
}

/**
 * Who may open each role-area layout. Matches config/route-permissions.ts:
 * SUPER_ADMIN reaches /admin and /teacher, but the student portal stays
 * student-only and /super-admin is SUPER_ADMIN-only.
 */
export const ROLE_AREAS: Readonly<Record<RoleArea, RoleAreaRule>> = {
  superAdmin: { roots: ['/super-admin'], roles: [ROLES.SUPER_ADMIN] },
  admin: { roots: ['/admin'], roles: [ROLES.ADMIN, ROLES.SUPER_ADMIN] },
  teacher: { roots: ['/teacher', '/faculty'], roles: [ROLES.TEACHER, ROLES.SUPER_ADMIN] },
  student: { roots: ['/student'], roles: [ROLES.STUDENT] },
};

const underRoot = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);

export function canAccessArea(role: string | null | undefined, area: RoleArea): boolean {
  const canonical = toRole(role);
  return canonical !== null && ROLE_AREAS[area].roles.includes(canonical);
}

/** The role area a pathname belongs to, or null for shared and public routes. */
export function areaForPath(pathname: string): RoleArea | null {
  const match = (Object.keys(ROLE_AREAS) as RoleArea[]).find((area) =>
    ROLE_AREAS[area].roots.some((root) => underRoot(pathname, root)),
  );
  return match ?? null;
}

export function areaHome(area: RoleArea): string {
  return ROLE_AREAS[area].roots[0];
}
