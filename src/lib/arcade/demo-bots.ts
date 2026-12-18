// The "How to play" demonstrations: a steady player for each trial, who plays
// the real engine the way the card explains, one control at a time. Each step
// returns the next state, the control just used and the key that used it, so
// the "How to play" film can press that key on screen. Pure TypeScript, testable with `--experimental-strip-types`.
//
// These players read the engine's own state (they know where the next note,
// gate or boulder is); they are demonstrations, not rivals, and nothing they
// do is recorded.

import { AVOIDANCE, HIT_DEPTH, JUMP_MS, SLIDE_MS, type CaveState } from "../encounters/cave-runner.ts";
import { bestAim, potionChoice, rotatePiece, type BowState, type PotionState } from "../encounters/mythic.ts";
import { distanceGrid, gridAt, lotusGuardStepMs, lotusMoveInPlace, lotusTickInPlace, nextWindGate, walkable, type RaftState, type WindState, type LotusState } from "../encounters/odyssey-games.ts";
import type { SongState, StraitState } from "../encounters/mythic.ts";
import { gameAction, isAdventure, isBow, isCave, isSong, isStrait, tickGame, type GameAction, type GameState } from "./arcade-runtime.ts";

/** What a demonstration remembers between steps. */
export type DemoMemory = {
  /** ms until the player may act again: a human does not press every frame. */
  wait: number;
  /** Circe: the rotations and column chosen for the potion in hand. */
  plan?: { turns: number; column: number; piece: string };
  /** The bow: the sight the player is easing toward, and how long they have held a full draw. */
  aimAt?: { aim: number; elevation: number };
  held?: number;
  /** Sirens: notes already struck. */
  struck?: number[];
  /**
   * The control the narration is describing now. The player waits for a natural
   * chance to use it; after `wantIn` ms without one it uses it anyway, where that
   * is safe (a slide with nothing to trip over, a step along a broad timber).
   */
  want?: string | null;
  wantIn?: number;
};
export const newDemoMemory = (): DemoMemory => ({ wait: 400 });

/** Asks the demonstration to show a control soon (null: no request). */
export function demoWant(mem: DemoMemory, control: string | null, patienceMs = 1800) {
  mem.want = control;
  mem.wantIn = patienceMs;
}

/** One demonstration step: the player acts (or not), then the world moves on by `dt`. */
export function demoStep(s: GameState, mem: DemoMemory, dt: number): { state: GameState; control: string | null; key: string | null } {
  mem.wait = Math.max(0, mem.wait - dt);
  if (mem.want) mem.wantIn = (mem.wantIn ?? 0) - dt;
  let control: string | null = null, key: string | null = null;
  let next = s;
  const apply: Apply = (action, id, pause = 160, pressed = null) => { next = gameAction(next, action); control = id; key = pressed; mem.wait = pause; };

  if (isCave(next)) caveDemo(next, mem, apply);
  else if (isAdventure(next) && next.id === "lotus") lotusDemo(next as LotusState, mem, apply);
  else if (isAdventure(next) && next.id === "aeolus") windDemo(next, mem, apply);
  else if (isAdventure(next) && next.id === "calypso") raftDemo(next, mem, apply);
  else if (next.id === "circe") circeDemo(next as PotionState, mem, apply);
  else if (isSong(next)) songDemo(next, mem, apply);
  else if (isStrait(next)) straitDemo(next, mem, apply);
  else if (isBow(next)) bowDemo(next, mem, apply, dt);

  // Shown: the request is met.
  if (control && control === mem.want) mem.want = null;
  return { state: tickGame(next, dt), control, key };
}

/**
 * Whether a demonstration has shown what it is for, so the film rests a moment
 * and begins it again: the round is over, or, in the Lotus garden, two sailors
 * are home. The last sailor is where every warden hunts at once, and a new
 * player should see the rescue, not that.
 */
export function demoDone(s: GameState): boolean {
  if (s.done) return true;
  return isAdventure(s) && s.id === "lotus" && !s.practice && (s as LotusState).rescued >= 2 && !(s as LotusState).carrying;
}

/** Is the narration asking for this control now, its patience spent? */
const asked = (mem: DemoMemory, control: string) => mem.want === control && (mem.wantIn ?? 0) <= 0;

/** Acts: the action, the control it uses, how long before the next press, and the key pressed (null: the control's keys together). */
type Apply = (action: GameAction, id: string, pause?: number, key?: string | null) => void;

/**
 * The cave: jump and slide what can be jumped or slid; leave a lane that a
 * blocker or a boulder will close. Two lanes over is reached by crossing the
 * middle while its own blocker is still far off (a change takes 230 ms), and a
 * lane where Polyphemus is only winding up can be crossed; one where his
 * boulder is already flying cannot.
 */
function caveDemo(s: CaveState, mem: DemoMemory, apply: Apply) {
  if (mem.wait > 0 || s.changing > 0) return;
  const speed = Math.max(1, s.speed);
  const arrival = (z: number) => (z - HIT_DEPTH) / speed;
  const lanes = (l: number) => l >= 0 && l <= 2;
  /** Seconds until something that can be neither jumped nor slid reaches the runner in this lane. */
  const wall = (lane: number) => Math.min(Infinity, ...s.obstacles.filter(o => !o.resolved && o.lane === lane && !AVOIDANCE[o.kind].jump && !AVOIDANCE[o.kind].slide && arrival(o.z) > -0.1).map(o => arrival(o.z)));
  const flying = (lane: number) => s.boulders.some(b => !b.resolved && b.lane === lane);
  // His aim follows the runner until it locks, so the demonstration moves once he has locked on, as the film teaches.
  const aimed = (lane: number) => (s.cyclops.state === "winding" && s.cyclops.locked && s.cyclops.windLane === lane) || flying(lane);
  // Never into a lane whose next hazard is too close to jump or slide once there.
  const tooClose = (lane: number) => s.obstacles.some(o => !o.resolved && o.lane === lane && arrival(o.z) > -0.1 && arrival(o.z) < 0.45);
  const safe = (lane: number) => lanes(lane) && wall(lane) >= 1.4 && !aimed(lane) && !tooClose(lane);
  const go = (lane: number, pause = 220) => apply({ type: "move", dx: lane - s.lane }, "lane", pause, lane < s.lane ? "A" : "D");
  if (wall(s.lane) < 1.4 || aimed(s.lane)) {
    const near = [s.lane - 1, s.lane + 1].filter(lanes);
    const best = near.filter(safe).sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0];
    if (best !== undefined) { go(best); return; }
    // Both neighbours closed: cross the middle to a clear far lane while there is time to pass through.
    const far = s.lane === 1 ? -1 : 2 - s.lane;
    if (far >= 0 && safe(far) && wall(1) > 0.75 && !flying(1) && !tooClose(1)) { go(1, 0); return; }
    // Nothing clear: the lane whose danger comes latest, once ours is close.
    const later = near.filter(l => !flying(l) && !tooClose(l) && wall(l) > wall(s.lane) + 0.35).sort((a, b) => wall(b) - wall(a))[0];
    if (later !== undefined && wall(s.lane) < 0.9) { go(later); return; }
  }
  const ahead = s.obstacles.filter(o => !o.resolved && o.lane === s.lane && arrival(o.z) > 0).sort((a, b) => a.z - b.z)[0];
  // Asked to show a move with nothing to use it on: only with the lane clear for the whole move, plus a margin.
  const clearFor = (ms: number) => !ahead || arrival(ahead.z) > ms / 1000 + 0.45;
  if (s.jump <= 0 && s.slide <= 0) {
    if (asked(mem, "slide") && clearFor(SLIDE_MS)) { apply({ type: "slide" }, "slide", 300, "S"); return; }
    if (asked(mem, "jump") && clearFor(JUMP_MS)) { apply({ type: "jump" }, "jump", 300, "W"); return; }
    if (asked(mem, "lane")) {
      const free = [s.lane - 1, s.lane + 1].filter(l => safe(l) && !s.obstacles.some(o => !o.resolved && o.lane === l && arrival(o.z) > 0 && arrival(o.z) < 1.2));
      if (free[0] !== undefined) { go(free[0]); return; }
    }
  }
  if (!ahead) return;
  const t = arrival(ahead.z), rule = AVOIDANCE[ahead.kind];
  if (rule.jump && s.jump <= 0 && t < (JUMP_MS / 1000) * 0.55) apply({ type: "jump" }, "jump", 300, "W");
  else if (rule.slide && s.slide <= 0 && t < (SLIDE_MS / 1000) * 0.5) apply({ type: "slide" }, "slide", 300, "S");
}

/**
 * The Lotus garden, planned with the garden itself. The wardens follow fixed
 * rules, so the demonstration can play each choice forward on a copy of the
 * real engine: a step each way, or waiting, then a few seconds of steady play
 * at its own pace, both heading for its goal and running from the wardens. A
 * choice is safe when either way of carrying on escapes every catch; among
 * safe choices it takes the one that gets furthest toward the next sailor, or
 * home with one. Once two sailors are home it has shown the rescue, and the
 * last sailor is where every warden hunts: it runs for a moly if one is left,
 * then keeps to open ground, so the film never shows Odysseus caught. It reads the
 * real state, as a demonstration may; nothing it does is recorded.
 */
const LOTUS_DEMO_MS = 230, LOTUS_LOOKAHEAD_MS = 4500, LOTUS_TICK_MS = 48;
const STEPS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
type LotusPolicy = "goal" | "wakeroot" | "flee" | "haven";

/**
 * The demonstration's next step while playing a choice forward. "goal": toward
 * the next sailor (or the ship with one, or a moly with a warden close);
 * "moly": toward a moly flower; both keep two tiles from every warden.
 * "haven": to the junction with the most room from the wardens. "flee": to
 * the neighbouring tile with the most room, counting the ways on from it.
 * `near` holds each warden's distance grid (odyssey-games `distanceGrid`).
 */
function lotusRolloutStep(s: LotusState, policy: LotusPolicy, near: Int16Array[]): [number, number] | null {
  const maze = s.layout.maze, w = maze[0].length, cells = w * maze.length;
  const threatAt = (i: number) => { if (s.protection > 600) return 99; let m = 99; for (const d of near) { const v = d[i]; if (v >= 0 && v < m) m = v; } return m; };
  const exits = (i: number) => { const x = i % w, y = (i - x) / w; let n = 0; for (const [dx, dy] of STEPS) if (maze[y + dy]?.[x + dx] === ".") n++; return n; };
  const here = s.player.y * w + s.player.x;
  // Keeping clear, it never walks onto the last sailor: touching one picks them up.
  const avoid = new Set<number>(evading(s) ? s.sailors.map(p => p.y * w + p.x) : []);
  if (policy === "flee") {
    let best: [number, number] | null = null, room = threatAt(here) * 4 + exits(here);
    for (const [dx, dy] of STEPS) {
      if (maze[s.player.y + dy]?.[s.player.x + dx] !== ".") continue;
      const i = here + dy * w + dx;
      if (avoid.has(i)) continue;
      const r = threatAt(i) * 4 + exits(i);
      if (r > room) { room = r; best = [dx, dy]; }
    }
    return best;
  }
  // Breadth-first over tiles at least two steps from every warden, remembering each tile's first step.
  const goals = new Set<number>();
  if (policy === "goal" || policy === "wakeroot") {
    const warned = threatAt(here) <= 4 && s.protection <= 0;
    const list = policy === "wakeroot" ? (s.protection > 1500 ? [] : s.pickups) : s.carrying ? [s.layout.ship] : warned && s.pickups.length ? [...s.sailors, ...s.pickups] : s.sailors;
    for (const g of list) goals.add(g.y * w + g.x);
    if (!goals.size) return null;
  }
  const first = new Int8Array(cells).fill(-1), queue = new Int32Array(cells);
  let head = 0, tail = 0, haven = -1, havenRoom = threatAt(here);
  first[here] = 4; queue[tail++] = here;
  while (head < tail) {
    const c = queue[head++];
    if (c !== here) {
      if (policy === "haven") { if (exits(c) >= 3) { const r = threatAt(c); if (r > havenRoom) { havenRoom = r; haven = c; } } }
      else if (goals.has(c)) return STEPS[first[c]];
    }
    const x = c % w, y = (c - x) / w;
    for (let k = 0; k < 4; k++) {
      const [dx, dy] = STEPS[k];
      if (maze[y + dy]?.[x + dx] !== ".") continue;
      const n = c + dy * w + dx;
      if (first[n] >= 0 || threatAt(n) < 2 || avoid.has(n)) continue;
      first[n] = c === here ? k : first[c];
      queue[tail++] = n;
    }
  }
  return haven >= 0 ? STEPS[first[haven]] : null;
}

/** How a choice plays out under one way of carrying on: caught or not, and how far along the job it got. */
function lotusRollout(start: LotusState, step: [number, number] | null, policy: LotusPolicy): number {
  const s = structuredClone(start), hits = s.hits, rescued = s.rescued, maze = s.layout.maze;
  let wait = 0, near = s.guardians.map(g => distanceGrid(g, maze)), patrol = s.patrol, count = s.guardians.length;
  if (step && !lotusMoveInPlace(s, step[0], step[1])) return -1e9;
  if (step) wait = LOTUS_DEMO_MS - 170;
  for (let t = 0; t < LOTUS_LOOKAHEAD_MS && !s.done; t += LOTUS_TICK_MS) {
    if (s.hits > hits) return -1e6 + t;
    wait -= LOTUS_TICK_MS;
    if (wait <= 0 && s.moveClock <= 0) {
      // The wardens' distances are only worked out again after they step.
      if (s.patrol !== patrol || s.guardians.length !== count) { near = s.guardians.map(g => distanceGrid(g, maze)); patrol = s.patrol; count = s.guardians.length; }
      const next = lotusRolloutStep(s, policy, near);
      if (next && lotusMoveInPlace(s, next[0], next[1])) wait = LOTUS_DEMO_MS - 170;
      if (s.hits > hits) return -1e6 + t;
    }
    lotusTickInPlace(s, LOTUS_TICK_MS);
  }
  if (s.hits > hits) return -1e6 + LOTUS_LOOKAHEAD_MS;
  const from = distanceGrid(s.player, maze), wardens = s.guardians.map(g => distanceGrid(g, maze));
  const room = Math.min(99, ...s.guardians.map(g => gridAt(from, maze, g)));
  // Territory: the tiles Odysseus reaches before any warden could (he is the quicker). A pocket has almost none.
  const pace = LOTUS_DEMO_MS / lotusGuardStepMs(s);
  let territory = 0;
  for (let i = 0; i < from.length; i++) {
    const d = from[i];
    if (d >= 0 && wardens.every(g => g[i] < 0 || d * pace < g[i] - 0.5)) territory++;
  }
  // Evading: the moly's ward first, then territory and room from the wardens.
  if (evading(start)) return (s.protection > 0 ? 150 + s.protection / 100 : 0) + Math.min(territory, 40) * 3 + Math.min(room, 10) * 6;
  // Progress: sailors home and in hand count most, then closeness to the next goal, then room from the wardens.
  const goals = s.carrying ? [s.layout.ship] : s.sailors;
  const toGoal = Math.min(99, ...goals.map(g => gridAt(from, maze, g)));
  return (s.rescued - rescued) * 1000 + (s.carrying ? 300 : 0) - toGoal * 10 + Math.min(room, 6) * 4 + Math.min(territory, 30) + (s.protection > 0 ? 25 : 0);
}

/** Two sailors home and none in hand: the rescue has been shown, and the demonstration keeps clear. */
const evading = (s: LotusState) => !s.practice && s.rescued >= 2 && !s.carrying;

/**
 * The garden demonstration on a bare board (the Rescue Race's own garden, not
 * a trial round): it counts down `dt`, then returns the step it takes now, if
 * any, with the key that takes it. The move is the caller's to apply.
 */
export function lotusDemoMove(s: LotusState, mem: DemoMemory, dt: number): { dx: number; dy: number; key: string } | null {
  mem.wait = Math.max(0, mem.wait - dt);
  if (mem.want) mem.wantIn = (mem.wantIn ?? 0) - dt;
  const out: { move: { dx: number; dy: number; key: string } | null } = { move: null };
  lotusDemo(s, mem, (action, id, pause = 160, key = null) => {
    if (action.type !== "move") return;
    out.move = { dx: action.dx, dy: "dy" in action ? action.dy : 0, key: key ?? "W" };
    mem.wait = pause;
    if (id === mem.want) mem.want = null;
  });
  return out.move;
}

function lotusDemo(s: LotusState, mem: DemoMemory, apply: Apply) {
  if (mem.wait > 0 || s.moveClock > 0 || s.done) return;
  const policies: LotusPolicy[] = evading(s) ? ["wakeroot", "flee", "haven"] : ["goal", "flee"];
  const onSailor = (x: number, y: number) => evading(s) && s.sailors.some(p => p.x === x && p.y === y);
  const options: ([number, number] | null)[] = [null, ...STEPS.filter(([dx, dy]) => walkable({ x: s.player.x + dx, y: s.player.y + dy }, s.layout.maze) && !onSailor(s.player.x + dx, s.player.y + dy))];
  // A choice is as good as its better way of carrying on.
  const judged = options.map(step => ({ step, value: Math.max(...policies.map(p => lotusRollout(s, step, p))) }));
  // Moving is preferred to waiting when both are as good, so the film keeps showing the walk.
  const best = judged.sort((a, b) => b.value - a.value || (a.step ? -1 : 1) - (b.step ? -1 : 1))[0];
  if (!best?.step) { mem.wait = 60; return; }
  const [dx, dy] = best.step;
  apply({ type: "move", dx, dy }, "move", LOTUS_DEMO_MS - 170, dx < 0 ? "A" : dx > 0 ? "D" : dy < 0 ? "W" : "S");
}

/**
 * Aeolus: steer for the next gate's golden gust, aiming a little ahead of where
 * the ship's drift will carry it; full sail in open water, reefed (Space let
 * go) under a crosswind.
 */
function windDemo(s: WindState, mem: DemoMemory, apply: Apply) {
  if (mem.wait > 0) return;
  const gate = nextWindGate(s);
  const target = gate ? gate.center : 200;
  const err = target - (s.y + s.vy * 0.22);
  const dir = Math.abs(err) < 7 ? 0 : err < 0 ? -1 : 1;
  if (dir !== s.steer) { apply({ type: "steer", dir }, "steer", 90, dir < 0 ? "↑" : dir > 0 ? "↓" : null); return; }
  const shoved = s.winds.some(w => w.x < 155 + 140 && w.x + w.len > 155 - 60);
  const sail = !shoved || asked(mem, "sail");
  if (sail !== s.sail) apply({ type: "sail", held: sail }, "sail", 160, "Space");
}

/** How deep a point sits inside a timber, in tiles from its nearer end (negative: in the water). */
function depth(s: RaftState, x: number, row: number, futureMs = 0) {
  if (row === 0 || row === 8) return 9;
  const r = s.rows[row - 1], phase = ((x - r.offset - r.speed * futureMs / 1000) % 5.5 + 5.5) % 5.5;
  return Math.min(phase - 0.12, r.width - 0.12 - phase);
}
/** Calypso: hop forward onto a broad stretch of timber, step along it near its end or under a warned strike. */
function raftDemo(s: RaftState, mem: DemoMemory, apply: Apply) {
  if (mem.wait > 0 || s.moveClock > 0) return;
  const struck = !!s.lightning && s.lightning.row === s.row && Math.abs(s.x - s.lightning.x) < 1.2;
  // Asked to show a step along the timber: before hopping on, where the timber is broad on that side.
  if (s.row > 0 && asked(mem, "side")) {
    const lit = (dx: number) => !!s.lightning && s.lightning.row === s.row && Math.abs(s.x + dx - s.lightning.x) < 1.2;
    const side = [-1, 1].filter(dx => s.x + dx > 0.4 && s.x + dx < 6.6 && depth(s, s.x + dx, s.row, 500) > 0.8 && !lit(dx)).sort((a, b) => depth(s, s.x + b, s.row, 500) - depth(s, s.x + a, s.row, 500))[0];
    if (side !== undefined) { apply({ type: "move", dx: side, dy: 0 }, "side", 260, side < 0 ? "A" : "D"); return; }
  }
  if (depth(s, s.x, s.row + 1, 250) > 0.55 && !(s.lightning && s.lightning.row === s.row + 1 && Math.abs(s.x - s.lightning.x) < 1.2)) { apply({ type: "move", dx: 0, dy: -1 }, "hop", 260, "W"); return; }
  if (s.row === 0) return;
  const here = depth(s, s.x, s.row, 400);
  if (struck || here < 0.4) {
    const side = [-1, 1].filter(dx => s.x + dx > 0.4 && s.x + dx < 6.6 && depth(s, s.x + dx, s.row, 250) > 0.55)[0];
    if (side !== undefined) apply({ type: "move", dx: side, dy: 0 }, "side", 260, side < 0 ? "A" : "D");
    else if (depth(s, s.x, s.row - 1, 250) > 0.55) apply({ type: "move", dx: 0, dy: 1 }, "back", 260, "S");
  }
}

/** Circe: choose the best place for the potion in hand, then turn it, slide it there and drop it, one press at a time. */
function circeDemo(s: PotionState, mem: DemoMemory, apply: Apply) {
  if (mem.wait > 0 || s.done) return;
  const key = s.piece.join(",");
  if (!mem.plan || mem.plan.piece !== key) {
    const best = potionChoice(s.board, s.piece, s.next, false);
    mem.plan = { turns: best.rotation, column: best.column, piece: key };
  }
  const plan = mem.plan;
  if (plan.turns > 0) { plan.turns--; plan.piece = rotatePiece(s.piece).join(","); apply({ type: "rotate" }, "rotate", 260, "W"); return; }
  if (s.column !== plan.column) { apply({ type: "column", direction: Math.sign(plan.column - s.column) }, "column", 220, plan.column < s.column ? "A" : "D"); return; }
  apply({ type: "drop" }, "drop", 650, "Space");
  mem.plan = undefined;
}

/** The Sirens: strike each note's string as it reaches the golden line. */
function songDemo(s: SongState, mem: DemoMemory, apply: Apply) {
  const struck = (mem.struck ??= []);
  for (const note of s.chart) {
    if (note.result || struck.includes(note.id)) continue;
    // Struck at the note's own time (the engine accepts a press stamped up to a quarter-second back), so a slow frame never costs a note.
    if (s.clock >= note.at - 20 && s.clock - note.at < 200) {
      struck.push(note.id);
      if (struck.length > 64) struck.splice(0, struck.length - 64);
      apply({ type: "note", lane: note.lane, at: note.at }, `string-${note.lane}`, 0, "ASDF"[note.lane]);
    }
  }
}

/** Scylla: raise the shield in the lane of the next warned strike; row whenever nothing is warned. */
function straitDemo(s: StraitState, mem: DemoMemory, apply: Apply) {
  const warned = s.attacks.filter(a => !a.result && a.warnAt <= s.clock).sort((a, b) => a.hitAt - b.hitAt)[0];
  if (warned) {
    if (s.rowing) { apply({ type: "row", held: false }, "guard", 0); return; }
    if (s.guard !== warned.lane && mem.wait <= 0) apply({ type: "guard", lane: warned.lane }, "guard", 140, warned.lane < s.guard ? "W" : "S");
  } else if (!s.rowing && mem.wait <= 0) apply({ type: "row", held: true }, "row", 200, "Space");
}

/** Ithaca: ease the sight into the draught, draw to full, hold a breath, let go. */
function bowDemo(s: BowState, mem: DemoMemory, apply: Apply, dt: number) {
  if (s.phase !== "player") { mem.aimAt = undefined; mem.held = 0; return; }
  const target = (mem.aimAt ??= (() => { const a = bestAim(s.wind, s.blocked, s.difficulty); return { aim: a.aim, elevation: a.elevation }; })());
  const off = Math.hypot(target.aim - s.aim.aim, target.elevation - s.aim.elevation);
  if (!s.drawing && off > 0.05) {
    // About a second to settle the sight, as a hand would.
    const k = Math.min(1, dt / 260);
    apply({ type: "sight", aim: s.aim.aim + (target.aim - s.aim.aim) * k, elevation: s.aim.elevation + (target.elevation - s.aim.elevation) * k }, "aim", 0, "Mouse");
    return;
  }
  if (!s.drawing) { if (mem.wait <= 0) apply({ type: "draw", held: true }, "draw", 0, "Hold Space"); return; }
  if (s.draw >= 1) {
    mem.held = (mem.held ?? 0) + dt;
    if (mem.held > 350) { apply({ type: "draw", held: false }, "loose", 600, "Release"); mem.held = 0; mem.aimAt = undefined; }
  }
}
