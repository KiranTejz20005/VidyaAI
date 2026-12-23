'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  getStudentAttendance,
  listStudentLeaves,
  submitStudentLeave,
  type AttendanceRecord,
  type AttendanceStats,
  type LeaveApplication,
} from '@/services/attendance.service';
import toast from 'react-hot-toast';
import {
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Clock,
  Calendar as CalendarIcon,
  Plus,
} from 'lucide-react';
import { LoadingState } from '@/design-system/LoadingState';
import { ErrorState } from '@/design-system/ErrorState';
import { Badge, Button, Input, Dialog } from '@/design-system';
import { StatCard } from '@/app/student/_components/StatCard';
import { localDateString } from '@/lib/attendance';
import { leaveStatus, statusByDay } from '@/lib/student-attendance';

const DAY_STYLES: Record<string, { cell: string; dot: string; label: string }> = {
  PRESENT: { cell: 'bg-emerald-50 border-emerald-200 text-emerald-950', dot: 'bg-emerald-600', label: 'Present' },
  ABSENT: { cell: 'bg-rose-50 border-rose-200 text-rose-950', dot: 'bg-rose-600', label: 'Absent' },
  LATE: { cell: 'bg-amber-50 border-amber-200 text-amber-950', dot: 'bg-amber-500', label: 'Late' },
  EXCUSED: { cell: 'bg-blue-50 border-blue-200 text-blue-950', dot: 'bg-blue-600', label: 'Excused' },
};

export default function AttendanceDashboardPage() {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [stats, setStats] = useState<AttendanceStats>({
    totalClasses: 0,
    presentClasses: 0,
    percentage: 0,
    subjectAttendance: [],
  });
  const [leaves, setLeaves] = useState<LeaveApplication[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    title: '',
    subject: '',
    body: '',
    duration: '',
  });
  const [submittingLeave, setSubmittingLeave] = useState(false);

  // Calendar State (Default to current date)
  const [currentMonth, setCurrentMonth] = useState(new Date());

  const [loadError, setLoadError] = useState<string | null>(null);

  const latestRequest = useRef(0);

  const fetchAttendance = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      setLoadError(null);
      const [attendance, leaveList] = await Promise.all([
        getStudentAttendance(currentMonth.getMonth(), currentMonth.getFullYear()),
        listStudentLeaves(),
      ]);
      // A slower answer for a month the student has already left must not replace the current one.
      if (request !== latestRequest.current) return;
      setRecords(attendance?.records ?? []);
      setStats(
        attendance?.stats ?? { totalClasses: 0, presentClasses: 0, percentage: 0, subjectAttendance: [] }
      );
      setLeaves(leaveList);
    } catch (err) {
      if (request !== latestRequest.current) return;
      setLoadError(err instanceof Error && err.message ? err.message : 'Your attendance could not be loaded.');
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [currentMonth]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingLeave(true);
    try {
      await submitStudentLeave(leaveForm);
      toast.success('Leave application submitted successfully');
      setIsModalOpen(false);
      setLeaveForm({ title: '', subject: '', body: '', duration: '' });
      fetchAttendance();
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Your leave request could not be sent.');
    } finally {
      setSubmittingLeave(false);
    }
  };

  // Calendar Helpers
  const daysInMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1).getDay();
  const startOffset = firstDayOfMonth === 0 ? 6 : firstDayOfMonth - 1;
  const days = useMemo(() => statusByDay(records), [records]);
  const today = localDateString();

  const renderCalendarCell = (day: number) => {
    const date = localDateString(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day));
    const style = DAY_STYLES[days.get(date) ?? ''];
    const isToday = date === today;
    return (
      <li
        key={date}
        aria-current={isToday ? 'date' : undefined}
        className={`flex h-12 flex-col items-center justify-between rounded-xl border p-2 sm:h-14 ${
          style ? style.cell : 'border-neutral-200/80 bg-white text-neutral-600'
        } ${isToday ? 'ring-2 ring-(--brand)' : ''}`}
      >
        <span className="text-xs font-semibold">{day}</span>
        {style && (
          <>
            <span aria-hidden className={`size-1.5 rounded-full ${style.dot}`} />
            <span className="sr-only">{style.label}</span>
          </>
        )}
      </li>
    );
  };

  if (loading) return <LoadingState lines={8} />;
  if (loadError) {
    return (
      <ErrorState
        message={loadError}
        onRetry={() => {
          setLoading(true);
          fetchAttendance();
        }}
      />
    );
  }

  const attended = stats.presentClasses ?? 0;
  const totalClasses = stats.totalClasses ?? 0;
  const absences = Math.max(0, totalClasses - attended);
  const monthLabel = currentMonth.toLocaleString('default', { month: 'long', year: 'numeric' });

  return (
    <div className="flex flex-col gap-6 p-4 md:p-8 max-w-[1600px] mx-auto text-slate-900 font-sans">
      {/* ── 1. Header Section ── */}
      <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-neutral-900">
            Attendance
          </h1>
          <div className="flex items-center gap-2 text-sm text-neutral-500 font-medium">
            <span>Your attendance by month, and your leave requests</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="button" onClick={() => setIsModalOpen(true)} icon={<Plus className="size-4" />}>
            Apply for Leave
          </Button>
        </div>
      </section>

      {/* ── 2. Top Stats Grid ── */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Attendance"
          value={totalClasses > 0 ? `${stats.percentage}%` : '–'}
          hint={totalClasses > 0 ? monthLabel : `Nothing recorded in ${monthLabel}`}
          icon={<CalendarIcon className="size-4" />}
        />
        <StatCard label="Classes attended" value={attended} hint={`Out of ${totalClasses} recorded`} icon={<CheckCircle2 className="size-4" />} />
        <StatCard label="Classes missed" value={absences} hint={monthLabel} icon={<AlertCircle className="size-4" />} />
        <StatCard
          label="Recent leave requests"
          value={leaves.length}
          hint={`${leaves.filter((l) => leaveStatus(l.status).tone === 'pending').length} waiting for an answer`}
          icon={<Clock className="size-4" />}
        />
      </section>

      {/* ── 3. Main Body: Calendar & Subject Stats ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Calendar Section (Span 2) */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-neutral-200/90 p-6 shadow-xs">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 aria-live="polite" className="text-base font-semibold text-neutral-900">{monthLabel}</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() =>
                  setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1))
                }
                className="ds-focus size-10 rounded-xl bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center text-neutral-700 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() =>
                  setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1))
                }
                className="ds-focus size-10 rounded-xl bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center text-neutral-700 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div aria-hidden className="grid grid-cols-7 gap-2 text-center">
            {['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((day) => (
              <span key={day} className="pb-1 text-xs font-bold text-neutral-500">
                {day}
              </span>
            ))}
          </div>
          <ul className="mb-4 grid grid-cols-7 gap-2 text-center">
            {startOffset > 0 && <li aria-hidden style={{ gridColumn: `span ${startOffset}` }} />}
            {Array.from({ length: daysInMonth }).map((_, i) => renderCalendarCell(i + 1))}
          </ul>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 pt-4 border-t border-neutral-100 text-xs font-semibold text-neutral-600">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Present
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Absent
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Late
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Excused
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-(--brand)" /> Today
            </div>
          </div>
        </div>

        {/* Right Column: Subject Attendance & Notes */}
        <div className="space-y-6">
          {/* Subject Attendance */}
          <div className="bg-white rounded-2xl border border-neutral-200/90 p-6 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider">
              By subject
            </h3>
            <div className="space-y-3.5">
              {stats.subjectAttendance && stats.subjectAttendance.length > 0 ? (
                stats.subjectAttendance.map((sub, i) => (
                  <div key={i} className="p-3 rounded-xl bg-neutral-50/80 border border-neutral-100 space-y-2">
                    <div className="flex justify-between items-center text-xs font-semibold text-neutral-800">
                      <span className="truncate pr-2">{sub.subject}</span>
                      <span className="font-bold text-neutral-900 shrink-0">{sub.percentage}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-neutral-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-neutral-900 rounded-full"
                        style={{ width: `${sub.percentage}%` }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-6 text-xs text-neutral-400">
                  No subject records found for this month.
                </div>
              )}
            </div>
          </div>

          {/* Leave Applications Card */}
          <div className="bg-white rounded-2xl border border-neutral-200/90 p-6 shadow-xs flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-neutral-900 uppercase tracking-wider mb-3">
                Leave requests
              </h3>
              <div className="space-y-3">
                {leaves && leaves.length > 0 ? (
                  leaves.map((l) => (
                    <div key={l.id} className="p-3 rounded-xl bg-neutral-50 border border-neutral-100">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-neutral-900">{l.title}</span>
                        <Badge variant={leaveStatus(l.status).tone}>{leaveStatus(l.status).label}</Badge>
                      </div>
                      <p className="text-xs text-neutral-500">{[l.subject, l.body].filter(Boolean).join(' · ')}</p>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-6 rounded-xl bg-neutral-50 border border-dashed border-neutral-200 text-xs text-neutral-400">
                    You have not asked for leave yet.
                  </div>
                )}
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsModalOpen(true)}
              style={{ width: '100%', borderStyle: 'dashed' }}
            >
              + Submit New Leave Application
            </Button>
          </div>
        </div>
      </div>

      {/* ── 4. Leave Application Modal ── */}
      <Dialog
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Submit Leave Application"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="leave-application-form" loading={submittingLeave}>
              {submittingLeave ? 'Submitting...' : 'Send Application'}
            </Button>
          </>
        }
      >
        <form id="leave-application-form" onSubmit={handleSubmitLeave} className="space-y-4">
          <Input
            label="Reason / Title"
            type="text"
            required
            placeholder="e.g., Medical Leave, Family Event"
            value={leaveForm.title}
            onChange={(e) => setLeaveForm({ ...leaveForm, title: e.target.value })}
          />
          <Input
            label="Subject / Department"
            type="text"
            required
            placeholder="e.g., All Classes or Specific Course"
            value={leaveForm.subject}
            onChange={(e) => setLeaveForm({ ...leaveForm, subject: e.target.value })}
          />
          <Input
            label="Duration"
            type="text"
            required
            placeholder="e.g., 2 Days (Feb 25 - Feb 26)"
            value={leaveForm.duration}
            onChange={(e) => setLeaveForm({ ...leaveForm, duration: e.target.value })}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="leave-details" style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' }}>Details &amp; Remarks</label>
            <textarea
              id="leave-details"
              rows={3}
              required
              placeholder="Why you will be away"
              value={leaveForm.body}
              onChange={(e) => setLeaveForm({ ...leaveForm, body: e.target.value })}
              className="ds-focus w-full resize-none"
              style={{ padding: '9px 14px', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 'var(--text-base)', fontFamily: 'inherit', boxSizing: 'border-box' }}
            />
          </div>
        </form>
      </Dialog>
    </div>
  );
}
