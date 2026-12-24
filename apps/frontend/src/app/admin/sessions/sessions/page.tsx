'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListChecks, RefreshCw, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Input, LoadingState, MetricCard, PageHeader, Select } from '@/design-system';
import { Pagination } from '@/components/ui/Pagination';
import { api } from '@/lib/api';
import { orgQuery, serverMessage } from '@/lib/admin-accounts';
import { countLastDay, formatCount, humanize, isFailedAction } from '@/lib/admin-format';
import { useAdminAuthStore } from '@/store/admin-auth.store';

interface AuditLogRecord {
  id: string;
  action: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  user?: { firstName?: string; lastName?: string; email?: string } | null;
}

type Filter = 'ALL' | 'LOGINS' | 'FAILED';

const PAGE_SIZE = 20;
/** The API returns at most this many events, newest first. */
const MAX_EVENTS = 500;

const isLogin = (log: AuditLogRecord) => /LOGIN/i.test(log.action);
const userName = (log: AuditLogRecord) => (log.user ? `${log.user.firstName ?? ''} ${log.user.lastName ?? ''}`.trim() || log.user.email || 'Unknown user' : 'System');

export default function SessionActivityPage() {
  const activeOrganizationId = useAdminAuthStore((s) => s.activeOrganizationId);
  const [logs, setLogs] = useState<AuditLogRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditLogRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/admin/audit${orgQuery(activeOrganizationId)}`);
      setLogs(res.data.data ?? []);
    } catch (err) {
      setError(serverMessage(err, 'The activity log could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [activeOrganizationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const all = useMemo(() => logs ?? [], [logs]);
  const signIns = countLastDay(all.filter((l) => isLogin(l) && !isFailedAction(l.action)));
  const failedSignIns = countLastDay(all.filter((l) => isLogin(l) && isFailedAction(l.action)));
  // When the newest events alone fill the list, earlier ones from today may be missing from it.
  const isPartialDay = all.length >= MAX_EVENTS && countLastDay(all) === all.length;
  const more = isPartialDay ? '+' : '';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((log) => {
      if (filter === 'LOGINS' && !isLogin(log)) return false;
      if (filter === 'FAILED' && !isFailedAction(log.action)) return false;
      return !q || [userName(log), log.user?.email, log.ipAddress, humanize(log.action)].some((v) => v?.toLowerCase().includes(q));
    });
  }, [all, filter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader
        title="Sign-ins and activity"
        subtitle="Who signed in, what they did, and from which address."
        actions={
          <Button variant="outline" size="sm" icon={<RefreshCw size={16} />} loading={loading && logs !== null} onClick={() => void load()}>
            Refresh
          </Button>
        }
      />

      {loading && !logs ? (
        <LoadingState lines={8} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricCard icon={<ShieldCheck size={18} />} label="Sign-ins" value={`${formatCount(signIns)}${more}`} description="Last 24 hours" />
            <MetricCard
              icon={<ShieldAlert size={18} />}
              label="Failed sign-ins"
              value={`${formatCount(failedSignIns)}${more}`}
              description="Last 24 hours, for existing accounts"
              badgeText={failedSignIns > 0 ? 'Check these' : undefined}
              badgeVariant="warning"
            />
            <MetricCard
              icon={<ListChecks size={18} />}
              label="Events listed"
              value={formatCount(all.length)}
              description={all.length >= MAX_EVENTS ? 'Only the newest events are listed' : 'Everything recorded so far'}
            />
          </div>

          <Card>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row">
              <div className="flex-1">
                <Input
                  type="search"
                  aria-label="Search activity"
                  icon={<Search size={16} />}
                  placeholder="Search by name, email, address or action"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div className="sm:w-56">
                <Select
                  aria-label="Filter activity"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value as Filter);
                    setPage(1);
                  }}
                  options={[
                    { value: 'ALL', label: 'All activity' },
                    { value: 'LOGINS', label: 'Sign-ins only' },
                    { value: 'FAILED', label: 'Failed attempts' },
                  ]}
                />
              </div>
            </div>

            {filtered.length === 0 ? (
              <EmptyState icon={<ShieldCheck size={24} />} title="No activity found" description={all.length === 0 ? 'Nothing has been recorded yet.' : 'Nothing matches this search.'} />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-100 text-gray-500">
                        <th scope="col" className="px-3 py-3 font-semibold">When</th>
                        <th scope="col" className="px-3 py-3 font-semibold">Who</th>
                        <th scope="col" className="px-3 py-3 font-semibold">What</th>
                        <th scope="col" className="px-3 py-3 font-semibold">IP address</th>
                        <th scope="col" className="px-3 py-3"><span className="sr-only">Details</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((log) => (
                        <tr key={log.id} className="border-b border-gray-50 last:border-0">
                          <td className="whitespace-nowrap px-3 py-3 text-gray-600">{new Date(log.createdAt).toLocaleString()}</td>
                          <td className="px-3 py-3">
                            <div className="font-semibold text-gray-900">{userName(log)}</div>
                            {log.user?.email && <div className="text-gray-500">{log.user.email}</div>}
                          </td>
                          <td className="px-3 py-3 text-gray-700">
                            <span className="inline-flex flex-wrap items-center gap-2">
                              {humanize(log.action)}
                              {isFailedAction(log.action) && <Badge variant="error">Failed</Badge>}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-gray-600">{log.ipAddress || 'Not recorded'}</td>
                          <td className="px-3 py-3 text-right">
                            <Button variant="ghost" size="sm" onClick={() => setSelected(log)}>
                              Details
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {totalPages > 1 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-gray-500">
                      Page {page} of {totalPages}
                    </p>
                    <Pagination totalPages={totalPages} value={page} onChange={setPage} />
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      )}

      <Dialog open={selected !== null} onClose={() => setSelected(null)} title={humanize(selected?.action)}>
        {selected && (
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-[8rem_1fr]">
            <dt className="text-gray-500">Who</dt>
            <dd className="text-gray-900">
              {userName(selected)}
              {selected.user?.email ? ` (${selected.user.email})` : ''}
            </dd>
            <dt className="text-gray-500">When</dt>
            <dd className="text-gray-900">{new Date(selected.createdAt).toLocaleString()}</dd>
            <dt className="text-gray-500">IP address</dt>
            <dd className="text-gray-900">{selected.ipAddress || 'Not recorded'}</dd>
            <dt className="text-gray-500">Browser</dt>
            <dd className="break-words text-gray-900">{selected.userAgent || 'Not recorded'}</dd>
          </dl>
        )}
      </Dialog>
    </div>
  );
}
