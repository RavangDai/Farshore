"use client";

import { memo, useEffect, useId, useState, useSyncExternalStore, type CSSProperties } from "react";
import { AnimatePresence } from "motion/react";
import { useSystemReducedMotion } from "../use-system-reduced-motion";
import { Gamepad2, Mouse } from "lucide-react";
import { keysFor } from "../../systems/input/bindings";
import { hudSound, useHudPreferences, type HudPreferences } from "../../systems/input/hud-preferences";
import type { InputManager } from "../../systems/input/manager";
import { profiles, systemAction, type Action, type Control, type ProfileId } from "../../systems/input/profiles";
import { useBindings } from "../../systems/input/use-input";
import { Keycap } from "./keycap";
import { ControllerGlyph } from "./controller-glyph";
import { ContextualActionPrompt, type HudSignal } from "./contextual-action-prompt";
import { LiquidGlassSurface } from "../glass/liquid";

export type { HudSignal };
const wasd = ["KeyW", "KeyA", "KeyS", "KeyD"];
const arrows = ["ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"];
const defaultDevice = () => "keyboard" as const;
const defaultLayout = () => emptyLayout;
const emptyLayout = new Map<string, string>();
const noPad = () => "";
// Keep the puzzle boards, the right-hand cliff and the archery controls clear.
const leftSafeArea = new Set<ProfileId>(["sirens", "scylla", "blind-cave"]);
const touchFold = new Set<ProfileId>(["cyclops", "circe", "sirens", "scylla", "calypso", "bow"]);
const touchPortrait = "(max-width: 760px) and (orientation: portrait) and (pointer: coarse)";
const narrowTouch = () => window.matchMedia(touchPortrait).matches;
const desktopSnapshot = () => false;
function watchTouchViewport(listener: () => void) {
  const media = window.matchMedia(touchPortrait);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

export function hudVisualStyle(prefs: HudPreferences, reduced: boolean): CSSProperties {
  return {
    "--fh-scale": prefs.scale / 100,
    "--fh-highlight": prefs.highlight / 100,
    "--fh-opacity": prefs.opacity / 100,
    "--fh-motion": reduced ? 0 : prefs.animation / 100,
  } as CSSProperties;
}

function KeyboardLayout({ codes, controls, input, action }: {
  codes: string[]; controls: Map<string, Control>; input: InputManager; action?: Action;
}) {
  const vertical = !controls.has(codes[1]) && !controls.has(codes[3]);
  return <div className="fh-key-layout" data-vertical={vertical || undefined} role="group" aria-label={codes === wasd ? "WASD position keys" : "Arrow keys"}>
    {codes.map(code => {
      const control = controls.get(code);
      return control
        ? <Keycap key={code} input={input} code={code} actionLabel={control.label} recommended={control.action === action} />
        : <span key={code} aria-hidden="true" />;
    })}
  </div>;
}

export function ControlsOrnament() {
  return <svg className="fh-ornament" width="41" height="13" viewBox="0 0 41 13" aria-hidden="true" fill="none">
    {/* A Wayglass star between two lines of rope (Farshore's ornament, not a Greek key). */}
    <path d="M1 6.5h11.5M28.5 6.5H40M20.5 1l1.4 4.1 4.1 1.4-4.1 1.4-1.4 4.1-1.4-4.1-4.1-1.4 4.1-1.4z" stroke="currentColor" strokeWidth=".9" strokeLinejoin="round" strokeLinecap="round" />
    <circle cx="14" cy="6.5" r=".9" fill="currentColor" /><circle cx="27" cy="6.5" r=".9" fill="currentColor" />
  </svg>;
}

function ControlMark({ shape }: { shape: "pin" | "fold" | "unfold" }) {
  return <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    {shape === "pin" ? <>
      <path d="M9 2.75 13.5 7 9 11.25 4.5 7 9 2.75Z" stroke="currentColor" strokeLinejoin="round" />
      <path d="M9 11.25v4M7.6 7h2.8" stroke="currentColor" strokeLinecap="round" />
    </> : <path d={shape === "fold" ? "M4.5 6.5 9 10l4.5-3.5M6.5 13h5" : "M4.5 9.5 9 6l4.5 3.5M6.5 13h5"}
      stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />}
  </svg>;
}

function Mechanics({ input, action, activeMove }: { input: InputManager; action?: Action; activeMove?: Action }) {
  const controls = profiles[input.profile].controls;
  const bindings = useBindings();
  const prefs = useHudPreferences();
  const device = useSyncExternalStore(input.subscribe, input.getDevice, defaultDevice);
  // The snapshots change only when a device or keyboard layout changes.
  useSyncExternalStore(input.subscribe, input.getLayout, defaultLayout);
  useSyncExternalStore(input.subscribe, input.getPadName, noPad);
  const pad = device === "gamepad";
  const profile = profiles[input.profile];
  const layoutKeys = new Map<string, Control>();
  const group = input.profile !== "sirens";
  const mapped = controls.map(control => ({ control, keys: keysFor(input.profile, control, bindings) }));
  for (const { control, keys } of mapped) {
    if (group && !systemAction(control.action)) {
      for (const key of keys) if (wasd.includes(key) || arrows.includes(key)) layoutKeys.set(key, control);
    }
  }
  const hasWasd = wasd.some(key => layoutKeys.has(key));
  const hasArrows = arrows.some(key => layoutKeys.has(key));
  const movementLabel = input.profile === "cyclops" ? "Shift lane · Leap · Slide" : input.profile === "bow" ? "Aim"
    : input.profile === "circe" ? "Choose column · Rotate" : input.profile === "aeolus" ? "Helm"
      : input.profile === "scylla" ? "Shield" : input.profile === "calypso" ? "Hop" : "Move";
  return <div className="fh-mechanics" data-clusters={!pad && (hasWasd || hasArrows) || undefined}
    data-pad={pad || undefined} data-rhythm={input.profile === "sirens" || undefined}>
    {!pad && (hasWasd || hasArrows) && <div className="fh-movement">
      <div className="fh-clusters">
        {hasWasd && <KeyboardLayout codes={wasd} controls={layoutKeys} input={input} action={action} />}
        {hasWasd && hasArrows && <span className="fh-alternate" aria-hidden="true">or</span>}
        {hasArrows && <KeyboardLayout codes={arrows} controls={layoutKeys} input={input} action={action} />}
      </div>
      <span className="fh-caption">{activeMove === "slide" ? "Sliding" : activeMove === "jump" ? "Airborne" : movementLabel}</span>
    </div>}
    <div className="fh-actions">
      {mapped.map(({ control, keys }) => {
        if (control.action === "toggleControls" || control.action === "fullscreen") return null;
        const rhythm = input.profile === "sirens" && control.action.startsWith("note");
        const items = pad
          ? control.pad && <ControllerGlyph style={prefs.glyphs} input={input} button={control.pad} recommended={control.action === action} />
          : keys.filter(key => !layoutKeys.has(key)).map((code, index) =>
            <Keycap key={code} input={input} code={code} actionLabel={control.label} recommended={control.action === action} small={rhythm && index > 0} />);
        if (!items || Array.isArray(items) && !items.length) return null;
        return <div className="fh-action" key={control.action} data-essential={control.essential || undefined}
          data-action={control.action} data-rhythm-key={rhythm || undefined}
          data-executing={control.action === activeMove || undefined}>
          <div className="fh-action-keys">{items}</div>
          <span className="fh-caption">{control.action === "pause" ? "Pause" : control.action === "draw" ? "Draw / release"
            : control.action === "steady" ? "Fine aim" : control.label}</span>
        </div>;
      })}
    </div>
    {!pad && profile.pointer && <div className="fh-pointer"><Mouse size={13} aria-hidden="true" />{profile.pointer.label}</div>}
  </div>;
}

export const CinematicControlsHUD = memo(function CinematicControlsHUD({ input, active, signal, still }: {
  input: InputManager; active: boolean; signal?: HudSignal | null; still: boolean;
}) {
  const prefs = useHudPreferences();
  const bindings = useBindings();
  const profile = profiles[input.profile];
  const device = useSyncExternalStore(input.subscribe, input.getDevice, defaultDevice);
  useSyncExternalStore(input.subscribe, input.getPadName, noPad);
  useSyncExternalStore(input.subscribe, input.getLayout, defaultLayout);
  const [override, setOverride] = useState<"expanded" | "compact" | null>(null);
  const [elapsed, setElapsed] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [newMechanic, setNewMechanic] = useState<string | null>(null);
  const [seen] = useState(() => new Set<string>());
  const panel = useId();
  const bodyId = `${panel}-body`;
  const heading = `${panel}-heading`;
  const prompt = active && prefs.prompts ? signal : null;
  const promptId = prompt?.id;
  const mechanic = prompt?.mechanic ?? promptId;
  const priority = prompt?.priority;
  const automatic = prefs.visibility === "expanded" && prefs.minimize;
  const reduced = useSystemReducedMotion();
  const narrow = useSyncExternalStore(watchTouchViewport, narrowTouch, desktopSnapshot);
  const auto = prefs.position === "auto";
  const touchTab = narrow && auto && automatic && touchFold.has(input.profile) && device !== "gamepad";

  useEffect(() => {
    if (!active || !automatic || elapsed || pinned || touchTab) return;
    const timer = window.setTimeout(() => { setElapsed(true); hudSound("close"); }, 10000);
    return () => window.clearTimeout(timer);
  }, [active, automatic, elapsed, pinned, touchTab]);

  useEffect(() => {
    if (!mechanic || seen.has(mechanic) || priority === 3 || priority === 4) return;
    seen.add(mechanic);
    if (priority === 1 || priority === 2) hudSound("click");
    if (priority === 2 && automatic) {
      setNewMechanic(mechanic);
      const timer = window.setTimeout(() => setNewMechanic(null), 3600);
      return () => { window.clearTimeout(timer); setNewMechanic(null); };
    }
  }, [mechanic, priority, automatic, seen]);

  useEffect(() => {
    setOverride(null);
    if (prefs.visibility === "hidden" || prefs.visibility === "contextual") setPinned(false);
  }, [prefs.visibility]);
  const mode = pinned ? "expanded" : override ?? (touchTab ? "contextual" : newMechanic ? "expanded" : automatic && elapsed ? "compact" : prefs.visibility);
  const expanded = mode === "expanded";
  function toggle() {
    if (expanded) setPinned(false);
    setOverride(expanded ? "compact" : "expanded");
    hudSound(expanded ? "close" : "open");
  }
  useEffect(() => {
    input.toggleControls = toggle;
    return () => { input.toggleControls = undefined; };
  });

  const isPad = device === "gamepad";
  const promptKeys = prompt?.actions?.map(action => {
    const control = profile.controls.find(item => item.action === action);
    if (!control) return null;
    if (isPad) return control.pad ? <ControllerGlyph key={action} button={control.pad} style={prefs.glyphs} input={input} recommended /> : null;
    const code = keysFor(input.profile, control, bindings)[0];
    return code ? <Keycap key={action} code={code} input={input} recommended /> : null;
  });
  const style = hudVisualStyle(prefs, still || !!reduced);
  const hidden = !active || mode === "hidden";
  if (hidden) return null;
  const contextual = mode === "contextual";
  return <div className="fh-dock" data-side={auto ? leftSafeArea.has(input.profile) ? "left" : "right" : prefs.position}
    data-mode={mode} data-auto={auto || undefined} data-profile={input.profile} data-tone={profile.tone} style={style}>
    <LiquidGlassSurface as="section" preset="frosted" className="fh-panel fh-material" aria-labelledby={heading} data-input-ui data-sfx="none">
      <div className="fh-heading">
        <h2 id={heading}>{isPad && <Gamepad2 size={13} strokeWidth={1.4} aria-hidden="true" />}Controls</h2>
        <span className="fh-rule"><ControlsOrnament /></span>
        {expanded && <button type="button" className="fh-button" aria-pressed={pinned} aria-label="Pin expanded controls" title="Pin expanded controls"
          onPointerDown={e => { if (e.pointerType === "mouse") e.preventDefault(); }} onClick={() => {
          setPinned(!pinned);
          if (!pinned) setOverride("expanded");
          hudSound("click");
        }}><ControlMark shape="pin" /></button>}
        <button type="button" className="fh-button" aria-expanded={expanded} aria-controls={bodyId}
          aria-label={expanded ? "Collapse controls" : "Expand controls"} aria-keyshortcuts="H"
          title={expanded ? "Collapse controls (H)" : "Expand controls (H)"}
          onPointerDown={e => { if (e.pointerType === "mouse") e.preventDefault(); }} onClick={toggle}>
          <ControlMark shape={expanded ? "fold" : "unfold"} />
        </button>
      </div>
      <div id={bodyId} className="fh-body" data-expanded={expanded}>
        {!contextual && <Mechanics input={input} action={prompt?.actions?.[0]} activeMove={signal?.id === "motion-slide" ? "slide" : signal?.id === "motion-jump" ? "jump" : undefined} />}
      </div>
    </LiquidGlassSurface>
    <AnimatePresence mode="wait" initial={false}>
      {prompt && !!prompt.message && <ContextualActionPrompt key={prompt.id} signal={prompt} keys={promptKeys} intensity={still || reduced ? 0 : prefs.animation / 100} />}
    </AnimatePresence>
  </div>;
}, (before, after) => before.input === after.input && before.active === after.active && before.still === after.still
  && before.signal?.id === after.signal?.id && before.signal?.message === after.signal?.message
  && before.signal?.priority === after.signal?.priority && before.signal?.actions?.join() === after.signal?.actions?.join());
