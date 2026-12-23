import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';

/** A teacher may start one paper in this many seconds. */
export const PAPER_COOLDOWN_SECONDS = 120;

export const paperCooldownKey = (userId: string): string => `cooldown:paper:user:${userId}`;

/** A generation that failed must not make the teacher wait to try again. The hourly limits still apply. */
export async function clearPaperCooldown(userId: string): Promise<void> {
  await getRedisClient()
    .del(paperCooldownKey(userId))
    .catch((err: unknown) => logger.warn({ err }, 'Could not clear the paper cooldown'));
}
