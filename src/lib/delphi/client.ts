// The browser's side of a consultation: sends the facts, then follows the
// server's events as they happen. Each stage is a real step of the work
// (reading the record, waiting on the model, speaking), never a timer.

import type { TrialId } from "../arcade/arcade.ts";
import { failureMessage } from "../ai/call-errors.ts";
import type { OracleRequest } from "./context.ts";
import type { ScrollSource } from "./types.ts";

export type OracleStage = "consulting" | "interpreting" | "revealing";
export type SpokenProphecy = { title: string; text: string; advice: string; trial: TrialId | "voyage"; sign: string | null; evidence: string[] };
export type OracleEvent =
  | { type: "stage"; stage: OracleStage; facts?: number; attempt?: number }
  | { type: "sentence"; text: string }
  | { type: "prophecy"; prophecy: SpokenProphecy }
  | { type: "done"; model: string; ms: number; evidence: string[]; withheld: number; mock?: boolean; sources?: ScrollSource[] }
  | { type: "error"; error: string; code?: string };

/** What each stage is called while it is really happening. */
export const STAGE_WORDS: Record<OracleStage, string> = { consulting: "Consulting your voyage…", interpreting: "Interpreting past trials…", revealing: "Revealing the prophecy…" };

export class OracleSilence extends Error {
  readonly code: string;
  constructor(message: string, code = "unavailable") { super(message); this.code = code; }
}

/** Reads newline-delimited JSON events from a response body, however the chunks fall. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<OracleEvent> {
  const reader = body.getReader(), decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop() ?? "";
      for (const line of lines) if (line.trim()) { try { yield JSON.parse(line) as OracleEvent; } catch { /* A torn line is dropped. */ } }
      if (done) return;
    }
  } finally { reader.releaseLock(); }
}

/**
 * One consultation. Calls `onEvent` for everything up to the end and resolves
 * with the closing event; rejects with OracleSilence when no answer came, in
 * words the player can act on.
 */
export async function consult(request: OracleRequest, onEvent: (event: OracleEvent) => void, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Extract<OracleEvent, { type: "done" }>> {
  let response: Response;
  try {
    response = await fetcher("/api/delphi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal: AbortSignal.any([signal, AbortSignal.timeout(165_000)]) });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new OracleSilence(failureMessage(error, "Pythia took too long to answer. Ask again in a moment."), "network");
  }
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => ({})) as { error?: unknown; code?: unknown };
    throw new OracleSilence(typeof body.error === "string" ? body.error : "The Oracle could not be reached.", typeof body.code === "string" ? body.code : String(response.status));
  }
  let closing: Extract<OracleEvent, { type: "done" }> | null = null;
  try {
    for await (const event of readEvents(response.body)) {
      if (event.type === "error") throw new OracleSilence(event.error, event.code);
      if (event.type === "done") closing = event; else onEvent(event);
    }
  } catch (error) {
    if (signal.aborted || error instanceof OracleSilence) throw error;
    throw new OracleSilence(failureMessage(error, "Pythia took too long to answer. Ask again in a moment."), "network");
  }
  if (!closing) throw new OracleSilence("The vision broke off before it was finished. Ask again.", "broken");
  return closing;
}
