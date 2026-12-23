import { expect, it } from 'vitest';
import { CONTACT_EMAIL, contactMailto } from '../contact-mailto';

const request = { name: 'Asha Rao', email: 'asha@school.test', school: 'A & B School?', role: 'Teacher', message: 'Hello\nthere' };

it('fills in an e-mail without letting a field add headers', () => {
  const url = new URL(contactMailto({ ...request, name: 'x&bcc=evil@test' }, 'meeting'));
  expect(url.pathname).toBe(CONTACT_EMAIL);
  expect([...url.searchParams.keys()]).toEqual(['subject', 'body']);
  expect(url.searchParams.get('subject')).toBe('Onboarding call: A & B School?');
  expect(url.searchParams.get('body')).toContain('Hello\nthere');
});

it('leaves out an empty message', () => {
  const body = new URL(contactMailto({ ...request, message: ' ' }, 'contact')).searchParams.get('body');
  expect(body?.endsWith('Role: Teacher')).toBe(true);
});
