'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, isToday, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import { ChevronLeft, ChevronRight, Calendar } from 'lucide-react';

interface DatePickerProps {
  id?: string;
  label?: string;
  value?: string; // YYYY-MM-DD
  onChange?: (val: string) => void;
  /** First day that can be picked, as YYYY-MM-DD. */
  min?: string;
}

const toKey = (date: Date) => format(date, 'yyyy-MM-dd');
/** Midnight local time: `new Date('2026-01-01')` is UTC and can be the day before. */
const fromKey = (key: string) => new Date(`${key}T00:00:00`);

const navButton: React.CSSProperties = {
  background: 'none', border: 'none', cursor: 'pointer', width: 36, height: 36, display: 'flex',
  alignItems: 'center', justifyContent: 'center', borderRadius: 6, color: 'var(--text-secondary)',
};

export function DatePicker({ id, label, value, onChange, min }: DatePickerProps) {
  const fallbackId = useId();
  const triggerId = id ?? fallbackId;
  const valueId = `${triggerId}-value`;
  const [isOpen, setIsOpen] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(() => (value ? fromKey(value) : new Date()));
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const toggle = () => {
    if (!isOpen && value) setCurrentMonth(fromKey(value));
    setIsOpen(!isOpen);
  };

  const close = () => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const days = eachDayOfInterval({ start: startOfWeek(startOfMonth(currentMonth)), end: endOfWeek(endOfMonth(currentMonth)) });
  const previousMonthIsPast = min !== undefined && toKey(endOfMonth(subMonths(currentMonth, 1))) < min;

  return (
    <div
      ref={containerRef}
      style={{ display: 'flex', flexDirection: 'column', gap: 6, position: 'relative' }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !isOpen) return;
        e.stopPropagation();
        close();
      }}
    >
      {label && (
        <label htmlFor={triggerId} style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' }}>
          {label}
        </label>
      )}

      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-describedby={valueId}
        onClick={toggle}
        style={{
          width: '100%',
          padding: '9px 14px',
          background: 'white',
          border: isOpen ? '1px solid var(--border-focus)' : '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          fontSize: 'var(--text-base)',
          color: value ? 'var(--text-primary)' : 'var(--text-muted)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <span id={valueId}>{value ? format(fromKey(value), 'MMMM d, yyyy') : 'Select date...'}</span>
        <Calendar aria-hidden size={16} style={{ color: 'var(--text-muted)' }} />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Choose a date"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            left: 0,
            zIndex: 50,
            background: 'white',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: 16,
            boxShadow: 'var(--shadow-md)',
            width: 300,
            maxWidth: 'calc(100vw - 48px)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <button
              type="button"
              aria-label="Previous month"
              disabled={previousMonthIsPast}
              onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
              style={{ ...navButton, ...(previousMonthIsPast ? { opacity: 0.4, cursor: 'not-allowed' } : {}) }}
            >
              <ChevronLeft aria-hidden size={20} />
            </button>
            <span aria-live="polite" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
              {format(currentMonth, 'MMMM yyyy')}
            </span>
            <button type="button" aria-label="Next month" onClick={() => setCurrentMonth(addMonths(currentMonth, 1))} style={navButton}>
              <ChevronRight aria-hidden size={20} />
            </button>
          </div>

          <div aria-hidden style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 8 }}>
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
              <div key={day} style={{ textAlign: 'center', fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>{day}</div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
            {days.map((day) => {
              const key = toKey(day);
              const isSelected = key === value;
              const today = isToday(day);
              const tooEarly = min !== undefined && key < min;
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={format(day, 'EEEE, MMMM d, yyyy')}
                  aria-pressed={isSelected}
                  aria-current={today ? 'date' : undefined}
                  disabled={tooEarly}
                  className={isSelected ? undefined : 'hover:bg-[var(--bg-hover)]'}
                  onClick={() => {
                    onChange?.(key);
                    close();
                  }}
                  style={{
                    padding: '8px 0',
                    background: isSelected ? 'var(--text-primary)' : undefined,
                    border: 'none',
                    borderRadius: 8,
                    color: isSelected ? 'white' : isSameMonth(day, currentMonth) ? 'var(--text-primary)' : 'var(--text-muted)',
                    fontWeight: isSelected || today ? 700 : 400,
                    textDecoration: today && !isSelected ? 'underline' : undefined,
                    cursor: tooEarly ? 'not-allowed' : 'pointer',
                    opacity: tooEarly ? 0.4 : 1,
                    fontSize: 14,
                  }}
                >
                  {format(day, 'd')}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
