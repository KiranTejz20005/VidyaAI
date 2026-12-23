import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import prisma from '../config/prisma';

const router = Router();

// Mounted at /api/v1/teacher (routes/index.ts). FE TeacherDashboard → GET /dashboard/stats.
// Existing teacher.routes — ADMIN was 403 (authorize TEACHER-only). Schemas: Section/Class/Enrollment.
// User: Forbidden Insufficient privileges + fix all issues ASAP.
router.use(authenticate);
router.use(authorize(['TEACHER', 'FACULTY', 'ADMIN']));

// Teacher Dashboard Stats
router.get('/dashboard/stats', asyncHandler(async (req, res) => {
  const data = await getTeacherDashboard(getRequestUserId(req), requireRequestOrgId(req));
  res.json({ success: true, data });
}));

import { uploadMiddleware } from '../middlewares/upload.middleware';
import { ingestionQueue } from '../queues/ingestion.queue';
import { getRequestUserId, requireRequestOrgId } from '../security/request-context';
import { getTeacherDashboard } from '../services/teacher-dashboard.service';
import { saveKnowledgeFile } from '../services/submission-file.service';
import { listClasses, getClassRegister, saveClassRegister } from '../controllers/attendance.controller';

// POST /upload-material
router.post('/upload-material', uploadMiddleware.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) {
    res.status(400).json({ success: false, error: 'No file uploaded' });
    return;
  }
  
  const orgId = requireRequestOrgId(req);
  const { originalname: filename } = req.file;

  // A tracked document, so the teacher can see whether indexing succeeded.
  const document = await prisma.knowledgeDocument.create({
    data: { filename, fileUrl: await saveKnowledgeFile(req.file, orgId), organizationId: orgId, status: 'GENERATING' },
    select: { id: true, filename: true, status: true },
  });
  await ingestionQueue.add('process-document', { documentId: document.id, userId: getRequestUserId(req) });

  res.json({ success: true, message: 'File uploaded and queued for processing', data: document });
}));

router.get('/attendance/classes', asyncHandler(listClasses));
router.get('/attendance', asyncHandler(getClassRegister));
router.post('/attendance', asyncHandler(saveClassRegister));

// POST /announcements - Create a new announcement for classes
router.post('/announcements', asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  const orgId = req.user?.organizationId;
  const { title, message, audience } = req.body;

  if (!userId || !orgId) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }

  const post = await prisma.communityPost.create({
    data: {
      title,
      content: message,
      type: 'ANNOUNCEMENT',
      authorId: userId,
      organizationId: orgId,
      visibility: 'ORG_ONLY',
      tags: [audience]
    }
  });

  res.json({ success: true, data: post });
}));

// GET /announcements - Fetch teacher's announcements
router.get('/announcements', asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  const orgId = req.user?.organizationId;

  if (!userId) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }

  const posts = await prisma.communityPost.findMany({
    where: {
      authorId: userId,
      type: 'ANNOUNCEMENT',
      ...(orgId ? { organizationId: orgId } : {})
    },
    orderBy: { createdAt: 'desc' }
  });

  const formatted = posts.map(p => {
    let audience = 'All Enrolled Students';
    if (p.tags && Array.isArray(p.tags) && p.tags.length > 0) {
      audience = String(p.tags[0]);
    }
    return {
      id: p.id,
      title: p.title || '',
      message: p.content,
      audience,
      date: p.createdAt.toISOString()
    };
  });

  res.json({ success: true, data: formatted });
}));

// PUT /announcements/:id - Update an announcement
router.put('/announcements/:id', asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  const { id } = req.params;
  const { title, message, audience } = req.body;

  if (!userId) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }

  // Ensure the post exists and belongs to the teacher
  const existing = await prisma.communityPost.findUnique({ where: { id } });
  if (!existing || existing.authorId !== userId) {
    res.status(404).json({ success: false, error: 'Announcement not found or unauthorized' });
    return;
  }

  const updated = await prisma.communityPost.update({
    where: { id },
    data: {
      title,
      content: message,
      ...(audience ? { tags: [audience] } : {})
    }
  });

  res.json({ success: true, data: updated });
}));

// DELETE /announcements/:id - Delete an announcement
router.delete('/announcements/:id', asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  const { id } = req.params;

  if (!userId) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }

  const existing = await prisma.communityPost.findUnique({ where: { id } });
  if (!existing || existing.authorId !== userId) {
    res.status(404).json({ success: false, error: 'Announcement not found or unauthorized' });
    return;
  }

  await prisma.communityPost.delete({ where: { id } });
  res.json({ success: true, message: 'Announcement deleted successfully' });
}));

// GET /obe - Fetch OBE data
router.get('/obe', asyncHandler(async (req, res) => {
  const orgId = req.user?.organizationId;
  
  if (!orgId) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }

  const [courseOutcomes, programOutcomes, mappingsRaw] = await Promise.all([
    prisma.courseOutcome.findMany({ where: { organizationId: orgId } }),
    prisma.programOutcome.findMany({ where: { organizationId: orgId } }),
    prisma.coPoMapping.findMany()
  ]);

  const coIds = courseOutcomes.map(co => co.id);
  const poIds = programOutcomes.map(po => po.id);

  // Filter mappings for these COs and POs
  const mappings = mappingsRaw.filter(m => coIds.includes(m.coId) && poIds.includes(m.poId));

  // Build the matrix
  const mappingMatrix: Record<string, Record<string, number | null>> = {};
  for (const co of courseOutcomes) {
    mappingMatrix[co.code] = {};
    for (const po of programOutcomes) {
      const mapping = mappings.find(m => m.coId === co.id && m.poId === po.id);
      mappingMatrix[co.code][po.code] = mapping ? mapping.weightage : null;
    }
  }

  res.json({
    success: true,
    data: {
      courseOutcomes: courseOutcomes.map(co => ({ id: co.code, desc: co.description, bloom: co.bloomLevel })),
      programOutcomes: programOutcomes.map(po => po.code),
      mapping: mappingMatrix
    }
  });
}));

// GET /students - Returns students in the organization for the teacher
router.get('/students', asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  const orgId = req.user?.activeOrganizationId || req.user?.organizationId;
  
  if (!userId || !orgId) {
    res.status(401).json({ success: false, error: 'Unauthorized' });
    return;
  }

  const [users, classStudentsRaw] = await Promise.all([
    prisma.user.findMany({
      where: { 
        role: 'STUDENT',
        organizationId: orgId
      },
      select: { id: true, firstName: true, lastName: true, email: true },
      take: 1000,
    }),
    prisma.classStudent.findMany({
      where: { class: { organizationId: orgId } }
    })
  ]);

  const students = users.map(u => {
    const cs = classStudentsRaw.find(c => c.email === u.email);
    return {
      id: u.id,
      name: `${u.firstName} ${u.lastName}`,
      email: u.email,
      rollNo: cs ? cs.rollNo : 'N/A',
      status: 'NONE' // Used for attendance frontend state
    };
  });

  students.sort((a, b) => {
    if (a.rollNo === 'N/A') return 1;
    if (b.rollNo === 'N/A') return -1;
    return a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true, sensitivity: 'base' });
  });
  
  res.json({ success: true, data: students });
}));

export default router;

