import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const data = resolve(".cache/local-accounts");
const host = "127.0.0.1";
const appUrl = "http://localhost:3000";
const inboxUrl = `http://${host}:8025`;
const smtpPort = 1025;
const mailpit = process.env.FARSHORE_MAILPIT_BINARY || join(data, process.platform === "win32" ? "mailpit.exe" : "mailpit");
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
  // Inherit the system environment without any external Mailpit relay or forwarding settings.
  const inboxEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^MP_/i.test(name)));
  inbox = spawn(mailpit, [
    "--listen", `${host}:8025`, "--smtp", `${host}:${smtpPort}`,
    "--allowed-hosts", `${host}:8025,localhost:8025`,
    "--database", join(data, "mail.sqlite"), "--disable-version-check", "--label", "Farshore verification",
  ], { env: inboxEnv, stdio: "inherit", windowsHide: true });
  const inboxStopped = once(inbox, "exit").then(() => { throw new Error("The local verification inbox stopped."); });
  inboxStopped.catch(() => {});
  await Promise.race([inboxStopped, waitForInbox()]);

  const env = {
    ...process.env,
    MONGODB_URI: mongo.getUri(), MONGODB_DATABASE: "farshore_local",
    BETTER_AUTH_URL: appUrl, FARSHORE_OFFLINE: "off",
    SMTP_HOST: host, SMTP_PORT: String(smtpPort), SMTP_SECURE: "false",
    SMTP_USER: "", SMTP_PASSWORD: "", MAIL_FROM: "Farshore <verification@farshore.test>",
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

async function waitForInbox() {
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(`${inboxUrl}/api/v1/messages`, { signal: AbortSignal.timeout(700) }).catch(() => null);
    if (response?.ok) { await response.body?.cancel(); return; }
    await delay(200);
  }
  throw new Error(`The verification inbox did not answer at ${inboxUrl}.`);
}
