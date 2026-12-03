'use client';

import { RoleAreaGuard } from '@/components/ui/RoleGate';

/**
 * Student portal role gate (STUDENT only; see ROLE_AREAS in lib/roles).
 * Anyone else is sent to their own home. UX only: the API enforces access.
 */
export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleAreaGuard area="student" deniedMessage="This section is only available for students." redirectMisrouted>
      {children}
    </RoleAreaGuard>
  );
}
