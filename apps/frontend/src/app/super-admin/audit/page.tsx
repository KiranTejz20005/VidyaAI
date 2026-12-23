'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Search, Terminal, X, Eye } from 'lucide-react';
import { serverMessage } from '@/lib/admin-accounts';
import { Pagination } from '@/components/ui/Pagination';
import { Button, EmptyState, ErrorState, Input, LoadingState, Select } from '@/design-system';
import { motion } from 'framer-motion';

interface AuditEntry {
  id: string;
  userId: string | null;
  userEmail?: string;
  user?: {
    firstName: string;
    lastName: string;
    email: string;
    role: string;
  };
  action: string;
  entity: string;
  entityId: string;
  ipAddress: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

const PAGE_SIZE = 20;
/** The API returns at most this many matching events, newest first, without paging. */
const MAX_EVENTS = 500;

export default function SuperAdminAudit() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditEntry | null>(null);
  const [actions, setActions] = useState<string[]>([]);

  const loadLogs = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const params = new URLSearchParams();
      if (actionFilter) params.set('action', actionFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (search) params.set('search', search);

      const res = await api.get(`/admin/audit?${params.toString()}`);
      if (res.data?.success) {
        const entries: AuditEntry[] = res.data.data ?? [];
        setLogs(entries);
        const distinct = Array.from(new Set(entries.map((l) => l.action))).filter(Boolean);
        setActions((prev) => (prev.length ? prev : distinct));
      }
    } catch (err) {
      setLoadError(serverMessage(err, 'The audit log could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [actionFilter, dateFrom, dateTo, search]);

  // Filters apply as they change; the short wait keeps typing from sending a request per key.
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      void loadLogs();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  const totalPages = Math.max(1, Math.ceil(logs.length / PAGE_SIZE));
  const visibleLogs = logs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const getActionBadgeClass = (action: string) => {
    if (action.includes('FAIL') || action.includes('ERR') || action.includes('DELETE')) {
      return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    if (action.includes('CREATE') || action.includes('RESET')) {
      return 'bg-blue-50 text-blue-700 border-blue-200';
    }
    if (action.includes('UPDATE') || action.includes('EDIT')) {
      return 'bg-amber-50 text-amber-700 border-amber-200';
    }
    if (action.includes('LOGIN') || action.includes('APPROVE')) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    return 'bg-neutral-100 text-neutral-700 border-neutral-200';
  };

  const formatIpAddress = (ip: string) => {
    if (!ip) return '-';
    const cleanIp = ip.split(',')[0].trim();
    if (cleanIp === '::1') return '127.0.0.1';
    if (cleanIp.startsWith('::ffff:')) return cleanIp.substring(7);
    return cleanIp;
  };

  return (
    <div className="max-w-[1600px] mx-auto text-slate-900 font-sans flex flex-col gap-6">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-neutral-900 tracking-tight">
            Audit log
          </h1>
          <p className="text-xs md:text-sm text-neutral-500 font-medium mt-1">
            Who did what, when, and from which address. The newest {MAX_EVENTS} matching events are shown.
          </p>
        </div>
      </div>

      {/* Main Grid: Log Table (Left) + Detail Inspector (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Column: Filter + Table */}
        <div className="lg:col-span-2 space-y-4">
          <div className="p-4 rounded-2xl border border-neutral-200/90 bg-white shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 min-w-0">
                <Input
                  type="search"
                  aria-label="Search audit logs"
                  icon={<Search className="w-4 h-4" />}
                  placeholder="Search by user, operation, or IP address..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="w-full sm:w-52 shrink-0">
                <Select
                  aria-label="Filter by operation"
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Operations' },
                    ...actions.map((a) => ({ value: a, label: a })),
                  ]}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider">Date:</span>
              <input
                type="date"
                aria-label="From date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="px-2.5 py-1.5 bg-neutral-50 border border-neutral-200 rounded-lg text-xs"
              />
              <span className="text-xs text-neutral-400">to</span>
              <input
                type="date"
                aria-label="To date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="px-2.5 py-1.5 bg-neutral-50 border border-neutral-200 rounded-lg text-xs"
              />
              {(search || actionFilter || dateFrom || dateTo) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    setActionFilter('');
                    setDateFrom('');
                    setDateTo('');
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
          </div>

          {/* Table */}
          <div className="rounded-2xl border border-neutral-200/90 bg-white shadow-xs overflow-hidden">
            {loading ? (
              <LoadingState lines={6} />
            ) : loadError ? (
              <ErrorState message={loadError} onRetry={loadLogs} />
            ) : logs.length === 0 ? (
              <EmptyState
                icon={<Terminal className="w-10 h-10" />}
                title="No events found"
                description="Nothing matches these filters."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-100 bg-neutral-50/50 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Operation</th>
                      <th className="py-3 px-4">Entity</th>
                      <th className="py-3 px-4">Client IP</th>
                      <th className="py-3 px-4 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {visibleLogs.map((log) => {
                      const userName = log.user
                        ? `${log.user.firstName} ${log.user.lastName}`.trim()
                        : log.userEmail || 'System';
                      const isSelected = selectedLog?.id === log.id;
                      return (
                        <tr
                          key={log.id}
                          className={`hover:bg-neutral-50/60 transition-colors cursor-pointer ${
                            isSelected ? 'bg-orange-50/40' : ''
                          }`}
                          onClick={() => setSelectedLog(log)}
                        >
                          <td className="py-3 px-4 text-neutral-400 font-mono text-[11px] whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="py-3 px-4 font-bold text-neutral-900">{userName}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${getActionBadgeClass(
                                log.action
                              )}`}
                            >
                              {log.action.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-neutral-600 font-medium">
                            <div>{log.entity || '-'}</div>
                            <div className="text-[11px] text-neutral-400">
                              {log.metadata?.name
                                ? String(log.metadata.name)
                                : log.entityId
                                ? log.entityId.substring(0, 10) + '...'
                                : '-'}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-neutral-500">
                            {formatIpAddress(log.ipAddress)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              aria-label={`Inspect ${log.action} event`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedLog(log);
                              }}
                              className="p-1 rounded-lg hover:bg-neutral-100 text-neutral-500"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            <div className="p-3 border-t border-neutral-100 flex items-center justify-between bg-neutral-50/50">
              <span className="text-xs text-neutral-400 font-medium">
                {logs.length === 0 ? 'No events' : `${logs.length}${logs.length >= MAX_EVENTS ? '+' : ''} events, page ${page} of ${totalPages}`}
              </span>
              <div className="max-w-xs">
                <Pagination totalPages={totalPages} value={page} onChange={setPage} />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Detail Inspector Card */}
        <div className="sticky top-20">
          {!selectedLog ? (
            <div className="rounded-2xl border border-neutral-200/90 bg-white p-8 shadow-xs text-center flex flex-col items-center">
              <Terminal className="w-10 h-10 text-neutral-300 mb-2" />
              <h4 className="text-xs font-bold text-neutral-700 uppercase tracking-wider">Inspect Event</h4>
              <p className="text-xs text-neutral-400 mt-1 max-w-xs">
                Select an event to see its full details.
              </p>
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                <div>
                  <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider block">
                    EVENT PAYLOAD
                  </span>
                  <h4 className="text-xs font-bold text-neutral-900 mt-0.5">{selectedLog.action}</h4>
                </div>
                <button
                  type="button"
                  aria-label="Close event inspector"
                  onClick={() => setSelectedLog(null)}
                  className="p-1 rounded-lg hover:bg-neutral-100 text-neutral-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-neutral-50">
                  <span className="text-neutral-400 font-medium">Timestamp</span>
                  <span className="font-semibold text-neutral-800">
                    {new Date(selectedLog.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-neutral-50">
                  <span className="text-neutral-400 font-medium">User / Actor</span>
                  <span className="font-semibold text-neutral-800">
                    {selectedLog.user
                      ? `${selectedLog.user.firstName} ${selectedLog.user.lastName}`
                      : selectedLog.userEmail || 'System'}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-neutral-50">
                  <span className="text-neutral-400 font-medium">Target Entity</span>
                  <span className="font-semibold text-neutral-800">{selectedLog.entity || '-'}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-neutral-50">
                  <span className="text-neutral-400 font-medium">Client IP</span>
                  <span className="font-mono text-neutral-800">{formatIpAddress(selectedLog.ipAddress)}</span>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider block mb-2">
                  JSON Metadata Payload
                </span>
                <pre className="p-3 rounded-xl bg-neutral-900 text-emerald-400 text-[11px] font-mono overflow-auto max-h-60 leading-relaxed">
                  {JSON.stringify(selectedLog.metadata || {}, null, 2)}
                </pre>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
