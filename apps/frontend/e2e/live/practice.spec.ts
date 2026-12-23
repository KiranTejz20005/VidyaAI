import { test, expect } from '@playwright/test';
import { needs, signIn, student } from './support';

test.skip(!student, needs('STUDENT'));

test('a student generates a quiz, answers it and gets a mark', async ({ page }) => {
  // The questions come from the real AI provider.
  test.setTimeout(180_000);
  await signIn(page, student);

  await page.goto('/student/practice/generate');
  await page.getByLabel('Topic', { exact: true }).fill('Photosynthesis');
  await page.getByLabel('Subject', { exact: true }).fill('Biology');
  await page.getByRole('button', { name: 'Generate with AI' }).click();
  await expect(page).toHaveURL(/\/student\/practice\/attempt\?sessionId=/, { timeout: 120_000 });

  const questions = page.getByRole('group', { name: /^Question \d+/ });
  await expect(questions.first()).toBeVisible();
  for (const question of await questions.all()) {
    await question.getByRole('radio').first().check();
  }
  await page.getByRole('button', { name: 'Submit quiz' }).click();
  await expect(page.getByRole('heading', { name: /You scored \d+ out of \d+/ })).toBeVisible();
});
