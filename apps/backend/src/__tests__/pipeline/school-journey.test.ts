import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * One exam from start to finish through the real routes, worker, sockets and file storage:
 * the teacher asks for a paper, the AI writes it, an administrator approves it, a student sits it,
 * the AI marks it, the teacher publishes, the student sees the result.
 * Only the database, Redis, the job queue and the AI provider are replaced, all in this process.
 */
const world = vi.hoisted(() => {
  process.env.NVIDIA_API_KEY = 'fake-nvidia-key';
  process.env.GROQ_API_KEY = 'fake-groq-key';
  return {
    aiUrl: '',
    uploads: '',
    jobs: [] as any[],
    processors: new Map<string, (job: any) => Promise<unknown>>(),
  };
});

vi.mock('../../config/prisma', async () => ({ default: (await import('../support/memory-prisma')).createMemoryPrisma() }));

vi.mock('ioredis', async () => {
  const Redis = (await import('../support/memory-redis')).createMemoryRedisClass();
  return { Redis, default: Redis };
});

vi.mock('bullmq', () => {
  class Queue {
    constructor(private name: string, private options: any = {}) {}
    async add(name: string, data: unknown, options: any = {}) {
      const job = { queue: this.name, id: options.jobId ?? `${world.jobs.length + 1}`, name, data: JSON.parse(JSON.stringify(data)), opts: { ...this.options.defaultJobOptions, ...options } };
      world.jobs.push(job);
      return job;
    }
    async getWaitingCount() { return world.jobs.length; }
    async getJob() { return null; }
    on() { return this; }
    async close() {}
  }
  class Worker {
    constructor(name: string, processor: any) { world.processors.set(name, processor); }
    on() { return this; }
    async close() {}
  }
  class QueueEvents { on() { return this; } async close() {} }
  class UnrecoverableError extends Error {}
  return { Queue, Worker, QueueEvents, UnrecoverableError };
});

vi.mock('openai', async (load) => {
  const real = await load<typeof import('openai')>();
  class LocalOpenAI extends real.default {
    constructor(options: any = {}) {
      super({ ...options, apiKey: 'fake', fetch: (url: any, init: any) => fetch(String(url).replace(/^https:\/\/[^/]+/, world.aiUrl), init) });
    }
  }
  return { ...real, default: LocalOpenAI, OpenAI: LocalOpenAI };
});

import { FakeAi } from '../support/fake-ai';

const ai = new FakeAi();
const PASSWORD = 'Correct-Horse-9!';
let prisma: any;
let http: Server;
let io: import('socket.io').Server;
let socket: Socket;
const events: { name: string; data: any }[] = [];
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

const as = (who: string) => {
  const send = (method: 'get' | 'post' | 'put') => (url: string, body?: object) => {
    const call = request(http)[method](`/api/v1${url}`).set('Authorization', `Bearer ${tokens[who]}`);
    return body ? call.send(body) : call;
  };
  return { get: send('get'), post: send('post'), put: send('put') };
};

/** What BullMQ does: runs waiting jobs, again after a failure while attempts are left. */
async function runQueue(name: string): Promise<void> {
  const waiting = world.jobs.filter((job) => job.queue === name);
  world.jobs = world.jobs.filter((job) => job.queue !== name);
  for (const job of waiting) {
    for (let attemptsMade = 0; attemptsMade < (job.opts.attempts ?? 1); attemptsMade += 1) {
      try {
        await world.processors.get(name)!({ ...job, attemptsMade, updateProgress: async () => undefined });
        break;
      } catch { /* the next attempt follows */ }
    }
  }
}

const until = (check: () => unknown) => vi.waitFor(() => { if (!check()) throw new Error('still waiting'); }, { timeout: 5_000, interval: 10 });

async function createPaper(who: string, title: string) {
  const created = await as(who).post('/assignments', {
    title, subject: 'Science', dueDate: new Date(Date.now() + 86_400_000).toISOString(), duration: 45, totalMarks: 9, classId: ids.class,
    questionConfig: { types: ['mcq', 'short-answer'], count: 5, difficulty: { easy: 40, medium: 40, hard: 20 } },
    typeBreakdown: JSON.stringify([
      { type: 'mcq', count: 3, marksPerQuestion: 1 },
      { type: 'short-answer', count: 2, marksPerQuestion: 3 },
    ]),
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id: string = created.body.data.assignment.id;
  await until(() => world.jobs.some((job) => job.queue === 'generation' && job.data.assignmentId === id));
  return id;
}

async function watch(assignmentId: string) {
  socket.emit('subscribe:assignment', { assignmentId });
  await until(() => io.sockets.adapter.rooms.has(`assignment:${assignmentId}`));
}

const eventsFor = (id: string, name: string) => events.filter((e) => e.name === name && e.data.assignmentId === id).map((e) => e.data);

beforeAll(async () => {
  world.uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'vidya-journey-'));
  process.env.UPLOAD_DIR = `./${path.relative(process.cwd(), world.uploads).replace(/\\/g, '/')}`;
  await ai.start();
  world.aiUrl = ai.url;

  // The worker is a separate process in production, so it gets its own copy of every module.
  await (await import('../../workers/aiGeneration.worker')).createAiGenerationWorker();
  (await import('../../workers/assessment.worker')).createAssessmentWorker();
  vi.resetModules();

  prisma = (await import('../../config/prisma')).default;
  const { hashPassword } = await import('../../services/auth.service');
  const passwordHash = await hashPassword(PASSWORD);
  const school = await prisma.organization.create({ data: { name: 'Hill School', code: 'HILL' } });
  const other = await prisma.organization.create({ data: { name: 'Lake School', code: 'LAKE' } });
  const people: [string, string, string][] = [
    ['admin', 'ADMIN', school.id], ['teacher', 'TEACHER', school.id], ['asha', 'STUDENT', school.id],
    ['ben', 'STUDENT', school.id], ['meera', 'TEACHER', school.id], ['omar', 'TEACHER', school.id], ['outsider', 'TEACHER', other.id],
  ];
  for (const [name, role, organizationId] of people) {
    const user = await prisma.user.create({ data: { email: `${name}@example.com`, firstName: name, lastName: 'Test', role, organizationId, passwordHash, emailVerified: true } });
    ids[name] = user.id;
  }
  const schoolClass = await prisma.class.create({ data: { grade: '8', section: 'A', academicYear: '2026', organizationId: school.id, facultyId: ids.teacher } });
  ids.class = schoolClass.id;
  await prisma.classStudent.create({ data: { classId: schoolClass.id, name: 'Asha', rollNo: '1', email: 'Asha@Example.com' } });

  const app = express();
  app.use(express.json());
  app.use('/api', (await import('../../routes/index')).default);
  app.use((await import('../../middlewares/error.middleware')).errorMiddleware);
  http = createServer(app);
  io = (await import('../../sockets/socket.server')).initializeSocketServer(http) as any;
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));

  for (const [name] of people) {
    const login = await request(http).post('/api/v1/auth/login').send({ email: `${name}@example.com`, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    tokens[name] = login.body.data.accessToken;
  }
  socket = connect(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, { auth: { token: tokens.teacher }, transports: ['websocket'] });
  socket.onAny((name, data) => events.push({ name, data }));
  await until(() => socket.connected);
}, 120_000);

afterAll(async () => {
  socket?.disconnect();
  await (await import('../../sockets/realtime-relay')).stopRealtimeRelay();
  await new Promise((resolve) => (io ? io.close(resolve) : resolve(undefined)));
  await ai.stop();
  fs.rmSync(world.uploads, { recursive: true, force: true });
});

describe('one exam, from request to result', () => {
  let id: string;
  let submissionId: string;

  it('writes the paper the teacher asked for and reports progress live', async () => {
    id = await createPaper('teacher', 'Photosynthesis test');
    await watch(id);
    await runQueue('generation');
    await until(() => eventsFor(id, 'generation:completed').length);

    const progress = eventsFor(id, 'generation:progress').map((e) => e.progress);
    expect(progress.length).toBeGreaterThan(4);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(eventsFor(id, 'generation:completed')).toHaveLength(1);
    expect(eventsFor(id, 'generation:completed')[0]).toMatchObject({ partial: false, generatedQuestionCount: 5, generatedMarks: 9 });

    const { assignment } = (await as('teacher').get(`/assignments/${id}`)).body.data;
    expect(assignment.status).toBe('COMPLETED');
    const [paper] = assignment.generatedPapers;
    const questions = paper.sections.flatMap((s: any) => s.questions);
    expect(paper).toMatchObject({ title: 'Photosynthesis test', totalMarks: 9 });
    expect(questions.map((q: any) => [q.type, q.marks])).toEqual([['mcq', 1], ['mcq', 1], ['mcq', 1], ['short-answer', 3], ['short-answer', 3]]);
    expect(new Set(questions.map((q: any) => q.id)).size).toBe(5);
    expect(questions.every((q: any) => q.answer?.text)).toBe(true);
    expect(questions[0].answer.text).toMatch(/^B\. choice B/);
    expect(assignment.generationMeta.sourceWarnings).toEqual([]);
    expect(world.jobs.filter((job) => job.queue === 'pdf')).toHaveLength(1);
  });

  it('keeps the paper from students until an administrator approves it', async () => {
    const visible = async (who: string) => (await as(who).get('/student/assessments')).body.data.some((a: any) => a.id === id);
    expect(await visible('asha')).toBe(false);
    expect((await as('asha').get(`/assignments/${id}`)).status).toBe(403);
    expect((await as('asha').post(`/student/assessments/${id}/start`)).status).toBeGreaterThanOrEqual(400);

    expect((await as('teacher').post(`/assignments/${id}/submit`)).status).toBe(200);
    expect(await visible('asha')).toBe(false);
    expect((await as('teacher').post(`/admin/approvals/${id}/approve`)).status).toBe(403);
    const approved = await as('admin').post(`/admin/approvals/${id}/approve`);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);

    expect(await visible('asha')).toBe(true);
    expect(await visible('ben')).toBe(false);
    expect((await as('ben').get(`/assignments/${id}`)).status).toBe(403);
    expect((await as('outsider').get(`/assignments/${id}`)).status).toBe(404);
  });

  it('lets a student of the class answer once, without ever sending the answer key', async () => {
    const opened = await as('asha').get(`/assignments/${id}`);
    expect(opened.status).toBe(200);
    expect(opened.body.data.assignment.generatedPapers[0].sections[0].questions).toHaveLength(3);
    expect(JSON.stringify(opened.body)).not.toMatch(/Model answer|"answer"/);

    expect((await as('asha').post(`/student/assessments/${id}/start`)).status).toBe(200);
    const answers = { q_1: 'B', q_2: 'C', q_3: 'B', q_4: 'Plants turn light\nQ1: into sugar.' };
    expect((await as('asha').put(`/student/assessments/${id}/draft`, { answers })).status).toBe(200);
    expect((await as('asha').get(`/student/assessments/${id}/draft`)).body.data.answers).toEqual(answers);
    const handedIn = await as('asha').post(`/student/assessments/${id}/submit`, { answers });
    expect(handedIn.status, JSON.stringify(handedIn.body)).toBe(201);
    submissionId = handedIn.body.data.id;

    expect((await as('asha').post(`/student/assessments/${id}/submit`, { answers: { q_2: 'B' } })).status).toBe(409);
    expect((await as('asha').put(`/student/assessments/${id}/draft`, { answers: { q_2: 'B' } })).status).toBe(409);
    expect((await as('ben').post(`/student/assessments/${id}/submit`, { answers })).status).toBeGreaterThanOrEqual(400);
  });

  it('marks each answer against its own question and the generated key', async () => {
    expect((await as('asha').post(`/grading/submissions/${submissionId}/evaluate`)).status).toBe(403);
    expect((await as('outsider').post(`/grading/submissions/${submissionId}/evaluate`)).status).toBeGreaterThanOrEqual(403);
    const marked = await as('teacher').post(`/grading/submissions/${submissionId}/evaluate`);
    expect(marked.status, JSON.stringify(marked.body)).toBe(200);

    const prompt = ai.prompts.at(-1)!;
    expect(prompt).toMatch(/Q1 \(1 marks\): Generated mcq question .*\n\s+A\. choice A/);
    expect(prompt).toMatch(/Q1 \(1 marks\): B\. choice B/);
    expect(prompt).toContain('Q4: Plants turn light');
    expect(prompt).toContain('Q5: (no answer)');

    // 1 right, 1 wrong, 1 right, 2 of 3 from the AI, 1 blank: 1 + 0 + 1 + 2 + 0.
    expect(marked.body.data).toMatchObject({ score: 4, totalMarks: 9 });
    expect(marked.body.data.criteriaGrades.map((g: any) => [g.score, g.maxScore])).toEqual([[1, 1], [0, 1], [1, 1], [2, 3], [0, 3]]);
  });

  it('shows the student nothing until the teacher approves and publishes', async () => {
    const hidden = async () => {
      expect((await as('asha').get('/student/results')).body.data).toMatchObject([{ score: null, status: 'UNDER_REVIEW' }]);
      expect((await as('asha').get(`/student/results/${submissionId}`)).status).toBe(404);
      expect((await as('asha').get(`/grading/submissions/${submissionId}/evaluation`)).status).toBe(404);
      expect((await as('asha').get('/grading/review/my-results')).body.data).toEqual([]);
    };
    await hidden();
    const early = await as('teacher').post(`/grading/review/assessments/${id}/publish`, {});
    expect(early.body.data).toMatchObject({ published: [], blocked: [{ submissionId, reason: 'NOT_APPROVED' }] });

    const queue = await as('teacher').get(`/grading/review/assessments/${id}/queue`);
    expect(queue.body.data).toMatchObject([{ submissionId, score: 4, flaggedReasons: [] }]);
    const corrected = await as('teacher').get(`/grading/submissions/${submissionId}/evaluation`);
    expect(corrected.status).toBe(200);
    const edit = await request(http).patch(`/api/v1/grading/review/submissions/${submissionId}/criteria`).set('Authorization', `Bearer ${tokens.teacher}`)
      .send({ expectedVersion: queue.body.data[0].version, criteria: [{ criterionId: 'question-4', score: 3, comment: 'Clear.' }], reason: 'Full marks' });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    expect((await as('teacher').post(`/grading/review/submissions/${submissionId}/approve`, {})).status).toBe(200);
    await hidden();

    const published = await as('teacher').post(`/grading/review/assessments/${id}/publish`, {});
    expect(published.body.data.published).toEqual([submissionId]);
    expect((await as('asha').get('/student/results')).body.data).toMatchObject([{ score: 5, totalMarks: 9, status: 'RESULT_PUBLISHED' }]);
    expect((await as('asha').get(`/grading/review/my-results/${submissionId}`)).body.data).toMatchObject({ score: 5, totalMarks: 9 });
    expect((await as('ben').get(`/student/results/${submissionId}`)).status).toBe(404);
    expect(await prisma.notification.count({ where: { userId: ids.asha, type: 'GRADE_PUBLISHED' } })).toBe(1);
  });
});

describe('a new student', () => {
  it('gets an account, attends, practises and follows a study plan', async () => {
    // Account: the temporary password works only until a new one is chosen.
    expect((await as('teacher').post('/admin/users', { email: 'new@example.com', firstName: 'Nila', lastName: 'Rao', role: 'STUDENT' })).status).toBe(403);
    const made = await as('admin').post('/admin/users', { email: 'new@example.com', firstName: 'Nila', lastName: 'Rao', role: 'STUDENT' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const nila: string = made.body.data.id;
    const login = async (password: string) => {
      const res = await request(http).post('/api/v1/auth/login').send({ email: 'new@example.com', password });
      if (res.status === 200) tokens.nila = res.body.data.accessToken;
      return res.status;
    };
    expect(await login(made.body.data.tempPassword)).toBe(200);
    expect((await as('nila').get('/student/assessments')).status).toBe(403);
    expect((await as('nila').put('/auth/me/password', { newPassword: 'Fresh-Start-42!' })).status).toBe(200);
    expect(await login(made.body.data.tempPassword)).toBe(401);
    expect(await login('Fresh-Start-42!')).toBe(200);
    expect((await as('nila').get('/student/assessments')).status).toBe(200);

    // Attendance: kept per class and subject, and corrected rather than doubled.
    await prisma.classStudent.create({ data: { classId: ids.class, name: 'Nila', rollNo: '2', email: 'new@example.com' } });
    const date = new Date().toISOString().slice(0, 10);
    const take = (subject: string, status: string) =>
      as('teacher').post('/teacher/attendance', { classId: ids.class, date, subject, records: [{ studentId: nila, status }] });
    expect((await take('Science', 'ABSENT')).status).toBe(200);
    expect((await take('Science', 'PRESENT')).status).toBe(200);
    expect((await take('Maths', 'ABSENT')).status).toBe(200);
    expect((await as('outsider').post('/teacher/attendance', { classId: ids.class, date, subject: 'Science', records: [{ studentId: nila, status: 'ABSENT' }] })).status).toBe(404);
    const register = await as('teacher').get(`/teacher/attendance?classId=${ids.class}&date=${date}&subject=Science`);
    expect(register.body.data.students.map((s: any) => s.id)).toEqual([ids.asha, nila]);
    const [year, month] = date.split('-').map(Number);
    const mine = (await as('nila').get(`/attendance/student?month=${month - 1}&year=${year}`)).body.data;
    expect(mine.records.map((r: any) => [r.subject, r.status]).sort()).toEqual([['Maths', 'ABSENT'], ['Science', 'PRESENT']]);
    expect(mine.stats.percentage).toBe(50);

    // Practice: the server marks it, and the result reaches the mastery page of a student no group was made for.
    const quiz = await as('nila').post('/generate/questions', { topic: 'Photosynthesis', subject: 'Science', difficulty: 'EASY', bloomLevel: 'APPLY', count: 2 });
    expect(quiz.status, JSON.stringify(quiz.body)).toBe(200);
    expect(quiz.body.data.map((q: any) => q.answer)).toEqual(['B', 'B']);
    const session = await as('nila').post('/generate/session', { topic: 'Photosynthesis', subject: 'Science', difficulty: 'EASY', timeLimitSeconds: 120, timeTakenSeconds: 0, attempts: {}, questions: quiz.body.data });
    const done = await as('nila').put(`/generate/session/${session.body.data.id}`, { timeTakenSeconds: 30, attempts: { 0: 'B', 1: 'C' }, score: 2 });
    expect(done.body.data.score).toBe(1);
    expect((await as('asha').get(`/generate/session/${session.body.data.id}`)).status).toBe(404);
    expect((await as('nila').get(`/learning/students/${nila}/profile`)).body.data).toMatchObject({ overallMasteryScore: 50, weakConcepts: ['Photosynthesis'] });

    // Study plan: built from the weak topic, with ticks that follow the account.
    const planned = await as('nila').post(`/learning/study-plans/${nila}/generate`);
    expect(planned.status, JSON.stringify(planned.body)).toBe(200);
    const plan = (await as('nila').get(`/learning/students/${nila}/study-plan`)).body.data;
    expect(plan.dailyPlan.map((t: any) => t.subject)).toEqual(['Photosynthesis', 'Leaves']);
    const studyPlanDone = { planId: plan.id, done: ['Leaves'] };
    expect((await as('nila').put('/auth/me/preferences', { preferences: { studyPlanDone } })).status).toBe(200);
    expect((await as('nila').get('/auth/me')).body.data.preferences.studyPlanDone).toEqual(studyPlanDone);
    expect((await as('asha').get(`/learning/students/${nila}/study-plan`)).status).toBe(403);
    expect((await as('outsider').get(`/learning/students/${nila}/study-plan`)).status).toBe(404);
    expect((await as('teacher').get(`/learning/students/${nila}/profile`)).body.data.overallMasteryScore).toBe(50);
  });

  it('creates one learning record even when two requests arrive together', async () => {
    const both = await Promise.all([1, 2].map(() => as('ben').post(`/learning/study-plans/${ids.ben}/generate`)));
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await prisma.student.count({ where: { email: 'ben@example.com' } })).toBe(1);
  });
});

describe('when the AI provider is down', () => {
  it('says so once, keeps the assignment, and lets the teacher try again', async () => {
    ai.down = true;
    // Another teacher, because one teacher may start a paper only every two minutes.
    const id = await createPaper('meera', 'Gravity test');
    await watch(id);
    await runQueue('generation');
    await until(() => eventsFor(id, 'generation:failed').length);
    expect(eventsFor(id, 'generation:failed')).toHaveLength(1);
    expect(eventsFor(id, 'generation:failed')[0].error).not.toMatch(/overloaded|providers \[/);
    expect(eventsFor(id, 'generation:completed')).toHaveLength(0);
    expect((await as('meera').get(`/assignments/${id}`)).body.data.assignment.status).toBe('FAILED');

    // The outage has paused every provider; a retry must ask them again all the same.
    ai.down = false;
    const retry = await as('meera').post(`/assignments/${id}/generate`);
    expect(retry.status, JSON.stringify(retry.body)).toBe(202);
    await runQueue('generation');
    await until(() => eventsFor(id, 'generation:completed').length);
    expect((await as('meera').get(`/assignments/${id}`)).body.data.assignment.status).toBe('COMPLETED');
  });
});

describe('a lesson', () => {
  const request = { subject: 'Biology', topic: 'Osmosis', duration: 40 };

  it('reaches the students, without the notes meant for the teacher', async () => {
    const made = await as('teacher').post('/copilot/lesson-plan', request);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { id, title, objectives, content } = made.body.data;
    expect({ title, objectives }).toEqual({ title: 'Biology - Osmosis', objectives: 'Explain osmosis\nDraw a cell' });
    // What the AI left out stays empty instead of being filled with stock sentences.
    expect(JSON.parse(content)).toMatchObject({ coreConcepts: ['Water potential'], homework: [], introduction: '', teacherNotes: 'Expect mix-ups with diffusion.' });

    expect((await as('asha').get('/student/lessons')).body.data.map((l: any) => l.id)).toEqual([id]);
    const read = await as('asha').get(`/student/lessons/${id}`);
    expect(read.body.data.objectives).toEqual(['Explain osmosis', 'Draw a cell']);
    expect(JSON.stringify(read.body)).not.toContain('mix-ups');
    expect((await as('asha').post('/copilot/lesson-plan', request)).status).toBe(403);
    expect((await as('outsider').get('/copilot/lesson-plans')).body.data).toEqual([]);
    expect((await as('outsider').put(`/copilot/lesson-plan/${id}`, { title: 'Mine' })).status).toBe(404);
  });

  it('is not made up when the AI is down', async () => {
    const calls: [string, object, string][] = [
      ['/copilot/lesson-plan', request, 'lessonPlan'],
      ['/lessons', { title: 'Osmosis', subject: 'Biology', grade: '8', duration: 'DAILY', objectives: 'Osmosis' }, 'lessonPlan'],
      ['/worksheets', { title: 'Cells', subject: 'Biology', topic: 'Cells', difficulty: 'EASY' }, 'worksheet'],
      ['/notes', { title: 'Cells', subject: 'Biology', topic: 'Cells', type: 'SUMMARY' }, 'generatedNotes'],
      ['/analytics/recommendations', { targetId: ids.asha, type: 'STUDENT' }, 'aIRecommendation'],
      ['/copilot/test-paper', { subject: 'Biology', topic: 'Osmosis' }, 'assignment'],
    ];
    ai.down = true;
    for (const [url, body, table] of calls) {
      const before = await prisma[table].count();
      const res = await as('teacher').post(url, body);
      expect([url, res.status, res.body.error]).toEqual([url, 502, expect.stringContaining('temporarily unavailable')]);
      expect(await prisma[table].count()).toBe(before);
    }
    ai.down = false;
    expect((await as('teacher').post('/worksheets', calls[2][1])).body.data).toMatchObject({ content: 'Label the cell.', answerKey: 'Nucleus.' });
    expect((await as('teacher').post('/notes', calls[3][1])).body.data.content).toBe('Osmosis in short.');
  });

  it('comes with a test paper that still needs approval', async () => {
    const made = await as('teacher').post('/copilot/test-paper', { subject: 'Biology', topic: 'Osmosis', totalMarks: 50 });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { totalMarks, sections, assignment } = made.body.data;
    expect(totalMarks).toBe(7);
    expect(sections[0].questions).toMatchObject([
      { type: 'mcq', marks: 2, options: [{ key: 'A', text: 'Water' }, { key: 'B', text: 'Salt' }], answer: { text: 'A. Water' } },
      { type: 'long-answer', marks: 5 },
    ]);
    const seen = async () => (await as('asha').get('/student/assessments')).body.data.some((a: any) => a.id === assignment.id);
    expect(await seen()).toBe(false);
    expect((await as('teacher').post(`/assignments/${assignment.id}/submit`)).status).toBe(200);
    expect((await as('admin').post(`/admin/approvals/${assignment.id}/approve`)).status).toBe(200);
    expect(await seen()).toBe(true);
  });
});

describe('marking a whole class', () => {
  it('marks every student through the queue and lets the teacher retry after an outage', async () => {
    const id = await createPaper('omar', 'Cells test');
    await runQueue('generation');
    expect((await as('omar').post(`/assignments/${id}/submit`)).status).toBe(200);
    expect((await as('admin').post(`/admin/approvals/${id}/approve`)).status).toBe(200);
    const none = await as('omar').post(`/grading/bulk-evaluate/${id}`, {});
    expect(none.status).toBe(400);
    const submissions: string[] = [];
    for (const [who, last] of [['asha', 'Cells divide.'], ['nila', '']]) {
      expect((await as(who).post(`/student/assessments/${id}/start`)).status).toBe(200);
      const sent = await as(who).post(`/student/assessments/${id}/submit`, { answers: { q_1: 'B', q_2: 'B', q_3: 'A', q_4: 'A cell.', q_5: last } });
      expect(sent.status, JSON.stringify(sent.body)).toBe(201);
      submissions.push(sent.body.data.id);
    }
    expect((await as('asha').post(`/grading/bulk-evaluate/${id}`, {})).status).toBe(403);
    expect((await as('outsider').post(`/grading/bulk-evaluate/${id}`, {})).status).toBeGreaterThanOrEqual(403);

    ai.down = true;
    const started = await as('omar').post(`/grading/bulk-evaluate/${id}`, {});
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    const { jobId } = started.body.data;
    const status = async () => (await as('omar').get(`/grading/bulk-evaluate/${jobId}`)).body.data;
    expect(await status()).toMatchObject({ status: 'queued', total: 2, completed: 0 });
    await runQueue('assessment'); // shares the work out
    await runQueue('assessment'); // marks
    expect(await status()).toMatchObject({ status: 'failed', completed: 0, failed: 2 });
    expect(await prisma.submissionEvaluation.count({ where: { submissionId: { in: submissions } } })).toBe(0);

    ai.down = false;
    for (const submissionId of submissions) {
      const retry = await as('omar').post(`/bulk-assessment/jobs/${jobId}/submissions/${submissionId}/retry`, {});
      expect(retry.status, JSON.stringify(retry.body)).toBeLessThan(300);
    }
    await runQueue('assessment');
    expect(await status()).toMatchObject({ status: 'completed', progress: 100, total: 2, completed: 2, failed: 0 });
    // 1 + 1 + 0 for the choices, then 2 of 3 for each written answer: 2 + 2 + 2 = 6, or 2 + 2 + 0 = 4 with one blank.
    const queue = (await as('omar').get(`/grading/review/assessments/${id}/queue`)).body.data;
    expect(Object.fromEntries(queue.map((row: any) => [row.submissionId, row.score]))).toEqual({ [submissions[0]]: 6, [submissions[1]]: 4 });
    expect((await as('outsider').get(`/grading/bulk-evaluate/${jobId}`)).status).toBe(404);
  });
});
