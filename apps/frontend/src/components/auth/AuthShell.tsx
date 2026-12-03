import Link from 'next/link';
import type { ReactNode } from 'react';

export const authFieldClass =
  'auth-field w-full rounded-[14px] border border-neutral-200/90 bg-white px-3.5 py-3 text-[15px] leading-snug text-neutral-900 placeholder:text-neutral-400 transition-[border-color,background-color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] focus:border-neutral-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:opacity-60';

export const authPrimaryButtonClass =
  'flex w-full items-center justify-center gap-2 rounded-full bg-neutral-900 py-3 text-[15px] font-semibold tracking-[-0.01em] text-white shadow-sm transition-[transform,background-color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-neutral-800 active:scale-[0.96] disabled:opacity-50 disabled:active:scale-100';

interface AuthShellProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** Centered single-column layout shared by the account-recovery screens (same type and spacing as sign-in). */
export function AuthShell({ title, description, children, footer }: AuthShellProps) {
  return (
    <div className="flex min-h-dvh w-full flex-col justify-between bg-white p-4 font-sans text-neutral-950 antialiased selection:bg-neutral-900 selection:text-white sm:p-6 lg:p-8">
      <header>
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-base font-bold tracking-tight text-neutral-950 transition-opacity duration-150 hover:opacity-80 sm:text-lg"
        >
          <img src="/logo.png" alt="" className="h-7 w-7 object-contain" />
          VIDYA AI
        </Link>
      </header>

      <main className="mx-auto my-auto w-full max-w-[390px] py-8">
        <div className="mb-6 text-center">
          <h1 className="text-balance text-[28px] font-bold tracking-[-0.03em] text-neutral-900 sm:text-[32px]">{title}</h1>
          {description ? (
            <p className="mt-1.5 text-pretty text-[13px] leading-relaxed text-neutral-500">{description}</p>
          ) : null}
        </div>
        {children}
        {footer ? <div className="mt-6 text-center text-[13px] text-neutral-500">{footer}</div> : null}
      </main>

      <footer className="flex flex-col items-center justify-between gap-2 border-t border-neutral-100 pt-3 text-[11px] text-neutral-400 sm:flex-row">
        <span>&copy; {new Date().getFullYear()} Vidya AI. All rights reserved.</span>
        <div className="flex gap-4">
          <Link href="/privacy" className="transition-colors duration-150 hover:text-neutral-600">
            Privacy Policy
          </Link>
          <Link href="/terms" className="transition-colors duration-150 hover:text-neutral-600">
            Terms of Service
          </Link>
        </div>
      </footer>
    </div>
  );
}

export const authLinkClass =
  'font-semibold text-neutral-900 underline decoration-neutral-300 underline-offset-2 transition-colors duration-150 hover:decoration-neutral-900';
