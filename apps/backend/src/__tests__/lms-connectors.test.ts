import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { upsert, resolved } = vi.hoisted(() => ({
  upsert: vi.fn().mockResolvedValue({}),
  resolved: {} as Record<string, string>,
}));
vi.mock('node:dns/promises', () => ({ lookup: vi.fn(async (host: string) => [{ address: resolved[host] ?? '93.184.216.34', family: 4 }]) }));
vi.mock('../config/prisma', () => ({ default: { course: { upsert }, knowledgeDocument: { create: vi.fn() } } }));
vi.mock('../queues/ingestion.queue', () => ({ ingestionQueue: { add: vi.fn() } }));
vi.mock('../config/env', () => ({ env: { UPLOAD_DIR: './uploads' } }));

import { CanvasConnector } from '../services/integrations/canvas.connector';
import { GoogleWorkspaceConnector } from '../services/integrations/google-workspace.connector';
import { assertPublicHttpsOrigin, fetchPublic, isPublicAddress } from '../services/integrations/http';

const json = (body: unknown, link?: string) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...(link ? { link } : {}) } });

describe('integration base URL validation', () => {
  it.each(['http://school.instructure.com', 'https://localhost', 'https://10.0.0.5', 'https://169.254.169.254', 'https://u:p@x.com', 'not a url',
    'https://[::1]', 'https://[::ffff:127.0.0.1]', 'https://[fd00::1]', 'https://0x7f.1', 'https://2130706433', 'https://localhost.', 'https://db.internal'])(
    'rejects %s', (u) => expect(() => assertPublicHttpsOrigin(u)).toThrow());
  it('accepts a public https origin', () => expect(assertPublicHttpsOrigin('https://school.instructure.com/x').origin).toBe('https://school.instructure.com'));
});

describe('requests to an integration host', () => {
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const host of Object.keys(resolved)) delete resolved[host];
  });

  it('tells public addresses from internal ones', () => {
    expect(['8.8.8.8', '2606:4700::1111'].every(isPublicAddress)).toBe(true);
    expect(['10.1.2.3', '100.64.0.1', '169.254.169.254', '::1', 'fe80::1', '::ffff:10.0.0.1', 'nonsense'].some(isPublicAddress)).toBe(false);
  });

  it('does not contact a public name that resolves to a private address', async () => {
    resolved['rebind.example.com'] = '10.0.0.8';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchPublic('https://rebind.example.com/', { timeoutMs: 1000 })).rejects.toThrow(/public https/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['https://169.254.169.254/latest/meta-data', 'http://school.instructure.com/', 'https://inside.example.com/'])(
    'does not follow a redirect to %s', async (target) => {
      resolved['inside.example.com'] = '192.168.1.4';
      const fetchMock = vi.fn().mockResolvedValue(redirect(target));
      vi.stubGlobal('fetch', fetchMock);
      await expect(fetchPublic('https://school.instructure.com/', { timeoutMs: 1000 })).rejects.toThrow(/public https/);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

  it('keeps the access token away from the host a redirect leads to', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(redirect('https://cdn.example.com/f')).mockResolvedValueOnce(json({}));
    vi.stubGlobal('fetch', fetchMock);
    await fetchPublic('https://school.instructure.com/', { token: 't', timeoutMs: 1000 });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer t');
    expect(fetchMock.mock.calls[1][1].headers).not.toHaveProperty('Authorization');
  });

  it('gives up on a redirect loop', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => redirect('https://school.instructure.com/')));
    await expect(fetchPublic('https://school.instructure.com/', { timeoutMs: 1000 })).rejects.toThrow(/too many times/);
  });
});

describe('connectors', () => {
  beforeEach(() => upsert.mockClear());
  afterEach(() => vi.unstubAllGlobals());

  it('Canvas syncs courses across pages and skips ones without a code', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json([{ id: 1, name: 'Algebra', course_code: 'MA101' }, { id: 2, name: 'No code' }],
        '<https://school.instructure.com/api/v1/courses?page=2>; rel="next"'))
      .mockResolvedValueOnce(json([{ id: 3, name: 'Physics', course_code: 'PH101' }]));
    vi.stubGlobal('fetch', fetchMock);
    const c = new CanvasConnector('org1', { clientId: 'x', baseUrl: 'https://school.instructure.com', accessToken: 't' });
    const r = await c.syncEntities();
    expect(r.recordsProcessed).toBe(2);
    expect(r.success).toBe(false);
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[0][0].where.code_organizationId).toEqual({ code: 'MA101', organizationId: 'org1' });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer t');
  });

  it.each(['https://evil.example/steal', 'https://school.instructure.com.evil.example/steal'])('Canvas refuses to follow a next link to %s', async (next) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json([], `<${next}>; rel="next"`));
    vi.stubGlobal('fetch', fetchMock);
    await new CanvasConnector('org1', { clientId: 'x', baseUrl: 'https://school.instructure.com', accessToken: 't' }).syncEntities();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('Google Classroom syncs active courses with pagination', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ courses: [{ id: 'a1', name: 'Chem' }], nextPageToken: 'n' }))
      .mockResolvedValueOnce(json({ courses: [{ id: 'b2', name: 'Bio', section: 'A' }] })));
    const r = await new GoogleWorkspaceConnector('org1', { clientId: 'x', accessToken: 't' }).syncEntities();
    expect(r).toMatchObject({ success: true, recordsProcessed: 2 });
    expect(upsert.mock.calls[1][0].create.code).toBe('GC-b2');
  });

  it('requires a token', async () => {
    await expect(new GoogleWorkspaceConnector('o', { clientId: 'x' }).connect()).rejects.toThrow(/access token/);
  });
});
