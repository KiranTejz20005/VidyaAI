import {
  Activity, BarChart3, BookOpen, Building2, Calculator, CheckSquare, ClipboardCheck, Cpu, FileText,
  Megaphone, MessageSquare, Network, Settings, Users, type LucideIcon,
} from 'lucide-react';
import { toRole, type Role } from '@/lib/roles';

export interface CommandAction {
  title: string;
  path: string;
  category: string;
  icon: LucideIcon;
}

const COMMAND_ACTIONS: Record<Role, CommandAction[]> = {
  SUPER_ADMIN: [
    { title: 'Platform overview', path: '/super-admin', category: 'Navigation', icon: Building2 },
    { title: 'Organizations', path: '/super-admin/organizations', category: 'Management', icon: Building2 },
    { title: 'Users', path: '/super-admin/users', category: 'Management', icon: Users },
    { title: 'System health', path: '/super-admin/system-health', category: 'System', icon: Activity },
    { title: 'Audit logs', path: '/super-admin/audit', category: 'System', icon: FileText },
    { title: 'AI providers', path: '/super-admin/providers', category: 'AI', icon: Cpu },
    { title: 'AI control center', path: '/super-admin/ai/control-center', category: 'AI', icon: Network },
    { title: 'Workflow designer', path: '/super-admin/ai/workflow-designer', category: 'AI', icon: Network },
    { title: 'Agent monitor', path: '/super-admin/ai/agent-monitor', category: 'AI', icon: Activity },
  ],
  ADMIN: [
    { title: 'Dashboard', path: '/admin', category: 'Navigation', icon: Building2 },
    { title: 'Faculty and students', path: '/admin/users', category: 'Management', icon: Users },
    { title: 'Classes and sections', path: '/admin/classes', category: 'Management', icon: BookOpen },
    { title: 'Approvals', path: '/admin/approvals', category: 'Management', icon: ClipboardCheck },
    { title: 'Outcome-based education (OBE)', path: '/admin/obe', category: 'Management', icon: Calculator },
    { title: 'Analytics', path: '/admin/analytics', category: 'Analytics', icon: BarChart3 },
    { title: 'Research analytics', path: '/admin/research', category: 'Analytics', icon: BarChart3 },
    { title: 'Integrations', path: '/admin/integrations', category: 'Settings', icon: Network },
    { title: 'Branding', path: '/admin/branding', category: 'Settings', icon: Settings },
    { title: 'Settings', path: '/admin/settings', category: 'Settings', icon: Settings },
  ],
  TEACHER: [
    { title: 'Dashboard', path: '/teacher', category: 'Navigation', icon: BookOpen },
    { title: 'Create a quiz', path: '/generate', category: 'Academics', icon: FileText },
    { title: 'Assignments', path: '/assignments', category: 'Academics', icon: FileText },
    { title: 'Groups', path: '/teacher/groups', category: 'Academics', icon: Users },
    { title: 'Resource library', path: '/teacher/library', category: 'Academics', icon: BookOpen },
    { title: 'Outcome-based education (OBE)', path: '/teacher/obe', category: 'Academics', icon: Calculator },
    { title: 'Class insights', path: '/teacher/insights', category: 'Academics', icon: BarChart3 },
    { title: 'Record attendance', path: '/teacher/attendance', category: 'Academics', icon: CheckSquare },
    { title: 'Announcements', path: '/teacher/announcements', category: 'Communication', icon: Megaphone },
  ],
  STUDENT: [
    { title: 'Dashboard', path: '/student', category: 'Navigation', icon: BookOpen },
    { title: 'Tests and exams', path: '/student/assessments', category: 'Academics', icon: FileText },
    { title: 'Results and analytics', path: '/student/results', category: 'Analytics', icon: Activity },
    { title: 'AI tutor', path: '/student/tutor', category: 'Academics', icon: BookOpen },
    { title: 'Discussions', path: '/student/community/discussions', category: 'Community', icon: MessageSquare },
    { title: 'Settings', path: '/settings', category: 'Preferences', icon: Settings },
  ],
};

export function commandActionsFor(role?: string | null): CommandAction[] {
  const known = toRole(role);
  return known ? COMMAND_ACTIONS[known] : [];
}

export function searchActions(actions: CommandAction[], query: string): CommandAction[] {
  const q = query.trim().toLowerCase();
  return actions.filter((action) => `${action.title} ${action.category}`.toLowerCase().includes(q));
}
