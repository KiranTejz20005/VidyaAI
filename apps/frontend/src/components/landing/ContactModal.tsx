'use client';

import { FormEvent, useState } from 'react';
import { Mail } from 'lucide-react';
import { Button, Dialog, Input, Select } from '@/design-system';
import { CONTACT_EMAIL, contactMailto, type ContactRequest } from '@/lib/contact-mailto';

interface ContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialType?: 'meeting' | 'contact';
}

const EMPTY: ContactRequest = { name: '', email: '', school: '', role: 'Teacher', message: '' };
const ROLES = ['Principal', 'Teacher', 'Administrator'].map((role) => ({ value: role, label: role }));

export default function ContactModal({ isOpen, onClose, initialType = 'contact' }: ContactModalProps) {
  const [form, setForm] = useState(EMPTY);
  const [opened, setOpened] = useState(false);
  const set = (patch: Partial<ContactRequest>) => setForm((prev) => ({ ...prev, ...patch }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    window.location.href = contactMailto(form, initialType);
    setOpened(true);
  };

  const close = () => {
    setOpened(false);
    onClose();
  };

  return (
    <Dialog
      open={isOpen}
      onClose={close}
      title={initialType === 'meeting' ? 'Book an onboarding call' : 'Contact VidyaAI'}
      footer={
        <>
          <Button variant="ghost" onClick={close}>{opened ? 'Close' : 'Cancel'}</Button>
          <Button type="submit" form="contact-form" icon={<Mail size={16} />}>Write e-mail</Button>
        </>
      }
    >
      <form id="contact-form" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-[var(--text-secondary)]">
          This opens your e-mail app with the details filled in. Nothing is sent until you send that e-mail.
        </p>
        <Input label="Your name" autoComplete="name" required value={form.name} onChange={(e) => set({ name: e.target.value })} />
        <Input label="E-mail" type="email" autoComplete="email" required value={form.email} onChange={(e) => set({ email: e.target.value })} />
        <Input label="School or college" autoComplete="organization" required value={form.school} onChange={(e) => set({ school: e.target.value })} />
        <Select label="Your role" value={form.role} onChange={(e) => set({ role: e.target.value })} options={ROLES} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="contact-message" className="text-sm font-semibold text-[var(--text-secondary)]">Message (optional)</label>
          <textarea
            id="contact-message"
            rows={3}
            maxLength={1000}
            value={form.message}
            onChange={(e) => set({ message: e.target.value })}
            className="ds-focus w-full resize-y rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-card)] px-3.5 py-2.5 text-[var(--text-primary)]"
          />
        </div>
        {opened && (
          <p role="status" className="rounded-xl border border-[var(--border)] bg-[var(--bg-hover)] p-3 text-sm text-[var(--text-primary)]">
            If no e-mail app opened, write to{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold underline">{CONTACT_EMAIL}</a>.
          </p>
        )}
      </form>
    </Dialog>
  );
}
