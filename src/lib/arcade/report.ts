// The round report on the results screen: how the round was won or lost, in
// the engine's own numbers, and where the rival's rules took part. It only
// arranges what the round already recorded.

import { medalFor, type TrialId } from "./arcade.ts";
import { gameSummary, isAdventure, isBow, isCave, isSong, type GameState } from "./arcade-runtime.ts";
import type { CommentaryLine, MomentKind, RoundEvent } from "./commentary.ts";
import { meanReaction } from "../ai/player-model.ts";
import { laneName } from "../ai/cyclops.ts";
import { HAZARD_WORDS, type HazardKind } from "../ai/polyphemus.ts";
import { NOTE_NAMES } from "../ai/sirens.ts";
import { FIGURES, ITEMS } from "../lore/names.ts";

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;

/** The game's own measurements of a round, shown on the results screen. */
export function measuredFacts(s: GameState): Record<string, string | number> | null {
  if (isCave(s)) {
    const facts: Record<string, string | number> = {
      "time in each lane": [0, 1, 2].map(lane => `${laneName(lane)} ${seconds(s.laneMs[lane])}`).join(", "),
      "boulders thrown": s.ai.stats.attacks,
      "boulders that hit": s.ai.stats.attacksLanded,
      "hits taken": s.hits,
      [`${ITEMS.healers} saved`]: s.sheepSaved,
    };
    const reaction = meanReaction(s.model);
    if (reaction !== null) facts["mean reaction"] = `${Math.round(reaction)} ms`;
    for (const kind of ["jump", "slide", "lane"] as HazardKind[]) {
      const { met, failed } = s.hazards[kind];
      if (met > 0) facts[HAZARD_WORDS[kind]] = `${failed} of ${met} failed`;
    }
    return facts;
  }
  if (isBow(s)) {
    return {
      "your arrows": s.shots.join(", ") || "none",
      "his arrows": s.rivalShots.join(", ") || "none",
      "your total": s.score,
      "his total": s.rivalScore,
      "block shots that cost you": `${s.ai.stats.attacksLanded} of ${s.ai.stats.attacks}`,
    };
  }
  if (isSong(s)) {
    const struck = s.perfects + s.goods;
    return {
      "notes struck": `${struck} of ${struck + s.misses}`,
      "perfect strikes": s.perfects,
      "best combo": s.bestCombo,
      "verses without a miss": `${s.successes} of ${s.sections}`,
      "notes missed": s.misses,
      "missed by lane": NOTE_NAMES.map((name, lane) => `${name} ${s.laneMisses[lane]}`).join(", "),
      [`${ITEMS.lure.toLowerCase()} at the end`]: `${Math.min(100, Math.round(s.temptation))}%`,
    };
  }
  return null;
}

/** Everything a round recorded for its report: what happened, and what was said about it. */
export type RoundLog = { events: RoundEvent[]; lines: CommentaryLine[] };
export const emptyLog = (): RoundLog => ({ events: [], lines: [] });
/** How many events and lines a round keeps. A long duel produces hundreds; the report needs the story. */
export const LOG_LIMIT = { events: 60, lines: 30 };

/** Adds an event, dropping the least important when the log is full so wins, losses and hits survive. */
export function logEvent(log: RoundLog, event: RoundEvent): RoundLog {
  const events = [...log.events, event];
  if (events.length > LOG_LIMIT.events) {
    const weakest = events.findIndex(e => e.kind === "score" || e.kind === "streak" || e.kind === "progress");
    events.splice(weakest >= 0 ? weakest : 0, 1);
  }
  return { ...log, events };
}
export const logLine = (log: RoundLog, line: CommentaryLine): RoundLog => ({ ...log, lines: [...log.lines, line].slice(-LOG_LIMIT.lines) });

export type StatRow = { label: string; value: string };

export const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const of = (n: number, total: number) => `${n} of ${total}`;
const row = (label: string, value: string | number): StatRow => ({ label, value: String(value) });

/** The numbers that decided this round, encounter by encounter. */
export function roundStats(s: GameState): StatRow[] {
  const rows: StatRow[] = [];
  if (isCave(s)) {
    rows.push(row("Way to daylight", `${Math.round(Math.min(1, s.elapsed / Math.max(1, s.duration)) * 100)}%`), row("Distance run", `${Math.round(s.distance)} m`), row("Precise escapes", s.precision));
  } else if (isAdventure(s)) {
    if (s.id === "lotus") rows.push(row("Sailors rescued", of(s.rescued, s.practice ? 1 : 3)), row(`${ITEMS.relics.replace(/^./, c => c.toUpperCase())} found`, of(s.relicsFound, 3)), row("Times caught", s.hits));
    if (s.id === "aeolus") rows.push(row("Perfect gates", s.perfectPasses), row("Golden gusts caught", s.blessings), row("Hull damage", s.hits));
    if (s.id === "calypso") rows.push(row("Shores reached", s.progress), row("Driftwood gathered", s.wood), row("Falls and strikes", s.hits));
    if (s.id === "cyclops") rows.push(row("Precise escapes", s.precision), row("Hits taken", s.hits));
  } else if (s.id === "circe") {
    rows.push(row("Your brew", s.score), row(`${FIGURES.alchemist}'s brew`, s.rivalScore), row("Best chain", s.chains), row("Potions matched", s.successes));
  } else if (s.id === "scylla") {
    rows.push(row("Tendrils deflected", s.successes), row("Hull strikes", of(s.hits, 5)));
  }
  const facts = measuredFacts(s);
  if (facts) for (const [label, value] of Object.entries(facts)) rows.push(row(label.replace(/^./, c => c.toUpperCase()), value));
  if (isBow(s)) rows.push(row("Perfect arrows", s.shots.filter(n => n >= 12).length));
  rows.push(row("Best streak", s.bestCombo), row("Time", clock(s.elapsed)));
  return rows;
}

/** How the medal was decided, in the words the player can check against the stats. */
export function medalRule(s: GameState): string {
  const summary = gameSummary(s), slips = summary.hits + summary.misses;
  if (s.practice) return "Practice rounds earn no medal.";
  if (!s.won) return "A medal needs a win.";
  const medal = medalFor(summary);
  return `${slips} slip${slips === 1 ? "" : "s"} (${summary.hits} hit${summary.hits === 1 ? "" : "s"}, ${summary.misses} miss${summary.misses === 1 ? "" : "es"}): gold needs none, silver two or fewer, so ${medal}.`;
}

/** One sentence of the round's facts. */
export function roundHighlights(s: GameState): string {
  const stats = roundStats(s).filter(r => r.label !== "Time" && r.label !== "Best streak").slice(0, 4);
  const said = stats.map(r => `${r.label.toLowerCase()} ${r.value}`).join("; ");
  return `${s.won ? "Won" : "Lost"} in ${clock(s.elapsed)}. ${said}.`.slice(0, 200);
}

export type TimelineEntry = { at: number; kind: MomentKind; detail: string; line?: CommentaryLine };

/**
 * The round's story in order: each event, with the line said about it when
 * there was one. A line is matched to the event it was written for (same
 * moment and game time); the opening line, which has no event, leads.
 */
export function timeline(log: RoundLog): TimelineEntry[] {
  const lines = [...log.lines];
  const take = (e: RoundEvent) => {
    const i = lines.findIndex(l => l.moment === e.kind && l.at !== undefined && Math.abs(l.at - e.at) < 50);
    return i >= 0 ? lines.splice(i, 1)[0] : undefined;
  };
  const entries: TimelineEntry[] = log.events.map(e => ({ ...e, line: take(e) }));
  for (const l of lines) entries.push({ at: l.at ?? 0, kind: l.moment, detail: l.detail ?? "", line: l });
  return entries.sort((a, b) => a.at - b.at);
}

/** The rival's in-play choices, for the encounters whose rules weigh a menu of moves. */
export function rivalChoices(s: GameState): number {
  return isBow(s) || isSong(s) || isCave(s) ? s.ai.decisions.filter(d => d.chooser).length : 0;
}
