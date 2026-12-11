// WorldAudioManager: the island's sound.
//
// Beds are synthesised in Web Audio (nothing to license or download): surf
// that swells with the waves and fades inland, wind that grows with height,
// olive leaves in the grove, cicadas in the sun at the temple, and in the cave
// a low room tone, drips and an echo. Each bed's level follows the hero's
// position through setTargetAtTime, so moving between places crossfades.
// Torches crackle with distance attenuation. Footsteps and the few one-shots
// are the game's own recorded effects (public/audio/farshore/sfx, project
// original), varied per surface by filter and playback rate.
//
// The Harbor of Ithaca (Phase 4) adds its own beds the same way: water
// lapping at the quays with gulls and creaking rigging, the murmur of the
// market, the tavern's room (muffled talk, the hearth, a short reverb while
// inside), birds among the houses. Each place's weight comes from its
// landmarks, so walking from the quay to the agora crossfades harbour into
// market. Workshops are positional emitters (PannerNode, equal-power, inverse
// distance): the fountain, hammering and sawing in the shipyard, practice
// blades on the training ground. All of it runs through the bed bus, so a
// conversation, a panel or a reading ducks it under the voice.
//
// Volumes come from the game's settings: the sound switch, master and
// ambience (the mixer) and effects (the arcade preferences). Reading a panel or
// watching the opening ducks the beds.

import type { TerrainField } from "../environment/terrain-field.ts";
import type { Ambience, FootSurface } from "../../../world/types.ts";
import { readMixer } from "../../../lib/audio/mixer.ts";
import { readArcadeLook } from "../settings/world-preferences.ts";

type Bed = { gain: GainNode; level: number };

const SFX = ["footstep-grass", "footstep-stone", "water-splash", "pickup", "checkpoint-complete", "victory", "wind-gust", "glass-open", "glass-close", "ui-select"] as const;
type SfxId = (typeof SFX)[number];

export type AudioListener = {
  x: number;
  y: number;
  z: number;
  /** 0-1 weights by the landmark ambience kinds. */
  grove: number;
  temple: number;
  cave: number;
  /** Distance (m) to the nearest lit flame. */
  flame: number;
  /** 0-1 weight of every ambience kind near the hero (the town's places). */
  zones?: Partial<Record<Ambience, number>>;
  /** Where the camera looks (yaw, radians; Babylon: 0 is +z): turns the positional emitters. */
  yaw?: number;
};

/** A positional sound source in the world. */
export type EmitterKind = "fountain" | "hammer" | "saw" | "clack";
type Emitter = { kind: EmitterKind; x: number; y: number; z: number; gain: number; ref: number; out?: GainNode; panner?: PannerNode; timer: number; burst: number };

export class WorldAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private beds: GainNode | null = null;
  private sfx: GainNode | null = null;
  private echo: { input: GainNode; wet: GainNode } | null = null;
  private bed: Record<"surf" | "wind" | "leaves" | "cicadas" | "cave" | "fire" | "lap" | "murmur" | "room", Bed> | null = null;
  private murmurTone: BiquadFilterNode | null = null;
  private emitters: Emitter[] = [];
  private events = { gull: 3, creak: 2, bird: 1.5 };
  private noise: { white: AudioBuffer; pink: AudioBuffer } | null = null;
  private surfLfo: OscillatorNode | null = null;
  private buffers = new Map<SfxId, AudioBuffer>();
  private nodes: AudioScheduledSourceNode[] = [];
  private field: TerrainField;
  private ducked = false;
  private dripTimer = 0;
  private disposed = false;
  enabled = true;

  constructor(field: TerrainField) {
    this.field = field;
  }

  /** Browsers start audio only after a gesture: call from a click or key press. */
  unlock() {
    if (this.disposed) return;
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: "interactive" });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.beds = ctx.createGain();
    this.beds.connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.applyVolumes();
    this.buildBeds(ctx);
    void this.loadEffects(ctx);
  }

  /** The campaign's score and combat sounds share this context, its master volume and the effects bus. */
  get context() {
    return this.ctx;
  }

  get masterBus() {
    return this.master;
  }

  get effectsBus() {
    return this.sfx;
  }

  get isDucked() {
    return this.ducked;
  }

  /** Re-read the game's volume settings (on start and when returning from pause). */
  applyVolumes() {
    if (!this.ctx || !this.master || !this.beds || !this.sfx) return;
    const mix = readMixer();
    const look = readArcadeLook();
    const t = this.ctx.currentTime;
    this.enabled = look.sound;
    this.master.gain.setTargetAtTime(look.sound ? mix.master : 0, t, 0.05);
    this.beds.gain.setTargetAtTime(mix.ambience * (this.ducked ? 0.35 : 1), t, 0.25);
    this.sfx.gain.setTargetAtTime(Math.min(1.2, look.effects / 0.45) * 0.85, t, 0.05);
  }

  /** Lower the beds (reading, the opening) or restore them. */
  duck(on: boolean) {
    if (this.ducked === on) return;
    this.ducked = on;
    this.applyVolumes();
  }

  private noiseBuffer(ctx: AudioContext, seconds: number, tint: "white" | "pink" | "brown") {
    const n = Math.round(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, last = 0;
      let seed = 0x9e3779b9 ^ (ch * 0x85ebca6b);
      for (let i = 0; i < n; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const w = seed / 2147483648 - 1;
        if (tint === "white") d[i] = w * 0.5;
        else if (tint === "pink") {
          b0 = 0.99765 * b0 + w * 0.099;
          b1 = 0.963 * b1 + w * 0.2965;
          b2 = 0.57 * b2 + w * 1.0526;
          d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12;
        } else {
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.2;
        }
      }
      // Crossfade the loop seam.
      const fade = Math.round(ctx.sampleRate * 0.05);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        d[i] = d[i] * k + d[n - fade + i] * (1 - k);
      }
    }
    return buffer;
  }

  private loop(ctx: AudioContext, buffer: AudioBuffer, rate = 1) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopEnd = buffer.duration - 0.05;
    src.playbackRate.value = rate;
    src.start(ctx.currentTime + Math.random() * 0.1, Math.random() * buffer.duration * 0.5);
    this.nodes.push(src);
    return src;
  }

  private buildBeds(ctx: AudioContext) {
    const beds = this.beds!;
    const pink = this.noiseBuffer(ctx, 6, "pink");
    const brown = this.noiseBuffer(ctx, 7, "brown");
    const white = this.noiseBuffer(ctx, 5, "white");
    const out = (level = 0) => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(beds);
      return { gain: g, level };
    };

    // Surf: brown + pink noise through a low-pass, swelling with a slow wave LFO.
    const surf = out();
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = "lowpass";
    surfFilter.frequency.value = 900;
    surfFilter.Q.value = 0.4;
    const swell = ctx.createGain();
    swell.gain.value = 0.55;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.42;
    lfo.connect(lfoDepth).connect(swell.gain);
    lfo.start();
    this.nodes.push(lfo);
    this.surfLfo = lfo;
    const filterLfo = ctx.createGain();
    filterLfo.gain.value = 520;
    lfo.connect(filterLfo).connect(surfFilter.frequency);
    this.loop(ctx, brown).connect(surfFilter);
    const hiss = ctx.createGain();
    hiss.gain.value = 0.35;
    this.loop(ctx, pink, 0.9).connect(hiss).connect(surfFilter);
    surfFilter.connect(swell).connect(surf.gain);

    // Wind: pink noise in a moving band-pass.
    const wind = out();
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.8;
    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.07;
    const windDepth = ctx.createGain();
    windDepth.gain.value = 260;
    windLfo.connect(windDepth).connect(windFilter.frequency);
    windLfo.start();
    this.nodes.push(windLfo);
    this.loop(ctx, pink, 0.6).connect(windFilter).connect(wind.gain);

    // Olive leaves: bright noise in gusts.
    const leaves = out();
    const leafFilter = ctx.createBiquadFilter();
    leafFilter.type = "highpass";
    leafFilter.frequency.value = 2600;
    const gust = ctx.createGain();
    gust.gain.value = 0.5;
    const gustLfo = ctx.createOscillator();
    gustLfo.frequency.value = 0.23;
    const gustDepth = ctx.createGain();
    gustDepth.gain.value = 0.45;
    gustLfo.connect(gustDepth).connect(gust.gain);
    gustLfo.start();
    this.nodes.push(gustLfo);
    const leafLevel = ctx.createGain();
    leafLevel.gain.value = 0.25;
    this.loop(ctx, white).connect(leafFilter).connect(gust).connect(leafLevel).connect(leaves.gain);

    // Cicadas: a buzzing carrier gated in pulses, two voices slightly apart.
    const cicadas = out();
    for (const [f, rate, pan] of [[4650, 31, -0.4], [5120, 27, 0.45]] as const) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = f;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = f;
      band.Q.value = 6;
      const gate = ctx.createGain();
      gate.gain.value = 0;
      const pulse = ctx.createOscillator();
      pulse.type = "square";
      pulse.frequency.value = rate;
      const pulseDepth = ctx.createGain();
      pulseDepth.gain.value = 0.5;
      pulse.connect(pulseDepth).connect(gate.gain);
      const phrase = ctx.createOscillator();
      phrase.frequency.value = 0.18 + Math.random() * 0.05;
      const phraseDepth = ctx.createGain();
      phraseDepth.gain.value = 0.5;
      phrase.connect(phraseDepth).connect(gate.gain);
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      const level = ctx.createGain();
      level.gain.value = 0.05;
      osc.connect(band).connect(gate).connect(level).connect(p).connect(cicadas.gain);
      for (const o of [osc, pulse, phrase]) {
        o.start();
        this.nodes.push(o);
      }
    }

    // The cave: a low room tone; the echo send (footsteps, drips) is set up here too.
    const cave = out();
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 180;
    const toneLevel = ctx.createGain();
    toneLevel.gain.value = 0.9;
    this.loop(ctx, brown, 0.5).connect(tone).connect(toneLevel).connect(cave.gain);
    this.echo = this.buildEcho(ctx);

    // Fire: crackle (sparse clicks of noise) plus a soft roar.
    const fire = out();
    const roar = ctx.createBiquadFilter();
    roar.type = "lowpass";
    roar.frequency.value = 420;
    const roarLevel = ctx.createGain();
    roarLevel.gain.value = 0.5;
    this.loop(ctx, brown, 0.8).connect(roar).connect(roarLevel).connect(fire.gain);
    const crackle = ctx.createBiquadFilter();
    crackle.type = "highpass";
    crackle.frequency.value = 1800;
    const crackleGate = ctx.createGain();
    crackleGate.gain.value = 0;
    const flicker = ctx.createOscillator();
    flicker.type = "square";
    flicker.frequency.value = 7.3;
    const flickerDepth = ctx.createGain();
    flickerDepth.gain.value = 0.35;
    flicker.connect(flickerDepth).connect(crackleGate.gain);
    flicker.start();
    this.nodes.push(flicker);
    this.loop(ctx, white, 1.3).connect(crackle).connect(crackleGate).connect(fire.gain);

    // Harbour water lapping on stone: brown noise in a band that bobs faster than the surf.
    const lap = out();
    const lapBand = ctx.createBiquadFilter();
    lapBand.type = "bandpass";
    lapBand.frequency.value = 420;
    lapBand.Q.value = 1.1;
    const lapGate = ctx.createGain();
    lapGate.gain.value = 0.5;
    const lapLfo = ctx.createOscillator();
    lapLfo.frequency.value = 0.47;
    const lapDepth = ctx.createGain();
    lapDepth.gain.value = 0.45;
    lapLfo.connect(lapDepth).connect(lapGate.gain);
    lapLfo.start();
    this.nodes.push(lapLfo);
    this.loop(ctx, brown, 1.4).connect(lapBand).connect(lapGate).connect(lap.gain);

    // The market's murmur: six "voices", each a band of pink noise at a vowel formant,
    // gated in syllables and phrases. No words, only the sound of a crowd talking.
    const murmur = out();
    const talkTone = ctx.createBiquadFilter();
    talkTone.type = "lowpass";
    talkTone.frequency.value = 2400;
    talkTone.connect(murmur.gain);
    this.murmurTone = talkTone;
    const voices: [number, number, number, number][] = [[420, 4.1, 0.13, -0.6], [610, 3.6, 0.17, 0.5], [880, 4.7, 0.11, -0.2], [520, 3.2, 0.21, 0.3], [740, 5.2, 0.09, -0.45], [360, 3.9, 0.15, 0.65]];
    for (const [f, syl, phr, pan] of voices) {
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = f;
      band.Q.value = 2.6;
      const gate = ctx.createGain();
      gate.gain.value = 0.2;
      const syllable = ctx.createOscillator();
      syllable.frequency.value = syl;
      const sylDepth = ctx.createGain();
      sylDepth.gain.value = 0.22;
      syllable.connect(sylDepth).connect(gate.gain);
      const phrase = ctx.createOscillator();
      phrase.frequency.value = phr;
      const phrDepth = ctx.createGain();
      phrDepth.gain.value = 0.2;
      phrase.connect(phrDepth).connect(gate.gain);
      // The formant drifts like speech.
      const glide = ctx.createOscillator();
      glide.frequency.value = syl * 0.37;
      const glideDepth = ctx.createGain();
      glideDepth.gain.value = f * 0.28;
      glide.connect(glideDepth).connect(band.frequency);
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      this.loop(ctx, pink, 0.8 + Math.random() * 0.4).connect(band).connect(gate).connect(p).connect(talkTone);
      for (const o of [syllable, phrase, glide]) {
        o.start(ctx.currentTime + Math.random() * 0.5);
        this.nodes.push(o);
      }
    }

    // A room: the low tone of a full tavern (its talk is the murmur, muffled).
    const room = out();
    const roomTone = ctx.createBiquadFilter();
    roomTone.type = "lowpass";
    roomTone.frequency.value = 240;
    this.loop(ctx, brown, 0.7).connect(roomTone).connect(room.gain);

    this.noise = { white, pink };
    this.bed = { surf, wind, leaves, cicadas, cave, fire, lap, murmur, room };
    for (const e of this.emitters) this.buildEmitter(ctx, e);
  }

  /** A sound with a place: built now if the audio is running, else when it starts. */
  addEmitter(kind: EmitterKind, at: { x: number; y: number; z: number }, o: { gain?: number; ref?: number } = {}) {
    const e: Emitter = { kind, x: at.x, y: at.y, z: at.z, gain: o.gain ?? 1, ref: o.ref ?? 4, timer: Math.random() * 3, burst: 0 };
    this.emitters.push(e);
    if (this.ctx && this.bed) this.buildEmitter(this.ctx, e);
  }

  /** How many positional sources there are (and how many are built): the acceptance check reads it. */
  get emitterCount() {
    return { total: this.emitters.length, live: this.emitters.filter(e => e.panner).length };
  }

  private buildEmitter(ctx: AudioContext, e: Emitter) {
    if (e.panner || !this.noise) return;
    const panner = ctx.createPanner();
    panner.panningModel = "equalpower";
    panner.distanceModel = "inverse";
    panner.refDistance = e.ref;
    panner.maxDistance = 120;
    panner.rolloffFactor = 1.3;
    panner.positionX.value = e.x;
    panner.positionY.value = e.y;
    panner.positionZ.value = -e.z;
    const out = ctx.createGain();
    out.gain.value = e.gain;
    out.connect(panner).connect(this.beds!);
    e.out = out;
    e.panner = panner;
    if (e.kind === "fountain") {
      // Falling water: bright noise in two bands, a slow wobble.
      const hi = ctx.createBiquadFilter();
      hi.type = "bandpass";
      hi.frequency.value = 3200;
      hi.Q.value = 0.6;
      const lo = ctx.createBiquadFilter();
      lo.type = "bandpass";
      lo.frequency.value = 900;
      lo.Q.value = 0.9;
      const lvl = ctx.createGain();
      lvl.gain.value = 0.32;
      this.loop(ctx, this.noise.white, 1).connect(hi).connect(lvl);
      this.loop(ctx, this.noise.pink, 1.1).connect(lo).connect(lvl);
      lvl.connect(out);
    }
  }

  /** One knock: a filtered burst of noise over a short resonant body (hammer on wood, wooden blades). */
  private knock(out: AudioNode, o: { body: number; bright: number; level: number; decay: number }) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + 0.005;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!.white;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = o.bright * (0.9 + Math.random() * 0.2);
    band.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.level, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + o.decay);
    src.connect(band).connect(g).connect(out);
    src.start(t, Math.random() * 2, o.decay + 0.05);
    const body = ctx.createOscillator();
    body.frequency.setValueAtTime(o.body * (0.95 + Math.random() * 0.1), t);
    body.frequency.exponentialRampToValueAtTime(o.body * 0.7, t + o.decay);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0, t);
    bg.gain.linearRampToValueAtTime(o.level * 0.8, t + 0.003);
    bg.gain.exponentialRampToValueAtTime(0.0005, t + o.decay * 1.4);
    body.connect(bg).connect(out);
    body.start(t);
    body.stop(t + o.decay * 1.5);
  }

  /** A saw stroke: noise in a band, pushed and pulled. */
  private sawStroke(out: AudioNode, seconds: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + 0.01;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!.pink;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 2100;
    band.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    const strokes = Math.max(2, Math.round(seconds * 1.7));
    for (let k = 0; k < strokes; k++) {
      const s = t + k / 1.7;
      g.gain.linearRampToValueAtTime(0.5, s + 0.18);
      g.gain.linearRampToValueAtTime(0.05, s + 0.29);
      band.frequency.setValueAtTime(k % 2 ? 1900 : 2400, s);
    }
    g.gain.linearRampToValueAtTime(0, t + strokes / 1.7 + 0.1);
    src.connect(band).connect(g).connect(out);
    src.start(t);
    src.stop(t + strokes / 1.7 + 0.2);
  }

  /** A gull overhead: two to four falling cries. */
  private gull(level: number) {
    const ctx = this.ctx!;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 1.6 - 0.8;
    p.connect(this.beds!);
    const cries = 2 + Math.floor(Math.random() * 3);
    const f0 = 1500 + Math.random() * 500;
    for (let k = 0; k < cries; k++) {
      const t = ctx.currentTime + 0.02 + k * (0.32 + Math.random() * 0.08);
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f0 * 1.15, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + 0.24);
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = f0 * 1.4;
      band.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.08 * level, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.26);
      osc.connect(band).connect(g).connect(p);
      osc.start(t);
      osc.stop(t + 0.3);
    }
  }

  /** A small bird among the houses: a quick run of chirps. */
  private bird(level: number) {
    const ctx = this.ctx!;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 1.8 - 0.9;
    p.connect(this.beds!);
    const notes = 3 + Math.floor(Math.random() * 5);
    const f0 = 3200 + Math.random() * 1800;
    for (let k = 0; k < notes; k++) {
      const t = ctx.currentTime + 0.02 + k * 0.09;
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(f0 * (k % 2 ? 1.18 : 0.92), t);
      osc.frequency.exponentialRampToValueAtTime(f0 * (k % 2 ? 0.86 : 1.25), t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.035 * level, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0003, t + 0.07);
      osc.connect(g).connect(p);
      osc.start(t);
      osc.stop(t + 0.08);
    }
  }

  /** A generated impulse response: the cave's long, dark tail. */
  private buildEcho(ctx: AudioContext) {
    const seconds = 2.6;
    const n = Math.round(ctx.sampleRate * seconds);
    const ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        const t = i / ctx.sampleRate;
        // Early reflections off the walls, then a decaying diffuse tail.
        const early = [0.031, 0.047, 0.083, 0.121].some(e => Math.abs(t - e - ch * 0.004) < 0.0007) ? 0.6 : 0;
        d[i] = (early + (Math.random() * 2 - 1) * 0.35) * Math.exp(-t * 2.6);
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = ir;
    const input = ctx.createGain();
    const wet = ctx.createGain();
    wet.gain.value = 0;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 2400;
    input.connect(convolver).connect(tone).connect(wet).connect(this.master!);
    return { input, wet };
  }

  private async loadEffects(ctx: AudioContext) {
    const ext = new Audio().canPlayType("audio/ogg; codecs=vorbis") ? "ogg" : "mp3";
    await Promise.all(
      SFX.map(async id => {
        try {
          const res = await fetch(`/audio/farshore/sfx/${id}.${ext}`);
          if (!res.ok) return;
          const buf = await ctx.decodeAudioData(await res.arrayBuffer());
          if (!this.disposed) this.buffers.set(id, buf);
        } catch {
          /* An effect that fails to load stays silent. */
        }
      }),
    );
  }

  /** Per frame: bed levels from where the hero is. */
  update(dt: number, l: AudioListener) {
    const ctx = this.ctx;
    const bed = this.bed;
    if (!ctx || !bed || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const inland = Math.max(0, -this.field.shoreDistance(l.x, l.z));
    const height = Math.max(0, l.y);
    const outside = 1 - l.cave;
    const surf = Math.max(0.05, 1 - inland / 42) * Math.max(0.25, 1 - height / 40) * (0.35 + 0.65 * outside);
    const wind = (0.12 + Math.min(1, height / 22) * 0.55) * outside;
    const z = l.zones ?? {};
    const harbor = z.harbor ?? 0, market = z.market ?? 0, tavern = z.tavern ?? 0, residential = z.residential ?? 0, shipyard = z.shipyard ?? 0;
    // Indoors (the tavern): the sea and the wind are muffled by walls.
    const indoors = Math.min(1, tavern * 1.4);
    const leaves = (l.grove * 0.9 + residential * 0.35) * outside * (1 - indoors);
    const cicadas = Math.min(1, l.temple * 0.9 + l.grove * 0.45) * outside;
    const cave = l.cave * 0.85;
    const fire = Math.max(0, 1 - l.flame / 9) ** 2 * 0.7;
    const set = (b: Bed, v: number, tc = 0.8) => {
      if (Math.abs(b.level - v) < 0.004) return;
      b.level = v;
      b.gain.gain.setTargetAtTime(v, t, tc);
    };
    set(bed.surf, surf * 0.55 * (1 - indoors * 0.75));
    set(bed.wind, wind * 0.4 * (1 - indoors * 0.85));
    set(bed.lap, Math.min(1, harbor + shipyard * 0.5) * 0.32 * (1 - indoors));
    set(bed.murmur, Math.max(market * 0.42, tavern * 0.5), 1.1);
    set(bed.room, indoors * 0.35);
    this.murmurTone?.frequency.setTargetAtTime(2400 - indoors * 1500, t, 0.5);
    set(bed.leaves, leaves * 0.6);
    set(bed.cicadas, cicadas * 0.5, 1.6);
    set(bed.cave, cave * 0.5);
    set(bed.fire, fire, 0.25);
    if (this.echo) this.echo.wet.gain.setTargetAtTime(Math.max(l.cave * 0.55, indoors * 0.16), t, 0.4);
    // The listener turns with the camera (Web Audio is right-handed: z is mirrored).
    const lis = ctx.listener;
    if (lis.positionX) {
      lis.positionX.setTargetAtTime(l.x, t, 0.03);
      lis.positionY.setTargetAtTime(l.y + 1.6, t, 0.03);
      lis.positionZ.setTargetAtTime(-l.z, t, 0.03);
      if (l.yaw !== undefined) {
        lis.forwardX.setTargetAtTime(Math.sin(l.yaw), t, 0.03);
        lis.forwardY.setTargetAtTime(0, t, 0.03);
        lis.forwardZ.setTargetAtTime(-Math.cos(l.yaw), t, 0.03);
        lis.upX.value = 0;
        lis.upY.value = 1;
        lis.upZ.value = 0;
      }
    }
    // Things that happen now and then.
    if (!this.ducked) {
      const ev = this.events;
      if (harbor > 0.2 && !indoors) {
        ev.gull -= dt;
        if (ev.gull <= 0) {
          ev.gull = 4 + Math.random() * 9;
          this.gull(harbor);
        }
        ev.creak -= dt;
        if (ev.creak <= 0) {
          ev.creak = 2.5 + Math.random() * 5;
          // A moored hull knocking against its fenders, a line creaking.
          this.knock(this.beds!, { body: 120 + Math.random() * 70, bright: 420, level: 0.06 * harbor, decay: 0.16 });
        }
      }
      if (residential > 0.2) {
        ev.bird -= dt;
        if (ev.bird <= 0) {
          ev.bird = 1.5 + Math.random() * 4;
          this.bird(residential);
        }
      }
    }
    for (const e of this.emitters) {
      if (!e.out || e.kind === "fountain") continue;
      const near = Math.hypot(e.x - l.x, e.z - l.z) < 70;
      if (!near) continue;
      e.timer -= dt;
      if (e.timer > 0) continue;
      if (e.kind === "hammer") {
        // Bursts of three to six blows, then a rest.
        this.knock(e.out, { body: 210, bright: 2300, level: 0.32, decay: 0.09 });
        e.burst = e.burst > 0 ? e.burst - 1 : 2 + Math.floor(Math.random() * 4);
        e.timer = e.burst > 0 ? 0.42 + Math.random() * 0.08 : 2 + Math.random() * 4;
      } else if (e.kind === "saw") {
        const s = 2 + Math.random() * 3;
        this.sawStroke(e.out, s);
        e.timer = s + 3 + Math.random() * 5;
      } else if (e.kind === "clack") {
        // Practice blades: a quick exchange of wooden knocks.
        this.knock(e.out, { body: 340, bright: 1600, level: 0.22, decay: 0.06 });
        e.burst = e.burst > 0 ? e.burst - 1 : 1 + Math.floor(Math.random() * 4);
        e.timer = e.burst > 0 ? 0.22 + Math.random() * 0.25 : 1.5 + Math.random() * 3.5;
      }
    }
    // Drips in the dark.
    if (l.cave > 0.3) {
      this.dripTimer -= dt;
      if (this.dripTimer <= 0) {
        this.dripTimer = 0.6 + Math.random() * 2.2;
        this.drip(l.cave);
      }
    }
  }

  private drip(level: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const t = ctx.currentTime;
    const f = 900 + Math.random() * 900;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.9, t + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12 * level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 1.6 - 0.8;
    osc.connect(g).connect(p);
    p.connect(this.beds!);
    if (this.echo) p.connect(this.echo.input);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  /** A footstep on a surface (intensity 0-1, from the gait). */
  footstep(surface: FootSurface, intensity: number, side: "left" | "right") {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const id: SfxId = surface === "grass" || surface === "sand" ? "footstep-grass" : surface === "water" ? "water-splash" : "footstep-stone";
    const buffer = this.buffers.get(id);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    // Sand: duller and softer; wood: hollow and higher; stone: as recorded; water: a short slosh.
    const shape = {
      sand: { rate: 0.78, cutoff: 1400, gain: 0.55 },
      grass: { rate: 1, cutoff: 6000, gain: 0.6 },
      stone: { rate: 1, cutoff: 9000, gain: 0.7 },
      wood: { rate: 1.32, cutoff: 3200, gain: 0.75 },
      water: { rate: 1.6, cutoff: 3000, gain: 0.32 },
    }[surface];
    src.playbackRate.value = shape.rate * (0.94 + Math.random() * 0.12);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = shape.cutoff;
    const g = ctx.createGain();
    g.gain.value = shape.gain * (0.35 + 0.65 * Math.min(1, intensity));
    const p = ctx.createStereoPanner();
    p.pan.value = side === "left" ? -0.12 : 0.12;
    src.connect(filter).connect(g).connect(p).connect(this.sfx!);
    if (this.echo) p.connect(this.echo.input);
    src.start(ctx.currentTime, surface === "water" ? 0.05 : 0, surface === "water" ? 0.35 : undefined);
  }

  /** A one-shot (discovery, pickup, the beacon catching). */
  cue(id: "pickup" | "discovery" | "beacon" | "complete" | "open" | "close" | "lamp", level = 1) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const map: Record<typeof id, SfxId> = { pickup: "pickup", discovery: "checkpoint-complete", beacon: "wind-gust", complete: "victory", open: "glass-open", close: "glass-close", lamp: "ui-select" };
    const buffer = this.buffers.get(map[id]);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 0.7 * level;
    src.connect(g).connect(this.sfx!);
    src.start();
  }

  private analyser: AnalyserNode | null = null;
  /** Development and tests: what is playing (bed targets, emitters) and the measured level of the bed bus. */
  probe() {
    if (!this.ctx || !this.bed || !this.beds) return null;
    if (!this.analyser) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      this.beds.connect(this.analyser);
    }
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const beds = Object.fromEntries(Object.entries(this.bed).map(([k, b]) => [k, Math.round(b.level * 1000) / 1000]));
    return { state: this.ctx.state, rms: Math.round(Math.sqrt(sum / buf.length) * 10000) / 10000, beds, emitters: this.emitterCount, ducked: this.ducked };
  }

  suspend() {
    if (this.ctx?.state === "running") void this.ctx.suspend();
  }

  resume() {
    if (this.ctx?.state === "suspended") void this.ctx.resume();
    this.applyVolumes();
  }

  dispose() {
    this.disposed = true;
    for (const n of this.nodes) {
      try {
        n.stop();
      } catch {
        /* Already stopped. */
      }
    }
    this.nodes = [];
    this.surfLfo = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}
