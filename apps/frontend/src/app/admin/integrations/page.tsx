import { Plug } from 'lucide-react';
import { NotAvailable } from '@/components/admin/NotAvailable';

export default function AdminIntegrationsPage() {
  return (
    <NotAvailable
      title="Integrations"
      subtitle="Connections to other systems your institution uses."
      icon={<Plug size={24} />}
      description="Connecting an LMS, a workspace or single sign-on from this page is not supported yet, and nothing is being synced. You can bring people in now by importing a CSV or Excel file."
      links={[
        { href: '/admin/users', label: 'Import people' },
        { href: '/admin/classes', label: 'Manage classes' },
      ]}
    />
  );
}
