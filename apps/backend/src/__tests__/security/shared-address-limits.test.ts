import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const m = vi.hoisted(() => ({ loginStatus: 200 }));

// No Redis: the limiter's per-process counters take over, which follow the same rules.
vi.mock('../../config/redis', () => ({ getRedisClient: () => { throw new Error('no redis'); } }));
vi.mock('../../utils/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock('../../api/auth/controller', async (original) => {
  const real = await original<Record<string, unknown>>();
  const reply = (_req: express.Request, res: express.Response) => { res.status(200).json({ success: true }); };
  return {
    ...Object.fromEntries(Object.keys(real).map((name) => [name, reply])),
    login: (_req: express.Request, res: express.Response) => { res.status(m.loginStatus).json({}); },
  };
});

import * as auth from '../../api/auth/routes';

const router = Object.values(auth).find((value) => typeof value === 'function') as express.Router;
const app = express().use(express.json()).use(router);
const login = () => request(app).post('/login').send({ email: 'pupil@school.test', password: 'Passw0rd!' });

beforeEach(() => { m.loginStatus = 200; });

describe('limits per internet address, which a whole school shares', () => {
  it('lets a year group sign in and load pages in the same minute', async () => {
    for (let pupil = 0; pupil < 120; pupil += 1) {
      expect((await login()).status).toBe(200);
      expect((await request(app).post('/refresh').send({})).status).toBe(200);
    }
  });

  it('still stops an address that keeps failing to log in', async () => {
    m.loginStatus = 401;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 101; attempt += 1) statuses.push((await login()).status);
    expect(statuses.slice(0, 100).every((status) => status === 401)).toBe(true);
    expect(statuses[100]).toBe(429);
  });
});
