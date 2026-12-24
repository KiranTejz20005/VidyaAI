import { Request, Response } from 'express';
import { sendSuccess, sendCreated, sendNoContent } from '../common/response';
import { parsePagination, buildPagination } from '../common/pagination';
import { getRequestUserId, orgScope } from '../../security/request-context';
import { UserService, resolveAssignableRole, resolveTargetOrganization, assertNotSelf } from '../../services/admin/user.service';
import { actorFromRequest } from '../../services/admin/admin-scope';
import { OrganizationService } from '../../services/admin/organization.service';
import { BillingService } from '../../services/admin/billing.service';
import { AuditService } from '../../services/audit.service';
import prisma from '../../config/prisma';
import {
  serializeDashboard,
  serializeUser,
  serializeOrganization,
  serializeAuditLog,
  serializeSystemSettings,
  serializeSubscription,
  serializePlatformUsage,
} from './serializers';

export const getDashboard = async (_req: Request, res: Response): Promise<void> => {
  const [totalUsers, totalOrganizations, activeSessions, subscriptions, pendingInvites] =
    await Promise.all([
      prisma.user.count(),
      prisma.organization.count(),
      prisma.session.count({ where: { isActive: true, expiresAt: { gte: new Date() } } }),
      prisma.subscription.count(),
      prisma.invitation.count({ where: { status: 'PENDING' } }),
    ]);

  sendSuccess(res, {
    data: serializeDashboard({
      totalUsers,
      totalOrganizations,
      activeUsers: activeSessions,
      subscriptions,
      pendingInvites,
    }),
  });
};

export const listUsers = async (req: Request, res: Response): Promise<void> => {
  const { page, limit, sort, order, search } = parsePagination(req);

  const where: any = { ...orgScope(req) };
  if (search) {
    where.OR = [
      { email: { contains: search, mode: 'insensitive' } },
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { [sort]: order },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        organization: { select: { name: true } },
        department: { select: { name: true } },
      },
    }),
    prisma.user.count({ where }),
  ]);

  sendSuccess(res, {
    data: users.map(serializeUser),
    pagination: buildPagination(page, limit, total),
  });
};

export const createUser = async (req: Request, res: Response): Promise<void> => {
  const actor = actorFromRequest(req);
  const role = resolveAssignableRole(actor, req.body.role);
  const organizationId = resolveTargetOrganization(actor, role, req.body.organizationId);
  const { user, tempPassword } = await UserService.createUser({ ...req.body, role, organizationId });

  await AuditService.logAuditEvent({
    userId: getRequestUserId(req),
    organizationId: user.organizationId ?? undefined,
    action: 'USER_CREATED',
    entity: 'User',
    entityId: user.id,
    metadata: { email: user.email, role: user.role },
  });

  sendCreated(res, { ...serializeUser(user), tempPassword }, 'User created');
};

export const updateUser = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const user = await UserService.updateUser(actorFromRequest(req), id, req.body);

  sendSuccess(res, { data: serializeUser(user), message: 'User updated' });
};

export const deactivateUser = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const actor = actorFromRequest(req);
  const target = await UserService.findManageableUser(actor, id);
  assertNotSelf(actor, id, 'deactivate');
  await UserService.deleteUser(id);

  await AuditService.logAuditEvent({
    userId: getRequestUserId(req),
    organizationId: target.organizationId ?? undefined,
    action: 'USER_DEACTIVATED',
    entity: 'User',
    entityId: id,
  });

  sendNoContent(res);
};

export const changeUserRole = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { role } = req.body;

  const user = await UserService.updateUser(actorFromRequest(req), id, { role });

  await AuditService.logAuditEvent({
    userId: getRequestUserId(req),
    organizationId: user.organizationId ?? undefined,
    action: 'USER_ROLE_CHANGED',
    entity: 'User',
    entityId: id,
    metadata: { newRole: role },
  });

  sendSuccess(res, { data: serializeUser(user), message: 'User role updated' });
};

export const listOrganizations = async (req: Request, res: Response): Promise<void> => {
  const { page, limit } = parsePagination(req);

  const [orgs, total] = await Promise.all([
    prisma.organization.findMany({
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        _count: { select: { users: true, departments: true } },
      },
    }),
    prisma.organization.count(),
  ]);

  sendSuccess(res, {
    data: orgs.map(serializeOrganization),
    pagination: buildPagination(page, limit, total),
  });
};

export const createOrganization = async (req: Request, res: Response): Promise<void> => {
  const { organization: org, tempPassword } = await OrganizationService.createOrganization(req.body);

  await AuditService.logAuditEvent({
    userId: getRequestUserId(req),
    organizationId: org.id,
    action: 'ORGANIZATION_CREATED',
    entity: 'Organization',
    entityId: org.id,
    metadata: { name: org.name },
  });

  sendCreated(res, { ...serializeOrganization(org), adminTempPassword: tempPassword }, 'Organization created');
};

export const updateOrganization = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const org = await OrganizationService.updateOrganization(actorFromRequest(req), id, req.body);

  sendSuccess(res, { data: serializeOrganization(org), message: 'Organization updated' });
};

export const getAuditLogs = async (req: Request, res: Response): Promise<void> => {
  const { page, limit, search } = parsePagination(req);

  const where: any = { ...orgScope(req) };
  if (search) {
    where.OR = [
      { action: { contains: search, mode: 'insensitive' } },
      { entity: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
  ]);

  sendSuccess(res, {
    data: logs.map(serializeAuditLog),
    pagination: buildPagination(page, limit, total),
  });
};

export const getSystemSettings = async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, {
    data: serializeSystemSettings({
      allowRegistration: true,
      maxUploadSizeMb: 50,
      maintenanceMode: false,
      defaultLanguage: 'en',
      features: { aiTutor: true, copilot: true, analytics: true },
    }),
  });
};

export const updateSystemSettings = async (req: Request, res: Response): Promise<void> => {
  const settings = {
    allowRegistration: req.body.allowRegistration ?? true,
    maxUploadSizeMb: req.body.maxUploadSizeMb ?? 50,
    maintenanceMode: req.body.maintenanceMode ?? false,
    defaultLanguage: req.body.defaultLanguage ?? 'en',
    features: req.body.features ?? { aiTutor: true, copilot: true, analytics: true },
  };

  sendSuccess(res, { data: serializeSystemSettings(settings), message: 'System settings updated' });
};

export const getSubscriptions = async (_req: Request, res: Response): Promise<void> => {
  const subs = await BillingService.getSubscriptions();

  sendSuccess(res, { data: subs.map(serializeSubscription) });
};

export const getPlatformUsage = async (_req: Request, res: Response): Promise<void> => {
  const [totalRequests, activeUsers, totalOrganizations, tokenAgg, storageAgg] = await Promise.all([
    prisma.promptExecution.count(),
    prisma.session.count({ where: { isActive: true, expiresAt: { gte: new Date() } } }),
    prisma.organization.count(),
    prisma.promptExecution.aggregate({
      _sum: { tokensPrompt: true, tokensCompletion: true },
    }),
    prisma.storedFile.aggregate({ _sum: { sizeBytes: true } }),
  ]);

  const aiTokensUsed =
    (tokenAgg._sum.tokensPrompt ?? 0) + (tokenAgg._sum.tokensCompletion ?? 0);
  const storageUsedGb = (storageAgg._sum.sizeBytes ?? 0) / 1024 ** 3;

  sendSuccess(res, {
    data: serializePlatformUsage({
      totalRequests,
      activeUsers,
      totalOrganizations,
      storageUsedGb,
      aiTokensUsed,
      apiCallsByEndpoint: {},
    }),
  });
};
