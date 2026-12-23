import { Workflow } from 'lucide-react';
import { NotAvailable } from '@/components/admin/NotAvailable';

export default function WorkflowDesignerPage() {
  return (
    <NotAvailable
      title="Workflow designer"
      subtitle="Chain AI steps into a reusable workflow."
      icon={<Workflow size={24} />}
      description="Workflows cannot be built or run from this page yet."
      links={[{ href: '/super-admin/providers', label: 'AI providers' }]}
    />
  );
}
