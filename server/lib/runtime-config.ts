import { deploymentMode } from "./deployment.ts";
import { isOffline, offlineConnection } from "./offline.ts";

export function runtimeConfig() {
  const env = process.env;
  // The online edition (lib/deployment.ts) is a hosted server with no AI, even when previewed with `npm run dev`:
  // no model connection is read from the environment, whatever it holds.
  const deployment = deploymentMode(env), hosted = deployment === "online";
  // No-internet mode is a server on the player's own computer, whatever its build (lib/offline.ts).
  const offline = isOffline(env), local = !hosted && (env.NODE_ENV !== "production" || offline);
  return {
    // The player's own database, in every mode: the no-internet modes keep AI services off this
    // computer, but accounts and the last five rounds still use it (an unreachable one just waits).
    mongoUri: env.MONGODB_URI,
    mongoDatabase: env.MONGODB_DATABASE || "farshore",
    authSecret: env.BETTER_AUTH_SECRET,
    appUrl: env.BETTER_AUTH_URL,
    encryptionKey: env.FARSHORE_ENCRYPTION_KEY,
    smtpHost: env.SMTP_HOST,
    smtpPort: Number(env.SMTP_PORT || 587),
    smtpSecure: env.SMTP_SECURE === "true",
    smtpUser: env.SMTP_USER,
    smtpPassword: env.SMTP_PASSWORD,
    mailFrom: env.MAIL_FROM,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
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
