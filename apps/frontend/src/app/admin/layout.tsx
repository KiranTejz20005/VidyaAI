'use client';

import { RoleAreaGuard } from '@/components/ui/RoleGate';

/**
 * Admin area role gate (ADMIN and SUPER_ADMIN; see ROLE_AREAS in lib/roles).
 * UX only: the API enforces admin permissions itself. Forced password reset is
 * handled globally by AppShell → ForcePasswordResetGate (not duplicated here).
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleAreaGuard area="admin" deniedMessage="You do not have administrative privileges to access this area.">
      {children}
    </RoleAreaGuard>
  );
}
