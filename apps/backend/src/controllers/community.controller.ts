import { Request, Response } from 'express';
import { CommunityService } from '../services/community.service';
import { z } from 'zod';
import { isStudentRole } from '../security/request-context';
import { emitToGroup } from '../sockets/socket.server';
import {
  CommunityInviteError,
  MAX_EMAILS_PER_REQUEST,
  cancelMyInvitation,
  inviteToOrganization,
  listMyPendingInvitations,
  listOrganizationMembers as fetchOrganizationMembers,
} from '../services/community-invite.service';

// Input bounds: stored community content is rendered to every member of the tenant.
const MAX_TITLE = 300;
const MAX_POST_CONTENT = 20000;
const MAX_COMMENT = 5000;
const MAX_MESSAGE = 4000;
const MAX_ATTACHMENTS = 10;
const MAX_PAGE_SIZE = 100;

function clampLimit(raw: unknown, fallback: number): number {
  const parsed = parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, MAX_PAGE_SIZE);
}

const createPostSchema = z.object({
  title: z.string().max(MAX_TITLE).optional(),
  content: z.string().min(1).max(MAX_POST_CONTENT),
  type: z.enum(['DISCUSSION', 'QUESTION', 'PROJECT', 'ANNOUNCEMENT']).default('DISCUSSION'),
  // Posts reach other schools only when the author chooses PUBLIC.
  visibility: z.enum(['PUBLIC', 'PRIVATE', 'ORG_ONLY']).default('ORG_ONLY'),
  attachments: z.array(z.any()).max(MAX_ATTACHMENTS).optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
});

const createGroupSchema = z.object({
  name: z.string().min(3).max(100),
  description: z.string().max(2000).optional(),
  type: z.enum(['PUBLIC', 'PRIVATE', 'INVITE_ONLY']).default('PUBLIC'),
});

const sendGroupMessageSchema = z.object({
  content: z.string().min(1).max(MAX_MESSAGE),
  attachments: z.array(z.any()).max(MAX_ATTACHMENTS).optional(),
});

export const createPost = async (req: Request, res: Response) => {
  const data = createPostSchema.parse(req.body);
  if (data.type === 'ANNOUNCEMENT' && isStudentRole(req.user?.role)) {
    res.status(403).json({ status: 'error', message: 'Only staff can post announcements' });
    return;
  }
  const post = await CommunityService.createPost(
    req.user!.id,
    data.content,
    data.type,
    data.visibility,
    data.attachments,
    req.user!.organizationId ? req.user!.organizationId : undefined,
    data.title,
    data.tags
  );
  res.status(201).json({ status: 'success', data: post });
};

export const getFeed = async (req: Request, res: Response) => {
  const limit = clampLimit(req.query.limit, 20);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
  const posts = await CommunityService.getFeed(req.user!.organizationId ? req.user!.organizationId : undefined, limit, cursor);
  res.status(200).json({ status: 'success', data: posts });
};

export const getGroups = async (req: Request, res: Response) => {
  const groups = await CommunityService.getGroups(
    req.user!.organizationId ? req.user!.organizationId : undefined,
    req.user!.id
  );
  res.status(200).json({ status: 'success', data: groups });
};

export const createGroup = async (req: Request, res: Response) => {
  const data = createGroupSchema.parse(req.body);
  const group = await CommunityService.createGroup(
    req.user!.id,
    data.name,
    data.description || '',
    data.type,
    req.user!.organizationId ?? undefined
  );
  res.status(201).json({ status: 'success', data: group });
};

export const joinGroup = async (req: Request, res: Response) => {
  const groupId = req.params.groupId;
  const membership = await CommunityService.joinGroup(groupId, req.user!.id, req.user!.organizationId ?? undefined);
  res.status(200).json({ status: 'success', data: membership });
};

export const inviteMember = async (req: Request, res: Response) => {
  const groupId = req.params.groupId;
  const { inviteeIdentifier } = req.body;
  if (!inviteeIdentifier || typeof inviteeIdentifier !== 'string' || inviteeIdentifier.length > 254) {
    res.status(400).json({ status: 'error', message: 'Identifier required' });
    return;
  }
  
  const membership = await CommunityService.inviteToGroup(groupId, req.user!.id, inviteeIdentifier);
  res.status(200).json({ status: 'success', data: membership });
};

export const getGroupMembers = async (req: Request, res: Response) => {
  const groupId = req.params.groupId;
  const members = await CommunityService.getGroupMembers(groupId, req.user!.id);
  res.status(200).json({ status: 'success', data: members });
};

export const getGroupMessages = async (req: Request, res: Response) => {
  const groupId = req.params.groupId;
  const limit = clampLimit(req.query.limit, 50);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
  const messages = await CommunityService.getGroupMessages(groupId, req.user!.id, limit, cursor);
  res.status(200).json({ status: 'success', data: messages });
};

export const sendGroupMessage = async (req: Request, res: Response) => {
  const groupId = req.params.groupId;
  if (!req.body?.content) {
    res.status(400).json({ status: 'error', message: 'Content required' });
    return;
  }
  const { content, attachments } = sendGroupMessageSchema.parse(req.body);

  const message = await CommunityService.sendGroupMessage(groupId, req.user!.id, content, attachments);

  // Broadcast to the group room via Socket.IO
  emitToGroup(groupId, 'chat:message', message);

  res.status(201).json({ status: 'success', data: message });
};

// --- New Controller Methods ---

const updatePostSchema = z.object({
  title: z.string().max(MAX_TITLE).optional(),
  content: z.string().min(1).max(MAX_POST_CONTENT).optional(),
  // `status` is intentionally not author-editable: it is moderator-controlled.
});

const addCommentSchema = z.object({
  content: z.string().min(1).max(MAX_COMMENT),
});

export const getPost = async (req: Request, res: Response) => {
  const post = await CommunityService.getPost(req.params.id, req.user!.id, req.user!.organizationId ?? undefined);
  if (!post) {
    res.status(404).json({ status: 'error', message: 'Post not found' });
    return;
  }
  res.status(200).json({ status: 'success', data: post });
};

export const updatePost = async (req: Request, res: Response) => {
  const data = updatePostSchema.parse(req.body);
  const post = await CommunityService.updatePost(req.params.id, req.user!.id, data);
  res.status(200).json({ status: 'success', data: post });
};

export const deletePost = async (req: Request, res: Response) => {
  await CommunityService.deletePost(req.params.id, req.user!.id);
  res.status(200).json({ status: 'success', message: 'Post deleted' });
};



export const kickMember = async (req: Request, res: Response) => {
  const { memberId } = req.body;
  if (!memberId || typeof memberId !== 'string') {
    res.status(400).json({ success: false, message: 'memberId required' });
    return;
  }
  await CommunityService.kickMember(req.params.groupId, req.user!.id, memberId);
  res.json({ success: true, message: 'Member removed from the group' });
};

export const getComments = async (req: Request, res: Response) => {
  const comments = await CommunityService.getComments(req.params.id, req.user!.id, req.user!.organizationId ?? undefined);
  res.status(200).json({ status: 'success', data: comments });
};

export const addComment = async (req: Request, res: Response) => {
  const data = addCommentSchema.parse(req.body);
  const comment = await CommunityService.addComment(req.params.id, req.user!.id, data.content, req.user!.organizationId ?? undefined);
  res.status(201).json({ status: 'success', data: comment });
};

export const toggleSavePost = async (req: Request, res: Response) => {
  const result = await CommunityService.toggleSavePost(req.params.id, req.user!.id, req.user!.organizationId ?? undefined);
  res.status(200).json({ status: 'success', data: result });
};

export const searchUsers = async (req: Request, res: Response) => {
  const { q, excludeGroupId } = req.query;
  const users = await CommunityService.searchUsers(
    typeof q === 'string' ? q.slice(0, 100) : '',
    typeof excludeGroupId === 'string' ? excludeGroupId : undefined,
    req.user!.organizationId ?? undefined
  );
  res.json({ success: true, data: users });
};

export const getTopContributors = async (req: Request, res: Response) => {
  const topUsers = await CommunityService.getTopContributors(req.user!.organizationId ? req.user!.organizationId : undefined);
  res.status(200).json({ status: 'success', data: topUsers });
};


// --- Organization invitations (member-issued, STUDENT role only) ---

const inviteEmailsSchema = z.object({
  emails: z.array(z.string().trim().toLowerCase().email().max(254)).min(1).max(MAX_EMAILS_PER_REQUEST),
});

const cancelInviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

function actorOf(req: Request) {
  return { id: req.user!.id, organizationId: req.user!.organizationId ?? null };
}

function sendInviteError(res: Response, error: unknown): void {
  if (error instanceof CommunityInviteError) {
    res.status(error.statusCode).json({ status: 'error', message: error.message });
    return;
  }
  throw error;
}

export const createOrganizationInvitations = async (req: Request, res: Response) => {
  const { emails } = inviteEmailsSchema.parse(req.body);
  try {
    const results = await inviteToOrganization(actorOf(req), emails);
    res.status(201).json({ status: 'success', data: results });
  } catch (error) {
    sendInviteError(res, error);
  }
};

export const listOrganizationInvitations = async (req: Request, res: Response) => {
  try {
    const invitations = await listMyPendingInvitations(actorOf(req));
    res.status(200).json({ status: 'success', data: invitations });
  } catch (error) {
    sendInviteError(res, error);
  }
};

export const cancelOrganizationInvitation = async (req: Request, res: Response) => {
  const { email } = cancelInviteSchema.parse({ email: req.query.email });
  try {
    const cancelled = await cancelMyInvitation(actorOf(req), email);
    if (!cancelled) {
      res.status(404).json({ status: 'error', message: 'Invitation not found' });
      return;
    }
    res.status(200).json({ status: 'success', message: 'Invitation cancelled' });
  } catch (error) {
    sendInviteError(res, error);
  }
};

export const listOrganizationMembers = async (req: Request, res: Response) => {
  try {
    const members = await fetchOrganizationMembers(actorOf(req));
    res.status(200).json({ status: 'success', data: members });
  } catch (error) {
    sendInviteError(res, error);
  }
};
