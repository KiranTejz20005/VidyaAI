import { test, expect } from './support';

test.beforeEach(({ api }) => {
  api.signedInAs('STUDENT');
  api.on('GET /learning/students/user-student/study-plan', () => ({
    body: {
      success: true,
      data: {
        id: 'plan-1',
        title: 'Physics catch-up',
        difficultyTarget: 'MEDIUM',
        estimatedTimeMins: 45,
        createdAt: new Date().toISOString(),
        dailyPlan: [
          { title: 'Entropy', subject: 'Physics', estimatedMinutes: 20 },
          { title: 'Heat', subject: 'Physics', estimatedMinutes: 25 },
        ],
      },
    },
  }));
});

test('ticked topics are saved with the account', async ({ page, api }) => {
  api.on('PUT /auth/me/preferences', () => ({ body: { success: true, data: {} } }));
  await page.goto('/student/study-plan');
  await page.getByRole('checkbox', { name: /Entropy/ }).click();
  await page.getByRole('checkbox', { name: /Heat/ }).click();
  await expect(page.getByText('2 of 2')).toBeVisible();
  await expect.poll(() => api.sent('PUT /auth/me/preferences').at(-1)?.body).toEqual({
    preferences: { studyPlanDone: { planId: 'plan-1', done: ['Entropy', 'Heat'] } },
  });
});

test('a tick that could not be saved is taken back', async ({ page, api }) => {
  api.on('PUT /auth/me/preferences', () => ({ status: 500, body: { success: false, error: 'down' } }));
  await page.goto('/student/study-plan');
  await page.getByRole('checkbox', { name: /Entropy/ }).click();
  await expect(page.getByText(/could not be saved/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Entropy/ })).not.toBeChecked();
});
