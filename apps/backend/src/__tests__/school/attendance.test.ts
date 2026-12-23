import { beforeEach, describe, expect, it, vi } from 'vitest';

const p = vi.hoisted(() => ({
  class: { findFirst: vi.fn() },
  user: { findMany: vi.fn() },
  attendanceRecord: { findMany: vi.fn(), upsert: vi.fn((a: unknown) => ({ upsert: a })), deleteMany: vi.fn((a: unknown) => ({ deleteMany: a })) },
  $transaction: vi.fn(async (ops: unknown[]) => ops),
}));
vi.mock('../../config/prisma', () => ({ default: p }));

import {
  AttendanceError,
  assertDayIsOpen,
  attendanceDay,
  attendanceRate,
  getRegister,
  saveRegister,
} from '../../services/attendance.service';
import { saveClassRegister } from '../../controllers/attendance.controller';

const today = () => new Date().toISOString().slice(0, 10);
const save = (over: object = {}) =>
  saveRegister({
    organizationId: 'org', classId: 'c1', date: today(), subject: 'Physics', recordedById: 't1',
    records: [{ studentId: 'u1', status: 'PRESENT' }], ...over,
  });
const code = (fn: () => unknown) => {
  try { fn(); return 'open'; } catch (e) { return (e as AttendanceError).code; }
};

beforeEach(() => {
  vi.clearAllMocks();
  p.class.findFirst.mockResolvedValue({
    students: [
      { name: 'Asha R', email: 'Asha@School.in', rollNo: '10' },
      { name: 'Ben K', email: 'ben@school.in', rollNo: '2' },
      { name: 'No Account', email: 'none@school.in', rollNo: '3' },
    ],
  });
  p.user.findMany.mockResolvedValue([
    { id: 'u1', email: 'asha@school.in', firstName: 'Asha', lastName: 'R' },
    { id: 'u2', email: 'ben@school.in', firstName: 'Ben', lastName: 'K' },
  ]);
  p.attendanceRecord.findMany.mockResolvedValue([]);
});

describe('attendance day', () => {
  it('is the calendar date, whatever timezone the server runs in', () => {
    expect(attendanceDay('2026-03-05').toISOString()).toBe('2026-03-05T00:00:00.000Z');
    expect(code(() => attendanceDay('2026-02-31'))).toBe('INVALID_DATE');
    expect(code(() => attendanceDay(undefined))).toBe('INVALID_DATE');
  });

  it('is open while it is today somewhere in the world, then locked', () => {
    const now = new Date('2026-03-05T20:00:00Z'); // already 6 March in India, still 5 March in the US
    const state = (d: string, adminOverride = false) => code(() => assertDayIsOpen(attendanceDay(d), { adminOverride }, now));
    expect(state('2026-03-05')).toBe('open');
    expect(state('2026-03-06')).toBe('open');
    expect(state('2026-03-07')).toBe('FUTURE_DATE');
    expect(state('2026-03-04')).toBe('ATTENDANCE_LOCKED');
    expect(state('2026-03-04', true)).toBe('open');
    expect(state('2026-03-07', true)).toBe('FUTURE_DATE');
  });
});

describe('register', () => {
  it('lists only that class, by roll number, with marks for the asked subject', async () => {
    p.attendanceRecord.findMany.mockResolvedValue([{ studentId: 'u1', status: 'LATE' }]);
    const register = await getRegister({ organizationId: 'org', classId: 'c1', date: '2026-03-05', subject: 'Physics' });
    expect(register.students.map((s) => [s.id, s.status])).toEqual([['u2', null], ['u1', 'LATE']]);
    expect(register.withoutAccount).toEqual(['No Account']);
    expect(p.attendanceRecord.findMany.mock.calls[0][0].where).toMatchObject({ classId: 'c1', subject: 'Physics' });
  });

  it('is saved in one transaction, keyed by class, subject and day', async () => {
    await save({ records: [{ studentId: 'u1', status: 'PRESENT' }, { studentId: 'u2', status: 'ABSENT' }] });
    expect(p.$transaction).toHaveBeenCalledTimes(1);
    expect(p.attendanceRecord.upsert).toHaveBeenCalledTimes(2);
    const { where, create } = p.attendanceRecord.upsert.mock.calls[0][0] as any;
    expect(where.studentId_classId_date_subject).toMatchObject({ studentId: 'u1', classId: 'c1', subject: 'Physics' });
    expect(create).toMatchObject({ classId: 'c1', subject: 'Physics', recordedById: 't1' });
  });

  it('stores whole-day attendance under one key and replaces rows saved without a subject', async () => {
    await save({ subject: undefined });
    expect((p.attendanceRecord.upsert.mock.calls[0][0] as any).where.studentId_classId_date_subject.subject).toBe('');
    expect(p.attendanceRecord.deleteMany).toHaveBeenCalledWith({ where: expect.objectContaining({ subject: null }) });
  });

  it('writes nothing when any pupil is not in the class', async () => {
    await expect(save({ records: [{ studentId: 'u1', status: 'PRESENT' }, { studentId: 'other', status: 'PRESENT' }] })).rejects.toMatchObject({ code: 'STUDENT_NOT_FOUND' });
    p.class.findFirst.mockResolvedValue(null);
    await expect(save()).rejects.toMatchObject({ code: 'CLASS_NOT_FOUND' });
    expect(p.$transaction).not.toHaveBeenCalled();
  });

  it('lets only an administrator change a past date, and only on request', async () => {
    const attempt = async (role: string, adminOverride: boolean) => {
      const res: any = { statusCode: 200 };
      res.status = (c: number) => ((res.statusCode = c), res);
      res.json = () => res;
      await saveClassRegister(
        { user: { id: 't1', role, organizationId: 'org' }, body: { classId: 'c1', date: '2020-01-06', adminOverride, records: [{ studentId: 'u1', status: 'PRESENT' }] } } as any,
        res,
      );
      return res.statusCode;
    };
    expect(await attempt('TEACHER', true)).toBe(403);
    expect(await attempt('ADMIN', false)).toBe(403);
    expect(await attempt('ADMIN', true)).toBe(200);
  });

  it('counts late and excused as attended', () => {
    expect(attendanceRate(['PRESENT', 'LATE', 'EXCUSED', 'ABSENT'].map((status) => ({ status })))).toBe(75);
    expect(attendanceRate([])).toBe(0);
  });
});
