/**
 * No-internet mode, as the client sees it: whether it is on, whether the game
 * may switch it, and whether .env decides (server/lib/offline.ts).
 */
export type OfflineSwitch = { on: boolean; forced: boolean; available: boolean };

/** The switch from a status reply, or undefined if the server did not report one. */
export function readOfflineSwitch(value: unknown): OfflineSwitch | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  return typeof v.on === "boolean" ? { on: v.on, forced: v.forced === true, available: v.available === true } : undefined;
}
