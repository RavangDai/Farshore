import { isOffline, offlineConnection } from "./offline.ts";

export function runtimeConfig() {
  const env = process.env;
  // No-internet mode is a server on the player's own computer, whatever its build (lib/offline.ts).
  const offline = isOffline(env), local = env.NODE_ENV !== "production" || offline;
  return {
    // No internet: only a database on this computer (an Atlas cluster is the internet).
    mongoUri: offline && !/^mongodb:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(env.MONGODB_URI ?? "") ? undefined : env.MONGODB_URI,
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
    localModelUrl: offline ? offlineConnection(env).url : local ? env.FARSHORE_MODEL_URL : undefined,
    localModelName: offline ? offlineConnection(env).model : local ? env.FARSHORE_MODEL_NAME : undefined,
    localModelKey: offline ? "" : local ? env.FARSHORE_API_KEY : undefined,
    local,
    offline,
  };
}
// Email accounts need mail delivery for confirmation and resets; Google confirms its own addresses.
export function authMethods() {
  const c = runtimeConfig();
  return { email: !!(c.smtpHost && c.mailFrom), google: !!(c.googleClientId && c.googleClientSecret) };
}
export function accountsConfigured() {
  const c = runtimeConfig(), methods = authMethods();
  // Accounts need the database and mail on the internet; offline, progress stays on this device.
  if (c.offline) return false;
  return !!(c.mongoUri && c.authSecret && c.authSecret.length >= 32 && c.appUrl && (methods.email || methods.google));
}
