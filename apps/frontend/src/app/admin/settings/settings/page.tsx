'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Building2, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';
import { api } from '@/lib/api';
import { isValidEmail, orgQuery, serverMessage } from '@/lib/admin-accounts';
import { useAdminAuthStore } from '@/store/admin-auth.store';
import { useAuthStore } from '@/store/auth.store';
import { useSystemStore } from '@/store/system.store';

/** The API takes the logo inline in a request of at most 1 MB. */
const MAX_LOGO_BYTES = 500 * 1024;

export default function OrganizationSettingsPage() {
  const isSuperAdmin = useAuthStore((s) => s.user?.role === 'SUPER_ADMIN');
  const organizationId = useAdminAuthStore((s) => s.activeOrganizationId);
  const updateLocalSettings = useSystemStore((s) => s.updateLocalSettings);
  const fileInput = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const org = (await api.get(`/admin/organization/settings${orgQuery(organizationId)}`)).data.data;
      setName(org.platformName || org.name || '');
      setEmail(org.email || '');
      setLogoUrl(org.logoUrl || null);
    } catch (err) {
      setError(serverMessage(err, 'Settings could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) {
      toast.error('Choose a PNG, JPG, SVG or WebP image.');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error('Choose an image smaller than 500 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoUrl(reader.result as string);
    reader.onerror = () => toast.error('That image could not be read.');
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return void toast.error('Enter the name of your institution.');
    if (email.trim() && !isValidEmail(email)) return void toast.error('Enter a valid contact email.');
    setSaving(true);
    try {
      // null clears a stored value; leaving a field out would keep it.
      await api.put(`/admin/organization/settings${orgQuery(organizationId)}`, {
        platformName: name.trim(),
        email: email.trim() || null,
        logoUrl,
      });
      if (!isSuperAdmin) updateLocalSettings({ platformName: name.trim(), logoUrl: logoUrl ?? undefined });
      toast.success('Settings saved');
    } catch (err) {
      toast.error(serverMessage(err, 'Settings could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[800px] p-4 md:p-8">
      <PageHeader title="Organization settings" subtitle="Your institution's name, contact email and logo." />

      {loading ? (
        <LoadingState lines={5} />
      ) : !organizationId ? (
        <Card>
          <EmptyState icon={<Building2 size={24} />} title="Choose an organization" description="These settings belong to one organization. Open one first to change them." />
          {isSuperAdmin && (
            <p className="pb-6 text-center">
              <Link href="/super-admin/settings" className="ds-focus rounded text-sm font-semibold underline underline-offset-4">
                Open platform settings
              </Link>
            </p>
          )}
        </Card>
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <Card padding="24px">
          <form onSubmit={handleSave} noValidate className="flex flex-col gap-5">
            <Input label="Institution name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input label="Contact email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />

            <div>
              <h2 className="text-sm font-semibold text-gray-900">Logo</h2>
              <div className="mt-2 flex flex-wrap items-center gap-5">
                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-gray-50 p-2 text-gray-400">
                  {logoUrl ? <img src={logoUrl} alt="Current logo" className="max-h-full max-w-full object-contain" /> : <Building2 size={28} aria-label="No logo" />}
                </div>
                <div>
                  <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden" tabIndex={-1} aria-hidden="true" onChange={handleLogo} />
                  <div className="flex flex-wrap gap-3">
                    <Button variant="outline" size="sm" icon={<Upload size={16} />} onClick={() => fileInput.current?.click()}>
                      {logoUrl ? 'Replace logo' : 'Upload logo'}
                    </Button>
                    {logoUrl && (
                      <Button variant="ghost" size="sm" onClick={() => setLogoUrl(null)}>
                        Remove
                      </Button>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-gray-500">PNG, JPG, SVG or WebP, up to 500 KB.</p>
                </div>
              </div>
            </div>

            <div>
              <Button type="submit" variant="primary" loading={saving}>
                Save changes
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
