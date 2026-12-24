'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiErrorMessage } from '@/lib/api-error';
import {
  toEligibleStudent,
  toGroupStudentPayload,
  type EligibleStudent,
  type EligibleStudentRow,
} from '@/lib/group-roster';
import { Button, Card, ErrorState, LoadingState, PageHeader } from '@/design-system';
import { GroupDetailsFields, type GroupDetails } from '../components/GroupDetailsFields';
import { StudentPicker } from '../components/StudentPicker';

export default function CreateGroupPage() {
  const router = useRouter();
  const [details, setDetails] = useState<GroupDetails>({ name: '', description: '', subject: '' });
  const [students, setStudents] = useState<EligibleStudent[]>([]);
  const [selected, setSelected] = useState<EligibleStudent[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadStudents = useCallback(async () => {
    setLoadingStudents(true);
    setStudentsError(null);
    try {
      const res = await api.get<{ data: EligibleStudentRow[] }>('/groups/eligible-students');
      setStudents((res.data.data ?? []).map(toEligibleStudent));
    } catch (err) {
      setStudentsError(apiErrorMessage(err, 'Could not load students.'));
    } finally {
      setLoadingStudents(false);
    }
  }, []);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!details.name.trim()) {
      toast.error('Group name is required');
      return;
    }
    setSaving(true);
    try {
      await api.post('/groups', {
        ...details,
        name: details.name.trim(),
        students: selected.map(toGroupStudentPayload),
      });
      toast.success('Group created');
      router.push('/teacher/groups');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Failed to create group'));
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 pb-10">
      <div className="flex items-start gap-3">
        <Button
          variant="ghost"
          aria-label="Back to groups"
          icon={<ArrowLeft size={20} />}
          onClick={() => router.push('/teacher/groups')}
        />
        <PageHeader title="Create New Group" subtitle="Set up a new student group and add members." />
      </div>

      <form onSubmit={handleCreate} className="flex flex-col gap-6">
        <Card padding="24px">
          <h2 className="mb-4 text-lg font-bold text-[var(--text-primary)]">Group details</h2>
          <GroupDetailsFields value={details} onChange={setDetails} />
        </Card>

        <Card padding="24px">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Select students</h2>
            <span className="text-sm font-semibold text-[var(--brand)]">{selected.length} selected</span>
          </div>
          {loadingStudents ? (
            <LoadingState lines={4} />
          ) : studentsError ? (
            <ErrorState message={studentsError} onRetry={loadStudents} />
          ) : (
            <StudentPicker students={students} selected={selected} onChange={setSelected} />
          )}
        </Card>

        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => router.push('/teacher/groups')}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} icon={<Save size={18} />}>
            Create group
          </Button>
        </div>
      </form>
    </div>
  );
}
