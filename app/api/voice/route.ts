import { canonicalRequest, checkWriteRequest, json } from "../../../server/lib/http";
import { isOnlineDeployment, notInThisEdition } from "../../../server/lib/deployment";
export const dynamic = "force-dynamic";
// The built-in voice (Kokoro) is loaded only when the route is used, and never in the online
// edition, which speaks with the game's recorded voices alone (server/lib/deployment.ts).
const voice = () => import("../../../server/voice");
export async function GET() {
  if (isOnlineDeployment()) return json({ neural: false, engine: "none", ready: false, deployment: "online" });
  return (await voice()).GET();
}
export async function POST(request: Request) {
  if (isOnlineDeployment()) return notInThisEdition("Spoken AI voices");
  request = canonicalRequest(request);
  return checkWriteRequest(request) || (await voice()).POST(request);
}
