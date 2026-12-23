import type { ReactNode } from 'react';

interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: ReactNode;
}

/** One headline figure. Shows only the value it is given: no trend or sparkline without real history. */
export function StatCard({ label, value, hint, icon }: StatCardProps) {
  return (
    <article className="flex min-h-34 flex-col justify-between gap-3 rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">{label}</h2>
        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-neutral-600">
          {icon}
        </span>
      </div>
      <div>
        <p className="text-2xl font-bold tracking-tight text-neutral-900 tabular-nums">{value}</p>
        {hint && <p className="mt-1 text-xs font-medium text-neutral-500">{hint}</p>}
      </div>
    </article>
  );
}
