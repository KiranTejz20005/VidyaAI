import { test, expect } from './support';

const PAPER = {
  id: 'paper-1',
  title: 'Plants',
  sections: [
    {
      title: 'Section A',
      questions: [
        {
          id: 'q1',
          question: 'Which gas do plants take in?',
          type: 'mcq',
          marks: 1,
          options: [
            { key: 'A', text: 'Oxygen' },
            { key: 'B', text: 'Carbon dioxide' },
          ],
        },
        { id: 'q2', question: 'Explain photosynthesis.', type: 'short-answer', marks: 4 },
      ],
    },
  ],
};

test.beforeEach(({ api }) => {
  api.signedInAs('STUDENT');
  api.on('GET /assignments/exam-1', () => ({
    body: {
      success: true,
      data: {
        assignment: {
          id: 'exam-1',
          title: 'Plants test',
          subject: 'Science',
          status: 'PUBLISHED',
          dueDate: new Date(Date.now() + 86_400_000).toISOString(),
          duration: 30,
          totalMarks: 5,
          questionConfig: {},
          studentSubmission: null,
        },
      },
    },
  }));
  api.on('GET /papers/exam-1', () => ({ body: { success: true, data: { paper: PAPER } } }));
  api.on('GET /student/assessments/exam-1/draft', () => ({
    body: { success: true, data: { answers: {}, updatedAt: null } },
  }));
  api.on('PUT /student/assessments/exam-1/draft', () => ({
    body: { success: true, data: { updatedAt: new Date().toISOString() } },
  }));
  api.on('POST /student/assessments/exam-1/submit', () => ({ status: 201, body: { success: true, data: {} } }));
});

const SUBMIT = 'POST /student/assessments/exam-1/submit';

test('a student answers, is warned about gaps, and hands in once', async ({ page, api }) => {
  await page.goto('/assignments/exam-1');
  await page.getByRole('button', { name: 'Carbon dioxide' }).click();
  await expect(page.getByText('Draft saved', { exact: true })).toBeVisible();
  expect(api.sent('PUT /student/assessments/exam-1/draft').at(-1)?.body).toEqual({ answers: { q_1: 'B' } });

  await page.getByRole('button', { name: 'Submit Assessment' }).click();
  const dialog = page.getByRole('dialog', { name: 'Hand in this assessment?' });
  await expect(dialog).toContainText('1 of 2 questions still has no answer.');
  await dialog.getByRole('button', { name: 'Keep working' }).click();
  await expect(dialog).toBeHidden();
  expect(api.sent(SUBMIT)).toHaveLength(0);

  await page.getByLabel('Answer to question 2').fill('Plants make sugar from light.');
  await page.getByRole('button', { name: 'Submit Assessment' }).click();
  await expect(dialog).not.toContainText('no answer');
  await dialog.getByRole('button', { name: 'Hand in' }).click();

  await expect(page.getByText('Assessment Successfully Submitted')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit Assessment' })).toBeHidden();
  expect(api.sent(SUBMIT).map((r) => r.body)).toEqual([
    { answers: { q_1: 'B', q_2: 'Plants make sugar from light.' } },
  ]);
});

test('a scanned answer sheet is sent as a file', async ({ page, api }) => {
  await page.goto('/assignments/exam-1');
  await page.getByRole('button', { name: /Upload Solution File/ }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'answers.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 answers'),
  });
  await page.getByRole('button', { name: 'Submit Assessment' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Hand in' }).click();

  await expect(page.getByText('Assessment Successfully Submitted')).toBeVisible();
  expect(api.sent(SUBMIT)).toHaveLength(1);
  expect(api.sent(SUBMIT)[0].rawBody).toContain('filename="answers.pdf"');
});
