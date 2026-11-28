import { offlineApi } from "../../../server/offline-api";
import { canonicalRequest } from "../../../server/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// No-internet mode: everything on this computer (server/lib/offline.ts).
export const GET = (request: Request) => offlineApi(canonicalRequest(request));
export const POST = GET;
