# Farshore online setup

Farshore uses Next.js on Node, MongoDB for accounts and arcade progress, and Better Auth for email/password authentication. Players can save a private AI provider connection in their account. The five games, artwork, controls, and earlier game modes are retained.

Database setup is deferred as requested. With no database configured, the game works on the device and the account form explains that accounts are being set up. This repository is prepared for deployment; no public deployment or personal MongoDB database has been provisioned.

## Run the app

Use Node 22.13 or newer:

```powershell
npm.cmd install
npm.cmd run dev
```

Open http://localhost:3000, or the address printed by the server. Use `npm.cmd run dev -- --port 53173` for a different port. Set `BETTER_AUTH_URL` to that same origin when enabling accounts.

Your existing `.env` local model configuration is preserved. Development startup generates stable local authentication and encryption secrets in ignored `.dev.vars` if they are absent. It reads `.env` and `.env.local` into server configuration. Production requires explicitly configured secrets and never generates them.

Earlier mystery and advice modes remain available from Settings.

### Sign in on this PC

Accounts need `MONGODB_URI` (Atlas below), `BETTER_AUTH_URL` (`http://localhost:3000` in `.env.local`), and a way to send the confirmation email. With no mail provider set, `npm.cmd run dev` sends that email to a verification inbox on this PC instead: it starts [Mailpit](https://mailpit.axllent.org/docs/install/) from `.cache/local-accounts/` (or `FARSHORE_MAILPIT_BINARY`) at `http://127.0.0.1:8025`, and the server prints `Accounts on: …`. Open `http://localhost:3000`, choose **Create account**, then **Inbox on this PC** in the account window, open the email, and follow its link. The game opens with "Email confirmed", and you can sign in. Password reset emails arrive in the same inbox. Nothing is emailed to the real address. Set `FARSHORE_LOCAL_INBOX=off` to keep the inbox closed. A production server (`npm.cmd start`) never uses it.

For everything on this PC, including the database, stop the regular dev server and run `npm.cmd run dev:accounts`. It runs a MongoDB replica set in `.cache/local-accounts/mongo` (kept across restarts) and the same inbox. Hosted sign-in uses the Atlas and sign-in provider settings below.

Accounts work in no-internet mode and in *No AI, no internet* too. Those modes keep AI services off the internet, but your database still serves accounts and saved rounds.

### Real email for other players

The local inbox only reaches this PC. For other people's addresses, add a mail provider to `.env.local` and restart. With Gmail, turn on 2-Step Verification, create an app password at <https://myaccount.google.com/apppasswords>, and set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER=<your Gmail address>`, `SMTP_PASSWORD=<the 16-letter app password>` and `MAIL_FROM=Farshore <your Gmail address>`. Once `SMTP_HOST` is set, the local inbox is not started.

## Connect MongoDB later

1. Create a MongoDB Atlas cluster or use another MongoDB replica set. A standalone MongoDB process does not support the transactions this app requires. Atlas provides replica sets.
2. Create a dedicated database user with `readWrite` access to the Farshore database. Limit network access to the app host or development machine.
3. Copy [.env.example](../.env.example) to an ignored `.env.local`. Add `MONGODB_URI`, `MONGODB_DATABASE`, and `BETTER_AUTH_URL`. For a hosted app, the URL must use HTTPS.
4. Add a random `BETTER_AUTH_SECRET` and a separate `FARSHORE_ENCRYPTION_KEY` containing 32 random bytes encoded as base64. Generate them locally; never send them in a chat or commit them.
5. Add your email provider's SMTP host, port, credentials, and sender address, Google sign-in (below), or both. Email accounts need real email delivery for verification and password recovery. Use port 465 with `SMTP_SECURE=true`, or your provider's STARTTLS settings on port 587.
6. Restart Farshore. The first account request creates the required unique and expiry indexes. Better Auth uses the same MongoDB database as the game.

### Your last five rounds in MongoDB (Atlas)

The adaptive difficulty reads each player's last five rounds of every trial from MongoDB's `recentAttempts` collection (`/api/attempts`). This needs only `MONGODB_URI` and `MONGODB_DATABASE`. Guests have their own history under an anonymous HttpOnly cookie (`farshore_player`). Signed-in players have a separate history under their account.

1. In [MongoDB Atlas](https://www.mongodb.com/cloud/atlas), create a free cluster (it is a replica set, which Farshore requires).
2. Under *Database Access*, add a user with `readWrite` on the `farshore` database. Under *Network Access*, allow your current IP (or your host's).
3. Under *Connect → Drivers*, copy the `mongodb+srv://…` string, put your user's password in it, and add to `.env` (never commit it): `MONGODB_URI=<that string>` and `MONGODB_DATABASE=farshore`.
4. Restart `npm run dev`. The first request creates the indexes. Play a round; the AI Lab's *Your last 5* tab then reads **Saved to MongoDB**, and Atlas's *Browse Collections* shows one readable document per round in `recentAttempts`.

Each player keeps at most five rounds per trial; a guest's expire after 400 days without play. Without a database, or in no-internet mode, the rounds stay in the browser and are sent once MongoDB answers.

Preserve the encryption key: replacing it makes existing saved provider keys unreadable. Keep the MongoDB URI, authentication secret, SMTP password, Google client secret, and encryption key in the host's server secret settings.

## Add Google sign-in

1. In Google Cloud Console, create a project and configure the OAuth consent screen (app name and support email). While the app is in testing, only the test users you list can sign in.
2. Create an OAuth client of type **Web application**. Add `http://localhost:3000` as an authorized JavaScript origin and `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI. Add the same pair for your public HTTPS origin when you deploy.
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart Farshore. The account dialog shows **Continue with Google**.

With Google configured, accounts work without SMTP; the email form appears only when SMTP is also set. Farshore asks Google only for the player's name and email address. A Google sign-in joins an existing Farshore account with the same email only if that account's email is already confirmed; otherwise the player is asked to confirm it first, so an unconfirmed sign-up cannot capture someone else's Google identity.

## Accounts and saving

Players create an account, confirm their email, sign in, reset a forgotten password using a single-use email link, and sign out. Signing in with the correct password also resends confirmation for an unverified email. Better Auth hashes passwords with scrypt and stores sessions in MongoDB. Session cookies are HttpOnly and SameSite=Lax; HTTPS deployments use Secure cookies. The server validates sessions for every private operation.

Signed-in arcade progress and preferences are stored under the verified account ID. A fresh account can import an existing device voyage. Guests keep device saves. The earlier mystery and advice modes currently keep their separate device saves.

Updates include an expected revision and a unique request ID. MongoDB transactions commit the save and receipt together. Retries do not count a completed round twice; a stale tab cannot overwrite another device's newer save. Pending updates are retained in an account-scoped browser queue with retry and conflict controls.

These are personal progress records. Round results come from the browser; they are not verified leaderboard scores. Multiplayer and competitive rankings require a server-owned match system.

## AI settings

Open **Account > AI connection**. Choose OpenAI, Groq, or OpenRouter, add the model ID and API key, save, then check the connection. The current model adapters request strict JSON-schema responses; the chosen model must support that format. A model-list check confirms availability, not a successful game generation.

Keys are encrypted with AES-256-GCM before storage, with the player ID bound to the ciphertext. Account responses contain only metadata and the key's last four characters. A blank replacement field preserves the saved key for the same provider. Changing providers requires a new key. The player can disable or remove the connection.

Local development also offers Ollama at `http://127.0.0.1:11434/v1`. The existing local configuration still works for guest play. A public server's localhost is the server itself, so it cannot access Ollama running on a visitor's laptop. Use a hosted provider for online model requests. Adaptive game rivals work without a provider key.

## Deploy to a Node host

This version needs a Node host with outbound MongoDB access, such as a container host or a Next.js-compatible Node service.

Configure the server environment variables from [.env.example](../.env.example), use a public HTTPS origin for `BETTER_AUTH_URL`, and set `NODE_ENV=production`. The reverse proxy must replace client-supplied forwarding headers with the actual client IP, and the origin should only be reachable through that proxy. This lets authentication limits distinguish players without accepting forged IP headers.

For a standard Node service:

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd start
```

The app listens on port 3000 by default; the host can set `PORT`. `/api/health` checks that the web process is running. It does not claim the database or mail provider is healthy.

The included [Dockerfile](../Dockerfile) produces a standalone Next.js server and runs it as a non-root user. Supply secrets at runtime. Do not copy a local environment file into the image.

After deployment, check signup and email confirmation, Google sign-in if configured, login/logout, password reset, saving across two devices, rejected anonymous/private requests, and a real request with the chosen AI provider. Set up database backups and monitor server errors without logging passwords, reset links, or API keys.

## What is tested

The integration suite starts a temporary real MongoDB replica set and exercises the production indexes, transactions, concurrent saves, idempotency, rate limiting, encrypted keys, Better Auth's email/session/reset behavior, and the Google sign-in flow against a stand-in for Google's token endpoint. Test emails are captured in memory; they do not prove your SMTP provider delivers email. The first test run may download a MongoDB test binary into ignored `.tmp/mongodb-binaries`.

The tests do not provision your Atlas account or publish the app. Live SMTP delivery and deployment checks remain dependent on your later configuration.

The completed local checks and their limits are recorded in [ONLINE-VERIFICATION.md](ONLINE-VERIFICATION.md).

References: [Better Auth's MongoDB adapter](https://better-auth.com/docs/adapters/mongodb), [email/password authentication](https://better-auth.com/docs/authentication/email-password), [MongoDB transaction requirements](https://www.mongodb.com/docs/manual/core/transactions/), [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting).
