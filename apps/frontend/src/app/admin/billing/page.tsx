'use client';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Receipt } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '@/design-system';
import { api } from '@/lib/api';
import { orgQuery, serverMessage } from '@/lib/admin-accounts';
import { formatCount, humanize, usedPercent } from '@/lib/admin-format';
import { useAdminAuthStore } from '@/store/admin-auth.store';

interface Invoice {
  id: string;
  amount: number;
  currency: string;
  status: string;
  pdfUrl?: string | null;
  createdAt: string;
}

interface BillingData {
  plan: string;
  status: string;
  expiresAt: string | null;
  invoices: Invoice[];
  usage: Record<string, number>;
  limits: Record<string, number>;
}

const USAGE_ROWS = [
  { key: 'generations', label: 'AI generations', unit: '' },
  { key: 'tokens', label: 'AI tokens', unit: '' },
  { key: 'storageMb', label: 'Storage', unit: ' MB' },
];

function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

export default function BillingPage() {
  const orgId = useAdminAuthStore((s) => s.activeOrganizationId);

  const [data, setData] = useState<BillingData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!orgId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const query = orgQuery(orgId);
      // In order: the first call creates the free subscription the second one reads.
      const subscription = (await api.get(`/admin/billing/subscriptions/${orgId}${query}`)).data.data;
      const usage = (await api.get(`/admin/billing/usage/${orgId}${query}`)).data.data;
      setData({
        plan: subscription.plan,
        status: subscription.status,
        expiresAt: subscription.expiresAt ?? null,
        invoices: subscription.invoices ?? [],
        usage: usage?.usage ?? {},
        limits: usage?.limits ?? {},
      });
    } catch (err) {
      setError(serverMessage(err, 'Billing details could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader title="Billing" subtitle="Your plan, what you have used and your invoices." />

      {loading ? (
        <LoadingState lines={6} />
      ) : !orgId ? (
        <Card>
          <EmptyState icon={<CreditCard size={24} />} title="Choose an organization" description="Billing belongs to one organization. Open one first to see its plan." />
        </Card>
      ) : error || !data ? (
        <ErrorState message={error ?? undefined} onRetry={load} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card padding="24px">
            <h2 className="text-base font-bold text-gray-900">Plan</h2>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="text-2xl font-bold text-gray-900">{humanize(data.plan)}</span>
              <Badge variant={data.status === 'ACTIVE' ? 'success' : 'warning'}>{humanize(data.status)}</Badge>
            </div>
            <p className="mt-3 text-sm text-gray-600">
              {data.expiresAt ? `Ends on ${new Date(data.expiresAt).toLocaleDateString()}.` : 'No end date is set.'} To change your plan, contact the platform administrator.
            </p>
          </Card>

          <Card padding="24px">
            <h2 className="text-base font-bold text-gray-900">Usage</h2>
            <dl className="mt-4 flex flex-col gap-5">
              {USAGE_ROWS.map(({ key, label, unit }) => {
                const used = data.usage[key];
                const limit = data.limits[key];
                const percent = usedPercent(used, limit);
                return (
                  <div key={key}>
                    <div className="flex justify-between gap-4 text-sm">
                      <dt className="font-semibold text-gray-700">{label}</dt>
                      <dd className="tabular-nums text-gray-600">
                        {formatCount(used)}
                        {percent !== null ? ` of ${formatCount(limit)}` : ''}
                        {unit}
                      </dd>
                    </div>
                    {percent !== null && (
                      <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
                        <div className={`h-full rounded-full ${percent >= 90 ? 'bg-red-500' : 'bg-gray-900'}`} style={{ width: `${percent}%` }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </dl>
          </Card>

          <Card padding="24px" className="lg:col-span-2">
            <h2 className="text-base font-bold text-gray-900">Invoices</h2>
            {data.invoices.length === 0 ? (
              <EmptyState icon={<Receipt size={24} />} title="No invoices" description="Invoices will be listed here once one is issued." />
            ) : (
              <ul className="mt-4 divide-y divide-gray-100">
                {data.invoices.map((invoice) => (
                  <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <span className="text-gray-600">{new Date(invoice.createdAt).toLocaleDateString()}</span>
                    <span className="font-semibold tabular-nums text-gray-900">{formatMoney(invoice.amount, invoice.currency)}</span>
                    <Badge variant={invoice.status === 'PAID' ? 'success' : 'pending'}>{humanize(invoice.status)}</Badge>
                    {invoice.pdfUrl ? (
                      <a href={invoice.pdfUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">
                        Open PDF
                      </a>
                    ) : (
                      <span className="text-gray-500">No PDF</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
