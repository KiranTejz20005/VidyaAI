/**
 * The seed scripts create accounts whose passwords are published in this
 * repository. Running one against a hosted database hands out admin access, so
 * they refuse to run anywhere but a local database unless explicitly overridden.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'postgres']);

function assertLocalDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL environment variable is required.');
  if (process.env.ALLOW_REMOTE_SEED === 'true') return;
  const { hostname } = new URL(connectionString);
  if (process.env.NODE_ENV === 'production' || !LOCAL_HOSTS.has(hostname)) {
    throw new Error(
      `Refusing to seed known-password accounts into "${hostname}". ` +
        'Point DATABASE_URL at a local database, or set ALLOW_REMOTE_SEED=true if you really mean it.',
    );
  }
}

module.exports = { assertLocalDatabase };
