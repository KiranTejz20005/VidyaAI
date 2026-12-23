import { Request, Response } from 'express';
import { logger } from '../../utils/logger';
import { getRequestOrgId, isSuperAdmin } from '../../security/request-context';
import { OrganizationService } from '../../services/admin/organization.service';
import { actorFromRequest } from '../../services/admin/admin-scope';
import { DepartmentService } from '../../services/admin/department.service';
import { sendSuccess, sendCreated, sendError, sendNotFound, sendBadRequest } from '../common/response';
import { createOrganizationSchema, updateOrganizationSchema, createDepartmentSchema } from './validators';
import { serializeOrganization, serializeOrganizationDetail, serializeDepartment, serializeOrganizationUsage } from './serializers';

/**
 * Only a SUPER_ADMIN may address an organization other than their own. Anyone
 * else gets "not found" for foreign ids so tenants cannot be enumerated.
 */
function canAccessOrganization(req: Request, orgId: string): boolean {
  return isSuperAdmin(req.user?.role) || orgId === getRequestOrgId(req);
}

export const listOrganizations = async (req: Request, res: Response): Promise<void> => {
  try {
    const all = await OrganizationService.getOrganizations();
    const orgs = isSuperAdmin(req.user?.role) ? all : all.filter((o: { id: string }) => canAccessOrganization(req, o.id));
    sendSuccess(res, { data: orgs.map(serializeOrganization) });
  } catch (error: any) {
    logger.error({ err: error }, '[listOrganizations]');
    sendError(res, { error: 'Failed to fetch organizations', statusCode: 500 });
  }
};

export const getOrganization = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!id) {
      sendBadRequest(res, 'Organization ID is required');
      return;
    }
    if (!canAccessOrganization(req, id)) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const org = await OrganizationService.getOrganizationById(id);
    if (!org) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    sendSuccess(res, { data: serializeOrganizationDetail(org) });
  } catch (error: any) {
    logger.error({ err: error }, '[getOrganization]');
    sendError(res, { error: 'Failed to fetch organization', statusCode: 500 });
  }
};

export const createOrganization = async (req: Request, res: Response): Promise<void> => {
  try {
    const { body } = createOrganizationSchema.parse({ body: req.body });
    const { organization, tempPassword } = await OrganizationService.createOrganization(body);
    sendCreated(
      res,
      { ...serializeOrganization(organization as Record<string, unknown>), adminTempPassword: tempPassword },
      'Organization created successfully',
    );
  } catch (error: any) {
    logger.error({ err: error }, '[createOrganization]');
    sendError(res, { error: 'Failed to create organization', statusCode: 500 });
  }
};

export const updateOrganization = async (req: Request, res: Response): Promise<void> => {
  try {
    const { params, body } = updateOrganizationSchema.parse({ params: req.params, body: req.body });
    if (!canAccessOrganization(req, params.id)) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const org = await OrganizationService.getOrganizationById(params.id);
    if (!org) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const updated = await OrganizationService.updateOrganization(actorFromRequest(req), params.id, body);
    sendSuccess(res, { data: serializeOrganization(updated as Record<string, unknown>), message: 'Organization updated successfully' });
  } catch (error: any) {
    logger.error({ err: error }, '[updateOrganization]');
    sendError(res, { error: 'Failed to update organization', statusCode: 500 });
  }
};

export const deactivateOrganization = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!id) {
      sendBadRequest(res, 'Organization ID is required');
      return;
    }
    const org = await OrganizationService.getOrganizationById(id);
    if (!org) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    await OrganizationService.suspendOrganization(id, true);
    sendSuccess(res, { data: null, message: 'Organization deactivated successfully' });
  } catch (error: any) {
    logger.error({ err: error }, '[deactivateOrganization]');
    sendError(res, { error: 'Failed to deactivate organization', statusCode: 500 });
  }
};

export const listDepartments = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!id) {
      sendBadRequest(res, 'Organization ID is required');
      return;
    }
    if (!canAccessOrganization(req, id)) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const departments = await DepartmentService.getDepartments(id);
    sendSuccess(res, { data: departments.map(serializeDepartment) });
  } catch (error: any) {
    logger.error({ err: error }, '[listDepartments]');
    sendError(res, { error: 'Failed to fetch departments', statusCode: 500 });
  }
};

export const createDepartment = async (req: Request, res: Response): Promise<void> => {
  try {
    const { params, body } = createDepartmentSchema.parse({ params: req.params, body: req.body });
    if (!canAccessOrganization(req, params.id)) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const org = await OrganizationService.getOrganizationById(params.id);
    if (!org) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const dept = await DepartmentService.createDepartment({
      ...body,
      organizationId: params.id,
    });
    sendCreated(res, serializeDepartment(dept as Record<string, unknown>), 'Department created successfully');
  } catch (error: any) {
    logger.error({ err: error }, '[createDepartment]');
    sendError(res, { error: 'Failed to create department', statusCode: 500 });
  }
};

export const getOrganizationUsage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!id) {
      sendBadRequest(res, 'Organization ID is required');
      return;
    }
    if (!canAccessOrganization(req, id)) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const org = await OrganizationService.getOrganizationById(id);
    if (!org) {
      sendNotFound(res, 'Organization not found');
      return;
    }
    const usage = await OrganizationService.getOrganizationAnalytics(id);
    sendSuccess(res, { data: serializeOrganizationUsage(usage as Record<string, unknown>) });
  } catch (error: any) {
    logger.error({ err: error }, '[getOrganizationUsage]');
    sendError(res, { error: 'Failed to fetch organization usage', statusCode: 500 });
  }
};
