import { describe, it, expect } from 'vitest';
import { passwordProblem } from '../password-policy';

describe('passwordProblem', () => {
  it('accepts a password that meets the policy', () => {
    expect(passwordProblem('Sunrise2026')).toBeNull();
  });

  it('rejects short passwords', () => {
    expect(passwordProblem('Ab1')).toMatch(/at least 8/);
  });

  it.each(['alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere'])('rejects %s', (value) => {
    expect(passwordProblem(value)).toMatch(/uppercase letter, a lowercase letter and a number/);
  });
});
