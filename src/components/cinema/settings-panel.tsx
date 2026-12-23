"use client";
import { ArrowUpDown, Camera, Mouse, BookOpen, Captions, Clapperboard, Info, Keyboard, Monitor, Moon, RotateCcw, Sparkles, Sun, Volume1, Volume2, Vibrate, Contrast, Layers, Wind } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { defaultPreferences, type OnlinePreferences } from "../../lib/online/online";
import { QUALITY_LABELS, type Quality, type QualityChoice } from "../../lib/cinema/quality";
import { defaultMixer, type MixerPrefs } from "../../lib/audio/mixer";
import { GlassDialog, GlassNav, InfoTip, Range, Segmented, Switch } from "../glass/glass";
import { applyGlassAppearance, GlassButton, LiquidGlassSurface } from "../glass/liquid";
import { DEFAULT_GLASS_APPEARANCE, GLASS_APPEARANCES, GLASS_CONTROLS, readGlassAppearance, type GlassAppearance } from "../../lib/glass/appearance";
import { envSrc } from "../../lib/cinema/art";
import { HudSettings, KeybindingSettings } from "../hud/control-settings";
import { GAME, HERO } from "../../lib/lore/names";
import type { ProfileId } from "../../systems/input/profiles";
import { useWorldPreferences } from "../open-world/pause-menu";
import { PRESET_LABELS, writeWorldPreferences, type PresetChoice } from "../../engine/world/settings/world-preferences";

export type SettingsTab = "sound" | "display" | "hud" | "controls" | "about";

/** One settings row: an icon, a name (with an optional hint), and its control. */
function Row({ icon, title, tip, children, sub }: { icon: ReactNode; title: string; tip?: ReactNode; children: ReactNode; sub?: ReactNode }) {
  return <div className="gs-row"><span className="gs-row-icon" aria-hidden="true">{icon}</span><span className="gs-row-name">{title}{tip && <InfoTip text={tip} label={`About ${title.toLowerCase()}`} />}{sub && <small>{sub}</small>}</span><span className="gs-row-control">{children}</span></div>;
}
function ToggleRow({ icon, title, tip, on, onChange, disabled, sub }: { icon: ReactNode; title: string; tip?: ReactNode; on: boolean; onChange: () => void; disabled?: boolean; sub?: ReactNode }) {
  return <Row icon={icon} title={title} tip={tip} sub={sub}><Switch on={on} onChange={onChange} label={title} disabled={disabled} /></Row>;
}
function Level({ title, value, onChange, step, disabled }: { title: string; value: number; onChange: (v: number) => void; step?: number; disabled?: boolean }) {
  return <div className="gs-level" data-off={disabled || undefined}><span className="gs-row-icon" aria-hidden="true">{value > 0.5 ? <Volume2 size={18} strokeWidth={1.5} /> : <Volume1 size={18} strokeWidth={1.5} />}</span><span className="gs-level-name">{title}</span><Range value={value} onChange={onChange} label={`${title} volume`} step={step} /><output>{Math.round(value * 100)}%</output></div>;
}

/** The open world's own settings (shared with its pause menu; stored apart from the arcade's). */
function OpenWorldSettings() {
  const w = useWorldPreferences();
  const presets: PresetChoice[] = ["auto", "low", "medium", "high", "cinematic"];
  return <>
    <div className="gs-stack">
      <span className="gs-label">Open world: graphics<InfoTip text="For The Forgotten Shore. Low and Medium suit integrated graphics; High and Cinematic add ambient occlusion, more and sharper shadow cascades, higher resolution and denser grass. Grass, particle and sea detail change when the island next loads. Automatic picks one for this device." /></span>
      <Segmented label="Open world graphics" value={w.preset} onChange={v => writeWorldPreferences({ preset: v })} options={presets.map(q => ({ id: q, label: PRESET_LABELS[q] }))} />
    </div>
    <div className="gs-mixer">
      <div className="gs-level"><span className="gs-row-icon" aria-hidden="true"><Mouse size={18} strokeWidth={1.5} /></span><span className="gs-level-name">Look speed</span><Range value={(w.sensitivity - 0.3) / 2.7} step={1 / 27} label="Open world look sensitivity" onChange={v => writeWorldPreferences({ sensitivity: Math.round((0.3 + v * 2.7) * 10) / 10 })} /><output>{w.sensitivity.toFixed(1)}×</output></div>
      <div className="gs-level"><span className="gs-row-icon" aria-hidden="true"><Camera size={18} strokeWidth={1.5} /></span><span className="gs-level-name">Camera distance</span><Range value={(w.distance - 2.5) / 3.5} step={1 / 35} label="Open world camera distance" onChange={v => writeWorldPreferences({ distance: Math.round((2.5 + v * 3.5) * 10) / 10 })} /><output>{w.distance.toFixed(1)} m</output></div>
    </div>
    <ToggleRow icon={<ArrowUpDown size={19} strokeWidth={1.5} />} title="Invert vertical look" tip="Open world only: moving the mouse up looks down." on={w.invertY} onChange={() => writeWorldPreferences({ invertY: !w.invertY })} />
  </>;
}

const APPEARANCE_CONTROLS = Object.entries(GLASS_CONTROLS) as [keyof GlassAppearance, string][];

function GlassAppearanceSettings({ solid }: { solid: boolean }) {
  const [appearance, setAppearance] = useState(readGlassAppearance);
  const [daylight, setDaylight] = useState(false);
  function change(next: GlassAppearance) {
    applyGlassAppearance(next, true);
    setAppearance(next);
  }
  return <section className="gs-appearance" aria-labelledby="gs-glass-title">
    <div className="gs-appearance-head">
      <h3 id="gs-glass-title" tabIndex={-1}>Glass Appearance</h3>
      <button type="button" className="gl-link gs-reset" onClick={() => change(DEFAULT_GLASS_APPEARANCE)}><RotateCcw size={14} />Reset to Default</button>
    </div>
    <div className="gs-glass-preview" style={{ backgroundImage: `url("${daylight ? envSrc("aeolus") : "/art/cinematic/environments/00-home.webp"}")` }} aria-label="Live glass preview">
      <LiquidGlassSurface className="gs-glass-sample"><span>Glass preview</span></LiquidGlassSurface>
      <GlassButton size="icon" variant="smoked" aria-label={daylight ? "Preview in moonlight" : "Preview in daylight"} title={daylight ? "Preview in moonlight" : "Preview in daylight"} onClick={() => setDaylight(value => !value)}>{daylight ? <Moon size={18} /> : <Sun size={18} />}</GlassButton>
      <div className="gs-presets" role="group" aria-label="Glass presets">
        {Object.entries(GLASS_APPEARANCES).map(([id, { label, values }]) => {
          const selected = APPEARANCE_CONTROLS.every(([key]) => appearance[key] === values[key]);
          return <GlassButton key={id} size="sm" variant={selected ? "primary" : "smoked"} aria-pressed={selected} onClick={() => change(values)}>{label}</GlassButton>;
        })}
      </div>
    </div>
    <div className="gs-material-controls">
      {APPEARANCE_CONTROLS.map(([key, label]) => <div className="gs-material-control" key={key}>
        <span>{label}</span><output>{appearance[key]}%</output>
        <Range value={appearance[key] / 100} label={label} onChange={value => change({ ...appearance, [key]: Math.round(value * 100) })} />
      </div>)}
    </div>
    {solid && <p className="gs-hint">High contrast or reduced transparency is using solid glass.</p>}
  </section>;
}

type Props = {
  open: boolean;
  initialTab: SettingsTab;
  controlProfile: ProfileId;
  onClose: () => void;
  prefs: OnlinePreferences;
  setPrefs: (update: (p: OnlinePreferences) => OnlinePreferences) => void;
  onToggleSound: () => void;
  mixer: MixerPrefs;
  setMixer: (update: (m: MixerPrefs) => MixerPrefs) => void;
  quality: QualityChoice;
  resolved: Quality;
  onQuality: (q: QualityChoice) => void;
  systemStill: boolean;
  /** Whether the scenes hold still now (the preference, or the device's setting), and the player's choice of it. */
  still: boolean;
  onStill: (still: boolean) => void;
  /** See-through glass or solid panels: the effective choice, and what the device asks for. */
  solidGlass: boolean;
  systemSolid: boolean;
  onSolidGlass: (solid: boolean) => void;
  showcase: ReactNode;
  onCredits: () => void;
  /** The open world's graphics and camera settings; false in FARSHORE ARCADE, which has no open world. */
  openWorld?: boolean;
};

const NAV = [
  { id: "sound", label: "Sound", icon: <Volume2 size={21} strokeWidth={1.5} /> },
  { id: "display", label: "Display", icon: <Monitor size={21} strokeWidth={1.5} /> },
  { id: "hud", label: "Gameplay HUD", icon: <Layers size={21} strokeWidth={1.5} /> },
  { id: "controls", label: "Controls", icon: <Keyboard size={21} strokeWidth={1.5} /> },
  { id: "about", label: "About", icon: <Info size={21} strokeWidth={1.5} /> },
] as const;

/**
 * Settings: one floating glass window. Categories on the left, their
 * controls on the right, and Reset / Done at the foot. Every control the
 * game had before is here; longer explanations live in hints.
 */
export function SettingsPanel(p: Props) {
  const opening = p.initialTab;
  const [tab, setTab] = useState<SettingsTab>(opening);
  useEffect(() => { if (p.open) setTab(opening); }, [p.open, opening]);
  const soundOff = !p.prefs.sound;
  const resetSound = () => {
    const d = defaultPreferences();
    p.setMixer(() => ({ ...defaultMixer }));
    p.setPrefs(o => ({ ...o, music: d.music, effects: d.effects }));
  };
  const resetDisplay = () => {
    const d = defaultPreferences();
    p.setPrefs(o => ({ ...o, visuals: d.visuals, shake: d.shake, contrast: d.contrast }));
    p.onStill(p.systemStill);
    p.onQuality("auto");
    p.onSolidGlass(p.systemSolid);
  };
  const reset = tab === "sound" ? resetSound : tab === "display" ? resetDisplay : null;

  return <GlassDialog open={p.open} onClose={p.onClose} title="Settings" width={800} className="gs-window" initialFocus={`#gs-tab-${opening}`}
    footer={<>{reset ? <button type="button" className="gl-link gs-reset" onClick={reset}><RotateCcw size={17} strokeWidth={1.6} />Reset {tab === "sound" ? "sound" : "display"}</button> : <span />}<GlassButton variant="primary" className="gs-done" onClick={p.onClose}>Done</GlassButton></>}>
    <div className="gs-body">
      <nav className="gs-side"><GlassNav value={tab} items={NAV} onChange={setTab} label="Settings sections" idPrefix="gs" /></nav>
      <div className="gs-panel" id="gs-panel" role="tabpanel" aria-labelledby={`gs-tab-${tab}`} key={tab}>
        <h3 className="gs-title">{NAV.find(n => n.id === tab)?.label}</h3>
        {tab === "hud" && <HudSettings still={p.still} onStill={() => p.onStill(!p.still)} onGlass={() => {
          setTab("display");
          requestAnimationFrame(() => document.getElementById("gs-glass-title")?.focus());
        }} />}
        {tab === "controls" && <KeybindingSettings initialProfile={p.controlProfile} />}

        {tab === "sound" && <>
          <ToggleRow icon={<Volume2 size={20} strokeWidth={1.5} />} title="Master sound" tip="Turns every sound off or on. Every cue is also shown on screen." on={p.prefs.sound} onChange={p.onToggleSound} />
          <section className="gs-mixer" aria-label="Volume">
            <Level title="Master" value={p.mixer.master} disabled={soundOff} onChange={v => p.setMixer(m => ({ ...m, master: v }))} />
            <Level title="Music" value={p.prefs.music} disabled={soundOff} onChange={v => p.setPrefs(o => ({ ...o, music: v }))} />
            <Level title="Ambience" value={p.mixer.ambience} disabled={soundOff} onChange={v => p.setMixer(m => ({ ...m, ambience: v }))} />
            <Level title="Effects" value={p.prefs.effects} disabled={soundOff} onChange={v => p.setPrefs(o => ({ ...o, effects: v }))} />
            <Level title="Narration" value={p.mixer.narrationVolume} disabled={soundOff} onChange={v => p.setMixer(m => ({ ...m, narrationVolume: v }))} />
            <Level title="Interface" value={p.mixer.ui} disabled={soundOff} onChange={v => p.setMixer(m => ({ ...m, ui: v }))} />
          </section>
          <ToggleRow icon={<BookOpen size={19} strokeWidth={1.5} />} title="Cinematic narration" tip="The narrator tells the opening, each island's arrival and the voyage's end, once per voyage." on={p.mixer.narration} onChange={() => p.setMixer(m => ({ ...m, narration: !m.narration }))} />
          <ToggleRow icon={<Captions size={19} strokeWidth={1.5} />} title="Subtitles" tip="Narration and characters appear as subtitles while they speak." on={p.mixer.subtitles} onChange={() => p.setMixer(m => ({ ...m, subtitles: !m.subtitles }))} />
        </>}

        {tab === "display" && <>
          <GlassAppearanceSettings solid={p.solidGlass || p.prefs.contrast} />
          <div className="gs-stack">
            <span className="gs-label">Graphics<InfoTip text={p.quality === "auto" ? `Automatic chose ${QUALITY_LABELS[p.resolved]} for this device.` : "Lite keeps the paintings still, without drifting light, particles or camera sway."} /></span>
            <Segmented label="Graphics" value={p.quality} onChange={p.onQuality} options={(Object.keys(QUALITY_LABELS) as QualityChoice[]).map(q => ({ id: q, label: q === "lite" ? "Lite" : QUALITY_LABELS[q] }))} />
            {p.quality === "auto" && <small className="gs-hint">Using {QUALITY_LABELS[p.resolved]} on this device</small>}
          </div>
          <div className="gs-mixer"><div className="gs-level"><span className="gs-row-icon" aria-hidden="true"><Sparkles size={18} strokeWidth={1.5} /></span><span className="gs-level-name">Particles & glow</span><Range value={p.prefs.visuals} step={0.05} label="Particles and glow" onChange={v => p.setPrefs(o => ({ ...o, visuals: v }))} /><output>{Math.round(p.prefs.visuals * 100)}%</output></div></div>
          <ToggleRow icon={<Wind size={19} strokeWidth={1.5} />} title="Reduced motion" tip={`Holds the scenes still and plays the voyage crossings as still pictures. Gameplay stays live.${p.systemStill ? " Your device asks for reduced motion; turn this off to see the motion anyway." : ""}`} on={p.still} onChange={() => p.onStill(!p.still)} />
          <ToggleRow icon={<Vibrate size={19} strokeWidth={1.5} />} title="Camera shake" tip="Screen movement on heavy impacts." on={p.prefs.shake} onChange={() => p.setPrefs(o => ({ ...o, shake: !o.shake }))} />
          <ToggleRow icon={<Layers size={19} strokeWidth={1.5} />} title="Reduce transparency" tip={`Solid panels instead of see-through glass.${p.systemSolid ? " Your device asks for reduced transparency (on Windows: Transparency effects is off); turn this off to see the glass anyway." : ""}`} on={p.solidGlass} onChange={() => p.onSolidGlass(!p.solidGlass)} />
          <ToggleRow icon={<Contrast size={19} strokeWidth={1.5} />} title="High contrast" tip="Brighter text and more solid panels." on={p.prefs.contrast} onChange={() => p.setPrefs(o => ({ ...o, contrast: !o.contrast }))} />
          {p.openWorld !== false && <OpenWorldSettings />}
          {p.showcase && <Row icon={<Clapperboard size={19} strokeWidth={1.5} />} title="Showcase films" tip={`Watch ${HERO.ship} sail on to the next island, or a gate open. Your voyage is unchanged.`}>{p.showcase}</Row>}
        </>}

        {tab === "about" && <div className="gs-about">
          <p className="gs-about-lead">{GAME.full}: eight islands, eight stones, and the Veil beyond them.</p>
          <p className="gs-note">Progress saves in this browser, or to your account when signed in. Every rival and guardian plays by the game's own rules; no AI model is used.</p>
          <div className="gs-actions"><GlassButton onClick={p.onCredits}>Credits</GlassButton></div>
        </div>}
      </div>
    </div>
  </GlassDialog>;
}
