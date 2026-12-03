'use client';

import { RoleAreaGuard } from '@/components/ui/RoleGate';

/**
 * Platform console role gate (SUPER_ADMIN only; see ROLE_AREAS in lib/roles).
 * AppShell redirects other roles; this keeps the page from rendering (and
 * firing API calls) while that happens. UX only: the API enforces access.
 */
export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleAreaGuard area="superAdmin" deniedMessage="This area is only available to platform super administrators.">
      {children}
    </RoleAreaGuard>
  );
}
