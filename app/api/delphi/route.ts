import { GET as get } from "../../../server/arcade";
import { POST as post } from "../../../server/delphi/pythia";
import { modelApi } from "../../../server/lib/model-api";
export const dynamic = "force-dynamic";
// The Oracle of Delphi: Pythia's answers and prophecies, streamed as newline-delimited JSON (server/delphi).
export const GET = modelApi(get, post, { bucket: "delphi", perMinute: 12, maxBytes: 24_000 });
export const POST = GET;
