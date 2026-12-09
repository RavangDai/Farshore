"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { Gamepad2, Keyboard, RotateCcw } from "lucide-react";
import { LiquidGlassSurface } from "../glass/liquid";
import { bindingAt, keyboardCode, keyLabel, resetBindings, setBinding, type BindingSlot } from "../../systems/input/bindings";
import { hudSound, setHudPreferences, useHudPreferences } from "../../systems/input/hud-preferences";
import { profiles, type Control, type ProfileId } from "../../systems/input/profiles";
import { useBindings } from "../../systems/input/use-input";
import { ControllerGlyph } from "./controller-glyph";
import { Keycap } from "./keycap";
import { ControlsOrnament, hudVisualStyle } from "./cinematic-controls";

function Level({ label, value, min = 0, max = 100, unit = "%", onChange }: {
  label: string; value: number; min?: number; max?: number; unit?: string; onChange: (value: number) => void;
}) {
  return <label className="fh-setting-level">
    <span>{label}</span><output>{value}{unit}</output>
    <input aria-label={label} type="range" min={min} max={max} value={value} onChange={e => onChange(e.currentTarget.valueAsNumber)} />
  </label>;
}

export function HudSettings({ still, onStill, onGlass }: { still: boolean; onStill: () => void; onGlass: () => void }) {
  const prefs = useHudPreferences();
  const [previewHeld, setPreviewHeld] = useState(false);
  return <div className="fh-setting">
    <div className="fh-preview" style={hudVisualStyle(prefs, still)} data-side={prefs.position} data-mode={prefs.visibility}>
      {prefs.visibility === "hidden" ? <div className="fh-preview-hidden">Controls hidden · H restores the overlay</div>
        : <LiquidGlassSurface as="section" preset="frosted" className="fh-panel fh-material" aria-label="Live controls preview">
          <div className="fh-heading"><h2>Controls</h2><span className="fh-rule"><ControlsOrnament /></span></div>
          {prefs.visibility !== "contextual" && <div className="fh-mechanics">
            {prefs.visibility === "expanded" && <div className="fh-movement">
              <div className="fh-key-layout" aria-hidden="true"><Keycap name="W" /><Keycap name="A" /><Keycap name="S" /><Keycap name="D" /></div>
              <span className="fh-caption">Move</span>
            </div>}
            <button type="button" className="fh-try" aria-label="Test key brightness"
              onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setPreviewHeld(true); }}
              onLostPointerCapture={() => setPreviewHeld(false)}
              onKeyDown={e => { if (e.key === " " || e.key === "Enter") setPreviewHeld(true); }}
              onKeyUp={() => setPreviewHeld(false)} onBlur={() => setPreviewHeld(false)}>
              <Keycap name="Space" previewPressed={previewHeld} /><span className="fh-caption">Leap</span>
            </button>
          </div>}
        </LiquidGlassSurface>}
    </div>
    <div className="fh-setting-grid">
      <Level label="Panel opacity" value={prefs.opacity} onChange={opacity => setHudPreferences({ opacity })} />
      <Level label="HUD scale" min={80} max={135} value={prefs.scale} onChange={scale => setHudPreferences({ scale })} />
      <Level label="Keycap brightness" value={prefs.highlight} onChange={highlight => setHudPreferences({ highlight })} />
      <Level label="Animation intensity" value={prefs.animation} onChange={animation => setHudPreferences({ animation })} />
      <label className="fh-setting-select">Controls visibility
        <select value={prefs.visibility} onChange={e => { setHudPreferences({ visibility: e.target.value as typeof prefs.visibility }); hudSound("click"); }}>
          <option value="expanded">Expanded</option><option value="compact">Compact</option>
          <option value="contextual">Contextual</option><option value="hidden">Hidden</option>
        </select>
      </label>
      <label className="fh-setting-select">HUD position
        <select value={prefs.position} onChange={e => setHudPreferences({ position: e.target.value as typeof prefs.position })}>
          <option value="auto">Automatic</option><option value="left">Bottom left</option><option value="right">Bottom right</option>
        </select>
      </label>
    </div>
    <div className="fh-setting-checks">
      <label><input type="checkbox" checked={prefs.minimize} onChange={e => setHudPreferences({ minimize: e.target.checked })} /> Automatically minimize</label>
      <label><input type="checkbox" checked={prefs.prompts} onChange={e => setHudPreferences({ prompts: e.target.checked })} /> Contextual prompts</label>
      <label><input type="checkbox" checked={still} onChange={onStill} /> Reduced motion</label>
      <label><input type="checkbox" checked={prefs.sound} onChange={e => setHudPreferences({ sound: e.target.checked })} /> HUD sound effects</label>
    </div>
    <button type="button" className="gl-link fh-material-settings" onClick={onGlass}>Glass appearance <span aria-hidden="true">↗</span></button>
  </div>;
}

export function KeybindingSettings({ initialProfile }: { initialProfile: ProfileId }) {
  const bindings = useBindings();
  const [profile, setProfile] = useState(initialProfile);
  const [device, setDevice] = useState<"keyboard" | "gamepad">("keyboard");
  const [capture, setCapture] = useState<{ control: Control; slot: BindingSlot } | null>(null);
  const [notice, setNotice] = useState("");
  const [keyboardLayout, setLayout] = useState<ReadonlyMap<string, string>>();
  const prefs = useHudPreferences();
  useEffect(() => {
    let live = true;
    const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }).keyboard;
    void keyboard?.getLayoutMap?.().then(layout => { if (live) setLayout(layout); }).catch(() => {});
    return () => { live = false; };
  }, []);

  function finish(control: Control, slot: BindingSlot, code?: string) {
    const error = setBinding(profile, control, slot, code);
    setNotice(error || (code ? `${control.label} bound to ${keyLabel(code, keyboardLayout)}.` : `${control.label} restored to default.`));
    if (!error) { setCapture(null); hudSound("click"); }
  }
  function rebind(e: KeyboardEvent<HTMLButtonElement>) {
    if (!capture || e.key === "Tab") return;
    if (e.key === "Escape") {
      e.preventDefault();
      setCapture(null);
      setNotice("Binding unchanged.");
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!e.repeat) finish(capture.control, capture.slot, keyboardCode(e.nativeEvent));
  }
  const controls = profiles[profile].controls;
  return <div className="fh-setting fh-bindings">
    <div className="fh-setting-head">
      <label className="fh-setting-select">Game
        <select value={profile} onChange={e => { setProfile(e.target.value as ProfileId); setCapture(null); setNotice(""); }}>
          {Object.entries(profiles).map(([id, option]) => <option key={id} value={id}>{option.title}</option>)}
        </select>
      </label>
      <div className="fh-device-tabs" role="group" aria-label="Input device">
        <button type="button" aria-pressed={device === "keyboard"} onClick={() => { setDevice("keyboard"); setNotice(""); }}><Keyboard size={16} />Keyboard</button>
        <button type="button" aria-pressed={device === "gamepad"} onClick={() => { setDevice("gamepad"); setCapture(null); setNotice(""); }}><Gamepad2 size={16} />Controller</button>
      </div>
    </div>
    {device === "keyboard" ? <>
      <div className="fh-binding-status" role="status">{notice || (capture ? "Press a key. Escape cancels." : "")}</div>
      <table className="fh-binding-table">
        <thead><tr><th scope="col">Action</th><th scope="col">Primary</th><th scope="col">Secondary</th></tr></thead>
        <tbody>
          {controls.map(control => <tr key={control.action}>
            <th scope="row">{control.label}{control.keys.length > 2 && <small>Also {control.keys.slice(2).map(code => keyLabel(code, keyboardLayout)).join(", ")}</small>}</th>
            {([0, 1] as const).map(slot => {
              const code = bindingAt(profile, control, slot, bindings);
              const title = slot === 0 ? "primary" : "secondary";
              const waiting = capture?.control.action === control.action && capture.slot === slot;
              return <td key={slot}><div className="fh-binding-cell">
                {control.fixed && !code ? <span aria-label="Unavailable">—</span> : control.fixed ? <Keycap name={keyLabel(code, keyboardLayout)} />
                  : <button type="button" className="fh-rebind" data-key-capture={waiting || undefined}
                    aria-label={`${control.label} ${title} binding${code ? `, ${keyLabel(code, keyboardLayout)}` : ", unassigned"}`}
                    onClick={() => { setCapture(waiting ? null : { control, slot }); setNotice(""); }}
                    onKeyDown={waiting ? rebind : undefined}
                    onBlur={() => { if (waiting) setCapture(null); }}>
                    <Keycap name={waiting ? "Press key" : code ? keyLabel(code, keyboardLayout) : "Add key"} rebinding={waiting} />
                  </button>}
                {!control.fixed && code !== control.keys[slot] && <button type="button" className="fh-button" aria-label={`Reset ${control.label} ${title} binding`} onClick={() => finish(control, slot)}><RotateCcw size={13} /></button>}
              </div></td>;
            })}
          </tr>)}
        </tbody>
      </table>
      <button type="button" className="fh-settings-reset" onClick={() => { resetBindings(); setCapture(null); setNotice("Default bindings restored for all games."); hudSound("click"); }}>Reset all keyboard bindings</button>
    </> : <>
      <div className="fh-setting-grid">
        <label className="fh-setting-select">Controller glyph style
          <select value={prefs.glyphs} onChange={e => setHudPreferences({ glyphs: e.target.value as typeof prefs.glyphs })}>
            <option value="auto">Automatic</option><option value="generic">Generic</option>
            <option value="xbox">Xbox</option><option value="playstation">PlayStation</option>
          </select>
        </label>
        <Level label="Stick sensitivity" value={prefs.sensitivity} onChange={sensitivity => setHudPreferences({ sensitivity })} />
      </div>
      <p className="fh-binding-status">Standard browser mapping · left stick or D-pad for direction</p>
      <dl className="fh-pad-list">
        {controls.flatMap(control => control.pad ? [
          <div key={control.action}><dt>{control.label}</dt><dd><ControllerGlyph button={control.pad} style={prefs.glyphs} /></dd></div>,
        ] : [])}
      </dl>
    </>}
  </div>;
}
