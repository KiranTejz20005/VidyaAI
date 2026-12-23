import { test, expect } from '@playwright/test';
import { admin, needs, signIn, student, submitLogin, teacher } from './support';

test.describe('Signing in for real', () => {
  test('student', async ({ page }) => {
    test.skip(!student, needs('STUDENT'));
    await signIn(page, student);
  });

  test('teacher', async ({ page }) => {
    test.skip(!teacher, needs('TEACHER'));
    await signIn(page, teacher);
  });

  test('admin', async ({ page }) => {
    test.skip(!admin, needs('ADMIN'));
    await signIn(page, admin);
  });

  test('the session survives a reload', async ({ page }) => {
    test.skip(!student, needs('STUDENT'));
    await signIn(page, student);
    const refreshed = page.waitForResponse((res) => res.url().includes('/auth/refresh'));
    await page.reload();
    expect((await refreshed).status()).toBe(200);
    await expect(page).toHaveURL((url) => url.pathname === '/student');
  });

  test('a wrong password is refused', async ({ page }) => {
    test.skip(!student, needs('STUDENT'));
    await submitLogin(page, student!.email, `wrong-${Date.now()}`);
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a student is kept out of the teacher area', async ({ page }) => {
    test.skip(!student, needs('STUDENT'));
    await signIn(page, student);
    await page.goto('/teacher');
    await expect(page).toHaveURL((url) => url.pathname === '/student');
  });
});
