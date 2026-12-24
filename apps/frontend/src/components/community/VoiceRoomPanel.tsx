'use client';

import { useEffect, useState } from 'react';
import { LiveKitRoom, RoomAudioRenderer, useConnectionState, useLocalParticipant, useParticipants, useSpeakingParticipants } from '@livekit/components-react';
import { ConnectionState } from 'livekit-client';
import { Mic, MicOff, PhoneOff } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { Avatar, Button, Card } from '@/design-system';

export interface VoiceSession {
  roomId: string;
  roomName: string;
  token: string;
  serverUrl: string;
}

interface VoiceRoomPanelProps {
  session: VoiceSession;
  /** Display names by user id; the call itself only carries ids. */
  names: Record<string, string>;
  onLeave: () => void;
  onPresenceChange: () => void;
}

/** The call the user is in. Attendance is recorded for as long as this is mounted. */
export default function VoiceRoomPanel({ session, names, onLeave, onPresenceChange }: VoiceRoomPanelProps) {
  const { roomId } = session;

  const recordJoin = () => {
    api.post(`/voice/rooms/${roomId}/join`).then(onPresenceChange).catch(() => toast.error('Others may not see you in this room\'s list'));
  };

  useEffect(
    () => () => {
      api.post(`/voice/rooms/${roomId}/leave`).catch(() => undefined);
    },
    [roomId],
  );

  return (
    <Card>
      <LiveKitRoom
        token={session.token}
        serverUrl={session.serverUrl}
        connect
        audio={false}
        video={false}
        onConnected={recordJoin}
        onDisconnected={onLeave}
        onError={(error) => {
          console.error('Voice room connection failed', error.name);
          toast.error('Could not connect to the voice room');
          onLeave();
        }}
      >
        <RoomAudioRenderer />
        <CallControls roomName={session.roomName} names={names} onLeave={onLeave} />
      </LiveKitRoom>
    </Card>
  );
}

function CallControls({ roomName, names, onLeave }: { roomName: string; names: Record<string, string>; onLeave: () => void }) {
  const connected = useConnectionState() === ConnectionState.Connected;
  const participants = useParticipants();
  const speaking = new Set(useSpeakingParticipants().map((p) => p.identity));
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const [micError, setMicError] = useState(false);

  const toggleMic = async () => {
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
      setMicError(false);
    } catch {
      setMicError(true);
    }
  };

  return (
    <section aria-label={`Voice room ${roomName}`} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{roomName}</h2>
          <p aria-live="polite" className="text-sm text-[var(--text-secondary)]">
            {!connected ? 'Connecting…' : isMicrophoneEnabled ? 'Your microphone is on' : 'You are listening. Your microphone is off'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={!connected} icon={isMicrophoneEnabled ? <Mic size={16} /> : <MicOff size={16} />} onClick={toggleMic}>
            {isMicrophoneEnabled ? 'Mute' : 'Turn on microphone'}
          </Button>
          <Button variant="danger" icon={<PhoneOff size={16} />} onClick={onLeave}>Leave</Button>
        </div>
      </div>
      {micError && (
        <p role="alert" className="text-sm text-red-700">
          The microphone could not be turned on. Check that it is connected and allowed for this site. You can still listen.
        </p>
      )}
      {connected && (
        <ul aria-label="People in this call" className="flex flex-wrap gap-3">
          {participants.map((p) => {
            const name = p.isLocal ? 'You' : names[p.identity] ?? 'Member';
            return (
              <li key={p.identity} className="flex items-center gap-2 rounded-full bg-[var(--bg-hover)] py-1 pl-1 pr-3">
                <Avatar name={names[p.identity] ?? name} size="sm" />
                <span className="text-sm text-[var(--text-primary)]">{name}</span>
                {speaking.has(p.identity) && <span className="text-xs font-semibold text-emerald-700">Speaking</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
