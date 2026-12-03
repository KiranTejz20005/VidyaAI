'use client';

import { RoleAreaGuard } from '@/components/ui/RoleGate';

/**
 * Teacher area role gate (TEACHER/FACULTY, plus SUPER_ADMIN as AppShell's
 * route permissions already allow; see ROLE_AREAS in lib/roles). UX only: the
 * API enforces access.
 */
export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleAreaGuard area="teacher" deniedMessage="This section is only available for teachers.">
      {children}
    </RoleAreaGuard>
  );
}
