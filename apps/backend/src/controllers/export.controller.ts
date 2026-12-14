import { Request, Response } from 'express';
import prisma from '../config/prisma';
import { normalizeRole } from '../security/request-context';
import { buildAssessmentDocx, buildAssessmentPdf, type ExportAssessment } from '../services/assessment-export.service';
import { logger } from '../utils/logger';

async function exportAssessment(req: Request, res: Response, format: 'pdf' | 'docx') {
  try {
    const { assessmentId } = req.params;
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, error: 'Authentication required' });
      return;
    }
    const role = normalizeRole(user.role);
    // Tenant scope always applies except for SUPER_ADMIN; TEACHERs only see their own.
    const scope: Record<string, string> = {};
    if (role !== 'SUPER_ADMIN') {
      scope.organizationId = user.activeOrganizationId || user.organizationId || '';
      if (role === 'TEACHER') scope.authorId = user.id;
    }

    const assessment = await prisma.assessment.findFirst({
      where: { id: assessmentId, ...scope },
      include: { questions: { include: { question: true }, orderBy: { order: 'asc' } } },
    });
    if (!assessment) {
      res.status(404).json({ success: false, error: 'Assessment not found' });
      return;
    }

    const data: ExportAssessment = {
      title: assessment.title,
      totalMarks: assessment.totalMarks,
      questions: assessment.questions.map((aq) => ({
        content: aq.question.content,
        options: aq.question.options,
        answer: aq.question.answer,
        marks: aq.marks,
      })),
    };
    const includeAnswers = req.query.answers === 'true';

    const buffer = format === 'pdf' ? await buildAssessmentPdf(data, includeAnswers) : await buildAssessmentDocx(data, includeAnswers);
    const safeName = assessment.title.replace(/[^a-zA-Z0-9\-_]+/g, '-').slice(0, 60) || 'assessment';
    res.setHeader(
      'Content-Type',
      format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}${includeAnswers ? '-key' : ''}.${format}"`);
    res.send(buffer);
  } catch (error) {
    logger.error(`[Export] ${format} export failed: ${error instanceof Error ? error.message : String(error)}`);
    res.status(500).json({ success: false, error: 'Failed to export assessment' });
  }
}

export const exportAssessmentPdf = (req: Request, res: Response) => exportAssessment(req, res, 'pdf');
export const exportAssessmentDocx = (req: Request, res: Response) => exportAssessment(req, res, 'docx');
