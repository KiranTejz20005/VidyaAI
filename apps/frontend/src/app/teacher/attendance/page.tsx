'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { Check, CheckCircle2, Clock, Eye, HelpCircle, Lock, Users, X } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  useConfirm,
} from '@/design-system';
import { useAttendanceClasses, useRegister } from '@/hooks/useAttendance';
import { dayState, localDateString, summarizeRegister, type AttendanceStatus } from '@/lib/attendance';
import { useAuthStore } from '@/store/auth.store';

const STATUS_BUTTONS: Array<{ status: AttendanceStatus; label: string; icon: typeof Check; active: string }> = [
  { status: 'PRESENT', label: 'Present', icon: Check, active: 'bg-emerald-700 border-emerald-700 text-white' },
  { status: 'ABSENT', label: 'Absent', icon: X, active: 'bg-red-700 border-red-700 text-white' },
  { status: 'LATE', label: 'Late', icon: Clock, active: 'bg-amber-700 border-amber-700 text-white' },
  { status: 'EXCUSED', label: 'Excused', icon: HelpCircle, active: 'bg-blue-700 border-blue-700 text-white' },
];

export default function AttendancePage() {
  const confirm = useConfirm();
  const role = useAuthStore((s) => s.user?.role);
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';

  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(() => localDateString());
  const [subject, setSubject] = useState('');
  const [subjectDraft, setSubjectDraft] = useState('');

  const { classes, loading: classesLoading, error: classesError, reload: reloadClasses } = useAttendanceClasses();
  const register = useRegister(classId, date, subject);
  const { students, withoutAccount, alreadyTaken, loading, saving, dirty, mark } = register;

  useEffect(() => {
    if (!classId && classes.length > 0) setClassId(classes[0].id);
  }, [classes, classId]);

  const day = dayState(date);
  const editable = day === 'today' || (day === 'past' && isAdmin);
  const summary = summarizeRegister(students);
  const selectedClass = classes.find((c) => c.id === classId);

  /** Switching class, date or subject loads another register, so unsaved marks need a decision first. */
  const mayDiscard = async () =>
    !dirty ||
    confirm({
      title: 'Discard unsaved marks?',
      message: 'You have marks on this register that are not saved yet.',
      confirmLabel: 'Discard',
      danger: true,
    });

  const changeSubject = async () => {
    const next = subjectDraft.trim();
    if (next === subject) return;
    if (await mayDiscard()) setSubject(next);
    else setSubjectDraft(subject);
  };

  const handleSave = async () => {
    if (summary.unmarked > 0) {
      toast.error(`Mark every student first (${summary.unmarked} remaining).`);
      return;
    }
    const changesPast = day === 'past';
    if (alreadyTaken || changesPast) {
      const ok = await confirm({
        title: changesPast ? 'Change a past register?' : 'Update attendance?',
        message: `This replaces the saved marks of ${selectedClass?.name ?? 'this class'} for ${date}${subject ? ` (${subject})` : ''}.`,
        confirmLabel: 'Save changes',
      });
      if (!ok) return;
    }
    try {
      await register.save(changesPast);
      toast.success('Attendance saved');
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Attendance was not saved. Try again.');
    }
  };

  if (classesLoading) return <LoadingState lines={6} />;
  if (classesError) return <ErrorState message={classesError} onRetry={reloadClasses} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Class Attendance" subtitle="Take attendance for a class, for the whole day or for one subject." />

      {classes.length === 0 ? (
        <Card padding="24px">
          <EmptyState
            icon={<Users size={28} />}
            title="No classes yet"
            description="An administrator needs to create a class with students before attendance can be taken."
          />
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <Card padding="20px">
              <div className="flex flex-col gap-4">
                <Select
                  label="Class"
                  value={classId}
                  options={classes.map((c) => ({ value: c.id, label: `${c.name} (${c.studentCount})` }))}
                  onChange={async (e) => {
                    const next = e.target.value;
                    if (next === classId || !(await mayDiscard())) return;
                    setClassId(next);
                    setSubject('');
                    setSubjectDraft('');
                  }}
                />
                <Input
                  label="Date"
                  type="date"
                  value={date}
                  max={localDateString()}
                  onChange={async (e) => {
                    const next = e.target.value;
                    if (next && (await mayDiscard())) setDate(next);
                  }}
                />
                <Input
                  label="Subject (leave empty for the whole day)"
                  value={subjectDraft}
                  list="attendance-subjects"
                  placeholder="Whole day"
                  maxLength={100}
                  onChange={(e) => setSubjectDraft(e.target.value)}
                  onBlur={() => void changeSubject()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                />
                <datalist id="attendance-subjects">
                  {selectedClass?.subjects.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
            </Card>

            <Card padding="20px">
              <h2 className="mb-3 text-sm font-semibold text-neutral-900">Summary</h2>
              <dl className="flex flex-col gap-2 text-sm">
                {[
                  ['Students', summary.total],
                  ...STATUS_BUTTONS.map(({ status, label }) => [label, summary.counts[status]] as const),
                  ['Not marked', summary.unmarked],
                  ['Attendance rate', summary.rate === null ? '–' : `${summary.rate}%`],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-neutral-600">{label}</dt>
                    <dd className="font-semibold tabular-nums text-neutral-900">{value}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            {!editable && (
              <Notice tone="blue" icon={day === 'future' ? Eye : Lock}>
                {day === 'future'
                  ? 'Attendance cannot be recorded for a future date.'
                  : 'Past registers are locked. Ask an administrator to change one.'}
              </Notice>
            )}
            {editable && alreadyTaken && !dirty && (
              <Notice tone="green" icon={CheckCircle2}>
                This register is saved. You can still change it{day === 'today' ? ' until the end of the day' : ''}.
              </Notice>
            )}
            {withoutAccount.length > 0 && (
              <Notice tone="amber" icon={Users}>
                {withoutAccount.length} on the class list {withoutAccount.length === 1 ? 'has' : 'have'} no student account
                and cannot be marked: {withoutAccount.slice(0, 5).join(', ')}
                {withoutAccount.length > 5 ? ` and ${withoutAccount.length - 5} more` : ''}.
              </Notice>
            )}
          </div>

          <Card padding="20px" style={{ minWidth: 0 }}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-neutral-900">Students</h2>
              {editable && students.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => mark('all', 'PRESENT')}>
                    Mark all present
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => mark('all', 'ABSENT')}>
                    Mark all absent
                  </Button>
                </div>
              )}
            </div>

            {loading ? (
              <LoadingState lines={5} />
            ) : register.error ? (
              <ErrorState message={register.error} onRetry={register.reload} />
            ) : students.length === 0 ? (
              <EmptyState
                icon={<Users size={28} />}
                title="No students to mark"
                description="Nobody in this class has a student account in this school yet."
              />
            ) : (
              <>
                <ul className="flex flex-col gap-3">
                  {students.map((student) => (
                    <li
                      key={student.id}
                      className="flex flex-col gap-3 rounded-xl border border-neutral-200 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-neutral-900">{student.name}</p>
                        <p className="text-xs text-neutral-600">{student.rollNo || 'No roll number'}</p>
                      </div>
                      <div role="group" aria-label={`Attendance for ${student.name}`} className="grid grid-cols-2 gap-2 sm:flex">
                        {STATUS_BUTTONS.map(({ status, label, icon: Icon, active }) => (
                          <button
                            key={status}
                            type="button"
                            aria-pressed={student.status === status}
                            disabled={!editable || saving}
                            onClick={() => mark(student.id, status)}
                            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed ${
                              student.status === status
                                ? active
                                : 'border-neutral-300 bg-white text-neutral-700 enabled:hover:bg-neutral-50 disabled:opacity-60'
                            }`}
                          >
                            <Icon size={14} aria-hidden /> {label}
                          </button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-5">
                  <p role="status" className="text-sm text-neutral-700">
                    {summary.total - summary.unmarked} of {summary.total} marked{dirty ? ' · not saved yet' : ''}
                  </p>
                  {editable && (
                    <Button onClick={handleSave} loading={saving} disabled={saving || (alreadyTaken && !dirty)}>
                      {alreadyTaken ? 'Update attendance' : 'Save attendance'}
                    </Button>
                  )}
                </div>
              </>
            )}
          </Card>
        </div>
      )}
      <p className="text-xs text-neutral-600">
        Missing a student? Class lists are managed by administrators.{' '}
        {isAdmin && (
          <Link href="/admin/classes" className="font-semibold underline">
            Open classes
          </Link>
        )}
      </p>
    </div>
  );
}

const TONES = {
  blue: 'border-blue-200 bg-blue-50 text-blue-900',
  green: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  amber: 'border-amber-200 bg-amber-50 text-amber-900',
};

function Notice({ tone, icon: Icon, children }: { tone: keyof typeof TONES; icon: typeof Check; children: React.ReactNode }) {
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border p-4 text-sm ${TONES[tone]}`}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
      <p>{children}</p>
    </div>
  );
}
