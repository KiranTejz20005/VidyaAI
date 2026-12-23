import { describe, expect, it } from 'vitest';
import { optionLetter } from '../quiz-options';

describe('optionLetter', () => {
  it('uses the letter written in the option', () => {
    expect(optionLetter('B) Mitochondria', 0)).toBe('B');
    expect(optionLetter(' c. Ribosome', 0)).toBe('C');
  });

  it('falls back to the position, also when the text merely starts with a letter', () => {
    expect(optionLetter('A cell wall', 2)).toBe('C');
    expect(optionLetter('12 cm', 3)).toBe('D');
  });
});
