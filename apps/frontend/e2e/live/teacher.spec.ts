import { test, expect } from '@playwright/test';
import { choose } from '../select';
import { needs, signIn, teacher } from './support';

test.skip(!teacher, needs('TEACHER'));
test.beforeEach(({ page }) => signIn(page, teacher));

test('creates an assignment', async ({ page }) => {
  const title = `E2E Physics ${Date.now()}`;
  await page.goto('/assignments/create');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByLabel('Assignment Title').fill(title);
  await choose(page, 'Subject', 'Physics');
  await page.getByText('DD-MM-YYYY').click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();

  await expect(page).toHaveURL((url) => /^\/assignments\/(?!create$)[^/]+$/.test(url.pathname), { timeout: 30_000 });
  await page.goto('/assignments');
  await expect(page.getByText(title).first()).toBeVisible();
});

test('opens bulk review for an assignment', async ({ page }) => {
  const list = page.waitForResponse((res) => /\/api\/v1\/assignments(\?|$)/.test(res.url()) && res.request().method() === 'GET');
  await page.goto('/assignments');
  expect((await list).ok()).toBe(true);
  const link = page.locator('a[href^="/assignments/"]:not([href="/assignments/create"])').first();
  const empty = page.getByText('No assignments found');
  await expect(link.or(empty).first()).toBeVisible();
  test.skip(await empty.isVisible(), 'This teacher has no assignment yet.');

  const id = (await link.getAttribute('href'))!.split('/')[2];
  await page.goto(`/teacher/assessments/${id}/bulk`);
  await expect(page.getByTestId('bulk-bucket-tabs')).toBeVisible();
  await expect(page.getByTestId('bulk-evaluate-btn')).toBeVisible();
});

test('opens the outcomes workspace', async ({ page }) => {
  const courses = page.waitForResponse((res) => res.url().includes('/obe/courses'));
  await page.goto('/teacher/obe');
  expect((await courses).ok()).toBe(true);
  await page.getByRole('tab', { name: 'Attainment Analytics' }).click();
  await expect(page.getByRole('tab', { name: 'Attainment Analytics' })).toHaveAttribute('aria-selected', 'true');
});
