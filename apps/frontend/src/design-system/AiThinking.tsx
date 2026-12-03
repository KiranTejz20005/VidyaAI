'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface AiThinkingProps {
  label?: string;
  active?: boolean;
}

/** Small "AI is working" indicator. Animates only transform/opacity; static under reduced motion. */
export function AiThinking({ label = 'Thinking', active = true }: AiThinkingProps) {
  const reduce = useReducedMotion();
  if (!active) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        color: 'var(--text-muted)',
        fontFamily: 'var(--font-sans)',
        fontSize: 'var(--text-sm)',
        fontWeight: 500,
      }}
    >
      <span aria-hidden="true" style={{ display: 'inline-flex', gap: 3 }}>
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--primary, currentColor)', display: 'block', opacity: reduce ? 0.7 : undefined }}
            animate={reduce ? undefined : { y: [0, -3, 0], opacity: [0.35, 1, 0.35] }}
            transition={reduce ? undefined : { duration: 0.9, repeat: Infinity, ease: 'easeInOut', delay: i * 0.15 }}
          />
        ))}
      </span>
      <span>{label}</span>
    </span>
  );
}

export default AiThinking;
