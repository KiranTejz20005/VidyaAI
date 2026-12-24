import { describe, expect, it } from 'vitest';
import { isSessionRejected } from '../auth-http';

describe('isSessionRejected', () => {
  it.each([401, 403])('signs out when the server refuses the refresh (%i)', (status) => {
    expect(isSessionRejected({ response: { status } })).toBe(true);
  });

  it.each([500, 502, 503])('keeps the session when the server is failing (%i)', (status) => {
    expect(isSessionRejected({ response: { status } })).toBe(false);
  });

  it('keeps the session when there was no answer at all', () => {
    expect(isSessionRejected(new Error('Network Error'))).toBe(false);
    expect(isSessionRejected(null)).toBe(false);
  });
});
