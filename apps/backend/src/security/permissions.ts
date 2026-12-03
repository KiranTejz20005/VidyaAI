import type { SystemRole as PrismaSystemRole } from '@prisma/client';

/**
 * Canonical system roles. These mirror the Prisma `SystemRole` enum exactly
 * (enforced at compile time below); any other spelling a client or legacy
 * token sends is an alias that `normalizeRole` collapses onto one of these.
 */
export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  TEACHER: 'TEACHER',
  STUDENT: 'STUDENT',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LIST: readonly Role[] = Object.freeze([ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.TEACHER, ROLES.STUDENT]);

/** Alternate names still used by older tokens and the frontend. */
export const ROLE_ALIASES: Readonly<Record<string, Role>> = Object.freeze({
  FACULTY: ROLES.TEACHER,
  ORG_ADMIN: ROLES.ADMIN,
});

// Fails to compile if the schema's SystemRole enum and ROLES drift apart.
type SameMembers<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const rolesMatchSchema: SameMembers<Role, PrismaSystemRole> = true;
void rolesMatchSchema;

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLE_LIST as readonly string[]).includes(value);
}

export const PERMISSIONS = {
  // Assignments
  CREATE_ASSIGNMENT: 'CREATE_ASSIGNMENT',
  EDIT_ASSIGNMENT: 'EDIT_ASSIGNMENT',
  DELETE_ASSIGNMENT: 'DELETE_ASSIGNMENT',
  VIEW_ASSIGNMENT: 'VIEW_ASSIGNMENT', // Added for completeness

  // Papers
  GENERATE_PAPER: 'GENERATE_PAPER',
  VIEW_PAPER: 'VIEW_PAPER',

  // Workflow (Review)
  SUBMIT_FOR_APPROVAL: 'SUBMIT_FOR_APPROVAL',
  APPROVE_PAPER: 'APPROVE_PAPER',
  REJECT_PAPER: 'REJECT_PAPER',
  PUBLISH_PAPER: 'PUBLISH_PAPER',

  // Analytics
  VIEW_ANALYTICS: 'VIEW_ANALYTICS',
  VIEW_ORGANIZATION_ANALYTICS: 'VIEW_ORGANIZATION_ANALYTICS',

  // Users & Groups
  MANAGE_USERS: 'MANAGE_USERS',
  MANAGE_GROUPS: 'MANAGE_GROUPS',
  VIEW_ROSTER: 'VIEW_ROSTER',

  // Students (Assessments)
  ATTEMPT_ASSESSMENT: 'ATTEMPT_ASSESSMENT',
  SUBMIT_ASSESSMENT: 'SUBMIT_ASSESSMENT',
  VIEW_RESULTS: 'VIEW_RESULTS',

  // Grading
  GRADE_ASSESSMENT: 'GRADE_ASSESSMENT',
  PUBLISH_RESULTS: 'PUBLISH_RESULTS',

  // Question Bank
  MANAGE_QUESTION_BANK: 'MANAGE_QUESTION_BANK',

  // Syllabus
  MANAGE_SYLLABUS: 'MANAGE_SYLLABUS',

  // Audit
  VIEW_AUDIT_LOGS: 'VIEW_AUDIT_LOGS',

  // System
  MANAGE_SYSTEM: 'MANAGE_SYSTEM', // Super admin
} as const;

export type Permission = keyof typeof PERMISSIONS;
