import { test, expect } from './support';

const PUBLIC_PAGES = [
  '/',
  '/about',
  '/faqs',
  '/careers',
  '/contact',
  '/privacy',
  '/terms',
  '/cookie-policy',
  '/acceptable-use',
  '/solutions',
  '/ai-question-paper-generator',
];

const PROTECTED_PAGES = [
  '/student',
  '/student/practice',
  '/teacher',
  '/teacher/obe',
  '/assignments/create',
  '/admin',
  '/super-admin',
  '/settings',
];

test.describe('Signed-out visitors', () => {
  for (const path of PUBLIC_PAGES) {
    test(`can read ${path}`, async ({ page }) => {
      const crashes: string[] = [];
      page.on('pageerror', (error) => crashes.push(error.message));

      const sessionChecked = page.waitForResponse((res) => res.url().includes('/auth/refresh'));
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

      // The redirect for signed-out visitors runs after the session check, so look again afterwards.
      await sessionChecked;
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(path);
      expect(crashes).toEqual([]);
    });
  }

  for (const path of PROTECTED_PAGES) {
    test(`are sent from ${path} to the login page`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
    });
  }

  test('see a not-found page for an unknown public address', async ({ page }) => {
    const response = await page.goto('/solutions/does-not-exist');
    expect(response?.status()).toBe(404);
  });
});
