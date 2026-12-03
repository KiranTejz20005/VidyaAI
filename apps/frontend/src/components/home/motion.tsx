"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/site";

/** Strong ease-out used for every entrance on the page. */
export const EASE = [0.23, 1, 0.32, 1] as const;

/* -------------------------------------------------------------------------- */
/* Reveal: plain wrapper. Scroll-triggered entrances were removed; content is  */
/* visible on first paint. Props kept so existing call sites stay valid.       */
/* -------------------------------------------------------------------------- */

export function Reveal({ children, className }: { children: ReactNode; className?: string; delay?: number; y?: number; duration?: number }) {
  return <div className={className}>{children}</div>;
}

/* -------------------------------------------------------------------------- */
/* SplitWords: headline words rise out of a clipped line                       */
/* Wrap a word in *asterisks* to set it in the serif italic accent.            */
/* -------------------------------------------------------------------------- */

export function SplitWords({
  text,
  className,
  delay = 0,
  stagger = 0.05,
  onMount = false,
}: {
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
  /** Animate on mount instead of on scroll (for above-the-fold headlines). */
  onMount?: boolean;
}) {
  const reduce = useReducedMotion();
  const tokens = text.split(" ").map((raw) => {
    const m = /^\*(.+)\*$/.exec(raw);
    return { word: m ? m[1] : raw, accent: Boolean(m) };
  });
  const plain = tokens.map((t) => t.word).join(" ");

  const container = {
    hidden: {},
    show: { transition: { staggerChildren: stagger, delayChildren: delay } },
  };
  const child = {
    hidden: { opacity: reduce ? 0 : 1, transform: `translateY(${reduce ? 0 : 110}%)` },
    show: { opacity: 1, transform: "translateY(0%)", transition: { duration: 0.9, ease: EASE } },
  };

  return (
    <motion.span
      className={className}
      variants={container}
      initial={onMount ? "hidden" : "show"}
      {...(onMount ? { animate: "show" } : {})}
    >
      <span className="sr-only">{plain}</span>
      {tokens.map((t, i) => (
        <span
          key={i}
          aria-hidden
          className="-mb-[0.14em] inline-block overflow-hidden pb-[0.14em] align-bottom"
        >
          <motion.span
            variants={child}
            className={cn(
              "inline-block will-change-transform",
              t.accent && "pr-[0.06em] font-serif font-normal italic tracking-[-0.01em] text-brand",
            )}
          >
            {t.word}
            {i < tokens.length - 1 ? " " : ""}
          </motion.span>
        </span>
      ))}
    </motion.span>
  );
}

/* -------------------------------------------------------------------------- */
/* ScrollWords: static paragraph (scroll-linked inking removed)                */
/* -------------------------------------------------------------------------- */

export function ScrollWords({ text, className }: { text: string; className?: string }) {
  return <p className={className}>{text}</p>;
}

/* -------------------------------------------------------------------------- */
/* Magnetic: pass-through wrapper (pointer-leaning removed)                    */
/* -------------------------------------------------------------------------- */

export function Magnetic({ children, className }: { children: ReactNode; strength?: number; className?: string }) {
  return <div className={cn("inline-block", className)}>{children}</div>;
}

/* -------------------------------------------------------------------------- */
/* Counter: renders the final value (count-up on load removed)                 */
/* -------------------------------------------------------------------------- */

export function Counter({ to, decimals = 0, className }: { to: number; decimals?: number; duration?: number; className?: string }) {
  return <span className={cn("tabular-nums", className)}>{to.toFixed(decimals)}</span>;
}

/* -------------------------------------------------------------------------- */
/* Spotlight: card with a glow that follows the cursor                         */
/* -------------------------------------------------------------------------- */

export function Spotlight({
  children,
  className,
  dark = false,
}: {
  children: ReactNode;
  className?: string;
  dark?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  }
  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      className={cn("spotlight relative", dark && "spotlight-dark", className)}
    >
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* useLoopStep: advance a step index on an interval while `active`             */
/* -------------------------------------------------------------------------- */

export function useLoopStep(count: number, ms: number, active: boolean) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setStep((s) => (s + 1) % count), ms);
    return () => window.clearInterval(id);
  }, [count, ms, active]);
  return step;
}

/* -------------------------------------------------------------------------- */
/* Small shared pieces                                                         */
/* -------------------------------------------------------------------------- */

export function Eyebrow({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.18em]",
        dark ? "border-white/15 bg-white/[0.06] text-brand-soft" : "border-brand/15 bg-brand-tint text-brand",
      )}
    >
      <span className="size-1.5 rounded-full bg-brand" />
      {children}
    </span>
  );
}

export const headingClass =
  "text-balance text-[clamp(2.1rem,5.2vw,4.1rem)] font-medium leading-[1.04] tracking-[-0.04em]";
