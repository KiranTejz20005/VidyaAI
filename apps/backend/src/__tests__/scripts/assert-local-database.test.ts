import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertLocalDatabase } from '../../../prisma/assert-local-database';

describe('assertLocalDatabase', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALLOW_REMOTE_SEED', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(['localhost', '127.0.0.1', 'postgres'])('allows the local host %s', (host) => {
    expect(() => assertLocalDatabase(`postgresql://u:p@${host}:5432/db`)).not.toThrow();
  });

  it('refuses a hosted database', () => {
    expect(() => assertLocalDatabase('postgresql://u:p@x.pooler.supabase.com:6543/postgres')).toThrow(/Refusing to seed/);
  });

  it('refuses in production even when the host looks local', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => assertLocalDatabase('postgresql://u:p@localhost:5432/db')).toThrow(/Refusing to seed/);
  });

  it('does not leak credentials in the error', () => {
    expect(() => assertLocalDatabase('postgresql://u:s3cret@db.example.com/x')).toThrow(
      expect.not.objectContaining({ message: expect.stringContaining('s3cret') }),
    );
  });

  it('honours the explicit override', () => {
    vi.stubEnv('ALLOW_REMOTE_SEED', 'true');
    expect(() => assertLocalDatabase('postgresql://u:p@db.example.com:5432/x')).not.toThrow();
  });
});
