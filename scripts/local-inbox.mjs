import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/**
 * The verification inbox on this PC: Mailpit catches Farshore's confirmation
 * and password-reset emails, so accounts work in development without a mail
 * provider. Mail sent to it never leaves this computer; read it in the browser.
 */
export const LOCAL_INBOX = { host: "127.0.0.1", webPort: 8025, smtpPort: 1025 };
export const inboxUrl = `http://${LOCAL_INBOX.host}:${LOCAL_INBOX.webPort}`;
const data = resolve(".cache/local-accounts");

export function mailpitBinary(env = process.env) {
  return env.FARSHORE_MAILPIT_BINARY || join(data, process.platform === "win32" ? "mailpit.exe" : "mailpit");
}
/** The SMTP settings that send Farshore's mail to the inbox on this PC. */
export function localInboxEnv() {
  return {
    SMTP_HOST: LOCAL_INBOX.host, SMTP_PORT: String(LOCAL_INBOX.smtpPort), SMTP_SECURE: "false",
    SMTP_USER: "", SMTP_PASSWORD: "", MAIL_FROM: "Farshore <verification@farshore.test>",
    FARSHORE_LOCAL_INBOX: inboxUrl,
  };
}
export async function inboxAnswers(timeout = 700) {
  const response = await fetch(`${inboxUrl}/api/v1/messages?limit=1`, { signal: AbortSignal.timeout(timeout) }).catch(() => null);
  if (response?.ok) { await response.body?.cancel(); return true; }
  return false;
}
/**
 * Starts the inbox, or reuses one already answering (another Farshore server's).
 * Returns the child it started (null when reused); throws when it cannot start.
 */
export async function startLocalInbox({ stdio = "ignore" } = {}) {
  if (await inboxAnswers()) return null;
  const binary = mailpitBinary();
  if (!existsSync(binary)) throw new Error(`Place the Mailpit executable at ${binary}, or set FARSHORE_MAILPIT_BINARY to its path.`);
  mkdirSync(data, { recursive: true });
  // Inherit the system environment without any external Mailpit relay or forwarding settings.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^MP_/i.test(name)));
  const { host, webPort, smtpPort } = LOCAL_INBOX;
  const child = spawn(binary, [
    "--listen", `${host}:${webPort}`, "--smtp", `${host}:${smtpPort}`,
    "--allowed-hosts", `${host}:${webPort},localhost:${webPort}`,
    "--database", join(data, "mail.sqlite"), "--disable-version-check", "--label", "Farshore verification",
  ], { env, stdio, windowsHide: true });
  let exited = false;
  child.once("exit", () => { exited = true; });
  child.once("error", () => { exited = true; });
  for (let attempt = 0; attempt < 30 && !exited; attempt++) {
    if (await inboxAnswers()) return child;
    await delay(200);
  }
  child.kill();
  throw new Error(`The verification inbox did not answer at ${inboxUrl}.`);
}
/**
 * `npm run dev`: with a database but no mail provider (SMTP or Google), send the
 * confirmation emails to the inbox on this PC so accounts work. FARSHORE_LOCAL_INBOX=off
 * keeps it closed. Never in production: `npm start` does not call this.
 */
export async function useLocalInboxForAccounts(env = process.env) {
  if (/^(off|0|false|no)$/i.test(env.FARSHORE_LOCAL_INBOX?.trim() ?? "")) return;
  if (env.SMTP_HOST || (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) || !env.MONGODB_URI) return;
  if (!existsSync(mailpitBinary(env))) return;
  try {
    const child = await startLocalInbox();
    if (child) process.once("exit", () => child.kill());
    Object.assign(env, localInboxEnv());
    console.log(`Accounts on: confirmation emails go to the inbox on this PC, ${inboxUrl}`);
  } catch (error) {
    console.warn(`Accounts stay off: ${error instanceof Error ? error.message : "the verification inbox could not start."}`);
  }
}
