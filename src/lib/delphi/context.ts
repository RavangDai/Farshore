// OracleContextBuilder: turns everything remembered about a player into the
// bounded set of facts the model may speak from. It decides which trial a
// question is about, gathers that trial's figures, what has changed, what was
// said and prophesied before, and the evidence lines the interface may show.

import { clearedCount, trials, type ArcadeSave, type TrialId } from "../arcade/arcade.ts";
import { TRIAL_IDS, changeEvidence, changesSince, counselFor, evidenceFor, exhibitionEvidence, hardestTrial, profileFor, trialName, type Change, type Evidence, type TrialProfile } from "./analysis.ts";
import { STATUS_LABELS, conditionsFor, prophecyTrial, verdictFor } from "./prophecy.ts";
import type { MemoryData, OracleTurn, ProphecyCondition } from "./types.ts";

export type OracleKind = "greeting" | "question" | "prophecy";

/** What is sent to the server, and all the model is ever told about the player. */
export type OracleContext = {
  player: { name: string; signedIn: boolean };
  voyage: string[];
  trials: string[];
  /** The trial the exchange is about: what the player did there, and advice the game has checked against its own rules. */
  focus: { trial: TrialId; facts: string[]; counsel: string[] } | null;
  changes: { better: boolean; text: string }[];
  memory: string[];
  evidence: { id: string; text: string; cues: string[] }[];
  /** Trials cleared and trials ever attempted, for checking claims of progress. */
  cleared: TrialId[];
  attempted: TrialId[];
};
export type OracleRequest = {
  kind: OracleKind;
  question?: string;
  context: OracleContext;
  history: { role: "player" | "oracle"; text: string }[];
  /** For a prophecy: the signs the game offers. */
  conditions?: { id: string; text: string }[];
};

/** Names a player might use for each trial, its rival or its place. */
export const ALIASES: Record<TrialId, RegExp> = {
  lotus: /\b(lotus|maze|garden|sailors?|guardians?|rescue)\b/i,
  cyclops: /\b(cyclops|polyphemus|giant|cave|one.?eyed?|boulders?)\b/i,
  aeolus: /\b(aeolus|winds?|gates?|sailing|storm gates?)\b/i,
  circe: /\b(circe|potions?|swine|pigs?|enchantress|palace of circe|brew\w*)\b/i,
  sirens: /\b(sirens?|song|melod(y|ies)|singing)\b/i,
  scylla: /\b(scylla|charybdis|strait|whirlpool|six heads?|vortex)\b/i,
  calypso: /\b(calypso|raft|timbers?|poseidon)\b/i,
  bow: /\b(ithaca|antinous|bow|arrows?|axes?|archery|suitors?|final trial|last trial)\b/i,
};

/** The trial a question names, if it names exactly one or clearly leads with one. */
export function trialNamed(text: string): TrialId | null {
  let best: { id: TrialId; at: number } | null = null;
  for (const id of TRIAL_IDS) {
    const m = ALIASES[id].exec(text);
    if (m && (!best || m.index < best.at)) best = { id, at: m.index };
  }
  return best?.id ?? null;
}

const NEXT = /\b(next (island|trial|shore|stop|one|encounter)|awaits?|ahead|what comes next|lies before)\b/i;
const LOST = /\b(los[et]|losing|fail(ed|ing)?|died?|dying|defeat(ed)?|beaten|struggl\w+|stuck)\b/i;
const CHANGED = /\b(changed?|different|improv\w+|progress|better|worse|since (i|my) last)\b/i;
const WEAK = /\b(weakness(es)?|worst|hardest|challenge|difficult|struggle|bad at|improve)\b/i;
export const PROPHECY_ASK = /\bprophe(cy|cies|sy|sie[sd])|\bforetell\b|\bforesee\b/i;
const DETAIL = /\b(explain|detail(s|ed)?|tell me more|more about|in full|step by step|elaborate|everything)\b/i;
export const wantsDetail = (text: string) => DETAIL.test(text);
const MYTH = /\b(who|whom|whose|what|why|where|when|which|tell me (about|of)|stor(y|ies)|myths?|mythology|legends?|homer\w*|poem|odyssey|epic|gods?|goddess(es)?|nymphs?|monsters?|origins?|meaning|named?|history|ancient|happened|oracle|delphi|pythia|apollo)\b/i;
const OWN_PLAY = /\b(i|me|my|mine|myself|scores?|rounds?|attempts?|win|won|lose|lost|losing|beat|clear(ed)?|tips?|advice|advise|improve|strateg(y|ies)|controls?|play(ed|ing)?|difficulty|faster|slower|record|prophec(y|ies)|counsel|should)\b/i;
/** A question about the myth itself ("Who was Scylla?", "Why did Poseidon hate Odysseus?"), not about the player's own rounds. */
export const asksAboutMyth = (text: string) => MYTH.test(text) && !OWN_PLAY.test(text.replace(/\btell me (about|of)\b/gi, ""));
/** A request for a prophecy card, rather than a question about prophecies already given. */
export const asksForProphecy = (text: string) => PROPHECY_ASK.test(text) && /\b(give|grant|speak|tell|make|reveal|show|want|need|ask|another|new|me)\b/i.test(text) && !/\b(last|previous|earlier|old|past|your|that|this)\s+prophec/i.test(text);

export type Analysis = {
  profiles: Record<TrialId, TrialProfile>;
  hardest: TrialProfile | null;
  next: TrialId | null;
  lastPlayed: TrialProfile | null;
  lastLost: TrialProfile | null;
  cleared: TrialId[];
  attempted: TrialId[];
  /** The visit before this one: "since you last came" is measured from here. */
  since: number;
};

export function analyse(save: ArcadeSave, memory: MemoryData, now = Date.now()): Analysis {
  const profiles = Object.fromEntries(TRIAL_IDS.map(id => [id, profileFor(id, save, memory.attempts)])) as Record<TrialId, TrialProfile>;
  const list = Object.values(profiles), recent = [...list].filter(p => p.watched).sort((a, b) => b.lastAt - a.lastAt);
  // The current visit has already been logged, so the one before it is the last time they came.
  const earlier = memory.visits.filter(v => v.at < now - 1000);
  return {
    profiles, hardest: hardestTrial(list), next: TRIAL_IDS.find(id => save.records[id].cleared === "pending") ?? null,
    lastPlayed: recent[0] ?? null, lastLost: recent.find(p => p.lastOutcome === "lost") ?? null,
    cleared: TRIAL_IDS.filter(id => save.records[id].cleared !== "pending"),
    attempted: TRIAL_IDS.filter(id => save.records[id].attempts > 0 || profiles[id].watched > 0 || profiles[id].abandoned > 0),
    since: earlier.at(-1)?.at ?? 0,
  };
}

/** Which trial an exchange is about, from the words asked, then from the record. */
export function focusFor(kind: OracleKind, question: string, a: Analysis, history: OracleTurn[]): TrialId | null {
  const named = trialNamed(question);
  if (named) return named;
  if (kind === "greeting") return a.lastPlayed?.trial ?? a.next;
  if (NEXT.test(question)) return a.next;
  if (LOST.test(question)) return a.lastLost?.trial ?? a.lastPlayed?.trial ?? null;
  if (kind === "prophecy") return prophecyTrial(null, a.hardest, a.next, a.cleared.length === trials.length);
  if (CHANGED.test(question)) return a.lastPlayed?.trial ?? null;
  if (WEAK.test(question)) return a.hardest?.trial ?? a.lastPlayed?.trial ?? null;
  // A follow-up ("and how do I avoid it?") stays with the trial just spoken of.
  if (/\b(it|that|there|again|why|how)\b/i.test(question) && question.split(/\s+/).length <= 9) return [...history].reverse().find(t => t.trial)?.trial ?? null;
  return null;
}

const when = (at: number, now: number) => {
  if (!at) return "on an earlier day";
  const mins = Math.max(0, Math.round((now - at) / 60000));
  if (mins < 60) return "within the hour";
  if (mins < 60 * 24) return "earlier today";
  const days = Math.round(mins / 1440);
  return days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : new Date(at).toISOString().slice(0, 10);
};
const clip = (text: string, n: number) => (text.length <= n ? text : `${text.slice(0, n - 1).trimEnd()}…`);

/** One line per trial, so the model always knows the shape of the whole voyage. */
function trialLine(p: TrialProfile): string {
  const state = p.cleared === "cleared" ? "cleared" : p.cleared === "assisted" ? "passed with Athena's help" : "not yet cleared";
  if (!p.attempts && !p.watched) return `${p.name}: ${state}, never attempted.`;
  const parts = [`${p.name}: ${state}`, `${Math.max(p.attempts, p.watched)} attempt${Math.max(p.attempts, p.watched) === 1 ? "" : "s"}`];
  if (p.watched) parts.push(`${p.wins} won and ${p.losses} lost of those recorded`);
  return `${parts.join(", ")}.`;
}

/** The focus trial's figures, as sentences the model can use directly. */
function focusFacts(p: TrialProfile, evidence: Evidence[], now: number): string[] {
  const out: string[] = [];
  if (!p.watched) {
    out.push(p.attempts ? `${p.attempts} attempt${p.attempts === 1 ? "" : "s"} counted, but none was recorded in detail, so how they went is unknown.` : "The player has never attempted this trial. Nothing is known of how they play it.");
    return out;
  }
  for (const e of evidence) if (!e.id.endsWith(".last")) out.push(e.text);
  if (p.losingRun > 1) out.push(`Last ${p.losingRun} rounds were all defeats`);
  const last = p.lastOutcome === "won" ? "a victory" : "a defeat";
  out.push(`Latest round, ${when(p.lastAt, now)}: ${last} in ${p.lastSeconds} seconds on ${p.lastDifficulty}. ${clip(p.lastReason, 120)}`);
  if (p.abandoned) out.push(`Left unfinished ${p.abandoned} time${p.abandoned === 1 ? "" : "s"}`);
  if (p.practice) out.push(`Practice rounds: ${p.practice}`);
  return out;
}

const latestCounsel = (memory: MemoryData, focus: TrialId | null, now: number) =>
  memory.turns.filter(t => t.role === "oracle" && t.kind === "answer" && !t.mock && focus && t.trial === focus).slice(-2)
    .map(t => `${when(t.at, now)} you counselled: "${clip(t.text, 150)}"`);

/** Everything the model may speak from, for one exchange. */
export function buildOracleContext(input: {
  kind: OracleKind; question?: string; save: ArcadeSave; memory: MemoryData; player: { name: string | null; signedIn: boolean }; now?: number;
}): { request: OracleRequest; focus: TrialId | null; analysis: Analysis; conditions: ProphecyCondition[] } {
  const { kind, save, memory } = input, now = input.now ?? Date.now(), question = (input.question ?? "").trim();
  const a = analyse(save, memory, now), focus = focusFor(kind, question, a, memory.turns);
  const p = focus ? a.profiles[focus] : null;
  const evidence = p ? evidenceFor(p) : [];
  if (focus === "lotus" || /\b(race|hunt|trained)\b/i.test(question)) evidence.push(...exhibitionEvidence(memory.attempts));
  // A question about the whole voyage draws on the trial that has cost most, as well as the count of those cleared.
  const wide = !focus && kind !== "greeting" ? a.hardest : null;
  if (wide) evidence.push(...evidenceFor(wide).slice(0, 3));

  const cleared = clearedCount(save), names = (ids: TrialId[]) => ids.map(trialName).join(", ");
  const voyage = [
    `Trials cleared: ${cleared} of ${trials.length}${a.cleared.length ? ` (${names(a.cleared)})` : ""}.`,
    `Trials remaining: ${trials.length - cleared}${a.next ? ` (${names(TRIAL_IDS.filter(id => save.records[id].cleared === "pending"))})` : ""}.`,
    a.next ? `Next on the voyage: ${trialName(a.next)}.` : "Every trial is behind the player. Ithaca is reached.",
  ];
  if (memory.voyages.length > 1) voyage.push(`Voyages begun: ${memory.voyages.length}.`);
  const watched = memory.attempts.filter(x => x.mode === "voyage" && x.outcome !== "abandoned");
  const minutes = Math.round(watched.filter(x => !x.imported).reduce((n, x) => n + x.seconds, 0) / 60);
  const detailed = watched.filter(x => !x.imported);
  if (detailed.length) voyage.push(`Rounds recorded in detail: ${detailed.length}, ${minutes} minute${minutes === 1 ? "" : "s"} of play.`);
  else if (watched.length) voyage.push(`The voyage save kept only the result, time and score of ${watched.length} earlier round${watched.length === 1 ? "" : "s"}. How they were played was not recorded.`);
  else voyage.push("No round has been recorded in detail yet, so nothing is known of how the player moves, what strikes them, or where they fail.");
  if (a.hardest) voyage.push(`Most costly trial so far: ${a.hardest.name}, ${a.hardest.losses} recorded defeat${a.hardest.losses === 1 ? "" : "s"}.`);

  const changeList: Change[] = a.since ? TRIAL_IDS.flatMap(id => changesSince(id, memory.attempts, a.since)) : [];
  changeList.sort((x, y) => Number(y.trial === focus) - Number(x.trial === focus));
  const changes = changeList.slice(0, 4).map(({ better, text }) => ({ better, text }));
  const notables = memory.attempts.filter(x => x.notables.length && (!a.since || x.at > a.since)).slice(-3).flatMap(x => x.notables).slice(-3);

  const remembered: string[] = [];
  const open = memory.prophecies.map(x => ({ x, v: verdictFor(x, memory.attempts, memory.verdicts) }));
  const relevant = open.filter(({ x }) => !focus || x.trial === focus || x.trial === "voyage").slice(-2);
  for (const { x, v } of relevant) remembered.push(`Prophecy given ${when(x.at, now)}, "${x.title}": ${clip(x.text, 110)} Status: ${STATUS_LABELS[v.status]}.${v.result ? ` ${v.result}` : ""}`);
  remembered.push(...latestCounsel(memory, focus, now));
  if (a.since) remembered.unshift(`The player last came to you ${when(a.since, now)}.`);
  else remembered.unshift("This is the player's first visit to you.");
  for (const n of notables) remembered.push(`Notable: ${n}.`);

  const recent = memory.turns.filter(t => !t.mock && t.kind !== "prophecy").slice(-6);
  const conditions = kind === "prophecy" && p ? conditionsFor(p) : [];
  const request: OracleRequest = {
    kind,
    ...(question ? { question: clip(question, 300) } : {}),
    context: {
      player: { name: input.player.name ?? "", signedIn: input.player.signedIn },
      voyage, trials: TRIAL_IDS.map(id => trialLine(a.profiles[id])),
      focus: p ? { trial: p.trial, facts: focusFacts(p, evidence.filter(e => e.trial === p.trial), now), counsel: counselFor(p) } : null,
      changes, memory: remembered.slice(0, 7),
      evidence: [...evidence.slice(0, 9), ...changeList.slice(0, 3).map(changeEvidence)].map(e => ({ id: e.id, text: e.text, cues: e.cues.slice(0, 10) })),
      cleared: a.cleared, attempted: a.attempted,
    },
    history: kind === "greeting" ? [] : recent.map(t => ({ role: t.role, text: clip(t.text, 320) })),
    ...(conditions.length ? { conditions: conditions.map(({ id, text }) => ({ id, text })) } : {}),
  };
  return { request, focus, analysis: a, conditions };
}

/** Questions worth asking now, from the real state of the voyage: never a question with nothing behind it. */
export function suggestions(a: Analysis): string[] {
  const out: string[] = [];
  // Fresh from a round, the first thing to ask is what she made of it.
  if (a.since && a.lastPlayed && a.lastPlayed.lastAt > a.since) out.push("What has changed since I last came?");
  if (a.lastLost) out.push(`Why did I lose at ${a.lastLost.name}?`);
  if (a.hardest) out.push("What are my greatest weaknesses?");
  if (a.next) out.push(`How can I ${a.profiles[a.next].attempts ? "overcome" : "prepare for"} ${trialName(a.next)}?`);
  if (out.length < 3) out.push(a.attempted.length ? "Which trial will challenge me most?" : "Who are you?");
  return out.slice(0, 3);
}
