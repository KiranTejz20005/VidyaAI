/**
 * Pure helpers for the admin account screens.
 * Temporary passwords pass through here only on their way to the one-time dialog:
 * never log, cache or persist them.
 */

export interface AccountCredential {
  name: string;
  email: string;
  tempPassword: string;
}

export interface ImportRowError {
  row: number | null;
  email: string | null;
  error: string;
}

export interface ImportResult {
  created: number;
  accounts: AccountCredential[];
  errors: ImportRowError[];
}

export interface UserForm {
  firstName: string;
  lastName: string;
  email: string;
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

/** The first problem with the name/email form, or null when it can be sent. */
export function validateUserForm(form: UserForm): string | null {
  if (!form.firstName.trim() || !form.lastName.trim()) return 'Enter a first and last name.';
  if (!isValidEmail(form.email)) return 'Enter a full email address, for example name@school.edu.';
  return null;
}

/** Update payload. The email is sent only when it really changed, so an ordinary edit can never alter a login. */
export function buildUserUpdate(original: { email: string }, form: UserForm): Json {
  const email = form.email.trim();
  return {
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    ...(email.toLowerCase() !== original.email.trim().toLowerCase() ? { email } : {}),
  };
}

/** `?organizationId=…`, or an empty string when there is no organization to scope to. */
export function orgQuery(organizationId: string | null | undefined): string {
  return organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : '';
}

/**
 * The temporary password from a create or reset response:
 * `{ data: { tempPassword } }`, or `{ adminTempPassword }` for organization admins.
 */
export function readCredential(body: unknown, account: { name: string; email: string }): AccountCredential | null {
  const root = asObject(body);
  const data = asObject(root.data);
  const password = data.tempPassword ?? root.adminTempPassword ?? data.adminTempPassword;
  if (typeof password !== 'string' || !password) return null;
  return { name: account.name.trim() || account.email, email: account.email.trim(), tempPassword: password };
}

/** Normalises a roster import response. */
export function readImportResult(body: unknown): ImportResult {
  const data = asObject(asObject(body).data);
  const accounts = (Array.isArray(data.accounts) ? data.accounts : [])
    .map(asObject)
    .filter((a) => typeof a.tempPassword === 'string' && asText(a.email))
    .map((a) => ({
      name: asText(a.name) || asText(a.email),
      email: asText(a.email),
      tempPassword: a.tempPassword as string,
    }));
  const errors = (Array.isArray(data.errors) ? data.errors : []).map((entry) => {
    if (typeof entry === 'string') return { row: null, email: null, error: entry };
    const e = asObject(entry);
    return {
      row: typeof e.row === 'number' ? e.row : null,
      email: asText(e.email) || null,
      error: asText(e.error) || asText(e.message) || 'This row could not be imported.',
    };
  });
  return { created: typeof data.created === 'number' ? data.created : accounts.length, accounts, errors };
}

/** Tab separated so it pastes into a spreadsheet as columns. */
export function formatCredentials(accounts: AccountCredential[]): string {
  return [
    ['Name', 'Email', 'Temporary password'].join('\t'),
    ...accounts.map((a) => [a.name, a.email, a.tempPassword].join('\t')),
  ].join('\n');
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : pluralForm}`;
}

/** The server's message when there is one. The API client already copies it onto `error.message`. */
export function serverMessage(error: unknown, fallback: string): string {
  const e = asObject(error);
  const body = asObject(asObject(e.response).data);
  const fromBody = asText(body.error) || asText(asObject(body.error).message) || asText(body.message);
  return fromBody || (error instanceof Error ? error.message : asText(e.message)) || fallback;
}
