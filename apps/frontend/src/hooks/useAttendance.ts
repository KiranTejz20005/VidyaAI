import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { AttendanceStatus, RegisterStudent } from '@/lib/attendance';

export interface AttendanceClass {
  id: string;
  name: string;
  academicYear: string;
  isOwn: boolean;
  studentCount: number;
  /** Subjects already used in this class, offered as suggestions. */
  subjects: string[];
}

interface Register {
  students: RegisterStudent[];
  withoutAccount: string[];
  alreadyTaken: boolean;
}

const EMPTY: Register = { students: [], withoutAccount: [], alreadyTaken: false };

const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

export function useAttendanceClasses() {
  const [classes, setClasses] = useState<AttendanceClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/teacher/attendance/classes');
      setClasses(res.data.data ?? []);
    } catch (err) {
      setError(messageOf(err, 'Your classes could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { classes, loading, error, reload };
}

/** The register of one class for one day. An empty subject means whole-day attendance. */
export function useRegister(classId: string, date: string, subject: string) {
  const [register, setRegister] = useState<Register>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setRegister(EMPTY);
    setDirty(false);
    setError(null);
    if (!classId || !date) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get('/teacher/attendance', { params: { classId, date, subject } });
      // A slower answer for a previously chosen class must not replace the current one.
      if (request === latest.current) setRegister(res.data.data ?? EMPTY);
    } catch (err) {
      if (request === latest.current) setError(messageOf(err, 'The register could not be loaded.'));
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [classId, date, subject]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const mark = useCallback((studentId: string | 'all', status: AttendanceStatus) => {
    setDirty(true);
    setRegister((prev) => ({
      ...prev,
      students: prev.students.map((s) => (studentId === 'all' || s.id === studentId ? { ...s, status } : s)),
    }));
  }, []);

  /** Rejects with the server's message when the register was not saved; the marks stay on screen. */
  const save = async (adminOverride: boolean): Promise<void> => {
    setSaving(true);
    try {
      await api.post('/teacher/attendance', {
        classId,
        date,
        subject,
        ...(adminOverride ? { adminOverride: true } : {}),
        records: register.students.map(({ id, status }) => ({ studentId: id, status })),
      });
      setRegister((prev) => ({ ...prev, alreadyTaken: true }));
      setDirty(false);
    } finally {
      setSaving(false);
    }
  };

  return { ...register, loading, saving, error, dirty, mark, save, reload };
}
