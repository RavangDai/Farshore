import { deploymentMode } from "./deployment.ts";
import { isOffline, offlineConnection } from "./offline.ts";

export function runtimeConfig() {
  const env = process.env;
  // The online edition (lib/deployment.ts) is a hosted server with no AI, even when previewed with `npm run dev`:
  // no model connection is read from the environment, whatever it holds.
  const deployment = deploymentMode(env), hosted = deployment !== "local";
  // No-internet mode is a server on the player's own computer, whatever its build (lib/offline.ts).
  const offline = isOffline(env), local = !hosted && (env.NODE_ENV !== "production" || offline);
  // FARSHORE ARCADE is for guests: no database, sign-in or mail is read, whatever the environment holds.
  const acc: Record<string, string | undefined> = deployment === "arcade" ? {} : env;
  return {
    // The player's own database, in every mode: the no-internet modes keep AI services off this
    // computer, but accounts and the last five rounds still use it (an unreachable one just waits).
    mongoUri: acc.MONGODB_URI,
    mongoDatabase: acc.MONGODB_DATABASE || "farshore",
    authSecret: acc.BETTER_AUTH_SECRET,
    appUrl: acc.BETTER_AUTH_URL,
    encryptionKey: acc.FARSHORE_ENCRYPTION_KEY,
    smtpHost: acc.SMTP_HOST,
    smtpPort: Number(acc.SMTP_PORT || 587),
    smtpSecure: acc.SMTP_SECURE === "true",
    smtpUser: acc.SMTP_USER,
    smtpPassword: acc.SMTP_PASSWORD,
    mailFrom: acc.MAIL_FROM,
    googleClientId: acc.GOOGLE_CLIENT_ID,
    googleClientSecret: acc.GOOGLE_CLIENT_SECRET,
    // `npm run dev` sends account email to Mailpit on this PC when no mail provider is set (scripts/local-inbox.mjs).
    localInbox: local || (hosted && env.NODE_ENV !== "production") ? env.FARSHORE_LOCAL_INBOX?.match(/^http:\/\/(127\.0\.0\.1|localhost):\d+$/)?.[0] : undefined,
    localModelUrl: offline ? offlineConnection(env).url : local ? env.FARSHORE_MODEL_URL : undefined,
    localModelName: offline ? offlineConnection(env).model : local ? env.FARSHORE_MODEL_NAME : undefined,
    localModelKey: offline ? "" : local ? env.FARSHORE_API_KEY : undefined,
    local,
    offline,
    deployment,
  };
}
// Email accounts need mail delivery for confirmation and resets; Google confirms its own addresses.
export function authMethods() {
  const c = runtimeConfig();
  return { email: !!(c.smtpHost && c.mailFrom), google: !!(c.googleClientId && c.googleClientSecret) };
}
export function accountsConfigured() {
  const c = runtimeConfig(), methods = authMethods();
  return !!(c.mongoUri && c.authSecret && c.authSecret.length >= 32 && c.appUrl && (methods.email || methods.google));
}
