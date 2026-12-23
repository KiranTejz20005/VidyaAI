'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Monitor } from 'lucide-react';
import toast from 'react-hot-toast';
import { Avatar, Button, Card, ErrorState, Input, LoadingState, PageHeader, useConfirm } from '@/design-system';
import { api } from '@/lib/api';
import { serverMessage } from '@/lib/admin-accounts';
import { NO_VALUE } from '@/lib/admin-format';
import { PASSWORD_POLICY_HINT, validatePasswordPolicy } from '@/lib/auth-http';
import { buildProfileUpdate, describeDevice, emailChanged } from '@/lib/profile-update';
import { useAuthStore } from '@/store/auth.store';

interface Profile {
  id: string;
  email: string;
  role: string;
  firstName: string;
  lastName: string;
  avatar?: string | null;
  organizationName?: string | null;
  departmentName?: string | null;
}

interface SessionRow {
  id: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: string;
}

interface StorageUsage {
  formattedUsed: string;
  formattedLimit: string;
  percentage: number;
}

const MAX_AVATAR_BYTES = 350 * 1024;

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card padding="24px">
      <h2 className="text-base font-bold text-gray-900">{title}</h2>
      {description && <p className="mt-1 text-sm text-gray-600">{description}</p>}
      <div className="mt-5">{children}</div>
    </Card>
  );
}

function FormError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-sm text-red-700">
      {message}
    </p>
  ) : null;
}

function ProfileSection({ profile, onSaved }: { profile: Profile; onSaved: () => Promise<void> }) {
  const [fullName, setFullName] = useState(`${profile.firstName} ${profile.lastName}`.trim());
  const [email, setEmail] = useState(profile.email);
  const [avatar, setAvatar] = useState<string | null>(profile.avatar ?? null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const changingEmail = emailChanged(profile.email, email);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > MAX_AVATAR_BYTES) {
      setError('Choose an image smaller than 350 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAvatar(reader.result as string);
      setError(null);
    };
    reader.onerror = () => setError('That image could not be read.');
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const update = buildProfileUpdate(profile, { fullName, email, avatar }, currentPassword);
    if (!update.payload) {
      setError(update.error ?? null);
      return;
    }
    const { payload } = update;
    setError(null);
    setSaving(true);
    try {
      await api.put('/auth/me/profile', payload);
      useAuthStore.setState((state) => ({
        user: state.user
          ? {
              ...state.user,
              firstName: payload.firstName,
              lastName: payload.lastName,
              ...(payload.email ? { email: payload.email } : {}),
              ...(payload.avatar !== undefined ? { avatar: payload.avatar } : {}),
            }
          : null,
      }));
      setCurrentPassword('');
      toast.success('Profile saved');
      await onSaved();
    } catch (err) {
      setError(serverMessage(err, 'Your profile could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Profile">
      <form onSubmit={handleSave} noValidate className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar imageUrl={avatar ?? undefined} name={fullName || profile.email} size="lg" />
          <input ref={fileInput} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden="true" onChange={handleFile} />
          <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
            {avatar ? 'Change photo' : 'Upload photo'}
          </Button>
          {avatar && (
            <Button variant="ghost" size="sm" onClick={() => setAvatar(null)}>
              Remove
            </Button>
          )}
        </div>
        <Input label="Full name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {changingEmail && (
          <Input label="Current password, to confirm the new email" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        )}
        <FormError message={error} />
        <div>
          <Button type="submit" variant="primary" loading={saving}>
            Save profile
          </Button>
        </div>
      </form>
    </Section>
  );
}

function PasswordSection({ onChanged }: { onChanged: () => void }) {
  const changePassword = useAuthStore((s) => s.changePassword);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validatePasswordPolicy(next) || (next !== confirm ? 'The new passwords do not match.' : null);
    setError(problem);
    if (problem) return;
    setSaving(true);
    // The store keeps the new access token; the old one stops working after a change.
    const result = await changePassword(current || undefined, next);
    setSaving(false);
    if (!result.success) {
      setError(result.error ?? 'Your password could not be changed.');
      return;
    }
    setCurrent('');
    setNext('');
    setConfirm('');
    toast.success('Password changed. Your other devices were signed out.');
    onChanged();
  };

  return (
    <Section title="Password" description={`Changing it signs you out on your other devices. ${PASSWORD_POLICY_HINT}`}>
      <form onSubmit={handleSave} noValidate className="flex flex-col gap-4">
        <Input label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <Input label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        <Input label="Confirm new password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <FormError message={error} />
        <div>
          <Button type="submit" variant="primary" loading={saving} disabled={!next}>
            Change password
          </Button>
        </div>
      </form>
    </Section>
  );
}

function DevicesSection({ reloadKey }: { reloadKey: number }) {
  const router = useRouter();
  const confirm = useConfirm();
  const logout = useAuthStore((s) => s.logout);
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSessions((await api.get('/auth/me/sessions')).data.data ?? []);
    } catch (err) {
      setError(serverMessage(err, 'Your devices could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const signOut = async (id: string) => {
    setBusy(id);
    try {
      await api.delete(`/auth/me/sessions/${id}`);
      setSessions((prev) => prev?.filter((s) => s.id !== id) ?? null);
      toast.success('Device signed out');
    } catch (err) {
      toast.error(serverMessage(err, 'That device could not be signed out.'));
    } finally {
      setBusy(null);
    }
  };

  const signOutEverywhere = async () => {
    if (!(await confirm({ message: 'Sign out on every device, including this one?', danger: true }))) return;
    setBusy('ALL');
    try {
      await api.post('/auth/me/logout-all');
      await logout();
      router.replace('/login');
    } catch (err) {
      toast.error(serverMessage(err, 'You could not be signed out everywhere.'));
      setBusy(null);
    }
  };

  return (
    <Section title="Signed-in devices" description="Sign out any device you do not recognize. The one you are using now is in this list too.">
      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !sessions ? (
        <LoadingState lines={3} />
      ) : (
        <>
          <ul className="divide-y divide-gray-100">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-3 text-sm">
                <Monitor size={18} className="shrink-0 text-gray-500" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-gray-900">{describeDevice(s.userAgent)}</div>
                  <div className="text-gray-600">
                    Signed in {new Date(s.createdAt).toLocaleString()}
                    {s.ipAddress ? ` from ${s.ipAddress}` : ''}
                  </div>
                </div>
                <Button variant="outline" size="sm" loading={busy === s.id} disabled={busy !== null} aria-label={`Sign out ${describeDevice(s.userAgent)}`} onClick={() => void signOut(s.id)}>
                  Sign out
                </Button>
              </li>
            ))}
          </ul>
          {sessions.length === 0 && <p className="text-sm text-gray-600">No signed-in devices were found.</p>}
          <div className="mt-4">
            <Button variant="danger" size="sm" loading={busy === 'ALL'} disabled={busy !== null} onClick={() => void signOutEverywhere()}>
              Sign out everywhere
            </Button>
          </div>
        </>
      )}
    </Section>
  );
}

function StorageSection() {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setUsage((await api.get('/auth/me/storage')).data.data);
    } catch (err) {
      setError(serverMessage(err, 'Your storage use could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const percent = Math.min(100, Math.max(0, usage?.percentage ?? 0));

  return (
    <Section title="Storage">
      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !usage ? (
        <LoadingState lines={2} />
      ) : (
        <>
          <p className="text-sm text-gray-700">
            {usage.formattedUsed} of {usage.formattedLimit} used
          </p>
          <div role="progressbar" aria-label="Storage used" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-gray-900" style={{ width: `${percent}%` }} />
          </div>
        </>
      )}
    </Section>
  );
}

export default function SettingsPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionsKey, setSessionsKey] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      setProfile((await api.get('/auth/me')).data.data);
    } catch (err) {
      setError(serverMessage(err, 'Your settings could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-[800px] p-4 md:p-8">
      <PageHeader title="Settings" subtitle="Your profile, password and signed-in devices." />

      {loading ? (
        <LoadingState lines={8} />
      ) : !profile ? (
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      ) : (
        <div className="flex flex-col gap-6">
          <ProfileSection profile={profile} onSaved={load} />
          <PasswordSection onChanged={() => setSessionsKey((k) => k + 1)} />

          <Section title="Organization">
            <dl className="grid grid-cols-[8rem_1fr] gap-3 text-sm">
              <dt className="text-gray-500">Institution</dt>
              <dd className="text-gray-900">{profile.organizationName || NO_VALUE}</dd>
              <dt className="text-gray-500">Department</dt>
              <dd className="text-gray-900">{profile.departmentName || NO_VALUE}</dd>
            </dl>
            {profile.role === 'ADMIN' ? (
              <Link href="/admin/settings" className="ds-focus mt-4 inline-block rounded text-sm font-semibold underline underline-offset-4">
                Change organization settings
              </Link>
            ) : (
              <p className="mt-4 text-sm text-gray-600">Only an administrator can change these.</p>
            )}
          </Section>

          <DevicesSection reloadKey={sessionsKey} />
          <StorageSection />
        </div>
      )}
    </div>
  );
}
