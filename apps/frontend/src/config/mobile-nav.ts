import { BarChart3, Building2, ClipboardCheck, ClipboardList, FileText, LayoutGrid, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { toRole, type Role } from '@/lib/roles';

export interface MobileNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Role homes match exactly; every other tab also covers its sub-pages. */
  exact?: boolean;
}

const MOBILE_NAV: Record<Role, MobileNavItem[]> = {
  SUPER_ADMIN: [
    { href: '/super-admin', label: 'Home', icon: LayoutGrid, exact: true },
    { href: '/super-admin/organizations', label: 'Schools', icon: Building2 },
    { href: '/super-admin/users', label: 'Users', icon: Users },
    { href: '/super-admin/analytics', label: 'Analytics', icon: BarChart3 },
  ],
  ADMIN: [
    { href: '/admin', label: 'Home', icon: LayoutGrid, exact: true },
    { href: '/admin/users', label: 'People', icon: Users },
    { href: '/admin/approvals', label: 'Approvals', icon: ClipboardCheck },
    { href: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  ],
  TEACHER: [
    { href: '/teacher', label: 'Dashboard', icon: LayoutGrid, exact: true },
    { href: '/papers', label: 'Papers', icon: FileText },
    { href: '/assignments', label: 'Assignments', icon: ClipboardList },
    { href: '/generate', label: 'Quiz Room', icon: Sparkles },
  ],
  STUDENT: [
    { href: '/student', label: 'Home', icon: LayoutGrid, exact: true },
    { href: '/student/assessments', label: 'Tests', icon: ClipboardList },
    { href: '/student/tutor', label: 'Tutor', icon: Sparkles },
    { href: '/student/results', label: 'Results', icon: FileText },
  ],
};

export function mobileNavFor(role?: string | null): MobileNavItem[] {
  const known = toRole(role);
  return known ? MOBILE_NAV[known] : [];
}

export function isNavItemActive(pathname: string, { href, exact }: Pick<MobileNavItem, 'href' | 'exact'>): boolean {
  return pathname === href || (!exact && pathname.startsWith(`${href}/`));
}
