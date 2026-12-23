import { expect, it } from 'vitest';
import { apiErrorMessage } from '../api-error';

it('reads the reason from any of the shapes the API uses', () => {
  const of = (data: unknown) => apiErrorMessage({ response: { data } }, 'fallback');
  expect(of({ message: 'Too short' })).toBe('Too short');
  expect(of({ error: 'Not found' })).toBe('Not found');
  expect(of({ error: { message: 'Nested' } })).toBe('Nested');
  expect(of({ message: '  ' })).toBe('fallback');
  expect(of('<html>502</html>')).toBe('fallback');
  expect(apiErrorMessage(new Error('Network Error'), 'fallback')).toBe('fallback');
  expect(apiErrorMessage(null, 'fallback')).toBe('fallback');
});
