'use client';

import { useCallback, useEffect, useState } from 'react';
import { Cpu, Database, HardDrive, RefreshCw, Server } from 'lucide-react';
import { Badge, Button, Card, ErrorState, LoadingState, MetricCard, PageHeader } from '@/design-system';
import { adminService } from '@/services/admin.service';
import { serverMessage } from '@/lib/admin-accounts';
import { formatDuration, formatMs, humanize, isFailedAction, NO_VALUE } from '@/lib/admin-format';

interface SystemHealth {
  uptimeSeconds?: number;
  dbLatencyMs?: number;
  redisConnected?: boolean;
  /** Node heap of the API process, for example "0.12GB / 0.2GB". */
  memory?: string;
  /** Audit events per hour, oldest first; the last entry is the current hour. */
  traffic24h?: number[];
  aiProviders?: { providerName: string; modelName: string; latencyMs: number | null }[];
  events?: { id: string; action: string; userName?: string; createdAt: string }[];
}

const REFRESH_MS = 30_000;

export default function SystemHealthPage() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setChecking(true);
    try {
      setHealth(await adminService.getSystemHealth());
      setCheckedAt(new Date());
      setError(null);
    } catch (err) {
      setError(serverMessage(err, 'System health could not be loaded.'));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const activity = health?.traffic24h ?? [];
  const peak = Math.max(0, ...activity);
  const activityTotal = activity.reduce((sum, n) => sum + n, 0);
  const providers = health?.aiProviders ?? [];
  const events = health?.events ?? [];

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader
        title="System health"
        subtitle={checkedAt ? `Last checked at ${checkedAt.toLocaleTimeString()}.` : 'Live checks of the API, database and cache.'}
        actions={
          <Button variant="outline" size="sm" icon={<RefreshCw size={16} />} loading={checking && health !== null} onClick={() => void load()}>
            Check again
          </Button>
        }
      />

      {!health ? (
        error ? <ErrorState message={error} onRetry={() => void load()} /> : <LoadingState lines={8} />
      ) : (
        <div className="flex flex-col gap-6">
          {error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              The latest check failed: {error} The figures below are from the last successful check.
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard icon={<Server size={18} />} label="API running for" value={formatDuration(health.uptimeSeconds)} description="Since the last restart" />
            <MetricCard icon={<Database size={18} />} label="Database response" value={formatMs(health.dbLatencyMs)} description="One test query" />
            <MetricCard
              icon={<HardDrive size={18} />}
              label="Redis"
              value={health.redisConnected == null ? NO_VALUE : health.redisConnected ? 'Connected' : 'Not connected'}
              badgeText={health.redisConnected === false ? 'Needs attention' : undefined}
              badgeVariant="warning"
              description="Used for queues and caching"
            />
            <MetricCard icon={<Cpu size={18} />} label="API memory" value={health.memory ?? NO_VALUE} description="Heap used of heap reserved" />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card padding="24px">
              <h2 className="text-base font-bold text-gray-900">Recorded activity, last 24 hours</h2>
              <p className="mt-1 text-sm text-gray-600">
                {activityTotal === 0 ? 'No audit events were recorded.' : `${activityTotal.toLocaleString('en-US')} audit events, by hour. The busiest hour had ${peak.toLocaleString('en-US')}.`}
              </p>
              {activityTotal > 0 && (
                <>
                  <div aria-hidden="true" className="mt-4 flex h-40 items-end gap-1">
                    {activity.map((count, i) => (
                      <div key={i} title={`${count} events`} className="flex-1 rounded-t-sm bg-gray-900" style={{ height: `${(count / peak) * 100}%`, minHeight: count > 0 ? 3 : 0 }} />
                    ))}
                  </div>
                  <div aria-hidden="true" className="mt-2 flex justify-between border-t border-gray-100 pt-2 text-xs text-gray-500">
                    <span>24 hours ago</span>
                    <span>Now</span>
                  </div>
                </>
              )}
            </Card>

            <Card padding="24px">
              <h2 className="text-base font-bold text-gray-900">AI providers</h2>
              <p className="mt-1 text-sm text-gray-600">Average response time over the last 24 hours.</p>
              {providers.length === 0 ? (
                <p className="mt-6 text-sm text-gray-600">No provider has an API key on the server.</p>
              ) : (
                <ul className="mt-4 divide-y divide-gray-100">
                  {providers.map((p) => (
                    <li key={p.providerName} className="flex items-center justify-between gap-4 py-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold capitalize text-gray-900">{p.providerName}</div>
                        <div className="truncate text-sm text-gray-500">{p.latencyMs == null ? 'API key configured' : p.modelName}</div>
                      </div>
                      <span className="shrink-0 text-sm tabular-nums text-gray-700">{p.latencyMs == null ? 'No calls yet' : formatMs(p.latencyMs)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card padding="24px">
            <h2 className="text-base font-bold text-gray-900">Latest events</h2>
            <p className="mt-1 text-sm text-gray-600">The most recent audit events across the platform.</p>
            {events.length === 0 ? (
              <p className="mt-6 text-sm text-gray-600">Nothing has been recorded yet.</p>
            ) : (
              <ul className="mt-4 max-h-96 divide-y divide-gray-100 overflow-y-auto">
                {events.map((event) => (
                  <li key={event.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-semibold text-gray-900">{humanize(event.action)}</span>
                      {isFailedAction(event.action) && <Badge variant="error">Failed</Badge>}
                      <span className="text-gray-500">{event.userName || 'System'}</span>
                    </span>
                    <time dateTime={event.createdAt} className="tabular-nums text-gray-500">
                      {new Date(event.createdAt).toLocaleString()}
                    </time>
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
