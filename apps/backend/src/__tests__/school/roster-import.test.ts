import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const roster = { create: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() };
  return { createUser: vi.fn(), addToClass: roster.create, classes: vi.fn(), roster };
});
vi.mock('../../config/prisma', () => {
  const db = { class: { findMany: m.classes }, classStudent: m.roster };
  return { default: { ...db, $transaction: (run: (tx: typeof db) => unknown) => run(db) } };
});
vi.mock('../../services/admin/user.service', () => ({ UserService: { createUser: m.createUser } }));

import { ConflictError } from '../../api/common/errors';
import { importRoster, syncClassRoster } from '../../services/admin/roster-import.service';

const file = path.join(os.tmpdir(), `vidya-roster-${process.pid}.csv`);
afterAll(() => fs.rm(file, { force: true }));

beforeEach(() => {
  vi.clearAllMocks();
  let n = 0;
  m.createUser.mockImplementation(async (input: any) => ({ user: input, tempPassword: `temp-${++n}` }));
  m.classes.mockResolvedValue([{ id: 'c10a', grade: '10', section: 'A' }]);
});

describe('importRoster', () => {
  it('gives every person their own password and puts students on their class roster', async () => {
    await fs.writeFile(file, 'First Name,lastName,email,rollNo,grade,section\nAsha,Rao,ASHA@school.in,007,10,a\nBen,Kim,ben@school.in,8,,\n');
    const result = await importRoster(file, 'org', 'STUDENT');
    expect(result).toMatchObject({ created: 2, errors: [] });
    expect(new Set(result.accounts.map((a) => a.tempPassword)).size).toBe(2);
    expect(m.createUser.mock.calls[0][0]).toMatchObject({ email: 'asha@school.in', role: 'STUDENT', organizationId: 'org' });
    expect(m.addToClass).toHaveBeenCalledTimes(1);
    expect(m.addToClass.mock.calls[0][0].data).toMatchObject({ classId: 'c10a', email: 'asha@school.in', rollNo: '007' });
  });

  it('reports bad rows by line number and still imports the rest', async () => {
    m.createUser.mockImplementation(async (input: any) => {
      if (input.email === 'dup@school.in') throw new ConflictError('Email already in use');
      if (input.email === 'boom@school.in') throw new Error('connection string postgres://secret');
      return { user: input, tempPassword: 't' };
    });
    await fs.writeFile(file, ['firstName,lastName,email,grade', 'A,B,not-an-email,', ',B,x@school.in,', 'C,D,c@school.in,12', 'E,F,dup@school.in,', 'G,H,boom@school.in,', 'I,J,ok@school.in,'].join('\n'));
    const result = await importRoster(file, 'org', 'STUDENT');
    expect(result.accounts.map((a) => a.email)).toEqual(['ok@school.in']);
    expect(result.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6]);
    expect(JSON.stringify(result.errors)).not.toContain('postgres://');
  });

  it('rejects a file without the needed columns or rows', async () => {
    await fs.writeFile(file, 'name,email\nA,a@school.in\n');
    await expect(importRoster(file, 'org', 'TEACHER')).rejects.toThrow(/firstName, lastName and email/);
    await fs.writeFile(file, 'firstName,lastName,email\n');
    await expect(importRoster(file, 'org', 'TEACHER')).rejects.toThrow(/no data rows/);
    expect(m.createUser).not.toHaveBeenCalled();
  });
});

describe('keeping class rosters in step with a student account', () => {
  const student = { name: 'Asha Rao', email: 'asha.new@school.in', rollNo: '7' };
  const sync = (classId?: string | null) => syncClassRoster({ organizationId: 'org', previousEmail: 'Asha@school.in', student, classId });
  const mine = { email: { equals: 'Asha@school.in', mode: 'insensitive' }, class: { organizationId: 'org' } };

  it('taking a student out of their class removes every entry, so its assessments disappear', async () => {
    await sync(null);
    expect(m.roster.deleteMany).toHaveBeenCalledWith({ where: mine });
    expect(m.roster.create).not.toHaveBeenCalled();
  });

  it('moving a student leaves exactly one entry, in the new class', async () => {
    m.roster.findMany.mockResolvedValue([{ id: 'e1', classId: 'old' }, { id: 'e2', classId: 'older' }]);
    await sync('new');
    expect(m.roster.update).toHaveBeenCalledWith({ where: { id: 'e1' }, data: { ...student, classId: 'new', isActive: true } });
    expect(m.roster.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['e2'] } } });
  });

  it('a first class creates the entry', async () => {
    m.roster.findMany.mockResolvedValue([]);
    await sync('new');
    expect(m.roster.create).toHaveBeenCalledWith({ data: { ...student, classId: 'new' } });
  });

  it('a changed e-mail follows through without touching the class', async () => {
    await sync();
    expect(m.roster.updateMany).toHaveBeenCalledWith({ where: mine, data: student });
    expect(m.roster.deleteMany).not.toHaveBeenCalled();
  });
});
