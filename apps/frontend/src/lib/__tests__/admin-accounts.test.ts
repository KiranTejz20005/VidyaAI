import { describe, expect, it } from 'vitest';
import {
  buildUserUpdate,
  formatCredentials,
  orgQuery,
  plural,
  readCredential,
  readImportResult,
  serverMessage,
  validateUserForm,
} from '../admin-accounts';

const form = { firstName: ' Asha ', lastName: 'Rao', email: 'asha@school.edu' };

describe('user form', () => {
  it('leaves the email out when it did not change', () => {
    expect(buildUserUpdate({ email: 'Asha@School.edu' }, form)).toEqual({ firstName: 'Asha', lastName: 'Rao' });
  });
  it('sends the full new email when it changed', () => {
    expect(buildUserUpdate({ email: 'old@other.org' }, form)).toEqual({
      firstName: 'Asha',
      lastName: 'Rao',
      email: 'asha@school.edu',
    });
  });
  it('requires names and a complete address', () => {
    expect(validateUserForm(form)).toBeNull();
    expect(validateUserForm({ ...form, email: 'asha' })).toMatch(/full email/);
    expect(validateUserForm({ ...form, lastName: ' ' })).toMatch(/first and last name/);
  });
});

describe('temporary passwords', () => {
  const account = { name: 'Asha Rao', email: 'asha@school.edu' };
  it('reads user and organization-admin responses', () => {
    expect(readCredential({ data: { id: '1', tempPassword: 'Ab1' } }, account)).toEqual({ ...account, tempPassword: 'Ab1' });
    expect(readCredential({ data: { id: 'org' }, adminTempPassword: 'Cd2' }, account)?.tempPassword).toBe('Cd2');
  });
  it('returns null when no password came back', () => {
    expect(readCredential({ data: { id: '1' } }, account)).toBeNull();
    expect(readCredential({ data: {}, adminTempPassword: null }, account)).toBeNull();
    expect(readCredential('', account)).toBeNull();
  });
  it('formats as pasteable columns', () => {
    expect(formatCredentials([{ ...account, tempPassword: 'Ab1' }])).toBe(
      'Name\tEmail\tTemporary password\nAsha Rao\tasha@school.edu\tAb1',
    );
  });
});

describe('import result', () => {
  it('keeps accounts and row errors', () => {
    const result = readImportResult({
      data: {
        created: 1,
        accounts: [{ name: 'A B', email: 'a@b.co', tempPassword: 'Xy9' }, { email: 'no-password@b.co' }],
        errors: [{ row: 3, email: 'bad', error: 'Invalid email' }, 'Sheet is empty'],
      },
    });
    expect(result.created).toBe(1);
    expect(result.accounts).toEqual([{ name: 'A B', email: 'a@b.co', tempPassword: 'Xy9' }]);
    expect(result.errors).toEqual([
      { row: 3, email: 'bad', error: 'Invalid email' },
      { row: null, email: null, error: 'Sheet is empty' },
    ]);
  });
  it('survives an empty body', () => {
    expect(readImportResult(undefined)).toEqual({ created: 0, accounts: [], errors: [] });
  });
});

describe('small helpers', () => {
  it('scopes to an organization only when there is one', () => {
    expect(orgQuery(null)).toBe('');
    expect(orgQuery('a b')).toBe('?organizationId=a%20b');
  });
  it('pluralises', () => {
    expect(plural(1, 'class', 'classes')).toBe('1 class');
    expect(plural(0, 'class', 'classes')).toBe('0 classes');
  });
  it('prefers the server error text', () => {
    expect(serverMessage({ response: { data: { error: 'Email taken' } }, message: 'x' }, 'f')).toBe('Email taken');
    expect(serverMessage(new Error('Network'), 'f')).toBe('Network');
    expect(serverMessage(null, 'f')).toBe('f');
  });
});
