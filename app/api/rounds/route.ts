import { createMemoryApi, memoryRepository } from "../../../../server/delphi/memory-api";
import { verifiedPlayer } from "../../../../server/lib/auth";
import { canonicalRequest, json } from "../../../../server/lib/http";
import { database } from "../../../../server/lib/mongodb";
import { progressRepository } from "../../../../server/lib/progress-repository";
import { accountsConfigured } from "../../../../server/lib/runtime-config";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A signed-in player's own Oracle memory: rounds, conversations, prophecies and their fates.
async function handle(request: Request) {
  if (!accountsConfigured()) return json({ error: "Accounts are being set up. The Oracle remembers you on this device.", code: "not_configured" }, 503);
  try {
    const player = await verifiedPlayer(request);
    if (!player) return json({ error: "Sign in to keep the Oracle's memory with your account." }, 401);
    const connection = await database();
    if (!connection) throw new Error("Missing database.");
    const progress = progressRepository(connection.db, connection.client, player.id);
    return await createMemoryApi(memoryRepository(connection.db, player.id, () => progress.limit("oracle-memory", 60)), player)(canonicalRequest(request));
  } catch { return json({ error: "The Oracle's memory could not be reached. It is kept on this device." }, 503); }
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
