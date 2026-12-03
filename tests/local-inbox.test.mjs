import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.FARSHORE_MODEL_CACHE = mkdtempSync(path.join(os.tmpdir(), "farshore-inbox-"));
const { runtimeConfig } = await import("../server/lib/runtime-config.ts");
const { localInboxEnv, useLocalInboxForAccounts } = await import("../scripts/local-inbox.mjs");

async function withEnv(change, fn) {
  const old = { ...process.env };
  for (const [k, v] of Object.entries(change)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  try { return await fn(); } finally {
    for (const k of Object.keys(process.env)) if (!(k in old)) delete process.env[k];
    Object.assign(process.env, old);
  }
}

test("the inbox on this PC is named only to a development server, and only at a loopback address", async () => {
  await withEnv({ NODE_ENV: "development", FARSHORE_OFFLINE: undefined, FARSHORE_NO_AI: undefined, FARSHORE_LOCAL_INBOX: "http://127.0.0.1:8025" }, async () => {
    assert.equal(runtimeConfig().localInbox, "http://127.0.0.1:8025");
    process.env.FARSHORE_LOCAL_INBOX = "https://mail.example.com";
    assert.equal(runtimeConfig().localInbox, undefined);
    process.env.FARSHORE_LOCAL_INBOX = "http://127.0.0.1:8025";
    process.env.NODE_ENV = "production";
    assert.equal(runtimeConfig().localInbox, undefined, "never on a hosted server");
  });
});

test("the local inbox sends account mail to this PC without credentials", () => {
  const env = localInboxEnv();
  assert.equal(env.SMTP_HOST, "127.0.0.1");
  assert.equal(env.SMTP_SECURE, "false");
  assert.equal(env.SMTP_USER, "");
  assert.match(env.MAIL_FROM, /^Farshore </);
  assert.equal(env.FARSHORE_LOCAL_INBOX, "http://127.0.0.1:8025");
});

test("npm run dev leaves the mail settings alone when a provider is set, accounts cannot work, or the inbox is switched off", async () => {
  const base = { MONGODB_URI: "mongodb+srv://example", FARSHORE_MAILPIT_BINARY: path.join(os.tmpdir(), "no-such-mailpit.exe") };
  for (const env of [
    { ...base, SMTP_HOST: "smtp.example.com" },
    { ...base, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
    { FARSHORE_MAILPIT_BINARY: base.FARSHORE_MAILPIT_BINARY },
    { ...base, FARSHORE_LOCAL_INBOX: "off" },
    base, // No Mailpit here: accounts stay off, as before.
  ]) {
    const before = { ...env };
    await useLocalInboxForAccounts(env);
    assert.deepEqual(env, before);
  }
});
