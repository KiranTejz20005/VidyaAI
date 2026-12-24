'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { Badge, Button, Card, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';
import { api } from '@/lib/api';
import { serverMessage } from '@/lib/admin-accounts';
import { providerTone } from '@/lib/admin-format';
import { useSystemStore } from '@/store/system.store';

interface Integration {
  id: string;
  name: string;
  status: string;
  description: string;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export default function SuperAdminSettings() {
  const updateLocalSettings = useSystemStore((s) => s.updateLocalSettings);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [platformName, setPlatformName] = useState('');
  const [brandColor, setBrandColor] = useState('');
  const [integrations, setIntegrations] = useState<Integration[]>([]);

  // The form only appears once the saved settings are loaded, so a failed load can never be saved over them.
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settings, providers] = await Promise.all([api.get('/super-admin/settings'), api.get('/super-admin/integrations')]);
      setPlatformName(settings.data?.data?.platformName ?? '');
      setBrandColor(settings.data?.data?.brandColor ?? '');
      setIntegrations(providers.data?.data ?? []);
    } catch (err) {
      setError(serverMessage(err, 'Settings could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const colorError = brandColor && !HEX_COLOR.test(brandColor) ? 'Use a six-digit hex color, for example #e05934.' : undefined;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platformName.trim() || colorError) {
      toast.error(colorError ?? 'Enter a platform name.');
      return;
    }
    setSaving(true);
    try {
      // Only the edited fields are sent; the server keeps every other stored setting.
      const payload = { platformName: platformName.trim(), ...(brandColor ? { brandColor } : {}) };
      await api.put('/super-admin/settings', payload);
      updateLocalSettings(payload);
      toast.success('Settings saved');
    } catch (err) {
      toast.error(serverMessage(err, 'Settings could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader title="Platform settings" subtitle="The platform's name and color, and the AI providers it can use." />

      {loading ? (
        <LoadingState lines={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <Card padding="24px">
            <h2 className="text-base font-bold text-gray-900">Name and color</h2>
            <form onSubmit={handleSave} noValidate className="mt-4 flex flex-col gap-4">
              <Input label="Platform name" value={platformName} onChange={(e) => setPlatformName(e.target.value)} />
              <div className="flex items-end gap-3">
                <input
                  type="color"
                  aria-label="Pick a brand color"
                  value={HEX_COLOR.test(brandColor) ? brandColor : '#000000'}
                  onChange={(e) => setBrandColor(e.target.value)}
                  className="h-11 w-11 shrink-0 cursor-pointer rounded-lg border border-gray-200"
                />
                <div className="flex-1">
                  <Input label="Brand color" value={brandColor} error={colorError} onChange={(e) => setBrandColor(e.target.value)} style={{ fontFamily: 'var(--font-mono)' }} />
                </div>
              </div>
              <div>
                <Button type="submit" variant="primary" loading={saving}>
                  Save changes
                </Button>
              </div>
            </form>
          </Card>

          <Card padding="24px">
            <h2 className="text-base font-bold text-gray-900">AI providers</h2>
            <ul className="mt-2 divide-y divide-gray-100">
              {integrations.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-gray-900">{item.name}</div>
                    <div className="text-sm text-gray-500">{item.description}</div>
                  </div>
                  <Badge variant={providerTone(item.status) === 'success' ? 'success' : 'draft'}>{item.status === 'active' ? 'Key set' : 'No key'}</Badge>
                </li>
              ))}
            </ul>
            <Link href="/super-admin/providers" className="ds-focus mt-3 inline-block rounded text-sm font-semibold underline underline-offset-4">
              See cost and speed
            </Link>
          </Card>

          <Card padding="24px" className="lg:col-span-2">
            <h2 className="text-base font-bold text-gray-900">Not available yet</h2>
            <p className="mt-2 max-w-prose text-sm text-gray-600">
              Maintenance mode, required multi-factor sign-in, usage spike alerts, a default time zone and automatic log deletion are not enforced by the platform yet, so they cannot be switched on here.
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
