"use client";
/**
 * FARSHORE Liquid Glass: optical glass surfaces on the vendored
 * liquid-glass.js engine (src/lib/glass/liquid-glass.js, MIT).
 *
 * A surface is three layers in one host element:
 *   .glass-optics  aria-hidden. The lens: `backdrop-filter: url(#lens)` that
 *                  bends the live scene behind the host (in Chromium). The
 *                  compositor keeps the crop aligned as the painting drifts.
 *   .glass-light   aria-hidden. Concentrates light from the refracted scene
 *                  through the edge, following its local colour.
 *   .glass-tint    aria-hidden. Colour, rim light and the moving specular.
 *   .glass-content The text and icons, never inside the lens, never bent.
 * Outside Chromium and until the lens map is decoded, the optics layer falls
 * back to a CSS blur (styles/liquid-glass.css).
 *
 * One ResizeObserver and one batched measure for every surface; lens maps are
 * cached by the engine and shared between surfaces of the same size; at most
 * LENS_BUDGET surfaces refract at once.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { useIsPresent } from "motion/react";
import { createGlass, createSpring, engine, reducedMotion, type Glass, type Spring } from "../../lib/glass/liquid-glass";
import { lensFor, lensRadius, LENS_BUDGET, PRESETS, STATE_REFRACTION, type GlassPreset, type GlassState, type GlassTier, type LensOptics } from "../../lib/glass/presets";
import { DEFAULT_GLASS_APPEARANCE, GLASS_APPEARANCE_KEY, type GlassAppearance } from "../../lib/glass/appearance";

export type { GlassPreset, GlassState, GlassTier } from "../../lib/glass/presets";

/* ------------------------------------------------------------------ tier */

let tier: GlassTier = "optical";
let appearance = DEFAULT_GLASS_APPEARANCE;

export function applyGlassAppearance(next: GlassAppearance, persist = false) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(next)) root.style.setProperty(`--glass-${key}`, String(value / 100));
  root.toggleAttribute("data-glass-unfrosted", next.frost === 0);
  const refractionChanged = next.refraction !== appearance.refraction;
  const enableLens = !!next.refraction !== !!appearance.refraction;
  appearance = next;
  if (refractionChanged) for (const surface of surfaces) {
    if (enableLens) {
      detach(surface);
      attach(surface);
    } else {
      for (const glass of surface.glasses) glass.update({ refraction: refractionAt(surface, surface.factor) });
    }
  }
  if (persist) {
    try { localStorage.setItem(GLASS_APPEARANCE_KEY, JSON.stringify(next)); } catch { /* The current session still uses the selected material. */ }
  }
}

/** Sets the device's glass tier (ArcadeApp, from the graphics and accessibility settings) and rebuilds every surface for it. */
export function setGlassTier(next: GlassTier) {
  if (typeof document !== "undefined") document.documentElement.dataset.glass = next;
  if (next === tier) return;
  tier = next;
  for (const s of surfaces) { detach(s); attach(s); }
  requestMeasure();
}

/**
 * Whether the painting behind the screens moves (drift, particles, the
 * Oracle's fire). A lens is redrawn every frame the scene behind it moves, and
 * a pane's lens is large: ~50 ms a frame for a dialog-sized one in Chromium,
 * where a button's is next to nothing. So controls always refract, and panes
 * refract only over a still scene: with Reduced motion, on Lite, or inside a
 * dialog, behind which the painting holds still (liquid-glass.css). Over a
 * moving scene a pane is GPU frost with its lit rim, and its controls are
 * still real lenses.
 */
let sceneMoving = false;
let playing = false;
export function setGlassScene(moving: boolean, inGame = false) {
  if (moving === sceneMoving && inGame === playing) return;
  sceneMoving = moving;
  playing = inGame;
  for (const s of surfaces) { detach(s); attach(s); }
}

/** What the glass is doing now, for the browser checks. */
export function glassReport() {
  const list = [...surfaces];
  return {
    tier, engine, surfaces: list.length, lenses: list.filter(s => s.glasses.length).length,
    moving: sceneMoving,
    hosts: list.map(s => ({ preset: s.preset, lens: s.glasses.length ? "lens" : s.panel && sceneMoving ? "frost (scene moves)" : "frost", w: s.w, h: s.h, r: s.r, filter: s.layer.style.backdropFilter || "", host: describe(s.host) })),
  };
}
const describe = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).filter(Boolean).slice(0, 3).join(".")}`;

/* -------------------------------------------------------------- surfaces */

type Surface = {
  host: HTMLElement;
  layer: HTMLElement;
  preset: GlassPreset;
  /** A pane (FROSTED, READABLE): it refracts only over a still scene, once it has come to rest. */
  panel: boolean;
  /** Leaving (its dialog is animating out): no lens again. */
  gone: boolean;
  settling: number;
  tune: Partial<LensOptics>;
  glasses: Glass[];
  spring: Spring | null;
  /** The state React gives it (disabled, success) and the pointer's (hover, pressed). */
  state: GlassState;
  pointer: "rest" | "hover" | "pressed";
  factor: number;
  w: number; h: number; r: number;
  off: (() => void) | null;
};

const surfaces = new Set<Surface>();
const LENS_BLEED = 8;
const LITE_LENS_BUDGET = 10;
let resizer: ResizeObserver | null = null;
let frame = 0;
const owners = new WeakMap<Element, Surface>();

const still = () => reducedMotion.matches || !!document.querySelector('[data-motion="reduced"]');
const lensCount = () => { let n = 0; for (const s of surfaces) if (s.glasses.length) n++; return n; };

/** The state the lens shows: React's, unless the pointer is on an enabled control. */
function shown(s: Surface): GlassState {
  if (s.state === "disabled" || s.state === "success") return s.state;
  return s.pointer === "rest" ? s.state : s.pointer;
}

/** Convex edges sample inward. Size limits the bend, even flush with the viewport. */
function refractionAt(s: Surface, factor: number) {
  const shortest = Math.min(s.w, s.h);
  const fullStrength = Math.min((s.tune.refraction ?? PRESETS[s.preset].refraction) / 0.64, shortest * 0.95);
  return Math.round(Math.min(fullStrength * appearance.refraction / 100 * factor, shortest) * 10) / 10;
}

/** The preset's lens for this tier and state, with the surface's own tuning (a bead, a pill, a well) on top. */
function lens(s: Surface, state = shown(s)): LensOptics {
  const base = lensFor(s.preset, tier, state, { width: s.w, height: s.h }, sceneMoving && !s.host.closest(".gl-scrim")), t = s.tune;
  // The scene light is sampled separately, so the lens never paints a white highlight.
  return { ...base, ...t, specular: 0, chroma: base.chroma === 0 ? 0 : t.chroma ?? base.chroma, refraction: refractionAt(s, STATE_REFRACTION[state]) };
}

/** Whether this surface may draw a real lens now (see setGlassScene). */
function lensAllowed(s: Surface) {
  if (s.gone || !appearance.refraction || tier === "solid" || engine !== "blink" || s.w < 1 || s.h < 1) return false;
  if ((playing && s.host.closest(".cn-app")) || s.host.closest(".fs-stage")) return false;
  if (tier === "frosted") return s.preset === "crystal" && s.w * s.h <= 26_000 && lensCount() < LITE_LENS_BUDGET;
  if (lensCount() >= LENS_BUDGET) return false;
  if (s.panel) return !!s.host.closest(".gs-glass-preview, .cn-demo-card") || (!sceneMoving && s.w * s.h < 260_000 && !s.host.closest(".do-panel, .lab-panel"));
  return true;
}

function attach(s: Surface) {
  measure(s);
  ensureLens(s);
}

function ensureLens(s: Surface) {
  if (s.glasses.length || s.settling || !lensAllowed(s)) return;
  // A pane waits until it has come to rest (a dialog springing in), then refracts: its lens is drawn once, not every frame of the spring.
  if (s.panel) { settle(s); return; }
  lensOn(s);
}

function settle(s: Surface) {
  cancelAnimationFrame(s.settling);
  let last = "", calm = 0, frames = 0;
  const look = () => {
    const r = s.host.getBoundingClientRect(), now = `${Math.round(r.left)}|${Math.round(r.top)}|${Math.round(r.width)}|${Math.round(r.height)}`;
    calm = now === last ? calm + 1 : 0;
    last = now;
    if (calm >= 3 || ++frames > 90) { s.settling = 0; measure(s); if (lensAllowed(s) && !s.glasses.length) lensOn(s); return; }
    s.settling = requestAnimationFrame(look);
  };
  s.settling = requestAnimationFrame(look);
}

function lensOn(s: Surface) {
  const o = lens(s);
  s.glasses = [createGlass(s.layer, { ...o, mode: "backdrop", clip: true, fallback: PRESETS[s.preset].fallback, x: LENS_BLEED, y: LENS_BLEED, width: s.w, height: s.h, radius: s.r })];
  s.host.dataset.lens = "";
  s.factor = STATE_REFRACTION[shown(s)];
  // Refraction is a cheap attribute on the existing filter (no new lens map): it can follow a spring every frame.
  s.spring = createSpring(s.factor, v => { s.factor = v; const refraction = refractionAt(s, v); for (const g of s.glasses) g.update({ refraction }); }, { stiffness: 380, damping: 22 });
}

function detach(s: Surface) {
  cancelAnimationFrame(s.settling);
  s.settling = 0;
  s.spring?.stop();
  s.spring = null;
  for (const g of s.glasses) g.destroy();
  s.glasses = [];
  delete s.host.dataset.lens;
}

/** Reads one surface's box (no writes in between, when called for a batch). */
function read(s: Surface) {
  const w = s.host.offsetWidth, h = s.host.offsetHeight;
  return { w, h, r: lensRadius(getComputedStyle(s.host).borderTopLeftRadius, w, h) };
}

function write(s: Surface, m: ReturnType<typeof read>) {
  if (m.w === s.w && m.h === s.h && m.r === s.r) return;
  Object.assign(s, m);
  s.host.style.setProperty("--lg-r", `${m.r}px`);
  const band = s.panel && PRESETS[s.preset].band;
  if (band) s.host.style.setProperty("--lg-band", `${Math.min(band, Math.min(m.w, m.h) * 0.3)}px`);
  if (!s.glasses.length) return;
  for (const g of s.glasses) g.update({ width: s.w, height: s.h, radius: s.r, bezel: lens(s).bezel, refraction: refractionAt(s, s.factor) });
}

function measure(s: Surface) { write(s, read(s)); }

function measureAll() {
  frame = 0;
  const list = [...surfaces], seen = list.map(read);
  list.forEach((s, i) => write(s, seen[i]));
  list.forEach(ensureLens);
}

function requestMeasure() {
  if (!frame && typeof requestAnimationFrame === "function") frame = requestAnimationFrame(measureAll);
}

/** Pointer and keyboard: stronger bend on hover and focus, compression on press, a specular that follows the pointer. */
function listen(s: Surface) {
  const h = s.host;
  let raf = 0, mx = 50, my = 0;
  const go = (pointer: Surface["pointer"]) => {
    const chroma = s.glasses.length ? lens(s).chroma : 0;
    s.pointer = pointer;
    if (!s.glasses.length) return;
    // Over a moving scene, colour splits only on the control under the pointer (presets.ts lensFor).
    const next = lens(s).chroma;
    if (next !== chroma) for (const g of s.glasses) g.update({ chroma: next });
    s.spring?.set(STATE_REFRACTION[shown(s)], { immediate: still() });
  };
  const enter = () => go("hover");
  const leave = () => go(h.matches(":focus-visible") ? "hover" : "rest");
  const down = (e: PointerEvent) => { if (e.button === 0) go("pressed"); };
  const up = () => go(h.matches(":hover") ? "hover" : "rest");
  const move = (e: PointerEvent) => {
    const r = h.getBoundingClientRect();
    mx = ((e.clientX - r.left) / r.width) * 100;
    my = ((e.clientY - r.top) / r.height) * 100;
    if (!raf && !still()) raf = requestAnimationFrame(() => { raf = 0; h.style.setProperty("--lg-mx", `${mx.toFixed(1)}%`); h.style.setProperty("--lg-my", `${my.toFixed(1)}%`); });
  };
  const focus = () => { if (h.matches(":focus-visible")) go("hover"); };
  const blur = () => go(h.matches(":hover") ? "hover" : "rest");
  const events: [string, EventListener][] = [["pointerenter", enter], ["pointerleave", leave], ["pointerdown", down as EventListener], ["pointerup", up], ["pointercancel", up], ["pointermove", move as EventListener], ["focus", focus], ["blur", blur]];
  for (const [name, fn] of events) h.addEventListener(name, fn);
  return () => { cancelAnimationFrame(raf); for (const [name, fn] of events) h.removeEventListener(name, fn); };
}

function register(host: HTMLElement, layer: HTMLElement, preset: GlassPreset, tune: Partial<LensOptics>, interactive: boolean): Surface {
  if (!host.dataset.lg) host.dataset.lg = preset;
  const spec = PRESETS[preset], panel = !!spec.band && !tune.bezel;
  const s: Surface = { host, layer, preset, panel, gone: false, settling: 0, tune, glasses: [], spring: null, state: "rest", pointer: "rest", factor: 1, w: 0, h: 0, r: 0, off: null };
  host.style.setProperty("--lg-bleed", `${LENS_BLEED}px`);
  surfaces.add(s);
  owners.set(host, s);
  attach(s);
  if (interactive) s.off = listen(s);
  resizer ??= new ResizeObserver(entries => {
    const list = entries.map(e => owners.get(e.target)).filter((x): x is Surface => !!x), seen = list.map(read);
    list.forEach((x, i) => write(x, seen[i]));
    list.forEach(ensureLens);
  });
  resizer.observe(host);
  if (surfaces.size === 1) addEventListener("resize", requestMeasure);
  // Entrances spring the surface into place: measure its room again once it has landed.
  window.setTimeout(requestMeasure, 520);
  return s;
}

function unregister(s: Surface) {
  s.off?.();
  detach(s);
  resizer?.unobserve(s.host);
  owners.delete(s.host);
  surfaces.delete(s);
  if (!surfaces.size) removeEventListener("resize", requestMeasure);
  else requestMeasure();
}

function setState(s: Surface, state: GlassState) {
  if (s.state === state) return;
  const chroma = lens(s).chroma;
  s.state = state;
  if (!s.glasses.length) return;
  const next = lens(s);
  // Chroma (and so the filter's shape) changes only when a control is disabled or enabled again.
  if (next.chroma !== chroma) for (const g of s.glasses) g.update({ chroma: next.chroma });
  s.spring?.set(STATE_REFRACTION[shown(s)], { immediate: still() || state === "disabled" });
}

/* ------------------------------------------------------------ components */

const INTERACTIVE = "button, a[href], summary, label, [role='button'], [role='tab'], [role='radio'], [role='switch'], [role='option']";

/**
 * The optics and tint layers of a glass surface. Put it first inside the host
 * (any element with data-lg and a border-radius); the host's own children are
 * its content. Pointer states follow automatically on interactive hosts.
 * Panes (FROSTED, READABLE) also get a frosted centre inside their clear rim.
 */
export function GlassLayers({ preset = "crystal", state = "rest", tune }: { preset?: GlassPreset; state?: GlassState; tune?: Partial<LensOptics> }) {
  const layer = useRef<HTMLSpanElement>(null), surface = useRef<Surface | null>(null);
  const key = tune ? JSON.stringify(tune) : "";
  const panel = !!PRESETS[preset].band && !tune?.bezel;
  useLayoutEffect(() => {
    const el = layer.current, host = el?.parentElement?.parentElement;
    if (!el || !host) return;
    const s = register(host, el, preset, key ? JSON.parse(key) : {}, host.matches(INTERACTIVE));
    surface.current = s;
    return () => { unregister(s); surface.current = null; };
  }, [preset, key]);
  useEffect(() => { if (surface.current) setState(surface.current, state); }, [state, preset, key]);
  // A dialog animating out drops its lens at once and leaves as frost: no lens is redrawn every frame of an exit.
  const present = useIsPresent();
  useEffect(() => { const s = surface.current; if (!present && s) { s.gone = true; detach(s); } }, [present]);
  return <>
    <span className="glass-backdrop" aria-hidden="true">
      <span ref={layer} className="glass-optics" />
      <span className="glass-light" />
      {panel && <span className="glass-frost" />}
    </span>
    <span className="glass-tint" aria-hidden="true" />
  </>;
}

type SurfaceTag = "div" | "section" | "aside" | "header" | "nav" | "form" | "article" | "footer";

/** A glass panel: optics, tint, content. FROSTED by default; READABLE for charts and HUDs. */
export function LiquidGlassSurface({ as: Tag = "div", preset = "frosted", tint, state, tune, className = "", children, ref, ...rest }: HTMLAttributes<HTMLElement> & {
  as?: SurfaceTag;
  preset?: GlassPreset;
  /** The colour of the glass: clear, smoked, champagne (styles/liquid-glass.css). */
  tint?: "clear" | "smoked" | "champagne";
  state?: GlassState;
  tune?: Partial<LensOptics>;
  ref?: Ref<HTMLElement>;
}) {
  return <Tag ref={ref as Ref<never>} data-lg={preset} data-tint={tint} className={`lg ${className}`} {...rest}>
    <GlassLayers preset={preset} state={state} tune={tune} />
    <div className="glass-content">{children}</div>
  </Tag>;
}

export type GlassButtonVariant = "primary" | "secondary" | "smoked";
const AMBER: Partial<LensOptics> = { refraction: 30, bezel: 0.76, chroma: 0.12 };

/**
 * A real glass button. primary: champagne-tinted glass, the one action that
 * matters on the screen. secondary: clear glass. smoked: darker glass over
 * bright art. Hover bends more and the specular follows the pointer; a press
 * compresses it; disabled flattens the lens.
 */
export function GlassButton({ variant = "secondary", size = "md", state, tune, className = "", children, type = "button", ref, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: GlassButtonVariant;
  size?: "sm" | "md" | "lg" | "icon";
  /** success: the answer was right, and the glass turns gold and bends harder. */
  state?: GlassState;
  tune?: Partial<LensOptics>;
  ref?: Ref<HTMLButtonElement>;
}) {
  return <button ref={ref} type={type} className={`lg lg-btn ${className}`} data-lg="crystal" data-tint={variant === "primary" ? "champagne" : variant === "smoked" ? "smoked" : "clear"} data-size={size} {...rest}>
    <GlassLayers preset="crystal" state={state === "success" ? "success" : rest.disabled ? "disabled" : state ?? "rest"} tune={tune ?? (variant === "primary" ? AMBER : undefined)} />
    <span className="glass-content">{children}</span>
  </button>;
}

/** A link that looks and answers like a GlassButton (it goes somewhere rather than doing something). */
export function GlassLink({ variant = "secondary", size = "md", className = "", children, ref, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: GlassButtonVariant;
  size?: "sm" | "md" | "lg" | "icon";
  ref?: Ref<HTMLAnchorElement>;
}) {
  return <a ref={ref} className={`lg lg-btn ${className}`} data-lg="crystal" data-tint={variant === "primary" ? "champagne" : variant === "smoked" ? "smoked" : "clear"} data-size={size} {...rest}>
    <GlassLayers preset="crystal" tune={variant === "primary" ? AMBER : undefined} />
    <span className="glass-content">{children}</span>
  </a>;
}

/** A text field in a recessed glass well: the lens bends only its rim, the text stays crisp. */
export function GlassInput({ label, error, hint, children, className = "" }: { label: ReactNode; error?: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={`lg-field ${className}`}>
    <span className="lg-field-label">{label}</span>
    <span className="lg lg-well" data-lg="readable" data-invalid={error ? "" : undefined}>
      <GlassLayers preset="readable" tune={WELL} />
      {children}
    </span>
    {error ? <span className="lg-field-error" role="alert">{error}</span> : hint ? <span className="lg-field-hint">{hint}</span> : null}
  </label>;
}
/** A menu button over a paused game (pause, results): a wide, shallow dome, so a row of them reads as one set of glass plates. */
export const MENU_GLASS: Partial<LensOptics> = { refraction: 12, bezel: 0.5, chroma: 0.16, specular: 0.55 };
/** A HUD control over live play (pause, fullscreen): a small, shallow bead; colour splits only under the pointer. */
export const HUD_GLASS: Partial<LensOptics> = { refraction: 8, bezel: 0.7, curvature: 3, chroma: 0.14, specular: 0.6 };
/** A recessed well: a shallow rim, no frost, so typed text stays crisp. Also the Oracle's composer. */
export const WELL: Partial<LensOptics> = { refraction: 16, bezel: 0.65, curvature: 2, blur: 0, specular: 0.15 };
/** A speech bubble: a gentle lens, so the words on it never seem to swim. */
export const BUBBLE: Partial<LensOptics> = { refraction: 17, bezel: 0.6, curvature: 2, chroma: 0.12, specular: 0.45 };

/**
 * A floating glass toolbar. A small glass lens glides under whichever of its
 * buttons is hovered or focused, the way a drop of water rolls along a pane.
 */
export function GlassNavbar({ label, children, className = "", role = "toolbar" }: { label: string; children: ReactNode; className?: string; role?: "toolbar" | "navigation" }) {
  const root = useRef<HTMLElement>(null), lensEl = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bar = root.current, drop = lensEl.current;
    if (!bar || !drop) return;
    let raf = 0;
    const to = (target: Element | null) => {
      const button = target?.closest?.("button, a[href]");
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!button || !bar.contains(button)) { drop.style.setProperty("--lg-fade", "0"); return; }
        const b = button.getBoundingClientRect(), r = bar.getBoundingClientRect();
        drop.style.width = `${b.width}px`;
        drop.style.height = `${b.height}px`;
        drop.style.transform = `translate(${b.left - r.left}px, ${b.top - r.top}px)`;
        drop.style.setProperty("--lg-fade", "1");
      });
    };
    const over = (e: Event) => to(e.target as Element);
    const out = () => to(bar.querySelector(":focus-visible"));
    const gone = (e: FocusEvent) => { if (!bar.contains(e.relatedTarget as Node | null)) to(bar.matches(":hover") ? bar.querySelector(":hover") : null); };
    bar.addEventListener("pointerover", over);
    bar.addEventListener("pointerleave", out);
    bar.addEventListener("focusin", over);
    bar.addEventListener("focusout", gone);
    return () => { cancelAnimationFrame(raf); bar.removeEventListener("pointerover", over); bar.removeEventListener("pointerleave", out); bar.removeEventListener("focusin", over); bar.removeEventListener("focusout", gone); };
  }, []);
  return <nav ref={root} className={`lg lg-navbar ${className}`} data-lg="crystal" data-tint="clear" role={role === "toolbar" ? "toolbar" : undefined} aria-label={label}>
    <GlassLayers preset="crystal" tune={BAR} />
    <span ref={lensEl} className="lg lg-drop" data-lg="crystal" data-lg-fade="" aria-hidden="true"><GlassLayers preset="crystal" tune={DROP} /></span>
    {children}
  </nav>;
}
const BAR: Partial<LensOptics> = { refraction: 24, bezel: 0.8, chroma: 0.1, specular: 0.45 };
const DROP: Partial<LensOptics> = { refraction: 14, bezel: 0.9, curvature: 3, chroma: 0.2, specular: 0.7 };

/** A liquid switch: the thumb is a glass bead that magnifies the track under it, and stretches while pressed. */
export function GlassToggle({ on, onChange, label, disabled }: { on: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="lg-switch" disabled={disabled} onClick={onChange}>
    <span className="lg-switch-fill" aria-hidden="true" />
    <span className="lg lg-bead" data-lg="crystal" aria-hidden="true"><GlassLayers preset="crystal" tune={BEAD} state={disabled ? "disabled" : "rest"} /></span>
  </button>;
}
const BEAD: Partial<LensOptics> = { refraction: 10, bezel: 0.9, curvature: 3, chroma: 0.2, specular: 0.7, specularWidth: 1.5 };

/** A range whose thumb is a physical glass bead over the gold track (0 to 1, shown as a percentage). */
export function GlassSlider({ value, onChange, label, step = 0.01, disabled }: { value: number; onChange: (v: number) => void; label: string; step?: number; disabled?: boolean }) {
  return <span className="lg-slider" style={{ "--v": value } as CSSProperties} data-disabled={disabled ? "" : undefined}>
    <span className="lg-slider-track" aria-hidden="true"><i /></span>
    <span className="lg lg-bead" data-lg="crystal" aria-hidden="true"><GlassLayers preset="crystal" tune={SLIDER} state={disabled ? "disabled" : "rest"} /></span>
    <input type="range" min={0} max={1} step={step} value={value} disabled={disabled} aria-label={label} aria-valuetext={`${Math.round(value * 100)}%`} onChange={e => onChange(Number(e.target.value))} />
  </span>;
}
const SLIDER: Partial<LensOptics> = { refraction: 8, bezel: 0.95, curvature: 3, chroma: 0.15, specular: 0.7, specularWidth: 1.5 };

/** One choice from a few, with a glass lens that glides to the chosen one (a radio group, arrow keys move it). */
export function GlassTabs<T extends string>({ value, options, onChange, label, className = "" }: { value: T; options: readonly { id: T; label: ReactNode }[]; onChange: (v: T) => void; label: string; className?: string }) {
  const index = Math.max(0, options.findIndex(o => o.id === value));
  const move = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(index + step + options.length) % options.length], group = e.currentTarget.parentElement;
    onChange(next.id);
    requestAnimationFrame(() => group?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus());
  };
  return <div className={`lg-seg ${className}`} role="radiogroup" aria-label={label} style={{ "--n": options.length, "--i": index } as CSSProperties}>
    <span className="lg lg-seg-pill" data-lg="crystal" data-tint="champagne" aria-hidden="true"><GlassLayers preset="crystal" tune={PILL} /></span>
    {options.map(o => <button key={o.id} type="button" role="radio" data-id={o.id} aria-checked={o.id === value} tabIndex={o.id === value ? 0 : -1} onKeyDown={move} onClick={() => onChange(o.id)}>{o.label}</button>)}
  </div>;
}
const PILL: Partial<LensOptics> = { refraction: 6, bezel: 0.4, chroma: 0.1, specular: 0.5 };

/** A hint on hover or keyboard focus, on a small pane of readable glass. */
export function GlassTooltip({ text, label = "More about this", align, icon }: { text: ReactNode; label?: string; align?: "end"; icon: ReactNode }) {
  const id = useId(), [open, setOpen] = useState(false), closing = useRef(0);
  // The lens exists only while the hint shows (and for its fade out): a page of hidden hints holds no lenses.
  const show = () => { window.clearTimeout(closing.current); setOpen(true); };
  const hide = (e: { currentTarget: HTMLElement }) => {
    const tip = e.currentTarget;
    window.clearTimeout(closing.current);
    closing.current = window.setTimeout(() => { if (!tip.matches(":hover, :focus-within")) setOpen(false); }, 320);
  };
  useEffect(() => () => window.clearTimeout(closing.current), []);
  return <span className="gl-tip" data-align={align} onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide}>
    <button type="button" aria-label={label} aria-describedby={id}>{icon}</button>
    <span role="tooltip" id={id} className="lg lg-tip" data-open={open || undefined} data-lg="readable" data-lg-fade="">{open && <GlassLayers preset="readable" tune={TIP} />}<span className="glass-content">{text}</span></span>
  </span>;
}
const TIP: Partial<LensOptics> = { refraction: 10, bezel: 0.25, blur: 10 };
