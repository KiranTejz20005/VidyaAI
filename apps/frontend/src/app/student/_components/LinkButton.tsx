import Link from 'next/link';
import type { ReactNode } from 'react';

interface LinkButtonProps {
  href: string;
  children: ReactNode;
  icon?: ReactNode;
  variant?: 'primary' | 'secondary';
  className?: string;
}

const VARIANTS = {
  primary: 'bg-(--brand) text-white hover:bg-(--brand-hover)',
  secondary: 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50',
};

/** A link that looks like a button. Avoids nesting a button inside a link, which is invalid and tabs twice. */
export function LinkButton({ href, children, icon, variant = 'primary', className = '' }: LinkButtonProps) {
  return (
    <Link
      href={href}
      className={`ds-focus ds-press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold shadow-xs ${VARIANTS[variant]} ${className}`}
    >
      {icon}
      {children}
    </Link>
  );
}
