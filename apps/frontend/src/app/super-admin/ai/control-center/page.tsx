import { SlidersHorizontal } from 'lucide-react';
import { NotAvailable } from '@/components/admin/NotAvailable';

export default function AiControlCenterPage() {
  return (
    <NotAvailable
      title="AI control center"
      subtitle="Tools and prompts used by the AI features."
      icon={<SlidersHorizontal size={24} />}
      description="Tools and prompts are part of the application code and cannot be inspected or changed from here yet."
      links={[{ href: '/super-admin/providers', label: 'AI providers' }]}
    />
  );
}
