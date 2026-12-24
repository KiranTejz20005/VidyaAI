import { Activity } from 'lucide-react';
import { NotAvailable } from '@/components/admin/NotAvailable';

export default function AgentMonitorPage() {
  return (
    <NotAvailable
      title="Agent monitor"
      subtitle="Calls, latency and errors for each AI agent."
      icon={<Activity size={24} />}
      description="Usage is not recorded per agent yet. Measured cost and latency for each AI provider are available now."
      links={[
        { href: '/super-admin/providers', label: 'AI providers' },
        { href: '/super-admin/system-health', label: 'System health' },
      ]}
    />
  );
}
