import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { json } from "./http.ts";
import { DEPLOYMENT_SWITCH, isOnlineDeployment } from "./deployment.ts";

/**
 * No-internet mode: the game server on this computer reaches nothing beyond it.
 *
 * - Every model job (rival preparation, commentary, the Oracle's questions,
 *   Pythia) goes to Ollama on this computer, whatever FARSHORE_MODEL_URL says,
 *   with one model for every job (FARSHORE_OFFLINE_MODEL, qwen3:4b-instruct
 *   by default).
 * - The Oracle's library is already bundled; it is searched with Ollama's
 *   embeddings (FARSHORE_OFFLINE_EMBED_MODEL, embeddinggemma:300m) and no
 *   reranker.
 * - The voice is the built-in Kokoro, never a remote speech server, and model
 *   files load from .cache only, without downloading.
 * - Accounts and the last five rounds still use the player's own database
 *   (MONGODB_URI), when one is set: signing in is the player's own choice.
 *
 * It is on when FARSHORE_OFFLINE=on in .env, or when switched on in Settings.
 *
 * No-AI mode (FARSHORE_NO_AI, "No AI, no internet" in Settings) goes further:
 * no internet as above, and no model at all, even one answering here. Every
 * model route refuses (model-api.ts), so the trials start straight away with
 * no Oracle's question and no commentary, the rivals playing by the game's
 * rules as always. It implies no-internet mode, but keeps its own switch, so
 * turning it off returns to whatever the no-internet switch said.
 *
 * Both switches are kept in .cache/offline.json so they survive a restart, and
 * applied to process.env, so every setting reads them the same way. Only a
 * server running on the player's own computer (not a production deployment)
 * can be switched from the game.
 *
 * The online edition (FARSHORE_DEPLOYMENT_MODE=online, lib/deployment.ts) has
 * neither switch: it has no AI at all and uses the internet for its database,
 * so both read as off there, whatever .env or the saved file says.
 */

export const OFFLINE_DEFAULTS = {
  url: "http://127.0.0.1:11434/v1/chat/completions",
  model: "qwen3:4b-instruct",
  embedModel: "embeddinggemma:300m",
};

const yes = (v: string | undefined) => /^(on|1|true|yes)$/i.test(v?.trim() ?? "");
/** No AI and no internet: no model job is run, wherever a model might answer. */
export const isNoAi = (env: Record<string, string | undefined> = process.env) => !isOnlineDeployment(env) && yes(env.FARSHORE_NO_AI);
/** No internet: nothing beyond this computer. No-AI mode is no internet too. */
export const isOffline = (env: Record<string, string | undefined> = process.env) => !isOnlineDeployment(env) && (yes(env.FARSHORE_OFFLINE) || isNoAi(env));

/** Where everything goes in no-internet mode. */
export function offlineConnection(env: Record<string, string | undefined> = process.env) {
  const url = env.FARSHORE_OFFLINE_URL?.trim() || OFFLINE_DEFAULTS.url;
  return {
    url,
    model: env.FARSHORE_OFFLINE_MODEL?.trim() || OFFLINE_DEFAULTS.model,
    embedUrl: url.replace(/\/chat\/completions\/?$/, "/embeddings"),
    embedModel: env.FARSHORE_OFFLINE_EMBED_MODEL?.trim() || OFFLINE_DEFAULTS.embedModel,
  };
}

type SwitchState = { forced: string | undefined; loaded: boolean };
const KEY = Symbol.for("farshore.offline");
const store = globalThis as unknown as Record<symbol, SwitchState | undefined>;
// What .env said before the saved switch was applied: a value there cannot be switched from the game.
const state: SwitchState = (store[KEY] ??= { forced: process.env.FARSHORE_OFFLINE?.trim() || process.env.FARSHORE_NO_AI?.trim() || undefined, loaded: false });

const file = () => path.join(process.env.FARSHORE_MODEL_CACHE || path.join(process.cwd(), ".cache"), "offline.json");

/** Applies the switch saved by an earlier session, once, unless .env decides. */
function applySaved() {
  if (state.loaded) return;
  state.loaded = true;
  if (state.forced || isOnlineDeployment()) return;
  try {
    const saved = JSON.parse(readFileSync(file(), "utf8")) as { on?: unknown; ai?: unknown };
    if (saved.on === true) process.env.FARSHORE_OFFLINE = "on";
    if (saved.ai === false) process.env.FARSHORE_NO_AI = "on";
  } catch { /* Never switched. */ }
}
applySaved();

/**
 * Whether the game may switch the modes: a server on the player's own computer,
 * with neither FARSHORE_OFFLINE nor FARSHORE_NO_AI in .env. `on` is no
 * internet for any reason; `ai` is false in no-AI mode.
 */
export function offlineSwitch(env: Record<string, string | undefined> = process.env) {
  if (isOnlineDeployment(env)) return { ...DEPLOYMENT_SWITCH };
  const local = env.NODE_ENV !== "production";
  return { on: isOffline(env), forced: !!state.forced, available: local && !state.forced, ai: !isNoAi(env) };
}

function save() {
  try {
    mkdirSync(path.dirname(file()), { recursive: true });
    writeFileSync(file(), JSON.stringify({ on: yes(process.env.FARSHORE_OFFLINE), ai: !isNoAi(), at: new Date().toISOString() }));
  } catch { /* It still holds until the server stops. */ }
}

/** Turns no-internet mode on or off for this server, and remembers it. */
export function setOffline(on: boolean) {
  if (state.forced || isOnlineDeployment()) throw new Error("forced");
  if (on) process.env.FARSHORE_OFFLINE = "on"; else delete process.env.FARSHORE_OFFLINE;
  save();
  return offlineSwitch();
}

/** Turns the AI off (no-AI mode, which is also no internet) or back on, and remembers it. */
export function setAi(ai: boolean) {
  if (state.forced || isOnlineDeployment()) throw new Error("forced");
  if (ai) delete process.env.FARSHORE_NO_AI; else process.env.FARSHORE_NO_AI = "on";
  save();
  return offlineSwitch();
}

export const NO_AI_MESSAGE = "No AI, no internet: every trial starts straight away, with no Oracle's question and no commentary, and Pythia is silent. The rivals play by the game's rules as always; the Lotus race and hunt keep their trained rival, which runs in your browser.";

/**
 * What every model route (model-api.ts) answers in no-AI mode, or null to go
 * on: a status with no model, which the client reads as "play without AI"
 * (src/lib/ai/offline.ts, playsWithoutModel), and a refusal for every job.
 */
export function noAiReply(method: string): Response | null {
  if (!isNoAi()) return null;
  return method === "GET"
    ? json({ aiConfigured: false, aiAvailable: false, noAi: true, offline: offlineSwitch(), model: null, commentary: null, oracle: null, embedder: null, reranker: null, message: NO_AI_MESSAGE })
    : json({ error: "The AI is off (No AI, no internet in Settings)." }, 503);
}

/** Tests only: forget what .env said and what was saved. */
export function resetOfflineForTests(forced?: string) {
  state.forced = forced;
  state.loaded = true;
}
