import type { GameState } from "./arcade-runtime.ts";
import type { Speaker } from "./rivals.ts";
import { FIGURES, HERO, ITEMS, RIVAL } from "../lore/names.ts";

const K = HERO.first;

// Round moments: what just happened in a round, in the engine's own words.
// The sound director and the results screen's timeline read them; no model is
// asked anything. A "line" is a written line the game itself says (the rival's
// quote over the title card), logged with the moment it belongs to.
export const momentKinds = ["start", "score", "streak", "hit", "miss", "danger", "progress", "rival", "win", "loss"] as const;
export type MomentKind = (typeof momentKinds)[number];
export type Moment = { kind: MomentKind; speaker: Speaker; priority: number; detail?: string };
export type CommentaryLine = {
  id: number;
  speaker: Speaker;
  text: string;
  moment: MomentKind;
  /** Game time of the moment the line is about, in ms. */
  at?: number;
  /** What happened. */
  detail?: string;
};
/** One thing that happened in a round, kept for the results screen whether or not a line was said about it. */
export type RoundEvent = { at: number; kind: MomentKind; detail: string };

const speakerFor: Record<MomentKind, Speaker> = {
  start: "bard", score: "bard", streak: "bard", hit: "rival", miss: "rival",
  danger: "rival", progress: "bard", rival: "rival", win: "bard", loss: "rival",
};
const priorityFor: Record<MomentKind, number> = {
  start: 3, score: 1, streak: 1, hit: 2, miss: 2, danger: 2, progress: 2, rival: 2, win: 3, loss: 3,
};
const tidy = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 200);
export const moment = (kind: MomentKind, detail?: string): Moment => ({ kind, speaker: speakerFor[kind], priority: priorityFor[kind], ...(detail && tidy(detail) ? { detail: tidy(detail) } : {}) });

/** 0..1 progress through the encounter, from whichever measure the engine keeps. */
export function progressOf(s: GameState): number {
  const value =
    "rescued" in s
      ? (s as { rescued: number }).rescued / 3
      : "duration" in s && typeof s.duration === "number" && s.duration > 0
        ? s.elapsed / s.duration
        : 0;
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

// Reads one field the engine keeps, whichever encounter it belongs to.
const field = (s: GameState, key: string): unknown => (s as unknown as Record<string, unknown>)[key];
const num = (s: GameState, key: string): number => {
  const v = field(s, key);
  return typeof v === "number" ? v : Array.isArray(v) ? v.length : 0;
};
const str = (s: GameState, key: string): string => {
  const v = field(s, key);
  return typeof v === "string" ? v : "";
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ZONES: Record<string, string> = { cave: "the narrow passage", collapse: "the collapsing hall", daylight: "the run to daylight" };

/**
 * The most important thing that changed between two commits, if anything did,
 * with what happened in the engine's own words. A loss of life or a finish
 * comes first, then each encounter's own events, then the shared counters.
 */
export function detectMoment(prev: GameState, next: GameState): Moment | null {
  const said = str(next, "feedback") !== str(prev, "feedback") ? str(next, "feedback") : "";
  if (next.done && !prev.done) return moment(next.won ? "win" : "loss", next.feedback);
  if (next.hits > prev.hits) return moment("hit", said || `${K} is struck: ${plural(next.hits, "hit")} taken.`);

  if (next.id === "bow") {
    const mine = num(next, "shots"), his = num(next, "rivalShots");
    const score = `${K} ${next.score}, ${RIVAL.first} ${next.rivalScore}.`;
    if (mine > num(prev, "shots")) {
      const rings = (field(next, "shots") as number[])[mine - 1];
      const detail = `${K}'s arrow ${mine} threads ${rings} of 12 rings. ${score}`;
      // The narrator sings any honest arrow; the rival only gets to sneer at a poor one.
      return moment(rings >= 12 ? "streak" : rings >= 5 ? "score" : "miss", detail);
    }
    if (his > num(prev, "rivalShots")) return moment("rival", `${next.rivalLine} ${score}`);
  }
  if (next.id === "circe" && num(next, "freed") > num(prev, "freed")) return moment("progress", `The glass breaks: ${num(next, "freed")} of 3 crewmates free.`);
  if (next.misses > prev.misses && next.id === "circe") return moment("danger", `${FIGURES.alchemist} sees ${K}. Her lamp burns red.`);
  if (next.misses > prev.misses) return moment("miss", said || `A miss: ${plural(next.misses, "miss")} so far.`);
  if ("cyclops" in next && "cyclops" in prev) {
    const gap = (s: GameState) => (s as unknown as { cyclops: { gap: number } }).cyclops.gap;
    if (gap(next) < 26 && gap(prev) >= 26) return moment("danger", `${FIGURES.giant} closes in: the chase gap is down to ${Math.round(gap(next))} m.`);
  }

  // Each encounter's own milestones.
  if (num(next, "rescued") > num(prev, "rescued")) return moment("progress", said || `${num(next, "rescued")} of 3 sailors are safe aboard.`);
  if (next.id === "lotus" && field(next, "carrying") === true && field(prev, "carrying") !== true) return moment("score", `${K} wakes a sleeping sailor and leads him toward the ship.`);
  if (num(next, "relicsFound") > num(prev, "relicsFound")) return moment("score", said || `${ITEMS.relic} ${num(next, "relicsFound")} of 3 recovered.`);
  if (num(next, "sheepSaved") > num(prev, "sheepSaved")) return moment("score", said || `A ${ITEMS.healer} falls in beside ${K}: one life restored.`);
  if (str(next, "zone") && str(prev, "zone") && str(next, "zone") !== str(prev, "zone")) return moment("progress", `The run enters ${ZONES[str(next, "zone")] ?? str(next, "zone")}.`);
  if (next.id === "cyclops" && num(next, "precision") > num(prev, "precision")) return moment("score", said || "A precise escape.");
  if (next.id === "aeolus" && num(next, "perfectPasses") > num(prev, "perfectPasses")) return moment("score", said || "A perfect passage between the beacons.");
  if (next.id === "calypso" && num(next, "progress") > num(prev, "progress")) return moment("progress", `${said || "A safe shore."} ${plural(num(next, "progress"), "shore")} reached.`);
  if (next.id === "calypso" && num(next, "wood") > num(prev, "wood")) return moment("score", said || "Driftwood secured.");
  if (next.id === "sirens" && next.successes > prev.successes) return moment("score", `A verse struck without a miss. ${ITEMS.lure} ${Math.round(num(next, "temptation"))}%.`);
  if (next.id === "circe" && field(next, "carrying") === true && field(prev, "carrying") !== true) return moment("score", `${K} steals a sprig of ${ITEMS.ward}.`);
  if (next.id === "scylla" && next.successes > prev.successes && /perfect/i.test(said)) return moment("score", said);

  if (next.combo > prev.combo && next.combo >= 3 && next.combo % 3 === 0) return moment("streak", `${plural(next.combo, "success")} in a row.`);
  const before = progressOf(prev), after = progressOf(next);
  const mark = [0.25, 0.5, 0.75].find(m => before < m && after >= m);
  if (mark) return moment("progress", `${Math.round(mark * 100)}% of the way through.`);
  if (next.score - prev.score >= 100) {
    const gain = Math.round(next.score - prev.score), total = Math.round(next.score);
    return moment("score", said || (next.id === "cyclops" ? `${K} slips past a hazard untouched: ${total} points now.` : `${K} gains ${gain} points: ${total} in all.`));
  }
  return null;
}

