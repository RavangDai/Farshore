import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// The online edition (FARSHORE_DEPLOYMENT_MODE=online, server/lib/deployment.ts): the hosted build with no generative AI.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = mkdtempSync(path.join(os.tmpdir(), "farshore-deploy-"));
process.env.FARSHORE_MODEL_CACHE = cache;
for (const k of ["FARSHORE_DEPLOYMENT_MODE", "FARSHORE_OFFLINE", "FARSHORE_NO_AI"]) delete process.env[k];
const { deploymentMode, deploymentReply, isArcadeEdition, isOnlineDeployment } = await import("../server/lib/deployment.ts");
const { isNoAi, isOffline, offlineSwitch, resetOfflineForTests, setAi, setOffline } = await import("../server/lib/offline.ts");
const { accountsConfigured, authMethods, runtimeConfig } = await import("../server/lib/runtime-config.ts");
const { offlineApi } = await import("../server/offline-api.ts");
const { playsWithoutModel, readOfflineSwitch } = await import("../src/lib/ai/offline.ts");

// Every AI setting a developer's .env might hold, which the online edition must never use.
const AI_ENV = {
  FARSHORE_MODEL_URL: "https://abc.trycloudflare.com/v1/chat/completions", FARSHORE_MODEL_NAME: "qwen3.5:9b", FARSHORE_API_KEY: "secret",
  FARSHORE_COMMENTARY_MODEL: "qwen3.5:4b", FARSHORE_ORACLE_MODEL: "qwen3.5:9b", FARSHORE_PYTHIA_MODEL: "qwen3.5:9b",
  FARSHORE_EMBED_URL: "https://abc.trycloudflare.com/v1/embeddings", FARSHORE_EMBED_MODEL: "embeddinggemma:300m", FARSHORE_RERANK_URL: "https://abc.trycloudflare.com/v1/rerank",
  FARSHORE_TTS_URL: "https://abc.trycloudflare.com/v1/audio/speech",
};
const ACCOUNTS = { MONGODB_URI: "mongodb+srv://example", BETTER_AUTH_SECRET: "x".repeat(40), BETTER_AUTH_URL: "https://farshore.example", SMTP_HOST: "smtp.example", MAIL_FROM: "FARSHORE <no-reply@farshore.example>" };

/** Runs `fn` with process.env changed, then puts it back. */
async function withEnv(change, fn) {
  const old = { ...process.env };
  for (const [k, v] of Object.entries(change)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  try { return await fn(); } finally {
    for (const k of Object.keys(process.env)) if (!(k in old)) delete process.env[k];
    Object.assign(process.env, old);
  }
}

test("FARSHORE_DEPLOYMENT_MODE=online picks the online edition; anything else is the local game", () => {
  assert.equal(deploymentMode({}), "local");
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: "online" }), "online");
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: " Online " }), "online");
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: "local" }), "local");
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: "" }), "local");
  assert.equal(isOnlineDeployment({ FARSHORE_DEPLOYMENT_MODE: "online" }), true);
});

test("FARSHORE_DEPLOYMENT_MODE=arcade picks FARSHORE ARCADE: hosted, with no AI, and the trials alone", () => {
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: "arcade" }), "arcade");
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: " Arcade " }), "arcade");
  assert.equal(isOnlineDeployment({ FARSHORE_DEPLOYMENT_MODE: "arcade" }), true, "everything the online edition leaves out, the arcade does too");
  assert.equal(isArcadeEdition({ FARSHORE_DEPLOYMENT_MODE: "arcade" }), true);
  assert.equal(isArcadeEdition({ FARSHORE_DEPLOYMENT_MODE: "online" }), false, "the online edition keeps the Odyssey, the open world and accounts");
  assert.equal(isArcadeEdition({}), false);
  assert.equal(isOnlineDeployment({}), false);
});

test("arcade, guests only: no model, database, sign-in or mail is read, whatever the environment holds", async () => {
  resetOfflineForTests(undefined);
  await withEnv({ ...AI_ENV, ...ACCOUNTS, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", FARSHORE_OFFLINE: "on", FARSHORE_NO_AI: "on", NODE_ENV: "production", FARSHORE_DEPLOYMENT_MODE: "arcade" }, async () => {
    const c = runtimeConfig();
    assert.equal(c.deployment, "arcade");
    assert.equal(c.local, false);
    assert.equal(c.offline, false);
    assert.equal(c.localModelUrl, undefined);
    assert.equal(c.localModelKey, undefined, "the API key is never handed on");
    assert.equal(c.mongoUri, undefined, "no database: the last five rounds stay on the device");
    assert.equal(c.authSecret, undefined);
    assert.equal(c.appUrl, undefined);
    assert.deepEqual(authMethods(), { email: false, google: false });
    assert.equal(accountsConfigured(), false);
    assert.deepEqual(offlineSwitch(), { on: false, forced: true, available: false, ai: false });
    const status = deploymentReply("GET");
    assert.equal(status.status, 200);
    assert.equal((await status.json()).noAi, true);
    assert.equal(deploymentReply("POST").status, 404);
    assert.equal((await offlineApi(new Request("http://localhost:3000/api/offline"))).status, 404);
  });
});

test("arcade, the last five rounds stay on the device: nothing is sent and nothing waits to be", async () => {
  const { AttemptStore } = await import("../src/lib/arcade/attempt-store.ts");
  const { recentAttempt } = await import("../src/lib/arcade/attempt-history.ts");
  const kept = new Map();
  const storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const store = new AttemptStore("arcade-test", undefined, storage, null);
  await store.connect();
  store.record(recentAttempt({ id: "arcade-1", trial: "cyclops", at: 1_700_000_000_000, mode: "voyage", difficulty: "normal", won: true, seconds: 42, score: 900, stage: 1, adapt: 0,
    summary: { won: true, source: "ai", hits: 0, successes: 3, early: 0, late: 0, misses: 0, laneMs: [0, 0, 0], score: 900, timeMs: 42_000, difficulty: "normal" } }));
  const snap = store.snapshot();
  assert.equal(snap.history.cyclops.length, 1, "the round is kept");
  assert.equal(snap.pending, 0, "no database, so no round waits to reach one");
  assert.equal(snap.storage, "device");
  assert.equal(snap.note, "Kept on this device.");
  assert.ok(kept.get("arcade-test"), "written to the browser's storage");
});

test("arcade, the campaign and the open world send players to the trials, and the menu offers neither", () => {
  const read = file => readFileSync(path.join(root, file), "utf8");
  for (const page of ["app/odyssey/page.tsx", "app/open-world/page.tsx"]) {
    const source = read(page);
    assert.match(source, /if \(isArcadeEdition\(\)\) redirect\("\/"\);/, `${page} redirects in the arcade`);
    assert.match(source, /export const dynamic = "force-dynamic";/, `${page} reads the mode when a request is served`);
  }
  assert.match(read("app/page.tsx"), /arcadeOnly=\{isArcadeEdition\(\)\}/);
  const app = read("src/ArcadeApp.tsx");
  assert.match(app, /journeys=\{!arcadeOnly\}/, "no Odyssey, New Journey or Chapter Select");
  assert.match(app, /onOpenWorld=\{arcadeOnly \? undefined :/, "no Free Roam");
  assert.match(app, /openWorld=\{!arcadeOnly\}/, "no open-world settings");
  assert.match(app, /new AttemptStore\([^\n]*arcadeOnly \? null : undefined\)/, "no /api/attempts requests");
  const shell = read("app/online-shell.tsx");
  assert.match(shell, /if \(arcadeOnly\) \{ setSessionReady\(true\);/, "no session request");
  assert.match(shell, /mode === "arcade" && !arcadeOnly \?/, "no account chip");
});

test("online, no model connection is read from the environment, even on a development server, and accounts stay on", async () => {
  await withEnv({ ...AI_ENV, ...ACCOUNTS, FARSHORE_OFFLINE: "on", FARSHORE_NO_AI: "on", NODE_ENV: "development", FARSHORE_DEPLOYMENT_MODE: "online" }, async () => {
    const c = runtimeConfig();
    assert.equal(c.deployment, "online");
    assert.equal(c.local, false, "a hosted server, never the player's own computer");
    assert.equal(c.offline, false, "the no-internet switches are not part of the online edition");
    assert.equal(c.localModelUrl, undefined);
    assert.equal(c.localModelName, undefined);
    assert.equal(c.localModelKey, undefined, "the API key is never handed on");
    assert.equal(c.mongoUri, "mongodb+srv://example");
    assert.equal(accountsConfigured(), true, "MongoDB sign-in and saved progress stay");
  });
  // Without the mode the same development server is the local game, AI and all.
  await withEnv({ ...AI_ENV, NODE_ENV: "development", FARSHORE_DEPLOYMENT_MODE: undefined }, async () => {
    const c = runtimeConfig();
    assert.equal(c.deployment, "local");
    assert.equal(c.local, true);
    assert.equal(c.localModelUrl, AI_ENV.FARSHORE_MODEL_URL);
  });
});

test("online, the no-internet and no-AI switches read off and cannot be changed", async () => {
  resetOfflineForTests(undefined);
  await withEnv({ FARSHORE_DEPLOYMENT_MODE: "online", FARSHORE_OFFLINE: "on", FARSHORE_NO_AI: "on", NODE_ENV: "development" }, async () => {
    assert.equal(isOffline(), false);
    assert.equal(isNoAi(), false);
    assert.deepEqual(offlineSwitch(), { on: false, forced: true, available: false, ai: false });
    assert.throws(() => setOffline(true));
    assert.throws(() => setAi(true));
    const r = await offlineApi(new Request("http://localhost:3000/api/offline"));
    assert.equal(r.status, 404);
    assert.equal((await r.json()).code, "not_in_online_edition");
  });
});

test("online, a switch saved by an earlier local session is not applied", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "farshore-deploy-saved-"));
  writeFileSync(path.join(dir, "offline.json"), JSON.stringify({ on: true, ai: false }));
  const script = `const o = await import(${JSON.stringify(pathToFileURL(path.join(root, "server/lib/offline.ts")).href)});
const r = await import(${JSON.stringify(pathToFileURL(path.join(root, "server/lib/runtime-config.ts")).href)});
console.log(JSON.stringify({ off: process.env.FARSHORE_OFFLINE ?? null, noAi: process.env.FARSHORE_NO_AI ?? null, local: r.runtimeConfig().local, url: r.runtimeConfig().localModelUrl ?? null, sw: o.offlineSwitch() }));`;
  const run = mode => {
    const env = { ...process.env, FARSHORE_MODEL_CACHE: dir, NODE_ENV: "development", FARSHORE_MODEL_URL: AI_ENV.FARSHORE_MODEL_URL };
    for (const k of ["FARSHORE_OFFLINE", "FARSHORE_NO_AI", "FARSHORE_DEPLOYMENT_MODE"]) delete env[k];
    if (mode) env.FARSHORE_DEPLOYMENT_MODE = mode;
    return JSON.parse(execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script], { env, encoding: "utf8" }));
  };
  const hosted = run("online");
  assert.deepEqual(hosted, { off: null, noAi: null, local: false, url: null, sw: { on: false, forced: true, available: false, ai: false } });
  // The local game still restores it.
  const local = run();
  assert.equal(local.off, "on");
  assert.equal(local.noAi, "on");
  assert.equal(local.sw.ai, false);
});

test("online, every model route answers at once: a status with no model, and 404 for every job", async () => {
  const env = { FARSHORE_DEPLOYMENT_MODE: "online" };
  const status = deploymentReply("GET", env);
  assert.equal(status.status, 200);
  const body = await status.json();
  assert.equal(body.aiAvailable, false);
  assert.equal(body.aiConfigured, false);
  assert.equal(body.deployment, "online");
  assert.equal(body.model, null);
  // The client reads it as "play without AI" (src/lib/ai/offline.ts): every trial starts straight away.
  const sw = readOfflineSwitch(body.offline);
  assert.deepEqual(sw, { on: false, forced: true, available: false, ai: false });
  assert.equal(playsWithoutModel("offline", sw), true);
  assert.equal(playsWithoutModel("checking", sw), false);
  for (const method of ["POST", "PUT", "DELETE"]) {
    const job = deploymentReply(method, env);
    assert.equal(job.status, 404);
    assert.equal((await job.json()).code, "not_in_online_edition");
  }
  assert.equal(deploymentReply("GET", {}), null, "the local game goes on to its model");
});

/** Every route.ts under app/api. */
function routes(dir = path.join(root, "app/api")) {
  return readdirSync(dir).flatMap(name => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? routes(p) : name === "route.ts" ? [p] : [];
  });
}

test("every API route that can reach a model, a voice, an AI key or the AI switches checks the online edition first", () => {
  const AI_HANDLERS = /server\/(arcade|athena|commentary|decide|mystery|turn|voice|oracle\/oracle|delphi\/pythia)"|server\/offline-api"|server\/lib\/ai-account"/;
  const checked = [];
  for (const file of routes()) {
    const source = readFileSync(file, "utf8");
    if (!AI_HANDLERS.test(source)) continue;
    const relative = path.relative(root, file).replaceAll("\\", "/");
    // modelApi (server/lib/model-api.ts) answers with deploymentReply before anything else; the rest say so themselves.
    assert.ok(/modelApi\(/.test(source) || /isOnlineDeployment\(\)/.test(source) || /offlineApi\(/.test(source), `${relative} must check the online edition`);
    checked.push(relative);
  }
  for (const route of ["app/api/arcade/route.ts", "app/api/oracle/route.ts", "app/api/delphi/route.ts", "app/api/commentary/route.ts", "app/api/voice/route.ts", "app/api/ai-settings/route.ts", "app/api/offline/route.ts"]) assert.ok(checked.includes(route), `${route} was checked`);
  const modelApi = readFileSync(path.join(root, "server/lib/model-api.ts"), "utf8");
  assert.ok(modelApi.indexOf("deploymentReply(") < modelApi.indexOf("canonicalRequest(request)"), "modelApi answers before reading the request");
  // The voice route loads the built-in voice only when it is used.
  assert.doesNotMatch(readFileSync(path.join(root, "app/api/voice/route.ts"), "utf8"), /^import .*server\/voice"/m);
});

test("the online build leaves the voice and Oracle runtimes out of every server function; the local build keeps them", async () => {
  const load = async (mode, tag) => withEnv({ FARSHORE_DEPLOYMENT_MODE: mode, VERCEL: undefined }, async () => (await import(`${pathToFileURL(path.join(root, "next.config.ts")).href}?${tag}`)).default);
  const hosted = await load("online", "hosted");
  assert.deepEqual(Object.keys(hosted.outputFileTracingIncludes), ["/ort/[file]"], "the trained Lotus rival's runtime stays");
  for (const key of ["/**", "/api/**"]) for (const pkg of ["onnxruntime-node", "@huggingface/transformers", "kokoro-js", "phonemizer"]) assert.ok(hosted.outputFileTracingExcludes[key].includes(`node_modules/${pkg}/**`), `${key} leaves out ${pkg}`);
  assert.ok(hosted.outputFileTracingExcludes["/api/**"].includes("node_modules/onnxruntime-web/**"));
  assert.ok(!hosted.outputFileTracingExcludes["/**"].includes("node_modules/onnxruntime-web/**"), "the /ort route still serves ONNX Runtime Web");
  // The server bundles never reference them, so no trace can pick them up on any OS.
  class IgnorePlugin { constructor(options) { this.options = options; } }
  const server = { plugins: [] }, client = { plugins: [] };
  assert.equal(hosted.webpack(server, { isServer: true, webpack: { IgnorePlugin } }), server);
  hosted.webpack(client, { isServer: false, webpack: { IgnorePlugin } });
  assert.equal(client.plugins.length, 0, "the browser bundle is untouched");
  const ignored = server.plugins[0].options.resourceRegExp;
  for (const pkg of ["@huggingface/transformers", "kokoro-js", "phonemizer", "onnxruntime-node"]) assert.match(pkg, ignored);
  for (const pkg of ["onnxruntime-web", "mongodb", "better-auth", "nodemailer", "@huggingface/transformers/extra"]) assert.doesNotMatch(pkg, ignored);
  const local = await load(undefined, "local");
  assert.ok(local.outputFileTracingIncludes["/api/voice"] && local.outputFileTracingIncludes["/api/oracle"]);
  assert.equal(local.outputFileTracingExcludes, undefined);
  assert.equal(local.webpack, undefined, "the local game bundles everything as before");
  // `npm start` and Docker run the standalone server; Vercel packages Next's ordinary output itself.
  assert.equal(hosted.output, "standalone");
  const vercel = await withEnv({ FARSHORE_DEPLOYMENT_MODE: "online", VERCEL: "1" }, async () => (await import(`${pathToFileURL(path.join(root, "next.config.ts")).href}?vercel`)).default);
  assert.equal(vercel.output, undefined);
  assert.equal(typeof vercel.webpack, "function");
  // FARSHORE ARCADE builds exactly as the online edition does.
  const arcade = await load("arcade", "arcade");
  assert.deepEqual(arcade.outputFileTracingExcludes, hosted.outputFileTracingExcludes);
  assert.deepEqual(Object.keys(arcade.outputFileTracingIncludes), ["/ort/[file]"]);
  assert.equal(typeof arcade.webpack, "function");
  assert.equal(arcade.output, "standalone");
});

test("the Docker image is FARSHORE ARCADE unless told otherwise, and keeps every 3D file the trials load", async () => {
  const docker = readFileSync(path.join(root, "Dockerfile"), "utf8");
  const stages = docker.split(/^FROM /m).slice(1);
  assert.equal(stages.length, 2, "a build stage and a runner");
  for (const stage of stages) {
    assert.match(stage, /^ARG FARSHORE_DEPLOYMENT_MODE=arcade$/m, "the build and the server agree on the edition");
    assert.match(stage, /FARSHORE_DEPLOYMENT_MODE=\$FARSHORE_DEPLOYMENT_MODE/);
  }
  assert.match(stages[0], /ONNXRUNTIME_NODE_INSTALL_CUDA=skip/, "no CUDA download while installing");
  assert.match(stages[1], /^HEALTHCHECK [^]*?\/api\/health/m, "the host can tell when the server is up");
  // The arcade image drops the open world's 3D files but must keep the rigged characters of the cave and Lotus trials.
  const { MOTION_ASSETS } = await import("../src/engine/animation/assets.ts");
  const kept = [...docker.matchAll(/! -name (\S+)/g)].map(m => m[1]);
  for (const url of new Set(Object.values(MOTION_ASSETS).flat())) {
    assert.ok(kept.includes(path.basename(url)), `${url} stays in the arcade image`);
    assert.ok(statSync(path.join(root, "public", url)).isFile(), `${url} exists`);
  }
  const ignore = readFileSync(path.join(root, ".dockerignore"), "utf8").split(/\r?\n/);
  for (const secret of [".env", ".env.*", ".dev.vars*"]) assert.ok(ignore.includes(secret), `${secret} never enters the image`);
  for (const kept of ["public", "public/assets", "public/audio", "public/favicon.svg", "public/story-sources.md", "scripts", "src", "server", "app"]) assert.ok(!ignore.includes(kept), `${kept} is part of the build`);
});
