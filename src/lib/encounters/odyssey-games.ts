import { validPlan, type AttemptSummary, type Difficulty, type OpponentPlan } from "../arcade/arcade.ts";
import { AEOLUS, CALYPSO, LOTUS, LOTUS_TRAINED, PROGRESSION, stageOfCount, stageOfShare, tuned, type Stage } from "./progression.ts";

export type AdventureId = "lotus" | "cyclops" | "aeolus" | "calypso";
export type Point = { x: number; y: number };
/**
 * A Lotus-Eaters garden: its walls and where everything starts. The classic
 * garden is the original encounter; the race and the trained rival also use
 * generated gardens (see lotus-layouts.ts), which follow the same rules.
 */
export type LotusLayout = {
  id: string;
  name: string;
  /** Rows of "#" (hedge) and "." (path). */
  maze: string[];
  ship: Point;
  sailors: Point[];
  guardians: Point[];
  pickups: Point[];
  relics: Point[];
  /** The guardians' patrol route when they are not chasing. */
  waypoints: Point[];
};
export type AIDebug = { algorithm: string; state: string; target: string; prediction: string; confidence: number; pathLength: number; decision: string };
type Base = { id: AdventureId; difficulty: Difficulty; plan: OpponentPlan; practice: boolean; seed: number; /** A campaign round grows harder stage by stage (progression.ts); the race, the hunt and training stay as they were trained. */ ramp?: boolean; /** Adaptive pressure from the player's last five rounds, 0-1 (arcade/adaptive.ts); 0 plays the table. */ adapt?: number; elapsed: number; done: boolean; won: boolean; feedback: string; rivalLine: string; score: number; rivalScore: number; hits: number; damageTaken: number; successes: number; misses: number; combo: number; bestCombo: number; invulnerable: number; duration: number; debug: AIDebug };
export type LotusState = Base & { id: "lotus"; layout: LotusLayout; player: Point; previous: Point; sailors: Point[]; carrying: boolean; rescued: number; guardians: Point[]; guardClock: number; moveClock: number; protection: number; pickups: Point[]; patrol: number; relics: Point[]; relicsFound: number; camp?: number; /** Where each guardian stood before its last step: the movement a player sees. */ lastGuardians?: Point[]; /** Campaign garden only: what each warden is doing, how many steps it keeps hunting after losing you, how long moly lasts, and whether the post-catch protection ends on your first step. */ wardenModes?: WardenMode[]; memory?: number[]; molyMs?: number; respawn?: boolean };
/** A campaign warden's current errand. */
export type WardenMode = "patrol" | "pursuit" | "intercept" | "guard" | "search";
export type Obstacle = { lane: number; kind: "rock" | "crate" | "beam" | "gap" | "sheep" | "coin"; remaining: number; warning: number };
export type RunnerState = Base & { id: "cyclops"; lane: number; history: number[]; jump: number; slide: number; gap: number; obstacles: Obstacle[]; spawn: number; wave: number; coins: number; precision: number };
export type WindGate = { x: number; center: number; gap: number; passed: boolean; pickup: "wind" | "repair"; collected: boolean; hit?: boolean };
export type WindState = Base & { id: "aeolus"; y: number; vy: number; gates: WindGate[]; spawn: number; wave: number; blessings: number; gust: number; gustClock: number; liftHistory: number[]; lastCenter: number; perfectPasses: number };
export type RaftRow = { offset: number; speed: number; width: number };
export type RaftState = Base & { id: "calypso"; x: number; row: number; progress: number; rows: RaftRow[]; moveClock: number; crossing: number; stormClock: number; lightning: { x: number; row: number; warning: number; age: number } | null; wood: number; gatheredRows: number[] };
export type AdventureState = LotusState | RunnerState | WindState | RaftState;
export type AdventureAction = { type: "move"; dx: number; dy: number } | { type: "jump" } | { type: "slide" } | { type: "lift" };
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const tier = (s: Base) => ["easy", "normal", "hard"].indexOf(s.difficulty);
/** The stage a round has reached (progression.ts). Practice, and rounds without the ramp, stay in stage 1. */
export function adventureStage(s: AdventureState): Stage {
  if (!s.ramp || s.practice) return 1;
  if (s.id === "lotus") return Math.min(3, s.rescued + 1) as Stage;
  if (s.id === "calypso") return stageOfCount(s.crossing, 5);
  return stageOfShare(s.elapsed / s.duration);
}
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
function end(s: Base, won: boolean, message: string) { s.done = true; s.won = won; s.feedback = message; if (won) s.score += Math.max(0, 3 - s.hits) * 150; }
function reward(s: Base, points = 100) { s.score += points; s.successes++; s.combo++; s.bestCombo = Math.max(s.combo, s.bestCombo); }
function damage(s: Base, message: string) { if (s.invulnerable > 0) return false; s.hits++; s.damageTaken++; s.combo = 0; s.invulnerable = 1800; s.feedback = message; if (s.hits >= 3) end(s, false, message); return true; }

// A shared tile movement model, extending the original cave grid into a rescue maze.
export const LOTUS_MAZE = [
  "###############", "#.............#", "#.###.###.###.#", "#...#...#...#.#", "###.#.#.###.#.#", "#...#.#.....#.#", "#.###.#####.#.#", "#.....#.....#.#", "#.###.#.###.#.#", "#.............#", "###############",
];
export const LOTUS_SHIP = { x: 1, y: 9 };
export const LOTUS_CLASSIC: LotusLayout = {
  id: "classic",
  name: "The lotus garden",
  maze: LOTUS_MAZE,
  ship: LOTUS_SHIP,
  sailors: [{ x: 1, y: 1 }, { x: 13, y: 1 }, { x: 13, y: 9 }],
  guardians: [{ x: 7, y: 1 }, { x: 11, y: 5 }],
  pickups: [{ x: 3, y: 3 }, { x: 9, y: 7 }],
  relics: [{ x: 3, y: 5 }, { x: 11, y: 3 }, { x: 9, y: 9 }],
  waypoints: [{ x: 7, y: 1 }, { x: 13, y: 5 }, { x: 9, y: 9 }, { x: 5, y: 5 }, { x: 1, y: 1 }],
};
/** Whether a tile is open path. `maze` defaults to the classic garden; anything but an array (such as an index from `Array.every`) is ignored. */
export const walkable = (p: Point, maze?: string[]) => (Array.isArray(maze) ? maze : LOTUS_MAZE)[p.y]?.[p.x] === ".";
export function mazePath(start: Point, goal: Point, maze: string[] = LOTUS_MAZE): Point[] {
  const frontier = [{ point: start, path: [] as Point[], cost: 0 }], visited = new Set<string>();
  while (frontier.length) {
    frontier.sort((a, b) => a.cost + Math.abs(a.point.x - goal.x) + Math.abs(a.point.y - goal.y) - b.cost - Math.abs(b.point.x - goal.x) - Math.abs(b.point.y - goal.y));
    const node = frontier.shift()!, key = `${node.point.x},${node.point.y}`;
    if (same(node.point, goal)) return node.path;
    if (visited.has(key)) continue;
    visited.add(key);
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const point = { x: node.point.x + dx, y: node.point.y + dy };
      if (walkable(point, maze)) frontier.push({ point, path: [...node.path, point], cost: node.cost + 1 });
    }
  }
  return [];
}
function newRows(s: Base, stage: Stage = 1): RaftRow[] {
  // The widest gap is under two hop lengths, preserving a reachable landing.
  const current = s.ramp ? tuned(CALYPSO.current, s.difficulty, stage, s.adapt) : [0.2, 0.32, 0.44][tier(s)];
  return Array.from({ length: 7 }, (_, i) => ({ offset: i % 2 ? 1.3 : 0, speed: (i % 2 ? -1 : 1) * current * (s.plan.source === "ai" ? 1.15 : 1), width: [4.1, 3.9, 3.8][tier(s)] }));
}
export function newAdventure(id: AdventureId, difficulty: Difficulty, plan: OpponentPlan, practice = false, seed = 4200, options: { layout?: LotusLayout; ramp?: boolean; adapt?: number } = {}): AdventureState {
  if (!validPlan(id, plan) || !["easy", "normal", "hard"].includes(difficulty)) throw new Error("Unsupported encounter rules");
  const b: Base = { id, difficulty, plan: { ...plan }, practice, seed, ...(options.ramp ? { ramp: true } : {}), ...(options.ramp && !practice && options.adapt ? { adapt: Math.max(0, Math.min(1, options.adapt)) } : {}), elapsed: 0, done: false, won: false, feedback: "", rivalLine: "", score: 0, rivalScore: 0, hits: 0, damageTaken: 0, successes: 0, misses: 0, combo: 0, bestCombo: 0, invulnerable: 0, duration: practice ? 20000 : 75000, debug: { algorithm: "Patrol", state: "Observing", target: "None", prediction: "No history yet", confidence: 0, pathLength: 0, decision: "Awaiting first decision" } };
  if (id === "lotus") {
    const layout = options.layout ?? LOTUS_CLASSIC, copy = (points: Point[]) => points.map(p => ({ ...p }));
    const where = layout.ship.x < layout.maze[0].length / 2 ? (layout.ship.y > layout.maze.length / 2 ? "bottom left" : "top left") : layout.ship.y > layout.maze.length / 2 ? "bottom right" : "top right";
    const s: LotusState = { ...b, id, layout, relics: copy(layout.relics), relicsFound: 0, duration: practice ? 60000 : [180000, 150000, 120000][tier(b)], player: { ...layout.ship }, previous: { ...layout.ship }, sailors: copy(layout.sailors), carrying: false, rescued: 0, guardians: copy(layout.guardians), guardClock: 0, moveClock: 0, protection: 0, pickups: copy(layout.pickups), patrol: 0, feedback: `Find a sailor, then return to the ship at the ${where}.`, rivalLine: "Patrol · the guardians keep watch over the lotus garden." };
    if (b.ramp) {
      // The campaign garden: the seed staggers the patrols so no two rounds play alike.
      s.patrol = (seed % 5) * 9;
      s.molyMs = tuned(LOTUS.molyMs, difficulty, 1, b.adapt);
      s.wardenModes = s.guardians.map(() => "patrol");
      s.memory = s.guardians.map(() => 0);
      while (s.guardians.length < lotusWardenCount(s)) spawnWarden(s);
    }
    return s;
  }
  if (id === "cyclops") return { ...b, id, coins: 0, precision: 0, lane: 1, history: [1], jump: 0, slide: 0, gap: 70, obstacles: [], spawn: 1700, wave: 0, feedback: "Watch the horizon. Change lanes, jump crates, and slide under beams.", rivalLine: "Polyphemus is closing in. Every attack is warned before it reaches you." };
  if (id === "aeolus") return { ...b, id, perfectPasses: 0, y: 200, vy: 0, gates: [], spawn: 1200, wave: 0, blessings: 0, gust: 0, gustClock: 0, liftHistory: [], lastCenter: 200, feedback: "Tap Lift in short bursts. Sail through the clear water between the rocks.", rivalLine: "Aeolus sends a gentle breeze. Read the next opening." };
  return { ...b, id: "calypso", duration: practice ? 60000 : 150000, x: 3.5, row: 0, progress: 0, rows: newRows(b), moveClock: 0, crossing: 1, stormClock: 5000, lightning: null, wood: 0, gatheredRows: [], feedback: "Hop onto a timber. Cross seven currents, then rest on the far shore.", rivalLine: "The current carries every timber. Choose your landing before you jump." };
}
/**
 * Settles what Odysseus's tile means right now: relics, a sailor to escort,
 * moly, a delivery at the ship, or a guardian on the same tile (a catch). The
 * Lotus Hunt calls it after a human-driven hunter steps; the garden's own
 * moves and guard steps call it themselves.
 */
export function lotusCheckInPlace(s: LotusState) {
  if (s.ramp) {
    collectMoly(s);
    if (lotusCatch(s)) return;
  }
  const relic = s.relics.findIndex(p => same(p, s.player));
  if (relic >= 0) { s.relics.splice(relic, 1); s.relicsFound++; reward(s, 125); s.feedback = `Laurel relic ${s.relicsFound}/3 recovered. +125 points. The crew still needs you.`; }
  const sailor = s.sailors.findIndex(p => same(p, s.player));
  if (!s.carrying && sailor >= 0) { s.sailors.splice(sailor, 1); s.carrying = true; s.feedback = "A sailor follows you. Bring them to the ship at the bottom left."; }
  if (!s.ramp) collectMoly(s);
  if (s.carrying && same(s.player, s.layout.ship)) {
    s.carrying = false; s.rescued++; reward(s, 500); s.feedback = `${s.rescued} of ${s.practice ? 1 : 3} sailors safe aboard.`;
    if (s.rescued >= (s.practice ? 1 : 3)) end(s, true, "Your companions remember Ithaca. The ship leaves the lotus shore.");
    else if (s.ramp && !s.practice && s.rescued <= 2) s.feedback += ` ${PROGRESSION.lotus.announce[s.rescued - 1]}`;
  }
  if (!s.ramp) lotusCatch(s);
}

function collectMoly(s: LotusState) {
  const pickup = s.pickups.findIndex(p => same(p, s.player));
  if (pickup < 0) return;
  const ward = s.molyMs ?? LOTUS_TRAINED.molyMs;
  s.pickups.splice(pickup, 1);
  s.protection = ward;
  s.score += 75;
  s.feedback = `Moly protects you for ${Math.round(ward / 1000)} seconds. Make for the ship!`;
}

function lotusCatch(s: LotusState): boolean {
  const touched = s.guardians.some(p => same(p, s.player)) || (!!s.ramp && lotusBodyOn(s, s.player));
  if (s.protection || !touched || !damage(s, "A warden caught you. You return to the ship; keep an eye on the patrols.")) return false;
  if (s.carrying) { s.sailors.push({ ...s.player }); s.carrying = false; }
  s.player = { ...s.layout.ship };
  s.previous = { ...s.layout.ship };
  // The campaign's post-catch protection ends with the first step off the ship.
  if (s.ramp) { s.invulnerable = RESPAWN_MS; s.respawn = true; }
  return true;
}
/**
 * One step of Odysseus, changing the state in place. Returns false, leaving
 * the state untouched, for a move that is not allowed yet or runs into a hedge.
 * `adventureAction` uses this on a copy; the race and the training server use
 * it directly, so every caller plays by the same rules.
 */
export function lotusMoveInPlace(s: LotusState, dx: number, dy: number): boolean {
  if (s.done || s.moveClock > 0 || Math.abs(dx) + Math.abs(dy) !== 1) return false;
  const point = { x: s.player.x + dx, y: s.player.y + dy };
  if (!walkable(point, s.layout.maze)) return false;
  s.previous = s.player; s.player = point; s.moveClock = 170;
  if (s.respawn && !same(point, s.layout.ship)) { s.respawn = false; s.invulnerable = 0; }
  lotusCheckInPlace(s);
  return true;
}
/**
 * Advances the garden by `dt` milliseconds in place: timers, the guardians'
 * patrol and pursuit, and the time limit. Guardian indices in `held` belong to
 * someone else (the Lotus Hunt's human-driven hunter): the guard step leaves
 * them where they stand and keeps their last-step direction.
 */
export function lotusTickInPlace(s: LotusState, dt: number, held?: ReadonlySet<number>) {
  if (s.done) return;
  if (s.ramp && !held?.size) { lotusCampaignTick(s, dt); return; }
  const t = tier(s), maze = s.layout.maze;
  // The garden the PPO rival was trained in: fixed pace and range, never ramped.
  const step = LOTUS_TRAINED.guardStepMs[t];
  const range = LOTUS_TRAINED.chaseRange[t];
  s.elapsed += dt; s.invulnerable = Math.max(0, s.invulnerable - dt);
  s.moveClock = Math.max(0, s.moveClock - dt); s.protection = Math.max(0, s.protection - dt); s.guardClock += dt;
  if (s.guardClock >= step) {
    s.guardClock = 0; s.patrol++;
    s.lastGuardians = s.guardians.map((p, i) => (held?.has(i) && s.lastGuardians?.[i]) || { ...p });
    const waypoints = s.layout.waypoints;
    s.guardians = s.guardians.map((guard, i) => {
      if (held?.has(i)) return guard;
      const near = Math.abs(guard.x - s.player.x) + Math.abs(guard.y - s.player.y), detected = near <= Math.max(range, 7), chasing = range > 0 && near <= range;
      let target = waypoints[(Math.floor(s.patrol / 9) + i * 2) % waypoints.length];
      // The briefing plan shapes the second guardian from Medium up: the
      // pincer cuts you off from the far side, the undertow takes the
      // junction ahead or the path home. It may hold a spot only briefly.
      const plan = s.plan.source === "ai" ? s.plan.planId : "patrol";
      // A guardian that has held one spot for 4 steps patrols for the next 6.
      const camping = i === 1 && ((s.camp ?? 0) >= 4 || (s.camp ?? 0) < 0);
      if (chasing && !camping) {
        target = s.player;
        if (i === 1 && plan === "pincer") {
          const lead = s.guardians[0], dx = Math.sign(s.player.x - lead.x), dy = Math.sign(s.player.y - lead.y);
          const flank = { x: s.player.x + dx * 2, y: s.player.y + dy * 2 };
          target = walkable(flank, maze) ? flank : s.player;
        } else if (i === 1 && (plan === "undertow" || t === 2)) {
          const home = s.carrying && plan === "undertow" ? mazePath(s.player, s.layout.ship, maze)[2] : undefined;
          const prediction = { x: s.player.x + s.player.x - s.previous.x, y: s.player.y + s.player.y - s.previous.y };
          target = home ?? (walkable(prediction, maze) ? prediction : s.player);
        }
        s.rivalLine = plan === "pincer" ? "Pincer · one guardian follows, the other circles to cut you off." : plan === "undertow" || t === 2 ? (s.carrying && plan === "undertow" ? "Undertow · a guardian moves to block your way back to the ship." : "Intercept · a guardian is heading for your next junction.") : "Pursuit · detected! The guardian follows the shortest open path.";
      } else s.rivalLine = "Patrol · guardians follow the garden paths. Walls block their movement.";
      const path = mazePath(guard, target, maze);
      s.debug = { algorithm: t === 0 ? range ? "Patrol FSM + short A* pursuit" : "Patrol FSM" : t === 1 ? "A* pursuit" : "A* interception", state: chasing ? t === 2 && i === 1 ? "Intercept" : "Pursuit" : "Patrol", target: `${target.x}, ${target.y}`, prediction: `${s.player.x + s.player.x - s.previous.x}, ${s.player.y + s.player.y - s.previous.y}`, confidence: detected ? .8 : .2, pathLength: path.length, decision: s.rivalLine };
      if (i === 1) { const held = s.camp ?? 0; s.camp = held >= 4 ? -6 : held < 0 ? held + 1 : path.length === 0 && chasing ? held + 1 : 0; }
      return path[0] || guard;
    });
    lotusCheckInPlace(s);
  }
  if (!s.done && s.elapsed >= s.duration) end(s, false, "The storm closes in. Try a shorter route and keep moving.");
}
/* ------------------------------------------------ the campaign garden */

/** How long the protection after a catch lasts at most (it ends sooner, on your first step off the ship). */
export const RESPAWN_MS = 1200;
const keyOf = (p: Point) => `${p.x},${p.y}`;
/**
 * Steps along the paths from `from` to every tile, as a grid indexed
 * `y * width + x`; -1 where it cannot reach. The fast form, for the wardens
 * and the demonstration, which ask it many times a second.
 */
export function distanceGrid(from: Point, maze: string[]): Int16Array {
  const w = maze[0].length, h = maze.length, d = new Int16Array(w * h).fill(-1), queue = new Int32Array(w * h);
  if (from.x < 0 || from.y < 0 || from.x >= w || from.y >= h) return d;
  let head = 0, tail = 0;
  const start = from.y * w + from.x;
  d[start] = 0; queue[tail++] = start;
  while (head < tail) {
    const c = queue[head++], x = c % w, y = (c - x) / w, n = d[c] + 1;
    if (x + 1 < w && d[c + 1] < 0 && maze[y][x + 1] === ".") { d[c + 1] = n; queue[tail++] = c + 1; }
    if (y + 1 < h && d[c + w] < 0 && maze[y + 1][x] === ".") { d[c + w] = n; queue[tail++] = c + w; }
    if (x > 0 && d[c - 1] < 0 && maze[y][x - 1] === ".") { d[c - 1] = n; queue[tail++] = c - 1; }
    if (y > 0 && d[c - w] < 0 && maze[y - 1][x] === ".") { d[c - w] = n; queue[tail++] = c - w; }
  }
  return d;
}
/** A tile's distance in a `distanceGrid`, Infinity where it cannot be reached. */
export const gridAt = (grid: Int16Array, maze: string[], p: Point) => {
  const w = maze[0].length;
  if (p.x < 0 || p.y < 0 || p.x >= w || p.y >= maze.length) return Infinity;
  const v = grid[p.y * w + p.x];
  return v < 0 ? Infinity : v;
};
/** Steps along the paths from `from` to every tile it can reach, keyed "x,y". */
export function pathDistances(from: Point, maze: string[]): Map<string, number> {
  const grid = distanceGrid(from, maze), w = maze[0].length, d = new Map<string, number>();
  grid.forEach((v, i) => { if (v >= 0) d.set(`${i % w},${Math.floor(i / w)}`, v); });
  return d;
}
/**
 * A warden's next tile toward `target`: the open neighbour nearest to it along
 * the paths (it stays put on arrival). A tile another warden has just taken is
 * passed over (`taken`), so two wardens never stand on one tile.
 */
function stepToward(g: Point, toTarget: Int16Array, maze: string[], taken: (p: Point) => boolean = () => false): Point {
  let best = g, bestD = gridAt(toTarget, maze, g);
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const q = { x: g.x + dx, y: g.y + dy }, dq = gridAt(toTarget, maze, q);
    if (dq < bestD && !taken(q)) { best = q; bestD = dq; }
  }
  return best === g ? g : { ...best };
}
/** The wardens' pace right now, ms per step. */
export function lotusGuardStepMs(s: LotusState): number {
  return s.ramp ? tuned(LOTUS.guardStepMs, s.difficulty, adventureStage(s), s.adapt) : LOTUS_TRAINED.guardStepMs[tier(s)];
}
/** How long a warden's stride takes to draw: the renderer glides it over exactly this, and its body covers the tile it left for the first half. */
export function lotusGlideMs(s: LotusState): number {
  return s.ramp ? Math.min(220, lotusGuardStepMs(s) * 0.8) : 238;
}
/** How many wardens the campaign garden holds now. Practice keeps the garden's own two. */
export function lotusWardenCount(s: LotusState): number {
  return s.practice || !s.ramp ? s.layout.guardians.length : Math.max(s.layout.guardians.length, tuned(LOTUS.wardens, s.difficulty, adventureStage(s), s.adapt));
}
/** Whether a warden mid-stride still covers `p`, the tile it is leaving. */
export function lotusBodyOn(s: LotusState, p: Point): boolean {
  if (!s.lastGuardians || s.guardClock >= lotusGlideMs(s) / 2) return false;
  return s.guardians.some((g, i) => { const last = s.lastGuardians?.[i]; return !!last && !same(last, g) && same(last, p); });
}
/**
 * A new warden rises at the junction furthest from Odysseus: never within six
 * steps of him, never within four of a waiting sailor, and never inside a
 * dead-end corridor, where it would shut the way to a sailor outright.
 */
function spawnWarden(s: LotusState) {
  const maze = s.layout.maze, grid = distanceGrid(s.player, maze), sailors = s.sailors.map(p => distanceGrid(p, maze));
  const from = (p: Point) => gridAt(grid, maze, p);
  const free = (p: Point) => walkable(p, maze) && !s.guardians.some(g => same(g, p));
  const exits = (p: Point) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => walkable({ x: p.x + dx, y: p.y + dy }, maze)).length;
  const junctions: Point[] = [];
  maze.forEach((row, y) => [...row].forEach((_, x) => { const p = { x, y }; if (free(p) && exits(p) >= 3) junctions.push(p); }));
  const reachable = (p: Point) => Number.isFinite(from(p));
  const fair = junctions.filter(p => reachable(p) && from(p) >= 6 && sailors.every(d => gridAt(d, maze, p) >= 4)).sort((a, b) => from(b) - from(a))[0];
  const spots = [{ x: 7, y: 7 }, { x: 13, y: 5 }, { x: 9, y: 3 }, ...s.layout.waypoints].filter(free);
  const at = fair ?? spots.filter(p => reachable(p) && from(p) >= 6).sort((a, b) => from(b) - from(a))[0] ?? spots[0] ?? { ...s.layout.guardians[0] };
  s.guardians.push({ ...at });
  if (s.lastGuardians) s.lastGuardians.push({ ...at });
  s.wardenModes = [...(s.wardenModes ?? []), "patrol"];
  s.memory = [...(s.memory ?? []), 0];
}
const MODE_LINE: Record<WardenMode, string> = {
  patrol: "Patrol · the wardens walk the garden paths. Hedges block their senses.",
  pursuit: "Pursuit · a warden has your trail and follows the shortest open path.",
  intercept: "Intercept · a warden cuts ahead to the junction on your route.",
  guard: "Undertow · a warden moves to block your way back to the ship.",
  search: "Search · a warden lost sight of you and hunts where you were.",
};
/**
 * The campaign garden's wardens (campaign and AI Lab rounds; practice stays
 * in stage 1). Each senses you by steps along the paths, not through hedges,
 * keeps hunting for a few steps after losing you, and has a role: the first
 * hunts you, the second cuts ahead on your route (or flanks, under the pincer
 * plan), the third guards the way home while you carry a sailor. Within two
 * steps every warden simply comes for you.
 */
function lotusCampaignTick(s: LotusState, dt: number) {
  const d = s.difficulty, maze = s.layout.maze, stage = adventureStage(s), a = s.adapt;
  const step = lotusGuardStepMs(s), range = tuned(LOTUS.chaseRange, d, stage, a), memory = tuned(LOTUS.memorySteps, d, stage, a);
  const protectedBefore = s.protection > 0 || s.invulnerable > 0;
  s.elapsed += dt; s.invulnerable = Math.max(0, s.invulnerable - dt);
  s.moveClock = Math.max(0, s.moveClock - dt); s.protection = Math.max(0, s.protection - dt); s.guardClock += dt;
  if (protectedBefore && !s.protection && !s.invulnerable && lotusCatch(s) && s.done) return;
  s.molyMs = tuned(LOTUS.molyMs, d, stage, a);
  while (s.guardians.length < lotusWardenCount(s)) spawnWarden(s);
  if (s.guardClock >= step) {
    // Keep the remainder, so the real pace is the table's pace.
    s.guardClock = Math.min(s.guardClock - step, step / 2); s.patrol++;
    s.lastGuardians = s.guardians.map(p => ({ ...p }));
    const fromPlayer = distanceGrid(s.player, maze), far = (p: Point) => gridAt(fromPlayer, maze, p), waypoints = s.layout.waypoints;
    const goal = s.carrying ? s.layout.ship : [...s.sailors].sort((p, q) => Math.min(99, far(p)) - Math.min(99, far(q)))[0];
    const route = goal ? mazePath(s.player, goal, maze) : [];
    const plan = s.plan.source === "ai" ? s.plan.planId : "patrol";
    const mem = s.memory ?? [], modes: WardenMode[] = [], toward = new Map<string, Int16Array>(), moved: Point[] = [];
    // One warden can step onto Odysseus while moly protects him. The rest take other tiles.
    const before = s.guardians;
    let turn = 0;
    const taken = (p: Point) => moved.some(q => same(q, p)) || before.slice(turn + 1).some(q => same(q, p));
    s.guardians = s.guardians.map((g, i) => {
      turn = i;
      const near = far(g);
      if (near <= range) mem[i] = memory + 1; else if ((mem[i] ?? 0) > 0) mem[i]--;
      const hunting = (mem[i] ?? 0) > 0;
      let target: Point = waypoints[(Math.floor(s.patrol / 9) + i * 2) % waypoints.length], mode: WardenMode = "patrol";
      if (hunting && near > range) { target = s.player; mode = "search"; }
      else if (hunting && near <= 2) { target = s.player; mode = "pursuit"; }
      else if (hunting && i === 1) {
        mode = "intercept";
        if (plan === "pincer") {
          const lead = s.guardians[0], dx = Math.sign(s.player.x - lead.x), dy = Math.sign(s.player.y - lead.y);
          const flank = { x: s.player.x + dx * 2, y: s.player.y + dy * 2 };
          target = walkable(flank, maze) ? flank : route[Math.min(3, route.length - 1)] ?? s.player;
        } else if (plan === "undertow" && s.carrying) {
          target = route[Math.min(3, route.length - 1)] ?? s.player; mode = "guard";
        } else target = route[Math.min(3, route.length - 1)] ?? s.player;
      } else if (hunting && i === 2 && s.carrying && route.length > 4) {
        target = route[Math.floor(route.length / 2)]; mode = "guard";
      } else if (hunting) { target = s.player; mode = "pursuit"; }
      // Never stand still beside you: a target on the warden's own tile means you.
      if (same(target, g)) { target = s.player; if (mode !== "patrol") mode = "pursuit"; }
      modes.push(mode);
      // One step along a shortest path; every warden after the same tile shares one search.
      const grid = same(target, s.player) ? fromPlayer : toward.get(keyOf(target)) ?? toward.set(keyOf(target), distanceGrid(target, maze)).get(keyOf(target))!;
      const next = stepToward(g, grid, maze, taken);
      moved.push(next);
      return next;
    });
    s.memory = mem; s.wardenModes = modes;
    // The line and the inspector describe the nearest warden that is hunting you, else the nearest one.
    const rank = (i: number) => Math.min(99, far(s.guardians[i])) + (modes[i] === "patrol" ? 1000 : 0);
    const lead = s.guardians.reduce((best, _, i) => (rank(i) < rank(best) ? i : best), 0);
    const m = modes[lead] ?? "patrol", leadDistance = Math.min(99, far(s.guardians[lead]));
    s.rivalLine = MODE_LINE[m];
    s.debug = { algorithm: "A* pursuit · route interception · path-distance senses", state: m === "patrol" ? "Patrol" : m === "intercept" || m === "guard" ? "Intercept" : "Pursuit", target: `${s.player.x}, ${s.player.y}`, prediction: route[3] ? `${route[3].x}, ${route[3].y}` : "None", confidence: m === "patrol" ? .2 : .85, pathLength: leadDistance, decision: s.rivalLine };
    lotusCheckInPlace(s);
  }
  if (!s.done && s.elapsed >= s.duration) end(s, false, "The storm closes in. Try a shorter route and keep moving.");
}

export function onTimber(s: RaftState, x = s.x, row = s.row, futureMs = 0) {
  if (row === 0 || row === 8) return true;
  const r = s.rows[row - 1], phase = ((x - r.offset - r.speed * futureMs / 1000) % 5.5 + 5.5) % 5.5;
  return phase >= 0.12 && phase <= r.width - 0.12;
}
function raftFall(s: RaftState) { if (damage(s, "The sea took your landing. Back to shore—wait for a broad timber.")) { s.row = 0; s.x = 3.5; } }
export function adventureAction(state: AdventureState, action: AdventureAction): AdventureState {
  if (state.done) return state;
  const s = structuredClone(state);
  if (s.id === "lotus" && action.type === "move" && s.moveClock <= 0) {
    if (!lotusMoveInPlace(s, action.dx, action.dy)) return state;
  } else if (s.id === "cyclops") {
    if (action.type === "move" && action.dx) { s.lane = clamp(s.lane + Math.sign(action.dx), 0, 2); s.history = [...s.history, s.lane].slice(-6); }
    if ((action.type === "jump" || action.type === "move" && action.dy < 0) && !s.jump && !s.slide) s.jump = 1000;
    if ((action.type === "slide" || action.type === "move" && action.dy > 0) && !s.jump && !s.slide) s.slide = 1000;
  } else if (s.id === "aeolus" && action.type === "lift") { s.vy = -205; s.liftHistory = [...s.liftHistory, s.elapsed].slice(-8); }
  else if (s.id === "calypso" && action.type === "move" && s.moveClock <= 0) {
    if (Math.abs(action.dx) + Math.abs(action.dy) !== 1) return state;
    s.x = clamp(s.x + action.dx, 0.3, 6.7); s.row = clamp(s.row - action.dy, 0, 8); s.moveClock = 210;
    const timber = s.rows[s.row - 1];
    if (timber && onTimber(s) && !s.gatheredRows.includes(s.row)) {
      const phase = ((s.x - timber.offset) % 5.5 + 5.5) % 5.5;
      if (Math.abs(phase - timber.width / 2) < .65) { s.gatheredRows.push(s.row); s.wood++; reward(s, 75); s.feedback = `Driftwood secured. ${s.wood}/3 pieces for a repair at the next shore.`; }
    }
    if (!onTimber(s)) raftFall(s);
    else if (s.row === 8) {
      reward(s, 600); s.progress++; s.feedback = "A safe shore! Catch your breath before the next crossing.";
      if (s.wood >= 3 && s.hits > 0) { s.wood -= 3; s.hits--; s.feedback = "Three driftwood pieces repair the raft. One life restored at the safe shore."; }
      if (s.progress >= (s.practice ? 1 : 5)) end(s, true, "The storm breaks. Odysseus reaches the shore of Scheria.");
      else {
        const before = adventureStage(s);
        s.crossing++; s.row = 0; s.rows = newRows(s, adventureStage(s)); s.gatheredRows = []; s.invulnerable = 0; s.lightning = null;
        const now = adventureStage(s);
        if (now > before) s.feedback = `${s.feedback} ${PROGRESSION.calypso.announce[now - 2]}`;
      }
    }
  }
  return s;
}
export function tickAdventure(state: AdventureState, delta: number): AdventureState {
  if (state.done || !Number.isFinite(delta) || delta <= 0) return state;
  const s = structuredClone(state), dt = Math.min(100, delta);
  if (s.id === "lotus") { lotusTickInPlace(s, dt); return s; }
  const t = tier(s), before = adventureStage(s); s.elapsed += dt; s.invulnerable = Math.max(0, s.invulnerable - dt);
  const stage = adventureStage(s), d = s.difficulty;
  if (s.id === "aeolus" && stage > before) s.feedback = PROGRESSION.aeolus.announce[stage - 2];
  if (s.id === "cyclops") {
    s.jump = Math.max(0, s.jump - dt); s.slide = Math.max(0, s.slide - dt); s.spawn -= dt; s.gap = Math.min(100, s.gap + dt * .001);
    if (s.spawn <= 0) {
      const adaptive = t > 0 || s.plan.source === "ai";
      const likely = s.history.filter(n => n === s.lane).length >= 3 ? s.lane : s.history.at(-2) ?? s.lane;
      const predicting = t === 2 && (s.plan.source === "standard" || s.plan.planId === "sweep");
      const lane = adaptive ? predicting ? likely : s.lane : s.wave % 3;
      const kind = (["rock", "crate", "beam", "gap", "sheep"] as const)[s.wave % 5];
      s.obstacles.push({ lane, kind, remaining: 3100, warning: 3100 }); s.wave++; s.spawn = [2400, 2100, 1800][t];
      if (s.wave % 2 === 0) s.obstacles.push({ lane: (lane + 1) % 3, kind: "coin", remaining: 3100, warning: 3100 });
      s.rivalLine = kind === "sheep" ? "A sheep leads the way. Catch it to recover one life." : `${adaptive ? t === 2 ? "Prediction" : "Lane pursuit" : "Pattern patrol"} · ${kind} in lane ${lane + 1}. The attack is now locked.`;
      s.debug = { algorithm: t === 2 ? "Lane history prediction" : adaptive ? "Current-lane targeting" : "Patrol sequence", state: "Attack locked", target: `Lane ${lane + 1}`, prediction: `Lane ${likely + 1}`, confidence: s.history.filter(n => n === likely).length / s.history.length, pathLength: 0, decision: `${kind}; two lanes remain clear; 3100 ms warning` };
    }
    for (const obstacle of s.obstacles) {
      obstacle.remaining -= dt;
      if (obstacle.remaining > 0) continue;
      if (obstacle.kind === "coin") { if (s.lane === obstacle.lane) { s.coins++; reward(s, 50); s.feedback = "Laurel coin collected. +50 points. Watch the next warning."; } }
      else if (obstacle.kind === "sheep") { if (s.lane === obstacle.lane) { s.hits = Math.max(0, s.hits - 1); s.gap = Math.min(100, s.gap + 12); reward(s, 75); s.feedback = "The sheep finds a safe path. One life restored."; } }
      else {
        const safe = s.lane !== obstacle.lane || (obstacle.kind === "crate" || obstacle.kind === "gap") && s.jump > 0 || obstacle.kind === "beam" && s.slide > 0;
        if (safe) { const precise = s.lane === obstacle.lane; reward(s, precise ? 200 : 100); if (precise) { s.precision++; s.feedback = "Precision escape! +200 points for a timed jump or slide."; } }
        else if (damage(s, "An obstacle catches you. Watch the warning and give yourself room to react.")) s.gap -= 30;
      }
    }
    s.obstacles = s.obstacles.filter(o => o.remaining > 0);
    if (s.gap <= 0) end(s, false, "Polyphemus catches up. Dodge early to keep your lead.");
  } else if (s.id === "aeolus") {
    s.gustClock -= dt;
    if (s.gustClock <= 0) {
      const interval = s.liftHistory.length > 1 ? (s.liftHistory.at(-1)! - s.liftHistory[0]) / (s.liftHistory.length - 1) : 1000;
      const undertow = s.plan.source === "ai" && s.plan.planId === "undertow", reach = undertow ? 38 : 32;
      const push = s.ramp ? tuned(AEOLUS.windPush, d, stage, s.adapt) : t === 0 ? 0 : 22;
      s.gust = Math.sin(s.elapsed / 1900) * push + (t > 0 && (t === 2 || undertow) ? clamp((-s.vy * .16 + (700 - interval) * .025) * (undertow ? 1.25 : 1), -reach, reach) : 0);
      s.gustClock = 500;
      s.debug = { algorithm: t === 0 ? "Fixed wind" : t === 1 ? "Variable wind field" : "Adaptive counter-gust", state: s.vy < 0 ? "Ascent" : "Descent", target: `Opening ${Math.round(s.lastCenter)} px`, prediction: `Lift interval ${Math.round(interval)} ms`, confidence: Math.min(.9, s.liftHistory.length / 8), pathLength: 0, decision: `Wind force ${s.gust.toFixed(1)}; adjustment bounded to 54` };
    }
    s.vy = clamp(s.vy + (440 + s.gust) * dt / 1000, -240, 270); s.y += s.vy * dt / 1000; s.spawn -= dt;
    if (s.y < 24 || s.y > 376) { if (damage(s, "The hull meets the storm. Short taps help you hold a steady course.")) { s.y = clamp(s.y, 45, 355); s.vy = 0; } else s.y = clamp(s.y, 24, 376); }
    if (s.spawn <= 0) {
      const swing = (s.ramp ? tuned(AEOLUS.swingPx, d, stage, s.adapt) : 65) + (s.plan.source === "ai" && s.plan.planId === "pincer" ? 25 : 0);
      const desired = 200 + Math.sin(s.wave * .85) * swing;
      const center = clamp(desired, s.lastCenter - 54, s.lastCenter + 54); s.lastCenter = center;
      s.gates.push({ x: 850, center, gap: s.ramp ? tuned(AEOLUS.gapPx, d, stage, s.adapt) : [200, 175, 155][t], passed: false, pickup: s.wave % 4 === 3 ? "repair" : "wind", collected: false }); s.wave++; s.spawn = s.ramp ? tuned(AEOLUS.gateEveryMs, d, stage, s.adapt) : 2900;
      s.rivalLine = `Wind gate ${s.wave} · the clear passage is ${center < 170 ? "high" : center > 230 ? "low" : "central"}. Read ahead.`;
    }
    for (const gate of s.gates) {
      gate.x -= (s.ramp ? tuned(AEOLUS.speed, d, stage, s.adapt) : [135, 150, 165][t]) * dt / 1000;
      if (Math.abs(gate.x - 155) < 38 && Math.abs(s.y - gate.center) > gate.gap / 2 - 15) { gate.hit = true; damage(s, "Rock and storm strike the hull. Aim for the center of the next opening."); }
      if (!gate.collected && Math.abs(gate.x - 155) < 30 && Math.abs(s.y - gate.center) < 35) { gate.collected = true; s.blessings++; reward(s, 125); if (gate.pickup === "repair") s.hits = Math.max(0, s.hits - 1); s.feedback = gate.pickup === "repair" ? "Shipwright’s blessing. One hull point restored." : "A wind blessing! Keep the sail steady."; }
      if (!gate.passed && gate.x < 110) { gate.passed = true; const perfect = !gate.hit && gate.collected; reward(s, perfect ? 125 : 50); if (perfect) { s.perfectPasses++; s.feedback = "Perfect passage! Blessing collected, hull untouched. +125 points."; } }
    }
    s.gates = s.gates.filter(g => g.x > -60);
  } else {
    s.moveClock = Math.max(0, s.moveClock - dt);
    s.rows.forEach(r => { r.offset += r.speed * dt / 1000; });
    if (s.row > 0 && s.row < 8) {
      s.x += s.rows[s.row - 1].speed * dt / 1000;
      if (s.x < .15 || s.x > 6.85 || !onTimber(s)) raftFall(s);
    }
    s.stormClock -= dt;
    if (s.stormClock <= 0 && !s.lightning) {
      const warning = s.ramp ? tuned(CALYPSO.warningMs, d, stage, s.adapt) : [2400, 2000, 1700][t], row = s.row, predicted = row > 0 && row < 8 ? s.x + s.rows[row - 1].speed * warning / 1000 : s.x;
      const watch = s.plan.source === "ai" && s.plan.planId === "pincer", predicts = t === 2 || (s.plan.source === "ai" && s.plan.planId === "undertow" && t >= 1);
      const x = watch ? s.x : predicts ? predicted : s.x;
      const alternatives = [-1, 1].map(dx => s.x + dx).filter(next => next > .3 && next < 6.7 && onTimber(s, next, row, warning) && Math.abs(next - x) > .75);
      // Never target either resting shore or a landing without a verified escape.
      if (row > 0 && row < 8 && alternatives.length > 0) s.lightning = { x, row, warning, age: 0 };
      s.debug = { algorithm: t === 0 ? "Telegraphed storm" : t === 1 ? "Current-aware storm FSM" : "Landing prediction + reachability", state: s.lightning ? "Strike locked" : "Withholding strike", target: `Row ${row}; x ${x.toFixed(2)}`, prediction: `Landing ${predicted.toFixed(2)}`, confidence: t === 2 ? .85 : .4, pathLength: alternatives.length, decision: s.lightning ? "Safe alternate verified before warning" : "No safe alternate; no strike" };
      s.stormClock = (s.ramp ? tuned(CALYPSO.stormEveryMs, d, stage, s.adapt) : [10000, 8000, 6500][t]) * (s.plan.source === "ai" && s.plan.planId === "pincer" ? 0.8 : 1);
    }
    if (s.lightning) {
      s.lightning.warning -= dt;
      if (s.lightning.warning <= 0) {
        s.lightning.age += dt;
        if (s.row === s.lightning.row && Math.abs(s.x - s.lightning.x) < .6 && damage(s, "Lightning struck the marked timber. Hop away during the warning.")) { s.row = 0; s.x = 3.5; }
        if (s.lightning.age >= 300) s.lightning = null;
      }
    }
  }
  if (!s.done && s.elapsed >= s.duration) {
    const survival = s.id === "cyclops" || s.id === "aeolus";
    end(s, survival, survival ? "Open sea! The last danger falls behind you." : "The storm closes in. Try a shorter route and keep moving.");
  }
  return s;
}
export function adventureSummary(s: AdventureState): AttemptSummary {
  return { won: s.done && s.won, source: s.plan.source, hits: s.damageTaken, successes: Math.min(100, s.successes), misses: s.misses, early: 0, late: 0, laneMs: [0, 0, 0], score: s.score, timeMs: Math.round(s.elapsed), difficulty: s.difficulty };
}
export function adventureStatus(s: AdventureState) {
  if (s.id === "lotus") return `${s.rescued}/${s.practice ? 1 : 3} crew aboard${s.carrying ? " · Sailor following" : ""}${s.protection ? ` · Protection ${Math.ceil(s.protection / 1000)}s` : ""}`;
  if (s.id === "cyclops") return `${Math.min(100, Math.floor(s.elapsed / s.duration * 100))}% to daylight · Chase gap ${Math.round(s.gap)}m`;
  if (s.id === "aeolus") return `${s.blessings} wind blessings · ${Math.floor(s.elapsed / s.duration * 100)}% to open sea`;
  return `Crossing ${s.crossing}/${s.practice ? 1 : 5} · ${s.progress}/${s.practice ? 1 : 5} shores reached · ${s.wood} driftwood`;
}
