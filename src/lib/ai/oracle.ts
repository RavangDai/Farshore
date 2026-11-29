import type { TrialId } from "../arcade/arcade";
import type { OracleCheck, OracleQuestion } from "../../../server/oracle/oracle";
import { failureMessage } from "./call-errors.ts";

/**
 * The Oracle's Key, on the client: asking for a question, remembering the
 * last sixteen per trial (question, answer, passage and facet) so the next one
 * differs in substance, not only in wording, and the player's choice to have
 * the Oracle before encounters at all. The question itself is written and
 * checked on the server (server/oracle).
 */

export type { OracleCheck, OracleQuestion };
export type OracleState =
  | { status: "idle"; trial: null }
  | { status: "loading"; trial: TrialId; started: number }
  /**
   * `origin` says where the question came from: written for this visit
   * ("live"), written ahead while the player sailed ("cached"), or one asked
   * before, shown as a labelled fallback because the model is slow ("repeat").
   */
  | { status: "ready"; trial: TrialId; item: OracleQuestion; origin?: "live" | "cached" | "repeat" }
  | { status: "error"; trial: TrialId; error: string };

const PREF = "farshore-oracle-key";
const RECENT = "farshore-oracle-recent";

/** On unless the player has turned it off in Settings. */
export function readOracleEnabled() {
  try { return localStorage.getItem(PREF) !== "off"; } catch { return true; }
}
export function writeOracleEnabled(on: boolean) {
  try { localStorage.setItem(PREF, on ? "on" : "off"); } catch { /* Storage is optional. */ }
}

/** A question asked here before: what it asked, its answer, the passage and facet it came from. */
export type RecentQuestion = { question: string; answer?: string; source?: string; facet?: string };
const KEEP = 16;

function recentAll(): Record<string, unknown[]> {
  try { const v = JSON.parse(localStorage.getItem(RECENT) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
const short = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.slice(0, n) : undefined);
/** The last questions asked about a trial on this device; the server makes the next one differ from them all. */
export function recentQuestions(trial: TrialId): RecentQuestion[] {
  const list = recentAll()[trial];
  if (!Array.isArray(list)) return [];
  return list.flatMap((q): RecentQuestion[] => {
    // Earlier versions kept the question alone.
    if (typeof q === "string") return [{ question: q.slice(0, 240) }];
    if (!q || typeof q !== "object" || typeof (q as RecentQuestion).question !== "string") return [];
    const r = q as RecentQuestion;
    return [{ question: r.question.slice(0, 240), ...(short(r.answer, 120) ? { answer: short(r.answer, 120) } : {}), ...(short(r.source, 80) ? { source: short(r.source, 80) } : {}), ...(short(r.facet, 200) ? { facet: short(r.facet, 200) } : {}) }];
  }).slice(-KEEP);
}
export function rememberQuestion(trial: TrialId, item: Pick<OracleQuestion, "question" | "options" | "answer" | "source" | "retrieval">) {
  const all = recentAll();
  const entry: RecentQuestion = { question: item.question, answer: item.options[item.answer], source: item.source.id, facet: item.retrieval.facet?.id };
  all[trial] = [...recentQuestions(trial), entry].slice(-KEEP);
  try { localStorage.setItem(RECENT, JSON.stringify(all)); } catch { /* Storage is optional. */ }
}

export class OracleError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) { super(message); this.code = code; }
}

/** One fresh question for a trial, unlike any of the last ones asked here. */
export async function askOracle(trialId: TrialId, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<OracleQuestion> {
  let response: Response;
  try {
    response = await fetcher("/api/oracle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trialId, recent: recentQuestions(trialId) }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(200_000)]),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new OracleError(failureMessage(error, "The Oracle took too long to answer. Ask again."), "network");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new OracleError(typeof body.error === "string" ? body.error : "The Oracle could not be reached.", body.code);
  return body as OracleQuestion;
}
