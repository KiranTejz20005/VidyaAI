'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useParams, useRouter } from 'next/navigation';
import {
  Building2, Users, BookOpen, GraduationCap, FileText, Edit3, Power, Trash2,
  ShieldCheck, Mail, Phone, MapPin, Calendar, CreditCard, ChevronLeft
} from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { useConfirm } from '@/design-system/ConfirmDialog';
import { Button, Dialog, EmptyState, ErrorState, Input, LoadingState } from '@/design-system';
import { CredentialsDialog, type CredentialsReport } from '@/components/admin/CredentialsDialog';
import { readCredential, serverMessage } from '@/lib/admin-accounts';
import { formatCount } from '@/lib/admin-format';

interface OrgDetail {
  id: string;
  name: string;
  code: string;
  email?: string;
  phone?: string;
  address?: string;
  logo?: string;
  subscriptionPlan: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  _count?: { users: number; classrooms: number; assignments: number };
}

interface OrgUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
}

interface OrgSubscription {
  plan: string;
  status: string;
  expiresAt?: string | null;
}

type Tab = 'overview' | 'users' | 'departments' | 'classes' | 'subscriptions';

export default function OrganizationDetail() {
  const askConfirm = useConfirm();
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // null while loading, or when the request failed; never shown as zero.
  const [users, setUsers] = useState<OrgUser[] | null>(null);
  const [counts, setCounts] = useState<OrgDetail['_count'] | null>(null);
  // undefined: could not be loaded. null: the organization has no subscription record.
  const [subscription, setSubscription] = useState<OrgSubscription | null | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [departments, setDepartments] = useState<Array<{ id: string; name: string; code: string | null; status: string; userCount: number; courseCount: number }> | null>(null);
  const [classes, setClasses] = useState<Array<{ id: string; name: string; sectionCount: number; createdAt: string }> | null>(null);
  const [loading, setLoading] = useState(true);

  // Edit modal
  const [showEdit, setShowEdit] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');

  // Assign admin modal
  const [showAssign, setShowAssign] = useState(false);
  const [assignEmail, setAssignEmail] = useState('');
  const [assigning, setAssigning] = useState(false);
  // New temporary passwords, held only while the one-time dialog is open.
  const [credentials, setCredentials] = useState<CredentialsReport | null>(null);

  const loadOrg = async () => {
    setLoading(true);
    setLoadError(null);
    const [orgRes, usersRes, listRes, subRes] = await Promise.allSettled([
      api.get(`/super-admin/organizations/${id}`),
      api.get(`/super-admin/organizations/${id}/users`),
      api.get('/super-admin/organizations'),
      api.get(`/super-admin/organizations/${id}/subscription`),
    ]);
    if (orgRes.status === 'fulfilled') {
      const o = orgRes.value.data?.data ?? null;
      setOrg(o);
      if (o) {
        setEditName(o.name); setEditCode(o.code);
        setEditEmail(o.email || ''); setEditPhone(o.phone || ''); setEditAddress(o.address || '');
      }
    } else if (orgRes.reason?.response?.status !== 404) {
      setLoadError(serverMessage(orgRes.reason, 'Failed to load the organization.'));
    }
    setUsers(usersRes.status === 'fulfilled' ? usersRes.value.data?.data ?? [] : null);
    // Only the list endpoint returns class and assessment counts.
    const rows: OrgDetail[] = listRes.status === 'fulfilled' ? listRes.value.data?.data ?? [] : [];
    setCounts(rows.find((row) => row.id === id)?._count ?? null);
    if (subRes.status === 'fulfilled') setSubscription(subRes.value.data?.data ?? null);
    else setSubscription(subRes.reason?.response?.status === 404 ? null : undefined);
    setLoading(false);
  };

  useEffect(() => { if (id) loadOrg(); }, [id]);

  useEffect(() => {
    if (!id) return;
    if (activeTab === 'departments' && departments === null) {
      api.get(`/super-admin/organizations/${id}/departments`).then((r) => setDepartments(r.data?.data ?? [])).catch(() => { setDepartments([]); toast.error('Failed to load departments'); });
    }
    if (activeTab === 'classes' && classes === null) {
      api.get(`/super-admin/organizations/${id}/classes`).then((r) => setClasses(r.data?.data ?? [])).catch(() => { setClasses([]); toast.error('Failed to load classes'); });
    }
  }, [activeTab, id, departments, classes]);

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName || !editCode) { toast.error('Name and Code required'); return; }
    try {
      const res = await api.put(`/super-admin/organizations/${id}`, {
        name: editName, code: editCode, email: editEmail, phone: editPhone, address: editAddress
      });
      if (res.data?.success) { toast.success('Organization updated'); setShowEdit(false); loadOrg(); }
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Update failed'); }
  };

  const handleSuspend = async () => {
    if (!org) return;
    const isSuspended = org.status === 'SUSPENDED';
    if (!(await askConfirm({ message: `${isSuspended ? 'Activate' : 'Suspend'} ${org.name}?`, danger: true }))) return;
    try {
      const res = await api.post(`/super-admin/organizations/${id}/suspend`, {
        action: isSuspended ? 'activate' : 'suspend',
      });
      if (res.data?.success) { toast.success(`Organization ${isSuspended ? 'activated' : 'suspended'}.`); loadOrg(); }
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed'); }
  };

  const handleDelete = async () => {
    if (!org) return;
    if (!(await askConfirm({ message: `Permanently delete ${org.name} and all its data?`, danger: true }))) return;
    try {
      const res = await api.delete(`/super-admin/organizations/${id}`);
      if (res.data?.success) { toast.success('Organization deleted'); router.push('/super-admin/organizations'); }
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Delete failed'); }
  };

  const handleAssignAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignEmail.trim()) { toast.error('Enter an email'); return; }
    setAssigning(true);
    try {
      const res = await api.post(`/super-admin/organizations/${id}/assign-admin`, { email: assignEmail.trim() });
      const credential = readCredential(res.data, { name: `${org?.name ?? 'Organization'} admin`, email: assignEmail });
      if (credential) setCredentials({ title: 'Admin account created', accounts: [credential] });
      else toast.success('Admin assigned');
      setShowAssign(false);
      setAssignEmail('');
      void loadOrg();
    } catch (err) {
      toast.error(serverMessage(err, 'The admin could not be assigned.'));
    } finally {
      setAssigning(false);
    }
  };

  const handleChangePlan = async (plan: string) => {
    if (!(await askConfirm({ message: `Change plan to ${plan}?`, danger: false }))) return;
    try {
      const res = await api.put(`/super-admin/organizations/${id}/subscription`, { plan });
      setSubscription(res.data?.data ?? null);
      toast.success(`Plan changed to ${plan}`);
      void loadOrg();
    } catch (err) {
      toast.error(serverMessage(err, 'The plan could not be changed.'));
    }
  };

  if (loading) {
    return (
      <div className="min-h-[400px]">
        <LoadingState lines={6} />
      </div>
    );
  }

  if (loadError && !org) {
    return <ErrorState message={loadError} onRetry={() => void loadOrg()} />;
  }

  if (!org) {
    return (
      <EmptyState
        icon={<Building2 size={32} />}
        title="Organization not found"
        description="It may have been deleted, or the link is incorrect."
        action={() => router.push('/super-admin/organizations')}
        actionLabel="Back to organizations"
      />
    );
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'users', label: 'Users' },
    { key: 'departments', label: 'Departments' },
    { key: 'classes', label: 'Classes' },
    { key: 'subscriptions', label: 'Subscriptions' },
  ];

  // The subscription record is what the billing pages read, so it decides the plan shown here.
  const plan = subscription === undefined ? null : subscription?.plan ?? org.subscriptionPlan ?? 'FREE';
  const countRole = (role: string) => (users === null ? null : users.filter((u) => u.role === role).length);

  const planColorMap: Record<string, string> = {
    FREE: 'bg-gray-100 text-gray-700', STARTER: 'bg-blue-50 text-blue-700',
    PRO: 'bg-purple-50 text-purple-700', ENTERPRISE: 'bg-amber-50 text-amber-700',
  };

  return (
    <div className="space-y-6">

      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <Link href="/super-admin/organizations" className="hover:text-blue-600 font-semibold flex items-center gap-1">
          <ChevronLeft size={14} /> Organizations
        </Link>
        <span>/</span>
        <span className="text-gray-800 font-bold">{org.name}</span>
      </div>

      {/* Org Header Card */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center">
              <Building2 size={28} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">{org.name}</h1>
              <div className="flex items-center gap-3 mt-1 text-xs text-gray-500">
                <span className="font-semibold">Code: {org.code}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${org.status === 'ACTIVE' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                  {org.status}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${planColorMap[plan ?? ''] || 'bg-gray-100 text-gray-700'}`}>
                  {plan ?? 'Plan unknown'}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" icon={<Edit3 size={13} />} onClick={() => setShowEdit(true)}>Edit</Button>
            <Button variant="secondary" size="sm" icon={<Power size={13} />} onClick={handleSuspend}>{org.status === 'ACTIVE' ? 'Suspend' : 'Activate'}</Button>
            <Button variant="outline" size="sm" icon={<ShieldCheck size={13} />} onClick={() => setShowAssign(true)}>Assign Admin</Button>
            <Button variant="danger" size="sm" icon={<Trash2 size={13} />} onClick={handleDelete}>Delete</Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 mt-4 text-xs text-gray-500 border-t border-gray-100 pt-4">
          {org.email && <span className="flex items-center gap-1"><Mail size={12} /> {org.email}</span>}
          {org.phone && <span className="flex items-center gap-1"><Phone size={12} /> {org.phone}</span>}
          {org.address && <span className="flex items-center gap-1"><MapPin size={12} /> {org.address}</span>}
          <span className="flex items-center gap-1"><Calendar size={12} /> Created: {new Date(org.createdAt).toLocaleDateString()}</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-gray-200">
        {tabs.map(tab => (
          <button key={tab.key} type="button" aria-pressed={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2.5 text-xs font-bold transition-colors border-b-2 -mb-[1px] ${activeTab === tab.key ? 'text-blue-600 border-blue-600' : 'text-gray-500 border-transparent hover:text-gray-700'}`}>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { label: 'Faculty', value: countRole('TEACHER'), icon: <GraduationCap size={20} />, color: 'bg-blue-50 text-blue-600' },
            { label: 'Students', value: countRole('STUDENT'), icon: <Users size={20} />, color: 'bg-emerald-50 text-emerald-600' },
            { label: 'Classes', value: counts?.classrooms, icon: <BookOpen size={20} />, color: 'bg-purple-50 text-purple-600' },
            { label: 'Assessments', value: counts?.assignments, icon: <FileText size={20} />, color: 'bg-orange-50 text-orange-600' },
          ].map(s => (
            <div key={s.label} className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-gray-400 text-xs font-semibold uppercase tracking-wider">{s.label}</span>
                  <h3 className="text-2xl font-bold text-gray-900 mt-1">{formatCount(s.value)}</h3>
                </div>
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${s.color}`}>{s.icon}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'users' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-100 text-gray-400 font-semibold uppercase tracking-wider">
                  <th className="py-2.5">Name</th>
                  <th className="py-2.5">Email</th>
                  <th className="py-2.5">Role</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {(users ?? []).map(u => (
                  <tr key={u.id} className="hover:bg-gray-50/50">
                    <td className="py-3 font-semibold text-gray-800">{u.firstName} {u.lastName}</td>
                    <td className="py-3 text-gray-500">{u.email}</td>
                    <td className="py-3"><span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-[10px] font-bold">{u.role}</span></td>
                    <td className="py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${u.status === 'ACTIVE' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>{u.status}</span>
                    </td>
                  </tr>
                ))}
                {users === null && <tr><td colSpan={4}><ErrorState message="The user list could not be loaded." onRetry={() => void loadOrg()} /></td></tr>}
                {users?.length === 0 && <tr><td colSpan={4}><EmptyState icon={<Users size={28} />} title="No users found" description="This organization has no users yet." /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'departments' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          {departments === null ? <LoadingState /> : (
            <table className="w-full text-left text-xs border-collapse">
              <thead><tr className="border-b border-gray-100 text-gray-400 font-semibold uppercase tracking-wider">
                <th className="py-2.5">Department</th><th className="py-2.5">Code</th><th className="py-2.5">Users</th><th className="py-2.5">Courses</th><th className="py-2.5">Status</th>
              </tr></thead>
              <tbody className="divide-y divide-gray-50">
                {departments.map((d) => (
                  <tr key={d.id} className="hover:bg-gray-50/50">
                    <td className="py-3 font-semibold text-gray-800">{d.name}</td>
                    <td className="py-3 text-gray-500">{d.code || '—'}</td>
                    <td className="py-3 text-gray-500">{d.userCount}</td>
                    <td className="py-3 text-gray-500">{d.courseCount}</td>
                    <td className="py-3"><span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-[10px] font-bold">{d.status}</span></td>
                  </tr>
                ))}
                {departments.length === 0 && <tr><td colSpan={5}><EmptyState icon={<Building2 size={28} />} title="No departments" description="This organization has not created any departments yet." /></td></tr>}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === 'classes' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          {classes === null ? <LoadingState /> : (
            <table className="w-full text-left text-xs border-collapse">
              <thead><tr className="border-b border-gray-100 text-gray-400 font-semibold uppercase tracking-wider">
                <th className="py-2.5">Class</th><th className="py-2.5">Sections</th><th className="py-2.5">Created</th>
              </tr></thead>
              <tbody className="divide-y divide-gray-50">
                {classes.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50/50">
                    <td className="py-3 font-semibold text-gray-800">{c.name}</td>
                    <td className="py-3 text-gray-500">{c.sectionCount}</td>
                    <td className="py-3 text-gray-500">{new Date(c.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
                {classes.length === 0 && <tr><td colSpan={3}><EmptyState icon={<BookOpen size={28} />} title="No classes" description="This organization has not created any classes yet." /></td></tr>}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === 'subscriptions' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-4">
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">Current Plan</h3>
            <div className="flex items-center gap-3">
              <CreditCard size={20} className="text-blue-600" />
              <div>
                <span className="text-lg font-bold text-gray-900">{plan ?? 'Could not be loaded'}</span>
                {subscription && (
                  <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${subscription.status === 'ACTIVE' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>{subscription.status}</span>
                )}
                {subscription?.expiresAt && (
                  <p className="mt-1 text-xs text-gray-500">Runs until {new Date(subscription.expiresAt).toLocaleDateString()}</p>
                )}
                {subscription === null && <p className="mt-1 text-xs text-gray-500">No subscription has been set up. Choosing a plan creates one.</p>}
              </div>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-3">
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider mb-3">Change Plan</h3>
            {['FREE', 'STARTER', 'PRO', 'ENTERPRISE'].filter(p => subscription === null || p !== plan).map(p => (
              <Button key={p} variant="secondary" size="sm" className="w-full" onClick={() => handleChangePlan(p)}>
                Switch to {p}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Edit Modal */}
      <Dialog open={showEdit} onClose={() => setShowEdit(false)} title="Edit Organization">
        <form onSubmit={handleEdit} className="space-y-4">
          <Input label="Name *" type="text" required value={editName} onChange={e => setEditName(e.target.value)} />
          <Input label="Code *" type="text" required value={editCode} onChange={e => setEditCode(e.target.value)} />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Email" type="email" value={editEmail} onChange={e => setEditEmail(e.target.value)} />
            <Input label="Phone" type="text" value={editPhone} onChange={e => setEditPhone(e.target.value)} />
          </div>
          <Input label="Address" type="text" value={editAddress} onChange={e => setEditAddress(e.target.value)} />
          <Button type="submit" variant="primary" className="w-full">Update</Button>
        </form>
      </Dialog>

      {/* Assign Admin Modal */}
      <Dialog open={showAssign} onClose={() => setShowAssign(false)} title="Assign Organization Admin">
        <form onSubmit={handleAssignAdmin} className="space-y-4">
          <Input label="User Email *" type="email" required value={assignEmail} onChange={e => setAssignEmail(e.target.value)} placeholder="admin@example.com" />
          <p className="text-xs text-gray-500">A new account gets a temporary password, shown once.</p>
          <Button type="submit" variant="primary" className="w-full" loading={assigning}>Assign Admin</Button>
        </form>
      </Dialog>

      <CredentialsDialog report={credentials} onClose={() => setCredentials(null)} />

    </div>
  );
}
