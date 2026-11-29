import type { TrialId } from "../arcade/arcade";
import type { OracleQuestion } from "./oracle";

/**
 * Validated Oracle questions kept on this device.
 *
 * Every question here was written by the model and passed the server's checks
 * (server/oracle); the client re-checks its shape before keeping it. Two
 * shelves per trial:
 * - `fresh`: written ahead of time (while the player sailed or read the
 *   briefing) and never shown. Opening the Oracle takes one at once.
 * - `seen`: shown before. Used only as a clearly labelled fallback when the
 *   model is slow to answer, never passed off as new.
 */

const KEY = "farshore-oracle-cache-v1";
const FRESH = 2, SEEN = 4;
type Shelf = { fresh: OracleQuestion[]; seen: OracleQuestion[] };

/** A question worth keeping: four options, an answer among them, a cited source. */
export function validQuestion(q: unknown): q is OracleQuestion {
  if (!q || typeof q !== "object") return false;
  const v = q as OracleQuestion;
  return (
    v.mock !== true &&
    typeof v.id === "string" &&
    typeof v.question === "string" && v.question.length > 8 &&
    Array.isArray(v.options) && v.options.length === 4 && v.options.every(o => typeof o === "string" && o.length > 0) &&
    Number.isInteger(v.answer) && v.answer >= 0 && v.answer < 4 &&
    typeof v.explanation === "string" &&
    !!v.source && typeof v.source.id === "string" &&
    !!v.retrieval && Array.isArray(v.retrieval.chosen)
  );
}

function read(): Record<string, Shelf> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
function write(all: Record<string, Shelf>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* Storage is optional: the Oracle still asks live. */
  }
}
function shelf(all: Record<string, Shelf>, trial: TrialId): Shelf {
  const s = all[trial];
  return {
    fresh: Array.isArray(s?.fresh) ? s.fresh.filter(validQuestion) : [],
    seen: Array.isArray(s?.seen) ? s.seen.filter(validQuestion) : [],
  };
}

/** Keep a question written ahead of time. */
export function stashQuestion(trial: TrialId, item: OracleQuestion) {
  if (!validQuestion(item)) return;
  const all = read(), s = shelf(all, trial);
  if (s.fresh.some(q => q.id === item.id) || s.seen.some(q => q.id === item.id)) return;
  s.fresh = [...s.fresh, item].slice(-FRESH);
  all[trial] = s;
  write(all);
}

/** How many unseen questions are waiting for a trial. */
export function freshCount(trial: TrialId) {
  return shelf(read(), trial).fresh.length;
}

/** Take the oldest unseen question, moving it to the seen shelf. */
export function takeFresh(trial: TrialId): OracleQuestion | null {
  const all = read(), s = shelf(all, trial);
  const item = s.fresh.shift() ?? null;
  if (item) s.seen = [...s.seen, item].slice(-SEEN);
  all[trial] = s;
  write(all);
  return item;
}

/** Record a question the player has been shown. */
export function markSeen(trial: TrialId, item: OracleQuestion) {
  if (!validQuestion(item)) return;
  const all = read(), s = shelf(all, trial);
  s.fresh = s.fresh.filter(q => q.id !== item.id);
  s.seen = [...s.seen.filter(q => q.id !== item.id), item].slice(-SEEN);
  all[trial] = s;
  write(all);
}

/** A question shown before (not `exceptId`), for the labelled fallback. */
export function repeatQuestion(trial: TrialId, exceptId?: string): OracleQuestion | null {
  const seen = shelf(read(), trial).seen.filter(q => q.id !== exceptId);
  return seen.length ? seen[Math.floor(Math.random() * seen.length)] : null;
}
