import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// The switch is saved under FARSHORE_MODEL_CACHE: a fresh folder, set before anything loads it.
const cache = mkdtempSync(path.join(os.tmpdir(), "farshore-offline-"));
process.env.FARSHORE_MODEL_CACHE = cache;
delete process.env.FARSHORE_OFFLINE;
const { OFFLINE_DEFAULTS, isOffline, offlineConnection, offlineSwitch, resetOfflineForTests } = await import("../server/lib/offline.ts");
const { embeddingConfig, rerankConfig } = await import("../server/oracle/config.ts");
const { voiceConfig } = await import("../server/voice.ts");
const { accountsConfigured, runtimeConfig } = await import("../server/lib/runtime-config.ts");
const { offlineApi } = await import("../server/offline-api.ts");
const { GET: arcadeGET } = await import("../server/arcade.ts");
const { retrieve, setOracleEmbedder, setSimilarityModel } = await import("../server/oracle/retrieval.ts");

const KAGGLE = { FARSHORE_MODEL_URL: "https://abc.trycloudflare.com/v1/chat/completions", FARSHORE_MODEL_NAME: "qwen3.5:27b", FARSHORE_API_KEY: "secret", FARSHORE_EMBED_MODEL: "qwen3-embedding:4b", FARSHORE_RERANK_MODEL: "BAAI/bge-reranker-v2-m3", FARSHORE_TTS_URL: "https://abc.trycloudflare.com/v1/audio/speech" };

/** Runs `fn` with process.env changed, then puts it back. */
async function withEnv(change, fn) {
  const old = { ...process.env };
  for (const [k, v] of Object.entries(change)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  try { return await fn(); } finally {
    for (const k of Object.keys(process.env)) if (!(k in old)) delete process.env[k];
    Object.assign(process.env, old);
  }
}
const post = (body, origin = "http://localhost:3000") => new Request("http://localhost:3000/api/offline", { method: "POST", headers: { "Content-Type": "application/json", origin }, body: JSON.stringify(body) });

test("offline, every service is this computer's: Ollama's model and embeddings, no reranker, the built-in voice", () => {
  const env = { ...KAGGLE, FARSHORE_OFFLINE: "on" };
  assert.equal(isOffline(env), true);
  assert.equal(isOffline(KAGGLE), false);
  assert.deepEqual(embeddingConfig(env), { url: "http://127.0.0.1:11434/v1/embeddings", model: "embeddinggemma:300m", key: "" });
  assert.equal(rerankConfig(env), null, "Ollama serves no reranker");
  assert.equal(voiceConfig(env).engine, "builtin", "never the remote speech server");
  assert.equal(voiceConfig({ ...env, FARSHORE_TTS: "browser" }).engine, "browser");
  // Online, the same settings reach the internet as before.
  assert.equal(embeddingConfig(KAGGLE).url, "https://abc.trycloudflare.com/v1/embeddings");
  assert.equal(rerankConfig(KAGGLE).model, "BAAI/bge-reranker-v2-m3");
  assert.equal(voiceConfig(KAGGLE).engine, "remote");
  // Its own model and address can be named.
  const named = offlineConnection({ FARSHORE_OFFLINE_URL: "http://127.0.0.1:8080/v1/chat/completions", FARSHORE_OFFLINE_MODEL: "llama3.2:3b", FARSHORE_OFFLINE_EMBED_MODEL: "nomic-embed-text" });
  assert.deepEqual(named, { url: "http://127.0.0.1:8080/v1/chat/completions", model: "llama3.2:3b", embedUrl: "http://127.0.0.1:8080/v1/embeddings", embedModel: "nomic-embed-text" });
  assert.equal(OFFLINE_DEFAULTS.model, "qwen3:4b-instruct");
});

test("offline, guests play with Ollama here, whatever FARSHORE_MODEL_URL says, and accounts stay on", async () => {
  await withEnv({ ...KAGGLE, FARSHORE_OFFLINE: "on", MONGODB_URI: "mongodb+srv://example", BETTER_AUTH_SECRET: "x".repeat(40), BETTER_AUTH_URL: "http://localhost:3000", GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" }, async () => {
    const c = runtimeConfig();
    assert.equal(c.offline, true);
    assert.equal(c.localModelUrl, "http://127.0.0.1:11434/v1/chat/completions");
    assert.equal(c.localModelName, "qwen3:4b-instruct");
    assert.equal(c.localModelKey, "", "the Kaggle key never leaves for Ollama");
    // Accounts use the player's own database in every mode; modelApi (server/lib/model-api.ts)
    // still hands every model request this local connection, signed in or not.
    assert.equal(c.mongoUri, "mongodb+srv://example");
    assert.equal(accountsConfigured(), true, "signing in is the player's own choice");
  });
});

test("the status says no-internet mode is on, and names Ollama's model", async () => {
  const old = globalThis.fetch, asked = [];
  globalThis.fetch = async url => { asked.push(String(url)); return Response.json({ data: [{ id: "qwen3:4b-instruct" }] }); };
  try {
    await withEnv({ ...KAGGLE, FARSHORE_OFFLINE: "on" }, async () => {
      const status = await (await arcadeGET(runtimeConfig().localModelUrl && { url: runtimeConfig().localModelUrl, model: runtimeConfig().localModelName, key: "" })).json();
      assert.equal(status.aiAvailable, true);
      assert.equal(status.model, "qwen3:4b-instruct");
      assert.equal(status.commentary, "qwen3:4b-instruct", "not the Kaggle commentary model");
      assert.equal(status.oracle, "qwen3:4b-instruct");
      assert.equal(status.embedder, "embeddinggemma:300m");
      assert.equal(status.reranker, null);
      assert.equal(status.offline.on, true);
      assert.match(status.message, /No-internet mode/);
      assert.ok(asked.every(u => u.startsWith("http://127.0.0.1:11434/")), asked.join(", "));
    });
    // Online with an unreachable remote service, the status suggests the switch.
    globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
    await withEnv({ ...KAGGLE, FARSHORE_OFFLINE: undefined }, async () => {
      const status = await (await arcadeGET()).json();
      assert.equal(status.aiAvailable, false);
      assert.match(status.message, /Turn on No-internet mode in Settings/);
    });
  } finally { globalThis.fetch = old; }
});

test("offline with no model on this computer, the trials play without AI", async () => {
  const { playsWithoutModel, readOfflineSwitch } = await import("../src/lib/ai/offline.ts");
  const old = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  try {
    await withEnv({ ...KAGGLE, FARSHORE_OFFLINE: "on" }, async () => {
      const status = await (await arcadeGET({ url: runtimeConfig().localModelUrl, model: runtimeConfig().localModelName, key: "" })).json();
      assert.equal(status.aiAvailable, false);
      assert.equal(status.offline.on, true);
      assert.match(status.message, /without AI/, status.message);
      assert.match(status.message, /qwen3:4b-instruct/, "says which model would bring the AI back");
      assert.equal(playsWithoutModel("offline", readOfflineSwitch(status.offline)), true);
    });
  } finally { globalThis.fetch = old; }
  const on = { on: true, forced: false, available: true }, off = { on: false, forced: false, available: true };
  // Online, an unreachable model still blocks the trials; and nothing starts while the check runs.
  assert.equal(playsWithoutModel("offline", off), false);
  assert.equal(playsWithoutModel("offline", undefined), false);
  assert.equal(playsWithoutModel("checking", on), false);
  // A model answering on this computer plays with the AI, as before.
  assert.equal(playsWithoutModel("online", on), false);
});

test("the game switches the mode on a server on this computer, remembers it, and cannot override .env", async () => {
  resetOfflineForTests(undefined);
  await withEnv({ FARSHORE_OFFLINE: undefined, NODE_ENV: undefined }, async () => {
    const before = await (await offlineApi(new Request("http://localhost:3000/api/offline"))).json();
    assert.deepEqual({ on: before.on, forced: before.forced, available: before.available }, { on: false, forced: false, available: true });
    assert.equal(before.model, "qwen3:4b-instruct");
    assert.equal((await offlineApi(post({ on: true }, "https://example.com"))).status, 403, "only from the game itself");
    assert.equal((await offlineApi(post({ on: "yes" }))).status, 400);
    const on = await offlineApi(post({ on: true }));
    assert.equal(on.status, 200);
    assert.equal((await on.json()).on, true);
    assert.equal(process.env.FARSHORE_OFFLINE, "on", "every setting reads it at once");
    assert.equal(JSON.parse(readFileSync(path.join(cache, "offline.json"), "utf8")).on, true, "kept for the next start");
    const off = await (await offlineApi(post({ on: false }))).json();
    assert.equal(off.on, false);
    assert.equal(process.env.FARSHORE_OFFLINE, undefined);
  });
  await withEnv({ NODE_ENV: "production", FARSHORE_OFFLINE: undefined }, async () => {
    assert.equal((await offlineApi(post({ on: true }))).status, 403, "a hosted server cannot be switched by a player");
    assert.equal(offlineSwitch().available, false);
  });
  resetOfflineForTests("on");
  try {
    await withEnv({ FARSHORE_OFFLINE: "on" }, async () => {
      const res = await offlineApi(post({ on: false }));
      assert.equal(res.status, 409);
      assert.match((await res.json()).error, /\.env/);
    });
  } finally { resetOfflineForTests(undefined); }
  assert.ok(existsSync(path.join(cache, "offline.json")));
});

test("switching the mode moves the Oracle's search to Ollama's embeddings on this computer", async () => {
  const old = globalThis.fetch, hosts = new Set();
  globalThis.fetch = async (url, init) => {
    hosts.add(new URL(String(url)).host);
    const input = JSON.parse(init.body).input;
    return Response.json({ data: input.map((t, i) => ({ index: i, embedding: [t.length % 7 + 1, (t.length * 3) % 5 + 1, 1] })) });
  };
  setOracleEmbedder(null);
  setSimilarityModel(async () => { throw new Error("not needed"); });
  try {
    await withEnv({ ...KAGGLE, FARSHORE_OFFLINE: "on", FARSHORE_INDEX_WAIT_MS: "60000" }, async () => {
      const r = await retrieve("sirens", { query: "wax in the ears of the crew" });
      assert.equal(r.mode, "hybrid");
      assert.equal(r.embedder, "embeddinggemma:300m");
      assert.equal(r.reranker, null);
    });
    assert.deepEqual([...hosts], ["127.0.0.1:11434"], "nothing left this computer");
  } finally {
    globalThis.fetch = old;
    setOracleEmbedder(null);
    setSimilarityModel(null);
  }
});

test("no AI, no internet: no model is asked, the trials start straight away, nothing leaves this computer, and off restores the no-internet switch", async () => {
  const { noAiReply, isNoAi, setAi, setOffline } = await import("../server/lib/offline.ts");
  const { playsWithoutModel, readOfflineSwitch } = await import("../src/lib/ai/offline.ts");
  resetOfflineForTests(undefined);
  await withEnv({ ...KAGGLE, FARSHORE_OFFLINE: undefined, FARSHORE_NO_AI: undefined, NODE_ENV: undefined, MONGODB_URI: "mongodb+srv://example" }, async () => {
    assert.equal(noAiReply("GET"), null, "with the AI on, every model route goes on as before");
    assert.equal(runtimeConfig().mongoUri, "mongodb+srv://example");
    const res = await offlineApi(post({ ai: false }));
    assert.equal(res.status, 200);
    const sw = await res.json();
    assert.deepEqual({ on: sw.on, ai: sw.ai }, { on: true, ai: false });
    assert.equal(isNoAi(), true);
    assert.equal(isOffline(), true, "no AI is no internet too");
    assert.equal(process.env.FARSHORE_OFFLINE, undefined, "the no-internet switch keeps its own setting");
    assert.equal(JSON.parse(readFileSync(path.join(cache, "offline.json"), "utf8")).ai, false, "kept for the next start");
    // No AI service and no speech server; the player's own database stays for accounts and saved rounds.
    assert.equal(runtimeConfig().mongoUri, "mongodb+srv://example");
    assert.equal(voiceConfig().engine, "builtin");
    // And no model is asked, not even one answering on this computer.
    const old = globalThis.fetch, asked = [];
    globalThis.fetch = async url => { asked.push(String(url)); return Response.json({ data: [{ id: "qwen3:4b-instruct" }] }); };
    try {
      const status = await noAiReply("GET").json();
      assert.equal(status.aiAvailable, false);
      assert.equal(status.noAi, true);
      assert.match(status.message, /No AI, no internet/);
      assert.equal(noAiReply("POST").status, 503, "every model job is refused");
      assert.deepEqual(asked, []);
      assert.equal(playsWithoutModel("offline", readOfflineSwitch(status.offline)), true, "every trial starts with no Oracle's question");
    } finally { globalThis.fetch = old; }
    // Off again: back to whatever the no-internet switch said.
    const back = await (await offlineApi(post({ ai: true }))).json();
    assert.deepEqual({ on: back.on, ai: back.ai }, { on: false, ai: true });
    setOffline(true); setAi(false); setAi(true);
    assert.equal(offlineSwitch().on, true, "no-internet mode stays on when it was on before");
    setOffline(false);
    assert.equal((await offlineApi(post({}))).status, 400, "a switch must be named");
  });
  // A database on this computer is still this computer.
  await withEnv({ FARSHORE_OFFLINE: "on", MONGODB_URI: "mongodb://127.0.0.1:27017/?replicaSet=rs0" }, async () => assert.equal(runtimeConfig().mongoUri, "mongodb://127.0.0.1:27017/?replicaSet=rs0"));
  // While the status is still being checked, nothing starts; an older server without the field keeps the AI.
  assert.equal(playsWithoutModel("checking", { on: true, forced: false, available: true, ai: false }), false);
  assert.equal(readOfflineSwitch({ on: false, forced: false, available: true }).ai, true);
});
