// The Glass Conservatory: sneak and steal.
//
// Vessaline has turned three of the crew to glass. Kael takes a sprig of
// wakeroot from her beds, carries it to a crewmate and breaks the glass; with
// all three free, he gets out by the door he came in by. She walks her rounds
// with a lamp the whole time.
//
// What gives him away, in the three plain rules the briefing teaches:
//   1. Sneaking is silent and low: a bench between you hides you. Running is
//      loud and tall. Hard rain covers the noise of it.
//   2. Tall hedges hide you from anywhere, and a fern hides you completely,
//      unless she watched you climb in.
//   3. Lightning is announced. If she has a clear line to you when it strikes,
//      she sees you, whichever way she was looking.
//
// Her lamp says what she is doing: violet, she suspects nothing; amber, she
// heard or glimpsed something and is coming to look; red, she is hunting you.
// She is never faster than Kael at a run, never finds him in a fern by luck,
// and a catch sends him back to the door with one life fewer.
//
// Breaking the glass is loud on purpose: every rescue is followed by a moment
// of hiding. The scares (a figure turning its head, a face at the window, a
// pane coming down, her face at the leaves) are paced here too, so their sound
// and picture agree, they never crowd each other, and tests can count them.
//
// Pure TypeScript, testable with `--experimental-strip-types`. Metres, with x
// to the east and z to the south (the door); a heading of 0 faces +z.

import type { Difficulty, OpponentPlan } from "../arcade/arcade.ts";
import { FIGURES, ITEMS } from "../lore/names.ts";
import { GLASSHOUSE, PROGRESSION, tuned, type Stage } from "./progression.ts";

type Base = {
  id: "circe";
  difficulty: Difficulty;
  /** Adaptive pressure from the player's last five rounds, 0-1 (arcade/adaptive.ts). */
  adapt?: number;
  plan: OpponentPlan;
  practice: boolean;
  seed: number;
  elapsed: number;
  done: boolean;
  won: boolean;
  feedback: string;
  rivalLine: string;
  score: number;
  rivalScore: number;
  hits: number;
  successes: number;
  misses: number;
  combo: number;
  bestCombo: number;
};

export type Spot = { x: number; z: number };
export type HerMode =
  /** Walking her rounds: violet lamp. */
  | "rounds"
  /** Heard or glimpsed something, and going to look: amber. */
  | "listen"
  /** Standing where the noise was, turning the lamp about: amber. */
  | "look"
  /** After you: red. */
  | "hunt"
  /** Lost you, and trying the ferns nearby: amber. */
  | "search"
  /** Bent over a fern, looking in: amber. */
  | "lean";

export type ScareKind = "turn" | "window" | "pane" | "lean" | "caught";
export type Scare = { n: number; kind: ScareKind; at: number; x: number; z: number; /** Which figure or fern. */ spot: number };

export type GlasshouseState = Base & {
  phase: "play" | "caught";
  /** ms into the catch. */
  timer: number;
  lives: number;
  /** What the player is holding down: a direction (length 0-1) and whether to run. */
  stick: { x: number; z: number; run: boolean };
  hero: Spot & { face: number; speed: number; running: boolean };
  /** The fern Kael is in, or -1. */
  hidden: number;
  /** ms since he climbed in or out: the keys that got him there do not at once undo it. */
  hiddenFor: number;
  /** He has let go of the keys since climbing in, so pushing them again means he wants out. */
  rested: boolean;
  /** She watched him climb in. */
  exposed: boolean;
  carrying: boolean;
  /** The bed the carried sprig came from: a catch puts it back. */
  carriedFrom: number;
  sprigs: { bed: number; taken: boolean }[];
  crew: { spot: number; free: boolean; freedAt: number }[];
  freed: number;
  /** Taking or freeing: how far along, 0-1, or null. */
  /** `way`: the direction he was still walking in when he began. Holding it does not spoil the work; a fresh push does. */
  work: { kind: "take" | "free"; index: number; done: number; need: number; way: { x: number; z: number } | null } | null;
  her: Spot & {
    face: number;
    mode: HerMode;
    path: Spot[];
    goal: Spot | null;
    /** ms left standing, searching or leaning. */
    wait: number;
    /** 0-1: how sure she is of what she sees. 1 starts the hunt. */
    notice: number;
    seeing: boolean;
    /** Where she last saw or heard him, and how long ago she last had him in sight (ms). */
    last: Spot;
    lost: number;
    /** Which way he was going when she lost him. */
    lastWay: Spot;
    node: number;
    fern: number;
    /** Ferns already tried in this search, and ms before she gives it up. */
    tried: number[];
    patience: number;
    repath: number;
    /** ms she has been after you without a break: she tires, so no chase goes on for ever. */
    chase: number;
    /** Metres walked, and her footsteps so far (each one is heard). */
    walked: number;
    steps: number;
    /** ms she will not notice anything for (after a catch, and as the round opens). */
    calm: number;
  };
  /** The last noise that carried, for the ring on the floor and the sound of it. */
  noise: { n: number; x: number; z: number; reach: number; at: number };
  /** ms of running since the last loud footfall. */
  stride: number;
  storm: { /** 0-1: how hard it is raining. */ rain: number; rainFor: number; dryFor: number; phase: "calm" | "warning" | "flash"; timer: number; next: number; flashes: number };
  scare: Scare | null;
  /** ms until another scare is allowed. */
  dread: number;
  /** Figures that have turned already, and what has been spent of the scares that happen once. */
  turned: number[];
  passed: number;
  spent: { window: boolean; pane: boolean; leans: number };
  /** ms until the broken pane is heard. */
  paneIn: number;
};

/* ----------------------------------------------------------- the building -- */

/** Metres to a square of the plan. */
export const CELL = 1.2;
/**
 * The floor, north at the top, the door at the bottom.
 * . floor   # tall hedge   = low bed   B her workbench   o iron column
 * f a fern to hide in   w a bed where wakeroot can grow
 * c a glass figure who may be one of the crew   g a glass figure who is not
 */
export const PLAN = [
  ".....................",
  "..f....BBBBBBB....f..",
  ".......BBBBBBB.......",
  "..w==...........==w..",
  "..===....c.c....===..",
  ".....................",
  ".##.o.##.....##.o.##.",
  ".##...##.=w=.##...##.",
  ".##...##.===.##...##.",
  ".....g...===...f.....",
  ".==.......o.......==.",
  ".=w..##.......##..w=.",
  ".==..##..===..##..==.",
  ".....##..===..##.....",
  ".c......g..........c.",
  ".....f.........f.....",
  ".##.o..===.===..o.##.",
  ".##....===.===....##.",
  ".##..#....g....#..##.",
  ".....#.........#.....",
  ".=w=.#..==.==..#.=w=.",
  ".===....==.==....===.",
  ".....................",
  ".##.f..##.o.##..f.##.",
  ".##....##...##....##.",
  ".....c.........c.....",
  ".==...===...===...==.",
  ".==...===...===...==.",
  ".....................",
  "..f....o.....o....f..",
  ".....................",
] as const;
export const COLS = PLAN[0].length;
export const ROWS = PLAN.length;
export const WIDTH = COLS * CELL;
export const LENGTH = ROWS * CELL;

export const cellX = (col: number) => (col - (COLS - 1) / 2) * CELL;
export const cellZ = (row: number) => (row - (ROWS - 1) / 2) * CELL;
const colOf = (x: number) => Math.round(x / CELL + (COLS - 1) / 2);
const rowOf = (z: number) => Math.round(z / CELL + (ROWS - 1) / 2);
const at = (col: number, row: number) => (row < 0 || col < 0 || row >= ROWS || col >= COLS ? "X" : PLAN[row][col]);
const spots = (mark: string): Spot[] => PLAN.flatMap((line, row) => [...line].flatMap((c, col) => (c === mark ? [{ x: cellX(col), z: cellZ(row) }] : [])));

export const FERNS = spots("f");
export const BEDS = spots("w");
/** Everyone in glass: the ones who may be crew first, then the ones who never are. */
export const CREW_SPOTS = spots("c");
export const FIGURES_OF_GLASS = [...CREW_SPOTS, ...spots("g")];
export const COLUMNS = spots("o");
export const DOOR: Spot = { x: 0, z: cellZ(ROWS - 1) + 0.35 };
export const START: Spot = { x: 0, z: cellZ(28) };
const HER_START: Spot = { x: 0, z: cellZ(5) };

/** Standing things you walk round but see past. */
const THIN = [...COLUMNS.map(p => ({ ...p, r: 0.24 })), ...FIGURES_OF_GLASS.map(p => ({ ...p, r: 0.32 }))];

const isTall = (c: string) => c === "#" || c === "f" || c === "X";
const isLow = (c: string) => c === "=" || c === "w" || c === "B";
const isSolid = (c: string) => isTall(c) || isLow(c);
const isOpen = (col: number, row: number) => at(col, row) === ".";
export const kindAt = (x: number, z: number) => at(colOf(x), rowOf(z));

/** Her rounds: a loop of the aisles (col, row). */
const ROUNDS: Spot[] = ([[10, 5], [4, 5], [4, 10], [4, 14], [10, 14], [10, 19], [4, 22], [10, 22], [16, 22], [16, 19], [16, 14], [9, 10], [16, 10], [17, 5]] as const).map(([c, r]) => ({ x: cellX(c), z: cellZ(r) }));

/* --------------------------------------------------------------- numbers -- */

export const RULES = {
  sneak: 2.3,
  run: 4.7,
  /** How close he must be to take, free or hide. */
  reach: 1.75,
  hideReach: 1.7,
  radius: 0.34,
  /** She takes hold of him at this distance. */
  grab: 1.0,
  /** Behind her back, nearer than this, she feels him there. */
  feel: 1.25,
  /** Half her field of view, calm and hunting (radians). */
  view: 0.92,
  viewHunt: 1.35,
  /** The furthest she can follow you by eye in a chase. */
  huntSight: 12,
  /** She keeps up her pace this long, then slows by up to a quarter. */
  windMs: 8000,
  /** A bench hides a sneaking Kael who is this near it, from someone who is not leaning over it. */
  cover: 2.3,
  coverFrom: 1.5,
  /** Lightning: the warning, the flash, and how far it shows him. */
  warnMs: 2400,
  flashMs: 650,
  flashReach: 24,
  takeMs: 700,
  /** A catch, from her hands on him to the door again. */
  caughtMs: 3000,
  leanMs: 2600,
  tryMs: 1500,
  /** At least this long between scares, and before the first. */
  dreadMs: 13000,
  /** A pane works loose this long after it is due. */
  paneMs: 900,
  crew: 3,
} as const;
const LIVES: Record<Difficulty, number> = { easy: 4, normal: 3, hard: 2 };
export const livesFor = (d: Difficulty) => LIVES[d];

/** How far each rescue climbs: the first crewmate, the second, then the last and the run for the door. */
export const glasshouseStage = (s: Pick<GlasshouseState, "freed" | "practice">): Stage => (s.practice ? 1 : (Math.min(3, s.freed + 1) as Stage));
const of = (s: GlasshouseState, key: keyof typeof GLASSHOUSE) => tuned(GLASSHOUSE[key], s.difficulty, glasshouseStage(s), s.adapt);
export const herSpeeds = (s: GlasshouseState) => ({ walk: of(s, "walk"), hunt: Math.min(of(s, "hunt"), RULES.run - 0.1) });

function roll(s: { seed: number }) {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0;
  return s.seed / 4294967296;
}
const away = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const nearestOf = (from: Spot, list: readonly Spot[], skip: readonly number[] = []) => {
  let best = -1, d = Infinity;
  list.forEach((p, i) => {
    if (skip.includes(i)) return;
    const dd = away(from, p);
    if (dd < d) { d = dd; best = i; }
  });
  return best;
};

/* --------------------------------------------------- walking and looking -- */

/** Push a body of radius `r` out of the beds, hedges, columns and walls. */
export function settle(p: Spot, r: number = RULES.radius): Spot {
  let { x, z } = p;
  const wallX = WIDTH / 2 - r, wallZ = LENGTH / 2 - r;
  for (let pass = 0; pass < 2; pass++) {
    const col = colOf(x), row = rowOf(z);
    for (let j = row - 1; j <= row + 1; j++) for (let i = col - 1; i <= col + 1; i++) {
      const c = at(i, j);
      if (c === "X" || !isSolid(c)) continue;
      const cx = cellX(i), cz = cellZ(j), h = CELL / 2;
      const nx = Math.max(cx - h, Math.min(cx + h, x)), nz = Math.max(cz - h, Math.min(cz + h, z));
      const dx = x - nx, dz = z - nz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d > 1e-5) { x = nx + (dx / d) * r; z = nz + (dz / d) * r; continue; }
      // Inside the bed itself: out by the nearest side.
      const px = h - Math.abs(x - cx), pz = h - Math.abs(z - cz);
      if (px < pz) x = cx + Math.sign(x - cx || 1) * (h + r); else z = cz + Math.sign(z - cz || 1) * (h + r);
    }
    for (const t of THIN) {
      const dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz), need = t.r + r;
      if (d < need) { const k = d > 1e-5 ? need / d : 0; x = k ? t.x + dx * k : t.x + need; z = k ? t.z + dz * k : t.z; }
    }
    x = Math.max(-wallX, Math.min(wallX, x));
    z = Math.max(-wallZ, Math.min(wallZ, z));
  }
  return { x, z };
}

/** Whether someone at `eye` can see someone at `target`. `low`: the target is sneaking, so a bench beside them hides them. */
export function sightline(eye: Spot, target: Spot, low: boolean) {
  const d = away(eye, target), steps = Math.ceil(d / 0.22);
  for (let i = 1; i < steps; i++) {
    const t = i / steps, x = eye.x + (target.x - eye.x) * t, z = eye.z + (target.z - eye.z) * t, c = kindAt(x, z);
    if (isTall(c)) return false;
    if (low && isLow(c) && d * (1 - t) < RULES.cover && d * t > RULES.coverFrom) return false;
  }
  return true;
}

/** Whether a body can walk straight from one point to another. */
function walkable(a: Spot, b: Spot) {
  const d = away(a, b), steps = Math.max(1, Math.ceil(d / 0.3)), side = { x: ((b.z - a.z) / (d || 1)) * 0.36, z: (-(b.x - a.x) / (d || 1)) * 0.36 };
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (isSolid(kindAt(x + side.x, z + side.z)) || isSolid(kindAt(x - side.x, z - side.z))) return false;
    if (THIN.some(p => away(p, { x, z }) < p.r + 0.3)) return false;
  }
  return true;
}

const openCell = (p: Spot): [number, number] => {
  const c = colOf(p.x), r = rowOf(p.z);
  if (isOpen(c, r)) return [c, r];
  let best: [number, number] = [10, 5], d = Infinity;
  for (let j = r - 2; j <= r + 2; j++) for (let i = c - 2; i <= c + 2; i++) {
    const dd = away(p, { x: cellX(i), z: cellZ(j) });
    if (isOpen(i, j) && dd < d) { d = dd; best = [i, j]; }
  }
  return best;
};

/**
 * The way from one point to another round the beds, as a short list of
 * corners. `cost` adds metres to a square (the demonstration keeps away from her).
 */
export function route(from: Spot, to: Spot, cost?: (x: number, z: number) => number): Spot[] {
  const [sc, sr] = openCell(from), [tc, tr] = openCell(to), N = COLS * ROWS, start = sr * COLS + sc, target = tr * COLS + tc;
  const g = new Float64Array(N).fill(Infinity), was = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  g[start] = 0;
  const open = [start];
  while (open.length) {
    let k = 0;
    const h = (n: number) => g[n] + Math.hypot((n % COLS) - tc, Math.floor(n / COLS) - tr);
    for (let i = 1; i < open.length; i++) if (h(open[i]) < h(open[k])) k = i;
    const n = open.splice(k, 1)[0];
    if (n === target) break;
    if (done[n]) continue;
    done[n] = 1;
    const c = n % COLS, r = Math.floor(n / COLS);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !dr || !isOpen(c + dc, r + dr) || dc && dr && !(isOpen(c + dc, r) && isOpen(c, r + dr))) continue;
      const m = (r + dr) * COLS + c + dc, step = Math.hypot(dc, dr) + (cost ? cost(cellX(c + dc), cellZ(r + dr)) : 0);
      if (g[n] + step < g[m] - 1e-9) { g[m] = g[n] + step; was[m] = n; open.push(m); }
    }
  }
  if (was[target] < 0 && target !== start) return [];
  const cells: Spot[] = [];
  for (let n = target; n !== start; n = was[n]) cells.unshift({ x: cellX(n % COLS), z: cellZ(Math.floor(n / COLS)) });
  // A costed way keeps to its squares: pulling it tight would cut back past her.
  if (cost) return cells;
  const out: Spot[] = [];
  let here = from, i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i && !walkable(here, cells[j])) j--;
    out.push(cells[j]);
    here = cells[j];
    i = j + 1;
  }
  return out;
}

const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const turnTo = (from: number, to: number, most: number) => from + Math.max(-most, Math.min(most, angle(to - from)));

/* -------------------------------------------------------------- the round -- */

export function newGlasshouse(base: Base): GlasshouseState {
  const s: GlasshouseState = {
    ...base,
    phase: "play",
    timer: 0,
    lives: base.practice ? 99 : LIVES[base.difficulty],
    stick: { x: 0, z: 0, run: false },
    hero: { ...START, face: Math.PI, speed: 0, running: false },
    hidden: -1,
    hiddenFor: 9999,
    rested: false,
    exposed: false,
    carrying: false,
    carriedFrom: -1,
    sprigs: [],
    crew: [],
    freed: 0,
    work: null,
    her: { ...HER_START, face: 0, mode: "rounds", path: [], goal: null, wait: 1200, notice: 0, seeing: false, last: { ...HER_START }, lost: 99999, lastWay: { x: 0, z: 0 }, node: 0, fern: -1, tried: [], patience: 0, repath: 0, chase: 0, walked: 0, steps: 0, calm: 5000 },
    noise: { n: 0, x: 0, z: 0, reach: 0, at: -99999 },
    stride: 0,
    storm: { rain: 0.35, rainFor: 0, dryFor: 9000, phase: "calm", timer: 0, next: 0, flashes: 0 },
    scare: null,
    dread: RULES.dreadMs,
    turned: [],
    passed: -1,
    spent: { window: false, pane: false, leans: 0 },
    paneIn: -1,
    feedback: `Steal glowing ${ITEMS.ward} from the beds and carry it to a crewmate. Stay out of her lamp.`,
    rivalLine: "Your crew will make such lovely glass.",
  };
  const pick = (list: number[]) => list[Math.floor(roll(s) * list.length)];
  // One of each near the door, in the middle and at her own end: the third is always the longest way in.
  const third = (list: readonly Spot[], part: 0 | 1 | 2) => list.map((_, i) => i).filter(i => (list[i].z > LENGTH * 0.12 ? 0 : list[i].z > -LENGTH * 0.3 ? 1 : 2) === part);
  s.crew = ([0, 1, 2] as const).map(p => ({ spot: pick(third(CREW_SPOTS, p)), free: false, freedAt: -1 }));
  s.sprigs = ([0, 1, 2] as const).map(p => ({ bed: pick(third(BEDS, p)), taken: false }));
  if (base.practice) { s.crew.length = 1; s.sprigs.length = 1; }
  s.storm.next = of(s, "lightningMs") * (0.7 + roll(s) * 0.3);
  return s;
}

export type Prompt = { kind: "take" | "free" | "hide" | "out"; index: number; x: number; z: number };
/** What the action button would do here, or null. */
export function promptOf(s: GlasshouseState): Prompt | null {
  if (s.done || s.phase !== "play") return null;
  if (s.hidden >= 0) return { kind: "out", index: s.hidden, ...FERNS[s.hidden] };
  if (s.carrying) {
    const i = s.crew.findIndex(c => !c.free && away(s.hero, CREW_SPOTS[c.spot]) < RULES.reach);
    if (i >= 0) return { kind: "free", index: i, ...CREW_SPOTS[s.crew[i].spot] };
  } else {
    const i = s.sprigs.findIndex(p => !p.taken && away(s.hero, BEDS[p.bed]) < RULES.reach);
    if (i >= 0) return { kind: "take", index: i, ...BEDS[s.sprigs[i].bed] };
  }
  const fern = nearestOf(s.hero, FERNS);
  return away(s.hero, FERNS[fern]) < RULES.hideReach ? { kind: "hide", index: fern, ...FERNS[fern] } : null;
}

/** Where to go next: the nearest sprig, then the nearest of the crew still in glass, then the door. */
export function errandOf(s: GlasshouseState): Spot & { kind: "sprig" | "crew" | "door" } {
  const closest = (list: Spot[]) => list.reduce((a, b) => (away(s.hero, b) < away(s.hero, a) ? b : a));
  const crew = s.crew.filter(c => !c.free).map(c => CREW_SPOTS[c.spot]);
  if (!crew.length) return { kind: "door", ...DOOR };
  if (s.carrying) return { kind: "crew", ...closest(crew) };
  return { kind: "sprig", ...closest(s.sprigs.filter(p => !p.taken).map(p => BEDS[p.bed])) };
}

/** How near and how dangerous she is, 0-1: the heartbeat, the dark at the edges of the picture and the score follow it. */
export function dreadOf(s: GlasshouseState) {
  const near = Math.max(0, 1 - away(s.her, s.hero) / 13), mode = s.her.mode;
  return Math.min(1, near * (mode === "rounds" ? 0.6 : 0.8) + (mode === "hunt" ? 0.45 : mode === "rounds" ? 0 : 0.15) + s.her.notice * 0.25);
}

export type GlasshouseAction = { type: "walk"; x: number; z: number; run: boolean } | { type: "use" };

export function glasshouseAction(state: GlasshouseState, action: GlasshouseAction): GlasshouseState {
  if (state.done) return state;
  if (action.type === "walk") {
    if (!Number.isFinite(action.x) || !Number.isFinite(action.z)) return state;
    const l = Math.hypot(action.x, action.z), k = l > 1 ? 1 / l : 1, x = action.x * k, z = action.z * k, run = !!action.run;
    if (Math.abs(x - state.stick.x) < 1e-3 && Math.abs(z - state.stick.z) < 1e-3 && run === state.stick.run) return state;
    return { ...state, stick: { x, z, run } };
  }
  const p = promptOf(state);
  if (!p || state.work) return state;
  const s = structuredClone(state);
  if (p.kind === "out") climbOut(s);
  else if (p.kind === "hide") {
    s.exposed = s.her.mode === "hunt" && s.her.lost < 700;
    s.hidden = p.index;
    s.hiddenFor = 0;
    s.rested = Math.hypot(s.stick.x, s.stick.z) < 0.3;
    s.hero = { x: p.x, z: p.z, face: s.hero.face, speed: 0, running: false };
    s.feedback = s.exposed ? "She saw you climb in! Get out." : "Hidden. She can't see you here. Move to climb out.";
  } else {
    const push = Math.hypot(s.stick.x, s.stick.z), prop = p.kind === "take" ? BEDS[s.sprigs[p.index].bed] : CREW_SPOTS[s.crew[p.index].spot];
    s.work = { kind: p.kind, index: p.index, done: 0, need: p.kind === "take" ? RULES.takeMs : of(s, "freeMs"), way: push > 0.12 ? { x: s.stick.x / push, z: s.stick.z / push } : null };
    s.hero.face = Math.atan2(prop.x - s.hero.x, prop.z - s.hero.z);
  }
  return s;
}

/** Out of the fern, the way he is pushing if that way is open. */
function climbOut(s: GlasshouseState) {
  const f = FERNS[s.hidden], c = colOf(f.x), r = rowOf(f.z);
  const l = Math.hypot(s.stick.x, s.stick.z), way = l > 0.1 ? { x: s.stick.x / l, z: s.stick.z / l } : { x: Math.sin(s.hero.face), z: Math.cos(s.hero.face) };
  let best: Spot = s.hero, score = -Infinity;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (!isOpen(c + dc, r + dr)) continue;
    const k = dc * way.x + dr * way.z;
    if (k > score) { score = k; best = { x: cellX(c + dc), z: cellZ(r + dr) }; }
  }
  s.hero = { ...s.hero, ...settle({ x: f.x + (best.x - f.x) * 0.95, z: f.z + (best.z - f.z) * 0.95 }), face: Math.atan2(best.x - f.x, best.z - f.z) };
  s.hidden = -1;
  s.hiddenFor = 0;
  s.exposed = false;
}

function startle(s: GlasshouseState, kind: ScareKind, p: Spot, spot = -1) {
  s.scare = { n: (s.scare?.n ?? 0) + 1, kind, at: s.elapsed, x: p.x, z: p.z, spot };
  s.dread = RULES.dreadMs;
}

/** A sound carries `reach` metres; hard rain drowns most of it. If it reaches her she comes to look. */
function sound(s: GlasshouseState, p: Spot, reach: number, sure = false) {
  const heard = reach * (sure ? 1 : 1 - 0.62 * Math.max(0, (s.storm.rain - 0.5) * 2));
  s.noise = { n: s.noise.n + 1, x: p.x, z: p.z, reach: heard, at: s.elapsed };
  if (s.her.calm > 0 || s.her.mode === "hunt" || away(s.her, p) > heard) return false;
  // One step she comes to look at. Feet that go on running while she is listening tell her all she needs.
  if (!sure && s.her.mode !== "rounds" && (s.her.notice = Math.min(1, s.her.notice + 340 / of(s, "sureMs"))) >= 1) {
    giveChase(s);
    s.feedback = "She heard you running! Lose her, then hide.";
    return false;
  }
  goLook(s, p);
  return true;
}
function goLook(s: GlasshouseState, p: Spot) {
  const h = s.her, fresh = h.mode === "rounds";
  h.mode = "listen";
  h.goal = { x: p.x, z: p.z };
  h.last = { x: p.x, z: p.z };
  h.path = route(h, p);
  h.wait = fresh ? 550 : 0;
  h.fern = -1;
  if (fresh) s.rivalLine = "Did something move?";
}
function giveChase(s: GlasshouseState) {
  const h = s.her;
  if (h.mode === "hunt") return;
  h.mode = "hunt";
  h.chase = 0;
  h.notice = 1;
  h.wait = 420;
  h.path = [];
  h.repath = 0;
  h.last = { x: s.hero.x, z: s.hero.z };
  h.tried = [];
  s.misses++;
  s.combo = 0;
  s.rivalLine = "There you are.";
  s.feedback = "She sees you! Run, get out of sight, then hide.";
}
function backToRounds(s: GlasshouseState) {
  const h = s.her;
  h.mode = "rounds";
  h.notice = 0;
  h.fern = -1;
  h.tried = [];
  h.path = [];
  h.goal = null;
  h.wait = 500;
  s.rivalLine = "Nothing. Only the rain.";
}

function finish(s: GlasshouseState, won: boolean, feedback: string) {
  s.done = true;
  s.won = won;
  s.feedback = feedback;
  s.stick = { x: 0, z: 0, run: false };
  return s;
}

/* --------------------------------------------------------------- a moment -- */

export function glasshouseTick(state: GlasshouseState, delta: number): GlasshouseState {
  if (state.done || !Number.isFinite(delta) || delta <= 0) return state;
  const s = structuredClone(state), dt = Math.min(100, delta);
  s.elapsed += dt;
  if (s.phase === "caught") return caught(s, dt);
  s.dread = Math.max(0, s.dread - dt);
  s.hiddenFor += dt;
  weather(s, dt);
  walk(s, dt);
  labour(s, dt);
  senses(s, dt);
  pursue(s, dt);
  scares(s, dt);
  if (s.phase === "play" && s.freed >= s.crew.length && away(s.hero, DOOR) < 1.35) {
    const clean = s.hits === 0, quick = Math.max(0, Math.round(300 - s.elapsed / 1000)) * 5;
    s.score += 1000 + quick + (clean ? 500 : 0) + (s.practice ? 0 : s.lives * 200);
    return finish(s, true, s.practice ? `Practice complete. You can now face ${FIGURES.alchemist}.` : clean ? "Out, and she never laid a hand on you. The crew is whole again." : "Out into the rain. The crew is whole again.");
  }
  return s;
}

function weather(s: GlasshouseState, dt: number) {
  const w = s.storm;
  if (w.rainFor > 0) { w.rainFor -= dt; if (w.rainFor <= 0) w.dryFor = 13000 + roll(s) * 9000; }
  else { w.dryFor -= dt; if (w.dryFor <= 0) w.rainFor = 9000 + roll(s) * 4000; }
  w.rain += ((w.rainFor > 0 ? 1 : 0.35) - w.rain) * Math.min(1, dt / 900);
  w.timer += dt;
  if (w.phase === "calm") {
    w.next -= dt;
    if (w.next <= 0) { w.phase = "warning"; w.timer = 0; if (s.her.mode !== "hunt") s.feedback = s.hidden >= 0 ? "Lightning is coming. Stay where you are." : "Lightning is coming. Get something between you."; }
  } else if (w.phase === "warning" && w.timer >= RULES.warnMs) {
    w.phase = "flash";
    w.timer = 0;
    w.flashes++;
    const h = s.her;
    if (h.calm <= 0 && s.hidden < 0 && away(h, s.hero) < RULES.flashReach && sightline(h, s.hero, !s.hero.running)) {
      // Caught in the open: on Hard she is after you at once, otherwise she comes to see what that was.
      if (s.difficulty === "hard" || h.mode === "search" || h.mode === "listen" && away(h, s.hero) < 7) giveChase(s);
      else if (h.mode !== "hunt") { goLook(s, s.hero); h.notice = Math.max(h.notice, 0.55); s.feedback = "The lightning showed you to her. Move!"; s.rivalLine = "What was that shape?"; }
    } else if (!s.spent.window && !s.practice && w.flashes >= 1 && s.dread <= 0 && s.hidden < 0 && h.mode === "rounds" && away(h, s.hero) > 9) {
      // Her shape at the glass ahead of him: a trick of the light, and it costs him nothing. Where nothing hides it, or not this time.
      const p = atTheGlass(s.hero);
      if (p) { s.spent.window = true; startle(s, "window", p); }
    }
  } else if (w.phase === "flash" && w.timer >= RULES.flashMs) {
    w.phase = "calm";
    w.timer = 0;
    w.next = of(s, "lightningMs") * (0.8 + roll(s) * 0.4);
  }
}

/** The nearest place along the walls that he is facing, a few steps off with nothing in the way. */
function atTheGlass(h: GlasshouseState["hero"]): Spot | null {
  let best: Spot | null = null, score = Infinity;
  const inX = WIDTH / 2 - 0.45, inZ = LENGTH / 2 - 0.45;
  for (let i = 0; i < 96; i++) {
    const k = (i % 24) / 23 * 2 - 1, side = i < 24 ? 0 : i < 48 ? 1 : i < 72 ? 2 : 3;
    const p = side < 2 ? { x: side ? inX : -inX, z: k * (inZ - 1) } : { x: k * (inX - 1), z: side === 2 ? inZ : -inZ };
    const d = away(h, p), off = Math.abs(angle(Math.atan2(p.x - h.x, p.z - h.z) - h.face));
    if (d < 2.4 || d > 7 || off > 0.62 || !sightline(h, p, false) || away(p, DOOR) < 2.5) continue;
    if (d + off * 4 < score) { score = d + off * 4; best = p; }
  }
  return best;
}

function walk(s: GlasshouseState, dt: number) {
  const push = Math.hypot(s.stick.x, s.stick.z);
  if (s.hidden >= 0) {
    if (push < 0.3) s.rested = true;
    if (push > 0.3 && s.rested) climbOut(s);
    else return;
  }
  const h = s.hero;
  if (push < 0.12) { h.speed = 0; h.running = false; s.stride = 0; if (s.work) s.work.way = null; return; }
  // Pressing the button on the move is one motion: the key he came with is still down, and he stops for the work all the same.
  if (s.work?.way && (s.stick.x * s.work.way.x + s.stick.z * s.work.way.z) / push > 0.5) { h.speed = 0; h.running = false; s.stride = 0; return; }
  if (s.work) { s.work = null; s.feedback = "Stand still until it's done."; }
  // A carried sprig is no weight; only running makes a noise.
  h.running = s.stick.run && push > 0.6;
  const speed = (h.running ? RULES.run : RULES.sneak) * Math.min(1, push), was = { x: h.x, z: h.z };
  h.face = Math.atan2(s.stick.x, s.stick.z);
  const next = settle({ x: h.x + (s.stick.x / push) * speed * dt / 1000, z: h.z + (s.stick.z / push) * speed * dt / 1000 });
  h.x = next.x;
  h.z = next.z;
  h.speed = away(was, h) / (dt / 1000);
  if (h.running && h.speed > 1) {
    s.stride += dt;
    if (s.stride >= 340) { s.stride = 0; if (sound(s, h, of(s, "hearing"))) s.feedback = "She heard you running. Sneak, or get out of sight."; }
  } else s.stride = 200;
}

function labour(s: GlasshouseState, dt: number) {
  const w = s.work;
  if (!w) return;
  w.done = Math.min(1, w.done + dt / w.need);
  if (w.done < 1) return;
  s.work = null;
  s.successes++;
  if (w.kind === "take") {
    const sprig = s.sprigs[w.index];
    sprig.taken = true;
    s.carrying = true;
    s.carriedFrom = w.index;
    s.score += 150;
    s.feedback = `You have the ${ITEMS.ward}. Carry it to a crewmate, the ones with a light inside the glass.`;
    return;
  }
  const c = s.crew[w.index], p = CREW_SPOTS[c.spot];
  c.free = true;
  c.freedAt = s.elapsed;
  s.freed++;
  s.carrying = false;
  s.carriedFrom = -1;
  s.score += 600;
  s.combo++;
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  const last = s.freed >= s.crew.length, heard = sound(s, p, of(s, "crackReach"), true);
  if (last && !s.practice) {
    // The last of them: she knows, wherever she is. Get to the door.
    s.her.calm = 0;
    if (s.her.mode !== "hunt") goLook(s, p);
    s.rivalLine = "No. No! They are MINE.";
    s.feedback = "That's all of them. She is coming. Get to the door!";
  } else if (last) s.feedback = "That's your crewmate free. Now get to the door.";
  else {
    s.feedback = `The glass breaks${heard ? ", and she heard it" : ""}. Hide until she has been and gone.${heard ? "" : ` ${PROGRESSION.circe.announce[s.freed - 1]}`}`;
    if (!s.spent.pane) s.paneIn = 11000 + roll(s) * 9000;
  }
}

function senses(s: GlasshouseState, dt: number) {
  const h = s.her, d = away(h, s.hero), hunting = h.mode === "hunt";
  h.calm = Math.max(0, h.calm - dt);
  // Hunting, she looks further round but not much further off: down a long aisle a clear lead loses her.
  const range = hunting ? Math.min(RULES.huntSight, of(s, "sight") * 1.25) : of(s, "sight"), off = Math.abs(angle(Math.atan2(s.hero.x - h.x, s.hero.z - h.z) - h.face));
  const inView = d < range && off < (hunting ? RULES.viewHunt : RULES.view) || d < RULES.feel;
  h.seeing = h.calm <= 0 && s.hidden < 0 && inView && sightline(h, s.hero, !s.hero.running);
  if (!h.seeing) {
    h.lost = Math.min(99999, h.lost + dt);
    if (!hunting) h.notice = Math.max(0, h.notice - dt / 2600);
    return;
  }
  h.lost = 0;
  h.last = { x: s.hero.x, z: s.hero.z };
  h.lastWay = s.hero.speed > 0.3 ? { x: Math.sin(s.hero.face), z: Math.cos(s.hero.face) } : { x: 0, z: 0 };
  if (hunting) return;
  // Quick when he is close, square in front of her, or on his feet and running; slow at the edge of the lamp.
  const near = 1.75 - 1.15 * Math.min(1, d / range), square = 1 - 0.35 * Math.min(1, off / RULES.view);
  h.notice = Math.min(1, h.notice + (dt / of(s, "sureMs")) * near * square * (s.hero.running ? 1.5 : 1) * (h.mode === "rounds" ? 1 : 1.35));
  if (h.notice >= 1 || d < RULES.grab) giveChase(s);
  else if (h.notice > 0.4 && h.mode === "rounds") { goLook(s, s.hero); s.feedback = "She has seen something. Break her line of sight."; }
}

function advance(s: GlasshouseState, speed: number, dt: number): boolean {
  const h = s.her;
  while (h.path.length && away(h, h.path[0]) < 0.22) h.path.shift();
  if (!h.path.length) return true;
  const p = h.path[0], want = Math.atan2(p.x - h.x, p.z - h.z), off = Math.abs(angle(want - h.face));
  h.face = turnTo(h.face, want, (h.mode === "hunt" ? 7.5 : 4.2) * dt / 1000);
  // She turns before she walks: the lamp comes round first, which is the warning.
  const step = speed * Math.max(0.12, 1 - off / 1.5) * dt / 1000, d = away(h, p), k = Math.min(1, step / d);
  h.x += (p.x - h.x) * k;
  h.z += (p.z - h.z) * k;
  h.walked += Math.min(step, d);
  if (h.walked > (h.steps + 1) * 0.82) h.steps = Math.floor(h.walked / 0.82);
  return false;
}

function nextRound(s: GlasshouseState) {
  const h = s.her, plan = s.plan.planId, r = roll(s);
  if (plan === "guard" && r < 0.6) {
    // Keeps coming back to whatever is still worth stealing.
    const left = [...s.sprigs.filter(p => !p.taken).map(p => BEDS[p.bed]), ...s.crew.filter(c => !c.free).map(c => CREW_SPOTS[c.spot])];
    if (left.length) { h.node = nearestOf(left[Math.floor(roll(s) * left.length)], ROUNDS, [h.node]); return; }
  }
  if (plan === "stalk" && r < 0.5) {
    // Drawn to your part of the glasshouse, never straight to you.
    const close = ROUNDS.map((p, i) => ({ i, d: away(p, s.hero) })).filter(p => p.i !== h.node && p.d > 4 && p.d < 13);
    if (close.length) { h.node = close[Math.floor(roll(s) * close.length)].i; return; }
  }
  h.node = (h.node + 1 + (roll(s) < 0.25 ? 1 : 0)) % ROUNDS.length;
}

function pursue(s: GlasshouseState, dt: number) {
  const h = s.her, d = away(h, s.hero), { walk: pace, hunt } = herSpeeds(s);
  if (h.mode === "hunt") {
    h.chase += dt;
    if (h.wait > 0) { h.wait -= dt; h.face = turnTo(h.face, Math.atan2(h.last.x - h.x, h.last.z - h.z), 6 * dt / 1000); }
    else {
      h.repath -= dt;
      // For half a second after losing him she still knows where he went.
      const knows = h.seeing || h.lost < 500 && s.hidden < 0 || s.exposed;
      if (knows) h.last = { x: s.hero.x, z: s.hero.z };
      if (h.repath <= 0 || !h.path.length) {
        h.repath = 220;
        if (knows || !h.goal || away(h.goal, h.last) > 0.6) {
          h.goal = knows ? h.last : settle({ x: h.last.x + h.lastWay.x * 1.6, z: h.last.z + h.lastWay.z * 1.6 });
          h.path = knows && walkable(h, h.last) ? [{ ...h.last }] : route(h, h.goal);
          if (!knows) h.last = { ...h.goal };
        }
      }
      const pace = hunt * (1 - Math.min(0.25, Math.max(0, h.chase - RULES.windMs) / 24000));
      if (advance(s, pace, dt) && !knows) {
        h.mode = "search";
        h.patience = of(s, "searchMs");
        h.path = [];
        h.fern = -1;
        s.rivalLine = "Come out, little one. I only want to look at you.";
        s.feedback = s.hidden >= 0 ? "Stay still. She's searching." : "You've lost her for now. Hide until she gives up.";
      }
    }
    if (s.phase === "play" && (s.hidden < 0 || s.exposed) && d < (s.exposed && s.hidden >= 0 ? 1.6 : RULES.grab)) grab(s);
    return;
  }
  if (h.mode === "rounds") {
    if (h.wait > 0) { h.wait -= dt; h.face += Math.sin(s.elapsed / 620) * 0.9 * dt / 1000; return; }
    if (!h.goal) { nextRound(s); h.goal = ROUNDS[h.node]; h.path = route(h, h.goal); }
    if (advance(s, pace, dt)) { h.goal = null; h.wait = 900 + roll(s) * 1100; }
    return;
  }
  if (h.mode === "listen") {
    if (h.wait > 0) { h.wait -= dt; h.face = turnTo(h.face, Math.atan2(h.last.x - h.x, h.last.z - h.z), 3.4 * dt / 1000); return; }
    if (advance(s, pace * 1.4, dt)) { h.mode = "look"; h.wait = 2300; }
    return;
  }
  if (h.mode === "look") {
    h.wait -= dt;
    h.face += Math.sin((2300 - h.wait) / 370) * 2.1 * dt / 1000;
    if (h.wait > 0) return;
    // A fern close by, with him in it or not, is worth a look now and then.
    const near = nearestOf(h, FERNS), him = s.hidden >= 0 && away(h, FERNS[s.hidden]) < 6.5 && s.spent.leans < 3 && s.dread <= 4000;
    if (him || away(h, FERNS[near]) < 3.5 && roll(s) < 0.4) { h.mode = "search"; h.patience = 1500; h.fern = him ? s.hidden : near; h.tried = [h.fern]; h.path = route(h, FERNS[h.fern]); }
    else backToRounds(s);
    return;
  }
  if (h.mode === "lean") {
    h.wait -= dt;
    h.patience -= dt;
    h.face = turnTo(h.face, Math.atan2(FERNS[h.fern].x - h.x, FERNS[h.fern].z - h.z), 5 * dt / 1000);
    if (h.wait > 0) return;
    // She has looked in the one he is in and seen leaves: she is satisfied.
    if (s.hidden === h.fern) { s.feedback = "She's going. Wait until her lamp has passed."; backToRounds(s); }
    else h.mode = "search";
    h.fern = -1;
    return;
  }
  // Searching: from fern to fern near where she lost him.
  h.patience -= dt;
  if (h.fern < 0) {
    if (h.patience <= 0 || h.tried.length >= 4) { backToRounds(s); return; }
    const him = s.hidden >= 0 && !h.tried.includes(s.hidden) && away(h.last, FERNS[s.hidden]) < 7 && s.spent.leans < 3;
    h.fern = him ? s.hidden : nearestOf(h.last, FERNS, h.tried);
    if (h.fern < 0 || away(h.last, FERNS[h.fern]) > 12) { backToRounds(s); return; }
    h.tried.push(h.fern);
    h.path = route(h, FERNS[h.fern]);
  }
  if (away(h, FERNS[h.fern]) < 1.5 || advance(s, pace * 1.35, dt)) {
    h.mode = "lean";
    const inside = s.hidden === h.fern;
    h.wait = inside ? RULES.leanMs : RULES.tryMs;
    if (inside) { s.spent.leans++; startle(s, "lean", FERNS[h.fern], h.fern); s.feedback = "Don't move."; s.rivalLine = "I can hear you breathing."; }
  }
}

function grab(s: GlasshouseState) {
  s.phase = "caught";
  s.timer = 0;
  s.hits++;
  s.combo = 0;
  s.lives = s.practice ? s.lives : s.lives - 1;
  s.work = null;
  s.hidden = -1;
  s.stick = { x: 0, z: 0, run: false };
  s.hero.speed = 0;
  s.hero.running = false;
  s.hero.face = Math.atan2(s.her.x - s.hero.x, s.her.z - s.hero.z);
  s.score = Math.max(0, s.score - 200);
  startle(s, "caught", s.her);
  s.rivalLine = "Hold still. It only hurts for a moment.";
  s.feedback = s.lives > 0 ? "Caught." : "The glass closes over you.";
}

/** Her hands on him, the glass creeping in, and then the door again (or the end of it). */
function caught(s: GlasshouseState, dt: number): GlasshouseState {
  s.timer += dt;
  if (s.timer < RULES.caughtMs) return s;
  if (s.lives <= 0) return finish(s, false, `${FIGURES.alchemist} has a new figure for her collection. Sneak past benches, and hide as soon as her lamp turns red.`);
  if (s.carrying) { s.sprigs[s.carriedFrom].taken = false; s.carrying = false; s.carriedFrom = -1; }
  s.phase = "play";
  s.timer = 0;
  s.exposed = false;
  s.hiddenFor = 9999;
  s.hero = { ...START, face: Math.PI, speed: 0, running: false };
  const h = s.her;
  Object.assign(h, HER_START, { face: 0, seeing: false, lost: 99999, calm: 3500, node: 0 });
  backToRounds(s);
  h.wait = 1500;
  s.rivalLine = "Run along, then. I do enjoy the chase.";
  s.feedback = s.freed >= s.crew.length ? "You tore free. The door is right behind you!" : `You tore free, back by the door.${s.practice ? "" : ` ${s.lives} ${s.lives === 1 ? "life" : "lives"} left.`}`;
  s.dread = RULES.dreadMs;
  return s;
}

function scares(s: GlasshouseState, dt: number) {
  if (s.phase !== "play") return;
  // A figure he walks close past turns its head to follow him: not every one, and never the same one twice.
  const i = FIGURES_OF_GLASS.findIndex((p, k) => away(p, s.hero) < 2.1 && !s.crew.some(c => c.spot === k));
  if (i !== s.passed) {
    s.passed = i;
    if (i >= 0 && s.dread <= 0 && !s.turned.includes(i) && s.her.mode === "rounds" && !s.practice && (s.turned.length === 0 || roll(s) < 0.6)) { s.turned.push(i); startle(s, "turn", FIGURES_OF_GLASS[i], i); }
  }
  // Once a round, a loose pane comes down close by. It is loud: she comes to look at the place, not at him.
  if (s.paneIn > 0) {
    s.paneIn -= dt;
    if (s.paneIn <= 0) {
      if (s.dread > 0 || s.her.mode !== "rounds" || s.hidden >= 0) s.paneIn = 1500;
      else {
        s.paneIn = -1;
        s.spent.pane = true;
        const way = { x: Math.sin(s.hero.face), z: Math.cos(s.hero.face) }, p = settle({ x: s.hero.x + way.x * 3, z: s.hero.z + way.z * 3 });
        startle(s, "pane", p);
        if (sound(s, p, s.difficulty === "easy" ? 0 : 13, true)) s.feedback = "A pane fell! She's coming to look. Hide!";
      }
    }
  }
}

export function glasshouseStatus(s: GlasshouseState) {
  const her = s.phase === "caught" ? "Caught" : s.her.mode === "hunt" ? "She is hunting you" : s.her.mode === "rounds" ? "She suspects nothing" : "She is looking for something";
  return `Crew free ${s.freed}/${s.crew.length} · ${s.practice ? "Practice" : `${Math.max(0, s.lives)} ${s.lives === 1 ? "life" : "lives"}`} · ${her}`;
}
