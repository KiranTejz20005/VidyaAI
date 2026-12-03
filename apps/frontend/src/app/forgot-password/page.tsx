'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { AuthShell, authFieldClass, authLinkClass, authPrimaryButtonClass } from '@/components/auth/AuthShell';

const FALLBACK_ERROR = "We couldn't send the reset link. Please try again in a moment.";

function messageFrom(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: { message?: string; error?: string } } })?.response;
  if (response?.status === 429) return 'Too many requests. Please wait a while before trying again.';
  return response?.data?.message || response?.data?.error || FALLBACK_ERROR;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (!address || isSubmitting) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await api.post('/auth/forgot-password', { email: address });
      setSentTo(address);
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <AuthShell
        title="Check your email"
        description={
          <>
            If an account exists for <strong className="font-semibold text-neutral-900">{sentTo}</strong>, we&apos;ve sent a
            link to reset your password. It expires soon, so use it right away.
          </>
        }
        footer={
          <>
            Wrong address?{' '}
            <button type="button" onClick={() => setSentTo(null)} className={`cursor-pointer ${authLinkClass}`}>
              Try again
            </button>
          </>
        }
      >
        <div className="flex flex-col items-center gap-4">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" aria-hidden="true" />
          <Link href="/login" className={authPrimaryButtonClass}>
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Forgot password?"
      description="Enter the email you signed up with and we'll send you a link to choose a new password."
      footer={
        <>
          Remembered it?{' '}
          <Link href="/login" className={authLinkClass}>
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {error ? (
          <div
            role="alert"
            className="rounded-[14px] border border-red-200/80 bg-red-50 px-3 py-2.5 text-[13px] text-red-700"
          >
            {error}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-[12px] font-semibold tracking-wide text-neutral-700">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
            placeholder="name@university.edu"
            disabled={isSubmitting}
            className={authFieldClass}
          />
        </div>

        <button type="submit" disabled={isSubmitting || !email.trim()} className={authPrimaryButtonClass}>
          {isSubmitting ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>Sending…</span>
            </>
          ) : (
            <>
              <span>Send reset link</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </AuthShell>
  );
}
