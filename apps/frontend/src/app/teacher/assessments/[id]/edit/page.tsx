'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { assignmentChanges, assignmentForm, isAssignmentLocked, type AssignmentForm } from '@/lib/assignment-edit';
import { requestErrorMessage } from '@/lib/grading-review';
import { fetchAssignment } from '@/services/assignment.service';
import { Button, Card, ErrorState, Input, LoadingState, PageHeader } from '@/design-system';

export default function EditAssignmentPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [original, setOriginal] = useState<AssignmentForm | null>(null);
  const [form, setForm] = useState<AssignmentForm | null>(null);
  const [locked, setLocked] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const assignment = await fetchAssignment(id);
      const loaded = assignmentForm(assignment);
      setOriginal(loaded);
      setForm(loaded);
      setLocked(isAssignmentLocked(assignment.status));
    } catch (err) {
      setLoadError(requestErrorMessage(err, 'The assignment could not be loaded.'));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) return <ErrorState message={loadError} onRetry={() => void load()} />;
  if (!original || !form) return <LoadingState lines={6} />;

  const update = (patch: Partial<AssignmentForm>) => setForm({ ...form, ...patch });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const changes = assignmentChanges(original, form);
    if (Object.keys(changes).length === 0) {
      toast('Nothing has changed');
      return;
    }
    setSaving(true);
    try {
      await api.put(`/assignments/${id}`, changes);
      toast.success('Assignment updated');
      router.push('/assignments');
    } catch (err) {
      toast.error(requestErrorMessage(err, 'The assignment was not updated.'));
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <div>
        <Button variant="ghost" size="sm" icon={<ArrowLeft size={16} />} onClick={() => router.back()} style={{ paddingLeft: 0 }}>
          Back
        </Button>
        <PageHeader title="Edit assignment" subtitle="Change the details and the due date." />
      </div>

      {locked && (
        <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This assignment is being generated, or has been sent for approval, approved or published, so it can no longer be edited.
        </p>
      )}

      <Card>
        <form onSubmit={save}>
          <fieldset disabled={locked || saving} className="flex flex-col gap-5">
            <Input label="Title" required maxLength={300} value={form.title} onChange={(e) => update({ title: e.target.value })} />
            <div>
              <label className="label" htmlFor="assignment-description">Instructions</label>
              <textarea
                id="assignment-description"
                className="input"
                rows={4}
                maxLength={10000}
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Subject" required maxLength={200} value={form.subject} onChange={(e) => update({ subject: e.target.value })} />
              <Input label="Due date" type="date" required value={form.dueDate} onChange={(e) => update({ dueDate: e.target.value })} />
            </div>
            <div className="flex justify-end">
              <Button type="submit" icon={<Save size={16} />} loading={saving} disabled={locked}>Save changes</Button>
            </div>
          </fieldset>
        </form>
      </Card>
    </div>
  );
}
