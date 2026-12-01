import { z } from "zod/v3";
import { recentAttemptSchema, type RecentAttempt } from "../src/lib/arcade/attempt-history.ts";
import { trials, type TrialId } from "../src/lib/arcade/arcade.ts";
import { checkWriteRequest, json, readJson } from "./lib/http.ts";
import type { AttemptsRepository } from "./lib/attempts-repository.ts";

/** Store ordinary metric names and the telemetry recorder's `hit:` metrics. */
const METRIC_KEY = /^(?:hit:)?[A-Za-z][A-Za-z0-9_-]{0,59}$/;
const MAX_BYTES = 96_000;
const attempt = recentAttemptSchema.refine(a => Object.keys(a.metrics).every(k => METRIC_KEY.test(k)), "metric names are plain words");
const save = z.object({ attempts: z.array(attempt).min(1).max(40) }).strict();
const clear = z.object({ trial: z.enum(trials.map(t => t.id) as [TrialId, ...TrialId[]]).optional() }).strict();

/** Guests are identified by this httpOnly cookie, set the first time they reach the database. */
export const GUEST_COOKIE = "farshore_player";
const GUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function guestIdOf(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === GUEST_COOKIE && value && GUEST_ID.test(value)) return value;
  }
  return null;
}
export function guestCookie(id: string, secure: boolean) {
  return `${GUEST_COOKIE}=${id}; Path=/api/attempts; Max-Age=${400 * 86400}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/**
 * The player's last five rounds of every trial, kept in MongoDB.
 * GET returns them; POST saves finished rounds (repeats are harmless); DELETE
 * forgets one trial's or all. `headers` ride on every answer (the guest cookie).
 */
export function createAttemptsApi(repository: AttemptsRepository, who: "account" | "guest", headers: Record<string, string> = {}) {
  const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) => json(body, status, { ...headers, ...extra });
  return async (request: Request): Promise<Response> => {
    if (!["GET", "POST", "DELETE"].includes(request.method)) return reply({ error: "Method not allowed." }, 405, { Allow: "GET, POST, DELETE" });
    if (request.method !== "GET") { const invalid = checkWriteRequest(request, MAX_BYTES); if (invalid) return invalid; }
    if (!await repository.limit()) return reply({ error: "Too many requests. Your rounds are kept on this device; they will be saved in a minute." }, 429, { "Retry-After": "60" });
    if (request.method === "GET") return reply({ attempts: await repository.load(), player: who, storage: "mongodb" });
    let body: unknown;
    try { body = await readJson(request, MAX_BYTES); }
    catch (error) { const large = error instanceof Error && error.message === "large_body"; return reply({ error: large ? "This request is too large." : "A round is required." }, large ? 413 : 400); }
    if (request.method === "DELETE") {
      const parsed = clear.safeParse(body);
      if (!parsed.success) return reply({ error: "Choose which trial to forget." }, 400);
      await repository.clear(parsed.data.trial);
      return reply({ ok: true });
    }
    const parsed = save.safeParse(body);
    if (!parsed.success) return reply({ error: "That is not a round the game records." }, 400);
    return reply({ saved: await repository.save(parsed.data.attempts as RecentAttempt[]), player: who, storage: "mongodb" });
  };
}
