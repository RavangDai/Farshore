/**
 * No-internet mode, as the client sees it: whether it is on, whether the game
 * may switch it, and whether .env decides (server/lib/offline.ts). `ai` is
 * false in no-AI mode ("No AI, no internet"), which is no internet too.
 */
export type OfflineSwitch = { on: boolean; forced: boolean; available: boolean; ai: boolean };

/**
 * True when the trials are played without AI: no-AI mode is on, or
 * no-internet mode is on and no model answers on this computer. Then the
 * Oracle asks nothing, nobody comments, and the rivals play by the game's
 * rules as always. Online, an unreachable model still holds every trial; in
 * no-internet mode a model answering here brings the AI back.
 */
export function playsWithoutModel(status: "checking" | "online" | "offline", offline: OfflineSwitch | undefined): boolean {
  if (offline?.ai === false) return status !== "checking";
  return status === "offline" && offline?.on === true;
}

/** The switch from a status reply, or undefined if the server did not report one. */
export function readOfflineSwitch(value: unknown): OfflineSwitch | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  return typeof v.on === "boolean" ? { on: v.on, forced: v.forced === true, available: v.available === true, ai: v.ai !== false } : undefined;
}
