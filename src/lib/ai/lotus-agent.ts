import { lotusMoveInPlace, mazePath, type LotusState, type Point } from "../encounters/odyssey-games.ts";
import { LOTUS_HEIGHT, LOTUS_WIDTH, pathDistances } from "../encounters/lotus-layouts.ts";

/**
 * The rival captain in the garden (the Rescue Race and the Warden Hunt): what
 * he can do and how he chooses, by route search alone. `carefulAction` takes
 * the shortest path that avoids every guardian and the tiles beside them;
 * `rivalAction` adds a fair coin between equally safe steps so no two hunts
 * replay the same; `astarAction` is the plain baseline that ignores the
 * guardians.
 *
 * Time runs in fixed 10 ms ticks. The captain can step once every 170 ms
 * (MOVE_TICKS), so he chooses one action per movement opportunity: up, down,
 * left, right, or wait. A wait, or a step into a hedge, spends that
 * opportunity, exactly as a held key against a hedge would.
 */

export const TICK_MS = 10;
export const MOVE_TICKS = 17;
export const ACTIONS = ["UP", "DOWN", "LEFT", "RIGHT", "WAIT"] as const;
export type AgentAction = 0 | 1 | 2 | 3 | 4;
export const ACTION_DELTAS: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]];
export const WAIT: AgentAction = 4;

export const cell = (p: Point) => p.y * LOTUS_WIDTH + p.x;
const open = (maze: string[], p: Point) => maze[p.y]?.[p.x] === ".";

/** Tiles a guardian stands on or beside. Empty while wakeroot protects the rescuer. */
function guarded(s: LotusState): Set<number> {
  const tiles = new Set<number>();
  if (s.protection > 0) return tiles;
  for (const g of s.guardians) for (const [dx, dy] of [[0, 0], ...ACTION_DELTAS.slice(0, 4)]) tiles.add(cell({ x: g.x + dx, y: g.y + dy }));
  return tiles;
}

/**
 * Path distances to the current goal (the ship while escorting, otherwise the
 * nearest waiting sailor) through the garden with every guarded tile treated
 * as a hedge, except the one the rescuer stands on. -1 where no safe route exists.
 */
export function safeDistances(s: LotusState): Int16Array {
  const watched = guarded(s), here = cell(s.player), maze = s.layout.maze;
  const passable = (p: Point) => open(maze, p) && (!watched.has(cell(p)) || cell(p) === here);
  const dist = new Int16Array(LOTUS_WIDTH * LOTUS_HEIGHT).fill(-1);
  const goals = (s.carrying || !s.sailors.length ? [s.layout.ship] : s.sailors).filter(passable);
  const queue: Point[] = [];
  for (const g of goals) if (dist[cell(g)] < 0) { dist[cell(g)] = 0; queue.push(g); }
  for (let head = 0; head < queue.length; head++) {
    const p = queue[head];
    for (const [dx, dy] of ACTION_DELTAS.slice(0, 4)) {
      const q = { x: p.x + dx, y: p.y + dy };
      if (passable(q) && dist[cell(q)] < 0) { dist[cell(q)] = dist[cell(p)] + 1; queue.push(q); }
    }
  }
  return dist;
}

/**
 * A guardian-aware baseline: follow the safe route (see safeDistances); when
 * there is none, step to the open tile farthest from the guardians if that is
 * further than where the rescuer stands; otherwise fall back to plain A*.
 */
export function carefulAction(s: LotusState): AgentAction {
  const maze = s.layout.maze, safe = safeDistances(s), here = safe[cell(s.player)];
  const moves = ACTION_DELTAS.slice(0, 4).map(([dx, dy], a) => ({ a: a as AgentAction, p: { x: s.player.x + dx, y: s.player.y + dy } })).filter(m => open(maze, m.p));
  if (here > 0) {
    const next = moves.find(m => safe[cell(m.p)] === here - 1);
    if (next) return next.a;
  }
  if (here !== 0 && !s.protection && s.guardians.length) {
    const far = (p: Point) => Math.min(...s.guardians.map(g => Math.abs(g.x - p.x) + Math.abs(g.y - p.y)));
    const away = [...moves].sort((a, b) => far(b.p) - far(a.p))[0];
    if (away && far(away.p) > far(s.player)) return away.a;
  }
  return astarAction(s);
}

/**
 * The rival rescuer of the Lotus Hunt: carefulAction, with a tie between
 * equally safe steps broken at random, so a player cannot learn one fixed trap.
 * A clear best step is always taken. The rescue race keeps carefulAction as it
 * is, so both boards are judged by the same deterministic rival.
 */
export function rivalAction(s: LotusState, random: () => number = Math.random): AgentAction {
  const maze = s.layout.maze, safe = safeDistances(s), here = safe[cell(s.player)];
  if (here > 0) {
    const ties = ACTION_DELTAS.slice(0, 4).map(([dx, dy], a) => ({ a: a as AgentAction, p: { x: s.player.x + dx, y: s.player.y + dy } })).filter(m => open(maze, m.p) && safe[cell(m.p)] === here - 1);
    if (ties.length > 1) return ties[Math.min(ties.length - 1, Math.floor(random() * ties.length))].a;
  }
  return carefulAction(s);
}

/** One rival decision: step (or wait) now. Changes the state in place; returns whether he moved. */
export function applyAgentAction(s: LotusState, action: number): boolean {
  const [dx, dy] = ACTION_DELTAS[action] ?? [0, 0];
  return dx || dy ? lotusMoveInPlace(s, dx, dy) : false;
}

/**
 * The A* baseline: the shortest path to the nearest sailor, then home, using
 * the game's own A* (mazePath). It ignores the guardians entirely.
 */
export function astarAction(s: LotusState): AgentAction {
  const maze = s.layout.maze;
  const target = s.carrying || !s.sailors.length ? s.layout.ship : [...s.sailors].sort((a, b) => mazePath(s.player, a, maze).length - mazePath(s.player, b, maze).length)[0];
  const step = mazePath(s.player, target, maze)[0];
  if (!step) return WAIT;
  const dx = step.x - s.player.x, dy = step.y - s.player.y;
  return ACTION_DELTAS.findIndex(([x, y]) => x === dx && y === dy) as AgentAction;
}
