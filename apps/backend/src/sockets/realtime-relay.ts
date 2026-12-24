import { randomUUID } from 'crypto';
import type { Redis } from 'ioredis';
import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';

/**
 * Paper generation runs in the worker process, but browsers are connected to the web
 * process. Room events are published on Redis so every process with sockets delivers them.
 */
const CHANNEL = 'vidyaai:realtime';
const processId = randomUUID();

export interface RoomEvent {
  room: string;
  event: string;
  payload: unknown;
}

export function publishRoomEvent(message: RoomEvent): void {
  getRedisClient()
    .publish(CHANNEL, JSON.stringify({ ...message, from: processId }))
    .catch((err) => logger.warn({ err, event: message.event }, '[REALTIME] Could not relay event'));
}

/** Delivers events from other processes. This process has already delivered its own. */
export function handleRelayedMessage(raw: string, deliver: (message: RoomEvent) => void): void {
  try {
    const { from, room, event, payload } = JSON.parse(raw) as RoomEvent & { from?: string };
    if (from === processId || typeof room !== 'string' || typeof event !== 'string') return;
    deliver({ room, event, payload });
  } catch (err) {
    logger.warn({ err }, '[REALTIME] Ignored a malformed relayed event');
  }
}

let subscriber: Redis | null = null;

export function startRealtimeRelay(deliver: (message: RoomEvent) => void): void {
  if (subscriber) return;
  // A subscribed connection cannot run other commands, so it needs its own client.
  // It subscribes only once, so that request must wait for Redis instead of giving up after a few retries.
  subscriber = getRedisClient().duplicate({ maxRetriesPerRequest: null });
  subscriber.on('error', (err: Error) => logger.warn(`[REALTIME] Subscriber error: ${err.message}`));
  subscriber.on('message', (_channel: string, raw: string) => handleRelayedMessage(raw, deliver));
  subscriber.subscribe(CHANNEL).catch((err) => logger.warn({ err }, '[REALTIME] Could not subscribe'));
}

export async function stopRealtimeRelay(): Promise<void> {
  subscriber?.disconnect();
  subscriber = null;
}
