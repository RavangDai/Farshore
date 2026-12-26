import type { TrialId } from "../arcade/arcade.ts";
import { isAdventure, isCave, type GameState } from "../arcade/arcade-runtime.ts";
import { START_GAP, type CaveState } from "../encounters/cave-runner.ts";
import { dreadOf, type GlasshouseState } from "../encounters/glasshouse.ts";
import { BOW, arrowTime, axeZ, strikeZ, type MythicState, type Shot } from "../encounters/mythic.ts";
import { BEATS_PER_SECTION, LANE_SEMITONES, songEnd } from "../encounters/sirens-rhythm.ts";
import type { AdventureState } from "../encounters/odyssey-games.ts";
import type { LoopName, SceneName } from "./ambience.ts";
import type { SoundName } from "./sounds.ts";

// Sound follows the simulation, never the other way round: each frame
// compares the engine's previous and next state and names what was heard.
// Pan runs from -1 (left) to 1 (right); rate shifts pitch (2 is an octave up).

/** `distance` runs from 0 (beside you) to 1 (far off): farther is quieter, darker and wetter. */
export type Cue = { sound: SoundName; pan?: number; gain?: number; rate?: number; delay?: number; distance?: number };
/**
 * `lead` is set only where a rival really keeps score against the player (the
 * rings contest, the rival in the garden race). `peril` (0..1) is how
 * close the round is to being lost, from the rules that would lose it.
 */
export type AudioFrame = {
  cues: Cue[];
  loops: Partial<Record<LoopName, number>>;
  scene: SceneName;
  lead?: "player" | "rival" | "even";
  tension?: number;
  peril?: number;
  /** The scene's animated characters sound their own footfalls: the timed and per-tile steps stand down. */
  stepsDriven?: boolean;
};

const semitones = (n: number) => 2 ** (n / 12);
const clamp01 = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
/** The Sirens' four strings sound C, E flat, G and B flat over the passage's C minor drone, against recipes tuned to C. */
export const laneRate = (lane: number) => semitones(LANE_SEMITONES[lane] ?? 0);
/** The sung chord under each section: C minor, F minor, C minor, G minor. */
const PAD_ROOTS = [0, 5, 0, 7];
/** How far ahead of the song clock the backing is scheduled on the audio clock, ms. */
export const RHYTHM_LOOKAHEAD = 120;

/** Everything an encounter can sound, so it can be rendered while the briefing is read. */
const round: SoundName[] = ["countdown", "go", "victory", "defeat"];
export const encounterSounds: Record<TrialId, SoundName[]> = {
  cyclops: [...round, "jump", "land", "slide", "swish", "coin", "rescue", "precise", "hit", "pass-by", "windup", "throw", "roar", "crash", "giant-step", "step-stone", "step-sand", "wool", "cave-air", "torch", "drip", "rumble", "wind", "sea"],
  lotus: [...round, "step-grass", "step-stone", "step-wood", "ui-confirm", "rescue", "blessing", "relic", "hit", "costly", "garden-air", "bird"],
  aeolus: [...round, "flap", "blessing", "precise", "hull-crack", "costly", "wind", "sea", "creak"],
  circe: [...round, "her-step", "step-stone", "rustle", "glass-crack", "shatter", "glass-scrape", "sting", "shriek", "whisper", "rescue", "relic", "thunder", "distant-thunder", "heartbeat", "rain-glass", "cave-air", "drip", "creak", "hit"],
  sirens: [...round, "siren-note", "lyre", "song-won", "song-lost", "sea", "creak", "beat-drum", "beat-tick", "beat-pad", "perfect-chime", "note-miss"],
  scylla: [...round, "hiss", "strike", "clang", "ting", "hull-crack", "splash", "oar", "sea", "whirlpool", "creak", "thunder"],
  calypso: [...round, "hop", "driftwood", "rescue", "charge", "thunder", "hit", "splash-big", "rain", "wind", "distant-thunder"],
  bow: [...round, "bow-draw", "bow-release", "arrow", "thunk", "ting", "gust", "hall-air", "torch"],
};

export function audioFrame(prev: GameState | null, next: GameState, options: { stepsDriven?: boolean; /** The way the camera faces (a heading), where it is not the way he does. */ facing?: number } = {}): AudioFrame {
  const frame: AudioFrame = { cues: [], loops: {}, scene: "sea" };
  if (options.stepsDriven) frame.stepsDriven = true;
  if (isCave(next)) cave(prev && isCave(prev) ? prev : null, next, frame);
  else if (isAdventure(next)) adventure(prev && isAdventure(prev) && prev.id === next.id ? prev : null, next, frame);
  else mythic(prev && !isCave(prev) && !isAdventure(prev) && prev.id === next.id ? prev : null, next, frame, options.facing);
  if (prev && next.done && !prev.done) frame.cues.push({ sound: next.won ? "victory" : "defeat" });
  const { tension, peril } = danger(next, frame);
  frame.tension = tension;
  frame.peril = next.done ? 0 : peril;
  return frame;
}

/** Hits taken against the hits that lose: one from the end is near defeat. */
const hitPeril = (hits: number, limit: number) => (hits >= limit - 1 ? 1 : hits >= limit - 2 ? 0.3 : 0);
const late = (elapsed: number, duration: number) => clamp01((elapsed / Math.max(1, duration) - 0.7) / 0.3);

/**
 * How tense the moment is and how near the round is to being lost, each 0..1,
 * from the rules that decide it: a closing pursuer, the whirlpool's pull, the
 * Sirens' temptation, a rival ahead as time runs out, hits against the limit.
 * The score opens its drive with tension; peril thins it under a heartbeat.
 */
export function danger(s: GameState, frame: AudioFrame): { tension: number; peril: number } {
  if (isCave(s)) {
    const giant = frame.loops.giant ?? 0;
    return { tension: giant, peril: Math.max(hitPeril(s.hits, 3), clamp01((giant - 0.82) * 5)) };
  }
  if (isAdventure(s)) {
    if (s.id === "lotus") return { tension: /^(Pursuit|Intercept|Pincer|Undertow)/.test(s.rivalLine) ? 0.75 : s.carrying ? 0.45 : 0.25, peril: hitPeril(s.hits, 3) };
    if (s.id === "aeolus") return { tension: clamp01(0.25 + Math.abs(s.gust) / 40 + (s.mood === "blow" ? 0.3 : s.mood === "inhale" ? 0.2 : 0)), peril: hitPeril(s.hits, 3) };
    if (s.id === "calypso") return { tension: s.lightning ? 0.85 : clamp01(0.3 + late(s.elapsed, s.duration) * 0.4), peril: hitPeril(s.hits, 3) };
    return { tension: 0.5, peril: hitPeril(s.hits, 3) };
  }
  if (s.id === "cyclops") return { tension: s.phase === "warning" ? 0.9 : 0.4, peril: hitPeril(s.hits, 3) };
  if (s.id === "sirens") return { tension: clamp01(0.2 + s.temptation / 100), peril: clamp01((s.temptation - 60) / 35) };
  if (s.id === "scylla") {
    const warned = s.attacks.some(a => !a.result && s.clock >= a.warnAt);
    return { tension: clamp01(Math.max((frame.loops.whirlpool ?? 0) * 0.8, warned ? 0.75 : 0.35, s.phase / 3.5)), peril: Math.max(hitPeril(s.hits, 5), clamp01((16 - s.escape) / 12)) };
  }
  // The glasshouse: she is the score. Nothing but rain while she is far off, and a heart going when she is not.
  if (s.id === "circe") {
    const dread = s.phase === "caught" ? 0 : dreadOf(s);
    return { tension: clamp01(0.12 + dread * 0.95), peril: clamp01((dread - 0.42) * 1.8) };
  }
  // At the bow: a rival ahead tightens the music, and more so as the end nears.
  const behind = s.rivalScore > s.score, left = BOW.turns - s.turn;
  return { tension: clamp01((behind ? 0.55 : 0.3) + (left <= 1 ? 0.35 : 0)), peril: behind ? (left <= 0 ? 0.9 : left <= 1 ? 0.4 : 0) : 0 };
}

function cave(prev: CaveState | null, s: CaveState, frame: AudioFrame) {
  const { cues, loops } = frame;
  frame.scene = s.zone === "cave" ? "cave" : s.zone === "collapse" ? "collapse" : "daylight";
  loops.giant = clamp01(1 - (s.cyclops.gap - 8) / (START_GAP - 8));
  loops.run = s.done || s.jump > 0 || s.slide > 0 ? 0 : clamp01(s.speed / 30);
  if (!prev) return;
  const pan = (lane: number) => (lane - 1) * 0.6, here = pan(s.lane);
  if (s.jump > 0 && prev.jump === 0) cues.push({ sound: "jump", pan: here });
  if (s.landedAt !== prev.landedAt) cues.push({ sound: "land", pan: here });
  if (s.slide > 0 && prev.slide <= 0) cues.push({ sound: "slide", pan: here });
  if (s.lane !== prev.lane) cues.push({ sound: "swish", pan: here });
  if (s.coinsTaken > prev.coinsTaken) cues.push({ sound: "coin", pan: here, rate: semitones(Math.min(7, s.combo)) });
  if (s.sheepSaved > prev.sheepSaved) cues.push({ sound: "rescue" });
  if (s.precision > prev.precision) cues.push({ sound: "precise", pan: here });
  if (s.hits > prev.hits) cues.push({ sound: "hit", pan: here });
  const passed = new Set(prev.obstacles.filter(o => o.resolved).map(o => o.id));
  for (const o of s.obstacles) if (o.resolved && !passed.has(o.id) && o.lane !== s.lane) cues.push({ sound: "pass-by", pan: pan(o.lane), gain: 0.7 });
  const giant = s.cyclops, was = prev.cyclops.state;
  if (giant.state === "winding" && was !== "winding") cues.push({ sound: "windup", pan: pan(giant.windLane) * 0.5 });
  if (giant.state === "throwing" && was === "winding") cues.push({ sound: "throw" });
  if (giant.state === "roaring" && was !== "roaring") cues.push({ sound: "roar" });
  const landed = new Set(prev.boulders.filter(b => b.resolved).map(b => b.id));
  for (const b of s.boulders) if (b.resolved && !landed.has(b.id)) cues.push({ sound: "crash", pan: pan(b.lane) });
}

/** How loud and from where: `p` as heard by Kael, looking along `facing`. */
function heard(s: GlasshouseState, p: { x: number; z: number }, facing = s.hero.face) {
  const dx = p.x - s.hero.x, dz = p.z - s.hero.z, d = Math.hypot(dx, dz);
  return { pan: d < 0.6 ? 0 : Math.max(-0.9, Math.min(0.9, (-dx * Math.cos(facing) + dz * Math.sin(facing)) / d)), distance: clamp01(d / 22) };
}

/** Everything he would hear in the glasshouse, most of all her. */
function glasshouse(prev: GlasshouseState, s: GlasshouseState, frame: AudioFrame, facing?: number) {
  const { cues } = frame, her = heard(s, s.her, facing), here = { pan: 0 };
  // Her heels, further off under hard rain: the player's best warning.
  if (s.her.steps !== prev.her.steps && her.distance < 0.95) cues.push({ sound: "her-step", ...her, gain: (s.her.mode === "hunt" ? 1.25 : 0.9) * (1 - 0.45 * clamp01((s.storm.rain - 0.5) * 2)), rate: s.her.mode === "hunt" ? 1.08 : 1 });
  if (s.noise.n > prev.noise.n && s.hero.running && !frame.stepsDriven) cues.push({ sound: "step-stone", ...here, gain: 0.8 });
  if ((s.hidden >= 0) !== (prev.hidden >= 0) && s.phase === "play") cues.push({ sound: "rustle", ...here });
  // Freeing somebody: it goes a crack at a time.
  if (s.work?.kind === "free" && prev.work && Math.floor(s.work.done * 5) > Math.floor(prev.work.done * 5)) cues.push({ sound: "glass-crack", ...here, gain: 0.6 + 0.5 * s.work.done, rate: 0.9 + 0.3 * s.work.done });
  if (s.work?.kind === "take" && !prev.work) cues.push({ sound: "rustle", ...here, gain: 0.6, rate: 1.2 });
  if (s.carrying && !prev.carrying) cues.push({ sound: "relic", ...here });
  if (s.freed > prev.freed) cues.push({ sound: "shatter", ...here }, { sound: "rescue", delay: 0.5 });
  if (s.her.mode === "hunt" && prev.her.mode !== "hunt") cues.push({ sound: "sting", gain: 0.85, rate: 1.06 });
  if (s.storm.phase === "warning" && prev.storm.phase !== "warning") cues.push({ sound: "distant-thunder", gain: 0.9 });
  if (s.storm.phase === "flash" && prev.storm.phase !== "flash") cues.push({ sound: "thunder", delay: 0.12, gain: 0.9 });
  if (s.scare && s.scare.n !== prev.scare?.n) {
    const at = heard(s, s.scare, facing);
    if (s.scare.kind === "turn") cues.push({ sound: "glass-scrape", ...at }, { sound: "sting", gain: 0.55, delay: 0.16 });
    else if (s.scare.kind === "window") cues.push({ sound: "sting", ...at, gain: 1 }, { sound: "glass-scrape", ...at, gain: 0.8, delay: 0.08 });
    else if (s.scare.kind === "pane") cues.push({ sound: "shatter", ...at, gain: 1.1, delay: 0.25 }, { sound: "sting", gain: 0.4, delay: 0.3 });
    else if (s.scare.kind === "lean") cues.push({ sound: "whisper", pan: 0.2, gain: 1.3 }, { sound: "sting", gain: 0.35, rate: 0.7 });
    else cues.push({ sound: "shriek" }, { sound: "sting", gain: 1 }, { sound: "hit", delay: 0.1 }, { sound: "glass-crack", delay: 0.8 }, { sound: "glass-crack", delay: 1.15, rate: 0.85 }, { sound: "glass-crack", delay: 1.5, rate: 0.72, gain: 1.2 });
  }
}

function mythic(prev: MythicState | null, s: MythicState, frame: AudioFrame, facing?: number) {
  const { cues, loops } = frame;
  if (s.id === "bow") frame.lead = s.score > s.rivalScore ? "player" : s.rivalScore > s.score ? "rival" : "even";
  if (s.id === "cyclops") {
    frame.scene = "cave";
    if (!prev || prev.id !== "cyclops") return;
    const stepped = Math.abs(s.player.x - prev.player.x) + Math.abs(s.player.y - prev.player.y);
    if (stepped) cues.push({ sound: "step-stone", gain: s.stance === "sneak" ? 0.6 : 1 });
    if (stepped > 1) cues.push({ sound: "step-stone", delay: 0.14 });
    if (s.hidden && !prev.hidden) cues.push({ sound: "wool" });
    if (s.phase === "warning" && prev.phase !== "warning") cues.push({ sound: "windup", gain: 0.8 });
    if (s.phase === "player" && prev.phase === "warning") cues.push({ sound: "crash", gain: 0.8 }, ...(s.hits > prev.hits ? [{ sound: "hit" as const }] : []));
  } else if (s.id === "circe") {
    frame.scene = "glasshouse";
    loops.downpour = s.done ? 0.3 : s.storm.rain;
    if (prev?.id === "circe") glasshouse(prev, s, frame, facing);
  } else if (s.id === "sirens") {
    frame.scene = "calm";
    if (!prev || prev.id !== "sirens") return;
    // The backing is scheduled a little ahead on the audio clock, so every beat
    // lands on time however the frames fall. Each tick covers the song time
    // between the last tick's horizon and its own, so nothing sounds twice.
    const from = prev.clock + RHYTHM_LOOKAHEAD, to = s.clock + RHYTHM_LOOKAHEAD;
    if (to > from) {
      const end = songEnd(s);
      for (let k = Math.max(0, Math.ceil((from - s.songStart) / s.beat)); s.songStart + k * s.beat <= to; k++) {
        const at = s.songStart + k * s.beat;
        if (at <= from || at >= end) continue;
        const delay = Math.max(0, (at - s.clock) / 1000);
        cues.push(k % 4 === 0 ? { sound: "beat-drum", delay } : { sound: "beat-tick", delay, gain: k % 2 ? 0.7 : 1 });
        if (k % BEATS_PER_SECTION === 0) cues.push({ sound: "beat-pad", delay, rate: semitones(PAD_ROOTS[(k / BEATS_PER_SECTION) % PAD_ROOTS.length] - 12) });
      }
      // The Sirens sing each note softly as it reaches the line: the melody the lyre answers.
      for (const n of s.chart) if (n.section > 0 && n.at > from && n.at <= to) cues.push({ sound: "siren-note", rate: laneRate(n.lane), gain: 0.3, pan: 0.55, delay: Math.max(0, (n.at - s.clock) / 1000) });
    }
    // A judgement sounds at once: the lyre answers a strike, a dull string marks a miss.
    if (s.judged > prev.judged && s.judge) {
      const j = s.judge, pan = (j.lane - 1.5) * 0.3;
      if (j.grade === "perfect") cues.push({ sound: "lyre", rate: laneRate(j.lane), pan }, { sound: "perfect-chime", rate: laneRate(j.lane), gain: 0.7 });
      else if (j.grade === "good") cues.push({ sound: "lyre", rate: laneRate(j.lane), pan, gain: 0.8 });
      else cues.push({ sound: "note-miss", pan, gain: j.grade === "stray" ? 0.4 : 1 });
    }
    if (s.done && !prev.done) cues.push({ sound: s.won ? "song-won" : "song-lost" });
  } else if (s.id === "scylla") {
    frame.scene = "strait";
    // The oars are heard stroke by stroke (below), never on a clock of their own.
    loops.row = 0;
    // Charybdis grows louder as her current at the ship strengthens, and roars when she surges.
    loops.whirlpool = s.done ? 0 : clamp01(0.2 + s.pull / 3.2 + (s.surging ? 0.2 : 0));
    if (!prev || prev.id !== "scylla") return;
    // Each catch: the blades bite the water as the ship surges, louder the harder the crew pulls against the current.
    if (s.strokes > prev.strokes) cues.push({ sound: "oar", pan: -0.3, gain: 0.7 + 0.3 * clamp01(s.pull / 2.5) });
    // Each head is heard from its side of the cliff: the warning hiss as it rears, the strike as it lunges.
    const side = (head: number) => 0.35 + (head % 2) * 0.3;
    for (const a of s.attacks) {
      if (a.warnAt > prev.clock && a.warnAt <= s.clock) cues.push({ sound: "hiss", pan: side(a.head), gain: a.phase ? 1 : 0.8 });
      if (a.launchAt > prev.clock && a.launchAt <= s.clock) cues.push({ sound: "strike", pan: side(a.head) });
    }
    if (s.judged > prev.judged && s.judge) {
      const pan = -0.25;
      // A perfect parry rings, and the ship's surge is heard as the water rushes past.
      if (s.judge.grade === "perfect") cues.push({ sound: "clang", pan }, { sound: "ting", delay: 0.04 }, { sound: "ting", delay: 0.12, rate: 1.5, gain: 0.7 }, { sound: "swish", delay: 0.08, rate: 0.7, gain: 0.8 });
      else if (s.judge.grade === "blocked") cues.push({ sound: "clang", pan, gain: 0.85 });
      else cues.push({ sound: "hull-crack", pan }, { sound: "splash", delay: 0.06, pan });
    }
    // A new phase: thunder over the strait.
    if (s.phase > prev.phase && s.phase >= 1) cues.push({ sound: "thunder", gain: s.phase === 1 ? 0.5 : 0.8 });
  } else {
    frame.scene = "hall";
    if (!prev || prev.id !== "bow") return;
    // The string creaks as the draw begins; moving the sight is silent, since a pointer moves it every frame.
    if (s.drawing && !prev.drawing) cues.push({ sound: "bow-draw", gain: 0.6 });
    if (s.shot && (s.shots.length > prev.shots.length || s.rivalShots.length > prev.rivalShots.length)) arrow(cues, s.shot, s.shot.owner === "player" ? -0.3 : 0.4);
    if (s.wind !== prev.wind) cues.push({ sound: "gust", gain: 0.6 });
  }
}

/** A shot: the release, the flight, one ring as it passes each axe, and the strike where it comes to rest, timed with the hall's own flight. */
function arrow(cues: Cue[], shot: Shot, pan: number) {
  cues.push({ sound: "bow-release", pan }, { sound: "arrow", pan, delay: 0.05 });
  for (let i = 1; i <= Math.min(BOW.axes, shot.rings); i++) cues.push({ sound: "ting", pan: pan * 0.5, delay: arrowTime(axeZ(i)) / 1000, rate: semitones(i - 1), gain: 0.6 });
  cues.push({ sound: "thunk", pan: pan * 0.5, delay: arrowTime(strikeZ(shot)) / 1000 });
}

function adventure(prev: AdventureState | null, s: AdventureState, frame: AudioFrame) {
  const { cues, loops } = frame;
  if (s.id === "lotus") {
    frame.scene = "garden";
    if (!prev || prev.id !== "lotus") return;
    const pursuing = (line: string) => /^(Pursuit|Intercept)/.test(line);
    if (!frame.stepsDriven && (s.player.x !== prev.player.x || s.player.y !== prev.player.y)) cues.push({ sound: "step-grass", gain: 0.8, pan: (s.player.x - 7) / 10 });
    if (s.carrying && !prev.carrying) cues.push({ sound: "ui-confirm" });
    if (s.rescued > prev.rescued) cues.push({ sound: "rescue" });
    if (s.protection > prev.protection) cues.push({ sound: "blessing" });
    if (s.relicsFound > prev.relicsFound) cues.push({ sound: "relic" });
    if (s.hits > prev.hits) cues.push({ sound: "hit" });
    if (pursuing(s.rivalLine) && !pursuing(prev.rivalLine)) cues.push({ sound: "costly", gain: 0.6 });
  } else if (s.id === "aeolus") {
    frame.scene = "gale";
    // The gale loop swells under a crosswind and a golden gust as well as the steady wind.
    loops.gust = clamp01(Math.abs(s.gust) / 32 + (s.mood === "blow" ? 0.45 : 0) + (s.boost > 0 ? 0.25 : 0));
    if (!prev || prev.id !== "aeolus") return;
    // The sail fills (Space pressed) with a flap of canvas.
    if (s.sail && !prev.sail) cues.push({ sound: "flap" });
    if (s.windCount > prev.windCount) cues.push({ sound: "costly", gain: 0.55 });
    if (s.blessings > prev.blessings) cues.push({ sound: "blessing" });
    if (s.perfectPasses > prev.perfectPasses) cues.push({ sound: "precise" });
    if (s.hits > prev.hits) cues.push({ sound: "hull-crack" });
  } else if (s.id === "calypso") {
    frame.scene = "storm";
    if (!prev || prev.id !== "calypso") return;
    const pan = (x: number) => (x - 3.5) / 5;
    const struck = !!s.lightning && !!prev.lightning && s.lightning.warning <= 0 && prev.lightning.warning > 0;
    if (s.moveClock > prev.moveClock) cues.push({ sound: "hop", pan: pan(s.x) });
    if (s.wood > prev.wood) cues.push({ sound: "driftwood" });
    if (s.progress > prev.progress) cues.push({ sound: "rescue" });
    if (s.lightning && !prev.lightning) cues.push({ sound: "charge", pan: pan(s.lightning.x) });
    if (struck) cues.push({ sound: "thunder", pan: pan(s.lightning!.x) });
    if (s.hits > prev.hits) cues.push({ sound: struck ? "hit" : "splash-big" });
  } else frame.scene = "cave";
}
