import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// The editions (FARSHORE_DEPLOYMENT_MODE, server/lib/deployment.ts). No edition uses an AI model of any kind.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
delete process.env.FARSHORE_DEPLOYMENT_MODE;
const { deploymentMode, isArcadeEdition, isOnlineDeployment } = await import("../server/lib/deployment.ts");
const { accountsConfigured, authMethods, runtimeConfig } = await import("../server/lib/runtime-config.ts");

// Model settings an old .env might still hold. Nothing reads them any more.
const OLD_AI_ENV = {
  FARSHORE_MODEL_URL: "https://abc.trycloudflare.com/v1/chat/completions", FARSHORE_MODEL_NAME: "qwen3.5:9b", FARSHORE_API_KEY: "secret",
  FARSHORE_TTS_URL: "https://abc.trycloudflare.com/v1/audio/speech", FARSHORE_ENCRYPTION_KEY: "x".repeat(44),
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

test("FARSHORE_DEPLOYMENT_MODE=arcade picks FARSHORE ARCADE: hosted, and the trials alone", () => {
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: "arcade" }), "arcade");
  assert.equal(deploymentMode({ FARSHORE_DEPLOYMENT_MODE: " Arcade " }), "arcade");
  assert.equal(isOnlineDeployment({ FARSHORE_DEPLOYMENT_MODE: "arcade" }), true, "everything the online edition leaves out, the arcade does too");
  assert.equal(isArcadeEdition({ FARSHORE_DEPLOYMENT_MODE: "arcade" }), true);
  assert.equal(isArcadeEdition({ FARSHORE_DEPLOYMENT_MODE: "online" }), false, "the online edition keeps the campaign, the open world and accounts");
  assert.equal(isArcadeEdition({}), false);
  assert.equal(isOnlineDeployment({}), false);
});

test("arcade, guests only: no database, sign-in or mail is read, whatever the environment holds", async () => {
  await withEnv({ ...OLD_AI_ENV, ...ACCOUNTS, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", NODE_ENV: "production", FARSHORE_DEPLOYMENT_MODE: "arcade" }, async () => {
    const c = runtimeConfig();
    assert.equal(c.deployment, "arcade");
    assert.equal(c.local, false);
    assert.equal(c.mongoUri, undefined, "no database: the last five rounds stay on the device");
    assert.equal(c.authSecret, undefined);
    assert.equal(c.appUrl, undefined);
    assert.deepEqual(authMethods(), { email: false, google: false });
    assert.equal(accountsConfigured(), false);
  });
});

test("online keeps accounts on a hosted server; the runtime config carries no model setting in any edition", async () => {
  await withEnv({ ...OLD_AI_ENV, ...ACCOUNTS, NODE_ENV: "development", FARSHORE_DEPLOYMENT_MODE: "online" }, async () => {
    const c = runtimeConfig();
    assert.equal(c.deployment, "online");
    assert.equal(c.local, false, "a hosted server, never the player's own computer");
    assert.equal(c.mongoUri, "mongodb+srv://example");
    assert.equal(accountsConfigured(), true, "MongoDB sign-in and saved progress stay");
  });
  for (const mode of ["online", "arcade", undefined]) await withEnv({ ...OLD_AI_ENV, NODE_ENV: "development", FARSHORE_DEPLOYMENT_MODE: mode }, async () => {
    const text = JSON.stringify(runtimeConfig());
    for (const value of Object.values(OLD_AI_ENV)) assert.ok(!text.includes(value), `${mode ?? "local"}: no model setting is read`);
    assert.doesNotMatch(Object.keys(runtimeConfig()).join(" "), /model|encrypt|offline|voice/i);
  });
});

/** Every file under a folder, as paths. */
function files(dir, keep = () => true) {
  return readdirSync(dir).flatMap(name => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? files(p, keep) : keep(p) ? [p] : [];
  });
}

test("no route, server module or client module reaches a model, a model server or a speech engine", () => {
  const code = [...files(path.join(root, "app"), p => /\.(ts|tsx)$/.test(p)), ...files(path.join(root, "server"), p => /\.ts$/.test(p)), ...files(path.join(root, "src"), p => /\.(ts|tsx)$/.test(p))];
  const banned = /chat\/completions|\/v1\/embeddings|\/v1\/rerank|\/v1\/audio\/speech|onnxruntime|kokoro-js|@huggingface\/transformers|speechSynthesis|SpeechRecognition|FARSHORE_MODEL_URL|FARSHORE_API_KEY|"\/api\/(oracle|delphi|commentary|decide|athena|voice|arcade|turn|mystery|ai-settings|offline)"/;
  for (const file of code) assert.doesNotMatch(readFileSync(file, "utf8"), banned, path.relative(root, file));
  const apis = files(path.join(root, "app/api"), p => p.endsWith("route.ts")).map(p => path.relative(path.join(root, "app/api"), path.dirname(p)).replaceAll("\\", "/"));
  for (const gone of ["oracle", "delphi", "commentary", "decide", "athena", "voice", "arcade", "turn", "mystery", "ai-settings", "ai-mock", "offline"]) assert.ok(!apis.includes(gone), `/api/${gone} is gone`);
});

test("the build config and the dependencies carry no AI runtime", async () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  for (const name of ["@huggingface/transformers", "kokoro-js", "onnxruntime-web", "onnxruntime-node", "phonemizer"]) assert.ok(!(name in { ...pkg.dependencies, ...pkg.devDependencies }), `${name} is not a dependency`);
  const load = async (mode, vercel, tag) => withEnv({ FARSHORE_DEPLOYMENT_MODE: mode, VERCEL: vercel }, async () => (await import(`${pathToFileURL(path.join(root, "next.config.ts")).href}?${tag}`)).default);
  const hosted = await load("online", undefined, "hosted"), arcade = await load("arcade", undefined, "arcade"), local = await load(undefined, undefined, "local");
  // `npm start` and Docker run the standalone server; Vercel packages Next's ordinary output itself.
  for (const config of [hosted, arcade, local]) assert.equal(config.output, "standalone");
  assert.equal((await load("online", "1", "vercel")).output, undefined);
  assert.deepEqual(hosted.serverExternalPackages, ["mongodb", "nodemailer"]);
  assert.doesNotMatch(readFileSync(path.join(root, "next.config.ts"), "utf8"), /onnx|kokoro|transformers|\/ort\//i);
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
  for (const page of ["app/journey/page.tsx", "app/open-world/page.tsx"]) {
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
  assert.match(shell, /const account: AccountChip \| undefined = !arcadeOnly \?/, "no account chip");
});

test("the Docker image is FARSHORE ARCADE unless told otherwise, and keeps every 3D file the trials load", async () => {
  const docker = readFileSync(path.join(root, "Dockerfile"), "utf8");
  const stages = docker.split(/^FROM /m).slice(1);
  assert.equal(stages.length, 2, "a build stage and a runner");
  for (const stage of stages) {
    assert.match(stage, /^ARG FARSHORE_DEPLOYMENT_MODE=arcade$/m, "the build and the server agree on the edition");
    assert.match(stage, /FARSHORE_DEPLOYMENT_MODE=\$FARSHORE_DEPLOYMENT_MODE/);
  }
  assert.match(stages[1], /^HEALTHCHECK [^]*?\/api\/health/m, "the host can tell when the server is up");
  // The arcade image drops the open world's 3D files but must keep the rigged characters of the cave and Lotus trials.
  const { MOTION_ASSETS } = await import("../src/engine/animation/assets.ts");
  const kept = [...docker.matchAll(/! -name (\S+)/g)].map(m => m[1]);
  // The cast folder (Vessaline, and the crossing's crew) is kept whole.
  assert.match(docker, /! -path 'characters\/cast\/\*'/);
  for (const url of new Set(Object.values(MOTION_ASSETS).flat())) {
    assert.ok(url.startsWith("/assets/characters/cast/") || kept.includes(path.basename(url)), `${url} stays in the arcade image`);
    assert.ok(statSync(path.join(root, "public", url)).isFile(), `${url} exists`);
  }
  const ignore = readFileSync(path.join(root, ".dockerignore"), "utf8").split(/\r?\n/);
  for (const secret of [".env", ".env.*", ".dev.vars*"]) assert.ok(ignore.includes(secret), `${secret} never enters the image`);
  for (const kept of ["public", "public/assets", "public/audio", "public/favicon.svg", "scripts", "src", "server", "app"]) assert.ok(!ignore.includes(kept), `${kept} is part of the build`);
});
