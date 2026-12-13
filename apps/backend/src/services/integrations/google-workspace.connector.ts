import prisma from '../../config/prisma';
import { logger } from '../../utils/logger';
import { BaseIntegrationConnector, IntegrationConfig, SyncResult } from './base-connector.interface';
import { getJson } from './http';

interface ClassroomCourse { id: string; name?: string; section?: string; descriptionHeading?: string; courseState?: string }
interface ClassroomPage { courses?: ClassroomCourse[]; nextPageToken?: string }

const CLASSROOM = 'https://classroom.googleapis.com/v1';

/**
 * Google Workspace connector (Classroom API v1, OAuth2 bearer token with
 * classroom.courses.readonly). Syncs active Classroom courses into the organization's Course table.
 */
export class GoogleWorkspaceConnector extends BaseIntegrationConnector {
  constructor(organizationId: string, config: IntegrationConfig) {
    super(organizationId, config);
  }

  private token(): string {
    if (!this.config.accessToken) throw new Error('Google Workspace integration requires an active access token.');
    return this.config.accessToken;
  }

  async connect(): Promise<boolean> {
    await getJson(`${CLASSROOM}/courses?pageSize=1&courseStates=ACTIVE`, this.token());
    return true;
  }

  async syncEntities(): Promise<SyncResult> {
    const errors: string[] = [];
    let processed = 0;
    let pageToken: string | undefined;
    do {
      const qs = new URLSearchParams({ pageSize: '100', courseStates: 'ACTIVE', teacherId: 'me' });
      if (pageToken) qs.set('pageToken', pageToken);
      const { data } = await getJson<ClassroomPage>(`${CLASSROOM}/courses?${qs}`, this.token());
      for (const c of data.courses ?? []) {
        const name = (c.name ?? '').trim();
        const code = `GC-${c.id}`;
        if (!name) { errors.push(`Skipped Classroom course ${c.id}: missing name`); continue; }
        try {
          await prisma.course.upsert({
            where: { code_organizationId: { code, organizationId: this.organizationId } },
            update: { name },
            create: { code, name, organizationId: this.organizationId, description: c.section ? `Imported from Google Classroom (${c.section})` : 'Imported from Google Classroom' },
          });
          processed++;
        } catch (err) {
          errors.push(`Classroom course ${c.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
    logger.info({ organizationId: this.organizationId, processed, skipped: errors.length }, '[GoogleWorkspace] Classroom sync finished');
    return { success: errors.length === 0, recordsProcessed: processed, errors: errors.length ? errors : undefined, lastSyncTime: new Date() };
  }

  async ingestDocumentToRAG(_documentId: string): Promise<boolean> {
    // Drive file ingestion needs the drive.readonly scope, which this connector does not request.
    throw new Error('Google Drive ingestion is not supported by this connector.');
  }

  async handleWebhookPayload(_payload: any): Promise<void> {
    // Classroom push notifications require a Cloud Pub/Sub registration; sync is pull-based via syncEntities().
  }

  async disconnect(): Promise<void> {
    this.config.accessToken = undefined;
    this.config.refreshToken = undefined;
  }
}
