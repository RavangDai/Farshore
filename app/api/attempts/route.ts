import { createAttemptsApi, guestCookie, guestIdOf } from "../../../server/attempts-api";
import { attemptsRepository } from "../../../server/lib/attempts-repository";
import { verifiedPlayer } from "../../../server/lib/auth";
import { canonicalRequest, json } from "../../../server/lib/http";
import { database } from "../../../server/lib/mongodb";
import { consumeLimit } from "../../../server/lib/rate-limit";
import { accountsConfigured, runtimeConfig } from "../../../server/lib/runtime-config";
import { ATTEMPT_PLAYER_HEADER } from "../../../src/lib/arcade/attempt-history";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** After a failed connection, the database is not asked again for this long: no request waits on a database that is down. */
const RETRY_MS = 30_000;
const shared = globalThis as typeof globalThis & { farshoreAttemptsDown?: { until: number; error: string } };
// The player's last five rounds of every trial, in MongoDB: a signed-in player's under their account,
// a guest's under an anonymous cookie id. Without a database (or in no-internet mode) they stay on the device.
async function handle(request: Request) {
  const config = runtimeConfig(), started = Date.now();
  if (config.offline) return json({ error: "No-internet mode: your last five rounds are kept on this device.", code: "offline" }, 503);
  if (!config.mongoUri) return json({ error: "MongoDB is not connected: your last five rounds are kept on this device.", code: "not_configured" }, 503);
  if (/<(db_)?password>/i.test(config.mongoUri)) return json({ error: "MONGODB_URI in .env still has the <db_password> placeholder: your last five rounds are kept on this device.", code: "not_configured" }, 503);
  const down = shared.farshoreAttemptsDown;
  if (down && Date.now() < down.until) return json({ error: down.error, code: "unreachable" }, 503, { "Retry-After": String(Math.ceil((down.until - Date.now()) / 1000)) });
  let connection;
  try {
    connection = await database();
    if (!connection) throw new Error("Missing database.");
    shared.farshoreAttemptsDown = undefined;
  } catch (error) {
    const auth = /auth/i.test(String((error as Error)?.message));
    const message = auth ? "MongoDB refused the user name or password in .env: your last five rounds are kept on this device." : "MongoDB could not be reached: your last five rounds are kept on this device.";
    shared.farshoreAttemptsDown = { until: Date.now() + RETRY_MS, error: message };
    return json({ error: message, code: "unreachable" }, 503, { "Server-Timing": `db;dur=${Date.now() - started}` });
  }
  try {
    const player = accountsConfigured() ? await verifiedPlayer(request) : null;
    const expected = request.headers.get(ATTEMPT_PLAYER_HEADER);
    if (expected && expected !== (player ? `user:${player.id}` : "guest")) {
      return json({ error: "The session changed. Reload Farshore to sync your rounds." }, 409);
    }
    const known = guestIdOf(request), guest = player ? null : known ?? crypto.randomUUID();
    const playerId = player ? `user:${player.id}` : `guest:${guest}`;
    const repository = attemptsRepository(connection.db, playerId, () => consumeLimit(connection.db, `attempts:${playerId}`, 60));
    const headers: Record<string, string> = { "Server-Timing": `db;dur=${Date.now() - started}`, ...(guest && !known ? { "Set-Cookie": guestCookie(guest, new URL(request.url).protocol === "https:") } : {}) };
    return await createAttemptsApi(repository, player ? "account" : "guest", headers)(canonicalRequest(request));
  } catch { return json({ error: "MongoDB could not be reached: your last five rounds are kept on this device.", code: "unreachable" }, 503); }
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
