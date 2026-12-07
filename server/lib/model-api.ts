import { verifiedPlayer } from "./auth";
import { database } from "./mongodb";
import { modelConnection } from "./ai-account";
import { progressRepository } from "./progress-repository";
import { runtimeConfig } from "./runtime-config";
import { noAiReply } from "./offline";
import { deploymentReply } from "./deployment";
import { canonicalRequest, checkWriteRequest, json, readJson } from "./http";
import { mockAthena, mockCommentary, mockDecision, mockDelphi, mockMode, mockOracle, mockStatus, mockStrategy } from "./mock-ai";
import type { ModelConnection } from "../turn";
type Get = (connection?: ModelConnection) => Promise<Response>;
type Post = (request: Request, connection?: ModelConnection) => Promise<Response>;
/** Live commentary asks far more often than strategy preparation, so it has its own budget. */
export function modelApi(get: Get, post: Post, limits: { bucket: string; perMinute: number; maxBytes?: number } = { bucket: "model", perMinute: 6 }) {
  return async (request: Request) => {
    // The online edition has no model at all (lib/deployment.ts): answered before the body, the session or the database.
    const hosted = deploymentReply(request.method);
    if (hosted) return hosted;
    request = canonicalRequest(request);
    if (request.method === "POST") {
      const invalid = checkWriteRequest(request); if (invalid) return invalid;
      try { const body = await readJson(request, limits.maxBytes ?? 6000); request = new Request(request.url, { method: "POST", headers: request.headers, body: JSON.stringify(body), signal: request.signal }); }
      catch (error) { return json({ error: error instanceof Error && error.message === "large_body" ? "This request is too large." : "A valid game request is required." }, error instanceof Error && error.message === "large_body" ? 413 : 400); }
    }
    // Test mode: the mock AI service answers every state without calling a model.
    const mock = mockMode(request);
    if (mock) {
      if (request.method === "GET") return mockStatus(mock);
      const answer = { commentary: mockCommentary, decide: mockDecision, athena: mockAthena, oracle: mockOracle, delphi: mockDelphi }[limits.bucket] ?? mockStrategy;
      return answer(request, mock);
    }
    // No-AI mode (lib/offline.ts): no model job runs, wherever a model might answer.
    const off = noAiReply(request.method);
    if (off) return off;
    const config = runtimeConfig();
    try {
      const player = await verifiedPlayer(request);
      // No internet: this computer's model, even for a player whose account names a hosted provider.
      if (!player || config.offline) {
        if (config.local && config.localModelUrl && config.localModelName) {
          const connection = { url: config.localModelUrl, model: config.localModelName, key: config.localModelKey };
          return request.method === "GET" ? get(connection) : post(request, connection);
        }
        return request.method === "GET" ? json({ aiConfigured: false, aiAvailable: false, message: "No AI rival is connected. Sign in and add your AI connection in Account to play." }) : json({ error: "Sign in and add an AI connection in Account to play." }, 401);
      }
      const connection = await database(); if (!connection) throw new Error("Missing database.");
      if (!await progressRepository(connection.db, connection.client, player.id).limit(request.method === "GET" ? "model-check" : limits.bucket, request.method === "GET" ? 8 : limits.perMinute)) return json({ error: "Too many model requests. Wait a minute and retry." }, 429, { "Retry-After": "60" });
      const model = await modelConnection(connection.db, player.id);
      return request.method === "GET" ? get(model) : post(request, model);
    } catch { return json({ error: "The AI connection is unavailable. Check your account settings and try again." }, 503); }
  };
}
