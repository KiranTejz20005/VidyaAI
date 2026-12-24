'use client';

import { GraduationCap } from 'lucide-react';
import { EmptyState, PageHeader } from '@/design-system';

/**
 * Research supervision has no backend (no thesis, defence or similarity models),
 * so there is nothing real to show here.
 */
export default function SupervisorDashboard() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Research Supervision" subtitle="Thesis and dissertation tracking" />
      <EmptyState
        icon={<GraduationCap size={32} />}
        title="Research supervision is not available yet"
        description="Thesis tracking is not part of this version of VidyaAI. Your classes, assessments and groups are on your main dashboard."
      />
    </div>
  );
}
