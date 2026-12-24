import type { Page } from '@playwright/test';

/** Picks an option in the app's own dropdown, which is a button that opens a list and not a <select>. */
export async function choose(page: Page, label: string, option: string): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
