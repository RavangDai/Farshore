import { z } from "zod/v3";
import { checkWriteRequest, json, readJson } from "./lib/http.ts";
import { offlineConnection, offlineSwitch, setOffline } from "./lib/offline.ts";

/**
 * GET /api/offline: whether no-internet mode is on, whether the game may
 * switch it, and what it would use. POST {on}: switches it, on a server
 * running on the player's own computer only (lib/offline.ts).
 */
const input = z.object({ on: z.boolean() }).strict();

function describe() {
  const o = offlineConnection();
  return { ...offlineSwitch(), model: o.model, embedder: o.embedModel, ollama: new URL(o.url).host };
}

export async function offlineApi(request: Request): Promise<Response> {
  if (request.method === "GET") return json(describe());
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });
  const invalid = checkWriteRequest(request);
  if (invalid) return invalid;
  let data: z.infer<typeof input>;
  try { data = input.parse(await readJson(request, 200)); }
  catch { return json({ error: "Say whether no-internet mode should be on." }, 400); }
  const now = offlineSwitch();
  if (now.forced) return json({ error: "FARSHORE_OFFLINE is set in .env, so the game cannot change it. Edit .env and restart the game server.", ...describe() }, 409);
  if (!now.available) return json({ error: "No-internet mode is for a game server running on your own computer.", ...describe() }, 403);
  setOffline(data.on);
  return json(describe());
}
