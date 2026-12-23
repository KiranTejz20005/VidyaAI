/**
 * Resets one user's password. Credentials come from the environment so no
 * password is ever committed or left in shell history as a default.
 *
 *   RESET_EMAIL=user@example.com RESET_PASSWORD='…' node reset_password.js
 */
require('dotenv').config();
const { Client } = require('pg');
const argon2 = require('argon2');

const MIN_PASSWORD_LENGTH = 12;

async function main() {
  const email = (process.env.RESET_EMAIL || '').trim().toLowerCase();
  const password = process.env.RESET_PASSWORD || '';
  const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!email) throw new Error('RESET_EMAIL is required');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`RESET_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (!connectionString) throw new Error('DIRECT_URL or DATABASE_URL is required');

  const client = new Client({ connectionString });
  await client.connect();
  try {
    const hash = await argon2.hash(password);
    const result = await client.query(
      'UPDATE "User" SET "passwordHash" = $1, "forcePasswordReset" = true WHERE lower(email) = $2',
      [hash, email],
    );
    if (result.rowCount !== 1) throw new Error(`No user found for ${email}`);
    console.log(`Password reset for ${email}. They must choose a new one at next login.`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
