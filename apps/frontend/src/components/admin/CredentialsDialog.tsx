'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Dialog } from '@/design-system';
import { useConfirm } from '@/design-system/ConfirmDialog';
import { formatCredentials, type AccountCredential, type ImportRowError } from '@/lib/admin-accounts';

export interface CredentialsReport {
  title: string;
  accounts: AccountCredential[];
  errors?: ImportRowError[];
}

const cell: React.CSSProperties = {
  padding: '8px 10px',
  fontSize: 'var(--text-sm)',
  textAlign: 'left',
  borderBottom: '1px solid var(--border)',
  overflowWrap: 'anywhere',
};

/**
 * Shows new temporary passwords once. They live only in the parent's state, which
 * onClose must clear: never log, store or refetch them.
 */
export function CredentialsDialog({ report, onClose }: { report: CredentialsReport | null; onClose: () => void }) {
  const askConfirm = useConfirm();
  const [copiedReport, setCopiedReport] = useState<CredentialsReport | null>(null);
  const copied = report !== null && copiedReport === report;
  const accounts = report?.accounts ?? [];
  const errors = report?.errors ?? [];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatCredentials(accounts));
      setCopiedReport(report);
      toast.success('Copied to the clipboard');
    } catch {
      toast.error('Could not copy. Select the text and copy it by hand.');
    }
  };

  const close = async () => {
    if (accounts.length > 0 && !copied) {
      const ok = await askConfirm({
        message: 'These temporary passwords cannot be shown again. Close without copying them?',
        danger: true,
      });
      if (!ok) return;
    }
    setCopiedReport(null);
    onClose();
  };

  return (
    <Dialog
      open={report !== null}
      onClose={() => void close()}
      title={report?.title}
      footer={
        <>
          {accounts.length > 0 && (
            <Button
              variant="secondary"
              onClick={() => void copy()}
              icon={copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            >
              {copied ? 'Copied' : accounts.length === 1 ? 'Copy details' : `Copy all ${accounts.length}`}
            </Button>
          )}
          <Button onClick={() => void close()}>Done</Button>
        </>
      }
    >
      {accounts.length > 0 && (
        <>
          <p style={{ margin: '0 0 12px', fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
            Shown once. Share each password privately; the person must choose a new one when they first sign in.
          </p>
          <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th scope="col" style={cell}>Account</th>
                  <th scope="col" style={cell}>Temporary password</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.email}>
                    <td style={cell}>
                      <div style={{ fontWeight: 600 }}>{a.name}</div>
                      {a.name !== a.email && <div style={{ color: 'var(--text-muted)' }}>{a.email}</div>}
                    </td>
                    <td style={{ ...cell, fontFamily: 'var(--font-mono)', userSelect: 'all' }}>{a.tempPassword}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {errors.length > 0 && (
        <section style={{ marginTop: accounts.length > 0 ? 20 : 0 }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 'var(--text-sm)', fontWeight: 700 }}>
            {errors.length === 1 ? '1 row was not imported' : `${errors.length} rows were not imported`}
          </h3>
          <ul style={{ margin: 0, paddingLeft: 18, maxHeight: 200, overflow: 'auto', fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
            {errors.map((e, i) => (
              <li key={i} style={{ overflowWrap: 'anywhere' }}>
                {e.row !== null && `Row ${e.row}: `}
                {e.email && `${e.email}: `}
                {e.error}
              </li>
            ))}
          </ul>
        </section>
      )}

      {accounts.length === 0 && errors.length === 0 && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>No accounts were created.</p>
      )}
    </Dialog>
  );
}
