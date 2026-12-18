import { json } from "./http.ts";

/**
 * Where this game server runs, set by FARSHORE_DEPLOYMENT_MODE.
 *
 * - "online": the hosted build (Vercel). No generative AI of any kind: no
 *   language model, no Ollama, Kaggle or Colab, no AI API keys, no Kokoro
 *   voice and no Oracle library search. Every trial starts straight away,
 *   with no Oracle's question and no commentary; Pythia's temple is closed.
 *   The rivals play by the game's own rules, the Lotus race and hunt keep
 *   their trained PPO rival (it runs in the player's browser), and the AI Lab
 *   keeps its charts. Narration, voices and music are the recorded ones.
 *   Accounts and saved progress still use MongoDB.
 * - "arcade": FARSHORE ARCADE, the eight trials alone (the Docker image's
 *   default). Everything "online" leaves out, and also the story campaign
 *   (/odyssey) and the open world (/open-world): both routes send players to
 *   the trials, and the menu offers neither. Guests only: no accounts, and no
 *   database is read even if one is set. Progress and the last five rounds stay
 *   in the player's browser.
 * - unset (or "local"): the full game on the player's own computer, with every
 *   AI feature, the no-internet switches and the built-in voice.
 *
 * The same code runs all three: only the environment differs, read when a
 * request is served. The page hands the mode to the interface (app/page.tsx),
 * and app/layout.tsx marks <html data-deployment>.
 */
export type DeploymentMode = "arcade" | "online" | "local";

type Env = Record<string, string | undefined>;

export function deploymentMode(env: Env = process.env): DeploymentMode {
  const mode = env.FARSHORE_DEPLOYMENT_MODE?.trim().toLowerCase();
  return mode === "online" || mode === "arcade" ? mode : "local";
}

/** A hosted build ("online" or "arcade"): no generative AI anywhere. */
export const isOnlineDeployment = (env: Env = process.env) => deploymentMode(env) !== "local";

/** FARSHORE ARCADE: the hosted trials alone, for guests, with no campaign, open world or accounts. */
export const isArcadeEdition = (env: Env = process.env) => deploymentMode(env) === "arcade";

export const DEPLOYMENT_MESSAGE = "This is the online edition of FARSHORE: every trial starts straight away. The rivals play by the game's rules, and the Lotus race and hunt keep their trained rival, which runs in your browser.";

/** What the no-internet switches report in the online edition: off, and not for the game to change. */
export const DEPLOYMENT_SWITCH = { on: false, forced: true, available: false, ai: false } as const;

/**
 * What every model route answers in the online edition, or null to go on. A
 * status with no model, which the client reads as "play without AI"
 * (src/lib/ai/offline.ts, playsWithoutModel), and 404 for every job. Neither
 * touches the database, the player's session or any model service.
 */
export function deploymentReply(method: string, env: Env = process.env): Response | null {
  if (!isOnlineDeployment(env)) return null;
  return method === "GET" || method === "HEAD"
    ? json({ aiConfigured: false, aiAvailable: false, noAi: true, deployment: "online", offline: DEPLOYMENT_SWITCH, model: null, commentary: null, oracle: null, embedder: null, reranker: null, message: DEPLOYMENT_MESSAGE })
    : notInThisEdition();
}

/** A feature the online edition does not have. */
export function notInThisEdition(what = "AI features") {
  return json({ error: `${what} are not part of the online edition.`, code: "not_in_online_edition" }, 404);
}
