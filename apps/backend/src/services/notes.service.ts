import prisma from '../config/prisma';
import { aiText, writeTeachingContent } from './ai/teaching-content';

export interface NotesCreateInput {
  title: string;
  subject: string;
  topic: string;
  type: 'SUMMARY' | 'REVISION' | 'FLASHCARDS';
  userId: string;
  organizationId?: string | null;
}

export const createGeneratedNotes = async (input: NotesCreateInput) => {
  const prompt = `You are a professional educational study advisor. Generate detailed student revision notes for:
- Subject: ${input.subject}
- Topic: ${input.topic}
- Note Format: ${input.type} (SUMMARY = comprehensive notes; REVISION = bullet outlines and key formulas; FLASHCARDS = list of Question/Answer flashcards).

Generate high-quality markdown content. Make it clear and structured.

Output JSON format exactly like:
{
  "content": "Detailed generated markdown notes here"
}`;

  const notes = await writeTeachingContent({ intent: 'GenerateNotes', taskInstructions: prompt }, ['content']);

  const note = await prisma.generatedNotes.create({
    data: {
      title: input.title,
      subject: input.subject,
      topic: input.topic,
      type: input.type,
      content: aiText(notes.content),
      userId: input.userId,
      organizationId: input.organizationId ?? null,
    },
  });

  return note;
};

export const listUserNotes = async (userId: string) => {
  return prisma.generatedNotes.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
};

/** Returns the notes only when they belong to `userId`. */
export const getNoteDetails = async (id: string, userId: string) => {
  return prisma.generatedNotes.findFirst({
    where: { id, userId },
  });
};

/** Deletes the notes only when they belong to `userId`; returns whether a row was removed. */
export const deleteNote = async (id: string, userId: string): Promise<boolean> => {
  const { count } = await prisma.generatedNotes.deleteMany({
    where: { id, userId },
  });
  return count > 0;
};
