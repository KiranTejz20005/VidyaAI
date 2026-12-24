import type { Request, Response } from 'express';
import { sendSuccess, sendError } from '../utils/api-response';
import { requireRequestOrgId, getRequestUserId } from '../security/request-context';
import { logger } from '../utils/logger';
import prisma from '../config/prisma';
import { saveKnowledgeFile } from '../services/submission-file.service';
import { ingestionQueue } from '../queues/ingestion.queue';

export class IngestionController {
  static async uploadSource(req: Request, res: Response): Promise<void> {
    try {
      const organizationId = requireRequestOrgId(req);
      const userId = getRequestUserId(req);
      const files = req.files as Express.Multer.File[] | undefined;

      if (!files || files.length === 0) {
        sendError(res, 'No files provided for ingestion', 400);
        return;
      }

      logger.info({ action: 'Source Ingestion', organizationId, userId, files: files.length }, 'Ingesting sources');

      // One tracked KnowledgeDocument per file, so progress and failures are visible to the caller.
      const sources = [];
      for (const file of files) {
        const document = await prisma.knowledgeDocument.create({
          data: {
            filename: file.originalname,
            fileUrl: await saveKnowledgeFile(file, organizationId),
            organizationId,
            status: 'GENERATING',
          },
          select: { id: true, filename: true, status: true },
        });
        const job = await ingestionQueue.add(
          'process-document',
          { documentId: document.id, userId },
          { jobId: `doc-${document.id}-${Date.now()}` },
        );
        sources.push({ ...document, jobId: job.id });
      }

      sendSuccess(res, { message: 'Files queued for ingestion', count: sources.length, sources }, 202);
    } catch (err: any) {
      logger.error(`[IngestionController:uploadSource] ${err}`);
      sendError(res, err.message, 500);
    }
  }

  static async listSources(req: Request, res: Response): Promise<void> {
    try {
      const organizationId = requireRequestOrgId(req);
      const sources = await prisma.knowledgeDocument.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          filename: true,
          category: true,
          status: true,
          createdAt: true,
          _count: { select: { chunks: true } },
        },
      });

      sendSuccess(
        res,
        {
          sources: sources.map(({ _count, ...s }) => ({ ...s, chunkCount: _count.chunks })),
        },
        200,
      );
    } catch (err: any) {
      logger.error(`[IngestionController:listSources] ${err}`);
      sendError(res, err.message, 500);
    }
  }
}
