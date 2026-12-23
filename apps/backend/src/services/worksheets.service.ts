import prisma from '../config/prisma';
import { aiText, writeTeachingContent } from './ai/teaching-content';

export interface WorksheetCreateInput {
  title: string;
  subject: string;
  topic: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  userId: string;
  organizationId?: string | null;
}

export const createWorksheet = async (input: WorksheetCreateInput) => {
  const prompt = `You are a professional teacher assistant. Generate a student Worksheet and a separate Answer Key for the following parameters:
- Subject: ${input.subject}
- Topic: ${input.topic}
- Difficulty Level: ${input.difficulty}

Generate:
1. Worksheet Questions: Provide 5 clear questions of various types (MCQ, short answer, fill-in-the-blank) matching the difficulty level.
2. Answer Key: Provide step-by-step solutions, explanations, and ideal answers for each question.

Output JSON format exactly like:
{
  "content": "Detailed markdown format of the student worksheet (without answers)",
  "answerKey": "Detailed markdown format of the teacher answer key & solutions"
}`;

  const sheet = await writeTeachingContent({ intent: 'GenerateWorksheet', taskInstructions: prompt }, ['content', 'answerKey']);

  const worksheet = await prisma.worksheet.create({
    data: {
      title: input.title,
      subject: input.subject,
      topic: input.topic,
      difficulty: input.difficulty,
      content: aiText(sheet.content),
      answerKey: aiText(sheet.answerKey),
      userId: input.userId,
      organizationId: input.organizationId ?? null,
    },
  });

  return worksheet;
};

export const listWorksheets = async (userId: string) => {
  return prisma.worksheet.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
};

/** Returns the worksheet only when it belongs to `userId`. */
export const getWorksheetDetails = async (id: string, userId: string) => {
  return prisma.worksheet.findFirst({
    where: { id, userId },
  });
};

/** Deletes the worksheet only when it belongs to `userId`; returns whether a row was removed. */
export const deleteWorksheet = async (id: string, userId: string): Promise<boolean> => {
  const { count } = await prisma.worksheet.deleteMany({
    where: { id, userId },
  });
  return count > 0;
};
