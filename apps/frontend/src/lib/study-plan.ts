export interface StudyTask {
  title: string;
  subject: string;
  estimatedMinutes: number;
  difficulty: string;
  learningOutcome: string;
}

export interface StudyPlan {
  id: string;
  title: string;
  createdAt: string;
  difficultyTarget: string;
  estimatedTimeMins: number;
  tasks: StudyTask[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const minutes = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
};

/** Null means the student has no plan yet, which is different from a plan with nothing left to do. */
export function parseStudyPlan(data: unknown): StudyPlan | null {
  if (!isRecord(data) || !text(data.id)) return null;
  const tasks = (Array.isArray(data.dailyPlan) ? data.dailyPlan : [])
    .filter(isRecord)
    .map((task) => ({
      title: text(task.title),
      subject: text(task.subject),
      estimatedMinutes: minutes(task.estimatedMinutes),
      difficulty: text(task.difficulty).toUpperCase(),
      learningOutcome: text(task.learningOutcome),
    }))
    .filter((task) => task.title);
  return {
    id: text(data.id),
    title: text(data.title) || 'Study plan',
    createdAt: text(data.createdAt),
    difficultyTarget: text(data.difficultyTarget).toUpperCase(),
    estimatedTimeMins: minutes(data.estimatedTimeMins) || tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0),
    tasks,
  };
}

/** Ticked topics, saved with the account as `preferences.studyPlanDone`. Ticks of an older plan do not count. */
export function readDoneTasks(saved: unknown, plan: StudyPlan): string[] {
  if (!isRecord(saved) || saved.planId !== plan.id || !Array.isArray(saved.done)) return [];
  const titles = new Set(plan.tasks.map((task) => task.title));
  return saved.done.filter((title): title is string => typeof title === 'string' && titles.has(title));
}
