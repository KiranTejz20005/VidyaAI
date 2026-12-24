import { test, expect, mockUser, type Role } from './support';
import type { Page } from '@playwright/test';

async function fillLogin(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
}

const signInButton = (page: Page) => page.getByRole('button', { name: 'Sign In', exact: true });

const HOMES: Array<[Role, string]> = [
  ['STUDENT', '/student'],
  ['TEACHER', '/teacher'],
  ['ADMIN', '/admin'],
  ['SUPER_ADMIN', '/super-admin'],
];

test.describe('Login', () => {
  test('needs both fields and a valid email address', async ({ page, api }) => {
    await page.goto('/login');
    await expect(signInButton(page)).toBeDisabled();

    await page.getByLabel('Email', { exact: true }).fill('not-an-address');
    await page.getByLabel('Password', { exact: true }).fill('Secret123');
    await signInButton(page).click();

    // The browser itself blocks the form and names the problem at the field.
    const typeMismatch = await page
      .getByLabel('Email', { exact: true })
      .evaluate((input) => (input as HTMLInputElement).validity.typeMismatch);
    expect(typeMismatch).toBe(true);
    await expect(page).toHaveURL(/\/login$/);
    expect(api.sent('POST /auth/login')).toHaveLength(0);
  });

  test('explains a wrong password and stays on the page', async ({ page, api }) => {
    api.on('POST /auth/login', () => ({
      status: 401,
      body: { success: false, error: 'Invalid email or password' },
    }));

    await fillLogin(page, 'student@school.test', 'wrong-password');
    await signInButton(page).click();

    await expect(page.getByRole('alert').filter({ hasText: 'Invalid email or password' })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('student@school.test');
  });

  for (const [role, home] of HOMES) {
    test(`takes ${role} to ${home}`, async ({ page, api }) => {
      api.on('POST /auth/login', () => {
        api.signedInAs(role);
        return { body: { success: true, data: { accessToken: 'mock-token', user: mockUser(role) } } };
      });

      await fillLogin(page, `  ${role}@School.test `, 'Secret123');
      await signInButton(page).click();

      await expect(page).toHaveURL((url) => url.pathname === home);
      expect(api.sent('POST /auth/login')[0].body).toEqual({
        email: `${role.toLowerCase()}@school.test`,
        password: 'Secret123',
      });
    });
  }

  test('skips the form for somebody who is already signed in', async ({ page, api }) => {
    api.signedInAs('TEACHER');
    await page.goto('/login');
    await expect(page).toHaveURL((url) => url.pathname === '/teacher');
  });
});

test.describe('Role areas', () => {
  const OFF_LIMITS: Array<[Role, string, string]> = [
    ['STUDENT', '/teacher', '/student'],
    ['STUDENT', '/teacher/assessments/a-1/bulk', '/student'],
    ['STUDENT', '/assignments/create', '/student'],
    ['STUDENT', '/admin', '/student'],
    ['TEACHER', '/admin', '/teacher'],
    ['ADMIN', '/super-admin', '/admin'],
  ];

  for (const [role, path, home] of OFF_LIMITS) {
    test(`${role} is sent from ${path} to ${home}`, async ({ page, api }) => {
      api.signedInAs(role);
      await page.goto(path);
      await expect(page).toHaveURL((url) => url.pathname === home);
    });
  }

  test('old /dashboard addresses still lead to the current pages', async ({ page, api }) => {
    api.signedInAs('STUDENT');
    await page.goto('/dashboard/student/practice');
    await expect(page).toHaveURL((url) => url.pathname === '/student/practice');
  });
});
