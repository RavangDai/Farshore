"use client";
// The open world's heads-up display: compass and place, the objective, the
// one interaction prompt, stamina, the lamp, toasts and the save mark. All of
// it reads the WorldStore snapshot; nothing here runs per frame.

import { useEffect, useState } from "react";
import { Backpack, Check, Coins, Flame, Map as MapIcon, Timer } from "lucide-react";
import { LiquidGlassSurface } from "../glass/liquid";
import type { WorldSnapshot } from "../../engine/world/core/world-store";
import type { InputManager } from "../../systems/input/manager";
import { keysFor } from "../../systems/input/bindings";
import { profiles, type Action } from "../../systems/input/profiles";
import { useBindings } from "../../systems/input/use-input";
import { Keycap } from "../hud/keycap";
import { GAME } from "../../lib/lore/names";

/** The key bound to an open-world action (the player's own binding first). */
export function ActionKey({ input, action, small }: { input?: InputManager; action: Action; small?: boolean }) {
  const bindings = useBindings();
  const control = profiles["open-world"].controls.find(c => c.action === action);
  const code = control ? keysFor("open-world", control, bindings)[0] : undefined;
  if (!code) return null;
  return <Keycap input={input} code={code} small={small} />;
}

const CARDINALS: Record<number, string> = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
const SPAN = 150;

function Compass({ heading }: { heading: number }) {
  const ticks = [];
  for (let d = 0; d < 360; d += 15) {
    const off = ((d - heading + 540) % 360) - 180;
    if (Math.abs(off) > SPAN / 2) continue;
    const label = CARDINALS[d];
    ticks.push(
      <span key={d} className="ow-compass-tick" data-major={label ? (d % 90 === 0 ? "cardinal" : "ordinal") : undefined} style={{ left: `${50 + (off / SPAN) * 100}%` }}>
        {label ?? ""}
      </span>,
    );
  }
  return (
    <div className="ow-compass" role="img" aria-label={`Heading ${heading} degrees`}>
      {ticks}
      <i className="ow-compass-needle" aria-hidden="true" />
    </div>
  );
}

/** The place you are in, small under the compass; large and centred for a moment on arrival. */
function PlaceTitle({ snap, big }: { snap: WorldSnapshot; big: boolean }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!snap.locationFresh) return;
    setShown(snap.locationFresh);
    const t = window.setTimeout(() => setShown(0), 4200);
    return () => window.clearTimeout(t);
  }, [snap.locationFresh]);
  const loc = snap.location;
  if (!big) return <p className="ow-place" aria-live="polite">{loc?.name ?? snap.regionName}</p>;
  if (!loc || !shown) return null;
  return (
    <div key={shown} className="ow-place-title" aria-hidden="true">
      <span className="ow-place-rule" />
      <h2>{loc.name}</h2>
      <p>{loc.epithet}</p>
      <span className="ow-place-rule" />
    </div>
  );
}

function Objective({ snap }: { snap: WorldSnapshot }) {
  const o = snap.objective;
  if (!o) return null;
  const done = o.steps.filter(s => s.done).length;
  return (
    <section className="ow-objective ow-glass" aria-label="Objective">
      <header>
        <h2>{o.title}</h2>
        <span>{done}/{o.steps.length}</span>
      </header>
      <ul>
        {o.steps.map(s => (
          <li key={s.id} data-done={s.done || undefined}>
            <i aria-hidden="true">{s.done ? <Check size={11} strokeWidth={3} /> : null}</i>
            <span>{s.label}</span>
            <span className="ow-sr">{s.done ? " (done)" : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Prompt({ snap, input }: { snap: WorldSnapshot; input?: InputManager }) {
  const p = snap.prompt;
  if (!p || snap.reading || snap.mapOpen || snap.panel) return null;
  return (
    <div className="ow-prompt ow-glass" role="status" data-blocked={p.blocked ? "" : undefined}>
      <ActionKey input={input} action="interact" />
      <span>{p.label}</span>
      {p.blocked && <small>{p.blocked}</small>}
    </div>
  );
}

function Stamina({ snap }: { snap: WorldSnapshot }) {
  if (snap.stamina === null) return null;
  return (
    <div className="ow-stamina" data-exhausted={snap.staminaExhausted || undefined} role="meter" aria-label="Stamina" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(snap.stamina * 100)}>
      <i style={{ transform: `scaleX(${snap.stamina})` }} />
    </div>
  );
}

function Lamp({ snap, input }: { snap: WorldSnapshot; input?: InputManager }) {
  if (snap.lamp === "none") return null;
  return (
    <div className="ow-lamp ow-glass" data-lit={snap.lamp === "on" || undefined} title="Oil lamp">
      <Flame size={14} aria-hidden="true" />
      <span>{snap.lamp === "on" ? "Lamp lit" : "Lamp out"}</span>
      <ActionKey input={input} action="torch" small />
    </div>
  );
}

function Toasts({ snap }: { snap: WorldSnapshot }) {
  return (
    <ol className="ow-toasts" aria-live="polite">
      {snap.toasts.map(t => (
        <li key={t.id} className="ow-toast ow-glass" data-kind={t.kind}>
          <strong>{t.title}</strong>
          {t.text && <span>{t.text}</span>}
        </li>
      ))}
    </ol>
  );
}

/** Drachmae (pulses on a change) and how many places are found: the Phase 2 glass HUD, on the shared liquid glass. */
function Wallet({ snap, input }: { snap: WorldSnapshot; input?: InputManager }) {
  const p = snap.profile;
  const pulse = snap.walletPulse;
  const [shownPulse, setShownPulse] = useState<{ delta: number; at: number } | null>(null);
  useEffect(() => {
    if (!pulse) return;
    setShownPulse(pulse);
    const t = window.setTimeout(() => setShownPulse(null), 2400);
    return () => window.clearTimeout(t);
  }, [pulse]);
  if (!p) return null;
  const found = snap.discovered.length;
  return (
    <LiquidGlassSurface className="ow-wallet" preset="readable" tint="smoked" aria-label="Purse and discoveries">
      <span className="ow-wallet-coins" data-pulse={shownPulse ? (shownPulse.delta > 0 ? "up" : "down") : undefined} key={shownPulse?.at}>
        <Coins size={15} aria-hidden="true" />
        <b>{p.economy.drachmae.toLocaleString("en-GB")}</b>
        <span className="ow-sr"> drachmae</span>
        <small aria-hidden="true">dr</small>
        {shownPulse && <em aria-live="polite">{shownPulse.delta > 0 ? "+" : "−"}{Math.abs(shownPulse.delta)}</em>}
      </span>
      <span className="ow-wallet-found" title="Places discovered here">
        <MapIcon size={14} aria-hidden="true" />
        {found}/{snap.landmarks.length}
      </span>
      <span className="ow-wallet-pack" title="Your pack">
        <Backpack size={14} aria-hidden="true" />
        <ActionKey input={input} action="inventory" small />
      </span>
    </LiquidGlassSurface>
  );
}

/** A training drill under way: what to do, and the clock for the gates. */
function Drill({ snap }: { snap: WorldSnapshot }) {
  const c = snap.challenge;
  if (!c) return null;
  return (
    <LiquidGlassSurface className="ow-drill" preset="readable" tint="champagne" role="status" aria-live="polite" data-done={c.done || undefined}>
      <strong>{c.done ? <Check size={14} aria-hidden="true" /> : <Timer size={14} aria-hidden="true" />}{c.title}</strong>
      <span>{c.text}</span>
      {c.seconds !== null && <b className="ow-drill-time">{c.seconds.toFixed(1)} s{c.best !== null ? ` · best ${c.best.toFixed(1)} s` : ""}</b>}
    </LiquidGlassSurface>
  );
}

function SaveMark({ state }: { state: WorldSnapshot["saveState"] }) {
  if (state === "idle") return null;
  return <p className="ow-save" data-state={state}>{state === "saving" ? "Saving…" : state === "saved" ? "Progress saved" : "Could not save on this device"}</p>;
}

export function WorldHud({ snap, input }: { snap: WorldSnapshot; input?: InputManager }) {
  const playing = snap.phase === "playing";
  return (
    <div className="ow-hud" data-playing={playing || undefined}>
      <div className="ow-hud-top">
        <Compass heading={snap.heading} />
        <PlaceTitle snap={snap} big={false} />
      </div>
      <PlaceTitle snap={snap} big />
      <Objective snap={snap} />
      <Toasts snap={snap} />
      <div className="ow-hud-centre">
        <Prompt snap={snap} input={input} />
        <Stamina snap={snap} />
      </div>
      <Lamp snap={snap} input={input} />
      <Wallet snap={snap} input={input} />
      <Drill snap={snap} />
      <SaveMark state={snap.saveState} />
      {playing && !snap.pointerLocked && !snap.reading && !snap.mapOpen && !snap.panel && <p className="ow-lock-hint">Click to look around</p>}
    </div>
  );
}

/** A text found in the world: the shrine, the inscription, the carvings. */
export function ReadingPanel({ reading, input, onClose }: { reading: NonNullable<WorldSnapshot["reading"]>; input?: InputManager; onClose: () => void }) {
  return (
    <div className="ow-reading-wrap">
      <section className="ow-reading ow-glass" role="dialog" aria-labelledby="ow-reading-title">
        <h2 id="ow-reading-title">{reading.title}</h2>
        <p>{reading.text}</p>
        <footer>
          <button type="button" className="ow-text-button" onClick={onClose}>
            <ActionKey input={input} action="interact" small /> Close
          </button>
        </footer>
      </section>
    </div>
  );
}

/** The opening film's title, its line, and the Skip button. */
export function OpeningOverlay({ film, title, onSkip }: { film: NonNullable<WorldSnapshot["film"]>; title: string; onSkip: () => void }) {
  return (
    <div className="ow-film" aria-live="polite">
      <i className="ow-film-bar" data-edge="top" aria-hidden="true" />
      <i className="ow-film-bar" data-edge="bottom" aria-hidden="true" />
      <div className="ow-film-title" data-show={film.title || undefined}>
        <p className="ow-film-kicker">{GAME.name}</p>
        <h1>{title}</h1>
        <p className="ow-film-line" data-show={!!film.line || undefined}>{film.line ?? " "}</p>
      </div>
      <button type="button" className="ow-button ow-button-quiet ow-film-skip" onClick={onSkip}>
        Skip <kbd>Esc</kbd>
      </button>
    </div>
  );
}

/** Development: what the engine is doing (toggle in the pause menu). */
export function DevOverlay({ snap }: { snap: WorldSnapshot }) {
  const s = snap.stats;
  if (!s) return null;
  const rows: [string, string][] = [
    ["Backend", `${s.backend} · ${s.renderer}`],
    ["FPS", `${s.fps} (${s.frameMs} ms avg)`],
    ["Draw calls", String(s.drawCalls)],
    ["Meshes", `${s.activeMeshes} / ${s.meshes}`],
    ["Triangles", s.triangles.toLocaleString()],
    ["Render scale", `${s.scale} · ${s.preset}`],
    ["Physics", `${s.physicsMs} ms`],
    ["Position", s.position.join(", ")],
    ["Velocity", s.velocity.join(", ")],
    ["Grounded", s.grounded ? "yes" : "no"],
    ["Animation", s.animation],
    ["Load", `${(s.loadMs / 1000).toFixed(1)} s`],
  ];
  return (
    <dl className="ow-dev" aria-label="Developer statistics">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
