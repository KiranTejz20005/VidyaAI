import prisma from '../config/prisma';
import { AIOrchestrator } from './ai/ai-orchestrator.service';
import { retrieveContext } from './rag.service';

const MAX_CONCEPTS = 20;

const toStrings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : [];

const without = (list: string[], concept: string): string[] =>
  list.filter((c) => c.toLowerCase() !== concept.toLowerCase());

/** Owner of the group that holds every student's learning record. No teacher account has this id. */
export const ROSTER_OWNER = 'system';

/**
 * The `Student` row that learning profiles and study plans belong to, made on first use from the
 * account. Null when the id is not a student of the organization. The row reuses the account's id,
 * so two requests at the same moment cannot create it twice.
 */
export async function ensureRosterStudent(userId: string, organizationId: string): Promise<string | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, role: 'STUDENT' },
    select: { id: true, email: true, firstName: true, lastName: true },
  });
  if (!user) return null;
  const existing = await prisma.student.findFirst({
    where: { email: { equals: user.email, mode: 'insensitive' }, isActive: true, group: { organizationId } },
    orderBy: { joinedAt: 'desc' },
    select: { id: true },
  });
  if (existing) return existing.id;

  const groupId = `roster-${organizationId}`;
  await prisma.classGroup.upsert({
    where: { id: groupId },
    update: {},
    create: { id: groupId, name: 'All students', organizationId, userId: ROSTER_OWNER },
  });
  const details = { name: `${user.firstName} ${user.lastName}`.trim(), email: user.email, groupId, isActive: true };
  await prisma.student.upsert({ where: { id: user.id }, update: details, create: { id: user.id, rollNo: '', ...details } });
  return user.id;
}

export interface StudyPlanInput {
  /** Roster `Student` id: learning profiles and study plans belong to it, not to the user account. */
  rosterStudentId: string;
  organizationId: string;
  /** Topics where the student's released results were low. */
  weakAreas?: string[];
}

export class LearningIntelligenceService {
  /** Blends a new score into the student's mastery: 70% history, 30% new. The first score stands alone. */
  static async updateMasteryProfile(rosterStudentId: string, latestScorePercentage: number, concept?: string) {
    const score = Math.min(100, Math.max(0, latestScorePercentage));
    const profile = await prisma.studentLearningProfile.findUnique({ where: { studentId: rosterStudentId } });

    const previous = profile?.masteryLevel ?? 0;
    const masteryLevel = previous > 0 ? previous * 0.7 + score * 0.3 : score;

    let weak = toStrings(profile?.weakConcepts);
    let strong = toStrings(profile?.strongConcepts);
    if (concept?.trim()) {
      weak = without(weak, concept);
      strong = without(strong, concept);
      if (score < 60) weak = [concept, ...weak].slice(0, MAX_CONCEPTS);
      else if (score >= 80) strong = [concept, ...strong].slice(0, MAX_CONCEPTS);
    }

    const data = { masteryLevel, knowledgeGrowth: masteryLevel - previous, weakConcepts: weak, strongConcepts: strong };
    return prisma.studentLearningProfile.upsert({
      where: { studentId: rosterStudentId },
      update: data,
      create: { studentId: rosterStudentId, ...data },
    });
  }

  /** Feeds a finished practice quiz into mastery. Does nothing for accounts that are not students. */
  static async recordPracticeResult(userId: string, topic: string, percentage: number): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { organizationId: true },
    });
    const rosterId = user?.organizationId ? await ensureRosterStudent(userId, user.organizationId) : null;
    if (rosterId) await this.updateMasteryProfile(rosterId, percentage, topic);
  }

  static async generateStudyPlan({ rosterStudentId, organizationId, weakAreas = [] }: StudyPlanInput) {
    const profile = await prisma.studentLearningProfile.findUnique({ where: { studentId: rosterStudentId } });

    const topics = [...new Set([...toStrings(profile?.weakConcepts), ...weakAreas])].slice(0, 8);
    const focus = topics.length > 0 ? topics.join(', ') : 'general foundational concepts';
    const context = await retrieveContext(`Study material for ${focus}`, organizationId, 5);

    const planData = await AIOrchestrator.generate({
      intent: 'GenerateQuestionPaper',
      context,
      taskInstructions: `
Generate a personalized study plan for a student.
Topics to work on: ${focus}
Current mastery level: ${Math.round(profile?.masteryLevel ?? 0)}/100

RULES:
1. Recommend specific topics to review, starting with the topics listed above.
2. Provide an estimated total completion time in minutes.
3. Suggest a difficulty target (EASY, MEDIUM or HARD) for the next practice.
4. ${context ? 'Prefer topics covered by the retrieved context.' : 'No course material was retrieved, so do not claim that any specific document exists.'}
`,
      responseFormat: {
        type: 'json_schema',
        json_schema: {
          name: 'study_plan',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              recommendedTopics: { type: 'array', items: { type: 'string' } },
              estimatedTimeMins: { type: 'integer' },
              difficultyTarget: { type: 'string' },
            },
            required: ['title', 'recommendedTopics', 'estimatedTimeMins', 'difficultyTarget'],
          },
        },
      },
    });

    const recommendedTopics = toStrings(planData?.recommendedTopics);
    if (recommendedTopics.length === 0) throw new Error('The AI provider returned a study plan without topics.');

    return prisma.personalizedStudyPlan.create({
      data: {
        studentId: rosterStudentId,
        title: String(planData.title || 'Study plan'),
        recommendedTopics,
        referenceMaterials: { contextRetrieved: Boolean(context) },
        estimatedTimeMins: Math.max(1, Math.round(Number(planData.estimatedTimeMins)) || recommendedTopics.length * 20),
        difficultyTarget: String(planData.difficultyTarget || 'MEDIUM').toUpperCase(),
      },
    });
  }
}
