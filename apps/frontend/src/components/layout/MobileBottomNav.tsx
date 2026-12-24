'use client';

import { Fragment } from 'react';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isNavItemActive, mobileNavFor } from '@/config/mobile-nav';
import { ROLES, toRole } from '@/lib/roles';
import { useAuthStore } from '@/store/auth.store';

export function MobileBottomNav() {
  const pathname = usePathname();
  const role = useAuthStore((s) => s.user?.role);
  const items = mobileNavFor(role);
  const canCreateAssignment = toRole(role) === ROLES.TEACHER;
  if (items.length === 0) return null;

  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
      {items.map((item, index) => {
        const active = isNavItemActive(pathname, item);
        const Icon = item.icon;
        return (
          <Fragment key={item.href}>
            {canCreateAssignment && index === 2 && (
              <Link href="/assignments/create" className="mobile-nav-fab" aria-label="Create assignment">
                <Plus size={22} aria-hidden="true" />
              </Link>
            )}
            <Link href={item.href} className={`mobile-nav-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
              <Icon size={20} strokeWidth={active ? 2.5 : 1.8} aria-hidden="true" />
              <span className="mobile-nav-label">{item.label}</span>
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
