import { Request, Response } from 'express';
import { ChatService } from '../services/chat.service';
import { tenantScope } from '../security/tenant-scope';

const MAX_PAGE_SIZE = 100;
const MAX_MESSAGE_LENGTH = 4000;
const MAX_ATTACHMENTS = 10;
const MAX_CONVERSATION_ID_LENGTH = 200;

function clampLimit(raw: unknown, fallback: number): number {
  const parsed = parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, MAX_PAGE_SIZE);
}

export const getMessages = async (req: Request, res: Response): Promise<void> => {
  const conversationId = req.params.conversationId;
  const limit = clampLimit(req.query.limit, MAX_PAGE_SIZE);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;

  const messages = await ChatService.getMessages(conversationId, req.user!.id, limit, cursor);
  res.status(200).json({ status: 'success', data: messages });
};

export const getConversations = async (req: Request, res: Response): Promise<void> => {
  const reqAuth = req as any;
  const userId = reqAuth.user?.id;
  if (!userId) {
    res.status(401).json({ status: 'error', message: 'Unauthorized' });
    return;
  }

  const conversations = await ChatService.getConversations(userId);
  res.status(200).json({ status: 'success', data: conversations });
};

export const getOrgUsers = async (req: Request, res: Response): Promise<void> => {
  const reqAuth = req as any;
  const userId = reqAuth.user?.id;
  const orgId = reqAuth.user?.organizationId || null;

  if (!userId) {
    res.status(401).json({ status: 'error', message: 'Unauthorized' });
    return;
  }

  const users = await ChatService.getOrgUsers(orgId, userId);
  res.status(200).json({ status: 'success', data: users });
};

export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  const reqAuth = req as any;
  const userId = reqAuth.user?.id;
  const { conversationId, message, attachments } = req.body;

  if (!userId) {
    res.status(401).json({ status: 'error', message: 'Unauthorized' });
    return;
  }

  if (!conversationId || !message) {
    res.status(400).json({ status: 'error', message: 'Missing conversationId or message' });
    return;
  }

  if (
    typeof conversationId !== 'string' ||
    conversationId.length > MAX_CONVERSATION_ID_LENGTH ||
    typeof message !== 'string' ||
    message.length > MAX_MESSAGE_LENGTH ||
    (attachments !== undefined && (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENTS))
  ) {
    res.status(400).json({ status: 'error', message: 'Invalid conversationId, message or attachments' });
    return;
  }

  const saved = await ChatService.saveMessage(conversationId, userId, message, attachments || [], tenantScope(req));
  res.status(200).json({ status: 'success', data: saved });
};
