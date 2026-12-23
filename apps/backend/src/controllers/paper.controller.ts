import type { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import path from 'path';
import { z } from 'zod';
import { getPaper } from '../services/paper.service';
import { sendSuccess, sendError } from '../utils/api-response';
import prisma from '../config/prisma';
import { buildCanonicalPaperMetadata, buildCanonicalGenerationState } from '../services/canonical-metadata.service';
import { getPdfStorage } from '../services/storage';
import { generateSingleQuestion } from '../services/question-generation.service';
import { getPdfQueue } from '../queues/pdf.queue';
import { logger } from '../utils/logger';
import {
  assertCanViewPaper,
  assertCanMutatePaper,
  handleAccessError,
} from '../security/assignment-access';
import { requireRequestOrgId, isStudentRole } from '../security/request-context';

type PaperRecord = { sections: unknown; pdfUrl?: string | null; pdfPath?: string | null };

/**
 * Students must never receive the answer key: drop every question's `answer` and `hint`
 * and the stored PDF location (the stored PDF bundles the key).
 */
export function redactPaperForStudent<T extends PaperRecord>(paper: T): T {
  const sections = Array.isArray(paper.sections)
    ? paper.sections.map((section: any) => ({
        ...section,
        questions: Array.isArray(section?.questions)
          ? section.questions.map(({ answer: _answer, hint: _hint, ...question }: any) => question)
          : section?.questions,
      }))
    : paper.sections;
  return { ...paper, sections, pdfUrl: null, pdfPath: null } as T;
}

const PDF_TYPES = new Set(['paper', 'key', 'both']);

export async function getPaperHandler(req: Request, res: Response): Promise<void> {
  const { assignmentId } = req.params;
  try {
    await assertCanViewPaper(req, assignmentId);
    const paperId = req.query.paperId as string | undefined;
    const [paper, assignment] = await Promise.all([
      getPaper(assignmentId, paperId),
      prisma.assignment.findUnique({ where: { id: assignmentId } }),
    ]);
    if (!paper) {
      sendError(res, 'Paper not found for this assignment', 404);
      return;
    }
    const canonicalMetadata =
      assignment ? buildCanonicalPaperMetadata(assignment as any, paper as any) : paper.canonicalMetadata;
    sendSuccess(res, {
      paper: isStudentRole(req.user?.role) ? redactPaperForStudent(paper) : paper,
      canonicalMetadata,
    });
  } catch (err) {
    if (handleAccessError(res, err)) return;
    throw err;
  }
}

export async function getPaperJobStatusHandler(req: Request, res: Response): Promise<void> {
  const { assignmentId } = req.params;
  try {
    await assertCanViewPaper(req, assignmentId);
    const [assignment, job, paper] = await Promise.all([
      prisma.assignment.findUnique({ where: { id: assignmentId } }),
      prisma.generationJob.findFirst({
        where: { assignmentId },
        orderBy: [{ generationSeq: 'desc' }, { createdAt: 'desc' }],
      }),
      getPaper(assignmentId),
    ]);

    if (!assignment) {
      res.status(404).json({ success: false, error: 'Assignment not found' });
      return;
    }

    const state = buildCanonicalGenerationState({
      assignment: assignment as any,
      job: (job as any) ?? null,
      paper: (paper as any) ?? null,
    });

    res.json({
      success: true,
      data: {
        status: job?.status ?? 'queued',
        error: job?.error ?? null,
        jobRecordId: job?.id ?? null,
        generationSeq: job?.generationSeq ?? (assignment as any).generationSeq ?? 0,
        version: job?.progressVersion ?? 0,
        paperId: (paper as any)?.id ?? null,
        ts: job?.updatedAt ? new Date(job.updatedAt).getTime() : Date.now(),
        ...state,
      },
    });
  } catch (err) {
    if (handleAccessError(res, err)) return;
    throw err;
  }
}

export async function downloadPdfHandler(req: Request, res: Response): Promise<void> {
  const { filename } = req.params;
  const safeName = path.basename(filename);

  try {
    // Stored PDFs include the answer key; students download via /:assignmentId/pdf.
    if (isStudentRole(req.user?.role)) {
      sendError(res, 'PDF file not found', 404);
      return;
    }
    const orgId = requireRequestOrgId(req);
    const paper = await prisma.generatedPaper.findFirst({
      where: {
        OR: [{ pdfUrl: { contains: safeName } }, { pdfPath: { contains: safeName } }],
        organizationId: orgId,
      },
    });
    if (!paper) {
      sendError(res, 'PDF file not found', 404);
      return;
    }

    await assertCanViewPaper(req, paper.assignmentId);

    const storage = getPdfStorage();
    const data = await storage.get(safeName);
    if (!data) {
      sendError(res, 'PDF file not found', 404);
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(data);
  } catch (err) {
    if (handleAccessError(res, err)) return;
    sendError(res, 'PDF file not found', 404);
  }
}

export async function downloadPdfByAssignmentIdHandler(req: Request, res: Response): Promise<void> {
  const { assignmentId } = req.params;
  const requestedType = (req.query.type as string) || 'both';
  if (!PDF_TYPES.has(requestedType)) {
    sendError(res, 'Invalid PDF type', 400);
    return;
  }
  // Students only ever get the question paper, never the answer key.
  const type = isStudentRole(req.user?.role) ? 'paper' : requestedType;

  try {
    const paper = await prisma.generatedPaper.findFirst({
      where: {
        OR: [{ assignmentId }, { id: assignmentId }],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!paper) {
      sendError(res, 'Paper not found for this assignment', 404);
      return;
    }

    await assertCanViewPaper(req, paper.assignmentId);

    const storage = getPdfStorage();
    let data: Buffer | null = null;
    const lookupKey = paper.pdfPath || (paper.pdfUrl ? path.basename(paper.pdfUrl) : `paper-${paper.assignmentId}${type !== 'both' ? `-${type}` : ''}.pdf`);
    let filename = path.basename(lookupKey);

    if (lookupKey && type === 'both') {
      try {
        data = await storage.get(lookupKey);
      } catch {
        data = null;
      }
    }

    if (!data) {
      // PDF file doesn't exist on disk, pdfUrl was null, or specific type requested -> generate on-the-fly!
      logger.info(`[downloadPdfByAssignmentIdHandler] Generating PDF on demand for assignment ${paper.assignmentId} (type: ${type})...`);
      try {
        const { generatePdf } = await import('../services/pdf.service');
        const genResult = await generatePdf(paper as any, type as 'paper' | 'key' | 'both');

        if (genResult.pdfBuffer) {
          data = genResult.pdfBuffer;
        } else {
          filename = path.basename(genResult.pdfUrl);
          data = await storage.get(filename);
        }

        // Only save to DB if it's the full paper ('both') to cache it
        if (type === 'both' && genResult.pdfUrl) {
          await prisma.generatedPaper.update({
            where: { id: paper.id },
            data: { pdfUrl: genResult.pdfUrl, pdfPath: genResult.pdfPath },
          }).catch((e) => logger.warn(`Failed to update generatedPaper pdfUrl: ${e}`));
        }
      } catch (genErr) {
        logger.error(`[downloadPdfByAssignmentIdHandler] On-demand PDF generation failed: ${genErr}`);
      }
    }

    if (!data) {
      sendError(res, 'PDF file could not be generated', 500);
      return;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(data);
  } catch (err) {
    if (handleAccessError(res, err)) return;
    logger.error(`[downloadPdfByAssignmentIdHandler] error: ${err}`);
    sendError(res, 'Failed to download PDF', 500);
  }
}

const updatePaperSchema = z.object({
  title: z.string().trim().max(300).optional(),
  totalMarks: z.coerce.number().min(0).max(10_000).optional(),
  sections: z.array(z.object({ questions: z.array(z.record(z.unknown())) }).passthrough()).max(50).optional(),
  // Only the details printed on the paper are editable; the rest is derived from the assignment.
  canonicalMetadata: z
    .object({
      schoolName: z.string().trim().max(200).optional(),
      durationMinutes: z.coerce.number().int().min(1).max(1440).optional(),
    })
    .optional(),
});

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export async function updatePaperHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const parsed = updatePaperSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, parsed.error.issues[0]?.message ?? 'Invalid paper details', 400);
    return;
  }
  const { sections, title, totalMarks, canonicalMetadata: details } = parsed.data;

  try {
    const paper = await prisma.generatedPaper.findUnique({ where: { id } });
    if (!paper) {
      sendError(res, 'Paper not found', 404);
      return;
    }

    await assertCanMutatePaper(req, paper.assignmentId);

    const updated = await prisma.generatedPaper.update({
      where: { id },
      data: {
        ...(sections ? { sections: sections as Prisma.InputJsonValue } : {}),
        title: title || paper.title,
        totalMarks: totalMarks ?? paper.totalMarks,
        ...(details?.durationMinutes ? { duration: details.durationMinutes } : {}),
        ...(details ? { canonicalMetadata: { ...asObject(paper.canonicalMetadata), ...details } } : {}),
      },
    });

    try {
      const pdfQueue = getPdfQueue();
      await pdfQueue.add('generate-pdf', {
        assignmentId: paper.assignmentId,
        paperId: paper.id,
        jobRecordId: `edit-${Date.now()}`,
      });
    } catch (err) {
      logger.warn(`[updatePaper] Failed to queue PDF update: ${err}`);
    }

    sendSuccess(res, { paper: updated }, 200, 'Paper updated successfully');
  } catch (err) {
    if (handleAccessError(res, err)) return;
    logger.error(`[updatePaper] Failed: ${err}`);
    sendError(res, 'Failed to update paper', 500);
  }
}

const QUESTION_TYPES = ['short-answer', 'long-answer', 'mcq', 'true-false', 'fill-blank'] as const;

const regenerateQuestionSchema = z.object({
  sectionIndex: z.number().int().min(0),
  questionIndex: z.number().int().min(0),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  bloomLevel: z.enum(['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE']).optional(),
  context: z.string().trim().max(2000).optional(),
});

export async function regenerateQuestionHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const parsed = regenerateQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    sendError(res, issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid request', 400);
    return;
  }
  const { sectionIndex, questionIndex, difficulty, bloomLevel, context } = parsed.data;

  try {
    const paper = await prisma.generatedPaper.findUnique({ where: { id } });
    if (!paper) {
      sendError(res, 'Paper not found', 404);
      return;
    }

    const assignment = await assertCanMutatePaper(req, paper.assignmentId);

    const sections = JSON.parse(JSON.stringify(paper.sections)) as any[];
    const targetSection = sections[sectionIndex];
    const targetQuestion = targetSection?.questions?.[questionIndex];
    if (!targetQuestion) {
      sendError(res, 'Question not found at index', 404);
      return;
    }

    const type = QUESTION_TYPES.find((t) => t === targetQuestion.type) ?? (targetQuestion.options?.length ? 'mcq' : 'short-answer');
    const replacement = await generateSingleQuestion({
      type,
      marks: targetQuestion.marks,
      replaces: targetQuestion.question,
      topic: targetQuestion.topic || assignment.title,
      subject: assignment.subject,
      difficulty: difficulty ?? targetQuestion.difficulty ?? 'medium',
      bloomLevel: bloomLevel ?? targetQuestion.bloomLevel ?? 'APPLY',
      context: context || undefined,
    });

    targetSection.questions[questionIndex] = {
      id: targetQuestion.id,
      question: replacement.question_text,
      type,
      difficulty: replacement.difficulty.toLowerCase(),
      bloomLevel: replacement.bloomLevel,
      marks: targetQuestion.marks,
      answer: {
        text: replacement.answer,
        ...(replacement.explanation ? { explanation: replacement.explanation } : {}),
      },
      ...(targetQuestion.topic ? { topic: targetQuestion.topic } : {}),
      ...(replacement.hint ? { hint: replacement.hint } : {}),
      ...(type === 'mcq'
        ? { options: replacement.options.map((option, i) => ({ key: 'ABCD'[i], text: option.replace(/^[A-D]\.\s*/, '') })) }
        : {}),
      ...(type === 'fill-blank' ? { blanks: Math.max(1, replacement.question_text.match(/_{2,}/g)?.length ?? 0) } : {}),
    };

    const updated = await prisma.generatedPaper.update({
      where: { id },
      data: { sections },
    });

    try {
      const pdfQueue = getPdfQueue();
      await pdfQueue.add('generate-pdf', {
        assignmentId: paper.assignmentId,
        paperId: paper.id,
        jobRecordId: `regen-${Date.now()}`,
      });
    } catch (err) {
      logger.warn(`[regenerateQuestion] Failed to queue PDF updates: ${err}`);
    }

    sendSuccess(res, { paper: updated, newQuestion: targetSection.questions[questionIndex] }, 200, 'Question regenerated successfully');
  } catch (err) {
    if (handleAccessError(res, err)) return;
    logger.error(`[regenerateQuestion] Failed: ${err}`);
    sendError(res, 'Failed to regenerate question', 500);
  }
}
