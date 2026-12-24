'use client';

import { useId } from 'react';
import { Input } from '@/design-system';

export interface GroupDetails {
  name: string;
  description: string;
  subject: string;
}

export function GroupDetailsFields({
  value,
  onChange,
}: {
  value: GroupDetails;
  onChange: (next: GroupDetails) => void;
}) {
  const descriptionId = useId();
  return (
    <div className="flex flex-col gap-4">
      <Input
        label="Group name"
        value={value.name}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
        placeholder="e.g. Math Club, Remedial English"
        required
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={descriptionId} className="text-sm font-semibold text-[var(--text-secondary)]">
          Description
        </label>
        <textarea
          id={descriptionId}
          value={value.description}
          onChange={(e) => onChange({ ...value, description: e.target.value })}
          placeholder="What is this group for?"
          rows={3}
          className="ds-focus w-full resize-y rounded-[var(--radius-md)] border border-[var(--border)] bg-white px-3.5 py-2.5 text-base text-[var(--text-primary)]"
        />
      </div>
      <Input
        label="Subject"
        value={value.subject}
        onChange={(e) => onChange({ ...value, subject: e.target.value })}
        placeholder="e.g. Mathematics"
      />
    </div>
  );
}
