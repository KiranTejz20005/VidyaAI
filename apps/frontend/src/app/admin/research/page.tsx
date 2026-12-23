import { BookOpen } from 'lucide-react';
import { NotAvailable } from '@/components/admin/NotAvailable';

export default function AdminResearchPage() {
  return (
    <NotAvailable
      title="Research"
      subtitle="Publications, patents and funding across the institution."
      icon={<BookOpen size={24} />}
      description="Vidya does not collect research records yet, so there are no figures to show. Teaching and assessment figures are on the analytics page."
      links={[{ href: '/admin/analytics', label: 'Open analytics' }]}
    />
  );
}
