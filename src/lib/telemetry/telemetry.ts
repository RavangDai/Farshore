// Gameplay telemetry: watches a round from the outside, by comparing the
// engine's state before and after each step, and writes down what it measured.
// The engines are untouched, and nothing is estimated: a number a round never
// produced is simply absent from its record.

import { trialFor, type Difficulty, type TrialId } from "../arcade/arcade.ts";
import { isAdventure, isBow, isCave, isSong, type GameState } from "../arcade/arcade-runtime.ts";
import type { RoundEvent } from "../arcade/commentary.ts";
import { meanReaction } from "../ai/player-model.ts";
import { NOTE_NAMES } from "../ai/sirens.ts";
import { AVOIDANCE, caveProgress, occupiesLane, type CaveState, type ObstacleKind } from "../encounters/cave-runner.ts";
import type { HuntResult } from "../encounters/lotus-hunt.ts";
import type { RaceResult } from "../encounters/lotus-race.ts";
import type { BowState, GlasshouseState, GridState, SongState, StraitState } from "../encounters/mythic.ts";
import { mazePath, type LotusState, type Point, type RaftState, type WindState } from "../encounters/odyssey-games.ts";
import { MEMORY_LIMITS, type AttemptOutcome, type Setback, type TrialAttempt, type TrialEvent, type TrialMode } from "./types.ts";

type Metrics = Record<string, number>;
type Reading = { metrics: Metrics; labels: Record<string, string>; rival: string };

/** Watches one kind of encounter. `seen` is called for every step, in order. */
interface Probe<S extends GameState> {
  seen(prev: S, next: S, dt: number, note: (cause: string, where?: string) => void, decide: (text: string) => void): void;
  read(s: S): Reading;
}

const round = (n: number, places = 0) => { const k = 10 ** places; return Math.round(n * k) / k; };
const share = (part: number, whole: number) => (whole > 0 ? round((part / whole) * 100) : 0);
const bump = (map: Map<string, number>, key: string, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
const slug = (text: string) => text.toLowerCase().replace(/^(an?|the) /, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** The share of the run spent in each band, and the band that held most of it. */
function shares(names: string[], ms: number[]) {
  const total = ms.reduce((a, b) => a + b, 0), top = ms.indexOf(Math.max(...ms));
  return { pct: ms.map(v => share(v, total)), top, topName: total > 0 ? names[top] : "", topShare: share(ms[top], total) };
}

// ------------------------------------------------------------- Cyclops' Cave

const LANES = ["left", "middle", "right"];
const HAZARDS: Record<ObstacleKind, string> = {
  pillar: "a fallen pillar", crate: "a crate", boulder: "a rolling boulder", lowrock: "a low rock",
  beam: "an overhead beam", debris: "falling rubble", fire: "a flame vent", crack: "a cracked floor",
};
const CAVE_ZONES: Record<string, string> = { cave: "the narrow passage", collapse: "the collapsing hall", daylight: "the run to daylight" };

class CaveProbe implements Probe<CaveState> {
  private changes = 0;
  private jumps = 0;
  private slides = 0;
  private minGap = Infinity;
  private thrownHits = 0;
  private obstacleHits = 0;

  seen(prev: CaveState, next: CaveState, _dt: number, note: (cause: string, where?: string) => void) {
    if (next.lane !== prev.lane) this.changes++;
    if (prev.jump === 0 && next.jump > 0) this.jumps++;
    if (prev.slide === 0 && next.slide > 0) this.slides++;
    this.minGap = Math.min(this.minGap, next.cyclops.gap);
    if (next.damageTaken <= prev.damageTaken) return;
    const where = `the ${LANES[next.lane]} lane of ${CAVE_ZONES[next.zone] ?? "the cave"}`;
    const thrown = next.boulders.find(b => b.resolved && occupiesLane(next, b.lane) && prev.boulders.some(p => p.id === b.id && !p.resolved));
    if (thrown) { this.thrownHits++; note("a thrown boulder", where); return; }
    // The obstacle that struck is the one settled this step, in his lane, that nothing he was doing answers.
    const struck = next.obstacles.find(o => o.resolved && occupiesLane(next, o.lane) && prev.obstacles.some(p => p.id === o.id && !p.resolved)
      && !(AVOIDANCE[o.kind].jump && next.jump > 0) && !(AVOIDANCE[o.kind].slide && next.slide > 0));
    this.obstacleHits++;
    note(struck ? HAZARDS[struck.kind] : "an obstacle", where);
  }

  read(s: CaveState): Reading {
    const lanes = shares(LANES, s.laneMs), reaction = meanReaction(s.model), h = s.hazards;
    const metrics: Metrics = {
      laneLeft: lanes.pct[0], laneMiddle: lanes.pct[1], laneRight: lanes.pct[2], laneTop: lanes.topShare,
      laneChanges: this.changes, jumps: this.jumps, slides: this.slides,
      hitsTaken: s.damageTaken, boulderThrows: s.ai.stats.attacks, boulderHits: this.thrownHits, obstacleHits: this.obstacleHits,
      jumpsMet: h.jump.met, jumpsFailed: h.jump.failed, slidesMet: h.slide.met, slidesFailed: h.slide.failed, dodgesMet: h.lane.met, dodgesFailed: h.lane.failed,
      sheepSaved: s.sheepSaved, distance: Math.round(s.distance), progress: Math.round(caveProgress(s) * 100), precise: s.precision,
    };
    if (reaction !== null) metrics.reactionMs = Math.round(reaction);
    if (Number.isFinite(this.minGap)) metrics.closestGap = Math.round(this.minGap);
    const labels: Record<string, string> = { zone: CAVE_ZONES[s.zone] ?? "the cave" };
    if (lanes.topName) labels.favouriteLane = lanes.topName;
    const hunted = s.plans.map(p => `${p.label} (${p.outcome})`).join("; ");
    return { metrics, labels, rival: hunted || `Gorrath threw ${s.ai.stats.attacks} boulders and ${this.thrownHits} struck` };
  }
}

/** The original grid-stealth cave, still playable from the briefing. */
class GridProbe implements Probe<GridState> {
  private dashes = 0;
  private hides = 0;
  seen(prev: GridState, next: GridState, _dt: number, note: (cause: string, where?: string) => void) {
    if (next.turn > prev.turn) { if (next.stance === "dash") this.dashes++; if (next.hidden) this.hides++; }
    if (next.hits > prev.hits) note("the giant's marked smash");
  }
  read(s: GridState): Reading {
    return { metrics: { turns: s.turn, hitsTaken: s.hits, dashes: this.dashes, hiddenMoves: this.hides }, labels: { variant: "original tactics" }, rival: "Gorrath searched by sound" };
  }
}

// ------------------------------------------------------------- Lotus-Eaters

const QUADRANTS = ["top left", "top right", "bottom left", "bottom right"];
const quadrantOf = (p: Point, maze: string[]) => (p.y * 2 >= maze.length ? 2 : 0) + (p.x * 2 >= maze[0].length ? 1 : 0);

class LotusProbe implements Probe<LotusState> {
  private steps = 0;
  private legSteps = 0;
  private legFrom: Point | null = null;
  private ideal = 0;
  private walked = 0;
  private tiles = new Set<string>();
  private repeats = 0;
  private quadMs = [0, 0, 0, 0];
  private rescues: number[] = [];
  private route: string[] = [];
  private caughtCarrying = 0;
  private moly = 0;

  seen(prev: LotusState, next: LotusState, dt: number, note: (cause: string, where?: string) => void, decide: (text: string) => void) {
    const maze = next.layout.maze;
    this.legFrom ??= { ...prev.player };
    if (!this.tiles.size) this.tiles.add(`${prev.player.x},${prev.player.y}`);
    this.quadMs[quadrantOf(next.player, maze)] += dt;
    const caught = next.damageTaken > prev.damageTaken;
    if (caught) {
      if (prev.carrying) this.caughtCarrying++;
      note("a guardian's grasp", `the ${QUADRANTS[quadrantOf(prev.player, maze)]} of the garden${prev.carrying ? ", leading a sailor" : ""}`);
      // A catch sends him back to the ship; the leg he was on never finished.
      this.legFrom = { ...next.player }; this.legSteps = 0;
      return;
    }
    if (Math.abs(next.player.x - prev.player.x) + Math.abs(next.player.y - prev.player.y) === 1) {
      this.steps++; this.legSteps++;
      const key = `${next.player.x},${next.player.y}`;
      if (this.tiles.has(key)) this.repeats++; else this.tiles.add(key);
    }
    if (next.protection > prev.protection + 1000) this.moly++;
    const picked = !prev.carrying && next.carrying, landed = next.rescued > prev.rescued;
    if (!picked && !landed) return;
    // A leg runs from the ship to a sailor, or from a sailor to the ship: the steps taken against the shortest open path.
    this.ideal += mazePath(this.legFrom, next.player, maze).length;
    this.walked += this.legSteps;
    this.legFrom = { ...next.player }; this.legSteps = 0;
    if (picked) {
      const where = QUADRANTS[quadrantOf(next.player, maze)];
      this.route.push(where);
      decide(`Went for the sailor in the ${where}.`);
    } else this.rescues.push(round(next.elapsed / 1000));
  }

  read(s: LotusState): Reading {
    const quads = shares(QUADRANTS, this.quadMs);
    const metrics: Metrics = {
      sailorsRescued: s.rescued, relics: s.relicsFound, steps: this.steps, tilesSeen: this.tiles.size,
      repeatedSteps: share(this.repeats, Math.max(1, this.steps)), hitsTaken: s.damageTaken, caughtCarrying: this.caughtCarrying, moly: this.moly, areaTop: quads.topShare,
    };
    if (this.walked > 0) metrics.routeEfficiency = Math.min(100, share(this.ideal, this.walked));
    if (this.rescues.length) { metrics.firstRescue = this.rescues[0]; metrics.lastRescue = this.rescues[this.rescues.length - 1]; }
    const labels: Record<string, string> = {};
    if (quads.topName) labels.favouriteArea = `the ${quads.topName}`;
    if (this.route.length) labels.route = this.route.join(", then ");
    return { metrics, labels, rival: s.debug.algorithm ? `The guardians used ${s.debug.algorithm}` : "" };
  }
}

// ------------------------------------------------------------------- Aeolus

class WindProbe implements Probe<WindState> {
  private lifts = 0;
  private lastLift = 0;
  private gaps: number[] = [];
  private bands = [0, 0, 0];
  private gates = 0;
  seen(prev: WindState, next: WindState, dt: number, note: (cause: string, where?: string) => void) {
    const lift = next.liftHistory.at(-1);
    if (lift !== undefined && lift !== prev.liftHistory.at(-1)) { this.lifts++; if (this.lastLift) this.gaps.push(lift - this.lastLift); this.lastLift = lift; }
    this.bands[next.y < 140 ? 0 : next.y > 260 ? 2 : 1] += dt;
    for (const g of next.gates) if (g.passed && prev.gates.some(p => p.x >= g.x && p.center === g.center && !p.passed)) this.gates++;
    if (next.hits > prev.hits) note(/headland/i.test(next.feedback) ? "a gate's headland" : "the open shore", next.y < 200 ? "on the left side" : "on the right side");
  }
  read(s: WindState): Reading {
    const b = shares(["high", "middle", "low"], this.bands);
    const metrics: Metrics = { lifts: this.lifts, gatesPassed: this.gates, perfectGates: s.perfectPasses, blessings: s.blessings, hitsTaken: s.damageTaken, flownHigh: b.pct[0], flownMiddle: b.pct[1], flownLow: b.pct[2], progress: share(Math.min(s.distance, s.course), s.course) };
    if (this.gaps.length) metrics.liftEveryMs = Math.round(this.gaps.reduce((a, c) => a + c, 0) / this.gaps.length);
    return { metrics, labels: b.topName ? { favouriteHeight: b.topName } : {}, rival: s.debug.algorithm ? `The winds used ${s.debug.algorithm}` : "" };
  }
}

// ------------------------------------------------------------------ Calypso

class RaftProbe implements Probe<RaftState> {
  private hops = { forward: 0, back: 0, left: 0, right: 0 };
  private falls = 0;
  private strikes = 0;
  seen(prev: RaftState, next: RaftState, _dt: number, note: (cause: string, where?: string) => void) {
    if (next.moveClock > prev.moveClock) {
      if (next.row > prev.row || next.progress > prev.progress) this.hops.forward++;
      else if (next.row < prev.row && next.hits === prev.hits) this.hops.back++;
      else if (next.x < prev.x - 0.5) this.hops.left++;
      else if (next.x > prev.x + 0.5) this.hops.right++;
    }
    if (next.damageTaken > prev.damageTaken) {
      const lightning = /lightning/i.test(next.feedback);
      if (lightning) this.strikes++; else this.falls++;
      note(lightning ? "a marked lightning strike" : "a missed landing", prev.row > 0 ? `row ${prev.row} of the crossing` : "the near shore");
    }
  }
  read(s: RaftState): Reading {
    const metrics: Metrics = { shoresReached: s.progress, driftwood: s.wood, falls: this.falls, lightning: this.strikes, hitsTaken: s.damageTaken, hopsForward: this.hops.forward, hopsBack: this.hops.back, hopsSideways: this.hops.left + this.hops.right };
    return { metrics, labels: {}, rival: s.debug.algorithm ? `The storm used ${s.debug.algorithm}` : "" };
  }
}

// -------------------------------------------------------------------- Circe

class GlasshouseProbe implements Probe<GlasshouseState> {
  private ms = 0;
  private runMs = 0;
  private hiddenMs = 0;
  private huntMs = 0;
  private hides = 0;
  private flashes = 0;
  private areas = [0, 0, 0];
  private area = (z: number) => (z > 6 ? "near the door" : z > -8 ? "in the middle beds" : "at her workbench end");
  seen(prev: GlasshouseState, next: GlasshouseState, dt: number, note: (cause: string, where?: string) => void) {
    this.ms += dt;
    if (next.hero.running) this.runMs += dt;
    if (next.hidden >= 0) this.hiddenMs += dt;
    if (next.her.mode === "hunt") this.huntMs += dt;
    if (next.hidden >= 0 && prev.hidden < 0) this.hides++;
    this.areas[next.hero.z > 6 ? 0 : next.hero.z > -8 ? 1 : 2] += dt;
    if (next.storm.phase === "flash" && next.her.seeing && prev.storm.phase !== "flash") this.flashes++;
    if (next.hits > prev.hits) note("Vessaline's hands", this.area(prev.hero.z));
    else if (next.misses > prev.misses) note(next.storm.phase === "flash" ? "a flash of lightning" : next.hero.running ? "being seen on the run" : "her lamp", this.area(next.hero.z));
  }
  read(s: GlasshouseState): Reading {
    const metrics: Metrics = { crewFreed: s.freed, timesCaught: s.hits, timesHunted: s.misses, huntedSeconds: Math.round(this.huntMs / 1000), running: share(this.runMs, this.ms), hiding: share(this.hiddenMs, this.ms), hides: this.hides, lightningSightings: this.flashes };
    const a = shares(["near the door", "in the middle beds", "at her workbench end"], this.areas);
    return { metrics, labels: a.topName ? { favouriteArea: a.topName } : {}, rival: `Vessaline hunted you ${s.misses} time${s.misses === 1 ? "" : "s"}` };
  }
}

// ------------------------------------------------------------------- Sirens

class SongProbe implements Probe<SongState> {
  private worst = 0;
  seen(prev: SongState, next: SongState, _dt: number, note: (cause: string, where?: string) => void) {
    this.worst = Math.max(this.worst, next.temptation);
    if (next.misses <= prev.misses) return;
    const lanes = next.laneMisses.map((n, i) => n - prev.laneMisses[i]), most = lanes.indexOf(Math.max(...lanes));
    note("missed notes", Math.max(...lanes) > 0 ? `the ${NOTE_NAMES[most].toLowerCase()} lane` : undefined);
  }
  read(s: SongState): Reading {
    const worst = s.laneMisses.indexOf(Math.max(...s.laneMisses)), struck = s.perfects + s.goods;
    const metrics: Metrics = { accuracy: struck + s.misses ? Math.round((struck / (struck + s.misses)) * 100) : 0, perfects: s.perfects, bestCombo: s.bestCombo, notesMissed: s.misses, temptation: Math.min(100, Math.round(this.worst)), missedRed: s.laneMisses[0], missedBlue: s.laneMisses[1], missedGreen: s.laneMisses[2], missedGold: s.laneMisses[3] };
    return { metrics, labels: Math.max(...s.laneMisses) > 0 ? { weakestLane: NOTE_NAMES[worst].toLowerCase() } : {}, rival: `The Choir sang ${Math.max(0, s.section)} of ${s.sections} verses` };
  }
}

// ------------------------------------------------------------------- Scylla

class StraitProbe implements Probe<StraitState> {
  private rowMs = 0;
  private ms = 0;
  private bands = [0, 0, 0];
  private struck = [0, 0, 0];
  private lowest = 100;
  seen(prev: StraitState, next: StraitState, dt: number, note: (cause: string, where?: string) => void) {
    if (next.phase < 1) return;
    this.ms += dt;
    if (next.rowing) this.rowMs += dt;
    this.lowest = Math.min(this.lowest, next.escape);
    this.bands[next.guard] += dt;
    if (next.hits > prev.hits && next.judge) {
      this.struck[next.judge.lane]++;
      note("one of Vhorrak's tendrils", ["high on the hull", "amidships", "low on the hull"][next.judge.lane]);
    }
  }
  read(s: StraitState): Reading {
    const b = shares(["high", "middle", "low"], this.bands);
    const metrics: Metrics = { deflected: s.blocks, perfectParries: s.perfects, hitsTaken: s.hits, rowing: share(this.rowMs, this.ms), shieldHigh: b.pct[0], shieldMiddle: b.pct[1], shieldLow: b.pct[2], closestToVortex: Math.round(this.lowest), progress: Math.round(s.maxEscape), phaseReached: s.phase };
    return { metrics, labels: b.topName ? { favouriteShield: b.topName } : {}, rival: s.strategy ? `Vhorrak's last plan: ${s.strategy.label}` : s.rivalLine };
  }
}

// ------------------------------------------------------------------- Ithaca

class BowProbe implements Probe<BowState> {
  private draws: number[] = [];
  seen(prev: BowState, next: BowState, _dt: number, note: (cause: string, where?: string) => void) {
    if (next.shots.length <= prev.shots.length) return;
    const axes = next.shots[next.shots.length - 1], shot = next.shot ?? next.lastShot;
    if (shot) this.draws.push(shot.aim.tension);
    if (axes < 5) note("a poor arrow", `${axes} of 12 rings${next.blocked ? `, with ring ${next.blocked} narrowed` : ""}`);
  }
  read(s: BowState): Reading {
    const n = s.shots.length, metrics: Metrics = { axes: s.score, rivalAxes: s.rivalScore, margin: s.score - s.rivalScore, arrows: n, perfectArrows: s.shots.filter(v => v >= 12).length, blocked: s.ai.stats.attacksLanded };
    if (n) { metrics.axesPerArrow = round(s.score / n, 1); metrics.worstArrow = Math.min(...s.shots); metrics.bestArrow = Math.max(...s.shots); }
    if (this.draws.length) metrics.drawPercent = Math.round(this.draws.reduce((a, b) => a + b, 0) / this.draws.length);
    return { metrics, labels: n ? { arrows: s.shots.join(", ") } : {}, rival: `Corvane shot ${s.rivalShots.join(", ") || "no arrows"}` };
  }
}

function probeFor(s: GameState): Probe<GameState> {
  const p: unknown = isCave(s) ? new CaveProbe() : isBow(s) ? new BowProbe() : isSong(s) ? new SongProbe()
    : isAdventure(s) ? (s.id === "lotus" ? new LotusProbe() : s.id === "aeolus" ? new WindProbe() : s.id === "calypso" ? new RaftProbe() : null)
      : s.id === "cyclops" ? new GridProbe() : s.id === "circe" ? new GlasshouseProbe() : s.id === "scylla" ? new StraitProbe() : null;
  return (p ?? { seen() {}, read: () => ({ metrics: {}, labels: {}, rival: "" }) }) as Probe<GameState>;
}

// ----------------------------------------------------------------- recorder

export type RecorderOptions = { mode: TrialMode; tactic: string };
/** A finished recording, before memory gives it an id, a date and its voyage. */
export type AttemptDraft = Omit<TrialAttempt, "id" | "at" | "voyage" | "notables">;

const EVENT_OF: Partial<Record<RoundEvent["kind"], TrialEvent["kind"]>> = { hit: "setback", miss: "setback", danger: "rival", rival: "rival", progress: "milestone", streak: "milestone", score: "milestone", win: "end", loss: "end" };

/** What ended a lost round, in a few words: the engine's own last word, or the setback that did it. */
function lossCause(s: GameState, last: Setback | undefined): string {
  if (isCave(s)) return s.hits < 3 ? "the giant closing the gap" : last?.cause ?? "three hits";
  if (isAdventure(s)) return s.hits >= 3 ? last?.cause ?? "three hits" : "the storm closing in as time ran out";
  if (s.id === "circe") return "Vessaline catching you once too often";
  if (s.id === "sirens") return "the song's temptation";
  if (s.id === "scylla") return s.escape <= 0 ? "the whirlpool" : "five strikes on the hull";
  if (s.id === "bow") return "Corvane's higher count of rings";
  return last?.cause ?? "";
}

/**
 * Records one round. Feed it every committed step, then `finish` it when the
 * round ends (or is left). It never changes the state it is shown.
 */
export class TrialRecorder {
  private readonly probe: Probe<GameState>;
  private readonly options: RecorderOptions;
  private setbacks: Setback[] = [];
  private decisions: TrialEvent[] = [];
  private causes = new Map<string, number>();
  private places = new Map<string, number>();
  private closed = false;

  constructor(initial: GameState, options: RecorderOptions) {
    this.probe = probeFor(initial);
    this.options = options;
  }

  observe(prev: GameState, next: GameState) {
    if (this.closed || prev === next) return;
    const at = round(next.elapsed / 1000);
    this.probe.seen(prev, next, Math.max(0, next.elapsed - prev.elapsed), (cause, where) => {
      bump(this.causes, cause);
      if (where) bump(this.places, where);
      if (this.setbacks.length < MEMORY_LIMITS.setbacks) this.setbacks.push({ at, cause, ...(where ? { where } : {}) });
    }, text => { if (this.decisions.length < 8) this.decisions.push({ at, kind: "decision", text }); });
  }

  /** Closes the recording. Returns null when there is nothing worth keeping (left before play began). */
  finish(s: GameState, outcome: AttemptOutcome, log: readonly RoundEvent[] = []): AttemptDraft | null {
    if (this.closed) return null;
    this.closed = true;
    const seconds = round(s.elapsed / 1000);
    if (outcome === "abandoned" && seconds < 3) return null;
    const { metrics, labels, rival } = this.probe.read(s);
    for (const [cause, n] of this.causes) metrics[`hit:${slug(cause)}`] = n;
    const top = (map: Map<string, number>) => [...map].sort((a, b) => b[1] - a[1])[0];
    const cause = top(this.causes), place = top(this.places);
    if (cause) labels.frequentCause = cause[0];
    if (place) labels.frequentPlace = place[0];
    if (outcome === "lost") { const why = lossCause(s, this.setbacks.at(-1)); if (why) labels.endedBy = why; }
    if (this.setbacks.length) labels.lastSetback = this.setbacks[this.setbacks.length - 1].cause;
    const trial = trialFor(s.id as TrialId);
    const told: TrialEvent[] = log.filter(e => e.detail && EVENT_OF[e.kind]).map(e => ({ at: round(e.at / 1000), kind: EVENT_OF[e.kind]!, text: e.detail.slice(0, 140) }));
    const middle = [...told.filter(e => e.kind !== "end"), ...this.decisions].sort((a, b) => a.at - b.at);
    const events: TrialEvent[] = [
      { at: 0, kind: "start", text: `${trial.title} began: ${trial.objective}`.slice(0, 140) },
      // The opening and the close are always kept; between them, the latest.
      ...middle.slice(-(MEMORY_LIMITS.events - 2)),
      { at: seconds, kind: "end", text: (outcome === "abandoned" ? "Left before it was decided." : s.feedback).slice(0, 140) },
    ];
    metrics.won = outcome === "won" ? 1 : 0;
    metrics.seconds = seconds;
    metrics.score = Math.max(0, Math.round(s.score));
    metrics.bestStreak = s.bestCombo;
    return {
      trial: s.id as TrialId, mode: this.options.mode, difficulty: s.difficulty, outcome, seconds, score: metrics.score,
      reason: (outcome === "abandoned" ? "Left before it was decided." : s.feedback).slice(0, 200),
      metrics, labels, setbacks: this.setbacks, events, rival: { tactic: this.options.tactic.slice(0, 80), did: rival.slice(0, 200) },
    };
  }
}

// ------------------------------------------------------- the garden exhibitions

/** The rescue race: the human's own board, with how the rival captain did beside it. */
export function raceDraft(draft: AttemptDraft, r: RaceResult, layout: string): AttemptDraft {
  const outcome: AttemptOutcome = r.winner === "human" ? "won" : r.winner === "ai" ? "lost" : "drawn";
  const metrics: Metrics = { ...draft.metrics, won: outcome === "won" ? 1 : 0, seconds: round(r.ms / 1000), rivalRescued: r.ai.rescued, sailorsRescued: r.human.rescued, rescueLead: r.human.rescued - r.ai.rescued };
  if (r.human.finishMs !== null) metrics.finishSeconds = round(r.human.finishMs / 1000);
  if (r.ai.finishMs !== null) metrics.rivalFinishSeconds = round(r.ai.finishMs / 1000);
  return {
    ...draft, mode: "race", outcome, metrics, seconds: round(r.ms / 1000),
    labels: { ...draft.labels, garden: layout },
    reason: `${r.winner === "human" ? "Won" : r.winner === "ai" ? "Lost" : "Drew"} the rescue race ${r.human.rescued} sailors to ${r.ai.rescued}.`,
    rival: { tactic: "Guardian-aware route search", did: `Brought ${r.ai.rescued} of 3 sailors aboard${r.ai.finishMs !== null ? ` in ${round(r.ai.finishMs / 1000)} s` : ""}` },
  };
}

/** The Warden Hunt, where the player drives the guardians against the rival captain. */
export function huntDraft(r: HuntResult, difficulty: Difficulty, layout: string): AttemptDraft {
  const outcome: AttemptOutcome = r.winner === "hunters" ? "won" : r.winner === "odysseus" ? "lost" : "drawn", seconds = round(r.ms / 1000);
  const reason = `${outcome === "won" ? "Won" : outcome === "lost" ? "Lost" : "Drew"} the hunt: ${r.catches} of 3 catches, ${r.rescued} of 6 sailors reached the ship.`;
  return {
    trial: "lotus", mode: "hunt", difficulty, outcome, seconds, score: r.catches, reason,
    metrics: { won: outcome === "won" ? 1 : 0, seconds, score: r.catches, catches: r.catches, sailorsEscaped: r.rescued, leaps: r.leaps, sprints: r.sprints, thirdHunterSeconds: round(r.thirdMs / 1000) },
    labels: { garden: layout }, setbacks: [],
    events: [{ at: 0, kind: "start", text: "The Warden Hunt began: the player drove the guardians." }, { at: seconds, kind: "end", text: reason }],
    rival: { tactic: "Guardian-aware route search", did: `Sprinted ${r.sprints} times and leapt ${r.leaps} times` },
  };
}
