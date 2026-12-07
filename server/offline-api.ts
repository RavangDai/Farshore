import { z } from "zod/v3";
import { checkWriteRequest, json, readJson } from "./lib/http.ts";
import { offlineConnection, offlineSwitch, setAi, setOffline } from "./lib/offline.ts";
import { isOnlineDeployment, notInThisEdition } from "./lib/deployment.ts";

/**
 * GET /api/offline: whether no-internet mode and no-AI mode are on, whether
 * the game may switch them, and what no-internet mode would use. POST {on}
 * switches no-internet mode, {ai} no-AI mode (ai: false is no AI and no
 * internet), on a server running on the player's own computer only
 * (lib/offline.ts).
 */
const input = z.object({ on: z.boolean().optional(), ai: z.boolean().optional() }).strict().refine(v => v.on !== undefined || v.ai !== undefined);

function describe() {
  const o = offlineConnection();
  return { ...offlineSwitch(), model: o.model, embedder: o.embedModel, ollama: new URL(o.url).host };
}

export async function offlineApi(request: Request): Promise<Response> {
  if (isOnlineDeployment()) return notInThisEdition("The no-internet and no-AI switches");
  if (request.method === "GET") return json(describe());
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });
  const invalid = checkWriteRequest(request);
  if (invalid) return invalid;
  let data: z.infer<typeof input>;
  try { data = input.parse(await readJson(request, 200)); }
  catch { return json({ error: "Say whether no-internet mode (on) or the AI (ai) should be on." }, 400); }
  const now = offlineSwitch();
  if (now.forced) return json({ error: "FARSHORE_OFFLINE or FARSHORE_NO_AI is set in .env, so the game cannot change it. Edit .env and restart the game server.", ...describe() }, 409);
  if (!now.available) return json({ error: "No-internet and no-AI mode are for a game server running on your own computer.", ...describe() }, 403);
  if (data.on !== undefined) setOffline(data.on);
  if (data.ai !== undefined) setAi(data.ai);
  return json(describe());
}
