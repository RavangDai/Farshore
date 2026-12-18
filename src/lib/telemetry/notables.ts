// The structured player analysis: what the recorded rounds say about a player,
// trial by trial. Pure arithmetic over TrialAttempt records. A figure appears
// only when the rounds behind it measured it, and every evidence line is
// written here, by the game, from those figures.

import { difficultyNames, trials, type ArcadeSave, type TrialId } from "../arcade/arcade.ts";
import { TRIAL_COPY } from "../cinema/scenes.ts";
import type { TrialAttempt } from "./types.ts";

export const TRIAL_IDS: TrialId[] = trials.map(t => t.id);
export const trialName = (id: TrialId) => TRIAL_COPY[id].short.replace(/’/g, "'");

/** A recorded fact, in the game's own words. The Oracle may speak of it; the interface may show it. */
export type Evidence = {
  id: string;
  trial: TrialId | null;
  text: string;
  /** Words that tie a sentence to this fact, for choosing what VISION SOURCE shows. */
  cues: string[];
};

export type Change = { trial: TrialId; text: string; better: boolean };

export type TrialProfile = {
  trial: TrialId;
  name: string;
  /** Rounds the voyage save has counted (it counts every finished voyage round, watched or not). */
  attempts: number;
  cleared: "pending" | "cleared" | "assisted";
  /** Finished voyage rounds with a recording. Every figure below comes from these. */
  watched: number;
  wins: number;
  losses: number;
  abandoned: number;
  practice: number;
  /** Losses since the last win, newest first. */
  losingRun: number;
  averageSeconds: number | null;
  averageLossSeconds: number | null;
  bestSeconds: number | null;
  bestScore: number | null;
  lastOutcome: "won" | "lost" | null;
  lastSeconds: number | null;
  lastReason: string;
  lastAt: number;
  lastDifficulty: string;
  /** Averages of every metric the recordings share. */
  means: Record<string, number>;
  /** The most common cause of a setback, and how many of all setbacks it was. */
  cause: { name: string; count: number; of: number } | null;
  place: { name: string; count: number; of: number } | null;
  /** What ended the losses, most common first. */
  endings: { name: string; count: number }[];
  /** A habit of movement, when one lane, area or band clearly dominates. */
  habit: { name: string; share: number } | null;
};

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const rounded = (n: number | null, places = 0) => (n === null ? null : Math.round(n * 10 ** places) / 10 ** places);

/** Finished voyage rounds at one trial, oldest first. */
export const voyageRounds = (attempts: TrialAttempt[], trial: TrialId) =>
  attempts.filter(a => a.trial === trial && a.mode === "voyage" && (a.outcome === "won" || a.outcome === "lost")).sort((a, b) => a.at - b.at);

function tally(values: (string | undefined)[]) {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const HABITS: Partial<Record<TrialId, { label: string; metric: string; words: (name: string) => string }>> = {
  cyclops: { label: "favouriteLane", metric: "laneTop", words: n => `${n}-lane usage` },
  lotus: { label: "favouriteArea", metric: "areaTop", words: n => `time spent in ${n}` },
  circe: { label: "favouriteColumns", metric: "columnTop", words: n => `potions dropped in the ${n} columns` },
};
const LANE_METRIC: Record<string, string> = { left: "laneLeft", middle: "laneMiddle", right: "laneRight" };

/** The habit across rounds: the same lane or area weighted by time, not just the last round's. */
function habitOf(trial: TrialId, rounds: TrialAttempt[]): TrialProfile["habit"] {
  if (trial === "cyclops") {
    const withLanes = rounds.filter(a => a.metrics.laneLeft !== undefined), total = withLanes.reduce((n, a) => n + a.seconds, 0);
    if (!total) return null;
    const shares = Object.entries(LANE_METRIC).map(([name, key]) => ({ name, share: Math.round(withLanes.reduce((n, a) => n + a.metrics[key] * a.seconds, 0) / total) }));
    const best = shares.sort((a, b) => b.share - a.share)[0];
    return best && best.share >= 40 ? best : null;
  }
  if (trial === "aeolus" || trial === "scylla") {
    const keys = trial === "aeolus" ? { high: "flownHigh", middle: "flownMiddle", low: "flownLow" } : { high: "shieldHigh", middle: "shieldMiddle", low: "shieldLow" };
    const shares = Object.entries(keys).map(([name, key]) => ({ name, share: Math.round(mean(rounds.map(a => a.metrics[key]).filter(v => v !== undefined)) ?? 0) })).sort((a, b) => b.share - a.share);
    return shares[0].share >= 45 ? shares[0] : null;
  }
  const h = HABITS[trial];
  if (!h) return null;
  const top = tally(rounds.map(a => a.labels[h.label]))[0];
  if (!top) return null;
  const share = Math.round(mean(rounds.filter(a => a.labels[h.label] === top.name).map(a => a.metrics[h.metric]).filter(v => v !== undefined)) ?? 0);
  return share >= 40 ? { name: top.name, share } : null;
}

export function profileFor(trial: TrialId, save: ArcadeSave, all: TrialAttempt[]): TrialProfile {
  const rounds = voyageRounds(all, trial), record = save.records[trial];
  const wins = rounds.filter(a => a.outcome === "won"), losses = rounds.filter(a => a.outcome === "lost"), last = rounds.at(-1);
  let losingRun = 0;
  for (let i = rounds.length - 1; i >= 0 && rounds[i].outcome === "lost"; i--) losingRun++;
  const keys = new Set(rounds.flatMap(a => Object.keys(a.metrics)));
  const means: Record<string, number> = {};
  for (const key of keys) {
    const values = rounds.map(a => a.metrics[key]).filter((v): v is number => typeof v === "number");
    const m = rounded(mean(values), key === "axesPerArrow" ? 1 : 0);
    // A cause that one round never met is a real zero for that round, not a gap.
    if (m !== null) means[key] = key.startsWith("hit:") ? Math.round((values.reduce((a, b) => a + b, 0) / rounds.length) * 10) / 10 : m;
  }
  const setbacks = rounds.flatMap(a => a.setbacks), causes = tally(setbacks.map(x => x.cause)), places = tally(setbacks.map(x => x.where));
  const placed = setbacks.filter(x => x.where).length;
  return {
    trial, name: trialName(trial), attempts: record.attempts, cleared: record.cleared,
    watched: rounds.length, wins: wins.length, losses: losses.length,
    abandoned: all.filter(a => a.trial === trial && a.mode === "voyage" && a.outcome === "abandoned").length,
    practice: all.filter(a => a.trial === trial && a.mode === "practice").length,
    losingRun,
    averageSeconds: rounded(mean(rounds.map(a => a.seconds))),
    averageLossSeconds: rounded(mean(losses.map(a => a.seconds))),
    bestSeconds: wins.length ? Math.min(...wins.map(a => a.seconds)) : null,
    bestScore: rounds.length ? Math.max(...rounds.map(a => a.score)) : null,
    lastOutcome: (last?.outcome as "won" | "lost" | undefined) ?? null,
    lastSeconds: last?.seconds ?? null, lastReason: last?.reason ?? "", lastAt: last?.at ?? 0, lastDifficulty: last ? difficultyNames[last.difficulty] : "",
    means,
    cause: causes[0] ? { ...causes[0], of: setbacks.length } : null,
    place: places[0] && placed ? { ...places[0], of: placed } : null,
    endings: tally(losses.map(a => a.labels.endedBy)),
    habit: habitOf(trial, rounds),
  };
}

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const SURVIVAL: TrialId[] = ["cyclops", "aeolus", "scylla", "lotus", "calypso"];

/** The recorded facts about one trial, most telling first. */
export function evidenceFor(p: TrialProfile): Evidence[] {
  const out: Evidence[] = [];
  const add = (key: string, text: string, cues: string[]) => out.push({ id: `${p.trial}.${key}`, trial: p.trial, text, cues });
  const m = p.means;
  if (p.losses) add("failed", plural(p.losses, "failed attempt"), ["fail", "fell", "fall", "lost", "lose", "claim", "took", "defeat", "beaten", "attempt", "again", "turned back"]);
  if (p.wins) add("won", `${plural(p.wins, "victory", "victories")} recorded`, ["won", "win", "victor", "escap", "clear", "master", "overc", "conquer", "bested"]);
  if (p.habit && p.trial === "cyclops") add("habit", `${p.habit.share}% ${p.habit.name}-lane usage`, [p.habit.name, "lane", "path", "side", "habit", "familiar", "predict", "favour", "favor"]);
  if (p.habit && p.trial === "lotus") add("habit", `${p.habit.share}% of your time in ${p.habit.name}`, [...p.habit.name.split(" ").slice(1), "garden", "path", "corner", "wander", "area"]);
  if (p.habit && p.trial === "aeolus") add("habit", `${p.habit.share}% of the voyage kept to the ${({ high: "north side", middle: "middle", low: "south side" } as Record<string, string>)[p.habit.name] ?? p.habit.name} of the channel`, [p.habit.name, "north", "south", "middle", "channel", "wind", "sail", "steer"]);
  if (p.habit && p.trial === "scylla") add("habit", `${p.habit.share}% of the time your shield was ${p.habit.name}`, [p.habit.name, "shield", "guard"]);
  if (p.habit && p.trial === "circe") add("habit", `${p.habit.share}% of potions dropped in the ${p.habit.name} columns`, [p.habit.name, "column", "potion", "board"]);
  if (p.losses && p.averageLossSeconds !== null && SURVIVAL.includes(p.trial)) add("survival", `Average survival when defeated: ${p.averageLossSeconds} seconds`, ["second", "surviv", "last", "endur", "time", "soon", "long"]);
  else if (p.averageSeconds !== null) add("time", `Average round: ${p.averageSeconds} seconds`, ["second", "time", "long", "quick", "slow"]);
  if (p.cause && p.cause.count > 1) add("cause", `${p.cause.count} of ${plural(p.cause.of, "setback")}: ${p.cause.name}`, p.cause.name.split(" ").filter(w => w.length > 3));
  else if (p.cause) add("cause", `Struck by ${p.cause.name}`, p.cause.name.split(" ").filter(w => w.length > 3));
  if (p.place && p.place.count > 1) add("place", `${p.place.count} of ${p.place.of} in ${p.place.name.replace(/^in /, "")}`, p.place.name.split(/[\s,]+/).filter(w => w.length > 3));
  if (p.lastSeconds !== null && p.lastOutcome) add("last", `Latest round: ${p.lastOutcome === "won" ? "a victory" : "a defeat"} in ${p.lastSeconds} seconds`, ["last", "latest", "second", p.lastOutcome === "won" ? "victor" : "defeat"]);
  if (p.endings[0] && p.endings[0].count > 1) add("ending", `${plural(p.endings[0].count, "defeat")} to ${p.endings[0].name}`, p.endings[0].name.split(" ").filter(w => w.length > 3));
  switch (p.trial) {
    case "cyclops":
      if (m.reactionMs !== undefined) add("reaction", `Mean reaction: ${m.reactionMs} ms`, ["react", "quick", "slow", "hesitat", "reflex", "late", "swift"]);
      if (m.boulderThrows) add("boulders", `${m.boulderHits} of ${m.boulderThrows} thrown boulders struck, on average`, ["boulder", "stone", "rock", "throw", "hurl"]);
      if (m.jumpsMet && m.jumpsFailed) add("jumps", `${m.jumpsFailed} of ${m.jumpsMet} jumps missed, on average`, ["jump", "leap", "vault"]);
      if (m.slidesMet && m.slidesFailed) add("slides", `${m.slidesFailed} of ${m.slidesMet} slides missed, on average`, ["slide", "beam", "duck", "low"]);
      if (m.progress !== undefined && p.wins === 0) add("progress", `${m.progress}% of the way to daylight, on average`, ["daylight", "light", "mouth", "near", "far", "way"]);
      break;
    case "lotus":
      if (m.routeEfficiency !== undefined) add("route", `Route efficiency: ${m.routeEfficiency}% of the shortest path`, ["route", "path", "wander", "short", "straight", "direct", "step", "maze"]);
      if (m.sailorsRescued !== undefined) add("rescued", `${m.sailorsRescued} of 3 sailors aboard, on average`, ["sailor", "crew", "rescue", "companion", "men", "aboard"]);
      if (m.caughtCarrying) add("carrying", `Caught ${plural(m.caughtCarrying, "time")} while leading a sailor, on average`, ["lead", "carry", "caught", "guardian"]);
      break;
    case "aeolus":
      if (m.perfectGates !== undefined) add("gates", `${m.perfectGates} perfect gates, on average`, ["gate", "pass", "wind"]);
      if (m.liftEveryMs !== undefined) add("lift", `A turn of the helm every ${m.liftEveryMs} ms`, ["helm", "steer", "rhythm", "turn", "course"]);
      break;
    case "circe":
      if (m.margin !== undefined) add("margin", `Brew margin: ${m.margin > 0 ? "+" : ""}${m.margin}, on average`, ["brew", "potion", "circe", "behind", "ahead", "margin"]);
      if (m.bestChain !== undefined) add("chain", `Best chain: ${m.bestChain}, on average`, ["chain", "match"]);
      if (m.cursesTaken) add("curses", `${m.cursesTaken} curse blocks taken, on average`, ["curse", "swine", "block"]);
      break;
    case "sirens": {
      const lanes = ([["red", m.missedRed], ["blue", m.missedBlue], ["green", m.missedGreen], ["gold", m.missedGold]] as [string, number | undefined][]).filter(([, n]) => n).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
      if (lanes[0]) add("lane", `Most notes missed in the ${lanes[0][0]} lane`, [lanes[0][0], "lane", "note", "melod"]);
      if (m.accuracy !== undefined) add("accuracy", `${m.accuracy}% of notes struck, on average`, ["accura", "struck", "song", "note", "hit"]);
      if (m.bestCombo !== undefined) add("combo", `Best combo: ${m.bestCombo}, on average`, ["combo", "streak", "multiplier"]);
      break;
    }
    case "scylla":
      if (m.deflected !== undefined) add("deflected", `${m.deflected} strikes blocked, on average`, ["head", "deflect", "block", "shield", "guard", "parr"]);
      if (m.perfectParries !== undefined) add("perfect", `${m.perfectParries} perfect parries, on average`, ["perfect", "parr", "timing"]);
      if (m.rowing !== undefined) add("rowing", `Rowing ${m.rowing}% of the time`, ["row", "oar", "vortex", "whirlpool", "pull"]);
      break;
    case "calypso":
      if (m.shoresReached !== undefined) add("shores", `${m.shoresReached} of 5 shores reached, on average`, ["shore", "cross", "raft"]);
      if (m.falls) add("falls", `${plural(m.falls, "missed landing")} a round, on average`, ["fall", "fell", "landing", "timber", "sea"]);
      if (m.lightning) add("lightning", `${plural(m.lightning, "lightning strike")} a round, on average`, ["lightning", "storm", "strike"]);
      break;
    case "bow":
      if (m.axesPerArrow !== undefined) add("axes", `${m.axesPerArrow} of 12 axes per arrow, on average`, ["axe", "arrow", "aim", "shot"]);
      if (m.drawPercent !== undefined) add("draw", `Average draw: ${m.drawPercent}%`, ["draw", "bow", "string", "pull"]);
      if (m.margin !== undefined) add("margin", `Margin over Antinous: ${m.margin > 0 ? "+" : ""}${m.margin}, on average`, ["antinous", "rival", "behind", "ahead", "margin"]);
      break;
  }
  return out;
}

/** How each thing that strikes the player is answered, by the game's own rules. */
const ANSWERS: Record<string, string> = {
  "a thrown boulder": "Leave the marked lane before the boulder lands.",
  "a fallen pillar": "Change lanes for a fallen pillar; it cannot be jumped.",
  "a rolling boulder": "Change lanes for a rolling boulder; it cannot be jumped.",
  "a crate": "Jump the crates.", "a low rock": "Jump the low rocks.", "a flame vent": "Jump the flame vents.", "a cracked floor": "Jump the cracked floor.",
  "an overhead beam": "Slide under the overhead beams.",
  "falling rubble": "Jump the falling rubble, or change lanes before it lands.",
  "a guardian's grasp": "Let the guardians pass before you cross their path.",
  "a storm gate": "Aim for the centre of each opening between the rocks.",
  "the storm's edge": "Keep to the middle of the channel.",
  "a gate's headland": "Steer for the golden gust early, so you meet each gate on its centre line.",
  "the open shore": "Keep to open water; let go of Space when a crosswind shoves you toward the shore.",
  "a missed landing": "Wait for a broad timber and lead its drift before you hop.",
  "a marked lightning strike": "Hop away from a marked timber while the warning lasts.",
  "Circe's curses": "Match moly to purify the curses on your board.",
  "missed notes": "Strike as the note crosses the golden line, not when it first appears.",
  "one of Scylla's heads": "Move the shield to the gold warning, not to the head.",
  "a poor arrow": "Aim into the draught before you loose.",
};
const GENERAL: Record<TrialId, string[]> = {
  lotus: ["Bring one sailor back before you go for the next.", "Take gold moly before you lead a sailor home."],
  cyclops: ["Leave a marked lane early.", "Jump broken floors and slide beneath beams.", "Catch a sheep to restore a life."],
  aeolus: ["Steer for each gate's golden gust before the narrows.", "Let go of Space under a purple crosswind, and steer against it."],
  circe: ["Match three moly to send curses to Circe's board.", "Keep your columns low; a board filled to the top is lost."],
  sirens: ["Strike as each note crosses the golden line.", "Keep the combo unbroken: every ten hits raise the multiplier."],
  scylla: ["Hold Row to resist the whirlpool.", "Move the shield to the gold warning, not to the head."],
  calypso: ["Wait for a broad timber and lead its drift before you hop.", "Hop away from a marked timber while the warning lasts."],
  bow: ["Draw the bow fully; a full draw flies flattest.", "Aim into the draught before you loose.", "Do not hold a full draw long, or the arm trembles."],
};

/**
 * Advice that fits this player's own record, written by the game from its own
 * rules. The model may put it in Pythia's words but not go against it, so what
 * she counsels is always something that would really have helped.
 */
export function counselFor(p: TrialProfile): string[] {
  const out: string[] = [], m = p.means;
  if (p.trial === "cyclops" && p.habit && p.habit.share >= 45) out.push(`Spend less time in the ${p.habit.name} lane and more in the ${["left", "middle", "right"].filter(n => n !== p.habit!.name).join(" and ")}.`);
  if (p.cause && ANSWERS[p.cause.name]) out.push(ANSWERS[p.cause.name]);
  if (p.trial === "cyclops" && p.endings.some(e => e.name.startsWith("the giant"))) out.push("Keep a clean streak; the giant gains ground on a runner who stumbles.");
  if (p.trial === "lotus" && m.routeEfficiency !== undefined && m.routeEfficiency < 80) out.push("Walk straight to one sailor and straight back; wandering costs the most time.");
  if (p.trial === "lotus" && m.caughtCarrying) out.push("Take gold moly before you lead a sailor home.");
  if (p.trial === "aeolus" && p.habit && p.habit.name !== "middle") out.push(p.habit.name === "high" ? "Come back toward mid-channel; you hug the north shore." : "Come back toward mid-channel; you hug the south shore.");
  if (p.trial === "circe" && m.margin !== undefined && m.margin < 0) out.push("Build chains; each one multiplies the brew.");
  if (p.trial === "sirens" && m.notesMissed) { const worst = ([["red", m.missedRed ?? 0], ["blue", m.missedBlue ?? 0], ["green", m.missedGreen ?? 0], ["gold", m.missedGold ?? 0]] as [string, number][]).sort((a, b) => b[1] - a[1])[0]; if (worst[1] > 0) out.push(`Watch the ${worst[0]} lane; most of your missed notes are there.`); }
  if (p.trial === "scylla" && m.rowing !== undefined && m.rowing < 55) out.push("Hold Row more; the whirlpool takes a ship that does not pull.");
  if (p.trial === "bow" && m.drawPercent !== undefined && m.drawPercent < 95) out.push("Draw the bow fully; a full draw flies flattest.");
  for (const g of GENERAL[p.trial]) if (out.length < 3 && !out.includes(g)) out.push(g);
  return [...new Set(out)].slice(0, 4);
}

/** The trained-AI exhibitions, which never count towards a trial's own record. */
export function exhibitionEvidence(attempts: TrialAttempt[]): Evidence[] {
  const out: Evidence[] = [];
  const races = attempts.filter(a => a.mode === "race" && a.outcome !== "abandoned"), hunts = attempts.filter(a => a.mode === "hunt" && a.outcome !== "abandoned");
  const score = (list: TrialAttempt[]) => `${list.filter(a => a.outcome === "won").length} won, ${list.filter(a => a.outcome === "lost").length} lost${list.some(a => a.outcome === "drawn") ? `, ${list.filter(a => a.outcome === "drawn").length} drawn` : ""}`;
  if (races.length) out.push({ id: "lotus.race", trial: "lotus", text: `Rescue race against the trained rival: ${score(races)}`, cues: ["race", "rival", "trained"] });
  if (hunts.length) out.push({ id: "lotus.hunt", trial: "lotus", text: `Lotus Hunt against the trained Odysseus: ${score(hunts)}`, cues: ["hunt", "guardian", "trained"] });
  return out;
}

const NAMES: Record<string, string> = { seconds: "time", hitsTaken: "hits taken", sailorsRescued: "sailors rescued", routeEfficiency: "route efficiency", notesMissed: "notes missed", axesPerArrow: "axes per arrow", shoresReached: "shores reached", deflected: "heads deflected", margin: "margin", laneTop: "time in one lane", progress: "way to safety covered" };
/** Which measures are compared over time, and which way is better. */
const BETTER: Partial<Record<TrialId, [string, 1 | -1, string][]>> = {
  cyclops: [["progress", 1, "%"], ["hitsTaken", -1, ""], ["laneTop", -1, "%"]],
  lotus: [["sailorsRescued", 1, ""], ["routeEfficiency", 1, "%"], ["hitsTaken", -1, ""]],
  aeolus: [["progress", 1, "%"], ["hitsTaken", -1, ""]],
  circe: [["margin", 1, ""]],
  sirens: [["accuracy", 1, "%"], ["notesMissed", -1, ""], ["bestCombo", 1, ""]],
  scylla: [["progress", 1, "%"], ["deflected", 1, ""], ["hitsTaken", -1, ""]],
  calypso: [["shoresReached", 1, ""], ["hitsTaken", -1, ""]],
  bow: [["axesPerArrow", 1, ""], ["margin", 1, ""]],
};

/**
 * What changed at a trial: the rounds since `since` against every round before
 * it. Only stated when both sides exist and the difference is real.
 */
export function changesSince(trial: TrialId, attempts: TrialAttempt[], since: number): Change[] {
  const rounds = voyageRounds(attempts, trial), before = rounds.filter(a => a.at <= since), after = rounds.filter(a => a.at > since);
  const out: Change[] = [], name = trialName(trial);
  if (!after.length) return out;
  const wonBefore = before.some(a => a.outcome === "won"), wonAfter = after.some(a => a.outcome === "won");
  const lostBefore = before.filter(a => a.outcome === "lost");
  if (wonAfter && !wonBefore) out.push({ trial, better: true, text: lostBefore.length ? `${name}: cleared, after ${plural(lostBefore.length, "earlier failure")}` : `${name}: cleared since the last visit` });
  if (!before.length) return out;
  const beforeLoss = mean(lostBefore.map(a => a.seconds)), last = after[after.length - 1];
  if (SURVIVAL.includes(trial) && beforeLoss !== null && !wonBefore) {
    const was = Math.round(beforeLoss), now = last.seconds;
    if (Math.abs(now - was) >= Math.max(4, was * 0.12)) out.push({ trial, better: now > was || last.outcome === "won", text: `${name}: last round ${now} seconds${last.outcome === "won" ? " and cleared" : ""}, earlier defeats averaged ${was} seconds` });
  }
  for (const [key, sign, unit] of BETTER[trial] ?? []) {
    // Once a trial is cleared, how far one got along it says nothing more.
    if (key === "progress" && wonAfter) continue;
    const a = mean(before.map(r => r.metrics[key]).filter(v => v !== undefined)), b = mean(after.map(r => r.metrics[key]).filter(v => v !== undefined));
    if (a === null || b === null) continue;
    const was = Math.round(a * 10) / 10, now = Math.round(b * 10) / 10;
    if (Math.abs(now - was) < Math.max(key === "axesPerArrow" ? 0.4 : 1, Math.abs(was) * 0.1)) continue;
    out.push({ trial, better: (now - was) * sign > 0, text: `${name}: ${NAMES[key] ?? key} now ${Math.round(now)}${unit}, before ${Math.round(was)}${unit}` });
  }
  return out;
}

/** What made a round stand out against everything recorded before it. */
export function notablesOf(attempt: Omit<TrialAttempt, "notables">, earlier: TrialAttempt[]): string[] {
  if (attempt.outcome === "abandoned") return [];
  const name = trialName(attempt.trial), out: string[] = [];
  if (attempt.mode === "race" || attempt.mode === "hunt") {
    if (attempt.outcome === "won" && !earlier.some(a => a.mode === attempt.mode && a.outcome === "won")) out.push(attempt.mode === "race" ? "First win over the trained rescuer" : "First catch of the trained Odysseus");
    return out;
  }
  if (attempt.mode !== "voyage") return out;
  const rounds = voyageRounds(earlier, attempt.trial);
  let run = 0;
  for (let i = rounds.length - 1; i >= 0 && rounds[i].outcome === "lost"; i--) run++;
  if (attempt.outcome === "won") {
    if (!rounds.some(a => a.outcome === "won")) out.push(`First victory at ${name}`);
    if (run >= 2) out.push(`Ended a run of ${run} defeats at ${name}`);
    if ((attempt.metrics.hitsTaken ?? 1) === 0 && attempt.metrics.hitsTaken !== undefined) out.push(`Cleared ${name} untouched`);
  } else if (run + 1 >= 3) out.push(`${run + 1} defeats in a row at ${name}`);
  if (rounds.length && attempt.score > Math.max(...rounds.map(a => a.score))) out.push(`Best score yet at ${name}: ${attempt.score}`);
  return out;
}

/** A change as a fact the Oracle may draw on, with the words that would show she had. */
export const changeEvidence = (c: Change, i: number): Evidence => ({ id: `change.${i}`, trial: c.trial, text: c.text, cues: [...new Set((c.text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(w => !["before", "earlier", "cave", "cyclops", "lotus", "eaters", "round"].includes(w)))].slice(0, 8) });

/** The trial that has cost the player most, from recorded rounds only. */
export function hardestTrial(profiles: TrialProfile[]): TrialProfile | null {
  const tried = profiles.filter(p => p.losses > 0);
  if (!tried.length) return null;
  return [...tried].sort((a, b) => b.losses / Math.max(1, b.watched) * Math.log2(b.losses + 1) - a.losses / Math.max(1, a.watched) * Math.log2(a.losses + 1) || b.losses - a.losses)[0];
}
