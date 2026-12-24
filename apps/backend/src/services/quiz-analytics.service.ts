import prisma from '../config/prisma';


export class QuizAnalyticsService {
  /**
   * Aggregates analytics for a given quiz session.
   */
  static async getSessionAnalytics(sessionId: string) {
    const session = await prisma.quizSession.findUnique({
      where: { id: sessionId },
      include: { questions: true }
    });

    if (!session) throw new Error('Quiz Session not found');

    const totalQuestions = session.questions.length;
    if (totalQuestions === 0) return null;

    // Basic aggregation
    let totalConfidence = 0;
    let maxDifficultyReached = 'EASY';

    const bloomDistribution: Record<string, number> = {};

    for (const q of session.questions) {
      totalConfidence += q.aiConfidenceScore;
      bloomDistribution[q.bloomLevel] = (bloomDistribution[q.bloomLevel] || 0) + 1;

      // Track peak difficulty
      if (q.difficulty === 'HARD') maxDifficultyReached = 'HARD';
      else if (q.difficulty === 'MEDIUM' && maxDifficultyReached !== 'HARD') maxDifficultyReached = 'MEDIUM';
    }

    const averageConfidence = totalConfidence / totalQuestions;

    // Mastery is the share of questions the server marked correct.
    const attempts = Array.isArray(session.attempts) ? (session.attempts as Array<{ isCorrect?: boolean } | null>) : [];
    const newMasteryLevel = Math.round((attempts.filter((a) => a?.isCorrect === true).length / totalQuestions) * 100);

    await prisma.quizSession.update({
      where: { id: sessionId },
      data: {
        masteryLevel: newMasteryLevel
      }
    });

    return {
      totalQuestions,
      averageConfidence,
      maxDifficultyReached,
      bloomDistribution,
      masteryLevel: newMasteryLevel
    };
  }
}
