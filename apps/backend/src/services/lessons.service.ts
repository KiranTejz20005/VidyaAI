import prisma from '../config/prisma';
import { aiList, aiText, writeTeachingContent } from './ai/teaching-content';

export interface LessonCreateInput {
  title: string;
  subject: string;
  grade: string;
  duration: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  objectives: string;
  userId: string;
  organizationId?: string | null;
}

export const createLessonPlan = async (input: LessonCreateInput) => {
  const prompt = `You are a professional educational curriculum designer. Create a highly detailed ${input.duration} Lesson Plan for the following parameters:
- Subject: ${input.subject}
- Grade Level: ${input.grade}
- Topic Title: ${input.title}
- Specific Objectives: ${input.objectives}

Generate a comprehensive lesson structure containing:
1. Learning Objectives (aligned with Bloom Taxonomy)
2. Day-by-Day / Stage schedule and timelines
3. Creative Classroom Activities (individual and group)
4. Comprehensive Assessments and quizzes
5. Homework and additional study material.

Output JSON format exactly like:
{
  "objectives": "string description",
  "activities": ["list", "of", "activities"],
  "assessments": ["list", "of", "assessments"],
  "content": "Full detailed lesson plan body in beautifully styled markdown format"
}`;

  const plan = await writeTeachingContent({ intent: 'GenerateLessonPlan', taskInstructions: prompt }, ['content']);

  const lessonPlan = await prisma.lessonPlan.create({
    data: {
      title: input.title,
      subject: input.subject,
      grade: input.grade,
      duration: input.duration,
      objectives: aiText(plan.objectives) || input.objectives,
      activities: aiList(plan.activities),
      assessments: aiList(plan.assessments),
      content: aiText(plan.content),
      userId: input.userId,
      organizationId: input.organizationId ?? null,
    },
  });

  return lessonPlan;
};

export const listUserLessonPlans = async (userId: string) => {
  return prisma.lessonPlan.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
};

/** Returns the plan only when it belongs to `userId`. */
export const getLessonPlanDetails = async (id: string, userId: string) => {
  return prisma.lessonPlan.findFirst({
    where: { id, userId },
  });
};

/** Deletes the plan only when it belongs to `userId`; returns whether a row was removed. */
export const deleteLessonPlan = async (id: string, userId: string): Promise<boolean> => {
  const { count } = await prisma.lessonPlan.deleteMany({
    where: { id, userId },
  });
  return count > 0;
};
