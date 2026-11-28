import { trialFor, planDescription, type TrialId, type OpponentPlan } from "../../src/lib/arcade/arcade.ts";
import { runtimeConfig } from "./runtime-config.ts";
import { embeddingConfig } from "../oracle/config.ts";

/**
 * Test-only stand-in for the AI service (CMPS 4200 Phase 3 "mock AI service").
 * Every model request from the arcade passes through `modelApi`, which asks this
 * module first; when a mock mode is active it answers here and the model is never
 * called. Normal play is unchanged: with no mode set, the live model is required.
 *
 * Modes come from FARSHORE_AI_MOCK (whole server) or, on a local server only, the
 * `farshore-ai-mock` cookie set by /api/ai-mock?mode=... so a moderator can switch
 * modes during a session from a second tab. The "-once" modes fail one strategy
 * request, then fall back to success, so the player can recover by retrying.
 */
export const mockModes = ["success", "slow", "uncertain", "uncertain-once", "error", "error-once", "offline"] as const;
export type MockMode = (typeof mockModes)[number];
export const MOCK_COOKIE = "farshore-ai-mock";
const SLOW_MS = 12_000;
const lastPlan: Partial<Record<TrialId, OpponentPlan["planId"]>> = {};

const isMode = (value: unknown): value is MockMode => mockModes.includes(value as MockMode);

export function mockMode(request: Request): MockMode | null {
  const env = process.env.FARSHORE_AI_MOCK;
  if (isMode(env)) return env;
  if (!runtimeConfig().local) return null;
  const cookie = request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${MOCK_COOKIE}=([a-z-]+)`))?.[1];
  return isMode(cookie) ? cookie : null;
}

export function mockCookie(mode: MockMode | "off") {
  return mode === "off" ? `${MOCK_COOKIE}=; Path=/; Max-Age=0; SameSite=Strict` : `${MOCK_COOKIE}=${mode}; Path=/; SameSite=Strict`;
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
});

/** The status check: the same shape as the live GET, naming the mock as the model. */
export function mockStatus(mode: MockMode) {
  const online = mode !== "offline";
  return Response.json({
    aiConfigured: true,
    aiAvailable: online,
    message: online ? "Mock AI service (test mode). No model is called." : "Mock AI service (test mode): the model service is unreachable. Start your model service, then check again.",
    model: online ? "mock-ai (test mode)" : null,
    commentary: online ? "mock-ai (test mode)" : null,
    oracle: online ? "mock-ai (test mode)" : null,
    embedder: online ? embeddingConfig()?.model ?? null : null,
  }, { headers: { "Cache-Control": "no-store" } });
}

/** A strategy request: success, slow success, uncertain (rejected plan) or error, as the live POST would answer. */
export async function mockStrategy(request: Request, mode: MockMode) {
  const body = await request.json().catch(() => null) as { trialId?: TrialId } | null;
  const trial = body?.trialId ? trialFor(body.trialId) : null;
  if (!trial || !body?.trialId) return Response.json({ error: "Choose a supported encounter and difficulty." }, { status: 400 });
  // A "-once" failure is used up by this request; the next one succeeds.
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (mode === "error-once" || mode === "uncertain-once") headers["Set-Cookie"] = mockCookie("success");
  try { await wait(mode === "slow" ? SLOW_MS : 1500, request.signal); }
  catch { return Response.json({ error: "Preparation cancelled.", code: "cancelled" }, { status: 499, headers }); }
  if (mode === "offline" || mode === "error" || mode === "error-once") {
    return Response.json({ error: "The model service could not prepare the rival. Retry in a moment.", code: "provider_error" }, { status: 502, headers });
  }
  if (mode === "uncertain" || mode === "uncertain-once") {
    return Response.json({ error: "The model returned a strategy the game could not verify, so it was set aside. Nothing changed. Prepare another.", code: "invalid_plan" }, { status: 422, headers });
  }
  // Each success moves to the trial's next strategy, so "Ask for another strategy" visibly changes the plan.
  const planId = trial.plans[(trial.plans.indexOf(lastPlan[body.trialId] ?? trial.plans[0]) + 1) % trial.plans.length];
  lastPlan[body.trialId] = planId;
  const plan: OpponentPlan = { planId, focus: body.trialId === "cyclops" ? "center" : "balanced", source: "ai" };
  return Response.json({ plan, description: planDescription(body.trialId, plan), taunt: trial.quote, source: "ai", mock: true }, { headers });
}

/**
 * An in-game decision: each success takes the menu's next option in turn, so a
 * moderator can watch the model's pick differ from the game's own. "slow"
 * outlasts every engine's wait, so the game's own pick and its label show.
 */
let decisionTurn = 0;
export async function mockDecision(request: Request, mode: MockMode) {
  const body = await request.json().catch(() => null) as { kind?: string; options?: { id: string; label: string }[] } | null;
  if (!body || (body.kind !== "choose" && body.kind !== "debrief")) return Response.json({ error: "Unsupported decision request." }, { status: 400 });
  try { await wait(mode === "slow" ? SLOW_MS : 600, request.signal); }
  catch { return Response.json({ error: "Decision cancelled.", code: "cancelled" }, { status: 499 }); }
  if (mode === "offline" || mode === "error" || mode === "error-once") return Response.json({ error: "The model is not reachable.", code: "unreachable" }, { status: 503 });
  if (mode === "uncertain" || mode === "uncertain-once") return Response.json({ error: "The model's answer could not be verified.", code: "invalid_choice" }, { status: 422 });
  const headers = { "Cache-Control": "no-store" };
  if (body.kind === "debrief") return Response.json({ text: "Mock debrief (test mode). The rival reviewed its choices and will remember how you played.", model: "mock-ai (test mode)" }, { headers });
  const options = body.options ?? [];
  if (options.length < 1) return Response.json({ error: "Unsupported decision request." }, { status: 400 });
  const pick = options[decisionTurn++ % options.length];
  return Response.json({ optionId: pick.id, reason: `Mock pick (test mode): ${pick.label}.`, line: "You will not pass so easily.", model: "mock-ai (test mode)" }, { headers });
}

/** Athena's counsel in test mode: it names the one fact it used, so the source chips can be checked. */
export async function mockAthena(request: Request, mode: MockMode) {
  const body = await request.json().catch(() => null) as { facts?: Record<string, string | number> } | null;
  if (!body?.facts) return Response.json({ error: "Ask a question about this shot." }, { status: 400 });
  try { await wait(mode === "slow" ? SLOW_MS : 700, request.signal); }
  catch { return Response.json({ error: "Question cancelled.", code: "cancelled" }, { status: 499 }); }
  if (mode === "offline" || mode === "error" || mode === "error-once") return Response.json({ error: "Athena cannot be reached.", code: "unreachable" }, { status: 503 });
  if (mode === "uncertain" || mode === "uncertain-once") return Response.json({ error: "Athena's answer could not be checked against the hall, so it was set aside.", code: "invalid_answer" }, { status: 422 });
  const key = "draught" in body.facts ? "draught" : Object.keys(body.facts)[0];
  return Response.json({ answer: `Mock counsel (test mode). Mind the ${key}: ${body.facts[key]}.`, usedFacts: key ? [key] : [], model: "mock-ai (test mode)" }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * The Oracle's question in test mode: retrieval is real, but the question is
 * built from the top passage without a model (see mockQuestion).
 */
export async function mockOracle(request: Request, mode: MockMode) {
  const body = await request.json().catch(() => null) as { trialId?: TrialId; recent?: unknown } | null;
  const trialIds: TrialId[] = ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"];
  if (!body?.trialId || !trialIds.includes(body.trialId)) return Response.json({ error: "Choose one of the eight trials." }, { status: 400 });
  try { await wait(mode === "slow" ? SLOW_MS : 900, request.signal); }
  catch { return Response.json({ error: "Question cancelled.", code: "cancelled" }, { status: 499 }); }
  // As with strategies, a "-once" failure is used up here, so New question then succeeds.
  const headers: Record<string, string> = mode === "error-once" || mode === "uncertain-once" ? { "Set-Cookie": mockCookie("success") } : {};
  if (mode === "offline" || mode === "error" || mode === "error-once") return Response.json({ error: "The Oracle cannot be reached. Check the model service, then ask again.", code: "unreachable" }, { status: 503, headers });
  if (mode === "uncertain" || mode === "uncertain-once") return Response.json({ error: "The Oracle's question could not be checked against the text, so it was set aside. Ask again.", code: "invalid_question" }, { status: 422, headers });
  const { mockQuestion } = await import("../oracle/oracle.ts");
  // Recent questions shape the next one here too, so variety can be checked without a model.
  const recent = Array.isArray(body.recent) ? body.recent.filter((r): r is { question: string; answer?: string; source?: string; facet?: string } => !!r && typeof r === "object" && typeof (r as { question?: unknown }).question === "string").slice(-16) : [];
  return Response.json(await mockQuestion(body.trialId, undefined, recent), { headers: { "Cache-Control": "no-store" } });
}

/**
 * Pythia in test mode. Every answer says it is a test and only repeats the
 * record it was handed, so the stages, the streaming, the evidence and the
 * journal can be checked without a model, and nothing can pass for a live one.
 */
export async function mockDelphi(request: Request, mode: MockMode) {
  const body = await request.json().catch(() => null) as { kind?: string; context?: { focus?: { trial?: TrialId; facts?: string[] } | null; voyage?: string[]; evidence?: { text: string }[] }; conditions?: { id: string; text: string }[] } | null;
  if (!body?.context || !["greeting", "question", "prophecy"].includes(body.kind ?? "")) return Response.json({ error: "Ask a question of up to 300 characters." }, { status: 400 });
  if (mode === "offline") return Response.json({ error: "The model is not reachable. Check that it is running, then ask again.", code: "unreachable" }, { status: 503 });
  const { eventStream } = await import("../delphi/pythia.ts");
  const c = body.context, evidence = (c.evidence ?? []).map(e => e.text).slice(0, 4), started = performance.now();
  const response = eventStream(async emit => {
    try {
      emit({ type: "stage", stage: "consulting", facts: evidence.length });
      await wait(500, request.signal);
      emit({ type: "stage", stage: "interpreting", attempt: 1 });
      await wait(mode === "slow" ? SLOW_MS : 1400, request.signal);
      if (mode === "error" || mode === "error-once") { emit({ type: "error", code: "unreachable", error: "The model is not reachable. Check that it is running, then ask again." }); return; }
      if (mode === "uncertain" || mode === "uncertain-once") { emit({ type: "error", code: "ungrounded", error: "The vision would not hold against your record, so it was set aside. Ask again." }); return; }
      emit({ type: "stage", stage: "revealing" });
      if (body.kind === "prophecy") {
        const sign = body.conditions?.[0] ?? null;
        emit({ type: "prophecy", prophecy: { title: "A Test Prophecy", text: `Test mode, no model was asked. ${sign ? sign.text : "No sign was offered for this trial."}`.slice(0, 190), advice: "Connect a model to hear Pythia herself.", trial: c.focus?.trial ?? "voyage", sign: sign?.id ?? null, evidence: evidence.slice(0, 3) } });
      } else {
        const facts = c.focus?.facts?.slice(0, 2) ?? c.voyage?.slice(0, 2) ?? [];
        for (const text of ["Test mode: no model was asked.", `The record handed over reads: ${facts[0] ?? "nothing yet."}`, facts[1] ?? ""].filter(Boolean)) { emit({ type: "sentence", text: text.slice(0, 220) }); await wait(350, request.signal); }
      }
      emit({ type: "done", model: "mock-ai (test mode)", ms: Math.round(performance.now() - started), evidence: body.kind === "prophecy" ? [] : evidence, withheld: 0, mock: true });
    } catch { emit({ type: "error", code: "cancelled", error: "The question was withdrawn." }); }
  });
  // As elsewhere, a "-once" failure is used up by this request; asking again succeeds.
  if (mode === "error-once" || mode === "uncertain-once") response.headers.append("Set-Cookie", mockCookie("success"));
  return response;
}

const lines = {
  bard: ["The mock bard watches the trial unfold.", "Steady now, the sea is listening.", "A test of nerve, and a test of the game."],
  rival: ["You will not pass so easily.", "I have seen this move before.", "Again, Odysseus. Again."],
};

/** Live commentary: a short canned line, or an error in the failing modes. */
export async function mockCommentary(request: Request, mode: MockMode) {
  const body = await request.json().catch(() => null) as { speaker?: "bard" | "rival"; facts?: { event?: unknown } } | null;
  const speaker = body?.speaker === "rival" ? "rival" : "bard";
  if (mode === "offline" || mode === "error") return Response.json({ error: "No model is connected." }, { status: 503 });
  await new Promise(resolve => setTimeout(resolve, mode === "slow" ? 4000 : 400));
  // In test mode the line repeats the event it was handed, so the grounding can be seen.
  const event = typeof body?.facts?.event === "string" ? body.facts.event.trim().slice(0, 120) : "";
  const pool = lines[speaker];
  const line = event ? `${speaker === "bard" ? "The bard sings:" : "Mark this:"} ${event}` : pool[Math.floor(Math.random() * pool.length)];
  return Response.json({ line, speaker }, { headers: { "Cache-Control": "no-store" } });
}
