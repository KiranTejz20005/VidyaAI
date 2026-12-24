'use client';

import React from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Printing the page prints this dialog's body in full, and nothing else. */
  printable?: boolean;
}

const sizeMap: Record<string, string> = {
  sm: '400px',
  md: '560px',
  lg: '720px',
  xl: '960px',
};

/** Open dialogs, the topmost last. A confirmation can open on top of another dialog. */
const openDialogs: string[] = [];

/** Modal dialog. Focus trap, Escape, focus return and scroll lock come from the Base UI primitive. */
export function Dialog({ open, onClose, title, children, footer, size = 'md', printable = false }: DialogProps) {
  const id = React.useId();

  React.useEffect(() => {
    if (!open) return;
    openDialogs.push(id);
    return () => {
      openDialogs.splice(openDialogs.indexOf(id), 1);
    };
  }, [open, id]);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        // Escape or a click belongs to the topmost dialog only, not to the ones beneath it.
        if (!next && openDialogs[openDialogs.length - 1] === id) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          className="print-hidden"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(0,0,0,0.4)',
            backdropFilter: 'blur(2px)',
          }}
        />
        <DialogPrimitive.Popup
          aria-label={title ? undefined : 'Dialog'}
          className={printable ? 'ds-dialog-print' : undefined}
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 1001,
            width: 'calc(100% - 32px)',
            maxWidth: sizeMap[size],
            background: 'var(--bg-card)',
            borderRadius: 'var(--radius-xl)',
            boxShadow: 'var(--shadow-lg)',
            display: 'flex',
            flexDirection: 'column',
            maxHeight: '90dvh',
            outline: 'none',
          }}
        >
          {title && (
            <div
              className="print-hidden"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '20px 24px 0',
              }}
            >
              <DialogPrimitive.Title
                style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}
              >
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label="Close"
                style={{
                  width: 36,
                  height: 36,
                  border: 'none',
                  background: 'var(--bg-hover)',
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-secondary)',
                  flexShrink: 0,
                }}
              >
                <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </DialogPrimitive.Close>
            </div>
          )}
          <div className="ds-dialog-body" style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>{children}</div>
          {footer && (
            <div
              className="print-hidden"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 12,
                padding: '20px 24px',
                borderTop: '1px solid var(--border)',
              }}
            >
              {footer}
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
