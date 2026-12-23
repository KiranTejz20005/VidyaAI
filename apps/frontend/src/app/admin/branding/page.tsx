import { Palette } from 'lucide-react';
import { NotAvailable } from '@/components/admin/NotAvailable';

export default function AdminBrandingPage() {
  return (
    <NotAvailable
      title="Branding"
      subtitle="How your institution looks inside Vidya."
      icon={<Palette size={24} />}
      heading="Custom themes are not available yet"
      description="Colors, custom domains and email templates cannot be changed yet. You can already set your institution's name and logo in settings."
      links={[{ href: '/admin/settings', label: 'Change name and logo' }]}
    />
  );
}
