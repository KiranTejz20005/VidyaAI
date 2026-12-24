'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Headphones, Plus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import type { VoiceSession } from '@/components/community/VoiceRoomPanel';
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select } from '@/design-system';

// The call library is large and only needed once someone joins.
const VoiceRoomPanel = dynamic(() => import('@/components/community/VoiceRoomPanel'), {
  ssr: false,
  loading: () => <LoadingState lines={2} />,
});

const ROOM_TYPES = [
  { value: 'STUDY', label: 'Study' },
  { value: 'PROJECT', label: 'Project' },
  { value: 'CASUAL', label: 'Casual' },
  { value: 'INTERVIEW', label: 'Interview practice' },
];
const REFRESH_MS = 10_000;

interface VoiceRoom {
  id: string;
  name: string;
  type: string;
  participantCount: number;
  participants: { userId: string; name: string }[];
  createdBy?: { id: string; firstName: string; lastName: string };
}

export default function VoiceRoomsPage() {
  const [rooms, setRooms] = useState<VoiceRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [session, setSession] = useState<VoiceSession | null>(null);
  const [creating, setCreating] = useState(false);

  const refresh = useCallback(async () => {
    const res = await api.get<{ data: VoiceRoom[] }>('/voice/rooms');
    setRooms(res.data.data ?? []);
    setError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await refresh();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load voice rooms.'));
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    load();
    const timer = setInterval(() => refresh().catch(() => undefined), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, refresh]);

  const join = async (room: VoiceRoom) => {
    setJoiningId(room.id);
    try {
      const res = await api.get<{ data: { token: string; livekitUrl: string } }>(
        `/voice/rooms/${encodeURIComponent(room.name)}/token`,
      );
      setSession({ roomId: room.id, roomName: room.name, token: res.data.data.token, serverUrl: res.data.data.livekitUrl });
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not join the room'));
    } finally {
      setJoiningId(null);
    }
  };

  const leave = useCallback(() => setSession(null), []);
  const names = Object.fromEntries(rooms.flatMap((r) => r.participants ?? []).map((p) => [p.userId, p.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Voice rooms"
        subtitle="Talk with your classmates. You join with your microphone off."
        actions={<Button icon={<Plus size={16} />} onClick={() => setCreating(true)}>Create room</Button>}
      />

      {session && (
        <VoiceRoomPanel key={session.roomId} session={session} names={names} onLeave={leave} onPresenceChange={() => refresh().catch(() => undefined)} />
      )}

      {loading ? (
        <LoadingState lines={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : rooms.length === 0 ? (
        <EmptyState
          icon={<Headphones size={28} />}
          title="No voice rooms yet"
          description="Create one and classmates can join it from this page."
          action={() => setCreating(true)}
          actionLabel="Create room"
        />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4">
          {rooms.map((room) => (
            <li key={room.id}>
              <Card className="flex h-full flex-col">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 break-words text-base font-semibold text-[var(--text-primary)]">{room.name}</h2>
                  <Badge>{ROOM_TYPES.find((t) => t.value === room.type)?.label ?? room.type}</Badge>
                </div>
                {room.createdBy && (
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">Created by {room.createdBy.firstName} {room.createdBy.lastName}</p>
                )}
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
                    <Users size={14} aria-hidden /> {room.participantCount} in the room
                  </span>
                  {session?.roomId === room.id ? (
                    <Button size="sm" variant="secondary" onClick={leave}>Leave</Button>
                  ) : (
                    <Button size="sm" loading={joiningId === room.id} onClick={() => join(room)}>Join</Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <CreateRoomDialog open={creating} onClose={() => setCreating(false)} onCreated={load} />
    </div>
  );
}

function CreateRoomDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState('STUDY');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/voice/rooms', { name: name.trim(), type });
      toast.success('Room created');
      setName('');
      onCreated();
      onClose();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not create the room'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create voice room"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="create-room-form" loading={saving} disabled={name.trim().length < 3}>Create room</Button>
        </>
      }
    >
      <form id="create-room-form" onSubmit={submit} className="flex flex-col gap-4">
        <Input label="Room name" value={name} minLength={3} maxLength={100} required onChange={(e) => setName(e.target.value)} />
        <Select label="Type" value={type} onChange={(e) => setType(e.target.value)} options={ROOM_TYPES} />
      </form>
    </Dialog>
  );
}
