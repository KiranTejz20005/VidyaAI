import { api } from '@/lib/api';

/** POST /teacher/upload-material returns the tracked document; indexing continues in the background. */
export interface UploadedMaterial {
  id: string;
  filename: string;
  status: string;
}

export type MaterialOutcome = 'READY' | 'FAILED' | 'PENDING';

const ACCEPTED_MATERIAL_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.png', '.jpg', '.jpeg'];
/** File types the ingestion worker can read; anything else would be stored but never indexed. */
export const MATERIAL_ACCEPT = ACCEPTED_MATERIAL_EXTENSIONS.join(',');

export function isIndexableMaterial(filename: string): boolean {
  const lower = filename.toLowerCase();
  return ACCEPTED_MATERIAL_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function materialOutcome(status: string | null | undefined): MaterialOutcome {
  if (status === 'ACTIVE' || status === 'APPROVED') return 'READY';
  if (status === 'FAILED' || status === 'REJECTED') return 'FAILED';
  return 'PENDING';
}

export async function uploadMaterial(file: File): Promise<UploadedMaterial> {
  const form = new FormData();
  form.append('file', file);
  const res = await api.post<{ data: UploadedMaterial }>('/teacher/upload-material', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data.data;
}

export async function fetchMaterialStatus(id: string): Promise<string> {
  const res = await api.get<{ data: { status: string } }>(`/documents/${encodeURIComponent(id)}`);
  return res.data.data.status;
}

interface WaitOptions {
  fetchStatus?: (id: string) => Promise<string>;
  delay?: (ms: number) => Promise<void>;
  intervalMs?: number;
  attempts?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Polls until indexing finishes. PENDING means it was still running when the attempts ran out. */
export async function waitForMaterial(
  id: string,
  { fetchStatus = fetchMaterialStatus, delay = sleep, intervalMs = 2000, attempts = 30 }: WaitOptions = {},
): Promise<MaterialOutcome> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await delay(intervalMs);
    try {
      const outcome = materialOutcome(await fetchStatus(id));
      if (outcome !== 'PENDING') return outcome;
    } catch {
      // One failed poll says nothing about the document; the next poll decides.
    }
  }
  return 'PENDING';
}
