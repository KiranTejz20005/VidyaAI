'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import { isStaff } from '@/lib/community';
import { meetingsOnDay, meetingStatus, monthGrid, splitMeetings } from '@/lib/meetings';
import { openInNewTab, safeHref } from '@/utils/safe-href';
import { useAuthStore } from '@/store/auth.store';
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';

interface Meeting {
  id: string;
  title: string;
  scheduledAt: string;
  meetingLink?: string | null;
  host?: { id: string; firstName: string; lastName: string };
}

const REFRESH_MS = 30_000;

export default function MeetingsPage() {
  const canSchedule = isStaff(useAuthStore((s) => s.user?.role));
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [view, setView] = useState<'list' | 'calendar'>('list');

  const refresh = useCallback(async () => {
    const res = await api.get<{ data: Meeting[] }>('/meetings');
    setMeetings(res.data.data ?? []);
    setError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await refresh();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load meetings.'));
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    load();
    const timer = setInterval(() => refresh().catch(() => undefined), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, refresh]);

  const { current, past } = splitMeetings(meetings);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Meetings"
        subtitle="Online sessions scheduled by your school's staff."
        actions={
          <>
            <div role="group" aria-label="View" className="flex gap-1">
              {(['list', 'calendar'] as const).map((v) => (
                <Button key={v} size="sm" variant={view === v ? 'primary' : 'secondary'} aria-pressed={view === v} onClick={() => setView(v)}>
                  {v === 'list' ? 'List' : 'Calendar'}
                </Button>
              ))}
            </div>
            {canSchedule && <Button icon={<Plus size={16} />} onClick={() => setScheduling(true)}>Schedule meeting</Button>}
          </>
        }
      />

      {loading ? (
        <LoadingState lines={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : view === 'calendar' ? (
        <MonthCalendar meetings={meetings} />
      ) : (
        <>
          {current.length === 0 ? (
            <EmptyState
              icon={<CalendarDays size={28} />}
              title="No upcoming meetings"
              description={canSchedule ? 'Schedule one and it appears here for everyone in your school.' : 'Meetings appear here when a teacher schedules one.'}
              action={canSchedule ? () => setScheduling(true) : undefined}
              actionLabel={canSchedule ? 'Schedule meeting' : undefined}
            />
          ) : (
            <ul className="flex flex-col gap-3">{current.map((m) => <MeetingRow key={m.id} meeting={m} />)}</ul>
          )}
          {past.length > 0 && (
            <section>
              <h2 className="mb-3 text-base font-semibold text-[var(--text-primary)]">Past meetings</h2>
              <ul className="flex flex-col gap-3">{past.slice(0, 10).map((m) => <MeetingRow key={m.id} meeting={m} />)}</ul>
            </section>
          )}
        </>
      )}

      {canSchedule && <ScheduleDialog open={scheduling} onClose={() => setScheduling(false)} onCreated={load} />}
    </div>
  );
}

function MeetingRow({ meeting }: { meeting: Meeting }) {
  const status = meetingStatus(meeting.scheduledAt);
  const date = new Date(meeting.scheduledAt);
  const link = safeHref(meeting.meetingLink);
  return (
    <li>
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-xl bg-[var(--bg-hover)]">
            <span className="text-xl font-bold leading-none text-[var(--text-primary)]">{date.getDate()}</span>
            <span className="mt-1 text-xs text-[var(--text-secondary)]">{date.toLocaleDateString([], { month: 'short' })}</span>
          </div>
          <div className="min-w-[180px] flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="break-words text-base font-semibold text-[var(--text-primary)]">{meeting.title}</h3>
              {status === 'started' && <Badge variant="success">Started</Badge>}
            </div>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              <time dateTime={meeting.scheduledAt}>
                {date.toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}
              </time>
              {meeting.host && ` · Hosted by ${meeting.host.firstName} ${meeting.host.lastName}`}
            </p>
          </div>
          {status !== 'past' &&
            (link ? (
              <Button aria-label={`Join ${meeting.title} (opens in a new tab)`} icon={<ExternalLink size={15} />} onClick={() => openInNewTab(link)}>
                Join
              </Button>
            ) : (
              <span className="text-sm text-[var(--text-secondary)]">No link added</span>
            ))}
        </div>
      </Card>
    </li>
  );
}

function MonthCalendar({ meetings }: { meetings: Meeting[] }) {
  const today = new Date();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState<number | null>(null);
  const year = month.getFullYear();
  const index = month.getMonth();
  const move = (delta: number) => {
    setMonth(new Date(year, index + delta, 1));
    setSelected(null);
  };
  const isToday = (day: number) => today.getFullYear() === year && today.getMonth() === index && today.getDate() === day;
  const selectedMeetings = selected ? meetingsOnDay(meetings, year, index, selected) : [];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 aria-live="polite" className="text-base font-semibold text-[var(--text-primary)]">
            {month.toLocaleDateString([], { month: 'long', year: 'numeric' })}
          </h2>
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" aria-label="Previous month" icon={<ChevronLeft size={16} />} onClick={() => move(-1)} />
            <Button size="sm" variant="ghost" aria-label="Next month" icon={<ChevronRight size={16} />} onClick={() => move(1)} />
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <span key={d} className="pb-1 text-xs text-[var(--text-secondary)]">{d}</span>
          ))}
          {monthGrid(year, index).map((day, i) => {
            if (day === null) return <span key={`empty-${i}`} />;
            const count = meetingsOnDay(meetings, year, index, day).length;
            return (
              <button
                key={day}
                type="button"
                disabled={count === 0}
                aria-pressed={selected === day}
                aria-label={`${day}, ${count} ${count === 1 ? 'meeting' : 'meetings'}`}
                onClick={() => setSelected(day)}
                className={`ds-focus flex min-h-11 flex-col items-center justify-center rounded-lg text-sm tabular-nums ${
                  selected === day ? 'bg-neutral-900 text-white' : count ? 'bg-[var(--bg-hover)] font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                } ${isToday(day) ? 'ring-1 ring-neutral-900' : ''}`}
              >
                {day}
                {count > 0 && <span aria-hidden className="mt-0.5 size-1 rounded-full bg-current" />}
              </button>
            );
          })}
        </div>
      </Card>
      {selectedMeetings.length > 0 ? (
        <ul className="flex flex-col gap-3">{selectedMeetings.map((m) => <MeetingRow key={m.id} meeting={m} />)}</ul>
      ) : (
        <p className="text-sm text-[var(--text-secondary)]">Choose a marked day to see its meetings.</p>
      )}
    </div>
  );
}

function ScheduleDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [title, setTitle] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [link, setLink] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/meetings', {
        title: title.trim(),
        scheduledAt: new Date(scheduledAt).toISOString(),
        meetingLink: link.trim(),
      });
      toast.success('Meeting scheduled');
      setTitle('');
      setScheduledAt('');
      setLink('');
      onCreated();
      onClose();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not schedule the meeting'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Schedule meeting"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="schedule-meeting-form" loading={saving} disabled={title.trim().length < 3 || !scheduledAt}>Schedule</Button>
        </>
      }
    >
      <form id="schedule-meeting-form" onSubmit={submit} className="flex flex-col gap-4">
        <Input label="Title" value={title} minLength={3} maxLength={200} required onChange={(e) => setTitle(e.target.value)} />
        <Input label="Date and time" type="datetime-local" value={scheduledAt} required onChange={(e) => setScheduledAt(e.target.value)} />
        <Input label="Meeting link (optional)" type="url" value={link} placeholder="https://" onChange={(e) => setLink(e.target.value)} />
      </form>
    </Dialog>
  );
}
