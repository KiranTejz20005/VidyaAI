import { test, expect } from './support';

const PASSWORD = 'NewSecret123';

test.describe('Forgotten password', () => {
  test('asks for a link and confirms without revealing whether the account exists', async ({ page, api }) => {
    api.on('POST /auth/forgot-password', () => ({ body: { success: true, data: null } }));

    await page.goto('/forgot-password');
    await expect(page.getByRole('button', { name: 'Send reset link' })).toBeDisabled();
    await page.getByLabel('Email', { exact: true }).fill('someone@school.test');
    await page.getByRole('button', { name: 'Send reset link' }).click();

    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByText('If an account exists for')).toBeVisible();
    expect(api.sent('POST /auth/forgot-password')[0].body).toEqual({ email: 'someone@school.test' });
  });

  test('says so when there were too many requests', async ({ page, api }) => {
    api.on('POST /auth/forgot-password', () => ({ status: 429, body: { success: false, error: 'limit' } }));

    await page.goto('/forgot-password');
    await page.getByLabel('Email', { exact: true }).fill('someone@school.test');
    await page.getByRole('button', { name: 'Send reset link' }).click();

    await expect(page.getByText('Too many requests.')).toBeVisible();
  });
});

test.describe('Password reset link', () => {
  test('without a token offers a new link', async ({ page }) => {
    await page.goto('/reset-password');
    await expect(page.getByRole('heading', { name: 'Link not valid' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/forgot-password');
  });

  test('takes only a strong password typed twice, then returns to login', async ({ page, api }) => {
    api.on('POST /auth/reset-password', () => ({ body: { success: true, data: null } }));

    await page.goto('/reset-password?token=reset-1');
    const save = page.getByRole('button', { name: 'Update password' });
    await page.getByLabel('New password', { exact: true }).fill('short');
    await page.getByLabel('Confirm new password').fill('short');
    await expect(save).toBeDisabled();

    await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
    await expect(page.getByText("Passwords don't match.")).toBeVisible();
    await expect(save).toBeDisabled();

    await page.getByLabel('Confirm new password').fill(PASSWORD);
    await save.click();

    await expect(page).toHaveURL(/\/login$/);
    expect(api.sent('POST /auth/reset-password')[0].body).toEqual({ token: 'reset-1', newPassword: PASSWORD });
  });

  test('that has expired shows the reason and keeps the form', async ({ page, api }) => {
    api.on('POST /auth/reset-password', () => ({
      status: 400,
      body: { success: false, error: 'Invalid or expired reset token' },
    }));

    await page.goto('/reset-password?token=old');
    await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm new password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Update password' }).click();

    await expect(page.getByText('Invalid or expired reset token')).toBeVisible();
    await expect(page).toHaveURL(/\/reset-password/);
  });
});

test.describe('Invitation', () => {
  test('without a token explains the problem', async ({ page }) => {
    await page.goto('/accept-invite');
    await expect(page.getByText('This link is incomplete.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);
  });

  test('checks the form, creates the account and sends the person to login', async ({ page, api }) => {
    api.on('POST /auth/accept-invite', () => ({
      status: 201,
      body: {
        success: true,
        data: { id: 'user-9', email: 'new@school.test' },
        message: 'Account created successfully',
      },
    }));

    await page.goto('/accept-invite?token=invite-1');
    const create = page.getByRole('button', { name: 'Create account' });
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(`${PASSWORD}x`);
    await create.click();
    await expect(page.getByText('Enter your first and last name.')).toBeVisible();

    await page.getByLabel('First name').fill(' Asha ');
    await page.getByLabel('Last name').fill('Rao');
    await create.click();
    await expect(page.getByText('The passwords do not match.')).toBeVisible();
    expect(api.sent('POST /auth/accept-invite')).toHaveLength(0);

    await page.getByLabel('Confirm password').fill(PASSWORD);
    await create.click();

    await expect(page).toHaveURL(/\/login$/);
    expect(api.sent('POST /auth/accept-invite')[0].body).toEqual({
      token: 'invite-1',
      firstName: 'Asha',
      lastName: 'Rao',
      password: PASSWORD,
    });
  });

  test('that was already used shows what the server said', async ({ page, api }) => {
    const message = 'This invitation is invalid, already used, or expired.';
    api.on('POST /auth/accept-invite', () => ({ status: 400, body: { success: false, error: message } }));

    await page.goto('/accept-invite?token=used');
    await page.getByLabel('First name').fill('Asha');
    await page.getByLabel('Last name').fill('Rao');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByText(message)).toBeVisible();
    await expect(page).toHaveURL(/\/accept-invite/);
  });
});
