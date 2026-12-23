'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Save, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import {
  describeStudent,
  studentsNotInGroup,
  toEligibleStudent,
  toGroupStudentPayload,
  type EligibleStudent,
  type EligibleStudentRow,
  type GroupStudent,
} from '@/lib/group-roster';
import { Button, Card, ErrorState, LoadingState, PageHeader, useConfirm } from '@/design-system';
import { GroupDetailsFields, type GroupDetails } from '../../components/GroupDetailsFields';
import { StudentPicker } from '../../components/StudentPicker';

export default function EditGroupPage() {
  const askConfirm = useConfirm();
  const router = useRouter();
  const { id: groupId } = useParams<{ id: string }>();

  const [details, setDetails] = useState<GroupDetails>({ name: '', description: '', subject: '' });
  const [currentStudents, setCurrentStudents] = useState<GroupStudent[]>([]);
  const [eligibleStudents, setEligibleStudents] = useState<EligibleStudent[]>([]);
  const [selected, setSelected] = useState<EligibleStudent[]>([]);
  const [initialLoad, setInitialLoad] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);

  const fetchStudents = useCallback(async () => {
    const [studentsRes, eligibleRes] = await Promise.all([
      api.get<{ data: GroupStudent[] }>(`/groups/${groupId}/students`),
      api.get<{ data: EligibleStudentRow[] }>('/groups/eligible-students'),
    ]);
    setCurrentStudents(studentsRes.data.data ?? []);
    setEligibleStudents((eligibleRes.data.data ?? []).map(toEligibleStudent));
  }, [groupId]);

  const load = useCallback(async () => {
    setLoadError(null);
    setInitialLoad(true);
    try {
      const [groupRes] = await Promise.all([
        api.get<{ data: { name?: string; description?: string | null; subject?: string | null } }>(`/groups/${groupId}`),
        fetchStudents(),
      ]);
      const group = groupRes.data.data;
      setDetails({ name: group.name ?? '', description: group.description ?? '', subject: group.subject ?? '' });
    } catch (err) {
      setLoadError(apiErrorMessage(err, 'Could not load this group.'));
    } finally {
      setInitialLoad(false);
    }
  }, [groupId, fetchStudents]);

  useEffect(() => {
    load();
  }, [load]);

  const available = useMemo(
    () => studentsNotInGroup(eligibleStudents, currentStudents),
    [eligibleStudents, currentStudents],
  );

  const handleUpdateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!details.name.trim()) {
      toast.error('Group name is required');
      return;
    }
    setSaving(true);
    try {
      await api.put(`/groups/${groupId}`, { ...details, name: details.name.trim() });
      toast.success('Group updated');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to update group'));
    } finally {
      setSaving(false);
    }
  };

  const handleAddStudents = async () => {
    if (selected.length === 0) return;
    setAdding(true);
    try {
      const res = await api.post<{ data?: { count?: number } }>(`/groups/${groupId}/students/bulk`, {
        students: selected.map(toGroupStudentPayload),
      });
      const count = res.data.data?.count ?? selected.length;
      toast.success(`${count} student${count === 1 ? '' : 's'} added`);
      setSelected([]);
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to add students'));
      setAdding(false);
      return;
    }
    try {
      await fetchStudents();
    } catch {
      toast.error('Students were added, but the list could not be refreshed.');
    } finally {
      setAdding(false);
    }
  };

  const handleRemoveStudent = async (student: GroupStudent) => {
    const ok = await askConfirm({
      title: 'Remove student',
      message: `Remove ${student.name} from this group?`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/groups/${groupId}/students/${student.id}`);
      setCurrentStudents((prev) => prev.filter((s) => s.id !== student.id));
      toast.success('Student removed');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to remove student'));
    }
  };

  if (initialLoad) return <LoadingState lines={8} />;
  if (loadError) return <ErrorState message={loadError} onRetry={load} />;

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 pb-10">
      <div className="flex items-start gap-3">
        <Button
          variant="ghost"
          aria-label="Back to groups"
          icon={<ArrowLeft size={20} />}
          onClick={() => router.push('/teacher/groups')}
        />
        <PageHeader title="Edit Group" subtitle="Update group details and manage the student roster." />
      </div>

      <form onSubmit={handleUpdateGroup}>
        <Card padding="24px">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Group details</h2>
            <Button type="submit" loading={saving} icon={<Save size={16} />}>
              Save details
            </Button>
          </div>
          <GroupDetailsFields value={details} onChange={setDetails} />
        </Card>
      </form>

      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        <Card padding="24px">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Current students</h2>
            <span className="text-sm font-semibold text-[var(--text-secondary)]">{currentStudents.length}</span>
          </div>
          {currentStudents.length === 0 ? (
            <p className="rounded-xl bg-[var(--bg-hover)] p-6 text-center text-sm text-[var(--text-secondary)]">
              No students in this group yet.
            </p>
          ) : (
            <ul className="flex max-h-[400px] flex-col gap-3 overflow-y-auto">
              {currentStudents.map((student) => (
                <li
                  key={student.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-3"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--text-primary)]">{student.name}</div>
                    <div className="truncate text-xs text-[var(--text-secondary)]">{describeStudent(student)}</div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${student.name} from the group`}
                    icon={<Trash2 size={16} color="var(--status-failed)" />}
                    onClick={() => handleRemoveStudent(student)}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card padding="24px">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Add students</h2>
            <Button size="sm" onClick={handleAddStudents} disabled={selected.length === 0} loading={adding}>
              Add selected ({selected.length})
            </Button>
          </div>
          <StudentPicker students={available} selected={selected} onChange={setSelected} />
        </Card>
      </div>
    </div>
  );
}
