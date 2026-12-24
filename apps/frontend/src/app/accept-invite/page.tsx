'use client';

/** Linked from invitation emails: /accept-invite?token=… */

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { Button, Input } from '@/design-system';
import { api } from '@/lib/api';
import { serverMessage } from '@/lib/admin-accounts';
import { validatePasswordPolicy, PASSWORD_POLICY_HINT } from '@/lib/auth-http';

function AcceptInviteForm() {
  const router = useRouter();
  const token = useSearchParams().get('token')?.trim() || '';

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem =
      !firstName.trim() || !lastName.trim()
        ? 'Enter your first and last name.'
        : validatePasswordPolicy(password) || (password !== confirm ? 'The passwords do not match.' : null);
    setError(problem);
    if (problem) return;

    setSubmitting(true);
    try {
      // The server creates the account but does not sign the person in.
      await api.post('/auth/accept-invite', {
        token,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        password,
      });
      toast.success('Your account is ready. Sign in with your new password.');
      router.replace('/login');
    } catch (err) {
      setError(serverMessage(err, 'This invitation is invalid or has expired.'));
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-lg sm:p-8">
      <h1 className="text-2xl font-bold text-foreground">Accept your invitation</h1>

      {!token ? (
        <p role="alert" className="mt-4 text-sm text-red-700">
          This link is incomplete. Open it again from the invitation email, or ask your admin for a new one.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">Choose a password to join. {PASSWORD_POLICY_HINT}</p>
          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input label="First name" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              <Input label="Last name" autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
            <Input label="Password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <Input label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" loading={submitting} style={{ width: '100%' }}>
              Create account
            </Button>
          </form>
        </>
      )}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-foreground underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-4">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading invitation…</p>}>
        <AcceptInviteForm />
      </Suspense>
    </div>
  );
}
