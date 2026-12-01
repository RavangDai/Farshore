"use client";
/**
 * FARSHORE glass components: the shared pieces every redesigned screen is
 * built from, styled by src/styles/glass.css. They carry no game logic.
 */
import { Info, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

/** The one spring every glass dialog and indicator uses. */
export const GLASS_SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 } as const;

/**
 * Lets a glass surface's sheen drift toward the pointer, by setting --gx/--gy
 * on it (the CSS eases them). Fine pointers only; still under reduced motion.
 */
export function useGlassLight<T extends HTMLElement>(ref: RefObject<T | null>, enabled = true) {
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || reduce || !window.matchMedia("(pointer: fine)").matches) return;
    let frame = 0, x = 0, y = 0;
    const apply = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      el.style.setProperty("--gx", `${Math.round(((x - r.left) / r.width) * 100)}%`);
      el.style.setProperty("--gy", `${Math.round(Math.min(60, Math.max(-10, ((y - r.top) / r.height) * 100)))}%`);
    };
    const move = (e: PointerEvent) => { x = e.clientX; y = e.clientY; if (!frame) frame = requestAnimationFrame(apply); };
    const leave = () => { el.style.removeProperty("--gx"); el.style.removeProperty("--gy"); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); if (frame) cancelAnimationFrame(frame); };
  }, [ref, enabled, reduce]);
}

const FOCUSABLE = "button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";

/** Keeps Tab inside `root` while `active`, closes on Escape, and gives focus back on close. */
export function useFocusTrap(root: RefObject<HTMLElement | null>, active: boolean, onEscape: () => void, initial?: string) {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    const items = () => Array.from(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(el => !el.hasAttribute("disabled") && el.getClientRects().length > 0);
    const id = requestAnimationFrame(() => {
      const first = initial ? root.current?.querySelector<HTMLElement>(initial) : null;
      (first ?? items()[0] ?? root.current)?.focus({ preventScroll: true });
    });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); escape.current(); return; }
      if (e.key !== "Tab") return;
      const list = items(), first = list[0], last = list[list.length - 1];
      if (!first) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { cancelAnimationFrame(id); document.removeEventListener("keydown", key, true); opener?.focus?.({ preventScroll: true }); };
  }, [active, root, initial]);
}

/**
 * A centred, floating glass window. Springs in from slightly below and a
 * little small, fades out, traps focus, and closes on Escape or a click on
 * the scrim. `width` is its widest size.
 */
export function GlassDialog({ open, onClose, title, label, width = 560, children, footer, className = "", headExtra, initialFocus, showTitle = true }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** The accessible name when the title is not plain text. */
  label?: string;
  width?: number;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  headExtra?: ReactNode;
  initialFocus?: string;
  showTitle?: boolean;
}) {
  const panel = useRef<HTMLElement>(null), reduce = useReducedMotion(), titleId = useId();
  useFocusTrap(panel, open, onClose, initialFocus);
  useGlassLight(panel, open);
  return <AnimatePresence>{open && <motion.div key="scrim" className="gl-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0.01 : 0.28 }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <motion.section ref={panel} className={`gl gl-dialog ${className}`} style={{ "--gl-w": `${width}px` } as CSSProperties} role="dialog" aria-modal="true" aria-labelledby={label ? undefined : titleId} aria-label={label} tabIndex={-1}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 22, scale: 0.955 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.975, transition: { duration: 0.18 } }} transition={reduce ? { duration: 0.01 } : GLASS_SPRING}>
      {showTitle && <header className="gl-dialog-head"><h2 id={titleId}>{title}</h2>{headExtra}<button type="button" className="gl-icon" onClick={onClose} aria-label="Close"><X size={22} strokeWidth={1.5} /></button></header>}
      {children}
      {footer && <footer className="gl-dialog-foot">{footer}</footer>}
    </motion.section>
  </motion.div>}</AnimatePresence>;
}

/** An accessible on/off switch. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="gl-switch" disabled={disabled} onClick={onChange} />;
}

/** A gold-filled range from 0 to 1, shown as a percentage. */
export function Range({ value, onChange, label, step = 0.01, disabled }: { value: number; onChange: (v: number) => void; label: string; step?: number; disabled?: boolean }) {
  return <input type="range" className="gl-range" min={0} max={1} step={step} value={value} disabled={disabled} aria-label={label} aria-valuetext={`${Math.round(value * 100)}%`}
    style={{ "--v": `${value * 100}%` } as CSSProperties} onChange={e => onChange(Number(e.target.value))} />;
}

/** One choice from a few, with a sliding glass pill under the chosen one. */
export function Segmented<T extends string>({ value, options, onChange, label, className = "" }: { value: T; options: readonly { id: T; label: ReactNode }[]; onChange: (v: T) => void; label: string; className?: string }) {
  const index = Math.max(0, options.findIndex(o => o.id === value));
  const move = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(index + step + options.length) % options.length];
    onChange(next.id);
    requestAnimationFrame(() => (e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-id="${next.id}"]`) ?? null)?.focus());
  };
  return <div className={`gl-seg ${className}`} role="radiogroup" aria-label={label} style={{ "--n": options.length, "--i": index } as CSSProperties}>
    {options.map(o => <button key={o.id} type="button" role="radio" data-id={o.id} aria-checked={o.id === value} tabIndex={o.id === value ? 0 : -1} onKeyDown={move} onClick={() => onChange(o.id)}>{o.label}</button>)}
  </div>;
}

/** Vertical tab navigation with a glass pill that glides to the chosen tab. */
export function GlassNav<T extends string>({ value, items, onChange, label, idPrefix }: { value: T; items: readonly { id: T; label: string; icon: ReactNode }[]; onChange: (v: T) => void; label: string; idPrefix: string }) {
  const reduce = useReducedMotion();
  const move = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = items[(i + step + items.length) % items.length];
    onChange(next.id);
    requestAnimationFrame(() => document.getElementById(`${idPrefix}-tab-${next.id}`)?.focus());
  };
  return <div className="gl-nav" role="tablist" aria-orientation="vertical" aria-label={label}>
    {items.map((it, i) => <button key={it.id} id={`${idPrefix}-tab-${it.id}`} type="button" role="tab" aria-selected={value === it.id} aria-controls={`${idPrefix}-panel`} tabIndex={value === it.id ? 0 : -1} onKeyDown={e => move(e, i)} onClick={() => onChange(it.id)}>
      {value === it.id && <motion.i className="gl-nav-pill" layoutId={`${idPrefix}-pill`} transition={reduce ? { duration: 0 } : GLASS_SPRING} aria-hidden="true" />}
      {it.icon}<span>{it.label}</span>
    </button>)}
  </div>;
}

/** A short status line with a coloured dot. Tones: ok, warn, err, ai. */
export function StatusDot({ tone, children, className = "" }: { tone?: "ok" | "warn" | "err" | "ai"; children?: ReactNode; className?: string }) {
  return <span className={`gl-status ${className}`} data-tone={tone}><i className="gl-dot" aria-hidden="true" />{children}</span>;
}

/** A small banner for connection trouble or other news, with an optional action. */
export function Banner({ tone = "warn", children, action }: { tone?: "ok" | "warn" | "err"; children: ReactNode; action?: ReactNode }) {
  return <div className="gl-banner" data-tone={tone} role={tone === "err" ? "alert" : "status"}><i className="gl-dot" aria-hidden="true" /><p>{children}</p>{action}</div>;
}

/** A hint shown on hover or keyboard focus, for detail that does not need its own paragraph. */
export function InfoTip({ text, label = "More about this", align }: { text: ReactNode; label?: string; align?: "end" }) {
  const id = useId();
  return <span className="gl-tip" data-align={align}><button type="button" aria-label={label} aria-describedby={id}><Info size={15} strokeWidth={1.6} /></button><span role="tooltip" id={id}>{text}</span></span>;
}
