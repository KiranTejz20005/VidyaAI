import { Request, Response } from 'express';
import { sendSuccess, sendNoContent, sendNotFound } from '../common/response';
import { parsePagination, buildPagination } from '../common/pagination';
import { getRequestUserId } from '../../security/request-context';
import { markNotificationAsRead } from '../../services/notification.service';
import prisma from '../../config/prisma';
import {
  serializeNotification,
  serializeUnreadCount,
  serializePreferences,
} from './serializers';

export const listNotifications = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);
  const { page, limit } = parsePagination(req);

  const total = await prisma.notification.count({ where: { userId } });

  const notifications = await prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * limit,
    take: limit,
  });

  sendSuccess(res, {
    data: notifications.map(serializeNotification),
    pagination: buildPagination(page, limit, total),
  });
};

export const getUnreadCount = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);

  const count = await prisma.notification.count({
    where: { userId, isRead: false },
  });

  sendSuccess(res, { data: serializeUnreadCount(count) });
};

export const markAsRead = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);
  const { id } = req.params;

  const result = await markNotificationAsRead(id, userId);

  if (result.count === 0) {
    sendNotFound(res, 'Notification not found');
    return;
  }

  sendSuccess(res, { data: { id }, message: 'Notification marked as read' });
};

export const markAllAsRead = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);

  await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });

  sendSuccess(res, { data: null, message: 'All notifications marked as read' });
};

export const deleteNotification = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);
  const { id } = req.params;

  const result = await prisma.notification.deleteMany({
    where: { id, userId },
  });

  if (result.count === 0) {
    sendNotFound(res, 'Notification not found');
    return;
  }

  sendNoContent(res);
};

export const savePreferences = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);
  const { emailNotifications, pushNotifications, digestFrequency, types } = req.body;

  // `preferences` also holds the user's other settings (theme, class, roll number), so merge into it.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { preferences: true } });
  const current = user?.preferences && typeof user.preferences === 'object' && !Array.isArray(user.preferences) ? user.preferences : {};
  const changes = Object.fromEntries(
    Object.entries({ emailNotifications, pushNotifications, digestFrequency, types }).filter(([, value]) => value !== undefined),
  );
  const prefs = { ...current, ...changes };

  await prisma.user.update({ where: { id: userId }, data: { preferences: prefs } });

  sendSuccess(res, { data: serializePreferences(prefs), message: 'Preferences saved' });
};

export const getPreferences = async (req: Request, res: Response): Promise<void> => {
  const userId = getRequestUserId(req);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { preferences: true },
  });

  sendSuccess(res, { data: serializePreferences(user?.preferences) });
};
