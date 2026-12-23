import { AIOrchestrator, type AIRequestOptions } from './ai-orchestrator.service';
import { AppError, AiProviderError } from '../../api/common/errors';
import { logger } from '../../utils/logger';

export const AI_UNAVAILABLE = 'The AI service is temporarily unavailable. Please try again in a few minutes.';

/** The error a caller may show to a user; the cause belongs in the log. */
export function aiUnavailable(cause: unknown): AppError {
  return cause instanceof AppError ? cause : new AiProviderError(AI_UNAVAILABLE, 'all');
}

/** One paragraph of text; lists are joined. Empty when the AI gave nothing usable. */
export function aiText(value: unknown): string {
  const text = Array.isArray(value) ? value.filter((v) => typeof v === 'string').join('\n') : value;
  return typeof text === 'string' && !/^(none|null)$/i.test(text.trim()) ? text.trim() : '';
}

/** A list of texts, also from one text with a line for each entry. */
export function aiList(value: unknown): string[] {
  const entries = Array.isArray(value)
    ? value.map((entry) => (typeof entry === 'string' ? entry : entry ? JSON.stringify(entry) : ''))
    : aiText(value).split('\n').map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''));
  return entries.map((entry) => entry.trim()).filter(Boolean);
}

/**
 * Asks the AI for a JSON object and refuses an answer in which one of `required` is empty.
 * It throws instead of returning stand-in text, so nothing invented is ever saved or shown.
 */
export async function writeTeachingContent(
  request: Pick<AIRequestOptions, 'intent' | 'taskInstructions'> & { context?: string },
  required: string[],
): Promise<Record<string, unknown>> {
  let answer: unknown;
  try {
    answer = await AIOrchestrator.generate({ context: '', ...request, responseFormat: { type: 'json_object' } });
  } catch (err) {
    logger.error({ err, intent: request.intent }, '[teaching-content] AI request failed');
    throw aiUnavailable(err);
  }
  const content = (answer && typeof answer === 'object' && !Array.isArray(answer) ? answer : {}) as Record<string, unknown>;
  const missing = required.filter((field) => aiList(content[field]).length === 0);
  if (missing.length > 0) {
    logger.warn({ intent: request.intent, missing }, '[teaching-content] AI answer is incomplete');
    throw new AiProviderError('The AI returned an incomplete answer. Please try again.', 'all');
  }
  return content;
}
