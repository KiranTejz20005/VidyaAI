import { test, expect } from './support';

const QUESTIONS = [
  { id: 'q1', text: 'What does a plant take in for photosynthesis?', options: ['Oxygen', 'Carbon dioxide'], answer: 'B' },
  { id: 'q2', text: 'Where does photosynthesis happen?', options: ['Chloroplast', 'Nucleus'], answer: 'A' },
];

test.beforeEach(({ api }) => {
  api.signedInAs('STUDENT');
  api.on('POST /generate/questions', () => ({
    body: {
      success: true,
      data: QUESTIONS.map((q) => ({
        id: q.id,
        question_text: q.text,
        options: q.options,
        answer: q.answer,
        difficulty: 'MEDIUM',
        bloomLevel: 'APPLY',
        ai_confidence_score: 0.9,
      })),
    },
  }));
});

test('a student creates a quiz, answers it and sees the mark the server gave', async ({ page, api }) => {
  const session = {
    id: 'session-1',
    topic: 'Photosynthesis',
    subject: 'Biology',
    timeLimitSeconds: 300,
    timeTakenSeconds: 0,
    attempts: {} as Record<string, string>,
    score: 0,
    questions: QUESTIONS.map((q) => ({ id: q.id, questionText: q.text, options: q.options, answer: q.answer, hint: '' })),
    createdAt: new Date().toISOString(),
  };
  api.on('POST /generate/session', () => ({ status: 201, body: { success: true, data: { id: session.id } } }));
  api.on('GET /generate/session/session-1', () => ({ body: { success: true, data: session } }));
  api.on('PUT /generate/session/session-1', ({ body }) => {
    Object.assign(session, body, { score: 1 });
    return { body: { success: true, data: session } };
  });

  await page.goto('/student/practice/generate');
  await expect(page.getByRole('heading', { name: 'Create a quiz' })).toBeVisible();
  await page.getByLabel('Topic', { exact: true }).fill('Photosynthesis');
  await page.getByLabel('Subject', { exact: true }).fill('Biology');
  await page.getByRole('button', { name: 'Generate with AI' }).click();

  await expect(page).toHaveURL(/\/student\/practice\/attempt\?sessionId=session-1$/);
  expect(api.sent('POST /generate/questions')[0].body).toMatchObject({ topic: 'Photosynthesis', subject: 'Biology' });

  await expect(page.getByText('2 of 2 questions still have no answer.')).toBeVisible();
  await page.getByRole('radio', { name: 'Carbon dioxide' }).check();
  await page.getByRole('radio', { name: 'Nucleus' }).check();
  await expect(page.getByText('All questions are answered.')).toBeVisible();
  await page.getByRole('button', { name: 'Submit quiz' }).click();

  await expect(page.getByRole('heading', { name: 'You scored 1 out of 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit quiz' })).toHaveCount(0);
  expect(api.sent('PUT /generate/session/session-1')).toHaveLength(1);
  expect(api.sent('PUT /generate/session/session-1')[0].body).toMatchObject({ attempts: { 0: 'B', 1: 'B' } });
});

test('a failed submission keeps the answers and can be repeated', async ({ page, api }) => {
  const session = {
    id: 'session-2',
    topic: 'Photosynthesis',
    subject: 'Biology',
    timeLimitSeconds: 0,
    timeTakenSeconds: 0,
    attempts: {},
    score: 0,
    questions: [{ id: 'q1', questionText: QUESTIONS[0].text, options: QUESTIONS[0].options, answer: 'B', hint: '' }],
    createdAt: new Date().toISOString(),
  };
  let online = false;
  api.on('GET /generate/session/session-2', () => ({ body: { success: true, data: session } }));
  api.on('PUT /generate/session/session-2', ({ body }) =>
    online
      ? { body: { success: true, data: { ...session, ...(body as object), score: 1 } } }
      : { status: 500, body: { success: false, error: 'Database is unavailable' } },
  );

  await page.goto('/student/practice/attempt?sessionId=session-2');
  const choice = page.getByRole('radio', { name: 'Carbon dioxide' });
  await choice.check();
  await page.getByRole('button', { name: 'Submit quiz' }).click();
  await expect(page.getByText('Your answers are still on this page.')).toBeVisible();
  await expect(choice).toBeChecked();

  online = true;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'You scored 1 out of 1' })).toBeVisible();
});

test('a failed generation is explained on the page', async ({ page, api }) => {
  api.on('POST /generate/questions', () => ({ status: 503, body: { success: false, error: 'The AI service is busy' } }));

  await page.goto('/student/practice/generate?topic=Atoms&subject=Chemistry');
  await expect(page.getByLabel('Topic', { exact: true })).toHaveValue('Atoms');
  await page.getByRole('button', { name: 'Generate with AI' }).click();

  await expect(page.getByText('The AI service is busy').first()).toBeVisible();
  await expect(page).toHaveURL(/\/student\/practice\/generate/);
  expect(api.sent('POST /generate/session')).toHaveLength(0);
});
