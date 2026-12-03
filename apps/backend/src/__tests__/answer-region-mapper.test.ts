import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  readFile: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  unlink: vi.fn(),
  generate: vi.fn(),
  embedded: vi.fn(),
}));

vi.mock('fs/promises', () => {
  const api = { readFile: m.readFile, mkdir: m.mkdir, writeFile: m.writeFile, unlink: m.unlink };
  return { default: api, ...api };
});
vi.mock('../utils/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock('../services/ai/ai-orchestrator.service', () => ({ AIOrchestrator: { generate: (...a: unknown[]) => m.generate(...a) } }));
vi.mock('../services/document-extractor.service', () => ({
  extractEmbeddedImagesFromPdfBuffer: (...a: unknown[]) => m.embedded(...a),
}));

import { mapAnswerRegions } from '../services/answer-region-mapper.service';

const longQ = (n: string) => ({ number: n, text: `Explain ${n}`, maxMarks: 5, questionType: 'long' as const });

beforeEach(() => {
  vi.clearAllMocks();
  m.readFile.mockResolvedValue(Buffer.from('img'));
  m.mkdir.mockResolvedValue(undefined);
  m.writeFile.mockResolvedValue(undefined);
  m.unlink.mockResolvedValue(undefined);
});

describe('mapAnswerRegions', () => {
  it('reports expected questions it could not locate as unmappedQuestions', async () => {
    m.generate.mockResolvedValue({
      answerRegions: [{ questionNumber: '1', topPercent: 10, leftPercent: 5, widthPercent: 80, heightPercent: 20, confidence: 0.9 }],
    });
    const res = await mapAnswerRegions('/x/a.png', 'image/png', [longQ('1'), longQ('2')]);
    expect(res.regions.map((r) => r.questionNumber)).toEqual(['1']);
    expect(res.unmappedQuestions).toEqual(['2']);
    expect(res.mappingFailed).toBeUndefined();
  });

  it('records failed pages instead of hiding them', async () => {
    m.generate.mockRejectedValue(new Error('vision down'));
    const res = await mapAnswerRegions('/x/a.png', 'image/png', [longQ('1')]);
    expect(res.failedPages).toEqual([1]);
    expect(res.unmappedQuestions).toEqual(['1']);
  });

  it('flags mappingFailed when the whole step throws and removes page images it wrote', async () => {
    m.readFile.mockResolvedValue(Buffer.from('%PDF'));
    m.embedded.mockReturnValue([
      { buffer: Buffer.from('p1'), mimeType: 'image/jpeg' },
      { buffer: Buffer.from('p2'), mimeType: 'image/jpeg' },
    ]);
    // Throw from the mapping step after pages were persisted.
    m.generate.mockImplementation(() => {
      throw new TypeError('boom');
    });
    const spy = vi.spyOn(Array.prototype, 'sort').mockImplementation(() => {
      throw new Error('sort failed');
    });
    try {
      const res = await mapAnswerRegions('/x/scan.pdf', 'application/pdf', [longQ('1')]);
      expect(res.mappingFailed).toBe(true);
      expect(m.writeFile).toHaveBeenCalledTimes(2);
      expect(m.unlink).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it('skips pages whose image cannot be persisted rather than swallowing the error', async () => {
    m.readFile.mockResolvedValue(Buffer.from('%PDF'));
    m.embedded.mockReturnValue([{ buffer: Buffer.from('p1'), mimeType: 'image/jpeg' }]);
    m.writeFile.mockRejectedValue(new Error('disk full'));
    m.generate.mockResolvedValue({ answerRegions: [] });
    const res = await mapAnswerRegions('/x/scan.pdf', 'application/pdf', [longQ('1')]);
    expect(res.pages).toEqual([]);
  });
});
