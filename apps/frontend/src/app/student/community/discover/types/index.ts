export interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
}

export type RoleFilter = 'ALL' | 'STUDENT' | 'TEACHER' | 'ADMIN';
