import { EventEmitter } from 'events';

interface MemoryRedisClient {
  status: string;
  duplicate(): MemoryRedisClient;
}

/** The Redis commands this code base uses, shared by every client made from the same call. */
export function createMemoryRedisClass(): new (...args: unknown[]) => MemoryRedisClient {
  const values = new Map<string, { value: string; expiresAt: number }>();
  const channels = new EventEmitter().setMaxListeners(0);

  const read = (key: string): string | null => {
    const entry = values.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) { values.delete(key); return null; }
    return entry.value;
  };
  const ttlOf = (key: string) => values.get(key)?.expiresAt ?? Infinity;

  return class MemoryRedis extends EventEmitter {
    status = 'ready';
    private unsubscribe: Array<() => void> = [];

    constructor(..._connection: unknown[]) { super(); }

    duplicate() { return new MemoryRedis(); }
    async ping() { return 'PONG'; }
    async get(key: string) { return read(key); }
    async set(key: string, value: string, ...args: (string | number)[]) {
      const flags = args.map((a) => String(a).toUpperCase());
      if (flags.includes('NX') && read(key) !== null) return null;
      const ms = flags.includes('PX') ? Number(args[flags.indexOf('PX') + 1]) : flags.includes('EX') ? Number(args[flags.indexOf('EX') + 1]) * 1000 : Infinity;
      values.set(key, { value: String(value), expiresAt: Date.now() + ms });
      return 'OK';
    }
    async getset(key: string, value: string) { const old = read(key); await this.set(key, value); return old; }
    async del(...keys: (string | string[])[]) { return keys.flat().filter((key) => values.delete(key)).length; }
    async incr(key: string) { const next = Number(read(key) ?? 0) + 1; values.set(key, { value: String(next), expiresAt: ttlOf(key) }); return next; }
    async decr(key: string) { const next = Number(read(key) ?? 0) - 1; values.set(key, { value: String(next), expiresAt: ttlOf(key) }); return next; }
    async scan() { return ['0', []]; }
    async publish(channel: string, message: string) { setImmediate(() => channels.emit(channel, message)); return 1; }
    async subscribe(channel: string) {
      const listener = (message: string) => this.emit('message', channel, message);
      channels.on(channel, listener);
      this.unsubscribe.push(() => channels.off(channel, listener));
      return 1;
    }
    /** The Lua scripts in use, recognised by what they do. */
    async eval(script: string, _keys: number, key: string, ...args: string[]): Promise<unknown> {
      const text = script.toLowerCase();
      if (text.includes('pexpire", keys[1], argv[2]')) return read(key) === args[0] ? 1 : 0;
      if (text.includes('"get", keys[1]) == argv[1]')) return read(key) === args[0] ? this.del(key) : 0;
      if (text.includes('incr')) {
        const limited = text.includes('current');
        if (limited && Number(read(key) ?? 0) >= Number(args[0])) return [0, Number(read(key))];
        const count = await this.incr(key);
        return limited ? [1, count] : [count, Number(args[0])];
      }
      throw new Error(`memory-redis: unknown script ${script.slice(0, 80)}`);
    }
    async quit() { this.disconnect(); return 'OK'; }
    disconnect() { this.unsubscribe.splice(0).forEach((off) => off()); this.status = 'end'; }
  };
}
