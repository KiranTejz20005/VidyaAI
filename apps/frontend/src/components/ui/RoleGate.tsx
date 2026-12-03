'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { EmptyState } from '@/design-system/EmptyState';
import { LoadingState } from '@/design-system/LoadingState';
import { areaHome, canAccessArea, hasAnyRole, type RoleArea } from '@/lib/roles';
import { getMisroutedRedirect } from '@/utils/navigation';

interface RoleGateProps {
  children: React.ReactNode;
  allowedRoles: readonly string[];
  fallback?: React.ReactNode;
}

/**
 * Renders `children` only when the current user's role (normalized, so
 * FACULTY counts as TEACHER and ORG_ADMIN as ADMIN) is in `allowedRoles`.
 * A SUPER_ADMIN always passes, matching the backend's `authorize`.
 *
 * UX only: the API enforces every permission itself.
 *
 * @example
 * <RoleGate allowedRoles={['ADMIN']}>
 *   <button>Approve</button>
 * </RoleGate>
 */
export function RoleGate({ children, allowedRoles, fallback = null }: RoleGateProps) {
  const role = useAuthStore((state) => state.user?.role);
  return <>{hasAnyRole(role, allowedRoles) ? children : fallback}</>;
}

interface RoleAreaGuardProps {
  area: RoleArea;
  children: React.ReactNode;
  /** Explains who the area is for on the Access Denied screen. */
  deniedMessage: string;
  /**
   * Send a signed-in user who does not belong here to their own home. Off by
   * default because AppShell already redirects on route permissions; the
   * student portal opts in to keep its original behavior.
   */
  redirectMisrouted?: boolean;
}

/**
 * Role check for a role-area layout (/admin, /super-admin, /teacher,
 * /student), driven by ROLE_AREAS in lib/roles. Signed-out visitors are sent
 * to /login. UX only: the API enforces every permission itself.
 */
export function RoleAreaGuard({ area, children, deniedMessage, redirectMisrouted = false }: RoleAreaGuardProps) {
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isLoading = useAuthStore((state) => state.isLoading);
  const router = useRouter();
  const allowed = isAuthenticated && canAccessArea(user?.role, area);

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    if (allowed || !redirectMisrouted) return;
    // Null (unknown role, or the user's home is this very area) stays on Access
    // Denied instead of bouncing between /dashboard and a role root forever.
    const target = getMisroutedRedirect(user?.role, areaHome(area));
    if (target) router.replace(target);
  }, [allowed, area, isAuthenticated, isLoading, redirectMisrouted, router, user?.role]);

  if (isLoading || !isAuthenticated) {
    return <LoadingState lines={3} />;
  }

  if (!allowed) {
    return (
      <EmptyState
        icon={<ShieldAlert size={32} aria-hidden="true" />}
        title="Access Denied"
        description={deniedMessage}
        action={() => router.push('/dashboard')}
        actionLabel="Go to Dashboard"
      />
    );
  }

  return <>{children}</>;
}
