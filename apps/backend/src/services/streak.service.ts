import prisma from '../config/prisma';
import { logger } from '../utils/logger';

const dayKey = (date: Date) => date.toISOString().slice(0, 10);

function previousDayKey(date: Date): string {
  const previous = new Date(date);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return dayKey(previous);
}

/** Days in a row a user has studied (practice or tutor chat), counted in UTC days. */
export class StreakService {
  /** Records activity for a user account. Never throws: a streak must not break the action that earned it. */
  static async recordActivity(userId: string): Promise<void> {
    if (!userId) return;
    try {
      const now = new Date();
      const streak = await prisma.streak.findUnique({ where: { userId } });
      const last = streak?.lastActivityDate ? dayKey(streak.lastActivityDate) : null;
      if (last === dayKey(now)) return;

      const currentStreak = streak && last === previousDayKey(now) ? streak.currentStreak + 1 : 1;
      const longestStreak = Math.max(streak?.longestStreak ?? 0, currentStreak);
      await prisma.streak.upsert({
        where: { userId },
        create: { userId, currentStreak, longestStreak, lastActivityDate: now },
        update: { currentStreak, longestStreak, lastActivityDate: now },
      });
    } catch (error) {
      logger.error({ err: error, userId }, '[StreakService] Failed to record activity');
    }
  }

  /** The live streak: 0 once a full day has been missed, even though the row still holds the old count. */
  static async getCurrentStreak(userId: string): Promise<number> {
    const streak = await prisma.streak.findUnique({ where: { userId } });
    if (!streak?.lastActivityDate) return 0;
    const now = new Date();
    const last = dayKey(streak.lastActivityDate);
    return last === dayKey(now) || last === previousDayKey(now) ? streak.currentStreak : 0;
  }
}
