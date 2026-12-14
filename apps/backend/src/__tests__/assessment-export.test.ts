import { describe, it, expect, vi } from 'vitest';

vi.mock('../services/pdf.service', () => ({ renderHtmlToPdf: vi.fn() }));

import { buildAssessmentDocx, buildAssessmentHtml, normalizeOptions } from '../services/assessment-export.service';

const assessment = {
  title: 'Unit <1> Test',
  totalMarks: 10,
  questions: [
    { content: 'What is 2 + 2?', options: ['3', '4', '5'], answer: 'B', marks: 2 },
    { content: 'Explain <script>alert(1)</script>', options: null, answer: null, marks: 8 },
  ],
};

describe('assessment export', () => {
  it('normalizes array and map options', () => {
    expect(normalizeOptions(['a', 'b'])).toEqual(['a', 'b']);
    expect(normalizeOptions({ A: 'x', B: 'y' })).toEqual(['A. x', 'B. y']);
    expect(normalizeOptions(null)).toEqual([]);
  });

  it('escapes HTML and only includes answers when asked', () => {
    const plain = buildAssessmentHtml(assessment, false);
    expect(plain).not.toContain('<script>');
    expect(plain).not.toContain('Answer: B');
    expect(buildAssessmentHtml(assessment, true)).toContain('Answer: B');
  });

  it('produces a valid DOCX (zip) buffer', async () => {
    const buf = await buildAssessmentDocx(assessment, true);
    expect(buf.subarray(0, 2).toString()).toBe('PK');
  });
});
