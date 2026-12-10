"use client";
// The open world's pause menu: resume, replay the opening, restart the island
// (asks first; only this island's save is cleared), leave; and on the right
// the open world's own settings and its controls.

import { useState, useSyncExternalStore } from "react";
import { ArrowLeft, Clapperboard, Gem, Keyboard, Play, RotateCcw, SlidersHorizontal } from "lucide-react";
import { applyGlassAppearance, GlassButton, GlassSlider, LiquidGlassSurface } from "../glass/liquid";
import { DEFAULT_GLASS_APPEARANCE, GLASS_APPEARANCES, GLASS_CONTROLS, readGlassAppearance, type GlassAppearance } from "../../lib/glass/appearance";
import type { WorldSnapshot } from "../../engine/world/core/world-store";
import type { InputManager } from "../../systems/input/manager";
import { profiles } from "../../systems/input/profiles";
import { DEFAULT_WORLD_PREFS, PRESET_LABELS, readWorldPreferences, subscribeWorldPreferences, writeWorldPreferences, type PresetChoice } from "../../engine/world/settings/world-preferences";
import { ActionKey } from "./world-hud";

const PRESETS: PresetChoice[] = ["auto", "low", "medium", "high", "cinematic"];
const serverPrefs = () => DEFAULT_WORLD_PREFS;

export function useWorldPreferences() {
  return useSyncExternalStore(subscribeWorldPreferences, readWorldPreferences, serverPrefs);
}

/** The open world's settings, shared by the pause menu and the main Settings panel. */
export function WorldSettingsFields({ detected, dev }: { detected?: string; dev: boolean }) {
  const prefs = useWorldPreferences();
  return (
    <div className="ow-fields">
      <fieldset className="ow-field">
        <legend>Graphics quality</legend>
        <div className="ow-segmented" role="radiogroup" aria-label="Graphics quality">
          {PRESETS.map(p => (
            <button key={p} type="button" role="radio" aria-checked={prefs.preset === p} onClick={() => writeWorldPreferences({ preset: p })}>
              {PRESET_LABELS[p]}
            </button>
          ))}
        </div>
        <small>{prefs.preset === "auto" ? `Chosen for this device${detected ? `: ${PRESET_LABELS[detected as PresetChoice] ?? detected}` : ""}.` : "Low and Medium suit integrated graphics; High and Cinematic need a stronger GPU."}</small>
      </fieldset>
      <label className="ow-field ow-range">
        <span>Look sensitivity <output>{prefs.sensitivity.toFixed(1)}×</output></span>
        <input type="range" min={0.3} max={3} step={0.1} value={prefs.sensitivity} onChange={e => writeWorldPreferences({ sensitivity: Number(e.target.value) })} />
      </label>
      <label className="ow-field ow-range">
        <span>Camera distance <output>{prefs.distance.toFixed(1)} m</output></span>
        <input type="range" min={2.5} max={6} step={0.1} value={prefs.distance} onChange={e => writeWorldPreferences({ distance: Number(e.target.value) })} />
      </label>
      <label className="ow-field ow-toggle">
        <input type="checkbox" checked={prefs.invertY} onChange={e => writeWorldPreferences({ invertY: e.target.checked })} />
        <span>Invert vertical look</span>
      </label>
      {dev && (
        <label className="ow-field ow-toggle">
          <input type="checkbox" checked={prefs.devOverlay} onChange={e => writeWorldPreferences({ devOverlay: e.target.checked })} />
          <span>Developer statistics overlay</span>
        </label>
      )}
    </div>
  );
}

/**
 * The Farshore glass material, here in the world: the same four controls as
 * Settings (frost first), stored under the same key, so a change here is the
 * change everywhere.
 */
export function GlassMaterialFields() {
  const [appearance, setAppearance] = useState(readGlassAppearance);
  const change = (next: GlassAppearance) => {
    applyGlassAppearance(next, true);
    setAppearance(next);
  };
  const keys = Object.keys(GLASS_CONTROLS) as (keyof GlassAppearance)[];
  return (
    <div className="ow-fields ow-glass-fields" role="group" aria-label="Glass appearance">
      <LiquidGlassSurface className="ow-glass-sample" preset="frosted"><span>Glass preview</span></LiquidGlassSurface>
      <div className="ow-glass-presets" role="group" aria-label="Glass presets">
        {Object.entries(GLASS_APPEARANCES).map(([id, { label, values }]) => {
          const selected = keys.every(k => appearance[k] === values[k]);
          return <GlassButton key={id} size="sm" variant={selected ? "primary" : "smoked"} aria-pressed={selected} onClick={() => change(values)}>{label}</GlassButton>;
        })}
      </div>
      {keys.map(k => (
        <div className="ow-field ow-range ow-glass-range" key={k}>
          <span>{GLASS_CONTROLS[k]} <output>{appearance[k]}%</output></span>
          <GlassSlider value={appearance[k] / 100} label={GLASS_CONTROLS[k]} onChange={v => change({ ...appearance, [k]: Math.round(v * 100) })} />
        </div>
      ))}
      <button type="button" className="ow-text-button" onClick={() => change(DEFAULT_GLASS_APPEARANCE)}><RotateCcw size={13} aria-hidden="true" /> Reset to default</button>
    </div>
  );
}

function ControlsList({ input }: { input?: InputManager }) {
  const profile = profiles["open-world"];
  return (
    <ul className="ow-controls-list">
      <li>
        <span className="ow-controls-keys"><kbd className="ow-mouse">Mouse</kbd></span>
        <span>Look around (click the island to capture the mouse)</span>
      </li>
      <li>
        <span className="ow-controls-keys"><kbd className="ow-mouse">Wheel</kbd></span>
        <span>Camera distance</span>
      </li>
      {profile.controls.map(c => (
          <li key={c.action}>
            <span className="ow-controls-keys"><ActionKey input={input} action={c.action} small /></span>
            <span>{c.label}</span>
          </li>
        ))}
    </ul>
  );
}

export function PauseMenu({ snap, input, dev, onResume, onReplay, onRestart, onExit, onColliders, onSpawn }: {
  snap: WorldSnapshot;
  input?: InputManager;
  dev: boolean;
  onColliders: (on: boolean) => void;
  onSpawn: () => void;
  onResume: () => void;
  onReplay: () => void;
  onRestart: () => void;
  onExit: () => void;
}) {
  const [tab, setTab] = useState<"settings" | "glass" | "controls">("settings");
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const objective = snap.objective;
  const done = objective ? objective.steps.filter(s => s.done).length : 0;
  return (
    <div className="ow-pause-wrap">
      <section className="ow-pause ow-glass" role="dialog" aria-modal="true" data-input-pause aria-labelledby="ow-pause-title">
        <div className="ow-pause-main">
          <p className="ow-pause-kicker">Paused</p>
          <h2 id="ow-pause-title">{snap.regionName}</h2>
          {objective && (
            <p className="ow-pause-progress">
              {objective.title}: {snap.completed ? "complete" : `${done} of ${objective.steps.length}`}
            </p>
          )}
          <nav className="ow-pause-actions" aria-label="Pause menu">
            <button type="button" className="ow-button" onClick={onResume} autoFocus>
              <Play size={15} aria-hidden="true" /> Resume <kbd>Esc</kbd>
            </button>
            <button type="button" className="ow-button ow-button-quiet" onClick={onReplay}>
              <Clapperboard size={15} aria-hidden="true" /> Replay the opening
            </button>
            {!confirm ? (
              <button type="button" className="ow-button ow-button-quiet" onClick={() => setConfirm(true)}>
                <RotateCcw size={15} aria-hidden="true" /> Restart {snap.regionName}
              </button>
            ) : (
              <div className="ow-confirm" role="group" aria-label="Restart the island?">
                <p>Forget everything found in {snap.regionName}? Your purse, pack, ship, other regions and arcade progress are not touched.</p>
                <div>
                  <button type="button" className="ow-button" disabled={snap.restarting} onClick={onRestart}>
                    {snap.restarting ? "Restarting…" : "Restart"}
                  </button>
                  <button type="button" className="ow-text-button" onClick={() => setConfirm(false)}>Keep my progress</button>
                </div>
              </div>
            )}
            <button type="button" className="ow-button ow-button-quiet" disabled={leaving} onClick={() => { setLeaving(true); onExit(); }}>
              <ArrowLeft size={15} aria-hidden="true" /> {leaving ? "Saving…" : "Save and leave to the menu"}
            </button>
          </nav>
        </div>
        <div className="ow-pause-side">
          <div className="ow-tabs" role="tablist" aria-label="Pause menu sections">
            <button type="button" role="tab" aria-selected={tab === "settings"} onClick={() => setTab("settings")}>
              <SlidersHorizontal size={14} aria-hidden="true" /> Settings
            </button>
            <button type="button" role="tab" aria-selected={tab === "glass"} onClick={() => setTab("glass")}>
              <Gem size={14} aria-hidden="true" /> Glass
            </button>
            <button type="button" role="tab" aria-selected={tab === "controls"} onClick={() => setTab("controls")}>
              <Keyboard size={14} aria-hidden="true" /> Controls
            </button>
          </div>
          <div className="ow-tab-body" role="tabpanel">
            {tab === "settings" ? (
              <>
                <WorldSettingsFields detected={snap.detectedPreset} dev={dev} />
                {dev && (
                  <div className="ow-dev-tools" role="group" aria-label="Developer tools">
                    <label className="ow-field ow-toggle">
                      <input type="checkbox" checked={snap.colliders} onChange={e => onColliders(e.target.checked)} />
                      <span>Show collision shapes</span>
                    </label>
                    <button type="button" className="ow-text-button" onClick={onSpawn}>Return to the spawn point</button>
                  </div>
                )}
                <p className="ow-note">Volume and reduced motion follow the game's main Settings. Keys can be changed there too.</p>
              </>
            ) : tab === "glass" ? (
              <GlassMaterialFields />
            ) : (
              <ControlsList input={input} />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
