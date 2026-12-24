'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, useConfirm } from '@/design-system';
import { requestErrorMessage } from '@/lib/grading-review';
import { createRubric, deleteRubric } from '@/services/rubrics.service';
import type { Rubric } from '@/types/rubric.types';

interface CriterionDraft {
  name: string;
  maxMarks: string;
  description: string;
}

const EMPTY_CRITERION: CriterionDraft = { name: '', maxMarks: '10', description: '' };

interface RubricsPanelProps {
  rubrics: Rubric[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onChange: (rubrics: Rubric[]) => void;
}

export function RubricsPanel({ rubrics, loading, error, onRetry, onChange }: RubricsPanelProps) {
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [criteria, setCriteria] = useState<CriterionDraft[]>([EMPTY_CRITERION]);
  const confirm = useConfirm();

  const updateCriterion = (index: number, patch: Partial<CriterionDraft>) =>
    setCriteria((current) => current.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const close = () => {
    setCreating(false);
    setTitle('');
    setDescription('');
    setCriteria([EMPTY_CRITERION]);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await createRubric({
        title: title.trim(),
        description: description.trim() || undefined,
        criteria: criteria.map((c) => ({
          name: c.name.trim(),
          maxMarks: Number(c.maxMarks),
          description: c.description.trim() || undefined,
        })),
      });
      onChange([created, ...rubrics]);
      toast.success('Rubric created');
      close();
    } catch (err) {
      toast.error(requestErrorMessage(err, 'The rubric was not created.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (rubric: Rubric) => {
    const ok = await confirm({ title: 'Delete rubric', message: `Delete "${rubric.title}"?`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await deleteRubric(rubric.id);
      onChange(rubrics.filter((r) => r.id !== rubric.id));
      toast.success('Rubric deleted');
    } catch (err) {
      toast.error(requestErrorMessage(err, 'The rubric was not deleted.'));
    }
  };

  if (creating) {
    return (
      <Card style={{ maxWidth: 720, margin: '0 auto' }}>
        <form onSubmit={create} className="flex flex-col gap-4">
          <h2 className="text-base font-bold">New rubric</h2>
          <Input label="Title" required maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
          {criteria.map((c, i) => (
            <fieldset key={i} className="rounded-lg border border-neutral-200 p-4">
              <legend className="px-1 text-sm font-semibold">Criterion {i + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
                <Input label="Name" required value={c.name} onChange={(e) => updateCriterion(i, { name: e.target.value })} />
                <Input
                  label="Maximum marks"
                  type="number"
                  required
                  min={0.5}
                  step={0.5}
                  value={c.maxMarks}
                  onChange={(e) => updateCriterion(i, { maxMarks: e.target.value })}
                />
              </div>
              <div className="mt-3">
                <Input label="What earns the marks" value={c.description} onChange={(e) => updateCriterion(i, { description: e.target.value })} />
              </div>
              {criteria.length > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 size={16} />}
                  style={{ marginTop: 8 }}
                  onClick={() => setCriteria((current) => current.filter((_, j) => j !== i))}
                >
                  Remove criterion {i + 1}
                </Button>
              )}
            </fieldset>
          ))}
          <div>
            <Button variant="secondary" size="sm" icon={<Plus size={16} />} onClick={() => setCriteria((current) => [...current, EMPTY_CRITERION])}>
              Add criterion
            </Button>
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={close} disabled={saving}>Cancel</Button>
            <Button type="submit" loading={saving}>Create rubric</Button>
          </div>
        </form>
      </Card>
    );
  }

  if (loading) return <LoadingState lines={5} />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (rubrics.length === 0) {
    return (
      <EmptyState
        title="No rubrics yet"
        description="A rubric tells the AI what to award marks for."
        action={() => setCreating(true)}
        actionLabel="Create rubric"
      />
    );
  }

  return (
    <div>
      <div className="mb-5 flex justify-end">
        <Button icon={<Plus size={16} />} onClick={() => setCreating(true)}>Create rubric</Button>
      </div>
      <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]">
        {rubrics.map((r) => (
          <li key={r.id}>
            <Card style={{ height: '100%' }}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-bold">{r.title}</h2>
                <Button variant="ghost" size="sm" aria-label={`Delete rubric ${r.title}`} icon={<Trash2 size={16} />} onClick={() => void remove(r)} />
              </div>
              {r.description && <p className="mt-1 text-sm text-neutral-600">{r.description}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {(r.criteria ?? []).map((c, i) => (
                  <Badge key={c.id ?? i}>{c.name} ({c.maxMarks})</Badge>
                ))}
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
