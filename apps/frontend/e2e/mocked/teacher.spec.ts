import { test, expect } from './support';
import { choose } from '../select';

test.beforeEach(({ api }) => api.signedInAs('TEACHER'));

test.describe('Creating an assignment', () => {
  test.beforeEach(({ api }) => {
    api.on('GET /teacher/attendance/classes', () => ({
      body: { success: true, data: [{ id: 'class-9a', name: 'Class 9A' }] },
    }));
  });

  test('names what is missing and sends nothing', async ({ page, api }) => {
    await page.goto('/assignments/create');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByText('Please set a due date')).toBeVisible();

    await page.getByRole('button', { name: 'Due Date' }).click();
    await page.locator('[aria-current="date"]').click();
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByText('Please enter a title')).toBeVisible();

    await page.getByLabel('Assignment Title').fill('Motion test');
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByText('Please select a subject')).toBeVisible();
    expect(api.sent('POST /assignments')).toHaveLength(0);
  });

  test('sends the chosen class and opens the new assignment', async ({ page, api }) => {
    const assignment = {
      id: 'assignment-1',
      title: 'Motion test',
      subject: 'Physics',
      status: 'processing',
      dueDate: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      totalMarks: 60,
      duration: 60,
    };
    api.on('POST /assignments', () => ({ status: 201, body: { success: true, data: { assignment, jobId: 'job-1' } } }));

    await page.goto('/assignments/create');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByLabel('Assignment Title').fill('Motion test');
    await choose(page, 'Subject', 'Physics');
    await choose(page, 'Class', 'Class 9A');
    await page.getByRole('button', { name: 'Due Date' }).click();
    await page.locator('[aria-current="date"]').click();
    await page.getByRole('button', { name: 'Generate', exact: true }).click();

    await expect(page).toHaveURL((url) => url.pathname === '/assignments/assignment-1');
    const sent = api.sent('POST /assignments');
    expect(sent).toHaveLength(1);
    expect(sent[0].rawBody).toMatch(/name="title"\s+Motion test/);
    expect(sent[0].rawBody).toMatch(/name="subject"\s+Physics/);
    expect(sent[0].rawBody).toMatch(/name="classId"\s+class-9a/);
  });
});

test.describe('Bulk review', () => {
  const submission = (id: string, firstName: string, status: string) => ({
    id,
    studentId: `student-${id}`,
    assignmentId: 'assignment-1',
    status,
    submittedAt: '2026-01-10T09:00:00.000Z',
    studentName: `${firstName} Rao`,
    evaluations: status === 'SUBMITTED' ? [] : [{ id: `e-${id}`, score: 8, totalMarks: 10, aiConfidence: 0.9 }],
  });

  test.beforeEach(({ api }) => {
    api.on('GET /bulk-assessment/jobs', () => ({ body: { success: true, data: [] } }));
  });

  test('lists the submissions and filters them by name', async ({ page, api }) => {
    api.on('GET /grading/submissions/assignment-1', () => ({
      body: { success: true, data: [submission('1', 'Asha', 'SUBMITTED'), submission('2', 'Vikram', 'GRADED')] },
    }));

    await page.goto('/teacher/assessments/assignment-1/bulk');
    const root = page.getByTestId('bulk-review-root');
    await expect(root.getByText('Asha Rao')).toBeVisible();
    await expect(root.getByText('Vikram Rao')).toBeVisible();
    await expect(page.getByTestId('bulk-evaluate-btn')).toBeEnabled();

    await page.getByLabel('Search by student name or ID').fill('vik');
    await expect(root.getByText('Vikram Rao')).toBeVisible();
    await expect(root.getByText('Asha Rao')).toHaveCount(0);
  });

  test('has nothing to grade when every submission is graded', async ({ page, api }) => {
    api.on('GET /grading/submissions/assignment-1', () => ({
      body: { success: true, data: [submission('2', 'Vikram', 'GRADED')] },
    }));

    await page.goto('/teacher/assessments/assignment-1/bulk');
    await expect(page.getByTestId('bulk-review-root').getByText('Vikram Rao')).toBeVisible();
    await expect(page.getByTestId('bulk-evaluate-btn')).toBeDisabled();
  });

  test('offers to try again when the submissions cannot be loaded', async ({ page, api }) => {
    let broken = true;
    api.on('GET /grading/submissions/assignment-1', () =>
      broken
        ? { status: 500, body: { success: false, error: 'Database is unavailable' } }
        : { body: { success: true, data: [submission('1', 'Asha', 'SUBMITTED')] } },
    );

    await page.goto('/teacher/assessments/assignment-1/bulk');
    const retry = page.getByTestId('bulk-review-root').getByRole('button', { name: /try again|retry/i });
    await expect(retry).toBeVisible();
    broken = false;
    await retry.click();
    await expect(page.getByTestId('bulk-review-root').getByText('Asha Rao')).toBeVisible();
  });
});

test('the outcomes workspace opens every section without any course', async ({ page, api }) => {
  api.on('GET /obe/courses', () => ({ body: { success: true, data: [] } }));
  const crashes: string[] = [];
  page.on('pageerror', (error) => crashes.push(error.message));

  await page.goto('/teacher/obe');
  const tabs = page.getByRole('tablist', { name: 'OBE sections' }).getByRole('tab');
  await expect(tabs).toHaveCount(5);
  for (const tab of await tabs.all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  expect(crashes).toEqual([]);
});

test('Review and release opens before anything has been reviewed', async ({ page, api }) => {
  api.on('GET /grading/review/assessments/assignment-1/queue', () => ({ body: { success: true, data: [] } }));
  api.on('GET /grading/review/assessments/assignment-1/metrics', () => ({
    body: {
      success: true,
      data: {
        evaluated: 2, reviewed: 0, published: 0, acceptedUnchanged: 0,
        acceptedUnchangedPct: null, meanAbsDelta: null, meanAbsDeltaPct: null, avgReviewMinutes: null,
      },
    },
  }));

  await page.goto('/teacher/assessments/assignment-1/review');
  const metrics = page.getByRole('region', { name: 'Grading quality metrics' });
  await expect(metrics).toContainText('Avg score change');
  await expect(metrics).toContainText('—');
});

test('the shade behind a dialog is not printed over its contents', async ({ page, api }) => {
  api.on('GET /obe/courses', () => ({ body: { success: true, data: [] } }));
  await page.goto('/teacher/obe');
  await page.getByRole('button', { name: 'Create Course' }).click();
  const shade = page.locator('[role="presentation"].print-hidden');
  await expect(shade).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(shade).toBeHidden();
});
