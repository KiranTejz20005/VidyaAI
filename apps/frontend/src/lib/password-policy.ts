export const PASSWORD_MIN_LENGTH = 8;

/**
 * Mirrors the server's password policy (apps/backend/src/security/credentials.ts) so mistakes are caught
 * before the request. The server remains the authority and re-validates.
 */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'Include an uppercase letter, a lowercase letter and a number.';
  }
  return null;
}
