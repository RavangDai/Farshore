import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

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
 * - Accounts are off (they need the database and mail on the internet), so
 *   progress stays in this browser.
 *
 * It is on when FARSHORE_OFFLINE=on in .env, or when switched on in Settings.
 * The switch is kept in .cache/offline.json so it survives a restart, and it
 * is applied to process.env, so every setting reads it the same way. Only a
 * server running on the player's own computer (not a production deployment)
 * can be switched from the game.
 */

export const OFFLINE_DEFAULTS = {
  url: "http://127.0.0.1:11434/v1/chat/completions",
  model: "qwen3:4b-instruct",
  embedModel: "embeddinggemma:300m",
};

export const isOffline = (env: Record<string, string | undefined> = process.env) => /^(on|1|true|yes)$/i.test(env.FARSHORE_OFFLINE?.trim() ?? "");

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
const state: SwitchState = (store[KEY] ??= { forced: process.env.FARSHORE_OFFLINE?.trim() || undefined, loaded: false });

const file = () => path.join(process.env.FARSHORE_MODEL_CACHE || path.join(process.cwd(), ".cache"), "offline.json");

/** Applies the switch saved by an earlier session, once, unless .env decides. */
function applySaved() {
  if (state.loaded) return;
  state.loaded = true;
  if (state.forced) return;
  try {
    const saved = JSON.parse(readFileSync(file(), "utf8")) as { on?: unknown };
    if (saved.on === true) process.env.FARSHORE_OFFLINE = "on";
  } catch { /* Never switched. */ }
}
applySaved();

/** Whether the game may switch the mode: a server on the player's own computer, with no FARSHORE_OFFLINE in .env. */
export function offlineSwitch(env: Record<string, string | undefined> = process.env) {
  const local = env.NODE_ENV !== "production";
  return { on: isOffline(env), forced: !!state.forced, available: local && !state.forced };
}

/** Turns the mode on or off for this server, and remembers it. */
export function setOffline(on: boolean) {
  if (state.forced) throw new Error("forced");
  if (on) process.env.FARSHORE_OFFLINE = "on"; else delete process.env.FARSHORE_OFFLINE;
  try {
    mkdirSync(path.dirname(file()), { recursive: true });
    writeFileSync(file(), JSON.stringify({ on, at: new Date().toISOString() }));
  } catch { /* It still holds until the server stops. */ }
  return offlineSwitch();
}

/** Tests only: forget what .env said and what was saved. */
export function resetOfflineForTests(forced?: string) {
  state.forced = forced;
  state.loaded = true;
}
