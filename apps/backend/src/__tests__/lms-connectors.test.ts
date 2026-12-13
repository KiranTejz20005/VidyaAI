import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { upsert } = vi.hoisted(() => ({ upsert: vi.fn().mockResolvedValue({}) }));
vi.mock('../config/prisma', () => ({ default: { course: { upsert }, knowledgeDocument: { create: vi.fn() } } }));
vi.mock('../queues/ingestion.queue', () => ({ ingestionQueue: { add: vi.fn() } }));
vi.mock('../config/env', () => ({ env: { UPLOAD_DIR: './uploads' } }));

import { CanvasConnector } from '../services/integrations/canvas.connector';
import { GoogleWorkspaceConnector } from '../services/integrations/google-workspace.connector';
import { assertPublicHttpsOrigin } from '../services/integrations/http';

const json = (body: unknown, link?: string) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...(link ? { link } : {}) } });

describe('integration base URL validation', () => {
  it.each(['http://school.instructure.com', 'https://localhost', 'https://10.0.0.5', 'https://169.254.169.254', 'https://u:p@x.com', 'not a url'])(
    'rejects %s', (u) => expect(() => assertPublicHttpsOrigin(u)).toThrow());
  it('accepts a public https origin', () => expect(assertPublicHttpsOrigin('https://school.instructure.com/x').origin).toBe('https://school.instructure.com'));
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

  it('Canvas refuses to follow a next link to another host', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json([], '<https://evil.example/steal>; rel="next"'));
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
