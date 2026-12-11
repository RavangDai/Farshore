// The campaign's sound: a layered score that follows the story's music
// state, combat and storm effects, and positional one-shots.
//
// Everything plays through the world's own AudioContext and master volume
// (WorldAudio), so the player's sound settings and the mute switch apply.
// The score is Farshore's own: the stems rendered for the arcade
// (public/audio/farshore/score, MuseScore General soundfont, see its licence
// file), recombined per state. The effects are the project's SFX plus a few
// synthesised here (the blade's swish, bronze on bronze, the shield's thud,
// rain), so nothing is borrowed from another game.

import type { MusicState } from "./chapters.ts";
import type { WorldAudio } from "../engine/world/audio/world-audio.ts";
import { readArcadeLook } from "../engine/world/settings/world-preferences.ts";

type Stem = { id: string; gain: number };

/** Each state's stems: a bed, often a drive or pulse over it. Silence is deliberate. */
export const MUSIC: Record<MusicState, { stems: Stem[]; sting?: string }> = {
  silence: { stems: [] },
  storm: { stems: [{ id: "wrath-bed", gain: 0.9 }, { id: "scylla-drive", gain: 0.55 }] },
  shipwreck: { stems: [{ id: "underscore-bed", gain: 0.55 }] },
  exploration: { stems: [{ id: "voyage-bed", gain: 0.62 }, { id: "voyage-pulse", gain: 0.22 }] },
  mystery: { stems: [{ id: "lotus-bed", gain: 0.7 }] },
  combat: { stems: [{ id: "cyclops-drive", gain: 0.72 }, { id: "cyclops-pulse", gain: 0.5 }] },
  discovery: { stems: [{ id: "voyage-bed", gain: 0.55 }], sting: "stinger-chime" },
  boss: { stems: [{ id: "scylla-bed", gain: 0.7 }, { id: "scylla-drive", gain: 0.75 }, { id: "scylla-pulse", gain: 0.5 }] },
  escape: { stems: [{ id: "aeolus-drive", gain: 0.75 }, { id: "aeolus-pulse", gain: 0.5 }] },
  victory: { stems: [{ id: "voyage-bed", gain: 0.5 }], sting: "stinger-victory" },
  home: { stems: [{ id: "calypso-bed", gain: 0.6 }] },
};

export type CampaignSfx =
  | "damage" | "target-hit" | "cave-impact" | "warning" | "sea-monster-roar" | "boulder-rumble" | "wind-gust" | "raft-creak" | "sail-flap" | "water-splash"
  | "sailor-rescue" | "checkpoint-complete" | "whisper-lotus-1" | "whisper-lotus-2" | "whisper-lotus-3" | "whisper-lotus-4" | "magic-pulse" | "victory" | "defeat"
  | "pickup" | "maelstrom-surge" | "trial-start" | "gate-open";

const SFX: readonly CampaignSfx[] = ["damage", "target-hit", "cave-impact", "warning", "sea-monster-roar", "boulder-rumble", "wind-gust", "raft-creak", "sail-flap", "water-splash", "sailor-rescue", "checkpoint-complete", "whisper-lotus-1", "whisper-lotus-2", "whisper-lotus-3", "whisper-lotus-4", "magic-pulse", "victory", "defeat", "pickup", "maelstrom-surge", "trial-start", "gate-open"];

type Point = { x: number; y: number; z: number };
type Playing = { src: AudioBufferSourceNode; gain: GainNode };

export class CampaignAudio {
  private world: () => WorldAudio | null;
  private ctx: AudioContext | null = null;
  private music: GainNode | null = null;
  private effects: GainNode | null = null;
  private ext = "mp3";
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private decoded = new Map<string, AudioBuffer>();
  private playing = new Map<string, Playing>();
  private state: MusicState = "silence";
  private ducked = false;
  private rain: { gain: GainNode; src: AudioBufferSourceNode; filter: BiquadFilterNode } | null = null;
  private listener = { x: 0, y: 0, z: 0, yaw: 0 };
  private disposed = false;
  /** For tests and the dev overlay: the music state and what is sounding. */
  readonly stats = { state: "silence" as MusicState, stems: [] as string[], oneShots: 0 };

  /** `world`: the runtime's audio, read when needed (the runtime creates it after the controller, and its context on the first gesture). */
  constructor(world: () => WorldAudio | null) {
    this.world = world;
  }

  /** Attach to the world's context once it exists (after the first gesture). Cheap to call every frame. */
  private ready() {
    if (this.ctx || this.disposed) return !!this.ctx;
    const w = this.world();
    const ctx = w?.context;
    const master = w?.masterBus;
    if (!ctx || !master) return false;
    this.ctx = ctx;
    this.ext = new Audio().canPlayType("audio/ogg; codecs=vorbis") ? "ogg" : "mp3";
    this.music = ctx.createGain();
    this.music.gain.value = 0;
    this.music.connect(master);
    this.effects = ctx.createGain();
    this.effects.connect(master);
    this.applyVolumes();
    for (const id of SFX) void this.load(`sfx/${id}`);
    this.setMusic(this.state, true);
    return true;
  }

  /** Attach to the world's audio as soon as it has a context (cheap once attached). */
  wake() {
    return this.ready();
  }

  applyVolumes() {
    if (!this.ctx || !this.music || !this.effects) return;
    const look = readArcadeLook();
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(look.sound ? (look.music / 0.24) * 0.42 * (this.ducked ? 0.45 : 1) : 0, t, 0.4);
    this.effects.gain.setTargetAtTime(look.sound ? Math.min(1.3, look.effects / 0.45) * 0.9 : 0, t, 0.05);
  }

  /** Lower the score under dialogue and films; restore it after. */
  duck(on: boolean) {
    if (this.ducked === on) return;
    this.ducked = on;
    this.applyVolumes();
  }

  private load(path: string) {
    let p = this.buffers.get(path);
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(`/audio/farshore/${path}.${this.ext}`);
          if (!res.ok || !this.ctx) return null;
          const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
          this.decoded.set(path, buf);
          return buf;
        } catch {
          return null;
        }
      })();
      this.buffers.set(path, p);
    }
    return p;
  }

  /** Warm the stems of these states (before a fight, during a film). */
  preload(states: readonly MusicState[]) {
    if (!this.ready()) return;
    for (const s of states) for (const stem of MUSIC[s].stems) void this.load(`score/${stem.id}`);
  }

  /** Cross-fade to a music state. Stems shared by both states carry on without a seam. */
  setMusic(state: MusicState, force = false) {
    const changed = state !== this.state;
    this.state = state;
    this.stats.state = state;
    if (!this.ready() || (!changed && !force)) return;
    const ctx = this.ctx!;
    const def = MUSIC[state];
    const want = new Map(def.stems.map(s => [s.id, s.gain]));
    const t = ctx.currentTime;
    for (const [id, p] of this.playing) {
      if (want.has(id)) continue;
      p.gain.gain.setTargetAtTime(0, t, 0.9);
      p.src.stop(t + 5);
      this.playing.delete(id);
    }
    for (const [id, gain] of want) {
      const existing = this.playing.get(id);
      if (existing) {
        existing.gain.gain.setTargetAtTime(gain, t, 0.9);
        continue;
      }
      void this.load(`score/${id}`).then(buf => {
        if (!buf || this.disposed || this.state !== state || this.playing.has(id) || !this.ctx) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0;
        src.connect(g).connect(this.music!);
        // Stems of one piece share a length: start in step with any already playing.
        const now = this.ctx.currentTime;
        const ref = [...this.playing.values()][0]?.src;
        const offset = ref?.buffer && ref.buffer.duration === buf.duration ? (now - (ref as unknown as { startedAt: number }).startedAt) % buf.duration : 0;
        (src as unknown as { startedAt: number }).startedAt = now - offset;
        src.start(now, Math.max(0, offset));
        g.gain.setTargetAtTime(gain, now, 1.1);
        this.playing.set(id, { src, gain: g });
        this.stats.stems = [...this.playing.keys()];
      });
    }
    this.stats.stems = [...this.playing.keys()];
    if (def.sting && changed) this.sting(def.sting);
  }

  sting(id: string, level = 0.8) {
    if (!this.ready()) return;
    void this.load(`score/${id}`).then(buf => {
      if (!buf || !this.ctx || this.disposed) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = level;
      src.connect(g).connect(this.music!);
      src.start();
    });
  }

  /** The camera (yaw: Babylon, 0 = +z): positional sounds pan and fade from here. */
  setListener(x: number, y: number, z: number, yaw: number) {
    this.listener.x = x;
    this.listener.y = y;
    this.listener.z = z;
    this.listener.yaw = yaw;
  }

  /** Gain and pan for a sound at `at` (ref: the distance at full level). */
  private place(at: Point | undefined, ref: number) {
    if (!at) return { gain: 1, pan: 0 };
    const L = this.listener;
    const dx = at.x - L.x, dz = at.z - L.z;
    const d = Math.hypot(dx, at.y - L.y, dz);
    const angle = Math.atan2(dx, dz) - L.yaw;
    return { gain: ref / Math.max(ref, d), pan: Math.max(-0.85, Math.min(0.85, Math.sin(angle))) };
  }

  /** A recorded effect, optionally in the world. */
  play(id: CampaignSfx, o: { level?: number; rate?: number; at?: Point; ref?: number; lowpass?: number } = {}) {
    if (!this.ready()) return;
    const buf = this.decoded.get(`sfx/${id}`);
    if (!buf) return;
    const ctx = this.ctx!;
    const { gain, pan } = this.place(o.at, o.ref ?? 6);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (o.rate ?? 1) * (0.96 + Math.random() * 0.08);
    const g = ctx.createGain();
    g.gain.value = (o.level ?? 1) * gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    let node: AudioNode = src;
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = o.lowpass;
      node = node.connect(f);
    }
    node.connect(g).connect(p).connect(this.effects!);
    src.start();
    this.stats.oneShots++;
  }

  private noise(seconds: number) {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      // Lightly pinked white noise.
      last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
      d[i] = last * 1.8;
    }
    return buf;
  }

  /** The blade cutting air: a band of noise sweeping down. `heavy`: longer and lower. */
  swish(at?: Point, heavy = false) {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const len = heavy ? 0.34 : 0.22;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(len + 0.05);
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 2.2;
    f.frequency.setValueAtTime(heavy ? 1700 : 2600, t);
    f.frequency.exponentialRampToValueAtTime(heavy ? 420 : 700, t + len);
    const g = ctx.createGain();
    const { gain, pan } = this.place(at, 4);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * gain, t + len * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.effects!);
    src.start(t);
    this.stats.oneShots++;
  }

  /** Bronze on bronze (a parry, a blocked blow): inharmonic partials ringing out. */
  clang(at?: Point, level = 1) {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const { gain, pan } = this.place(at, 5);
    const out = ctx.createGain();
    out.gain.value = 0.32 * level * gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    out.connect(p).connect(this.effects!);
    const base = 520 + Math.random() * 90;
    for (const [ratio, amp, decay] of [[1, 1, 0.9], [2.76, 0.6, 0.55], [5.4, 0.35, 0.3], [8.93, 0.2, 0.18]] as const) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = base * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
    // The strike itself: a click of bright noise.
    const n = ctx.createBufferSource();
    n.buffer = this.noise(0.04);
    const hf = ctx.createBiquadFilter();
    hf.type = "highpass";
    hf.frequency.value = 2500;
    const ng = ctx.createGain();
    ng.gain.value = 0.7;
    n.connect(hf).connect(ng).connect(out);
    n.start(t);
    this.stats.oneShots++;
  }

  /** A blow on the wooden shield or a body: a low thud. */
  thud(at?: Point, level = 1) {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const { gain, pan } = this.place(at, 5);
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55 * level * gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(g).connect(p).connect(this.effects!);
    o.start(t);
    o.stop(t + 0.3);
    const n = ctx.createBufferSource();
    n.buffer = this.noise(0.12);
    const lf = ctx.createBiquadFilter();
    lf.type = "lowpass";
    lf.frequency.value = 900;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.4 * level * gain, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    n.connect(lf).connect(ng).connect(p);
    n.start(t);
    this.stats.oneShots++;
  }

  /** Rain (0 dry - 1 a downpour): a filtered noise bed. */
  setRain(level: number) {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    if (!this.rain && level > 0.01) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise(2.5);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 900;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.effects!);
      src.start();
      this.rain = { src, gain, filter };
    }
    if (this.rain) this.rain.gain.gain.setTargetAtTime(level * 0.22, ctx.currentTime, 0.6);
  }

  /** Thunder: the rumble, pitched down and dulled by distance (0 overhead - 1 far). */
  thunder(distance: number) {
    this.play("boulder-rumble", { level: 1.1 - distance * 0.5, rate: 0.55 + Math.random() * 0.1, lowpass: 2200 - distance * 1500 });
  }

  dispose() {
    this.disposed = true;
    for (const p of this.playing.values()) {
      try {
        p.src.stop();
      } catch {
        /* Already stopped. */
      }
      p.gain.disconnect();
    }
    this.playing.clear();
    if (this.rain) {
      try {
        this.rain.src.stop();
      } catch {
        /* Already stopped. */
      }
      this.rain.gain.disconnect();
    }
    this.music?.disconnect();
    this.effects?.disconnect();
  }
}
