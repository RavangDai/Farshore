// The demonstrations behind the Rescue Race's and the Lotus Hunt's narrated
// "How to play" (tutorial.ts EXHIBITION_TUTORIAL). Both play the real engines
// against the real rival route search, which the round asks as it always does;
// these supply only the human side, one key at a time, so the film can press
// each key on screen. Pure TypeScript, testable with `--experimental-strip-types`.
//
// The race: the garden demonstration (demo-bots.ts) walks your board.
// The hunt: a steady hunter steps toward Odysseus by the shortest way a
// hunter may take, takes over the nearer hunter now and then (Tab), and
// raises the third hunter when the narration asks (Space).

import { TICK_MS } from "../ai/lotus-agent.ts";
import { canStepTo, possess, toggleThird, type LotusHunt } from "../encounters/lotus-hunt.ts";
import type { LotusRace } from "../encounters/lotus-race.ts";
import type { Point } from "../encounters/odyssey-games.ts";
import { lotusDemoMove, type DemoMemory } from "./demo-bots.ts";

export type DemoKey = { control: string; key: string };
export type RaceDemoStep = { move: { dx: number; dy: number } | null; press: DemoKey | null };
export type HuntDemoStep = RaceDemoStep;

/** A race demonstration rests (and begins again) once it has shown the rescue: two sailors home, or the race over. */
export const raceDemoDone = (r: LotusRace) => !!r.result || (r.human.rescued >= 2 && !r.human.carrying);
/** A hunt demonstration rests once the hunt is over, or after this long. */
export const HUNT_DEMO_MS = 40000;
export const huntDemoDone = (h: LotusHunt) => !!h.result || h.tick * TICK_MS > HUNT_DEMO_MS;

/** The race: your board's next step, if the demonstration takes one this tick. */
export function raceDemoStep(r: LotusRace, mem: DemoMemory): RaceDemoStep {
  const m = r.human.done ? null : lotusDemoMove(r.human, mem, TICK_MS);
  return m ? { move: { dx: m.dx, dy: m.dy }, press: { control: "move", key: m.key } } : { move: null, press: null };
}

const STEPS: [number, number, string][] = [[0, -1, "W"], [-1, 0, "A"], [0, 1, "S"], [1, 0, "D"]];
/** How long the demonstration leaves between its hunter's steps, on top of the hunter's own step time: a held key's pace. */
const HUNTER_PAUSE = 70;
/** It takes over the nearer hunter by itself at most this often, so each swap can be seen. */
const SWAP_EVERY = 6000;
/** A swap is worth it when the other hunter is this many steps nearer Odysseus. */
const SWAP_GAIN = 3;

/**
 * Steps from Odysseus to every tile a hunter may stand on (the lantern light
 * around the ship is closed to hunters), by breadth-first search. -1: out of
 * reach. When he stands in the light, the search starts from him anyway, so
 * the hunters still close on its edge.
 */
export function hunterDistances(h: LotusHunt): Int16Array {
  const maze = h.layout.maze, w = maze[0].length, cells = w * maze.length;
  const d = new Int16Array(cells).fill(-1), queue = new Int32Array(cells);
  const from = h.board.player, start = from.y * w + from.x;
  let head = 0, tail = 0;
  d[start] = 0; queue[tail++] = start;
  while (head < tail) {
    const c = queue[head++], x = c % w, y = (c - x) / w;
    for (const [dx, dy] of STEPS) {
      const p = { x: x + dx, y: y + dy }, i = p.y * w + p.x;
      if (p.x < 0 || p.y < 0 || p.x >= w || p.y >= maze.length || d[i] >= 0) continue;
      // Through the light only from his own tile: a hunter cannot cross it.
      if (!canStepTo(h, p) && !(c === start && maze[p.y]?.[p.x] === ".")) continue;
      d[i] = d[c] + 1;
      queue[tail++] = i;
    }
  }
  return d;
}

const at = (d: Int16Array, h: LotusHunt, p: Point) => {
  const w = h.layout.maze[0].length, v = d[p.y * w + p.x];
  return v === undefined || v < 0 ? Infinity : v;
};

/**
 * One tick of the hunt demonstration, applied to the hunt in place where it
 * swaps or summons; the step it returns is for `huntTick`. It counts its own
 * time in ticks.
 */
export function huntDemoStep(h: LotusHunt, mem: DemoMemory & { swapIn?: number }): HuntDemoStep {
  mem.wait = Math.max(0, mem.wait - TICK_MS);
  mem.swapIn = Math.max(0, (mem.swapIn ?? SWAP_EVERY / 2) - TICK_MS);
  if (mem.want) mem.wantIn = (mem.wantIn ?? 0) - TICK_MS;
  const asked = (control: string) => mem.want === control && (mem.wantIn ?? 0) <= 0;
  const shown = (control: string) => { if (mem.want === control) mem.want = null; };
  if (h.result || h.board.done || mem.wait > 0) return { move: null, press: null };

  // Space: the third hunter rises when the narration asks for it.
  if (asked("third") && h.third.phase === "away") {
    toggleThird(h);
    // No room to rise (it needs a tile well away from him): it tries again next tick.
    if ((h.third.phase as string) === "arriving") { shown("third"); mem.wait = 320; return { move: null, press: { control: "third", key: "Space" } }; }
  }

  const d = hunterDistances(h), hunters = h.board.guardians;
  const near = hunters.map(g => at(d, h, g));
  // Tab: over to the hunter nearer Odysseus, when it is clearly nearer, or when the narration asks.
  const others = hunters.map((_, i) => i).filter(i => i !== h.possessed).sort((a, b) => near[a] - near[b]);
  const swapTo = others[0];
  if (swapTo !== undefined && ((mem.swapIn === 0 && near[swapTo] + SWAP_GAIN <= near[h.possessed]) || asked("swap"))) {
    possess(h, swapTo);
    shown("swap");
    mem.swapIn = SWAP_EVERY;
    mem.wait = 360;
    return { move: null, press: { control: "swap", key: "Tab" } };
  }

  // The arrows: one step nearer him, by the hunters' own ways.
  const me = hunters[h.possessed];
  if (!me || h.stepClock > 0) return { move: null, press: null };
  let best: [number, number, string] | null = null, bestD = at(d, h, me);
  for (const step of STEPS) {
    const p = { x: me.x + step[0], y: me.y + step[1] };
    if (!canStepTo(h, p)) continue;
    const v = at(d, h, p);
    if (v < bestD) { bestD = v; best = step; }
  }
  if (!best) return { move: null, press: null };
  shown("chase");
  mem.wait = HUNTER_PAUSE;
  return { move: { dx: best[0], dy: best[1] }, press: { control: "chase", key: best[2] } };
}
