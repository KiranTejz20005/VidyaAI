'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/design-system';
import { describeStudent, searchStudents, type EligibleStudent } from '@/lib/group-roster';

interface StudentPickerProps {
  students: EligibleStudent[];
  selected: EligibleStudent[];
  onChange: (next: EligibleStudent[]) => void;
}

/** Searchable checkbox list of students that can be added to a group. */
export function StudentPicker({ students, selected, onChange }: StudentPickerProps) {
  const [query, setQuery] = useState('');
  const visible = useMemo(() => searchStudents(students, query), [students, query]);
  const selectedIds = useMemo(() => new Set(selected.map((s) => s.userId)), [selected]);

  const toggle = (student: EligibleStudent) =>
    onChange(
      selectedIds.has(student.userId)
        ? selected.filter((s) => s.userId !== student.userId)
        : [...selected, student],
    );

  if (students.length === 0) {
    return (
      <p className="rounded-xl bg-[var(--bg-hover)] p-6 text-center text-sm text-[var(--text-secondary)]">
        No students available to add.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Input
        type="search"
        aria-label="Search students"
        placeholder="Search by name, roll number or class"
        icon={<Search size={16} />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {visible.length === 0 ? (
        <p className="p-6 text-center text-sm text-[var(--text-secondary)]">No students match your search.</p>
      ) : (
        <ul className="grid max-h-[400px] grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-3 overflow-y-auto">
          {visible.map((student) => {
            const checked = selectedIds.has(student.userId);
            return (
              <li key={student.userId}>
                <label
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${
                    checked ? 'border-[var(--brand)] bg-[var(--brand-light)]' : 'border-[var(--border)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(student)}
                    className="size-5 shrink-0 accent-[var(--brand)]"
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-[var(--text-primary)]">{student.name}</span>
                    <span className="block truncate text-xs text-[var(--text-secondary)]">{describeStudent(student)}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
