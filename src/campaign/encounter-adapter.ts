// CampaignEncounterAdapter: an existing arcade game played as a chapter's
// climactic encounter, with the story around it.
//
// The campaign issues a ticket (chapter, encounter, trial, a random token)
// and hands the tab to the arcade with `/?campaign=<token>`. The arcade
// opens that trial's briefing in story mode (whatever its own unlocks; the
// briefing is where the trials' model rules and how-to-play film live), plays
// it as a campaign round (the arcade's own save, medals, unlocks, online
// record and last-five history are not touched) and writes the outcome
// against the token: won, lost, or quit from the briefing's banner. The
// campaign then reads it back and turns it into a `trial.result` gameplay
// event. A result is trusted only if its token, trial and encounter match the
// ticket it answers and it is fresh, so a stale tab, a replayed URL or a
// quit can never be reported as a win.
//
// Storage is injected (sessionStorage in the browser, a Map in the tests).

import type { TrialId } from "../lib/arcade/arcade.ts";
import type { ChapterId } from "./chapters.ts";
import type { GameplayEvent } from "./events.ts";

export type EncounterTicket = { token: string; chapter: ChapterId; encounter: string; trial: TrialId; issuedAt: number };
export type EncounterOutcome = "won" | "lost" | "quit";
export type EncounterResult = { token: string; trial: TrialId; encounter: string; outcome: EncounterOutcome; score: number | null; at: number };

export type KeyValue = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

const TICKET = "farshore:campaign-encounter";
const RESULT = "farshore:campaign-encounter-result";
/** A ticket is good for two hours (a long trial, a pause, a tea). */
export const TICKET_TTL_MS = 2 * 60 * 60 * 1000;

function read<T>(store: KeyValue, key: string): T | null {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export class CampaignEncounterAdapter {
  private store: KeyValue;
  private now: () => number;
  private random: () => string;

  constructor(store: KeyValue, now: () => number = Date.now, random: () => string = () => Math.random().toString(36).slice(2, 12)) {
    this.store = store;
    this.now = now;
    this.random = random;
  }

  /** The campaign side: issue a ticket, and the URL the arcade opens it with. */
  issue(chapter: ChapterId, encounter: string, trial: TrialId): { ticket: EncounterTicket; url: string } {
    const ticket: EncounterTicket = { token: `${this.random()}${this.random()}`.slice(0, 16), chapter, encounter, trial, issuedAt: this.now() };
    this.store.setItem(TICKET, JSON.stringify(ticket));
    this.store.removeItem(RESULT);
    return { ticket, url: `/?campaign=${encodeURIComponent(ticket.token)}` };
  }

  /** The arcade side: the ticket this token names, if it is the live one. */
  ticket(token: string | null): EncounterTicket | null {
    const t = read<EncounterTicket>(this.store, TICKET);
    if (!t || !token || t.token !== token) return null;
    if (this.now() - t.issuedAt > TICKET_TTL_MS || this.now() < t.issuedAt - 60_000) return null;
    return t;
  }

  /** The arcade side: record how the trial ended. Refused for a token that is not the live ticket. */
  report(token: string, outcome: EncounterOutcome, score: number | null = null): boolean {
    const t = this.ticket(token);
    if (!t) return false;
    const result: EncounterResult = { token, trial: t.trial, encounter: t.encounter, outcome, score, at: this.now() };
    this.store.setItem(RESULT, JSON.stringify(result));
    return true;
  }

  /**
   * The campaign side, back from the arcade: the outcome as a gameplay event,
   * once. Null when there is nothing trustworthy to report.
   */
  collect(token: string | null): GameplayEvent | null {
    const t = this.ticket(token);
    const r = read<EncounterResult>(this.store, RESULT);
    if (!t || !r || r.token !== t.token || r.trial !== t.trial || r.encounter !== t.encounter) return null;
    if (r.outcome !== "won" && r.outcome !== "lost" && r.outcome !== "quit") return null;
    this.store.removeItem(RESULT);
    this.store.removeItem(TICKET);
    return { type: "trial.result", trial: t.trial, encounter: t.encounter, outcome: r.outcome };
  }

  /** Abandon a ticket (the player left the campaign another way). */
  cancel() {
    this.store.removeItem(TICKET);
    this.store.removeItem(RESULT);
  }
}

/** The browser's adapter (sessionStorage: one tab's journey). */
export function browserEncounterAdapter() {
  return new CampaignEncounterAdapter(window.sessionStorage);
}
