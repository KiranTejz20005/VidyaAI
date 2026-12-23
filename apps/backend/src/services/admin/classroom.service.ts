import prisma from '../../config/prisma';

export class ClassroomService {
  static async createClassroom(data: { grade: string; section: string; academicYear?: string; organizationId: string; facultyId?: string }) {
    return prisma.class.create({
      data: {
        grade: data.grade,
        section: data.section || 'A',
        academicYear: data.academicYear || new Date().getFullYear().toString(),
        organizationId: data.organizationId,
        facultyId: data.facultyId || null,
      },
    });
  }

  /** Idempotent: a class with the same grade, section and year is left as it is. */
  static async bulkCreate(data: { startGrade: number; endGrade: number; sections: string[]; academicYear?: string; organizationId: string }) {
    const academicYear = data.academicYear || new Date().getFullYear().toString();
    const existing = await prisma.class.findMany({
      where: { organizationId: data.organizationId, academicYear },
      select: { grade: true, section: true },
    });
    const taken = new Set(existing.map((c) => `${c.grade}|${c.section}`.toLowerCase()));
    const rows: Array<{ grade: string; section: string; academicYear: string; organizationId: string }> = [];
    for (let grade = data.startGrade; grade <= data.endGrade; grade++) {
      for (const section of new Set(data.sections)) {
        if (taken.has(`${grade}|${section}`.toLowerCase())) continue;
        rows.push({ grade: String(grade), section, academicYear, organizationId: data.organizationId });
      }
    }
    return prisma.class.createManyAndReturn({ data: rows });
  }

  static async getClassrooms(organizationId?: string) {
    const classes = await prisma.class.findMany({
      where: organizationId ? { organizationId } : {},
      include: {
        faculty: { select: { firstName: true, lastName: true } },
        _count: { select: { students: true } },
      },
    });

    // Natural sort: 1, 2, 9, 10, 11
    return classes.sort((a, b) => {
      const cmp = a.grade.localeCompare(b.grade, undefined, { numeric: true, sensitivity: 'base' });
      if (cmp === 0) return a.section.localeCompare(b.section);
      return cmp;
    });
  }

  static async getClassroomById(id: string) {
    return prisma.class.findUnique({
      where: { id },
      include: {
        faculty: { select: { id: true, firstName: true, lastName: true } },
        students: {
          select: { id: true, name: true, email: true, rollNo: true }
        }
      },
    });
  }

  static async updateClassroom(id: string, data: { grade?: string; section?: string; academicYear?: string; facultyId?: string }) {
    return prisma.class.update({
      where: { id },
      data,
    });
  }

  static async deleteClassroom(id: string) {
    return prisma.class.delete({
      where: { id },
    });
  }
}
