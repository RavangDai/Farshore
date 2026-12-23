"use client";
/**
 * FARSHORE glass components: the shared pieces every redesigned screen is
 * built from, styled by src/styles/glass.css and src/styles/liquid-glass.css.
 * The optical material itself (lens, tint, content) is in ./liquid.tsx; these
 * keep their old names so every screen gets it. They carry no game logic.
 */
import { Info, X } from "lucide-react";
import { AnimatePresence, MotionConfigContext, motion } from "motion/react";
import { useContext, useEffect, useId, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useSystemReducedMotion } from "../use-system-reduced-motion";
import { GlassLayers, GlassSlider, GlassTabs, GlassToggle, GlassTooltip } from "./liquid";

export { GlassButton, GlassInput, GlassLayers, GlassNavbar, GlassSlider, GlassTabs, GlassToggle, GlassTooltip, LiquidGlassSurface } from "./liquid";

/** The one spring every glass dialog and indicator uses. */
export const GLASS_SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 } as const;
/** A glass surface fades in and out on its layers (--lg-fade), not on its own opacity. */
export const FADED = { "--lg-fade": 0 } as unknown as { opacity: number };
export const SHOWN = { "--lg-fade": 1 } as unknown as { opacity: number };

const FOCUSABLE = "button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";
// Motion interpolates both ends in the same colour format. DIM_SCRIM is --fs-glass-dim (styles/glass.css).
const CLEAR_SCRIM = "rgba(3, 5, 8, 0)";
const DIM_SCRIM = "rgba(3, 5, 8, 0.14)";

function useStillGlass() {
  const { skipAnimations } = useContext(MotionConfigContext);
  const system = useSystemReducedMotion();
  return !!skipAnimations || system;
}

/** Keeps Tab inside `root` while `active`, closes on Escape, and gives focus back on close. */
export function useFocusTrap(root: RefObject<HTMLElement | null>, active: boolean, onEscape: () => void, initial?: string, returnFocus?: RefObject<HTMLElement | null>) {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const opener = returnFocus?.current ?? (document.activeElement as HTMLElement | null);
    const items = () => Array.from(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(el => !el.hasAttribute("disabled") && el.getClientRects().length > 0);
    const id = requestAnimationFrame(() => {
      const first = initial ? root.current?.querySelector<HTMLElement>(initial) : null;
      (first ?? items()[0] ?? root.current)?.focus({ preventScroll: true });
    });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (e.target instanceof Element && e.target.closest("[data-key-capture='true']")) return;
        e.preventDefault(); e.stopPropagation(); escape.current(); return;
      }
      if (e.key !== "Tab") return;
      const list = items(), first = list[0], last = list[list.length - 1];
      if (!first) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { cancelAnimationFrame(id); document.removeEventListener("keydown", key, true); opener?.focus?.({ preventScroll: true }); };
  }, [active, root, initial, returnFocus]);
}

/**
 * A centred, floating window of FROSTED glass: its rim bends the scene
 * behind it, its centre is a calm frosted field for text. Springs in from
 * slightly below and a little small, traps focus, and closes on Escape or a
 * click on the scrim. It fades through --lg-fade on its layers, never its
 * own opacity (that would cut its glass off from the scene mid-fade).
 * `width` is its widest size.
 */
export function GlassDialog({ open, onClose, title, label, width = 560, children, description, footer, className = "", headExtra, initialFocus, returnFocus, showTitle = true }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** The accessible name when the title is not plain text. */
  label?: string;
  width?: number;
  children?: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  className?: string;
  headExtra?: ReactNode;
  initialFocus?: string;
  returnFocus?: RefObject<HTMLElement | null>;
  showTitle?: boolean;
}) {
  const panel = useRef<HTMLElement>(null), reduce = useStillGlass(), titleId = useId(), descriptionId = useId();
  useFocusTrap(panel, open, onClose, initialFocus, returnFocus);
  const Scrim = reduce ? "div" : motion.div;
  const Panel = reduce ? "section" : motion.section;
  const scrimMotion = reduce ? {} : { initial: { backgroundColor: CLEAR_SCRIM }, animate: { backgroundColor: DIM_SCRIM }, exit: { backgroundColor: CLEAR_SCRIM }, transition: { duration: 0.28 } };
  const panelMotion = reduce ? {} : { initial: { ...FADED, y: 22, scale: 0.955 }, animate: { ...SHOWN, y: 0, scale: 1 }, exit: { ...FADED, y: 10, scale: 0.975, transition: { duration: 0.18 } }, transition: { ...GLASS_SPRING, "--lg-fade": { duration: 0.24, ease: "easeOut" as const } } };
  return <AnimatePresence>{open && <Scrim key="scrim" className="gl-scrim" data-skin="cinema" {...scrimMotion} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <Panel ref={panel} className={`gl gl-dialog ${className}`} data-lg="frosted" data-lg-fade="" style={{ "--gl-w": `${width}px` } as CSSProperties} role="dialog" aria-modal="true" aria-labelledby={label ? undefined : titleId} aria-describedby={description ? descriptionId : undefined} aria-label={label} tabIndex={-1} {...panelMotion}>
      <GlassLayers preset="frosted" />
      {showTitle && <header className="gl-dialog-head"><h2 id={titleId}>{title}</h2>{headExtra}<button type="button" className="gl-icon" onClick={onClose} aria-label="Close"><X size={22} strokeWidth={1.5} /></button></header>}
      {description && <p id={descriptionId} className="gl-dialog-description">{description}</p>}
      {children}
      {footer && <footer className="gl-dialog-foot">{footer}</footer>}
    </Panel>
  </Scrim>}</AnimatePresence>;
}

/** An accessible on/off switch: a liquid switch whose thumb is a glass bead (liquid.tsx GlassToggle). */
export const Switch = GlassToggle;

/** A gold-filled range from 0 to 1, shown as a percentage, with a glass bead for a thumb (liquid.tsx GlassSlider). */
export const Range = GlassSlider;

/** One choice from a few, with a glass lens that glides to the chosen one (liquid.tsx GlassTabs). */
export const Segmented = GlassTabs;

/** Vertical tab navigation with a glass pill that glides to the chosen tab. */
export function GlassNav<T extends string>({ value, items, onChange, label, idPrefix }: { value: T; items: readonly { id: T; label: string; icon: ReactNode }[]; onChange: (v: T) => void; label: string; idPrefix: string }) {
  const reduce = useStillGlass();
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
      {value === it.id && (reduce
        ? <span className="gl-nav-pill" data-lg="crystal" data-tint="champagne" aria-hidden="true"><GlassLayers preset="crystal" tune={NAV_PILL} /></span>
        : <motion.span className="gl-nav-pill" data-lg="crystal" data-tint="champagne" layoutId={`${idPrefix}-pill`} transition={GLASS_SPRING} aria-hidden="true"><GlassLayers preset="crystal" tune={NAV_PILL} /></motion.span>)}
      {it.icon}<span>{it.label}</span>
    </button>)}
  </div>;
}

const NAV_PILL = { refraction: 9, bezel: 0.45, chroma: 0.14, specular: 0.55 };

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
  return <GlassTooltip text={text} label={label} align={align} icon={<Info size={15} strokeWidth={1.6} />} />;
}
