'use client';

import { useCallback, useEffect, useState } from 'react';
import { Cpu, DollarSign, Timer } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, LoadingState, MetricCard, PageHeader } from '@/design-system';
import { adminService } from '@/services/admin.service';
import { serverMessage } from '@/lib/admin-accounts';
import { formatCount, formatMs, formatUsd, NO_VALUE, providerTone } from '@/lib/admin-format';

interface ProviderRow {
  id: string;
  name: string;
  status: string;
  activeModels: string | null;
  costMtd: number;
  avgLatency: number;
}

interface ProvidersData {
  kpis: { activeModels: number; mtdSpending: number; avgLatency: number | null };
  providers: ProviderRow[];
}

const BADGE = { success: 'success', warning: 'warning', neutral: 'draft' } as const;

export default function ProvidersPage() {
  const [data, setData] = useState<ProvidersData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await adminService.getProviders());
    } catch (err) {
      setError(serverMessage(err, 'AI providers could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const providers = data?.providers ?? [];

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader title="AI providers" subtitle="Cost and speed of the AI calls made this month." />

      {loading ? (
        <LoadingState lines={6} />
      ) : error || !data ? (
        <ErrorState message={error ?? undefined} onRetry={load} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricCard icon={<Cpu size={18} />} label="Providers" value={formatCount(data.kpis.activeModels)} description="Configured or used this month" />
            <MetricCard icon={<DollarSign size={18} />} label="Spend this month" value={formatUsd(data.kpis.mtdSpending)} description="From recorded AI calls" />
            <MetricCard icon={<Timer size={18} />} label="Average response" value={formatMs(data.kpis.avgLatency)} description={data.kpis.avgLatency == null ? 'No calls recorded this month' : 'All recorded calls this month'} />
          </div>

          <Card>
            {providers.length === 0 ? (
              <EmptyState icon={<Cpu size={24} />} title="No AI provider is set up" description="Add a provider's API key to the server environment and restart the API. It will then appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-gray-500">
                      <th scope="col" className="px-4 py-3 font-semibold">Provider</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Models used</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Spend</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Average response</th>
                    </tr>
                  </thead>
                  <tbody>
                    {providers.map((p) => (
                      <tr key={p.id} className="border-b border-gray-50 last:border-0">
                        <th scope="row" className="px-4 py-3 font-semibold text-gray-900">{p.name}</th>
                        <td className="px-4 py-3">
                          <Badge variant={BADGE[providerTone(p.status)]}>{p.status === 'Configured' ? 'Configured, not used yet' : p.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-gray-600">{p.activeModels || NO_VALUE}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatUsd(p.costMtd)}</td>
                        {/* The API reports 0 when nothing was measured. */}
                        <td className="px-4 py-3 text-right tabular-nums">{formatMs(p.avgLatency || null)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <p className="text-sm text-gray-500">API keys are set in the server environment and cannot be viewed or changed here.</p>
        </div>
      )}
    </div>
  );
}
