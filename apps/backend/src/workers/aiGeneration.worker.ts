import { Worker } from 'bullmq';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../config/env';
import { getBullRedisClient } from '../config/redis';
import prisma from '../config/prisma';
import { generatePaper, generateAnswersForPaper } from '../services/ai.service';
import { savePaper } from '../services/paper.service';
import { getPdfQueue } from '../queues/pdf.queue';
import { emitToAssignment } from '../sockets/socket.server';
import { classifyError } from '../services/quality-gate';
import { hasAnswer } from '../services/ai/paper-structure';
import type { GenerationJobData } from '../types/queue.types';
import type { GenerationStage } from '../types/socket.types';
import { buildCanonicalPaperMetadata } from '../services/canonical-metadata.service';
import { logger } from '../utils/logger';
import { withTimeout, createCancellablePromise } from '../utils/timeout';
import { abortManager } from '../services/ai/abort-manager';
import { GenerationLock } from '../services/ai/generation-lock';
import { IN_PROGRESS_JOB_STATUSES, failGeneration, finalizeGeneration } from '../services/generation-lifecycle.service';
import { extractTextFromFileBuffer } from '../services/document-extractor.service';
import { getStorageAdapter } from '../services/storage';
import { clearPaperCooldown } from '../services/generation-cooldown';

const GENERATION_TIMEOUT_MS = 120_000;

const STAGE_ORDER: Record<GenerationStage, number> = {
  queued: 0,
  extracting_content: 10,
  topic_preprocessing: 20,
  generation_planning: 30,
  batch_generating: 40,
  provider_retry: 45,
  validation_retry: 50,
  recovering_batches: 55,
  validating: 60,
  answer_key_generating: 75,
  persisting: 85,
  pdf_composing: 90,
  'pdf-generating': 92,
  completed: 100,
  failed: 100,
};

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    const isAllowedWhitespace = code === 9 || code === 10 || code === 13;
    const isControl = code < 32 && !isAllowedWhitespace;
    if (!isControl) out += input[i];
  }
  return out;
}

function sanitizeText(text: string): string {
  const before = text.length;
  let result = stripControlChars(text).slice(0, 8000);

  const imagePatterns: [RegExp, string][] = [
    [/\b(?:data:)?image\/[a-z0-9+.]+;base64[^\s"'()]+\b/gi, ''],
    [/\b(?:https?:\/\/\S+\.(?:png|jpg|jpeg|gif|webp|svg|bmp|ico|tiff?))\b/gi, ''],
    [/\S*\.(?:png|jpg|jpeg|gif|webp|svg|bmp|ico|tiff?)\b/gi, ''],
    [/(?:[\w\-./\\()]+\/)?[\w\-.() ]+\.(?:png|jpg|jpeg|gif|webp|svg|bmp|ico|tiff?)\b/gi, ''],
    [/\bimage\s*\.\s*(?:png|jpg|jpeg|gif|webp)\b/gi, ''],
    [/\(\s*(?:png|jpg|jpeg|gif|webp|svg|bmp|ico|tiff?)\s*\)/gi, ''],
    [/[""'][^"']*\.(?:png|jpg|jpeg|gif|webp|svg|bmp|ico|tiff?)[""']/gi, ''],
    [/\b(?:fig(?:ure)?|img|image|picture|photo|screenshot)\s*[:#]\s*\S+\.(?:png|jpg|jpeg|gif|webp|svg|bmp|ico|tiff?)\b/gi, ''],
  ];

  for (const [pattern, replacement] of imagePatterns) {
    const beforeReplace = result.length;
    result = result.replace(pattern, replacement);
    if (result.length !== beforeReplace) {
      logger.debug(`sanitizeText: matched ${pattern}`);
    }
  }

  const after = result.length;
  if (before !== after) logger.debug(`sanitizeText: ${before}→${after} chars (${before - after} removed)`);
  return result;
}

export interface UploadedSource {
  path: string;
  mimeType: string;
  originalName?: string;
  storageKey?: string;
}

async function readUploadedFile(file: UploadedSource): Promise<Buffer | null> {
  const storage = getStorageAdapter();
  const key = file.storageKey || (file.path && !file.path.includes(':\\') && !file.path.startsWith('/') ? file.path : null);
  if (key) {
    const stored = await storage.get(key).catch(() => null);
    if (stored) return stored;
  }
  if (!file.path) return null;
  return fs.readFile(file.path).catch(() => null);
}

/**
 * Text of every uploaded source, whatever its format (PDF, DOCX, PPTX, image, text).
 * Files that yield nothing are reported so a paper is never silently generated without them.
 */
export async function extractUploadedContent(
  files: UploadedSource[],
): Promise<{ content: string; wasSanitized: boolean; warnings: string[] }> {
  const texts: string[] = [];
  const warnings: string[] = [];
  let wasSanitized = false;

  for (const file of files) {
    const name = file.originalName || path.basename(file.path || 'file');
    try {
      const buffer = await readUploadedFile(file);
      if (!buffer) {
        warnings.push(`"${name}" could not be opened and was not used.`);
        continue;
      }
      const raw = (await extractTextFromFileBuffer(buffer, name, file.mimeType)) ?? '';
      if (!raw.trim()) {
        warnings.push(`No readable text was found in "${name}", so it was not used.`);
        continue;
      }
      const clean = sanitizeText(raw);
      if (clean !== raw) wasSanitized = true;
      texts.push(clean);
    } catch (err) {
      logger.warn({ err, path: file.path }, '[WORKER] Failed to read uploaded file');
      warnings.push(`"${name}" could not be read and was not used.`);
    }
  }
  return { content: texts.join('\n\n').trim(), wasSanitized, warnings };
}

let aiWorker: Worker<GenerationJobData> | null = null;
let activeJobCount = 0;
let stalledJobCount = 0;
const stalledCounts = new Map<string, number>();

export function getActiveAiJobCount(): number {
  return activeJobCount;
}

export function getStalledAiJobCount(): number {
  return stalledJobCount;
}

export function getAiWorker(): Worker<GenerationJobData> | null {
  return aiWorker;
}

export function createAiGenerationWorker() {
  if (aiWorker) return aiWorker;

  aiWorker = new Worker<GenerationJobData>(
    'generation',
    async (job) => {
      activeJobCount++;
      const { assignmentId, jobRecordId, userId, organizationId } = job.data;
      const jobStartTime = Date.now();
      const workerId = `worker-${process.pid}-${job.id}`;
      const lock = new GenerationLock();

      logger.info(
        `[WORKER:START] Job ${job.id} assignment=${assignmentId} attempt=${job.attemptsMade + 1} ` +
        `activeJobs=${activeJobCount} workerId=${workerId}`
      );

      let assignment: any = null;
      let generationSeq = 0;
      let progressVersion = 0;
      let lastStageIndex = 0;
      let lastProgress = 0;
      let lockAcquired = false;
      let finalized = false;

      try {
        // ── STEP 0: Validate job record and acquire lock ──
        logger.debug(`[STEP 0] Fetching GenerationJob: ${jobRecordId}`);
        const t0 = Date.now();
        const jobRecord = await prisma.generationJob.findUnique({ where: { id: jobRecordId } });
        generationSeq = Number(jobRecord?.generationSeq ?? 0);
        progressVersion = Number(jobRecord?.progressVersion ?? 0);
        lastStageIndex = Number(jobRecord?.stageIndex ?? 0);
        lastProgress = Number(jobRecord?.progress ?? 0);
        logger.debug(
          `[STEP 0] GenerationJob fetched in ${Date.now() - t0}ms | status=${jobRecord?.status} ` +
          `assignmentId=${assignmentId}`
        );
        if (!jobRecord || !IN_PROGRESS_JOB_STATUSES.includes(jobRecord.status)) {
          // Superseded, already failed or already finished: retrying cannot help.
          logger.warn(`[STEP 0] Job record ${jobRecordId} is not runnable (status=${jobRecord?.status ?? 'missing'}); skipping`);
          return;
        }

        // Hard guard: only the Assignment's activeGenerationJobId is allowed to mutate state.
        const ownerCheck = await prisma.assignment.findUnique({
          where: { id: assignmentId },
          select: { activeGenerationJobId: true, generationSeq: true, status: true },
        });
        const activeJobId = ownerCheck?.activeGenerationJobId ?? '';
        const activeSeq = Number(ownerCheck?.generationSeq ?? 0);
        const jobSeq = generationSeq;
        if (!ownerCheck || activeJobId !== String(jobRecordId) || activeSeq !== jobSeq) {
          logger.warn(
            `[STALE JOB] Ignoring jobRecord=${jobRecordId} (seq=${jobSeq}) for assignment=${assignmentId}. ` +
            `Active jobRecord=${activeJobId || 'none'} (seq=${activeSeq}), status=${ownerCheck?.status}`
          );
          return;
        }

        // ── Acquire distributed generation lock ──
        logger.debug(`[STEP 0] Acquiring generation lock for assignment=${assignmentId}`);
        lockAcquired = await lock.acquire(assignmentId, jobRecordId, generationSeq);
        if (!lockAcquired) {
          logger.warn(`[STEP 0] Could not acquire lock for assignment=${assignmentId}. Another worker owns this assignment.`);
          return;
        }

        // Verify we still own the job after acquiring lock
        const recheck = await prisma.assignment.findUnique({
          where: { id: assignmentId },
          select: { activeGenerationJobId: true, generationSeq: true },
        });
        if (!recheck || String(recheck.activeGenerationJobId ?? '') !== String(jobRecordId)) {
          logger.warn(`[LOCK] Lost ownership race for assignment=${assignmentId} — returning`);
          return;
        }

        // Register abort controller
        abortManager.register(assignmentId, jobRecordId, generationSeq, job.attemptsMade + 1);
        const abortSignal = abortManager.getSignal(assignmentId, jobRecordId)!;

        const emit = async (stage: GenerationStage, progress: number, message?: string) => {
          if (abortSignal.aborted) return;
          const prevStageIndex = lastStageIndex;
          const prevProgress = lastProgress;
          const nextStageIndex = STAGE_ORDER[stage] ?? 0;
          const guardedStageIndex = Math.max(prevStageIndex, nextStageIndex);
          const guardedProgress = Math.max(prevProgress, Math.round(progress));
          lastStageIndex = guardedStageIndex;
          lastProgress = guardedProgress;
          progressVersion += 1;

          const e0 = Date.now();
          emitToAssignment(assignmentId, 'generation:progress', {
            assignmentId,
            progress: guardedProgress,
            stage,
            message,
            jobRecordId,
            generationSeq,
            version: progressVersion,
            ts: Date.now(),
          });
          try {
            const updateData: any = {
              progressVersion: { increment: 1 },
              progress: guardedProgress,
              stageIndex: guardedStageIndex,
            };
            if (nextStageIndex >= prevStageIndex) {
              updateData.status = stage;
            }
            await prisma.generationJob.update({
              where: { id: jobRecordId, generationSeq },
              data: updateData,
            });
            logger.debug(`[EMIT] ${stage} ${progress}% "${message}" in ${Date.now() - e0}ms`);
          } catch (emitErr) {
            logger.warn(`[EMIT] DB update failed for ${stage}: ${emitErr}`);
          }
        };

        // ── STEP 1: Emit initial progress ──
        logger.debug(`[STEP 1] Emitting initial progress (queued, 0%)`);
        await emit('queued', 0, 'Job started...');

        logger.debug(`[STEP 2] Emitting processing (5%)`);
        await emit('extracting_content', 5, 'Queue initialized...');

        // ── STEP 3: Fetch assignment ──
        logger.debug(`[STEP 3] Fetching Assignment: ${assignmentId}`);
        const t3 = Date.now();
        assignment = await prisma.assignment.findUnique({ where: { id: assignmentId } });
        logger.debug(
          `[STEP 3] Assignment fetched in ${Date.now() - t3}ms | title="${assignment?.title}" status=${assignment?.status}`
        );
        if (!assignment) {
          logger.error(`[STEP 3] Assignment ${assignmentId} not found`);
          throw new Error(`Assignment ${assignmentId} not found`);
        }
        logger.debug(`[STEP 3] Assignment has ${(assignment.uploadedFiles as any[])?.length ?? 0} uploaded files, totalMarks=${assignment.totalMarks}`);

        // ── STEP 4: Update status to generating ──
        logger.debug(`[STEP 4] Setting assignment status to 'generating'`);
        const t4 = Date.now();
        await prisma.assignment.updateMany({
          where: { id: assignmentId, activeGenerationJobId: jobRecordId },
          data: { status: 'GENERATING' },
        });
        await job.updateProgress(5);
        logger.debug(`[STEP 4] Status updated in ${Date.now() - t4}ms`);

        // ── STEP 5: Extract uploaded content ──
        logger.debug(`[STEP 5] Extracting uploaded content from ${(assignment.uploadedFiles as any[])?.length ?? 0} files`);
        const t5 = Date.now();
        const { content: uploadedContent, wasSanitized, warnings: sourceWarnings } = await extractUploadedContent(
          (assignment.uploadedFiles as UploadedSource[] | null) ?? []
        );
        await job.updateProgress(15);
        logger.debug(`[STEP 5] Content extracted in ${Date.now() - t5}ms | ${uploadedContent.length} chars`);

        const sanitizeMsg = wasSanitized ? ' (image references removed from upload)' : '';
        await emit('topic_preprocessing', 15, `Syllabus extraction complete${sanitizeMsg}`);

        // ── STEP 6: Parse typeBreakdown ──
        let typeBreakdown: any[] | undefined;
        if (assignment.typeBreakdown) {
          try {
            typeBreakdown = JSON.parse(assignment.typeBreakdown);
            logger.debug(`[STEP 6] typeBreakdown parsed: ${typeBreakdown?.length} items`);
          } catch (parseErr) {
            logger.warn(`[STEP 6] typeBreakdown JSON parse failed: ${parseErr}`);
          }
        } else {
          logger.debug(`[STEP 6] No typeBreakdown`);
        }

        await emit('generation_planning', 30, 'Building generation plan...');

        // ── STEP 7: AI generation with timeout and abort support ──
        logger.info(
          `[STEP 7] Calling generatePaper() at ${Date.now() - jobStartTime}ms elapsed ` +
          `assignment=${assignmentId}`
        );
        const t7 = Date.now();
        let generationResult: any;
        try {
          generationResult = await withTimeout(
            generatePaper(
              assignment as any,
              uploadedContent || undefined,
              typeBreakdown,
              job,
              async (stage, progress, stageMessage) => {
                await emit(stage, progress, stageMessage);
              },
              abortSignal
            ),
            GENERATION_TIMEOUT_MS,
            'Generation',
            abortSignal
          );
          await job.updateProgress(80);
          logger.info(
            `[STEP 7] generatePaper() completed in ${Date.now() - t7}ms | ` +
            `title="${generationResult?.paper?.title}" sections=${generationResult?.paper?.sections?.length} status=${generationResult?.status}`
          );
        } catch (genErr) {
          logger.error(
            `[STEP 7 FAILED] generatePaper() threw after ${Date.now() - t7}ms: ` +
            `${genErr instanceof Error ? genErr.message : String(genErr)} ` +
            `assignmentId=${assignmentId} jobRecord=${jobRecordId}`
          );
          abortManager.abort(assignmentId, jobRecordId, 'Generation failed');
          throw genErr;
        }

        if (abortSignal.aborted) {
          logger.warn(`[STEP 7] Aborted after generation — abortSignal triggered assignment=${assignmentId}`);
          throw new Error('Generation cancelled after completion check');
        }

        let paper: any = generationResult.paper;

        // ── STEP 8: Generate answers ──
        logger.info(
          `[STEP 8] Generating answers for ${paper.sections.reduce((s: number, sec: any) => s + sec.questions.length, 0)} questions`
        );
        const t7b = Date.now();
        try {
          await emit('answer_key_generating', 85, 'Generating answer key...');
          paper = await createCancellablePromise(
            (sig) => generateAnswersForPaper(paper, sig),
            abortSignal,
            'Answer generation'
          );
          await job.updateProgress(88);
          logger.info(`[STEP 8] Answers generated in ${Date.now() - t7b}ms`);
        } catch (answerErr) {
          logger.error(
            `[STEP 8] Answer generation failed: ${answerErr instanceof Error ? answerErr.message : String(answerErr)}`
          );
          throw answerErr;
        }

        if (abortSignal.aborted) {
          throw new Error('Generation cancelled after answer generation');
        }

        // ── STEP 9: Save paper ──
        logger.debug(`[STEP 9] Saving GeneratedPaper...`);
        const t9 = Date.now();
        let savedPaper: any;
        try {
          const owner = await prisma.assignment.findUnique({
            where: { id: assignmentId },
            select: { activeGenerationJobId: true, generationSeq: true },
          });
          if (!owner || String(owner.activeGenerationJobId ?? '') !== String(jobRecordId)) {
            logger.warn(
              `[STALE JOB] Skipping savePaper for non-owner jobRecord=${jobRecordId} assignment=${assignmentId}`
            );
            return;
          }
          const provisionalMetadata = buildCanonicalPaperMetadata(assignment as any, paper as any);
          savedPaper = await savePaper(assignmentId, paper, assignment.duration, provisionalMetadata);
          await job.updateProgress(92);
          logger.info(`[STEP 9] GeneratedPaper saved in ${Date.now() - t9}ms | id=${savedPaper.id}`);
        } catch (saveErr) {
          logger.error(
            `[STEP 9 FAILED] savePaper() threw after ${Date.now() - t9}ms: ` +
            `${saveErr instanceof Error ? saveErr.message : String(saveErr)}`
          );
          throw saveErr;
        }

        // ── STEP 10: Finalize. The paper is stored, so this is the moment it becomes usable. ──
        const requestedQty = Number((assignment.questionConfig as { count?: number } | null)?.count ?? 0);
        const questions = paper.sections.flatMap((section: any) => section.questions);
        const generatedQty: number = questions.length;
        const generatedMarks: number = questions.reduce((sum: number, q: any) => sum + (q.marks || 0), 0);
        const isPartial = requestedQty > 0 && generatedQty < requestedQty;
        const unanswered = questions.filter((q: any) => !hasAnswer(q)).length;
        const warnings = [
          ...sourceWarnings,
          ...(unanswered > 0 ? [`${unanswered} of ${generatedQty} questions have no answer key. Check them before you publish.`] : []),
        ];

        finalized = await finalizeGeneration({
          assignmentId,
          jobRecordId,
          status: isPartial ? 'PARTIALLY_GENERATED' : 'COMPLETED',
          meta: {
            generatedQuestionCount: generatedQty,
            requestedQuestionCount: requestedQty,
            generatedMarks,
            requestedMarks: assignment.totalMarks,
            sourceWarnings: warnings,
            ...(isPartial
              ? {
                  failureCategory: 'under_generation',
                  failureReason: `Generated ${generatedQty} of ${requestedQty} questions. The AI provider returned fewer than requested.`,
                }
              : { failureCategory: null, failureReason: null }),
          },
        });
        if (!finalized) {
          logger.warn(`[STALE JOB] jobRecord=${jobRecordId} lost ownership before finalizing assignment=${assignmentId}`);
          return;
        }
        progressVersion += 1;

        // ── STEP 11: Compose the PDF in its own queue (non-fatal; it is also built on demand) ──
        try {
          await getPdfQueue().add('generate-pdf', { assignmentId, paperId: savedPaper.id, jobRecordId });
        } catch (pdfErr) {
          logger.warn({ err: pdfErr }, '[STEP 11] PDF queue add failed (non-fatal)');
        }

        logger.info({
          action: 'Generation Completed',
          userId: userId || 'anon',
          organizationId: organizationId || 'no-organization',
          requestId: jobRecordId,
          partial: isPartial,
        }, 'Generation Completed');

        // ── STEP 12: Tell the client ──
        emitToAssignment(assignmentId, 'generation:completed', {
          assignmentId,
          paperId: savedPaper.id,
          jobRecordId,
          generationSeq,
          partial: isPartial,
          status: isPartial ? 'partial_success' : 'complete',
          generatedQuestionCount: generatedQty,
          requestedQuestionCount: requestedQty,
          generatedMarks,
          requestedMarks: assignment.totalMarks,
          version: progressVersion,
          ts: Date.now(),
        } as any);

        const totalTime = Date.now() - jobStartTime;
        logger.info(
          `[WORKER:COMPLETE] Job ${job.id} finished in ${totalTime}ms | ` +
          `assignment=${assignmentId} | activeJobs=${activeJobCount} | workerId=${workerId}`
        );
      } catch (error) {
        const elapsed = Date.now() - jobStartTime;
        const message = error instanceof Error ? error.message : 'Unknown error';
        const isFinalAttempt = job.attemptsMade >= (job.opts.attempts ?? 2) - 1;

        abortManager.abort(assignmentId, jobRecordId, `Worker failure: ${message}`);

        logger.error({
          action: 'Generation Failed',
          userId: userId || 'anon',
          organizationId: organizationId || 'no-organization',
          requestId: jobRecordId,
          error: message,
          timestamp: new Date().toISOString()
        }, 'Generation Failed');

        logger.error(
          `[WORKER FAIL] Job ${job.id} failed at ${elapsed}ms (attempt ${job.attemptsMade + 1}, final=${isFinalAttempt}): ${message} ` +
          `assignmentId=${assignmentId} workerId=${workerId}`
        );
        if (error instanceof Error && error.stack) {
          logger.error(`[WORKER FAIL STACK] ${error.stack.split('\n').slice(0, 8).join('\n')}`);
        }

        if (finalized) {
          // The paper is saved and the assignment is usable; a retry would only duplicate it.
          logger.warn(`[WORKER] Post-finalize step failed for assignment=${assignmentId}: ${message}`);
          return;
        }

        if (isFinalAttempt) {
          const { category, userMessage } = classifyError(error instanceof Error ? error : new Error(message));
          const { applied, keptPreviousPaper } = await failGeneration({
            assignmentId,
            jobRecordId,
            error: message,
            userMessage,
            meta: {
              generatedQuestionCount: 0,
              requestedQuestionCount: assignment?.questionConfig?.count ?? 0,
              generatedMarks: 0,
              requestedMarks: assignment?.totalMarks ?? 0,
              failureCategory: category,
            },
          });
          if (applied) {
            if (userId) await clearPaperCooldown(userId);
            progressVersion += 1;
            emitToAssignment(assignmentId, 'generation:failed', {
              assignmentId,
              error: keptPreviousPaper ? `${userMessage} Your previous version was kept.` : userMessage,
              retryable: true,
              jobRecordId,
              generationSeq,
              version: progressVersion,
              ts: Date.now(),
            });
          }
        } else {
          await prisma.generationJob
            .updateMany({
              where: { id: jobRecordId, generationSeq },
              data: { error: message, progressVersion: { increment: 1 } },
            })
            .catch((err) => logger.warn({ err, jobRecordId }, '[WORKER FAIL] Could not record the retry reason'));
        }

        throw error;
      } finally {
        abortManager.release(assignmentId, jobRecordId);

        if (lockAcquired) {
          await lock.release(assignmentId).catch((err) => {
            logger.warn(`[LOCK] Release error assignment=${assignmentId}: ${err}`);
          });
        }

        activeJobCount = Math.max(0, activeJobCount - 1);
      }
    },
    {
      connection: getBullRedisClient(),
      skipVersionCheck: true,
      concurrency: env.AI_WORKER_CONCURRENCY,
      limiter: { max: 30, duration: 60000 },
      lockDuration: 180_000,
      stalledInterval: 120_000,
      drainDelay: 5000,
    }
  );

  // ── Worker event handlers for diagnostics ──
  aiWorker.on('active', (job) => {
    logger.debug(`[WORKER:EVENT] active | job=${job.id}`);
  });

  aiWorker.on('completed', (job) => {
    stalledCounts.delete(String(job.id));
    logger.info(`[WORKER:EVENT] completed | job=${job.id}`);
  });

  aiWorker.on('failed', (job, err) => {
    if (job) stalledCounts.delete(String(job.id));
    logger.error(`[WORKER:EVENT] failed | job=${job?.id} | error=${err.message}`);
  });

  aiWorker.on('error', (err) => {
    logger.error(`[WORKER:EVENT] error | ${err.message}`);
  });

  aiWorker.on('stalled', async (jobId) => {
    stalledJobCount++;
    const key = String(jobId);
    const perJobCount = (stalledCounts.get(key) ?? 0) + 1;
    stalledCounts.set(key, perJobCount);
    logger.error(`[WORKER:STALL] Job ${jobId} stalled! stalledCount=${stalledJobCount} jobStallCount=${perJobCount}`);

    if (perJobCount < 2) return;

    stalledCounts.delete(key);
    try {
      const jobRecord = await prisma.generationJob.findFirst({ where: { bullmqJobId: key } });
      if (!jobRecord) return;

      const { assignmentId, id: jrId } = jobRecord;
      const userMessage = 'Generation stopped responding. Please try again.';
      abortManager.abort(assignmentId, jrId, `BullMQ stalled ${perJobCount} times`);

      const { applied } = await failGeneration({
        assignmentId,
        jobRecordId: jrId,
        error: `BullMQ stalled ${perJobCount} times (auto-failed)`,
        userMessage,
      });
      if (!applied) return;

      emitToAssignment(assignmentId, 'generation:failed', {
        assignmentId,
        error: userMessage,
        retryable: true,
        jobRecordId: jrId,
        generationSeq: jobRecord.generationSeq,
        version: jobRecord.progressVersion + 1,
        ts: Date.now(),
      });
      logger.error(`[WORKER:STALL:FAILED] Job ${jobId} auto-failed after repeated stalls`);
    } catch (stallErr) {
      logger.error(`[WORKER:STALL:ERROR] Failed to mark stalled job ${jobId} as failed: ${stallErr}`);
    }
  });

  aiWorker.on('closing', (msg) => {
    logger.info(`[WORKER:EVENT] closing | ${msg}`);
  });

  aiWorker.on('paused', () => {
    logger.warn('[WORKER:EVENT] paused — no jobs will be processed');
  });

  aiWorker.on('resumed', () => {
    logger.info('[WORKER:EVENT] resumed — job processing continuing');
  });

  logger.info('[WORKER] AI generation worker created with CANCELLATION, LOCK, and ABORT support');
  return aiWorker;
}
