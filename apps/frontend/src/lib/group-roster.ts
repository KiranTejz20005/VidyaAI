/** One row of GET /groups/eligible-students. `id` is the user id, not the class-roster id. */
export interface EligibleStudentRow {
  id: string;
  userId?: string | null;
  classStudentId?: string | null;
  name: string;
  email?: string | null;
  rollNo?: string | null;
  classId?: string | null;
  class?: { grade?: string | null; section?: string | null } | null;
}

export interface EligibleStudent {
  userId: string;
  classStudentId: string | null;
  name: string;
  email: string;
  rollNo: string;
  className: string;
}

export interface GroupStudent {
  id: string;
  name: string;
  rollNo?: string | null;
  email?: string | null;
  classStudentId?: string | null;
}

export interface GroupStudentPayload {
  userId: string;
  classStudentId?: string;
  name: string;
  rollNo: string;
  email: string;
}

export function toEligibleStudent(row: EligibleStudentRow): EligibleStudent {
  const className = [row.class?.grade, row.class?.section].filter(Boolean).join(' - ');
  return {
    userId: row.userId || row.id,
    classStudentId: row.classStudentId || null,
    name: row.name,
    email: row.email ?? '',
    // The API sends the literal 'N/A' for students who are on no class roster.
    rollNo: row.rollNo && row.rollNo !== 'N/A' ? row.rollNo : '',
    className,
  };
}

export function toGroupStudentPayload(student: EligibleStudent): GroupStudentPayload {
  return {
    userId: student.userId,
    ...(student.classStudentId ? { classStudentId: student.classStudentId } : {}),
    name: student.name,
    rollNo: student.rollNo,
    email: student.email,
  };
}

const normalizeEmail = (email?: string | null) => (email ?? '').trim().toLowerCase();

/** Students not in the group yet. Group rows carry no user id, so match on roster id, then e-mail. */
export function studentsNotInGroup(eligible: EligibleStudent[], current: GroupStudent[]): EligibleStudent[] {
  const rosterIds = new Set(current.map((s) => s.classStudentId).filter(Boolean));
  const emails = new Set(current.map((s) => normalizeEmail(s.email)).filter(Boolean));
  return eligible.filter(
    (s) => !(s.classStudentId && rosterIds.has(s.classStudentId)) && !emails.has(normalizeEmail(s.email)),
  );
}

export function searchStudents(students: EligibleStudent[], query: string): EligibleStudent[] {
  const q = query.trim().toLowerCase();
  if (!q) return students;
  return students.filter((s) =>
    [s.name, s.email, s.rollNo, s.className].some((field) => field.toLowerCase().includes(q)),
  );
}

export function describeStudent(student: { rollNo?: string | null; className?: string; email?: string | null }): string {
  const parts = [student.rollNo, student.className].filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : student.email || 'No roll number';
}
