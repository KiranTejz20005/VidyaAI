import { expect, type Page } from '@playwright/test';

/**
 * Accounts for the live project, from the environment only:
 *
 *   PLAYWRIGHT_BASE_URL                        the running frontend
 *   E2E_STUDENT_EMAIL / E2E_STUDENT_PASSWORD
 *   E2E_TEACHER_EMAIL / E2E_TEACHER_PASSWORD
 *   E2E_ADMIN_EMAIL   / E2E_ADMIN_PASSWORD
 *
 * `apps/backend/prisma/seed-test-users.ts` creates suitable users in a test database.
 */
export interface LiveAccount {
  email: string;
  password: string;
  home: string;
}

function account(prefix: string, home: string): LiveAccount | null {
  const email = process.env[`E2E_${prefix}_EMAIL`]?.trim();
  const password = process.env[`E2E_${prefix}_PASSWORD`];
  return process.env.PLAYWRIGHT_BASE_URL?.trim() && email && password ? { email, password, home } : null;
}

export const student = account('STUDENT', '/student');
export const teacher = account('TEACHER', '/teacher');
export const admin = account('ADMIN', '/admin');

export const needs = (prefix: string) =>
  `Set PLAYWRIGHT_BASE_URL, E2E_${prefix}_EMAIL and E2E_${prefix}_PASSWORD to run this.`;

export async function submitLogin(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

/**
 * Signs in through the form in every test. A saved storageState cannot be shared: the refresh token is
 * replaced on each page load, and using an old one again ends the session.
 */
export async function signIn(page: Page, who: LiveAccount | null): Promise<void> {
  if (!who) throw new Error('This spec should have been skipped: the account is not configured.');
  await submitLogin(page, who.email, who.password);
  await expect(page).toHaveURL((url) => url.pathname === who.home, { timeout: 30_000 });
}
