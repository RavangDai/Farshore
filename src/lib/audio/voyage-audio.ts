import { impulseResponse, type Space } from "./dsp.ts";
import { sounds, type SoundName } from "./sounds.ts";
import { bakeSound, type Baked } from "./bake.ts";
import { scenes, type LoopName, type SceneName } from "./ambience.ts";
import type { AudioFrame, Cue } from "./cues.ts";
import { LINES, SAMPLES, ambienceUrl, lineUrl, pickFormat, sampleUrl, tutorialUrl, type AudioFormat, type AudioPlace, type LineId, type LineKind, type SampleName } from "./library.ts";
import { IDENTITY, type IdentityShot } from "./soundscape.ts";
import { CUES, MOOD_CUE, STINGERS, scoreMix, stemUrl, stingerUrl, type CueId, type ScoreInput, type ScoreMix, type StemId, type StingerId } from "./score.ts";
import { compressorMakeup, duckGain, LEVELS, clipperCurve } from "./mix.ts";
import { voices } from "../arcade/rivals.ts";
import { playWithFx, type Playback } from "../speech/voice-fx.ts";

export type MusicMood = "title" | "voyage" | "danger" | "home";
export type AudioCue = "send" | "reply" | "costly" | "sail" | "select";
export type AudioSettings = {
  enabled: boolean;
  music: number;
  effects: number;
  quiet: boolean;
  mood: MusicMood;
  /** The mixer. Older screens leave these out and keep their original balance. */
  master?: number;
  ambience?: number;
  /** The recorded narration and character lines. */
  narration?: number;
  ui?: number;
};

export function musicMood(screen: string, encounter: string, finished: boolean, won: boolean): MusicMood {
  if (screen !== "play") return "title";
  if (finished) return won ? "home" : "danger";
  if (["ithaca", "nausicaa", "phaeacians", "reunion"].includes(encounter)) return "home";
  return ["cicones", "laestrygonians", "cyclops", "underworld", "sirens", "scylla", "cattle"].includes(encounter) ? "danger" : "voyage";
}

/** Every interface sound, one per purpose: a recipe rendered in code, an orchestral stinger, or both. */
export type UiSound = "hover" | "click" | "back" | "choose" | "toggle" | "open" | "close" | "locked" | "map" | "begin" | "difficulty" | "correct" | "wrong" | "unlock" | "chime";
export const UI_SOUNDS: Record<UiSound, { recipe?: SoundName; stinger?: StingerId; gap: number; gain?: number }> = {
  hover: { recipe: "ui-hover", gap: 0.09 },
  click: { recipe: "ui-click", gap: 0.05 },
  back: { recipe: "ui-back-latch", gap: 0.08 },
  choose: { recipe: "ui-choose", gap: 0.06 },
  toggle: { recipe: "ui-toggle", gap: 0.06 },
  open: { recipe: "ui-open", gap: 0.15 },
  close: { recipe: "ui-close", gap: 0.15 },
  locked: { recipe: "ui-locked", gap: 0.12 },
  map: { recipe: "parchment", gap: 0.6 },
  begin: { recipe: "gate-mechanism", stinger: "begin", gap: 1.5 },
  difficulty: { recipe: "ceremony", gap: 0.25 },
  correct: { stinger: "correct", gap: 0.5 },
  wrong: { stinger: "wrong", gap: 0.5 },
  unlock: { stinger: "unlock", gap: 1 },
  chime: { stinger: "chime", gap: 1 },
};
/** The older names the menus used; each now plays the sound for its purpose. */
const LEGACY_UI: Partial<Record<SampleName, UiSound>> = {
  "ui-hover": "hover", "ui-select": "click", "ui-back": "back", "glass-open": "open", "glass-close": "close",
  "checkpoint-complete": "chime", "checkpoint-locked": "locked",
};
/** Interface stingers play on the interface channel (they answer the player); the rest are score. */
const UI_STINGERS = new Set<StingerId>(["correct", "wrong", "unlock", "chime", "begin"]);

const volume = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const between = ([lo, hi]: [number, number]) => lo + Math.random() * (hi - lo);
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** The older screens name five cues; each is now a sound from the library. */
const legacyCues: Record<AudioCue, SoundName> = { send: "ui-confirm", reply: "reply", costly: "costly", sail: "sail", select: "ui-tick" };
/** Game events heard as an orchestral stinger instead of a recipe: the round won or lost. */
const STINGER_FOR: Partial<Record<SoundName, StingerId>> = { victory: "victory", defeat: "defeat" };
/** No more than this many copies of one sound at once (the oldest is cut), and this many overall. */
const PER_SOUND = 4, VOICES = 24;
const perSound: Partial<Record<SoundName, number>> = { ting: 12, "step-stone": 3, "giant-step": 3, "ui-hover": 2 };
/** Sounds a slider or held key could fire every frame start at most this often, in seconds. */
const minGap: Partial<Record<SoundName, number>> = { "bow-draw": 0.12, "glass-tick": 0.04, swish: 0.05 };
/** How much of each space's reverb the effects hear. */
const reverbSend: Record<Space, number> = { cave: 0.38, hall: 0.22, sea: 0.1, ethereal: 0.3, storm: 0.25 };
/** What actually started, for browser checks: a page that sets `window.__farshoreAudioLog = []` gets a record. */
function trace(kind: string, name: string) {
  const log = (globalThis as { __farshoreAudioLog?: unknown }).__farshoreAudioLog;
  if (Array.isArray(log)) log.push({ t: Math.round(performance.now()), kind, name });
}
/** Crossfade between two ambience loops, in seconds. */
const CROSSFADE = 2.4;
/** Decoded loops (score stems and ambience) kept in memory, in bytes; the least recently used go first. */
const LOOP_BUDGET = 200 * 1024 * 1024;
/** How fast each layer of the score follows the game (time constants, seconds). */
const STEM_RATE: Record<StemId, number> = { bed: 1.2, pulse: 0.9, drive: 0.45 };
const WRATH_WHISPERS: SampleName[] = ["whisper-wrath-1", "whisper-wrath-2", "whisper-wrath-3", "whisper-wrath-4"];

type Voice = { name: SoundName; source: AudioBufferSourceNode; ends: number };
type Bed = { source: AudioBufferSourceNode; gain: GainNode; level: number; drive?: LoopName };
type Loop = { place: AudioPlace; source: AudioBufferSourceNode; gain: GainNode; level: number };
/** A recorded line playing: one of the pack's (its LineId) or a "How to play" line ("tutorial:<id>"). */
type Narration = { id: string; kind: LineKind; playback: Playback };
type StemVoice = { source: AudioBufferSourceNode; gain: GainNode };
/** One cue of the score: its stems, started together and looping in step. */
type CueVoice = { id: CueId; out: GainNode; bed: GainNode; motion: GainNode; stems: Partial<Record<StemId, StemVoice>>; started: number; length: number };
export type NarrationResult = "done" | "stopped" | "refused";
export type SoundOptions = { gain?: number; pan?: number; rate?: number; delay?: number; distance?: number };

/**
 * Farshore's sound. Six channels (master, score, ambience, effects,
 * narration, interface) on one audio graph:
 *
 *   score, ambience, effects, interface → glue compressor ┐
 *   narration → speech leveller ──────────────────────────┴→ master → limiter → safety clipper
 *
 * The compressors' automatic make-up gain is cancelled (mix.ts), so a level
 * set here is the level heard. Whenever anyone speaks, the score dips 15 dB
 * (with a pocket cut where speech lives), the ambience 9 dB and the effects
 * 4 dB, and they return gradually once the voice ends. The score (score.ts)
 * is layered stems that open and close with the game's real tension; the
 * Sleeper's Wrath overlay, the narration underscore, the peril heartbeat and the
 * Sleeper's whispers sit on top. Gameplay effects are rendered in code
 * (sounds.ts); the audio pack's ambience, voice lines and samples load per
 * place, on demand.
 */
export class VoyageAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private effects: GainNode | null = null;
  private ambience: GainNode | null = null;
  private narrationBus: GainNode | null = null;
  private ui: GainNode | null = null;
  private scoreDuck: GainNode | null = null;
  private ambienceDuck: GainNode | null = null;
  private effectsDuck: GainNode | null = null;
  private uiDuck: GainNode | null = null;
  private speechCut: BiquadFilterNode | null = null;
  private airCut: BiquadFilterNode | null = null;
  private muffle: BiquadFilterNode | null = null;
  private hushScore: GainNode | null = null;
  private hushAmbience: GainNode | null = null;
  /** Under the score loop only: dips for the stingers, so the score makes room for them. */
  private stingerDuck: GainNode | null = null;
  private underscoreGain: GainNode | null = null;
  private wrathGain: GainNode | null = null;
  private send: GainNode | null = null;
  /** Each channel's reverb send, so the reverb follows that channel's volume. */
  private sends = new Map<AudioNode, GainNode>();
  private reverbs: { convolver: ConvolverNode; gain: GainNode }[] = [];
  private activeReverb = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sources = new Set<AudioScheduledSourceNode>();
  private buffers = new Map<string, AudioBuffer>();
  /** Renders ahead off the main thread; false once it has failed, and the page renders for itself. */
  private baker: Worker | false | null = null;
  /** What the worker still owes, each with those waiting for it. */
  private baking = new Map<string, (() => void)[]>();
  private voices: Voice[] = [];
  private lastStart = new Map<SoundName, number>();
  private lastUi = new Map<UiSound, number>();
  private uiRecent: number[] = [];
  private disposed = false;
  private settings: AudioSettings = { enabled: false, music: .35, effects: .55, quiet: false, mood: "title" };
  private wantedScene: SceneName = "sea";
  private scene: SceneName | null = null;
  /** The scene whose beds are being rendered. */
  private settingScene: SceneName | null = null;
  private beds: Bed[] = [];
  private shotsDue: number[] = [];
  private loops: Partial<Record<LoopName, number>> = {};
  private nextStep: Partial<Record<"giant" | "run" | "row" | "heart", number>> = {};
  private stride = 1;
  /** A rig sounds its own footfalls (see AudioFrame.stepsDriven): the clocked running steps stand down. */
  private stepsDriven = false;
  // ---- the audio pack and the score
  private format: AudioFormat | null = null;
  private samples = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private loopUse: string[] = [];
  private wantedAmbience: { place: AudioPlace; level: number; identity: boolean } | null = null;
  private ambienceLoop: Loop | null = null;
  private identityDue: number[] = [];
  private scoreInput: ScoreInput | null = null;
  private mix: ScoreMix | null = null;
  private playing: CueVoice | null = null;
  private cueLoading: CueId | null = null;
  private wrathLoop: StemVoice | null = null;
  private underscoreLoop: StemVoice | null = null;
  private underscoreUntil = 0;
  private tension = 0;
  private peril = 0;
  private wrathDue = 0;
  private hushUntil = 0;
  private narration: Narration | null = null;
  /** Bumped by stopNarration(): a line still loading when its screen is left never starts. */
  private narrationGen = 0;
  /** The voices speaking on this graph now (recorded lines and AI voices). */
  private speaking = new Set<number>();
  private speechToken = 0;
  private ducking = false;
  private stateListener: ((live: boolean) => void) | null = null;
  private visibility = () => this.apply();

  async unlock() {
    if (this.disposed) return;
    if (!this.context) this.build(new AudioContext());
    await this.context!.resume();
    this.apply();
  }

  private build(ctx: AudioContext) {
    this.context = ctx;
    const gain = (value = 1) => { const g = ctx.createGain(); g.gain.value = value; return g; };
    // The channels. Created first and second: the score, then the effects (the settings' two volumes).
    this.music = gain(0);
    this.effects = gain(0);
    this.master = gain(0);
    this.ambience = gain(0);
    this.narrationBus = gain(0);
    this.ui = gain(0);
    this.scoreDuck = gain(); this.ambienceDuck = gain(); this.effectsDuck = gain(); this.uiDuck = gain();
    this.hushScore = gain(); this.hushAmbience = gain();
    this.stingerDuck = gain(); this.underscoreGain = gain(0); this.wrathGain = gain(0);
    this.send = gain(0);

    // Glue for everything but speech, then the master, a limiter and a safety clipper.
    const glue = ctx.createDynamicsCompressor(), glueTrim = gain(), leveller = ctx.createDynamicsCompressor(), levellerTrim = gain();
    const limiter = ctx.createDynamicsCompressor(), limiterTrim = gain(), clipper = ctx.createWaveShaper();
    const set = (c: DynamicsCompressorNode, s: { threshold: number; ratio: number; attack: number; release: number }, trim: GainNode) => {
      c.threshold.value = s.threshold; c.knee.value = 0; c.ratio.value = s.ratio; c.attack.value = s.attack; c.release.value = s.release;
      trim.gain.value = 1 / compressorMakeup(s.threshold, s.ratio);
    };
    set(glue, LEVELS.glue, glueTrim);
    set(leveller, LEVELS.leveller, levellerTrim);
    set(limiter, LEVELS.limiter, limiterTrim);
    clipper.curve = clipperCurve() as Float32Array<ArrayBuffer>;
    clipper.oversample = "2x";
    const mixBus = gain(), voiceSum = gain();
    mixBus.connect(glue); glue.connect(glueTrim); glueTrim.connect(this.master);
    voiceSum.connect(leveller); leveller.connect(levellerTrim); levellerTrim.connect(this.master);
    this.master.connect(limiter); limiter.connect(limiterTrim); limiterTrim.connect(clipper); clipper.connect(ctx.destination);

    // The score: its loop, stingers and overlays, then the duck, the speech pocket, the peril muffle and the hush.
    this.speechCut = ctx.createBiquadFilter(); this.speechCut.type = "peaking"; this.speechCut.frequency.value = 2400; this.speechCut.Q.value = 0.9; this.speechCut.gain.value = 0;
    this.airCut = ctx.createBiquadFilter(); this.airCut.type = "peaking"; this.airCut.frequency.value = 4800; this.airCut.Q.value = 0.8; this.airCut.gain.value = 0;
    this.muffle = ctx.createBiquadFilter(); this.muffle.type = "lowpass"; this.muffle.frequency.value = 20000; this.muffle.Q.value = 0.6;
    this.stingerDuck.connect(this.music);
    this.wrathGain.connect(this.music);
    this.music.connect(this.scoreDuck);
    this.scoreDuck.connect(this.speechCut);
    this.underscoreGain.connect(this.speechCut);
    this.speechCut.connect(this.airCut); this.airCut.connect(this.muffle); this.muffle.connect(this.hushScore); this.hushScore.connect(mixBus);
    // A little space around the score, with bounded feedback.
    const echo = ctx.createDelay(1), feedback = gain(.12), filter = ctx.createBiquadFilter();
    echo.delayTime.value = .31; filter.type = "lowpass"; filter.frequency.value = 1700;
    this.hushScore.connect(echo); echo.connect(filter); filter.connect(feedback); feedback.connect(echo); feedback.connect(mixBus);
    this.effects.connect(this.effectsDuck); this.effectsDuck.connect(mixBus);
    this.ambience.connect(this.ambienceDuck); this.ambienceDuck.connect(this.hushAmbience); this.hushAmbience.connect(mixBus);
    this.ui.connect(this.uiDuck); this.uiDuck.connect(mixBus);
    this.narrationBus.connect(voiceSum);
    // Two reverbs, so a change of scene can crossfade between spaces.
    for (const bus of [this.effects, this.ambience, this.ui]) { const s = gain(0); s.connect(this.send); this.sends.set(bus, s); }
    for (let i = 0; i < 2; i++) {
      const convolver = ctx.createConvolver(), level = gain(0);
      this.send.connect(convolver); convolver.connect(level); level.connect(this.effectsDuck);
      this.reverbs.push({ convolver, gain: level });
    }
    ctx.addEventListener?.("statechange", () => this.stateListener?.(this.live));
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.visibility);
    this.format = pickFormat(type => (typeof Audio === "undefined" ? "" : new Audio().canPlayType(type)));
    // The interface stingers every screen may need.
    for (const id of UI_STINGERS) void this.load(stingerUrl(id, this.format));
  }

  /** True while sound is actually reaching the speakers (unlocked by a gesture, enabled, the tab visible). */
  get live() { return this.running(); }
  /** Told when `live` changes, e.g. once the first gesture has unlocked audio. */
  onState(listener: ((live: boolean) => void) | null) { this.stateListener = listener; }
  get narrating(): string | null { return this.narration?.id ?? null; }

  update(settings: AudioSettings) {
    const was = this.running();
    this.settings = { ...settings, music: volume(settings.music), effects: volume(settings.effects) };
    this.apply();
    if (was !== this.running()) this.stateListener?.(this.running());
  }

  /** Sound for one simulation step: what was heard, the continuous loops, and where we are. */
  frame(frame: AudioFrame) {
    this.stepsDriven = !!frame.stepsDriven;
    this.setScene(frame.scene);
    this.setLoops(frame.loops);
    this.play(frame.cues);
  }

  play(cues: Cue[]) {
    if (!this.running()) return;
    for (const cue of cues) {
      const stinger = STINGER_FOR[cue.sound];
      if (stinger) this.stinger(stinger, { delay: cue.delay });
      else this.start(cue.sound, this.effects!, cue);
    }
  }

  cue(cue: AudioCue) {
    this.play([{ sound: legacyCues[cue], gain: cue === "select" ? 0.7 : 1 }]);
  }

  /** The Cyclops' closeness, 0..1, as the older screens report it. */
  setIntensity(level: number) {
    this.setLoops({ ...this.loops, giant: level });
  }

  setLoops(loops: Partial<Record<LoopName, number>>) {
    this.loops = Object.fromEntries(Object.entries(loops).map(([k, v]) => [k, volume(v ?? 0)]));
    const ctx = this.context;
    if (ctx) for (const bed of this.beds) if (bed.drive) bed.gain.gain.setTargetAtTime(bed.level * (0.35 + 0.65 * (this.loops[bed.drive] ?? 0)), ctx.currentTime, 0.3);
  }

  setScene(scene: SceneName) {
    this.wantedScene = scene;
    if (this.running() && this.scene !== scene) this.startScene();
  }

  /**
   * Renders sounds ahead of time, a few at a time while the page is idle.
   * Resolves once every variant is rendered, or at once when there is no audio
   * to render them for. One recipe can take a third of a second, so a screen
   * that plays them in its frames waits for this behind a loading screen.
   */
  prepare(names: SoundName[]): Promise<void> {
    const queue = names.flatMap(name => Array.from({ length: sounds[name].variants }, (_, v) => [name, v] as const));
    const worker = this.context ? this.openBaker() : null;
    if (worker) return Promise.all(queue.map(([name, variant]) => this.bakeAhead(worker, name, variant))).then(() => undefined);
    return new Promise(resolve => {
      const step = () => {
        if (this.disposed || !this.context) { resolve(); return; }
        const started = performance.now();
        while (queue.length && performance.now() - started < 8) {
          const [name, variant] = queue.shift()!;
          this.buffer(name, variant);
        }
        if (queue.length) setTimeout(step, 16);
        else resolve();
      };
      setTimeout(step, 0);
    });
  }

  private openBaker(): Worker | null {
    if (this.baker !== null) return this.baker || null;
    if (typeof Worker === "undefined") { this.baker = false; return null; }
    try {
      const worker = new Worker(new URL("./bake-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<{ name: SoundName; variant: number; channels: Float32Array<ArrayBuffer>[] | null; rate: number }>) => {
        const { name, variant, channels, rate } = e.data, key = `${name}:${variant}`;
        if (channels && this.context && !this.buffers.has(key)) this.keep(key, { channels, rate });
        this.settle(key);
      };
      // Nothing is lost: whatever it owed is rendered by the page when it is first needed.
      worker.onerror = () => { worker.terminate(); this.baker = false; for (const key of [...this.baking.keys()]) this.settle(key); };
      this.baker = worker;
      return worker;
    } catch {
      this.baker = false;
      return null;
    }
  }

  private bakeAhead(worker: Worker, name: SoundName, variant: number): Promise<void> {
    const key = `${name}:${variant}`;
    if (this.buffers.has(key)) return Promise.resolve();
    return new Promise(resolve => {
      const waiting = this.baking.get(key);
      if (waiting) { waiting.push(resolve); return; }
      this.baking.set(key, [resolve]);
      worker.postMessage({ name, variant, sampleRate: this.context!.sampleRate });
    });
  }

  private settle(key: string) {
    const waiting = this.baking.get(key);
    this.baking.delete(key);
    waiting?.forEach(done => done());
  }

  // ---------------------------------------------------------------- the score

  /**
   * What the score should do: the screen, the trial, how it ended, Divine
   * Wrath. Tension and peril come from the simulation
   * (setTension, setPeril). The same cue only changes its layers; a new cue
   * crossfades in. `null` returns to the older screens' mood.
   */
  setScore(input: ScoreInput | null) {
    this.scoreInput = input;
    this.refreshScore();
  }

  /** How tense the moment is, 0..1, from the simulation (a closing pursuer, the whirlpool's pull): opens the score's drive. */
  setTension(level: number) {
    const was = this.tension > 0.06;
    this.tension = volume(level);
    if (was !== this.tension > 0.06) trace("tension", this.tension > 0.06 ? "on" : "off");
    this.refreshScore();
  }

  /** How near the player is to losing, 0..1: the score thins and muffles and a heartbeat rises. */
  setPeril(level: number) {
    const was = this.peril > 0.3;
    this.peril = volume(level);
    if (was !== this.peril > 0.3) trace("peril", this.peril > 0.3 ? "on" : "off");
    this.refreshScore();
  }

  /** One orchestral moment, over a score that dips to make room for it. */
  stinger(id: StingerId, { delay = 0, gain = 1 }: { delay?: number; gain?: number } = {}) {
    if (!this.running() || !this.format) return;
    const url = stingerUrl(id, this.format), asked = performance.now();
    const go = (buffer: AudioBuffer) => {
      if (!this.running()) return;
      const ctx = this.context!, source = ctx.createBufferSource(), level = ctx.createGain(), at = ctx.currentTime + Math.max(0, delay);
      source.buffer = buffer;
      level.gain.value = STINGERS[id].gain * gain;
      source.connect(level);
      const onUi = UI_STINGERS.has(id);
      level.connect(onUi ? this.ui! : this.music!);
      if (!onUi && this.stingerDuck) {
        const g = this.stingerDuck.gain;
        this.hold(g, at);
        g.setTargetAtTime(0.32, at, 0.08);
        g.setTargetAtTime(1, at + buffer.duration * 0.7, 0.9);
      }
      this.track(source, () => level.disconnect());
      source.start(at);
      trace(onUi ? "ui" : "stinger", id);
    };
    const cached = this.samples.get(url);
    if (cached) go(cached);
    else void this.load(url).then(buffer => { if (buffer && performance.now() - asked < 600) go(buffer); });
  }

  /** Fetches a cue's stems before its screen arrives. */
  preloadScore(cue: CueId) {
    if (!this.context || !this.format) return;
    for (const stem of CUES[cue].stems) void this.load(stemUrl(cue, stem, this.format), true);
  }

  private refreshScore() {
    const mix = this.scoreInput ? scoreMix({ ...this.scoreInput, tension: this.tension, peril: this.peril }) : MOOD_CUE[this.settings.mood];
    this.mix = mix;
    if (this.running()) this.applyScore();
  }

  private stemLevel(stem: StemId) {
    return this.mix?.stems[stem] ?? 0;
  }

  private applyScore() {
    const mix = this.mix, ctx = this.context!;
    if (!mix) return;
    const now = ctx.currentTime;
    const playing = this.playing;
    if (playing?.id === mix.cue) {
      for (const stem of CUES[mix.cue].stems) {
        const gain = playing.stems[stem]?.gain.gain, level = this.stemLevel(stem);
        if (!gain) continue;
        const rate = STEM_RATE[stem];
        gain.setTargetAtTime(level, now, rate);
      }
    } else if (this.cueLoading !== mix.cue) this.startCue(mix.cue);
    // Near defeat the score closes down to a muffled 700 Hz; a fresh screen opens it again.
    this.muffle!.frequency.setTargetAtTime(18000 * Math.pow(700 / 18000, mix.muffle), now, 0.6);
    this.applyWrath(mix.wrath);
  }

  private startCue(id: CueId) {
    const format = this.format!, cue = CUES[id];
    this.cueLoading = id;
    const loads = cue.stems.map(stem => this.load(stemUrl(id, stem, format), true).then(buffer => ({ stem, buffer })));
    // The bed starts the cue; stems that arrive later join in step with it.
    const begin = (bed: AudioBuffer) => {
      if (this.mix?.cue !== id || !this.running() || this.playing?.id === id) return;
      const ctx = this.context!, out = ctx.createGain(), bedGroup = ctx.createGain(), motion = ctx.createGain();
      out.gain.value = 0;
      out.gain.setTargetAtTime(1, ctx.currentTime, 0.9);
      bedGroup.connect(out); motion.connect(out); out.connect(this.stingerDuck!);
      const voice: CueVoice = { id, out, bed: bedGroup, motion, stems: {}, started: ctx.currentTime + 0.05, length: bed.duration };
      this.retireCue(this.playing);
      this.playing = voice;
      this.cueLoading = null;
      this.applyNarrationLayers();
      trace("music", id);
      for (const load of loads) void load.then(({ stem, buffer }) => { if (buffer) this.joinStem(voice, stem, buffer); });
    };
    void loads[0].then(({ buffer }) => { if (buffer) begin(buffer); else if (this.cueLoading === id) this.cueLoading = null; });
  }

  private joinStem(voice: CueVoice, stem: StemId, buffer: AudioBuffer) {
    if (this.playing !== voice || voice.stems[stem] || !this.running()) return;
    const ctx = this.context!, source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(this.stemLevel(stem), ctx.currentTime, Math.min(0.8, STEM_RATE[stem]));
    source.connect(gain);
    gain.connect(stem === "bed" ? voice.bed : voice.motion);
    const at = Math.max(ctx.currentTime, voice.started), offset = ((at - voice.started) % voice.length + voice.length) % voice.length;
    this.track(source, () => gain.disconnect());
    source.start(at, offset);
    voice.stems[stem] = { source, gain };
  }

  private retireCue(voice: CueVoice | null) {
    if (!voice) return;
    const ctx = this.context!, now = ctx.currentTime;
    this.hold(voice.out.gain, now);
    voice.out.gain.setTargetAtTime(0, now, 0.9);
    for (const stem of Object.values(voice.stems)) { try { stem.source.stop(now + 4.5); } catch { /* Already stopped. */ } }
    setTimeout(() => voice.out.disconnect(), 5000);
  }

  /** The Sleeper's Wrath overlay: a tempo-less drone under any cue, rising with tension. */
  private applyWrath(level: number) {
    const ctx = this.context!, now = ctx.currentTime;
    this.wrathGain!.gain.setTargetAtTime(level, now, level > 0 ? 1.5 : 0.8);
    if (level > 0 && !this.wrathLoop) {
      this.wrathLoop = { source: null as unknown as AudioBufferSourceNode, gain: this.wrathGain! };
      const mine = this.wrathLoop;
      void this.load(stemUrl("wrath", "bed", this.format!), true).then(buffer => {
        if (!buffer || this.wrathLoop !== mine || !this.running()) { if (this.wrathLoop === mine) this.wrathLoop = null; return; }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(this.wrathGain!);
        this.track(source);
        source.start(ctx.currentTime, Math.random() * buffer.duration);
        mine.source = source;
        trace("music", "wrath");
      });
      this.wrathDue = now + between([6, 11]);
    } else if (level === 0 && this.wrathLoop) {
      const loop = this.wrathLoop;
      this.wrathLoop = null;
      try { loop.source?.stop(now + 3); } catch { /* Already stopped. */ }
    }
  }

  /** Under a chapter narration the score's motion steps back and a warm underscore holds the bard up. */
  private applyNarrationLayers() {
    const ctx = this.context;
    if (!ctx) return;
    const now = ctx.currentTime, telling = this.narration?.kind === "narration";
    this.playing?.motion.gain.setTargetAtTime(telling ? 0.3 : 1, now, telling ? 0.5 : 1.4);
    this.underscoreGain!.gain.setTargetAtTime(telling ? 0.55 * this.scoreVolume() : 0, now, telling ? 0.8 : 1.6);
    if (telling) {
      this.underscoreUntil = Infinity;
      if (!this.underscoreLoop) {
        const mine: StemVoice = { source: null as unknown as AudioBufferSourceNode, gain: this.underscoreGain! };
        this.underscoreLoop = mine;
        void this.load(stemUrl("underscore", "bed", this.format!), true).then(buffer => {
          if (!buffer || this.underscoreLoop !== mine || !this.running()) { if (this.underscoreLoop === mine) this.underscoreLoop = null; return; }
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.loop = true;
          source.connect(this.underscoreGain!);
          this.track(source);
          source.start(ctx.currentTime);
          mine.source = source;
          trace("music", "underscore");
        });
      }
    } else if (this.underscoreLoop && this.underscoreUntil === Infinity) this.underscoreUntil = now + 12;
  }

  private scoreVolume() {
    return this.settings.enabled && !this.settings.quiet ? this.settings.music * LEVELS.ref.score : 0;
  }

  // ------------------------------------------------------------ the audio pack

  /** The ambience loop for a place, and whether its identity one-shots play (menus) or only those meant for play. */
  setAmbience(place: AudioPlace | null, { level = 1, identity = true }: { level?: number; identity?: boolean } = {}) {
    const changed = place !== this.wantedAmbience?.place || identity !== this.wantedAmbience?.identity;
    this.wantedAmbience = place ? { place, level: volume(level), identity } : null;
    if (changed && place && this.context) this.identityDue = IDENTITY[place].map(s => this.context!.currentTime + between(s.every) * 0.6);
    if (this.running()) this.applyAmbience();
  }

  /** Fetches the ambience, voice lines and samples a place will need, so they are ready when the screen arrives. */
  preload(place: AudioPlace, lines: LineId[] = []) {
    if (!this.context || !this.format) return;
    void this.load(ambienceUrl(place, this.format), true);
    for (const line of lines) void this.load(lineUrl(line, this.format));
    for (const shot of IDENTITY[place]) for (const s of [shot.sample, shot.then?.sample, ...(shot.samples ?? [])]) if (s) void this.load(sampleUrl(s, this.format));
  }

  /** Plays one of the pack's sampled effects on its own channel. */
  sample(name: SampleName, { gain = 1, pan = 0, rate = 1, delay = 0, distance = 0 }: SoundOptions = {}) {
    if (!this.running() || !this.format) return;
    const url = sampleUrl(name, this.format), cached = this.samples.get(url);
    const go = (buffer: AudioBuffer) => {
      if (!this.running()) return;
      const spec = SAMPLES[name];
      const bus = spec.bus === "music" ? this.music! : spec.bus === "ambience" ? this.ambience! : spec.bus === "ui" ? this.ui! : this.effects!;
      this.voice(buffer, bus, { gain: spec.gain * gain, pan, rate, delay, distance, reverb: spec.bus === "sfx" || spec.bus === "ambience" });
      trace(spec.bus, name);
    };
    if (cached) go(cached);
    else {
      // A sample still loading plays if it arrives within a moment; a late one would mean nothing.
      const asked = performance.now();
      void this.load(url).then(buffer => { if (buffer && performance.now() - asked < 350) go(buffer); });
    }
  }

  /**
   * An interface sound for its purpose, rate-limited so a quick pointer cannot
   * chatter, a little different each time, and softer when the same sound
   * repeats in quick succession, so it never nags.
   */
  uiSound(name: UiSound | SampleName, gain = 1) {
    if (!this.context) return;
    const id = (name in UI_SOUNDS ? name : LEGACY_UI[name as SampleName]) as UiSound | undefined;
    if (!id) return;
    const spec = UI_SOUNDS[id], now = this.context.currentTime;
    if (now - (this.lastUi.get(id) ?? -Infinity) < spec.gap) return;
    this.lastUi.set(id, now);
    this.uiRecent = [...this.uiRecent.filter(t => now - t < 2.5), now];
    const weary = Math.max(0.5, 1 - 0.07 * Math.max(0, this.uiRecent.length - 3));
    if (!this.running()) return;
    if (spec.recipe) this.start(spec.recipe, this.ui!, { gain: (spec.gain ?? 1) * gain * weary, reverb: 0.4 });
    if (spec.stinger) this.stinger(spec.stinger, { gain: gain * weary });
    trace("ui", id);
  }

  private speechBegin() {
    const token = ++this.speechToken;
    this.speaking.add(token);
    this.updateDuck();
    return token;
  }

  private speechEnd(token: number) {
    if (!this.speaking.delete(token)) return;
    this.updateDuck();
  }

  /**
   * Speaks one of the pack's recorded lines through its character's voice
   * chain (EQ, reverb, chorus) on the narration channel. A chapter narration
   * may cut short a character line; anything else waits its turn
   * and is refused. Resolves when the line ends, is stopped, or is refused.
   */
  async narrate(id: LineId, { onStart }: { onStart?: () => void } = {}): Promise<NarrationResult> {
    if (!this.running() || !this.format) return "refused";
    const line = LINES[id];
    return this.speakRecorded(id, line.kind, lineUrl(id, this.format), voices[line.voice].fx, onStart);
  }

  /**
   * Speaks one line of a trial's narrated "How to play" in the bard's voice,
   * as a chapter narration (the score steps back under it). The player chose
   * to watch, so it cuts short whatever recorded line was playing.
   */
  async tutorial(id: string, { onStart }: { onStart?: () => void } = {}): Promise<NarrationResult> {
    if (!this.running() || !this.format) return "refused";
    if (this.narration) this.stopNarration();
    return this.speakRecorded(`tutorial:${id}`, "narration", tutorialUrl(id, this.format), voices.bard.fx, onStart);
  }

  /** Fetches and decodes a film's lines ahead of it, so each starts on cue. */
  preloadTutorial(ids: string[]) {
    if (!this.context || !this.format) return;
    for (const id of ids) void this.load(tutorialUrl(id, this.format));
  }

  private async speakRecorded(id: string, kind: LineKind, url: string, fx: (typeof voices)["bard"]["fx"], onStart?: () => void): Promise<NarrationResult> {
    if (this.narration) {
      if (kind !== "narration" || this.narration.kind === "narration") return "refused";
      this.stopNarration();
    }
    const gen = this.narrationGen;
    const buffer = await this.load(url);
    if (!buffer || !this.running() || this.narration || gen !== this.narrationGen) return "refused";
    const ctx = this.context!;
    const playback = playWithFx(ctx, buffer, fx, 1, this.narrationBus!);
    const mine: Narration = { id, kind, playback };
    const token = this.speechBegin();
    this.narration = mine;
    this.applyNarrationLayers();
    onStart?.();
    trace("voice", id);
    let stopped = false;
    const stop = playback.stop.bind(playback);
    playback.stop = () => { stopped = true; stop(); this.speechEnd(token); };
    await playback.done;
    this.speechEnd(token);
    if (this.narration === mine) { this.narration = null; this.applyNarrationLayers(); }
    return stopped ? "stopped" : "done";
  }

  /** What the mix is doing now, for browser checks (development hooks only). */
  debug() {
    const ctx = this.context;
    if (!ctx) return null;
    const stems = Object.fromEntries(Object.entries(this.playing?.stems ?? {}).map(([k, v]) => [k, +v.gain.gain.value.toFixed(3)]));
    return {
      state: ctx.state, time: +ctx.currentTime.toFixed(2), cue: this.playing?.id ?? null, stems, motion: +(this.playing?.motion.gain.value ?? 0).toFixed(3),
      scoreDuckDb: +(20 * Math.log10(Math.max(1e-6, this.scoreDuck!.gain.value))).toFixed(1),
      ambienceDuckDb: +(20 * Math.log10(Math.max(1e-6, this.ambienceDuck!.gain.value))).toFixed(1),
      effectsDuckDb: +(20 * Math.log10(Math.max(1e-6, this.effectsDuck!.gain.value))).toFixed(1),
      pocketDb: +this.speechCut!.gain.value.toFixed(1), muffleHz: Math.round(this.muffle!.frequency.value),
      wrath: +this.wrathGain!.gain.value.toFixed(3), underscore: +this.underscoreGain!.gain.value.toFixed(3),
      speaking: this.speaking.size, tension: this.tension, peril: this.peril, narrating: this.narration?.id ?? null,
      decodedMb: +([...this.samples.values()].reduce((n, b) => n + b.length * b.numberOfChannels * 4, 0) / 1048576).toFixed(1),
    };
  }

  stopNarration() {
    this.narrationGen++;
    const current = this.narration;
    this.narration = null;
    current?.playback.stop();
    this.applyNarrationLayers();
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.narration?.playback.stop();
    this.narration = null;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.visibility);
    for (const source of this.sources) { try { source.stop(); } catch { /* Already stopped. */ } }
    this.sources.clear();
    if (this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
    this.context = null;
    if (this.baker) this.baker.terminate();
    this.baker = false;
    for (const key of [...this.baking.keys()]) this.settle(key);
    this.samples.clear();
    this.loading.clear();
  }

  private hidden() {
    return typeof document !== "undefined" && document.visibilityState === "hidden";
  }

  private running() {
    return !!this.context && !this.disposed && this.settings.enabled && !this.settings.quiet && !this.hidden() && this.context.state === "running";
  }

  private track(source: AudioScheduledSourceNode, cleanup: () => void = () => {}) {
    this.sources.add(source);
    source.onended = () => { source.disconnect(); this.sources.delete(source); cleanup(); };
  }

  /** Freezes a parameter where it is now, so a new ramp starts from there and never jumps. */
  private hold(param: AudioParam, at: number) {
    const value = param.value;
    param.cancelScheduledValues(at);
    param.setValueAtTime(value, at);
  }

  /** Fetches and decodes a file once; loops share a least-recently-used cache bounded by memory. */
  private load(url: string, loop = false): Promise<AudioBuffer | null> {
    const ctx = this.context;
    if (!ctx) return Promise.resolve(null);
    if (loop) this.loopUse = [...this.loopUse.filter(u => u !== url), url];
    const cached = this.samples.get(url);
    if (cached) return Promise.resolve(cached);
    let pending = this.loading.get(url);
    if (!pending) {
      pending = fetch(url)
        .then(r => (r.ok ? r.arrayBuffer() : null))
        .then(bytes => (bytes && this.context ? this.context.decodeAudioData(bytes) : null))
        .then(buffer => {
          if (buffer && !this.disposed) {
            this.samples.set(url, buffer);
            if (loop) this.evictLoops();
          }
          return buffer;
        })
        .catch(() => null)
        .finally(() => this.loading.delete(url));
      this.loading.set(url, pending);
    }
    return pending;
  }

  private evictLoops() {
    const playing = new Set<AudioBuffer | null>([this.ambienceLoop?.source.buffer ?? null, this.wrathLoop?.source?.buffer ?? null, this.underscoreLoop?.source?.buffer ?? null, ...Object.values(this.playing?.stems ?? {}).map(s => s.source.buffer)]);
    const size = (u: string) => { const b = this.samples.get(u); return b ? b.length * b.numberOfChannels * 4 : 0; };
    let total = this.loopUse.reduce((sum, u) => sum + size(u), 0);
    for (const url of [...this.loopUse]) {
      if (total <= LOOP_BUDGET) break;
      const buffer = this.samples.get(url);
      if (!buffer || playing.has(buffer)) continue;
      total -= size(url);
      this.samples.delete(url);
      this.loopUse = this.loopUse.filter(u => u !== url);
    }
  }

  /** Starts a looping place sound at a random point, fading it in, through `via`. */
  private startLoop(place: AudioPlace, buffer: AudioBuffer, level: number, via: AudioNode): Loop {
    const ctx = this.context!, source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(level, ctx.currentTime, CROSSFADE / 3);
    source.connect(gain);
    gain.connect(via);
    this.track(source, () => gain.disconnect());
    source.start(ctx.currentTime, Math.random() * buffer.duration);
    return { place, source, gain, level };
  }

  private retireLoop(loop: Loop | null) {
    if (!loop) return;
    const ctx = this.context!;
    loop.gain.gain.setTargetAtTime(0, ctx.currentTime, CROSSFADE / 3);
    try { loop.source.stop(ctx.currentTime + CROSSFADE * 1.6); } catch { /* Already stopped. */ }
  }

  private applyAmbience() {
    const want = this.wantedAmbience, ctx = this.context!;
    if (!want) { this.retireLoop(this.ambienceLoop); this.ambienceLoop = null; return; }
    if (this.ambienceLoop?.place === want.place) {
      if (this.ambienceLoop.level !== want.level) { this.ambienceLoop.level = want.level; this.ambienceLoop.gain.gain.setTargetAtTime(want.level, ctx.currentTime, 0.8); }
      return;
    }
    void this.load(ambienceUrl(want.place, this.format!), true).then(buffer => {
      const now = this.wantedAmbience;
      if (!buffer || !now || now.place !== want.place || !this.running() || this.ambienceLoop?.place === want.place) return;
      this.retireLoop(this.ambienceLoop);
      this.ambienceLoop = this.startLoop(want.place, buffer, now.level, this.ambience!);
      trace("ambience", want.place);
    });
  }

  /** Whether a recorded line is speaking. */
  private updateDuck() {
    const ctx = this.context;
    if (!ctx) return;
    const on = this.speaking.size > 0;
    if (on === this.ducking) return;
    this.ducking = on;
    const now = ctx.currentTime;
    const ramp = (param: AudioParam, target: number) => {
      this.hold(param, now);
      // Down quickly under the first word; back up gently, after a breath, once the voice has finished.
      if (on) param.setTargetAtTime(target, now, LEVELS.duck.attack);
      else param.setTargetAtTime(target, now + LEVELS.duck.hold, LEVELS.duck.release);
    };
    ramp(this.scoreDuck!.gain, on ? duckGain(LEVELS.duck.score) : 1);
    ramp(this.ambienceDuck!.gain, on ? duckGain(LEVELS.duck.ambience) : 1);
    ramp(this.effectsDuck!.gain, on ? duckGain(LEVELS.duck.effects) : 1);
    ramp(this.uiDuck!.gain, on ? duckGain(LEVELS.duck.ui) : 1);
    ramp(this.speechCut!.gain, on ? LEVELS.duck.pocket : 0);
    ramp(this.airCut!.gain, on ? LEVELS.duck.air : 0);
    trace("duck", on ? "on" : "off");
  }

  private apply() {
    const ctx = this.context;
    if (!ctx || this.disposed) return;
    const active = this.settings.enabled && !this.settings.quiet;
    const s = this.settings, master = s.master ?? 1, ref = LEVELS.ref, now = ctx.currentTime;
    this.master!.gain.setTargetAtTime(active ? master : 0, now, .05);
    this.music!.gain.setTargetAtTime(active ? s.music * ref.score : 0, now, .16);
    this.effects!.gain.setTargetAtTime(active ? s.effects * ref.effects : 0, now, .03);
    this.ambience!.gain.setTargetAtTime(active ? (s.ambience ?? s.effects * 0.7) * ref.ambience : 0, now, .3);
    this.narrationBus!.gain.setTargetAtTime(active ? (s.narration ?? 1) * ref.voice : 0, now, .05);
    this.ui!.gain.setTargetAtTime(active ? (s.ui ?? s.effects) * ref.ui : 0, now, .03);
    this.send!.gain.setTargetAtTime(active ? 1 : 0, now, .03);
    this.sends.get(this.effects!)?.gain.setTargetAtTime(active ? s.effects * ref.effects : 0, now, .03);
    this.sends.get(this.ambience!)?.gain.setTargetAtTime(active ? (s.ambience ?? s.effects * 0.7) * ref.ambience : 0, now, .3);
    this.sends.get(this.ui!)?.gain.setTargetAtTime(active ? (s.ui ?? s.effects) * ref.ui : 0, now, .03);
    if (!active || this.hidden()) {
      // Muted, or the tab is in the background: nothing plays and the audio clock stops.
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      void ctx.suspend().catch(() => {});
      return;
    }
    // resume() only occurs here after a context was unlocked by a player gesture.
    if (ctx.state === "suspended") void ctx.resume().then(() => this.apply()).catch(() => {});
    if (ctx.state !== "running") return;
    this.refreshScore();
    this.applyNarrationLayers();
    this.applyAmbience();
    if (this.scene !== this.wantedScene) this.startScene();
    if (!this.timer) {
      this.schedule();
      this.timer = setInterval(() => this.schedule(), 100);
    }
  }

  /** A rendered variant of a sound, made the first time it is needed. */
  private buffer(name: SoundName, variant: number) {
    const key = `${name}:${variant}`, cached = this.buffers.get(key);
    if (cached) return cached;
    return this.keep(key, bakeSound(name, variant, this.context!.sampleRate));
  }

  private keep(key: string, { channels, rate }: Baked) {
    const buffer = this.context!.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((channel, i) => buffer.getChannelData(i).set(channel));
    this.buffers.set(key, buffer);
    return buffer;
  }

  /** A variant to play now: one that is ready if there is one. A long sound the worker still owes is left out rather than waited for, because rendering it here would stop the game. */
  private ready(name: SoundName): AudioBuffer | null {
    const { variants, seconds } = sounds[name], first = Math.floor(Math.random() * variants);
    for (let i = 0; i < variants; i++) { const made = this.buffers.get(`${name}:${(first + i) % variants}`); if (made) return made; }
    if (seconds >= 1.5 && this.baking.has(`${name}:${first}`)) return null;
    return this.buffer(name, first);
  }

  /**
   * Plays a buffer: level, a little pitch, placed left to right, and at a
   * distance (0 beside you, 1 far off): farther is quieter, darker and wetter.
   */
  private voice(buffer: AudioBuffer, bus: AudioNode, { gain = 1, pan = 0, rate = 1, delay = 0, distance = 0, reverb = true }: SoundOptions & { reverb?: boolean | number }) {
    const ctx = this.context!, at = ctx.currentTime + Math.max(0, delay);
    const source = ctx.createBufferSource(), level = ctx.createGain(), panner = ctx.createStereoPanner();
    const far = volume(distance);
    source.buffer = buffer;
    source.playbackRate.value = rate;
    level.gain.value = gain * (1 - 0.6 * far);
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    source.connect(level);
    let tail: AudioNode = level;
    if (far > 0.02) {
      const air = ctx.createBiquadFilter();
      air.type = "lowpass";
      air.frequency.value = 16000 * Math.pow(0.06, far);
      air.Q.value = 0.5;
      level.connect(air);
      tail = air;
    }
    tail.connect(panner);
    panner.connect(bus);
    let wet: GainNode | null = null;
    const send = this.sends.get(bus);
    if (reverb && send) {
      wet = ctx.createGain();
      wet.gain.value = (typeof reverb === "number" ? reverb : 1) * (1 + 2 * far);
      panner.connect(wet);
      wet.connect(send);
    }
    this.track(source, () => { level.disconnect(); panner.disconnect(); tail.disconnect(); wet?.disconnect(); });
    source.start(at);
    return { source, at, ends: at + buffer.duration / rate };
  }

  /** Starts one sound: a random variant, a little pitch and level variation, panned, at a distance, with reverb. */
  private start(name: SoundName, bus: AudioNode, { pan = 0, gain = 1, rate, delay = 0, distance = 0, reverb = true }: Omit<Cue, "sound"> & { reverb?: boolean | number } = {}) {
    const ctx = this.context!, at = ctx.currentTime + Math.max(0, delay), recipe = sounds[name];
    const buffer = this.ready(name);
    if (!buffer) return;
    const gap = minGap[name];
    if (gap !== undefined && at - (this.lastStart.get(name) ?? -Infinity) < gap) return;
    this.lastStart.set(name, at);
    this.voices = this.voices.filter(v => v.ends > ctx.currentTime);
    const same = this.voices.filter(v => v.name === name);
    if (same.length >= (perSound[name] ?? PER_SOUND)) this.cut(same[0]);
    if (this.voices.length >= VOICES) this.cut(this.voices[0]);
    const played = this.voice(buffer, bus, {
      gain: recipe.gain * gain * (rate === undefined ? 10 ** (((Math.random() * 2 - 1) * 1.5) / 20) : 1),
      rate: rate ?? 1 + (Math.random() * 2 - 1) * 0.03, pan, delay, distance, reverb,
    });
    trace("sound", name);
    this.voices.push({ name, source: played.source, ends: played.ends });
  }

  private cut(voice: Voice) {
    try { voice.source.stop(); } catch { /* Not started yet. */ }
    this.voices = this.voices.filter(v => v !== voice);
  }

  /** Crossfades to a scene's beds and reverb, and schedules its occasional sounds. */
  private startScene() {
    const ctx = this.context!, now = ctx.currentTime, scene = scenes[this.wantedScene];
    // Beds are long: the last scene's play on until the worker has these ready.
    const missing = scene.beds.map(bed => bed.sound).filter(sound => !this.buffers.has(`${sound}:0`));
    if (missing.length && this.openBaker()) {
      if (this.settingScene === this.wantedScene) return;
      const wanted = this.settingScene = this.wantedScene;
      void this.prepare(missing).then(() => {
        if (this.settingScene === wanted) this.settingScene = null;
        if (this.running() && this.scene !== this.wantedScene) this.startScene();
      });
      return;
    }
    this.scene = this.wantedScene;
    for (const bed of this.beds) {
      bed.gain.gain.setTargetAtTime(0, now, 0.5);
      try { bed.source.stop(now + 3); } catch { /* Already stopped. */ }
    }
    this.beds = scene.beds.map(({ sound, gain, drive }) => {
      const source = ctx.createBufferSource(), level = ctx.createGain(), buffer = this.buffer(sound, 0);
      const target = sounds[sound].gain * gain * (drive ? 0.35 + 0.65 * (this.loops[drive] ?? 0) : 1);
      source.buffer = buffer;
      source.loop = true;
      level.gain.value = 0;
      level.gain.setTargetAtTime(target, now, 0.6);
      source.connect(level);
      level.connect(this.ambience!);
      this.track(source, () => level.disconnect());
      source.start(now, Math.random() * buffer.duration);
      return { source, gain: level, level: sounds[sound].gain * gain, drive };
    });
    const next = this.reverbs[1 - this.activeReverb], previous = this.reverbs[this.activeReverb];
    if (next && previous) {
      const [left, right] = impulseResponse(scene.space, ctx.sampleRate, 1);
      const impulse = ctx.createBuffer(2, left.length, ctx.sampleRate);
      impulse.getChannelData(0).set(left);
      impulse.getChannelData(1).set(right);
      next.convolver.buffer = impulse;
      next.gain.gain.setTargetAtTime(reverbSend[scene.space], now, 0.4);
      previous.gain.gain.setTargetAtTime(0, now, 0.4);
      this.activeReverb = 1 - this.activeReverb;
    }
    this.shotsDue = scene.shots.map(shot => now + between(shot.every) * 0.5);
  }

  /** An identity one-shot: a procedural recipe or a pack sample, on the ambience channel. */
  private identityShot(shot: IdentityShot | NonNullable<IdentityShot["then"]>, gain: number, pan: number, delay = 0) {
    const rate = "rate" in shot && shot.rate ? between(shot.rate) : 1;
    const near = "near" in shot && shot.near ? this.loops[shot.near] ?? 0 : null;
    // A sound tied to a pursuer is nearer (louder, brighter, drier) as it closes.
    const distance = near === null ? ("distance" in shot && shot.distance !== undefined ? shot.distance : 0.25) : 0.9 - 0.7 * near;
    const sample = "samples" in shot && shot.samples?.length ? pick(shot.samples) : shot.sample;
    trace("identity", sample ?? shot.sound ?? "");
    if (sample) {
      if (!this.format) return;
      const url = sampleUrl(sample, this.format), buffer = this.samples.get(url);
      if (!buffer) { void this.load(url); return; }
      this.voice(buffer, this.ambience!, { gain, pan, rate, delay, distance });
    } else if (shot.sound) this.start(shot.sound, this.ambience!, { gain, pan, rate, delay, distance });
  }

  private schedule() {
    const ctx = this.context!;
    if (!this.running()) return;
    const now = ctx.currentTime;
    // Continuous sounds run on their own clocks, independent of the score.
    const giant = this.loops.giant ?? 0, run = this.loops.run ?? 0, row = this.loops.row ?? 0;
    this.steps("giant", giant > .03, .55 - giant * .34, () => ({ sound: "giant-step", gain: .25 + .75 * giant, rate: 1 - .08 * giant, distance: 0.75 - 0.7 * giant }));
    this.steps("run", run > .05 && !this.stepsDriven, .42 - .12 * run, () => ({ sound: "step-stone", gain: .35 + .4 * run, pan: (this.stride = -this.stride) * .15 }));
    this.steps("row", row > .5, 1.15, () => ({ sound: "oar", pan: -.3 }));
    // Near defeat: a heartbeat, quickening and rising as the end nears.
    const inPlay = this.scoreInput?.screen === "play";
    this.steps("heart", inPlay && this.peril > 0.3, 60 / (62 + 58 * this.peril), () => ({ sound: "heartbeat", gain: 0.3 + 0.7 * this.peril }));
    const shots = scenes[this.scene ?? this.wantedScene].shots;
    shots.forEach((shot, i) => {
      if (this.scene && now >= (this.shotsDue[i] ?? Infinity)) {
        this.start(shot.sound, this.ambience!, { gain: between(shot.gain), pan: between(shot.pan), rate: between(shot.rate), distance: shot.distance ? between(shot.distance) : 0 });
        this.shotsDue[i] = now + between(shot.every);
      }
    });
    const place = this.wantedAmbience;
    if (place && this.ambienceLoop?.place === place.place) {
      IDENTITY[place.place].forEach((shot, i) => {
        if ((!place.identity && !shot.play) || now < (this.identityDue[i] ?? Infinity)) return;
        const pan = between(shot.pan ?? [-0.75, 0.75]);
        this.identityShot(shot, between(shot.gain), pan);
        if (shot.then) this.identityShot(shot.then, shot.then.gain, pan, shot.then.delay);
        this.identityDue[i] = now + between(shot.every);
      });
    }
    if (this.underscoreLoop && now > this.underscoreUntil) {
      try { this.underscoreLoop.source?.stop(); } catch { /* Already stopped. */ }
      this.underscoreLoop = null;
    }
    this.wrathEvents(now);
  }

  /**
   * The Sleeper's Wrath's unpredictability: the Sleeper whispers from somewhere, something
   * vast strikes far off, or the world falls silent for a breath before it
   * does. Never over a voice, and never so often that it becomes a pattern.
   */
  private wrathEvents(now: number) {
    if (!this.mix || this.mix.wrath <= 0 || this.scoreInput?.screen !== "play") {
      // A round that ends inside a sudden silence must not leave the world silent.
      if (this.hushUntil) {
        this.hushUntil = 0;
        for (const hush of [this.hushScore!, this.hushAmbience!]) { this.hold(hush.gain, now); hush.gain.setTargetAtTime(1, now, 0.4); }
      }
      return;
    }
    if (this.hushUntil && now >= this.hushUntil) {
      this.hushUntil = 0;
      this.start("divine-impact", this.effects!, { gain: 0.9, distance: 0.2 });
      for (const hush of [this.hushScore!, this.hushAmbience!]) { this.hold(hush.gain, now); hush.gain.setTargetAtTime(1, now + 0.15, 0.5); }
      this.wrathDue = now + between([9, 16]);
      return;
    }
    if (now < this.wrathDue || this.hushUntil) return;
    if (this.speaking.size) { this.wrathDue = now + 3; return; }
    const roll = Math.random();
    if (roll < 0.38) this.sample(pick(WRATH_WHISPERS), { pan: between([-0.95, 0.95]), distance: between([0.35, 0.7]), gain: between([0.6, 0.9]) });
    else if (roll < 0.62) this.start("divine-impact", this.effects!, { gain: between([0.45, 0.75]), pan: between([-0.6, 0.6]), distance: between([0.35, 0.75]) });
    else if (roll < 0.8 && this.tension < 0.85) {
      // Sudden silence: the score and the air fall away, and something answers out of it.
      for (const hush of [this.hushScore!, this.hushAmbience!]) { this.hold(hush.gain, now); hush.gain.setTargetAtTime(0.06, now, 0.12); }
      this.hushUntil = now + between([1.6, 2.6]);
      trace("wrath", "silence");
      return;
    } else this.start(pick<SoundName>(["distant-thunder", "rumble", "temple-bowl"]), this.ambience!, { gain: between([0.5, 0.8]), rate: between([0.55, 0.75]), pan: between([-0.9, 0.9]), distance: 0.6 });
    trace("wrath", "event");
    this.wrathDue = now + between([7, 15]) * (1 - 0.35 * this.tension);
  }

  /** Schedules a repeating sound slightly ahead on the audio clock while `on`. */
  private steps(clock: "giant" | "run" | "row" | "heart", on: boolean, interval: number, make: () => Cue) {
    const ctx = this.context!;
    if (!on) { delete this.nextStep[clock]; return; }
    let due = this.nextStep[clock] ?? ctx.currentTime + .05;
    if (due < ctx.currentTime - .3) due = ctx.currentTime + .05;
    while (due < ctx.currentTime + .22) {
      const { sound, ...cue } = make();
      this.start(sound, this.effects!, { ...cue, delay: due - ctx.currentTime });
      due += interval;
    }
    this.nextStep[clock] = due;
  }
}
