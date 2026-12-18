/**
 * Where this game server runs, set by FARSHORE_DEPLOYMENT_MODE.
 *
 * FARSHORE has no AI model of any kind in any mode: no language model, no
 * model server, no API keys, no synthesized voice and no trained policy. The
 * rivals and guardians play by the game's own rules, in the player's browser.
 *
 * - "online": the hosted build. Accounts and saved progress use MongoDB.
 * - "arcade": FARSHORE ARCADE, the eight trials alone (the Docker image's
 *   default). The story campaign and the open world are left out: both
 *   routes send players to the trials, and the menu offers neither. Guests
 *   only: no accounts, and no database is read even if one is set. Progress
 *   and the last five rounds stay in the player's browser.
 * - unset (or "local"): the full game on the player's own computer.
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

/** A hosted build ("online" or "arcade"). */
export const isOnlineDeployment = (env: Env = process.env) => deploymentMode(env) !== "local";

/** FARSHORE ARCADE: the hosted trials alone, for guests, with no campaign, open world or accounts. */
export const isArcadeEdition = (env: Env = process.env) => deploymentMode(env) === "arcade";
