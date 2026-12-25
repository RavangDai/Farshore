// A steady player for the Glass Conservatory: the "How to play" film's hands,
// and the tests' (they play whole rounds with it, on every difficulty).
//
// It plays by the briefing's own rules. It sneaks unless she is far away,
// keeps a bench or a hedge between them, stands still behind cover when
// lightning is announced, runs and hides when her lamp turns red, and waits in
// the fern until she has gone.

import { COLS, FERNS, PLAN, ROWS, RULES, cellX, cellZ, errandOf, promptOf, route, sightline, type GlasshouseAction, type GlasshouseState, type Spot } from "../encounters/glasshouse.ts";

export type SneakMemory = {
  path: Spot[];
  repath: number;
  /** The fern being run to, or -1. */
  fern: number;
  /** ms spent waiting where it stands. */
  waited: number;
  /** What the last step was for, for the film's captions. */
  doing: "errand" | "hide" | "wait" | "flee";
  /** ms until the action button may be pressed again. */
  press: number;
};
export const newSneakMemory = (): SneakMemory => ({ path: [], repath: 0, fern: -1, waited: 0, doing: "errand", press: 0 });

const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const OPEN: Spot[] = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (PLAN[r][c] === ".") OPEN.push({ x: cellX(c), z: cellZ(r) });

/** Whether she would see someone sneaking at `p`, allowing a margin on her reach and her view. */
function watched(s: GlasshouseState, p: Spot, margin = 1.5) {
  const h = s.her, d = far(h, p);
  if (d > 14 + margin) return false;
  const off = Math.abs(Math.atan2(Math.sin(Math.atan2(p.x - h.x, p.z - h.z) - h.face), Math.cos(Math.atan2(p.x - h.x, p.z - h.z) - h.face)));
  return (off < RULES.view + 0.2 || d < 2) && sightline(h, p, true);
}

/** Square by square, what it costs to walk near her or through her lamp. */
const danger = (s: GlasshouseState) => (x: number, z: number) => {
  const p = { x, z }, d = far(s.her, p);
  return (d < 7 ? (7 - d) * 1.6 : 0) + (d < 12 && watched(s, p) ? 5 : 0);
};

function bestFern(s: GlasshouseState) {
  let best = -1, score = -Infinity;
  FERNS.forEach((f, i) => {
    const mine = far(s.hero, f), hers = far(s.her, f);
    if (mine > 15) return;
    const v = hers * 0.8 - mine * 1.2 + (sightline(s.her, f, false) ? 0 : 2);
    if (v > score) { score = v; best = i; }
  });
  return best;
}

/** What the player does now: a held direction, and sometimes the action button. `showRun`: the film is teaching the run, so it runs for a fern with nobody after it. */
export function sneak(s: GlasshouseState, mem: SneakMemory, dt: number, showRun = false): GlasshouseAction[] {
  const still: GlasshouseAction = { type: "walk", x: 0, z: 0, run: false };
  if (s.done || s.phase !== "play") { mem.path = []; mem.fern = -1; return [still]; }
  const h = s.her, d = far(h, s.hero), hunted = h.mode === "hunt" || showRun && s.hidden < 0, stirred = h.mode !== "rounds";
  mem.press = Math.max(0, mem.press - dt);
  mem.repath -= dt;
  const use = (): GlasshouseAction[] => { if (mem.press > 0) return [still]; mem.press = 500; return [still, { type: "use" }]; };
  const go = (target: Spot, run: boolean, cost = true): GlasshouseAction[] => {
    if (mem.repath <= 0 || !mem.path.length) { mem.repath = 260; mem.path = route(s.hero, target, cost ? danger(s) : undefined); }
    while (mem.path.length > 1 && far(s.hero, mem.path[0]) < 0.45) mem.path.shift();
    const p = mem.path[0] ?? target, l = far(s.hero, p) || 1;
    return [{ type: "walk", x: (p.x - s.hero.x) / l, z: (p.z - s.hero.z) / l, run }];
  };

  if (s.hidden >= 0) {
    mem.doing = "hide";
    mem.waited += dt;
    if (s.exposed || !stirred && s.storm.phase !== "warning" && (d > 6.5 || mem.waited > 9000 && d > 4 && !watched(s, s.hero, 3))) { mem.waited = 0; mem.fern = -1; mem.path = []; mem.repath = 0; return s.rested ? go(errandOf(s), false) : [still]; }
    return [still];
  }
  if (hunted) {
    mem.doing = "flee";
    const out = errandOf(s);
    if (out.kind === "door" && far(s.hero, out) < far(h, out) * 1.15) return go(out, true, far(s.hero, out) > 3);
    if (mem.fern < 0) { mem.fern = bestFern(s); mem.path = []; }
    const f = FERNS[mem.fern];
    if (f && far(s.hero, f) < RULES.hideReach) {
      if (h.lost > 750 || h.mode !== "hunt") return use();
      // She is still watching: on to another.
      mem.fern = FERNS.map((p, i) => ({ i, v: far(h, p) - far(s.hero, p) * 0.7 })).filter(p => p.i !== mem.fern).sort((a, b) => b.v - a.v)[0].i;
      mem.path = [];
    }
    return go(f ?? errandOf(s), true);
  }
  const prompt = promptOf(s), errand = errandOf(s);
  if (stirred && d < 13) {
    mem.doing = "hide";
    if (mem.fern < 0) { mem.fern = bestFern(s); mem.path = []; }
    const f = FERNS[mem.fern];
    if (f && far(s.hero, f) < RULES.hideReach) return h.lost > 300 ? use() : go(f, false);
    if (f) return go(f, d > 9 && far(s.hero, f) > 4);
  }
  mem.fern = -1;
  if (s.work) return [still];
  if (s.storm.phase !== "calm" && d < RULES.flashReach + 1) {
    mem.doing = "wait";
    if (!sightline(h, s.hero, true)) return [still];
    const cover = OPEN.filter(p => far(p, s.hero) < 5 && !sightline(h, p, true)).sort((a, b) => far(a, s.hero) - far(b, s.hero))[0];
    if (cover) { mem.repath = 0; return go(cover, false); }
  }
  if (prompt && (prompt.kind === "take" || prompt.kind === "free") && !(prompt.kind === "free" && d < 7 && s.elapsed % 20000 < 15000)) return use();
  // Let her pass rather than walk into her lamp.
  if (d < 11 && watched(s, s.hero, 2)) {
    mem.doing = "wait";
    const cover = OPEN.filter(p => far(p, s.hero) < 6 && !watched(s, p, 2) && far(p, h) > 3).sort((a, b) => far(a, s.hero) - far(b, s.hero))[0];
    if (cover) { mem.repath = 0; return go(cover, false); }
  }
  mem.doing = "errand";
  return go(errand, d > 16 && errand.kind !== "door" || errand.kind === "door" && d > 9);
}
