import { validPlan, type AttemptSummary, type Difficulty, type OpponentPlan } from "../arcade/arcade.ts";
import { AEOLUS, CALYPSO, LOTUS, LOTUS_TRAINED, PROGRESSION, stageOfCount, stageOfShare, tuned, type Stage } from "./progression.ts";
import { FIELD_H, HULL, LOOK_COUNT, PASS_X, REACH, SHIP_X, SPAWN_X, channelAtShip, struck } from "./aeolus-course.ts";
import { HERO, ITEMS, cap } from "../lore/names.ts";

export type AdventureId = "lotus" | "cyclops" | "aeolus" | "calypso";
export type Point = { x: number; y: number };
/**
 * A Lotus-Eaters garden: its walls and where everything starts. The classic
 * garden is the original encounter; the race and the hunt also use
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
/** A gate: the narrows between a far and a near headland, marked by two golden buoys, with a golden gust leading into it. */
export type WindGate = { x: number; center: number; gap: number; passed: boolean; pickup: "wind" | "repair"; collected: boolean; hit?: boolean; /** Which coast pieces form its narrows (aeolus-course.ts). */ look?: number };
/** A crosswind Aeolus lays across the channel from x to x + len. It shoves the ship toward `dir` (-1 north, 1 south) once its warning has run out. */
export type Crosswind = { x: number; len: number; dir: -1 | 1; push: number; warn: number; id: number };
/** What Aeolus is doing: watching, drawing breath for a crosswind (its warning), or blowing it. */
export type AeolusMood = "watch" | "inhale" | "blow";
export type WindState = Base & {
  id: "aeolus";
  /** Across the channel, 0 (far shore) to 400 (near shore), and its rate. */
  y: number; vy: number;
  gates: WindGate[];
  /** ms at the table's pace until the next gate's narrows comes into view. */
  spawn: number; wave: number;
  /** Golden gusts caught (each gate's gust is caught once). */
  blessings: number;
  /** The steady wind across the channel (the blue current): positive pushes south. */
  gust: number; gustClock: number;
  /** When (elapsed ms) the helm was last put over: the rhythm the counter-gusts read. */
  liftHistory: number[];
  lastCenter: number; perfectPasses: number;
  /** The helm (-1 north, 1 south, 0 amidships) and whether the sail is full (Space held). */
  steer: -1 | 0 | 1; sail: boolean;
  /** Field units sailed, and the course's length to the harbour. */
  distance: number; course: number;
  /** Where along the course the next gate reaches the ship. */
  nextGateAt: number;
  gatesTotal: number; gatesPassed: number;
  /** Speed along the channel right now, field units a second. */
  speed: number;
  /** ms of golden-gust speed left. */
  boost: number;
  winds: Crosswind[];
  crossClock: number;
  mood: AeolusMood; moodAt: number;
  windCount: number;
};
export type RaftRow = { offset: number; speed: number; width: number };
export type RaftState = Base & { id: "calypso"; x: number; row: number; progress: number; rows: RaftRow[]; moveClock: number; crossing: number; stormClock: number; lightning: { x: number; row: number; warning: number; age: number } | null; wood: number; gatheredRows: number[] };
export type AdventureState = LotusState | RunnerState | WindState | RaftState;
export type AdventureAction = { type: "move"; dx: number; dy: number } | { type: "jump" } | { type: "slide" } | { type: "steer"; dir: number } | { type: "sail"; held: boolean };
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const tier = (s: Base) => ["easy", "normal", "hard"].indexOf(s.difficulty);
/** The stage a round has reached (progression.ts). Practice, and rounds without the ramp, stay in stage 1. */
export function adventureStage(s: AdventureState): Stage {
  if (!s.ramp || s.practice) return 1;
  if (s.id === "lotus") return Math.min(3, s.rescued + 1) as Stage;
  if (s.id === "calypso") return stageOfCount(s.crossing, 5);
  if (s.id === "aeolus") return stageOfShare(s.distance / s.course);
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
  name: "The Hushbloom Garden",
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
    const s: LotusState = { ...b, id, layout, relics: copy(layout.relics), relicsFound: 0, duration: practice ? 60000 : [180000, 150000, 120000][tier(b)], player: { ...layout.ship }, previous: { ...layout.ship }, sailors: copy(layout.sailors), carrying: false, rescued: 0, guardians: copy(layout.guardians), guardClock: 0, moveClock: 0, protection: 0, pickups: copy(layout.pickups), patrol: 0, feedback: `Find a sailor, then return to the ship at the ${where}.`, rivalLine: "Patrol · the guardians keep watch over the Hushbloom Garden." };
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
  if (id === "cyclops") return { ...b, id, coins: 0, precision: 0, lane: 1, history: [1], jump: 0, slide: 0, gap: 70, obstacles: [], spawn: 1700, wave: 0, feedback: "Watch the horizon. Change lanes, jump crates, and slide under beams.", rivalLine: "Gorrath is closing in. Every attack is warned before it reaches you." };
  if (id === "aeolus") return newWind(b);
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
  if (relic >= 0) { s.relics.splice(relic, 1); s.relicsFound++; reward(s, 125); s.feedback = `${cap(ITEMS.relic)} ${s.relicsFound}/3 recovered. +125 points. The crew still needs you.`; }
  const sailor = s.sailors.findIndex(p => same(p, s.player));
  if (!s.carrying && sailor >= 0) { s.sailors.splice(sailor, 1); s.carrying = true; s.feedback = "A sailor follows you. Bring them to the ship at the bottom left."; }
  if (!s.ramp) collectMoly(s);
  if (s.carrying && same(s.player, s.layout.ship)) {
    s.carrying = false; s.rescued++; reward(s, 500); s.feedback = `${s.rescued} of ${s.practice ? 1 : 3} sailors safe aboard.`;
    if (s.rescued >= (s.practice ? 1 : 3)) end(s, true, "Your companions wake from the dreambloom. The ship leaves the garden shore.");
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
  s.feedback = `Wakeroot protects you for ${Number((ward / 1000).toFixed(1))} seconds. Slip past the wardens!`;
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
  // The exhibition garden: fixed pace and range, never ramped.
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
  } else if (s.id === "aeolus" && action.type === "steer") {
    const dir = (Math.sign(action.dir) || 0) as -1 | 0 | 1;
    if (dir === s.steer) return state;
    // Each time the helm goes over is one beat of the rhythm the counter-gusts read.
    if (dir !== 0) s.liftHistory = [...s.liftHistory, s.elapsed].slice(-8);
    s.steer = dir;
  } else if (s.id === "aeolus" && action.type === "sail") {
    if (s.sail === action.held) return state;
    s.sail = action.held;
  }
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
      if (s.progress >= (s.practice ? 1 : 5)) end(s, true, `The storm breaks. ${HERO.first} reaches the far shore.`);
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
  if (s.id === "aeolus") { windTick(s, dt); return s; }
  const t = tier(s); s.elapsed += dt; s.invulnerable = Math.max(0, s.invulnerable - dt);
  const stage = adventureStage(s), d = s.difficulty;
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
      s.rivalLine = kind === "sheep" ? "A mossgoat leads the way. Catch it to recover one life." : `${adaptive ? t === 2 ? "Prediction" : "Lane pursuit" : "Pattern patrol"} · ${kind} in lane ${lane + 1}. The attack is now locked.`;
      s.debug = { algorithm: t === 2 ? "Lane history prediction" : adaptive ? "Current-lane targeting" : "Patrol sequence", state: "Attack locked", target: `Lane ${lane + 1}`, prediction: `Lane ${likely + 1}`, confidence: s.history.filter(n => n === likely).length / s.history.length, pathLength: 0, decision: `${kind}; two lanes remain clear; 3100 ms warning` };
    }
    for (const obstacle of s.obstacles) {
      obstacle.remaining -= dt;
      if (obstacle.remaining > 0) continue;
      if (obstacle.kind === "coin") { if (s.lane === obstacle.lane) { s.coins++; reward(s, 50); s.feedback = "Coin collected. +50 points. Watch the next warning."; } }
      else if (obstacle.kind === "sheep") { if (s.lane === obstacle.lane) { s.hits = Math.max(0, s.hits - 1); s.gap = Math.min(100, s.gap + 12); reward(s, 75); s.feedback = "The mossgoat finds a safe path. One life restored."; } }
      else {
        const safe = s.lane !== obstacle.lane || (obstacle.kind === "crate" || obstacle.kind === "gap") && s.jump > 0 || obstacle.kind === "beam" && s.slide > 0;
        if (safe) { const precise = s.lane === obstacle.lane; reward(s, precise ? 200 : 100); if (precise) { s.precision++; s.feedback = "Precision escape! +200 points for a timed jump or slide."; } }
        else if (damage(s, "An obstacle catches you. Watch the warning and give yourself room to react.")) s.gap -= 30;
      }
    }
    s.obstacles = s.obstacles.filter(o => o.remaining > 0);
    if (s.gap <= 0) end(s, false, "Gorrath catches up. Dodge early to keep your lead.");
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
    const survival = s.id === "cyclops";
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
  if (s.id === "aeolus") return `Gate ${Math.min(s.gatesTotal, s.gatesPassed)}/${s.gatesTotal} · ${s.blessings} golden ${s.blessings === 1 ? "gust" : "gusts"} · ${Math.min(100, Math.floor(s.distance / s.course * 100))}% to harbour`;
  return `Crossing ${s.crossing}/${s.practice ? 1 : 5} · ${s.progress}/${s.practice ? 1 : 5} shores reached · ${s.wood} driftwood`;
}

/* ------------------------------------------------------ the Island of Aeolus */

/** The helm's push across the channel, field units/s², and the water's drag on that motion. */
export const HELM = 1000;
const HELM_DRAG = 4;
/** Full sail (Space held): faster, a heavier helm, and every wind pushes harder. */
export const FULL_SAIL = 1.25;
const FULL_SAIL_HELM = 0.85;
const sailCatch = (s: WindState) => (s.sail ? 1 : 0.6);
/** A golden gust's speed, and how long it lasts once the ship leaves the gust. */
export const GUST_BOOST = 1.35;
const GUST_LINGER_MS = 600;
/** The golden gust runs this far upstream of its gate, this far either side of the gate's centre line. */
export const GOLD_LANE = 300;
export const GOLD_HALF = 26;
/** A crosswind's headwind slows the ship to this share of its speed. */
const HEADWIND = 0.82;
/** How long Aeolus draws breath (a crosswind shimmers on the water) before it blows. */
export const WIND_WARN_MS = 1300;
const CROSS_LEN = 120;
/** The first gate reaches the ship this long into the voyage, at the table's pace. */
const FIRST_GATE_MS = 4000;
/** A gate is only laid if it passes the ship this far before the harbour. */
const HARBOUR_CLEAR = 120;

/** The stage at a point along the course (stage 1 throughout without the ramp, or in practice). */
function windStageAt(s: WindState, distance: number): Stage {
  if (!s.ramp || s.practice) return 1;
  return stageOfShare(distance / s.course);
}
/** The table's sailing speed at a point along the course (half sail, no wind). */
const windPace = (s: WindState, distance = s.distance) => tuned(AEOLUS.speed, s.difficulty, windStageAt(s, distance), s.adapt);
/** Field units between one gate and the next, from a gate reaching the ship at `at`. */
const windSpacing = (s: WindState, at: number) => {
  const st = windStageAt(s, at);
  return tuned(AEOLUS.gateEveryMs, s.difficulty, st, s.adapt) * tuned(AEOLUS.speed, s.difficulty, st, s.adapt) / 1000;
};

function newWind(b: Base): WindState {
  const s: WindState = {
    ...b, id: "aeolus", perfectPasses: 0, y: 200, vy: 0, gates: [], spawn: 0, wave: 0, blessings: 0, gust: 0, gustClock: 0, liftHistory: [], lastCenter: 200,
    steer: 0, sail: false, distance: 0, course: 1, nextGateAt: 0, gatesTotal: 0, gatesPassed: 0, speed: 0, boost: 0, winds: [], crossClock: 0, mood: "watch", moodAt: 0, windCount: 0,
    feedback: "Steer with Up and Down. Hold Space for full sail. Sail between the golden buoys.",
    rivalLine: "Saevra circles overhead. The breeze is gentle, for now.",
  };
  // The harbour lies where the table's pace, stage by stage, arrives in `duration`: each stage is a third of the way.
  const pace = [1, 2, 3].map(st => tuned(AEOLUS.speed, b.difficulty, (b.ramp && !b.practice ? st : 1) as Stage, b.adapt));
  s.course = 3 * (b.duration / 1000) / pace.reduce((sum, v) => sum + 1 / v, 0);
  s.speed = windPace(s);
  s.nextGateAt = FIRST_GATE_MS * windPace(s, 0) / 1000;
  for (let at = s.nextGateAt; at + HARBOUR_CLEAR <= s.course; at += windSpacing(s, at)) s.gatesTotal++;
  s.crossClock = tuned(AEOLUS.crossEveryMs, b.difficulty, 1, b.adapt) * 0.7;
  return s;
}

/** The gate whose golden gust the ship is in, if any. */
export function goldenGustAt(s: WindState): WindGate | undefined {
  return s.gates.find(g => !g.passed && SHIP_X >= g.x - GOLD_LANE && SHIP_X <= g.x + 10 && Math.abs(s.y - g.center) < GOLD_HALF);
}
/** The crosswind blowing over the ship now, if any (a warned one does not blow yet). */
export function crosswindAt(s: WindState): Crosswind | undefined {
  return s.winds.find(w => w.warn <= 0 && w.x < SHIP_X + HULL && w.x + w.len > SHIP_X - HULL);
}
/** Time to the harbour at the table's pace (half sail, no wind), for the clock. */
export function windEtaMs(s: WindState): number {
  return Math.max(0, (s.course - s.distance) / Math.max(1, windPace(s)) * 1000);
}
/** The first gate still ahead of the ship. */
export const nextWindGate = (s: WindState) => s.gates.filter(g => !g.passed && g.x > SHIP_X - HULL).sort((a, b) => a.x - b.x)[0];

/** A crosswind never blows across a gate's buoy line: this far either side of it stays calm. */
export const BUOY_CALM = 60;

/**
 * Aeolus lays a crosswind on the water ahead, anywhere but across a gate's
 * buoy line. Where and which way it shoves depends on the plan and the tier:
 * the pincer lays it just before the next gate's buoys and shoves you away
 * from the gate's centre; the undertow shoves against your helm; Hard reads
 * where your course will carry you and shoves you off the gate from there;
 * otherwise it shoves you toward the nearer shore. Returns false when there
 * is no room ahead.
 */
function sendCrosswind(s: WindState, stage: Stage): boolean {
  const t = tier(s), ai = s.plan.source === "ai";
  const pincer = ai && s.plan.planId === "pincer", undertow = ai && s.plan.planId === "undertow";
  const spans = s.gates.map(g => ({ gate: g, from: g.x - BUOY_CALM, to: g.x + BUOY_CALM }));
  const free = (x: number) => spans.every(sp => x + CROSS_LEN < sp.from || x > sp.to) && s.winds.every(w => x + CROSS_LEN < w.x - 40 || x > w.x + w.len + 40);
  const candidates: number[] = [];
  for (let x = SHIP_X + 380; x <= SHIP_X + 760; x += 20) if (free(x)) candidates.push(x);
  if (!candidates.length) return false;
  let x = candidates[0];
  if (pincer) {
    // Just before the first narrows that has open water in front of it.
    const before = spans.filter(sp => sp.gate.x > SHIP_X).sort((a, b) => a.from - b.from).map(sp => candidates.filter(c => c + CROSS_LEN < sp.from).pop()).find(c => c !== undefined);
    if (before !== undefined) x = before;
  }
  const after = s.gates.filter(g => !g.passed && g.x > x).sort((a, b) => a.x - b.x)[0];
  let dir: -1 | 1, how: string;
  if (undertow) { dir = s.vy > 20 ? -1 : s.vy < -20 ? 1 : s.y < FIELD_H / 2 ? -1 : 1; how = "Counter-gust: shoves against your helm"; }
  else if (pincer && after) { dir = s.y < after.center ? -1 : 1; how = "Shifting winds: shoves you off the next gate"; }
  else if (t === 2 && after) {
    const arrive = Math.min(1, (x - SHIP_X) / Math.max(60, s.speed));
    const predicted = clamp(s.y + s.vy * arrive, 40, FIELD_H - 40);
    dir = predicted < after.center ? -1 : 1; how = "Predicted course: shoves you off the next gate from where you will be";
  } else { dir = s.y < FIELD_H / 2 ? -1 : 1; how = "Toward the nearer shore"; }
  const push = Math.min(400, tuned(AEOLUS.crossPush, s.difficulty, stage, s.adapt) * (pincer ? 1.1 : 1));
  s.windCount++;
  s.winds.push({ x, len: CROSS_LEN, dir, push, warn: WIND_WARN_MS, id: s.windCount });
  s.rivalLine = `Saevra draws breath · a crosswind will shove you ${dir < 0 ? "left" : "right"}${pincer && after ? " just before the next gate" : ""}.`;
  s.debug = { algorithm: t === 0 ? "Telegraphed crosswinds" : t === 1 ? "Variable wind field" : "Adaptive counter-gust + predicted crosswinds", state: "Inhale", target: `Shove ${dir < 0 ? "north" : "south"} at ${Math.round(x - SHIP_X)} ahead`, prediction: after ? `Next gate centre ${Math.round(after.center)}` : "No gate ahead", confidence: t === 2 || ai ? 0.8 : 0.4, pathLength: 0, decision: `${how}; force ${Math.round(push)}; warned ${WIND_WARN_MS} ms` };
  return true;
}

function windTick(s: WindState, dt: number) {
  const t = tier(s), d = s.difficulty, before = adventureStage(s);
  s.elapsed += dt; s.invulnerable = Math.max(0, s.invulnerable - dt);
  const ai = s.plan.source === "ai", pincer = ai && s.plan.planId === "pincer", undertow = ai && s.plan.planId === "undertow";

  // Along the channel: the table's pace, full sail, a golden gust, a crosswind's headwind.
  const cross = crosswindAt(s);
  s.boost = Math.max(0, s.boost - dt);
  s.speed = windPace(s) * (s.sail ? FULL_SAIL : 1) * (s.boost > 0 ? GUST_BOOST : 1) * (cross ? HEADWIND : 1);
  const move = s.speed * dt / 1000;
  s.distance += move;
  for (const g of s.gates) g.x -= move;
  for (const w of s.winds) { w.x -= move; w.warn = Math.max(0, w.warn - dt); }
  const stage = adventureStage(s);
  if (stage > before) s.feedback = PROGRESSION.aeolus.announce[stage - 2];

  // The steady wind across the channel, re-read every half second. From Medium
  // (always on Hard, or under the undertow) it leans against the helm's motion and rhythm.
  s.gustClock -= dt;
  if (s.gustClock <= 0) {
    const h = s.liftHistory, interval = h.length > 1 ? (h[h.length - 1] - h[0]) / (h.length - 1) : 1000;
    const reach = undertow ? 38 : 32, push = tuned(AEOLUS.windPush, d, stage, s.adapt);
    s.gust = Math.sin(s.elapsed / 1900) * push + (t > 0 && (t === 2 || undertow) ? clamp((-s.vy * .16 + (700 - interval) * .025) * (undertow ? 1.25 : 1), -reach, reach) : 0);
    s.gustClock = 500;
    if (s.mood === "watch") {
      const g = nextWindGate(s);
      s.debug = { algorithm: t === 0 ? "Telegraphed crosswinds" : t === 1 ? "Variable wind field" : "Adaptive counter-gust + predicted crosswinds", state: s.vy < -20 ? "Helm north" : s.vy > 20 ? "Helm south" : "Holding", target: g ? `Gate centre ${Math.round(g.center)}` : "Harbour", prediction: `Helm every ${Math.round(interval)} ms`, confidence: Math.min(.9, h.length / 8), pathLength: 0, decision: `Steady wind ${s.gust.toFixed(1)} ${s.gust >= 0 ? "south" : "north"}` };
    }
  }

  // Across the channel: the helm, the water's drag, the steady wind, a crosswind, and a golden gust's pull to its centre.
  const k = sailCatch(s), gold = goldenGustAt(s);
  let ay = s.steer * HELM * (s.sail ? FULL_SAIL_HELM : 1) - s.vy * HELM_DRAG + s.gust * 5 * k;
  if (cross) ay += cross.dir * cross.push * k;
  if (gold) ay += (gold.center - s.y) * 5;
  s.vy = clamp(s.vy + ay * dt / 1000, -300, 300);
  s.y += s.vy * dt / 1000;

  // Land: the rock on screen is the rock the hull strikes. The ship is set back into clear water.
  const channel = channelAtShip(s.gates), side = struck(s.y, channel);
  if (side) {
    const gi = side === "north" ? channel.northGate : channel.southGate;
    if (gi >= 0) s.gates[gi].hit = true;
    damage(s, gi < 0 ? "The hull grinds on the shore. Keep to open water." : "The hull strikes the headland. Line up with the golden buoys before the narrows.");
    if (channel.south - channel.north < 2 * REACH + 12) s.y = (channel.north + channel.south) / 2;
    else s.y = side === "north" ? channel.north + REACH + 6 : channel.south - REACH - 6;
    s.vy = side === "north" ? 60 : -60;
    if (s.done) return;
  }

  // A golden gust: caught once per gate (a blessing, or a repair every fourth gate), and speed while in it.
  if (gold) {
    s.boost = Math.max(s.boost, GUST_LINGER_MS);
    if (!gold.collected) {
      gold.collected = true; s.blessings++; reward(s, 125);
      if (gold.pickup === "repair" && s.hits > 0) { s.hits--; s.feedback = "A shipwright's gust! One hull point restored."; }
      else s.feedback = "Golden gust! The wind is with you. +125.";
    }
  }
  if (cross && !s.feedback.startsWith("Crosswind")) s.feedback = "Crosswind! Let go of Space to reef the sail, and steer against it.";

  for (const g of s.gates) {
    if (g.passed || g.x >= PASS_X) continue;
    g.passed = true; s.gatesPassed++;
    const perfect = !g.hit && g.collected;
    reward(s, perfect ? 125 : 50);
    if (perfect) { s.perfectPasses++; s.feedback = `Gate ${s.gatesPassed} of ${s.gatesTotal}: a perfect passage! +125.`; }
    else if (!g.hit) s.feedback = `Gate ${s.gatesPassed} of ${s.gatesTotal} cleared. Catch the golden gust for a perfect passage.`;
  }
  s.gates = s.gates.filter(g => g.x > -360);

  // New gates come into view on the schedule laid out at the start, so the count is known from the first gate.
  while (s.nextGateAt - (SPAWN_X - SHIP_X) <= s.distance && s.nextGateAt + HARBOUR_CLEAR <= s.course) {
    const at = s.nextGateAt, st = windStageAt(s, at);
    const swing = tuned(AEOLUS.swingPx, d, st, s.adapt) + (pincer ? 25 : 0);
    const desired = FIELD_H / 2 + Math.sin(s.wave * .85) * swing;
    const center = clamp(desired, s.lastCenter - 54, s.lastCenter + 54); s.lastCenter = center;
    s.gates.push({ x: SHIP_X + (at - s.distance), center, gap: tuned(AEOLUS.gapPx, d, st, s.adapt), passed: false, pickup: s.wave % 4 === 3 ? "repair" : "wind", collected: false, look: (s.wave * 5 + s.seed) % LOOK_COUNT });
    s.wave++;
    s.nextGateAt = at + windSpacing(s, at);
    if (s.mood === "watch") s.rivalLine = `Gate ${s.wave} · the clear passage lies ${center < 170 ? "to the left" : center > 230 ? "to the right" : "mid-channel"}. Read ahead.`;
  }
  s.spawn = Math.max(0, (s.nextGateAt - (SPAWN_X - SHIP_X) - s.distance) / Math.max(1, windPace(s)) * 1000);

  // Aeolus draws breath, then blows. Spent crosswinds blow away behind the ship.
  s.crossClock -= dt;
  if (s.crossClock <= 0) {
    const placed = sendCrosswind(s, stage);
    s.crossClock = placed ? tuned(AEOLUS.crossEveryMs, d, stage, s.adapt) : 600;
  }
  s.winds = s.winds.filter(w => w.x + w.len > -200);
  const mood: AeolusMood = s.winds.some(w => w.warn > 0) ? "inhale" : s.winds.some(w => w.x < SHIP_X + 700 && w.x + w.len > SHIP_X - HULL) ? "blow" : "watch";
  if (mood !== s.mood) {
    s.mood = mood; s.moodAt = s.elapsed;
    if (mood === "blow") { const w = s.winds.find(q => q.warn <= 0 && q.x + q.len > SHIP_X - HULL); if (w) s.rivalLine = `Saevra blows · the crosswind shoves ${w.dir < 0 ? "left" : "right"}. Reef and steer against it.`; }
    if (mood === "watch") s.rivalLine = "Saevra circles overhead, choosing her next wind.";
  }

  if (!s.done && s.distance >= s.course) end(s, true, "Safe harbour! Saevra's winds fall behind you.");
}
