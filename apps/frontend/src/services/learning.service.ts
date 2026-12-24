import { api } from '@/lib/api';
import { parseStudyPlan, type StudyPlan } from '@/lib/study-plan';

export interface StudentLearningProfile {
  overallMasteryScore: number;
  predictedReadiness: number;
  learningVelocity?: string | null;
  strongConcepts: string[];
  weakConcepts: string[];
}

export const learningService = {
  getStudentProfile: async (studentId: string): Promise<StudentLearningProfile> => {
    const response = await api.get(`/learning/students/${studentId}/profile`);
    return response.data.data;
  },

  /** Null when the student has no plan yet. */
  getStudyPlan: async (studentId: string): Promise<StudyPlan | null> => {
    const response = await api.get(`/learning/students/${studentId}/study-plan`);
    return parseStudyPlan(response.data.data);
  },

  /** Has AI write a new plan, then reads it back in the daily-plan shape. */
  generateStudyPlan: async (studentId: string): Promise<StudyPlan | null> => {
    await api.post(`/learning/study-plans/${studentId}/generate`);
    return learningService.getStudyPlan(studentId);
  },

  /** Saves which topics are ticked with the account, so they follow the student to any device. */
  saveDoneTasks: async (planId: string, done: string[]): Promise<void> => {
    await api.put('/auth/me/preferences', { preferences: { studyPlanDone: { planId, done } } });
  },
};
