'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { PASSWORD_MIN_LENGTH as MIN_LENGTH, passwordProblem } from '@/lib/password-policy';
import { AuthShell, authFieldClass, authLinkClass, authPrimaryButtonClass } from '@/components/auth/AuthShell';

function messageFrom(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: { message?: string; error?: string } } })?.response;
  if (response?.status === 429) return 'Too many attempts. Please wait a while before trying again.';
  return (
    response?.data?.message ||
    response?.data?.error ||
    'This reset link is invalid or has expired. Request a new one and try again.'
  );
}

function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = useMemo(() => (password ? passwordProblem(password) : null), [password]);
  const mismatch = confirm.length > 0 && confirm !== password;
  const canSubmit = Boolean(token) && !passwordProblem(password) && password === confirm && !isSubmitting;

  if (!token) {
    return (
      <AuthShell
        title="Link not valid"
        description="This password reset link is missing its token. Open the link from your email again, or request a new one."
      >
        <Link href="/forgot-password" className={authPrimaryButtonClass}>
          Request a new link
        </Link>
      </AuthShell>
    );
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await api.post('/auth/reset-password', { token, newPassword: password });
      toast.success('Password updated. Please sign in.');
      router.replace('/login');
    } catch (err) {
      setError(messageFrom(err));
      setIsSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Choose a new password"
      description="Pick something you haven't used before. You'll be asked to sign in again afterwards."
      footer={
        <Link href="/login" className={authLinkClass}>
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {error ? (
          <div role="alert" className="rounded-[14px] border border-red-200/80 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">
            {error}{' '}
            <Link href="/forgot-password" className="font-semibold underline underline-offset-2">
              Request a new link
            </Link>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-password" className="text-[12px] font-semibold tracking-wide text-neutral-700">
            New password
          </label>
          <div className="relative">
            <input
              id="new-password"
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError(null);
              }}
              disabled={isSubmitting}
              aria-describedby="password-help"
              aria-invalid={problem ? true : undefined}
              className={`${authFieldClass} pr-12`}
            />
            <button
              type="button"
              onClick={() => setVisible((value) => !value)}
              aria-label={visible ? 'Hide password' : 'Show password'}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-neutral-400 transition-colors duration-150 hover:text-neutral-700"
            >
              {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <p id="password-help" className={`text-[12px] ${problem ? 'text-red-600' : 'text-neutral-500'}`}>
            {problem ?? `At least ${MIN_LENGTH} characters with an uppercase letter, a lowercase letter and a number.`}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="confirm-password" className="text-[12px] font-semibold tracking-wide text-neutral-700">
            Confirm new password
          </label>
          <input
            id="confirm-password"
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            disabled={isSubmitting}
            aria-invalid={mismatch ? true : undefined}
            className={authFieldClass}
          />
          {mismatch ? <p className="text-[12px] text-red-600">Passwords don&apos;t match.</p> : null}
        </div>

        <button type="submit" disabled={!canSubmit} className={authPrimaryButtonClass}>
          {isSubmitting ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>Updating…</span>
            </>
          ) : (
            <>
              <span>Update password</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
