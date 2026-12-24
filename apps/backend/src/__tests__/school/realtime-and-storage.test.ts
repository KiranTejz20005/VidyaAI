import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  publish: vi.fn(async (_c: string, _m: string) => 1),
  duplicate: vi.fn((_options?: object) => ({ on: vi.fn(), subscribe: vi.fn(async () => 1), disconnect: vi.fn() })),
  dir: '',
}));
vi.mock('../../config/redis', () => ({ getRedisClient: () => ({ publish: m.publish, duplicate: m.duplicate }) }));
vi.mock('../../config/env', async (load) => {
  const mod = await load<typeof import('../../config/env')>();
  m.dir = path.join(os.tmpdir(), `vidya-store-${process.pid}`);
  return { ...mod, env: { ...mod.env, UPLOAD_DIR: m.dir, OPENAI_API_KEY: '' } };
});
vi.mock('../../config/prisma', () => ({ default: {} }));

import { ingestDocument } from '../../services/rag.service';
import { LocalStorageAdapter } from '../../services/storage/local-storage';
import { emitToAssignment } from '../../sockets/socket.server';
import { handleRelayedMessage, publishRoomEvent, startRealtimeRelay, stopRealtimeRelay } from '../../sockets/realtime-relay';

afterAll(() => fs.rm(m.dir, { recursive: true, force: true }));
beforeEach(() => vi.clearAllMocks());

describe('live progress between the worker and the web server', () => {
  it('a process without browsers still publishes the event', () => {
    emitToAssignment('a1', 'generation:progress', { assignmentId: 'a1', progress: 40 } as any);
    expect(JSON.parse(m.publish.mock.calls[0][1])).toMatchObject({ room: 'assignment:a1', event: 'generation:progress', payload: { progress: 40 } });
  });

  it('events from another process are delivered once; its own are not delivered twice', () => {
    const deliver = vi.fn();
    handleRelayedMessage(JSON.stringify({ room: 'assignment:a1', event: 'e', payload: 1, from: 'worker' }), deliver);
    expect(deliver).toHaveBeenCalledWith({ room: 'assignment:a1', event: 'e', payload: 1 });
    publishRoomEvent({ room: 'r', event: 'e', payload: 1 });
    handleRelayedMessage(m.publish.mock.calls[0][1], deliver);
    handleRelayedMessage('not json', deliver);
    expect(deliver).toHaveBeenCalledTimes(1);
  });
});

describe('the relay subscription', () => {
  it('waits for Redis however long it takes to come up', async () => {
    startRealtimeRelay(vi.fn());
    expect(m.duplicate).toHaveBeenCalledWith({ maxRetriesPerRequest: null });
    await stopRealtimeRelay();
  });
});

describe('local storage', () => {
  it('finds files written before the location was fixed, and refuses to leave its folder', async () => {
    const store = new LocalStorageAdapter();
    await fs.mkdir(path.join(m.dir, 'pdfs', 'org'), { recursive: true });
    await fs.writeFile(path.join(m.dir, 'pdfs', 'org', 'old.pdf'), 'old');
    await store.save('org/new.pdf', Buffer.from('new'), 'application/pdf');
    expect((await store.get('org/old.pdf'))?.toString()).toBe('old');
    expect((await store.get('org/new.pdf'))?.toString()).toBe('new');
    expect(await store.exists('org/none.pdf')).toBe(false);
    expect(await store.get('../../secret')).toBeNull();
    await expect(store.save('../../secret', Buffer.from('x'), 'text/plain')).rejects.toThrow();
    await store.delete('org/old.pdf');
    expect(await store.exists('org/old.pdf')).toBe(false);
  });
});

describe('knowledge indexing', () => {
  it('fails with the reason instead of reporting success when no embedding key is set', async () => {
    await expect(ingestDocument('storage:x', 'text/plain', 'org', 'x.txt')).rejects.toThrow(/OPENAI_API_KEY/);
  });
});
