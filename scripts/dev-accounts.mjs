import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { inboxUrl, localInboxEnv, mailpitBinary, startLocalInbox } from "./local-inbox.mjs";

// Everything on this PC: a MongoDB replica set and the verification inbox, instead of Atlas.
const data = resolve(".cache/local-accounts");
const host = "127.0.0.1";
const appUrl = "http://localhost:3000";
const mailpit = mailpitBinary();
if (!existsSync(mailpit)) {
  console.error(`Place the Mailpit executable at ${mailpit}, or set FARSHORE_MAILPIT_BINARY to its path.`);
  process.exit(1);
}

const mongoPath = join(data, "mongo");
mkdirSync(mongoPath, { recursive: true });
const shutdown = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => shutdown.abort());

let mongo, inbox, app;
try {
  mongo = await MongoMemoryReplSet.create({
    instanceOpts: [{ dbPath: mongoPath, ip: host, port: 27117 }],
    replSet: { name: "farshore-local", ip: host, storageEngine: "wiredTiger" },
  });
  inbox = await startLocalInbox({ stdio: "inherit" });
  const inboxStopped = inbox ? once(inbox, "exit").then(() => { throw new Error("The local verification inbox stopped."); }) : new Promise(() => {});
  inboxStopped.catch(() => {});

  const env = {
    ...process.env,
    MONGODB_URI: mongo.getUri(), MONGODB_DATABASE: "farshore_local",
    BETTER_AUTH_URL: appUrl, FARSHORE_OFFLINE: "off",
    ...localInboxEnv(),
    GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
  };
  console.log(`Farshore accounts are local to this PC. Open ${appUrl} and check verification mail at ${inboxUrl}.`);
  app = spawn(process.execPath, ["scripts/run-framework.mjs", "dev", "--hostname", host, "--port", "3000"], {
    env, stdio: "inherit", windowsHide: true,
  });
  const [code] = await Promise.race([
    once(app, "exit"),
    inboxStopped,
    once(shutdown.signal, "abort").then(() => [0]),
  ]);
  process.exitCode = code ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Local Farshore accounts could not start.");
  process.exitCode = 1;
} finally {
  app?.kill();
  inbox?.kill();
  await mongo?.stop({ doCleanup: false });
}
