import type { Job } from 'bullmq';
import { logger } from '../utils/logger';
import { AIOrchestrator } from './ai/ai-orchestrator.service';
import { retrieveContext } from './rag.service';
import { validatePaperOrThrow, type ValidatedPaper } from '../validators/paper.validator';
import type { IAssignment } from '../types/models.types';
import type { GenerationJobData } from '../types/queue.types';
import type { GenerationStage } from '../types/socket.types';
import type { QuestionTypeBreakdown } from '../prompts/generation.prompt';
import {
  PaperDraft,
  hasAnswer,
  planSections,
  readAnswerKey,
  type PaperQuestion,
  type QuestionRequest,
} from './ai/paper-structure';

/** One AI answer holds about 4,000 tokens; larger requests come back cut off. */
const QUESTIONS_PER_REQUEST = 8;
const ANSWERS_PER_REQUEST = 5;
const PARALLEL_REQUESTS = 4;
/** After the first pass, how often questions or answers that are still missing are asked for again. */
const EXTRA_PASSES = 2;
/** No new pass starts after this long, so a slow provider gives a partial paper instead of a timeout. */
const LAST_PASS_START_MS = 75_000;

/** Runs `task` for every item, a few at a time. Returns the last error, if any, once all have finished. */
async function forEachLimited<T>(items: T[], task: (item: T) => Promise<void>): Promise<unknown> {
  let next = 0;
  let lastError: unknown;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL_REQUESTS, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await task(item).catch((err) => { lastError = err; });
      }
    }),
  );
  return lastError;
}

export interface GenerationOutcome {
  paper: ValidatedPaper;
  warnings?: string[];
  metrics?: Record<string, any>;
  retries?: number;
}

export async function generatePaper(
  assignment: IAssignment,
  uploadedContent?: string,
  typeBreakdown?: QuestionTypeBreakdown[],
  job?: Job<GenerationJobData>,
  onStage?: (stage: GenerationStage, progress: number, message: string) => Promise<void>,
  signal?: AbortSignal
): Promise<GenerationOutcome> {
  if (signal?.aborted) throw new Error('Generation cancelled');

  const reportProgress = async (stage: GenerationStage, progress: number, msg: string) => {
    if (signal?.aborted) throw new Error('Generation cancelled');
    if (onStage) await onStage(stage, progress, msg);
    if (job) await job.updateProgress(progress).catch(() => {});
  };

  await reportProgress('extracting_content', 10, 'Retrieving institutional context...');

  // 1. Hybrid RAG Context Retrieval
  let ragContext = '';
  try {
    const query = [assignment.subject, assignment.title].filter(Boolean).join(' ') || 'General Examination';
    ragContext = await retrieveContext(query, assignment.organizationId, 10);
  } catch (e) {
    logger.warn(`Failed to retrieve RAG context for paper generation: ${e}`);
  }

  const combinedContext = [uploadedContent, ragContext].filter(Boolean).join('\n\n');

  await reportProgress('generation_planning', 30, 'Planning paper generation via AI Orchestrator...');

  // 2. Strict JSON Schema for Paper Generation
  const responseFormat = {
    type: "json_schema",
    json_schema: {
      name: "generated_paper",
      schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          totalMarks: { type: "number" },
          sections: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                marks: { type: "number" },
                instructions: { type: "string" },
                questions: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      type: { type: "string" },
                      question: { type: "string" },
                      marks: { type: "number" },
                      difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
                      bloomLevel: { type: "string", enum: ["REMEMBER", "UNDERSTAND", "APPLY", "ANALYZE", "EVALUATE", "CREATE"] },
                      options: { type: "array", items: { type: "string" } },
                      hint: { type: "string" }
                    },
                    required: ["id", "type", "question", "marks", "difficulty", "bloomLevel"]
                  }
                }
              },
              required: ["title", "marks", "instructions", "questions"]
            }
          }
        },
        required: ["title", "totalMarks", "sections"]
      }
    }
  };

  const draft = new PaperDraft(planSections(assignment, typeBreakdown));
  const startedAt = Date.now();

  const instructionsFor = (request: QuestionRequest, part: number, parts: number): string => {
    const written = draft.texts();
    return `
You are an Expert Question Paper Setter writing part of an examination paper.
Assignment Title: ${assignment.title}
Subject: ${assignment.subject || 'General'}

WRITE EXACTLY ${request.marks.length} question(s) of type '${request.type}' for "${request.title}".
Marks, in order: ${request.marks.join(', ')}

CRITICAL RULES:
1. Return EXACTLY the JSON schema requested with valid JSON only, with one section holding these questions.
2. Every question must have type '${request.type}'.
3. Map EVERY question to an appropriate Bloom's Taxonomy level ("REMEMBER", "UNDERSTAND", "APPLY", "ANALYZE", "EVALUATE", "CREATE") and Difficulty ("easy", "medium", "hard").
4. For multiple choice questions ('mcq'), provide exactly 4 distinct, plausible options.
5. Ensure questions are high-quality, academically rigorous, and relevant to "${assignment.title}".
6. Avoid duplicate or vague placeholder questions.
${parts > 1 ? `7. This is part ${part} of ${parts}, written separately. Cover a different aspect of the topic than the other parts would.\n` : ''}${
      written.length > 0 ? `\nALREADY IN THE PAPER, do not repeat:\n${written.map((text) => `- ${text.slice(0, 160)}`).join('\n')}\n` : ''
    }${difficultyInstructions(assignment)}${teacherInstructions(assignment)}
`;
  };

  // 3. Write the questions in small requests, then ask again for whatever is still missing.
  let lastError: unknown;
  for (let pass = 0; pass <= EXTRA_PASSES; pass += 1) {
    const requests = draft.missing(QUESTIONS_PER_REQUEST);
    if (requests.length === 0 || (pass > 0 && Date.now() - startedAt > LAST_PASS_START_MS)) break;
    await reportProgress(
      pass === 0 ? 'batch_generating' : 'recovering_batches',
      pass === 0 ? 40 : 65,
      pass === 0 ? `Writing ${draft.requested} questions...` : `Writing ${draft.requested - draft.count} missing questions...`,
    );
    const error = await forEachLimited(requests.map((request, i) => ({ request, part: i + 1 })), async ({ request, part }) => {
      const raw = await AIOrchestrator.generate({
        intent: 'GenerateQuestionPaper',
        context: combinedContext,
        taskInstructions: instructionsFor(request, part, requests.length),
        responseFormat,
        signal,
      });
      draft.add(readQuestions(raw));
      await reportProgress(
        pass === 0 ? 'batch_generating' : 'recovering_batches',
        40 + Math.round((draft.count / draft.requested) * 38),
        `${draft.count} of ${draft.requested} questions written`,
      );
    });
    if (signal?.aborted) throw new Error('Generation cancelled');
    if (error) lastError = error;
  }
  if (draft.count === 0) {
    throw lastError instanceof Error ? lastError : new Error('AI generation produced no usable questions.');
  }

  await reportProgress('validating', 80, 'Validating generated paper format...');

  return {
    paper: validatePaperOrThrow(draft.build(assignment.title)),
    warnings: [],
    metrics: { method: 'AIOrchestrator', length: combinedContext.length },
  };
}

/** The easy/medium/hard split the teacher asked for. */
export function difficultyInstructions(assignment: Pick<IAssignment, 'questionConfig'>): string {
  const mix = assignment.questionConfig?.difficulty;
  if (!mix) return '';
  const { easy, medium, hard } = mix;
  if (![easy, medium, hard].every((v) => Number.isFinite(v)) || easy + medium + hard <= 0) return '';
  return `\nDIFFICULTY MIX: about ${easy}% easy, ${medium}% medium and ${hard}% hard questions.\n`;
}

/** Free-text guidance typed by the teacher; it may refine the paper but not the output format. */
export function teacherInstructions(assignment: Pick<IAssignment, 'additionalInstructions'>): string {
  const text = assignment.additionalInstructions?.trim();
  if (!text) return '';
  return `\nTEACHER'S INSTRUCTIONS (follow these unless they conflict with the CRITICAL RULES above):\n<<<\n${text}\n>>>\n`;
}

/** Every usable question in an AI answer, whatever wrapper or type spelling it used. */
function readQuestions(rawInput: any): PaperQuestion[] {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('AI generation returned empty or invalid response.');
  }

  // Unwrap potential nested object wrappers
  const raw = rawInput.paper || rawInput.data || rawInput.result || rawInput;

  let rawSections: any[] = [];
  if (Array.isArray(raw.sections) && raw.sections.length > 0) {
    rawSections = raw.sections;
  } else if (Array.isArray(raw.questions) && raw.questions.length > 0) {
    // If model returned flat questions array, wrap into Section A
    rawSections = [{
      title: 'Section A',
      instruction: 'Attempt all questions.',
      questions: raw.questions
    }];
  }

  const validBlooms = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'];

  return rawSections.flatMap((sec: any) => {
    const rawQuestions = Array.isArray(sec?.questions) ? sec.questions : [];
    return rawQuestions.filter((q: any) => q && typeof q === 'object').map((q: any) => {
      let type = String(q.type || 'short-answer').toLowerCase().replace(/_/g, '-');
      if (type === 'multiple-choice' || type === 'multiple_choice' || type === 'mcqs') type = 'mcq';
      if (type === 'true_false' || type === 'tf') type = 'true-false';
      if (type === 'fill_in_the_blank' || type === 'fill-in-the-blanks' || type === 'fill_blank') type = 'fill-blank';
      if (type === 'short_answer' || type === 'short') type = 'short-answer';
      if (type === 'long_answer' || type === 'long') type = 'long-answer';
      if (!['mcq', 'true-false', 'fill-blank', 'short-answer', 'long-answer'].includes(type)) {
        type = 'short-answer';
      }

      let difficulty = String(q.difficulty || 'medium').toLowerCase();
      if (!['easy', 'medium', 'hard'].includes(difficulty)) difficulty = 'medium';

      let bloomLevel = String(q.bloomLevel || 'UNDERSTAND').toUpperCase();
      if (!validBlooms.includes(bloomLevel)) {
        bloomLevel = 'UNDERSTAND';
      }

      const marks = Math.max(1, Math.round(Number(q.marks) || 1));

      const normalizedQ: any = {
        // Ids made up by the AI can repeat between requests.
        id: crypto.randomUUID(),
        question: String(q.question || q.question_text || 'Question text').trim(),
        type,
        difficulty,
        bloomLevel,
        marks,
      };

      if (q.hint) normalizedQ.hint = String(q.hint).trim();

      if (type === 'mcq') {
        const rawOptions = Array.isArray(q.options) ? q.options : [];
        const keys = ['A', 'B', 'C', 'D'] as const;
        normalizedQ.options = keys.map((key, idx) => {
          const opt = rawOptions[idx];
          if (typeof opt === 'string') return { key, text: opt.replace(/^[A-D][.)]\s*/i, '').trim() || `Option ${key}` };
          if (opt && typeof opt === 'object') return { key, text: String(opt.text || opt.value || `Option ${key}`).replace(/^[A-D][.)]\s*/i, '').trim() };
          return { key, text: `Option ${key}` };
        });
      } else if (type === 'fill-blank') {
        normalizedQ.blanks = Math.max(1, Math.round(Number(q.blanks) || 1));
      }

      const answer = q.answer ? readAnswerKey(normalizedQ, q.answer) : null;
      if (answer) normalizedQ.answer = answer;

      return normalizedQ;
    }).filter((q: any) =>
      q.question && q.question !== 'Question text' &&
      // Missing options were filled in above as "Option C", which is no question to put to a student.
      (q.type !== 'mcq' || new Set(q.options.map((o: any) => o.text.toLowerCase())).size === 4 && !q.options.some((o: any) => /^Option [A-D]$/.test(o.text))));
  });
}

export async function generateAnswersForPaper(paper: ValidatedPaper, signal?: AbortSignal): Promise<ValidatedPaper> {
  if (signal?.aborted) throw new Error('Answer generation cancelled');
  const responseFormat = {
    type: "json_schema",
    json_schema: {
      name: "generated_answers_and_rubric",
      schema: {
        type: "object",
        properties: {
          answers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                questionId: { type: "string" },
                answer: {
                  type: "object",
                  properties: {
                    text: { type: "string" },
                    explanation: { type: "string" },
                    expectedConcepts: { type: "array", items: { type: "string" } },
                    rubricCriteria: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          name: { type: "string" },
                          marks: { type: "number" },
                          description: { type: "string" }
                        },
                        required: ["name", "marks", "description"]
                      }
                    }
                  },
                  required: ["text", "expectedConcepts", "rubricCriteria"]
                }
              },
              required: ["questionId", "answer"]
            }
          }
        },
        required: ["answers"]
      }
    }
  };

  const questions = paper.sections.flatMap((section) => section.questions);
  let lastError: unknown;
  let failed = false;
  for (let pass = 0; pass <= 1; pass += 1) {
    const open = questions.filter((question) => !hasAnswer(question));
    const requests: PaperQuestion[][] = [];
    for (let i = 0; i < open.length; i += ANSWERS_PER_REQUEST) requests.push(open.slice(i, i + ANSWERS_PER_REQUEST));
    const error = await forEachLimited(requests, async (group) => {
      const questionsJson = JSON.stringify(group.map((q, i) => ({
        id: String(i + 1),
        type: q.type,
        question: q.question,
        marks: q.marks,
        ...(q.type === 'mcq' ? { options: q.options } : {}),
      })));
      const taskInstructions = `
Generate comprehensive answer keys, expected concepts, and grading rubrics for the following questions:
${questionsJson}

CRITICAL RULES:
1. Provide a detailed answer for each question, with its id as 'questionId'.
2. For 'mcq' questions, answer.text must be only the letter of the correct option; explain it in 'explanation'.
3. Provide 'expectedConcepts' indicating exactly what concepts must be present for full marks.
4. Provide 'rubricCriteria' breaking down the question's total marks into specific actionable criteria for the AI Grader.
`;
      const data = await AIOrchestrator.generate({
        intent: 'GenerateQuestionPaper',
        context: '',
        taskInstructions,
        responseFormat,
        signal,
      });
      const answers: any[] = Array.isArray(data) ? data : Array.isArray(data?.answers) ? data.answers : [];
      for (const item of answers) {
        const question = group[Number(item?.questionId) - 1];
        const answer = question && readAnswerKey(question, item.answer ?? item.text);
        if (question && answer) question.answer = answer;
      }
    });
    if (signal?.aborted) throw new Error('Answer generation cancelled');
    if (error) { lastError = error; failed = true; }
  }
  // Without any answer the provider is down, and the job is retried. A few gaps are reported to the teacher instead.
  if (failed && !questions.some(hasAnswer)) throw lastError;
  return paper;
}

export function getProviderHealthSnapshot() {
  return AIOrchestrator.getHealthSnapshot();
}
