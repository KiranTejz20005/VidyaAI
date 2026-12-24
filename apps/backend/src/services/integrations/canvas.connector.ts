import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import prisma from '../../config/prisma';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import { ingestionQueue } from '../../queues/ingestion.queue';
import { BaseIntegrationConnector, IntegrationConfig, SyncResult } from './base-connector.interface';
import { assertPublicHttpsOrigin, fetchPublic, getJson } from './http';

interface CanvasCourse { id: number; name?: string; course_code?: string | null; workflow_state?: string }
interface CanvasFile { id: number; display_name: string; url: string; size?: number }

/**
 * Canvas LMS connector (Instructure REST API v1, Bearer token).
 * Syncs the connected user's courses into the organization's Course table and
 * routes Canvas files into the RAG ingestion pipeline.
 */
export class CanvasConnector extends BaseIntegrationConnector {
  private readonly origin: string;

  constructor(organizationId: string, config: IntegrationConfig) {
    super(organizationId, config);
    this.origin = config.baseUrl ? assertPublicHttpsOrigin(config.baseUrl).origin : '';
  }

  private token(): string {
    if (!this.config.accessToken) throw new Error('Canvas integration requires an active access token.');
    if (!this.origin) throw new Error('Canvas integration requires the institution base URL.');
    return this.config.accessToken;
  }

  async connect(): Promise<boolean> {
    await getJson(`${this.origin}/api/v1/users/self`, this.token());
    return true;
  }

  private async upsertCourse(c: CanvasCourse): Promise<boolean> {
    const code = (c.course_code ?? '').trim();
    const name = (c.name ?? '').trim();
    if (!code || !name) return false;
    await prisma.course.upsert({
      where: { code_organizationId: { code, organizationId: this.organizationId } },
      update: { name },
      create: { code, name, organizationId: this.organizationId, description: `Imported from Canvas (course ${c.id})` },
    });
    return true;
  }

  async syncEntities(): Promise<SyncResult> {
    const errors: string[] = [];
    let processed = 0;
    let url: string | null = `${this.origin}/api/v1/courses?per_page=100&state[]=available&enrollment_type=teacher`;
    while (url) {
      const page: { data: CanvasCourse[]; next: string | null } = await getJson<CanvasCourse[]>(url, this.token());
      for (const course of page.data) {
        try {
          if (await this.upsertCourse(course)) processed++;
          else errors.push(`Skipped Canvas course ${course.id}: missing code or name`);
        } catch (err) {
          errors.push(`Canvas course ${course.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      // Compared as an origin: "https://school.example.evil.com" also starts with "https://school.example".
      url = page.next && URL.canParse(page.next) && new URL(page.next).origin === this.origin ? page.next : null;
    }
    logger.info({ organizationId: this.organizationId, processed, skipped: errors.length }, '[Canvas] course sync finished');
    return { success: errors.length === 0, recordsProcessed: processed, errors: errors.length ? errors : undefined, lastSyncTime: new Date() };
  }

  async ingestDocumentToRAG(documentId: string): Promise<boolean> {
    const { data: file } = await getJson<CanvasFile>(`${this.origin}/api/v1/files/${encodeURIComponent(documentId)}`, this.token());
    if (!file.url || (file.size ?? 0) > 25 * 1024 * 1024) throw new Error('Canvas file is missing a download URL or exceeds 25 MB.');
    const res = await fetchPublic(file.url, { timeoutMs: 60_000 });
    if (!res.ok) throw new Error(`Canvas file download failed (${res.status})`);
    const dir = path.resolve(env.UPLOAD_DIR ?? './uploads');
    fs.mkdirSync(dir, { recursive: true });
    const safe = file.display_name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const dest = path.join(dir, `canvas-${uuidv4()}-${safe}`);
    fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    const doc = await prisma.knowledgeDocument.create({
      data: { filename: file.display_name, fileUrl: dest, organizationId: this.organizationId, status: 'GENERATING' },
      select: { id: true },
    });
    await ingestionQueue.add('process-document', { documentId: doc.id }, { jobId: `doc-${doc.id}-${Date.now()}` });
    return true;
  }

  async handleWebhookPayload(payload: any): Promise<void> {
    const courseId = payload?.course_id ?? payload?.body?.course_id;
    if (!courseId) {
      logger.debug({ organizationId: this.organizationId }, '[Canvas] webhook without course_id ignored');
      return;
    }
    const { data } = await getJson<CanvasCourse>(`${this.origin}/api/v1/courses/${encodeURIComponent(String(courseId))}`, this.token());
    await this.upsertCourse(data);
  }

  async disconnect(): Promise<void> {
    this.config.accessToken = undefined;
    this.config.refreshToken = undefined;
  }
}
