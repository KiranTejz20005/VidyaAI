'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Upload,
  UserPlus,
  Building,
  X,
  Search,
  MoreVertical,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { formatDistanceToNow } from 'date-fns';
import { useUserFilters } from '@/hooks/useUserFilters';
import { Pagination } from '@/components/ui/Pagination';
import toast from 'react-hot-toast';
import { useConfirm } from '@/design-system/ConfirmDialog';
import { Button, Dialog, EmptyState, ErrorState, Input, LoadingState, Select } from '@/design-system';
import { CredentialsDialog, type CredentialsReport } from '@/components/admin/CredentialsDialog';
import {
  orgQuery,
  plural,
  readCredential,
  readImportResult,
  serverMessage,
  validateUserForm,
} from '@/lib/admin-accounts';

interface UnifiedUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
  institution: string;
  institutionId?: string | null;
  lastActivity: string;
}

interface OrganizationOption {
  id: string;
  name: string;
}

const EMPTY_USER = { firstName: '', lastName: '', email: '', role: 'STUDENT', organizationId: '' };

interface DirectoryData {
  users: UnifiedUser[];
  stats: {
    activeUsers: number;
    inactiveUsers: number;
    crossOrgEngagement: number;
    orgBreakdown: { name: string; count: number; id: string | null; code: string }[];
  };
}

const ROLE_STYLES: Record<string, { bg: string; color: string; label: string }> = {
  TEACHER: { bg: 'bg-amber-50 text-amber-700 border-amber-200', color: 'text-amber-700', label: 'Faculty' },
  FACULTY: { bg: 'bg-amber-50 text-amber-700 border-amber-200', color: 'text-amber-700', label: 'Faculty' },
  ORG_ADMIN: { bg: 'bg-purple-50 text-purple-700 border-purple-200', color: 'text-purple-700', label: 'Org Admin' },
  ADMIN: { bg: 'bg-purple-50 text-purple-700 border-purple-200', color: 'text-purple-700', label: 'Admin' },
  STUDENT: { bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', color: 'text-emerald-700', label: 'Student' },
  SUPER_ADMIN: { bg: 'bg-rose-50 text-rose-700 border-rose-200', color: 'text-rose-700', label: 'Super Admin' },
};

export default function GlobalUsersDirectory() {
  const askConfirm = useConfirm();
  const [data, setData] = useState<DirectoryData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals & Menus
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [isNewUserOpen, setIsNewUserOpen] = useState(false);
  const [activeActionMenu, setActiveActionMenu] = useState<string | null>(null);

  // New User Form State
  const [newUserForm, setNewUserForm] = useState(EMPTY_USER);
  const [isCreatingUser, setIsCreatingUser] = useState(false);
  const [createUserError, setCreateUserError] = useState<string | null>(null);

  // Bulk Import State
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importOrgId, setImportOrgId] = useState('');
  const [importRole, setImportRole] = useState<'STUDENT' | 'TEACHER'>('STUDENT');
  const [importError, setImportError] = useState<string | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationOption[]>([]);
  const [orgLoadError, setOrgLoadError] = useState<string | null>(null);
  // New temporary passwords, held only while the one-time dialog is open.
  const [credentials, setCredentials] = useState<CredentialsReport | null>(null);

  // Filters
  const {
    roleFilter,
    setRoleFilter,
    orgFilter,
    setOrgFilter,
    statusFilter,
    setStatusFilter,
    periodFilter,
    setPeriodFilter,
    searchQuery,
    setSearchQuery,
    sortField,
    setSortField,
    sortOrder,
    setSortOrder,
    clearFilters,
    filteredUsers,
  } = useUserFilters(data?.users || []);

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 12;

  useEffect(() => {
    setCurrentPage(1);
  }, [roleFilter, orgFilter, statusFilter, periodFilter, searchQuery, sortField, sortOrder]);

  const fetchDirectoryData = useCallback(async () => {
    try {
      const response = await api.get('/admin/users/global-directory');
      setData(response.data.data);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load directory data');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDirectoryData();
    const interval = setInterval(fetchDirectoryData, 15000);
    return () => clearInterval(interval);
  }, [fetchDirectoryData]);

  // The directory only carries its five largest organizations, so the pickers load the full list.
  const fetchOrganizations = useCallback(async () => {
    try {
      const res = await api.get('/super-admin/organizations');
      setOrganizations(res.data?.data ?? []);
      setOrgLoadError(null);
    } catch (err) {
      setOrgLoadError(serverMessage(err, 'The organization list could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    void fetchOrganizations();
  }, [fetchOrganizations]);

  const handleCreateUser = async () => {
    const problem =
      validateUserForm(newUserForm) ??
      (newUserForm.role !== 'SUPER_ADMIN' && !newUserForm.organizationId ? 'Choose an organization for this account.' : null);
    if (problem) {
      setCreateUserError(problem);
      return;
    }
    const account = {
      name: `${newUserForm.firstName.trim()} ${newUserForm.lastName.trim()}`,
      email: newUserForm.email.trim(),
    };
    try {
      setIsCreatingUser(true);
      setCreateUserError(null);
      const res = await api.post('/admin/users', {
        firstName: newUserForm.firstName.trim(),
        lastName: newUserForm.lastName.trim(),
        email: account.email,
        role: newUserForm.role,
        // The API accepts an organization id or nothing at all; an empty string is rejected.
        ...(newUserForm.organizationId ? { organizationId: newUserForm.organizationId } : {}),
      });
      const credential = readCredential(res.data, account);
      if (credential) {
        setCredentials({ title: 'Account created', accounts: [credential] });
      } else {
        toast.success('Account created');
      }
      setIsNewUserOpen(false);
      setNewUserForm(EMPTY_USER);
      void fetchDirectoryData();
    } catch (err) {
      setCreateUserError(serverMessage(err, 'The account could not be created.'));
    } finally {
      setIsCreatingUser(false);
    }
  };

  const closeImport = () => {
    setIsBulkImportOpen(false);
    setImportFile(null);
    setImportError(null);
  };

  const handleBulkImport = async () => {
    if (!importOrgId) {
      setImportError('Choose the organization these people belong to.');
      return;
    }
    if (!importFile) {
      setImportError('Choose a CSV or Excel file.');
      return;
    }
    try {
      setIsImporting(true);
      setImportError(null);
      const formData = new FormData();
      formData.append('file', importFile);
      const endpoint = importRole === 'STUDENT' ? '/admin/students/import' : '/admin/faculty/import';
      const res = await api.post(`${endpoint}${orgQuery(importOrgId)}`, formData);
      const result = readImportResult(res.data);
      setCredentials({
        title: `${plural(result.created, 'account')} created`,
        accounts: result.accounts,
        errors: result.errors,
      });
      closeImport();
      void fetchDirectoryData();
    } catch (err) {
      setImportError(serverMessage(err, 'The file could not be imported.'));
    } finally {
      setIsImporting(false);
    }
  };

  const handleToggleSuspendUser = async (u: UnifiedUser) => {
    setActiveActionMenu(null);
    const isSuspended = u.status === 'SUSPENDED';
    if (!(await askConfirm({ message: `Are you sure you want to ${isSuspended ? 'activate' : 'suspend'} ${u.firstName} ${u.lastName} (${u.email})?`, danger: true }))) return;
    try {
      await api.put(`/admin/users/${u.id}/suspend${orgQuery(u.institutionId)}`, { suspend: !isSuspended });
      toast.success(`User ${isSuspended ? 'activated' : 'suspended'} successfully.`);
      fetchDirectoryData();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || 'Failed to update user status');
    }
  };

  const handleResetPassword = async (u: UnifiedUser) => {
    setActiveActionMenu(null);
    if (!(await askConfirm({ message: `Reset the password for ${u.firstName} ${u.lastName}? Their current password stops working.`, danger: false }))) return;
    try {
      const res = await api.post(`/admin/users/${u.id}/reset-password${orgQuery(u.institutionId)}`);
      const credential = readCredential(res.data, { name: `${u.firstName} ${u.lastName}`, email: u.email });
      if (credential) {
        setCredentials({ title: 'Password reset', accounts: [credential] });
      } else {
        toast.error('The password was reset, but the server did not return the temporary password.');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || 'Password reset failed');
    }
  };

  const handleDeleteUser = async (u: UnifiedUser) => {
    setActiveActionMenu(null);
    if (!(await askConfirm({ message: `Permanently remove ${u.firstName} ${u.lastName} (${u.email})? This action cannot be undone.`, danger: true }))) return;
    try {
      await api.delete(`/admin/users/${u.id}`);
      toast.success('User removed successfully.');
      fetchDirectoryData();
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || 'Delete user failed');
    }
  };

  const paginatedUsers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredUsers.slice(start, start + itemsPerPage);
  }, [filteredUsers, currentPage]);

  const totalPages = Math.ceil(filteredUsers.length / itemsPerPage);

  const getInitials = (f: string, l: string) => `${f?.[0] || ''}${l?.[0] || ''}`.toUpperCase();

  const getRoleStyle = (role: string, status: string) => {
    if (status === 'SUSPENDED') {
      return { bg: 'bg-rose-50 text-rose-700 border-rose-200', color: 'text-rose-700', label: 'Suspended' };
    }
    return ROLE_STYLES[role] || { bg: 'bg-neutral-100 text-neutral-700 border-neutral-200', color: 'text-neutral-700', label: role };
  };

  return (
    <div className="max-w-[1600px] mx-auto text-slate-900 font-sans flex flex-col gap-6">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-neutral-900 tracking-tight">
            Global User Directory
          </h1>
          <p className="text-xs md:text-sm text-neutral-500 font-medium mt-1">
            Every account across all organizations
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button variant="secondary" icon={<Upload className="w-4 h-4" />} onClick={() => setIsBulkImportOpen(true)}>
            Import accounts
          </Button>
          <Button variant="primary" icon={<UserPlus className="w-4 h-4" />} onClick={() => setIsNewUserOpen(true)}>
            New User Identity
          </Button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 items-center">
          <Select
            label="Role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'All Roles', label: 'All Roles' },
              { value: 'Student', label: 'Student' },
              { value: 'Faculty', label: 'Faculty' },
              { value: 'Org Admin', label: 'Org Admin' },
              { value: 'Super Admin', label: 'Super Admin' },
            ]}
          />

          <Select
            label="Organization"
            value={orgFilter}
            onChange={(e) => {
              setOrgFilter(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'All Organizations', label: 'All Organizations' },
              ...organizations.map((o) => ({ value: o.name, label: o.name })),
            ]}
          />

          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'All Statuses', label: 'All Statuses' },
              { value: 'Active Only', label: 'Active' },
              { value: 'Suspended', label: 'Suspended' },
            ]}
          />

          <Select
            label="Activity"
            value={periodFilter}
            onChange={(e) => {
              setPeriodFilter(e.target.value);
              setCurrentPage(1);
            }}
            options={[
              { value: 'All Time', label: 'All Time' },
              { value: 'Last 30 Days', label: 'Last 30 Days' },
              { value: 'Last 7 Days', label: 'Last 7 Days' },
            ]}
          />

          <div className="col-span-2 sm:col-span-1 flex items-end">
            <Button
              variant="secondary"
              className="w-full"
              icon={<X className="w-3.5 h-3.5" />}
              onClick={() => {
                clearFilters();
                setCurrentPage(1);
              }}
            >
              Reset
            </Button>
          </div>
        </div>

        {/* Search Field */}
        <Input
          type="search"
          aria-label="Search users"
          icon={<Search className="w-4 h-4" />}
          placeholder="Search by user name, email address, role, or institution code..."
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setCurrentPage(1);
          }}
        />
      </div>

      {/* Main Table */}
      <div className="rounded-2xl border border-neutral-200/90 bg-white shadow-xs overflow-hidden">
        {isLoading ? (
          <LoadingState lines={6} />
        ) : error && !data ? (
          <ErrorState message={error} onRetry={fetchDirectoryData} />
        ) : paginatedUsers.length === 0 ? (
          <EmptyState
            icon={<Users className="w-10 h-10" />}
            title="No Users Matching Criteria"
            description="Try adjusting your filter settings or search query to find accounts."
            action={() => {
              clearFilters();
              setCurrentPage(1);
            }}
            actionLabel="Reset filters"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/50 text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                  <th
                    className="py-3.5 px-6 cursor-pointer hover:text-neutral-700"
                    onClick={() => {
                      setSortOrder(sortField === 'name' && sortOrder === 'asc' ? 'desc' : 'asc');
                      setSortField('name');
                    }}
                  >
                    User Profile {sortField === 'name' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                  </th>
                  <th
                    className="py-3.5 px-6 cursor-pointer hover:text-neutral-700"
                    onClick={() => {
                      setSortOrder(sortField === 'role' && sortOrder === 'asc' ? 'desc' : 'asc');
                      setSortField('role');
                    }}
                  >
                    Role {sortField === 'role' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                  </th>
                  <th
                    className="py-3.5 px-6 cursor-pointer hover:text-neutral-700"
                    onClick={() => {
                      setSortOrder(sortField === 'organization' && sortOrder === 'asc' ? 'desc' : 'asc');
                      setSortField('organization');
                    }}
                  >
                    Organization {sortField === 'organization' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                  </th>
                  <th
                    className="py-3.5 px-6 cursor-pointer hover:text-neutral-700"
                    onClick={() => {
                      setSortOrder(sortField === 'lastActivity' && sortOrder === 'asc' ? 'desc' : 'asc');
                      setSortField('lastActivity');
                    }}
                  >
                    Last Activity {sortField === 'lastActivity' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                  </th>
                  <th className="py-3.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {paginatedUsers.map((u) => {
                  const roleStyle = getRoleStyle(u.role, u.status);
                  return (
                    <tr key={u.id} className="hover:bg-neutral-50/60 transition-colors">
                      <td className="py-3.5 px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-neutral-900 text-white font-extrabold text-xs flex items-center justify-center shrink-0">
                            {getInitials(u.firstName, u.lastName)}
                          </div>
                          <div>
                            <div className="font-bold text-neutral-900">
                              {u.firstName} {u.lastName}
                            </div>
                            <div className="text-neutral-400 text-[11px] font-medium">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-6">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${roleStyle.bg}`}
                        >
                          {roleStyle.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-6">
                        <div className="flex items-center gap-1.5 text-neutral-700 font-semibold">
                          <Building className="w-3.5 h-3.5 text-neutral-400" />
                          <span>{u.institution}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-6 text-neutral-500 font-medium">
                        {u.lastActivity
                          ? formatDistanceToNow(new Date(u.lastActivity), { addSuffix: true })
                          : 'Never'}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <div className="relative inline-block text-left">
                          <button
                            type="button"
                            aria-label={`Actions for ${u.firstName} ${u.lastName}`}
                            aria-haspopup="menu"
                            aria-expanded={activeActionMenu === u.id}
                            onClick={() => setActiveActionMenu(activeActionMenu === u.id ? null : u.id)}
                            className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-400 hover:text-neutral-700"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                          {activeActionMenu === u.id && (
                            <div className="absolute right-0 mt-1 w-40 rounded-xl bg-white border border-neutral-200 shadow-lg py-1 z-20 text-xs text-left">
                              <button
                                onClick={() => handleResetPassword(u)}
                                className="w-full px-3 py-2 text-neutral-700 hover:bg-neutral-50 text-left font-medium flex items-center justify-between"
                              >
                                <span>Reset Password</span>
                              </button>
                              <button
                                onClick={() => handleToggleSuspendUser(u)}
                                className={`w-full px-3 py-2 text-left font-medium ${
                                  u.status === 'SUSPENDED' ? 'text-emerald-600 hover:bg-emerald-50' : 'text-amber-600 hover:bg-amber-50'
                                }`}
                              >
                                {u.status === 'SUSPENDED' ? 'Activate Account' : 'Suspend Account'}
                              </button>
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="w-full px-3 py-2 text-rose-600 hover:bg-rose-50 text-left font-medium border-t border-neutral-100"
                              >
                                Delete User
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="p-4 border-t border-neutral-100 flex flex-col sm:flex-row items-center justify-between gap-4 bg-neutral-50/50">
          <span className="text-xs font-medium text-neutral-500">
            {filteredUsers.length > 0
              ? `Showing ${(currentPage - 1) * itemsPerPage + 1} to ${Math.min(
                  currentPage * itemsPerPage,
                  filteredUsers.length
                )} of ${filteredUsers.length} identities`
              : 'Showing 0 users'}
          </span>
          <div className="max-w-xs">
            <Pagination totalPages={totalPages || 1} value={currentPage} onChange={setCurrentPage} />
          </div>
        </div>
      </div>

      {/* New User Modal */}
      <Dialog
        open={isNewUserOpen}
        onClose={() => setIsNewUserOpen(false)}
        title="Provision User Identity"
        footer={
          <>
            <Button variant="secondary" onClick={() => setIsNewUserOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreateUser} loading={isCreatingUser}>
              {isCreatingUser ? 'Creating...' : 'Create Account'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {createUserError && (
            <div role="alert" className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs">
              {createUserError}
            </div>
          )}
          {orgLoadError && (
            <div role="alert" className="p-3 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl text-xs">
              {orgLoadError}{' '}
              <button type="button" className="font-bold underline" onClick={() => void fetchOrganizations()}>
                Try again
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="First Name"
              value={newUserForm.firstName}
              onChange={(e) => setNewUserForm((prev) => ({ ...prev, firstName: e.target.value }))}
              placeholder="John"
            />
            <Input
              label="Last Name"
              value={newUserForm.lastName}
              onChange={(e) => setNewUserForm((prev) => ({ ...prev, lastName: e.target.value }))}
              placeholder="Doe"
            />
          </div>

          <Input
            label="Email Address"
            type="email"
            value={newUserForm.email}
            onChange={(e) => setNewUserForm((prev) => ({ ...prev, email: e.target.value }))}
            placeholder="name@school.edu"
          />

          <Select
            label="System Role"
            value={newUserForm.role}
            onChange={(e) => setNewUserForm((prev) => ({ ...prev, role: e.target.value }))}
            options={[
              { value: 'STUDENT', label: 'Student' },
              { value: 'TEACHER', label: 'Faculty' },
              { value: 'ORG_ADMIN', label: 'Org Admin' },
              { value: 'SUPER_ADMIN', label: 'Super Admin' },
            ]}
          />

          <Select
            label="Assigned Institution"
            value={newUserForm.organizationId}
            onChange={(e) => setNewUserForm((prev) => ({ ...prev, organizationId: e.target.value }))}
            options={[
              { value: '', label: newUserForm.role === 'SUPER_ADMIN' ? 'No organization' : 'Choose an organization' },
              ...organizations.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
        </div>
      </Dialog>

      {/* Bulk Import Modal */}
      <Dialog
        open={isBulkImportOpen}
        onClose={closeImport}
        title="Import accounts"
        footer={
          <>
            <Button variant="secondary" onClick={closeImport}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleBulkImport} disabled={!importFile || !importOrgId} loading={isImporting}>
              Import accounts
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-neutral-500">
            Up to 1,000 rows. Each new account gets a temporary password, shown once after the import.
          </p>
          {orgLoadError && (
            <div role="alert" className="p-3 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl text-xs">
              {orgLoadError}{' '}
              <button type="button" className="font-bold underline" onClick={() => void fetchOrganizations()}>
                Try again
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Organization"
              value={importOrgId}
              onChange={(e) => setImportOrgId(e.target.value)}
              options={[
                { value: '', label: 'Choose an organization' },
                ...organizations.map((o) => ({ value: o.id, label: o.name })),
              ]}
            />
            <Select
              label="These people are"
              value={importRole}
              onChange={(e) => setImportRole(e.target.value === 'TEACHER' ? 'TEACHER' : 'STUDENT')}
              options={[
                { value: 'STUDENT', label: 'Students' },
                { value: 'TEACHER', label: 'Faculty' },
              ]}
            />
          </div>
          <div className="relative border-2 border-dashed border-neutral-200 hover:border-neutral-300 focus-within:border-neutral-500 rounded-2xl p-8 text-center bg-neutral-50 flex flex-col items-center justify-center cursor-pointer">
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              aria-label="Roster file"
              onChange={(e) => {
                setImportFile(e.target.files?.[0] ?? null);
                setImportError(null);
              }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <Upload className="w-8 h-8 text-neutral-400 mb-2" aria-hidden />
            <p className="text-xs font-bold text-neutral-800">{importFile ? importFile.name : 'Choose a roster file'}</p>
            <p className="text-[11px] text-neutral-500 mt-1">
              Columns: firstName, lastName, email
              {importRole === 'STUDENT' ? '. Optional: phone, rollNo, grade, section' : '. Optional: phone'}
            </p>
          </div>

          {importError && (
            <div role="alert" className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-medium">
              {importError}
            </div>
          )}
        </div>
      </Dialog>

      <CredentialsDialog report={credentials} onClose={() => setCredentials(null)} />
    </div>
  );
}
