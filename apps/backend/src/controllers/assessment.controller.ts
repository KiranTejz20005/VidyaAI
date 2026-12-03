import { Request, Response } from 'express';
import prisma from '../config/prisma';
import { getRequestUserId, isStudentRole, orgScope, requireRequestOrgId } from '../security/request-context';

export const createAssessment = async (req: Request, res: Response) => {
  try {
    const { title, subjectId, totalMarks } = req.body;
    // Author and tenant come only from the verified token, never from the body.
    const authorId = getRequestUserId(req);
    const organizationId = requireRequestOrgId(req);
    
    const assessment = await prisma.assessment.create({
      data: {
        title,
        subjectId,
        totalMarks: parseInt(totalMarks) || 100,
        authorId,
        organizationId,
        status: 'DRAFT'
      }
    });

    res.status(201).json({ success: true, data: assessment });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to create assessment' });
  }
};

export const getAssessments = async (req: Request, res: Response) => {
  try {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const skip = Math.max(0, parseInt(req.query.skip as string) || 0);
    const subjectId = req.query.subject as string;
    const whereClause: any = { ...orgScope(req) };
    if (subjectId) whereClause.subjectId = subjectId;
    // Students never see unreleased drafts.
    if (isStudentRole(req.user?.role)) whereClause.status = { not: 'DRAFT' };

    const assessments = await prisma.assessment.findMany({
      where: whereClause,
      take: limit,
      skip: skip,
      orderBy: { createdAt: 'desc' },
      include: {
        author: { select: { firstName: true, lastName: true } },
        _count: { select: { questions: true } }
      }
    });
    res.json({ success: true, data: assessments });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch assessments' });
  }
};
