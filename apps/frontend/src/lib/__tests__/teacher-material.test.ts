import { beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { isIndexableMaterial, materialOutcome, uploadMaterial, waitForMaterial } from '../teacher-material';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
beforeEach(() => vi.clearAllMocks());

const delay = async () => undefined;

it('returns the tracked document from the upload', async () => {
  const document = { id: 'd1', filename: 'notes.pdf', status: 'PROCESSING' };
  vi.mocked(api.post).mockResolvedValue({ data: { data: document } });
  expect(await uploadMaterial(new File(['x'], 'notes.pdf'))).toEqual(document);
  expect(vi.mocked(api.post).mock.calls[0][0]).toBe('/teacher/upload-material');
});

it('polls until the document is ready or failed', async () => {
  const fetchStatus = vi.fn().mockResolvedValueOnce('PROCESSING').mockRejectedValueOnce(new Error('offline')).mockResolvedValue('ACTIVE');
  expect(await waitForMaterial('d1', { fetchStatus, delay })).toBe('READY');
  expect(fetchStatus).toHaveBeenCalledTimes(3);
  expect(await waitForMaterial('d1', { fetchStatus: async () => 'FAILED', delay })).toBe('FAILED');
});

it('says so when indexing outlasts the wait', async () => {
  const fetchStatus = vi.fn().mockResolvedValue('PROCESSING');
  expect(await waitForMaterial('d1', { fetchStatus, delay, attempts: 4 })).toBe('PENDING');
  expect(fetchStatus).toHaveBeenCalledTimes(4);
});

it('knows statuses and file types', () => {
  expect(['APPROVED', 'REJECTED', undefined].map(materialOutcome)).toEqual(['READY', 'FAILED', 'PENDING']);
  expect([isIndexableMaterial('A.PDF'), isIndexableMaterial('slides.pptx')]).toEqual([true, false]);
});
