import { Request, Response } from 'express';
import { z } from 'zod';
import { MeetingService } from '../services/meeting.service';
import { tenantScope } from '../security/tenant-scope';

/** Only http(s) links: a stored `javascript:`/`data:` URL would be a click-to-XSS for every viewer. */
const httpUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Meeting link must be an http(s) URL');

const createMeetingSchema = z.object({
  title: z.string().trim().min(3).max(200),
  scheduledAt: z.coerce.date(),
  meetingLink: httpUrl.optional().or(z.literal('')),
});

export const getMeetings = async (req: Request, res: Response) => {
  // tenantScope rejects org-less accounts instead of listing every tenant's meetings.
  const meetings = await MeetingService.getMeetings(tenantScope(req).organizationId);
  res.status(200).json({ status: 'success', data: meetings });
};

export const createMeeting = async (req: Request, res: Response) => {
  const data = createMeetingSchema.parse(req.body);
  const { organizationId } = tenantScope(req);
  const meeting = await MeetingService.createMeeting(
    req.user!.id,
    data.title,
    data.scheduledAt,
    data.meetingLink || undefined,
    organizationId
  );
  res.status(201).json({ status: 'success', data: meeting });
};
