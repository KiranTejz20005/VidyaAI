import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  generate: vi.fn(),
  embedded: vi.fn(),
}));

vi.mock('../utils/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock('../services/ai/ai-orchestrator.service', () => ({ AIOrchestrator: { generate: (...a: unknown[]) => m.generate(...a) } }));
vi.mock('../services/document-extractor.service', () => ({
  extractEmbeddedImagesFromPdfBuffer: (...a: unknown[]) => m.embedded(...a),
}));

import { mapAnswerRegions } from '../services/answer-region-mapper.service';

const longQ = (n: string) => ({ number: n, text: `Explain ${n}`, maxMarks: 5, questionType: 'long' as const });
const photo = { data: Buffer.from('img'), name: 'a.png', type: 'image/png' };
const scan = { data: Buffer.from('%PDF'), name: 'scan.pdf', type: 'PDF' };
const foundOnPage = {
  answerRegions: [{ questionNumber: '1', topPercent: 10, leftPercent: 5, widthPercent: 80, heightPercent: 20, confidence: 0.9 }],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('mapAnswerRegions', () => {
  it('reports expected questions it could not locate as unmappedQuestions', async () => {
    m.generate.mockResolvedValue({
      answerRegions: [{ questionNumber: '1', topPercent: 10, leftPercent: 5, widthPercent: 80, heightPercent: 20, confidence: 0.9 }],
    });
    const res = await mapAnswerRegions(photo, [longQ('1'), longQ('2')]);
    expect(res.regions.map((r) => r.questionNumber)).toEqual(['1']);
    expect(res.unmappedQuestions).toEqual(['2']);
    expect(res.mappingFailed).toBeUndefined();
  });

  it('records failed pages instead of hiding them', async () => {
    m.generate.mockRejectedValue(new Error('vision down'));
    const res = await mapAnswerRegions(photo, [longQ('1')]);
    expect(res.failedPages).toEqual([1]);
    expect(res.unmappedQuestions).toEqual(['1']);
  });

  it('flags mappingFailed when the whole step throws', async () => {
    m.embedded.mockImplementation(() => {
      throw new Error('damaged PDF');
    });
    const res = await mapAnswerRegions(scan, [longQ('1')]);
    expect(res).toMatchObject({ mappingFailed: true, regions: [], unmappedQuestions: ['1'] });
  });

  it('maps every scanned page and reports pages by number, not by a file on this server', async () => {
    m.embedded.mockReturnValue([
      { buffer: Buffer.from('p1'), mimeType: 'image/jpeg' },
      { buffer: Buffer.from('p2'), mimeType: 'image/jpeg' },
    ]);
    m.generate.mockResolvedValueOnce({ answerRegions: [] }).mockResolvedValueOnce(foundOnPage);
    const res = await mapAnswerRegions(scan, [longQ('1')]);
    expect(res.pages).toEqual([
      { pageNumber: 1, title: 'Page 1', imageType: 'custom-image' },
      { pageNumber: 2, title: 'Page 2', imageType: 'custom-image' },
    ]);
    expect(res.regions).toMatchObject([{ questionNumber: '1', page: 2 }]);
  });

  it('does not send typed answers to the image model', async () => {
    const res = await mapAnswerRegions({ data: Buffer.from('{}'), name: 'answers.json', type: 'ONLINE_SUBMISSION' }, [longQ('1')]);
    expect(m.generate).not.toHaveBeenCalled();
    expect(res.pages).toEqual([]);
  });
});
