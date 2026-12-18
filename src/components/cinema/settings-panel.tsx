"use client";
import { ArrowUpDown, Camera, Mouse, BookOpen, BotOff, Captions, Clapperboard, Cpu, Info, Keyboard, KeyRound, Loader2, Mic2, Monitor, Moon, RefreshCw, RotateCcw, Sparkles, Sun, Volume1, Volume2, WifiOff, Vibrate, Contrast, Layers, Wind, MessageSquareQuote, Play } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { defaultPreferences, type OnlinePreferences } from "../../lib/online/online";
import { QUALITY_LABELS, type Quality, type QualityChoice } from "../../lib/cinema/quality";
import { defaultVoicePrefs, type VoiceLoad, type VoicePrefs, type VoiceStatus } from "../../lib/speech/voice";
import { defaultMixer, type MixerPrefs } from "../../lib/audio/mixer";
import type { OfflineSwitch } from "../../lib/ai/offline";
import { playsWithoutModel } from "../../lib/ai/offline";
import { GlassDialog, GlassNav, InfoTip, Range, Segmented, Switch } from "../glass/glass";
import { LaurelBranch } from "./icons";
import { applyGlassAppearance, GlassButton, GlassLink, LiquidGlassSurface } from "../glass/liquid";
import { DEFAULT_GLASS_APPEARANCE, GLASS_APPEARANCES, GLASS_CONTROLS, readGlassAppearance, type GlassAppearance } from "../../lib/glass/appearance";
import { envSrc } from "../../lib/cinema/art";
import { HudSettings, KeybindingSettings } from "../hud/control-settings";
import type { ProfileId } from "../../systems/input/profiles";
import { useWorldPreferences } from "../open-world/pause-menu";
import { PRESET_LABELS, writeWorldPreferences, type PresetChoice } from "../../engine/world/settings/world-preferences";

export type SettingsTab = "sound" | "display" | "hud" | "controls" | "ai" | "about";
type RivalInfo = { status: "checking" | "online" | "offline"; message: string; model: string | null; commentary: string | null; oracle?: string | null; embedder?: string | null; reranker?: string | null; offline?: OfflineSwitch };

const voiceLabels: Record<VoiceStatus, string> = { checking: "Checking…", loading: "Natural voices, getting ready", neural: "Natural voices", browser: "Browser voices", unavailable: "Browser voices" };
const voiceNotes: Record<VoiceStatus, string> = {
  checking: "Checking which voices are available.",
  loading: "Preparing the natural voices. Until they are ready, your browser reads the lines.",
  neural: "Each character speaks with their own natural voice.",
  browser: "Natural voices are turned off on this server, so your browser reads the lines.",
  unavailable: "The natural voices could not be prepared, so your browser reads the lines. The first run needs an internet connection.",
};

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
  voicePrefs: VoicePrefs;
  setVoicePrefs: (update: (v: VoicePrefs) => VoicePrefs) => void;
  voiceStatus: VoiceStatus;
  voiceLoad: VoiceLoad;
  onTestVoice: () => void;
  rival: RivalInfo;
  onCheck: () => void;
  onOffline: (on: boolean) => void;
  /** No-AI mode ("No AI, no internet"): true turns the AI back on. */
  onAi: (ai: boolean) => void;
  oracleOn: boolean;
  onOracle: () => void;
  quality: QualityChoice;
  resolved: Quality;
  onQuality: (q: QualityChoice) => void;
  systemStill: boolean;
  /** See-through glass or solid panels: the effective choice, and what the device asks for. */
  solidGlass: boolean;
  systemSolid: boolean;
  onSolidGlass: (solid: boolean) => void;
  showcase: ReactNode;
  onCredits: () => void;
  /** The online edition (server/lib/deployment.ts): no AI tab, no commentary and no AI voice, only the recorded voices. */
  hosted?: boolean;
  /** The open world's graphics and camera settings; false in FARSHORE ARCADE, which has no open world. */
  openWorld?: boolean;
};

const NAV = [
  { id: "sound", label: "Sound & voice", icon: <Volume2 size={21} strokeWidth={1.5} /> },
  { id: "display", label: "Display", icon: <Monitor size={21} strokeWidth={1.5} /> },
  { id: "hud", label: "Gameplay HUD", icon: <Layers size={21} strokeWidth={1.5} /> },
  { id: "controls", label: "Controls", icon: <Keyboard size={21} strokeWidth={1.5} /> },
  { id: "ai", label: "AI & Oracle", icon: <LaurelBranch size={22} /> },
  { id: "about", label: "About", icon: <Info size={21} strokeWidth={1.5} /> },
] as const;

/**
 * Settings: one floating glass window. Categories on the left, their
 * controls on the right, and Reset / Done at the foot. Every control the
 * game had before is here; longer explanations live in hints.
 */
export function SettingsPanel(p: Props) {
  const opening: SettingsTab = p.hosted && p.initialTab === "ai" ? "sound" : p.initialTab;
  const nav = p.hosted ? NAV.filter(n => n.id !== "ai") : NAV;
  const [tab, setTab] = useState<SettingsTab>(opening);
  useEffect(() => { if (p.open) setTab(opening); }, [p.open, opening]);
  const online = p.rival.status === "online", checking = p.rival.status === "checking";
  const withoutAi = playsWithoutModel(p.rival.status, p.rival.offline);
  const soundOff = !p.prefs.sound;
  const resetSound = () => {
    const d = defaultPreferences();
    p.setMixer(() => ({ ...defaultMixer }));
    p.setPrefs(o => ({ ...o, music: d.music, effects: d.effects }));
    p.setVoicePrefs(v => ({ ...v, volume: defaultVoicePrefs.volume }));
  };
  const resetDisplay = () => {
    const d = defaultPreferences();
    p.setPrefs(o => ({ ...o, visuals: d.visuals, shake: d.shake, contrast: d.contrast, still: p.systemStill }));
    p.onQuality("auto");
    p.onSolidGlass(p.systemSolid);
  };
  const reset = tab === "sound" ? resetSound : tab === "display" ? resetDisplay : null;
  const noAi = p.rival.offline?.ai === false;
  const status = withoutAi ? { tone: "warn", text: noAi ? "AI off" : "Playing without AI" } : online ? { tone: "ok", text: "Connected" } : checking ? { tone: "ai", text: "Checking…" } : { tone: "err", text: "Not connected" };

  return <GlassDialog open={p.open} onClose={p.onClose} title="Settings" width={800} className="gs-window" initialFocus={`#gs-tab-${opening}`}
    footer={<>{reset ? <button type="button" className="gl-link gs-reset" onClick={reset}><RotateCcw size={17} strokeWidth={1.6} />Reset {tab === "sound" ? "sound" : "display"}</button> : <span />}<GlassButton variant="primary" className="gs-done" onClick={p.onClose}>Done</GlassButton></>}>
    <div className="gs-body">
      <nav className="gs-side"><GlassNav value={tab} items={nav} onChange={setTab} label="Settings sections" idPrefix="gs" /></nav>
      <div className="gs-panel" id="gs-panel" role="tabpanel" aria-labelledby={`gs-tab-${tab}`} key={tab}>
        <h3 className="gs-title">{NAV.find(n => n.id === tab)?.label}</h3>
        {tab === "hud" && <HudSettings still={p.prefs.still} onStill={() => p.setPrefs(o => ({ ...o, still: !o.still }))} onGlass={() => {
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
            {!p.hosted && <Level title="AI voices" value={p.voicePrefs.volume} step={0.05} disabled={soundOff} onChange={v => p.setVoicePrefs(o => ({ ...o, volume: v }))} />}
            <Level title="Interface" value={p.mixer.ui} disabled={soundOff} onChange={v => p.setMixer(m => ({ ...m, ui: v }))} />
          </section>
          <ToggleRow icon={<BookOpen size={19} strokeWidth={1.5} />} title="Cinematic narration" tip="The bard narrates the opening, each trial's arrival and the homecoming, once per voyage." on={p.mixer.narration} onChange={() => p.setMixer(m => ({ ...m, narration: !m.narration }))} />
          <ToggleRow icon={<Captions size={19} strokeWidth={1.5} />} title="Subtitles" tip="Narration, characters and the Oracle appear as subtitles while they speak." on={p.mixer.subtitles} onChange={() => p.setMixer(m => ({ ...m, subtitles: !m.subtitles }))} />
          {!p.hosted && <>
          <ToggleRow icon={<MessageSquareQuote size={19} strokeWidth={1.5} />} title="Live commentary" tip="The bard and your rival react as you play. Needs a connected model." on={p.voicePrefs.commentary} onChange={() => p.setVoicePrefs(v => ({ ...v, commentary: !v.commentary }))} />
          <Row icon={<Mic2 size={19} strokeWidth={1.5} />} title="Spoken voice" tip={voiceNotes[p.voiceStatus]}
            sub={`${voiceLabels[p.voiceStatus]}${p.voiceStatus === "loading" && p.voiceLoad.progress > 0 && p.voiceLoad.progress < 1 ? ` · ${Math.round(p.voiceLoad.progress * 100)}%${p.voiceLoad.sizeMb ? ` of ${p.voiceLoad.sizeMb} MB` : ""}` : ""}`}>
            <GlassButton className="gs-test" disabled={!p.voicePrefs.voice} onClick={p.onTestVoice}><Play size={15} strokeWidth={1.7} />Test</GlassButton>
            <Switch on={p.voicePrefs.voice} onChange={() => p.setVoicePrefs(v => ({ ...v, voice: !v.voice }))} label="Spoken voice" />
          </Row>
          </>}
        </>}

        {tab === "display" && <>
          <GlassAppearanceSettings solid={p.solidGlass || p.prefs.contrast} />
          <div className="gs-stack">
            <span className="gs-label">Graphics<InfoTip text={p.quality === "auto" ? `Automatic chose ${QUALITY_LABELS[p.resolved]} for this device.` : "Lite keeps the paintings still, without drifting light, particles or camera sway."} /></span>
            <Segmented label="Graphics" value={p.quality} onChange={p.onQuality} options={(Object.keys(QUALITY_LABELS) as QualityChoice[]).map(q => ({ id: q, label: q === "lite" ? "Lite" : QUALITY_LABELS[q] }))} />
            {p.quality === "auto" && <small className="gs-hint">Using {QUALITY_LABELS[p.resolved]} on this device</small>}
          </div>
          <div className="gs-mixer"><div className="gs-level"><span className="gs-row-icon" aria-hidden="true"><Sparkles size={18} strokeWidth={1.5} /></span><span className="gs-level-name">Particles & glow</span><Range value={p.prefs.visuals} step={0.05} label="Particles and glow" onChange={v => p.setPrefs(o => ({ ...o, visuals: v }))} /><output>{Math.round(p.prefs.visuals * 100)}%</output></div></div>
          <ToggleRow icon={<Wind size={19} strokeWidth={1.5} />} title="Reduced motion" tip={`Holds the scenes still and skips the films. Gameplay stays live.${p.systemStill ? " Your device asks for reduced motion; turn this off to see the motion anyway." : ""}`} on={p.prefs.still} onChange={() => p.setPrefs(o => ({ ...o, still: !o.still }))} />
          <ToggleRow icon={<Vibrate size={19} strokeWidth={1.5} />} title="Camera shake" tip="Screen movement on heavy impacts." on={p.prefs.shake} onChange={() => p.setPrefs(o => ({ ...o, shake: !o.shake }))} />
          <ToggleRow icon={<Layers size={19} strokeWidth={1.5} />} title="Reduce transparency" tip={`Solid panels instead of see-through glass.${p.systemSolid ? " Your device asks for reduced transparency (on Windows: Transparency effects is off); turn this off to see the glass anyway." : ""}`} on={p.solidGlass} onChange={() => p.onSolidGlass(!p.solidGlass)} />
          <ToggleRow icon={<Contrast size={19} strokeWidth={1.5} />} title="High contrast" tip="Brighter text and more solid panels." on={p.prefs.contrast} onChange={() => p.setPrefs(o => ({ ...o, contrast: !o.contrast }))} />
          {p.openWorld !== false && <OpenWorldSettings />}
          {p.showcase && <Row icon={<Clapperboard size={19} strokeWidth={1.5} />} title="Showcase films" tip="Watch Odysseus sail on to the next trial, or the Oracle’s key open a gate. Your voyage is unchanged.">{p.showcase}</Row>}
        </>}

        {tab === "ai" && !p.hosted && <>
          <div className="gs-connection gl-thin" data-tone={status.tone}>
            <div className="gs-connection-head">
              <span className="gs-connection-state"><i className="gl-dot" aria-hidden="true" /><b>{status.text}</b></span>
              <GlassButton disabled={checking} onClick={p.onCheck}>{checking ? <Loader2 size={16} className="gl-spin" /> : <RefreshCw size={16} strokeWidth={1.6} />}Test connection</GlassButton>
            </div>
            <p role="status" className="gs-connection-msg">{p.rival.message}</p>
            {online && <dl className="gs-facts">
              <div><dt>Commentary</dt><dd>{p.rival.commentary}</dd></div>
              {p.oracleOn && <div><dt>Oracle</dt><dd>{p.rival.oracle ?? p.rival.model}</dd></div>}
              {p.oracleOn && <div><dt>Library search</dt><dd>{p.rival.embedder ? `${p.rival.embedder} + BM25` : "BM25 keywords"}{p.rival.reranker ? `, reranked by ${p.rival.reranker}` : ""}</dd></div>}
              <div><dt>Voice</dt><dd>{voiceLabels[p.voiceStatus]}</dd></div>
            </dl>}
          </div>
          {p.rival.offline && (p.rival.offline.available || p.rival.offline.forced) && <ToggleRow icon={<BotOff size={19} strokeWidth={1.5} />} title="No AI, no internet" on={noAi}
            onChange={() => { if (p.rival.offline?.available && !checking) p.onAi(noAi); }} disabled={p.rival.offline.forced}
            sub={p.rival.offline.forced ? "Set in .env" : noAi ? "Every trial starts straight away" : undefined}
            tip="Play the game directly: no Oracle's question before a trial, no commentary and no Pythia, and no AI service is used. Your account and saved rounds still use your database. The rivals play by the game's rules as always; the Lotus race and hunt keep their trained rival, which runs in your browser." />}
          {p.rival.offline && (p.rival.offline.available || p.rival.offline.forced) && <ToggleRow icon={<WifiOff size={19} strokeWidth={1.5} />} title="No-internet mode" on={p.rival.offline.on}
            onChange={() => { if (p.rival.offline?.available && !checking && !noAi) p.onOffline(!p.rival.offline.on); }} disabled={p.rival.offline.forced || noAi}
            sub={p.rival.offline.forced ? "Set in .env" : noAi ? "On while the AI is off" : undefined}
            tip="Everything runs on this computer. With Ollama (qwen3:4b-instruct and embeddinggemma:300m) the AI runs here; with no model here, you play without AI: no Oracle's question and no commentary. Kaggle, Colab and remote voices are not used; your account and saved rounds still use your database." />}
          <ToggleRow icon={<KeyRound size={19} strokeWidth={1.5} />} title="The Oracle’s key" tip="Answer a question from Homer and the scholars before a trial counts." on={p.oracleOn && !noAi} onChange={p.onOracle} disabled={noAi} sub={noAi ? "No question while the AI is off" : undefined} />
          <details className="gl-disclosure"><summary><Cpu size={17} strokeWidth={1.5} />How to connect a model</summary><ol className="gs-steps">
            <li><b>Colab or Kaggle.</b> Run <code>farshore_model_server.ipynb</code> (the same file in <code>colab/</code> and <code>kaggle/</code>) on a GPU and paste the printed <code>FARSHORE_*</code> lines into <code>.env</code>. Both hosts run the same models, so either can take over when the other fails.</li>
            <li><b>This computer.</b> Install Ollama, run <code>ollama pull qwen3:4b-instruct</code>, set <code>FARSHORE_MODEL_URL=http://127.0.0.1:11434/v1/chat/completions</code> and <code>FARSHORE_MODEL_NAME=qwen3:4b-instruct</code> in <code>.env</code>, then restart the game server.</li>
            <li><b>Online accounts.</b> Add an OpenAI, Groq or OpenRouter connection under Account.</li>
            <li><b>No internet.</b> Turn on No-internet mode above. It needs no change to <code>.env</code>.</li>
            <li><b>No AI at all.</b> Turn on No AI, no internet above to play every trial straight away.</li>
          </ol></details>
          <p className="gs-note">The Lotus-Eaters race and hunt need no language model: their rival is a trained policy that runs in your browser.</p>
        </>}

        {tab === "about" && <div className="gs-about">
          <p className="gs-about-lead">FARSHORE adapts Homer’s <em>Odyssey</em> into eight trials.</p>
          <p className="gs-note">Progress saves in this browser, or to your account when signed in.</p>
          <div className="gs-actions"><GlassButton onClick={p.onCredits}>Credits</GlassButton><GlassLink href="/story-sources.md" target="_blank" rel="noreferrer">Story &amp; sources</GlassLink></div>
        </div>}
      </div>
    </div>
  </GlassDialog>;
}
