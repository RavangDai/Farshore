# Deploying FARSHORE to Vercel (the online edition)

FARSHORE has two editions built from the same code. One environment variable chooses between them:

| | Local game (default) | Online edition (`FARSHORE_DEPLOYMENT_MODE=online`) |
|---|---|---|
| Where | `npm run dev` on your own computer | Vercel (or any hosted Node server) |
| The eight trials, Rescue Race, Warden Hunt, AI Lab charts | Yes | Yes |
| Story campaign (`/journey`) and open world (`/open-world`) | Yes | Yes |
| Accounts, email confirmation, saved progress (MongoDB) | Yes | Yes |

No edition uses an AI model of any kind: the rivals play by the game's own rules in the player's browser, and narration, voices and music are recorded files. Both editions run the same game; the online edition is the one built for a public host.

A third value, `arcade`, builds FARSHORE ARCADE: the eight trials alone, with no campaign, open world or accounts. It is what the `Dockerfile` builds; see [`DEPLOY-DOCKER.md`](DEPLOY-DOCKER.md).

## What the switch does

`server/lib/deployment.ts` reads `FARSHORE_DEPLOYMENT_MODE`. The page tells the interface which edition it is (`app/page.tsx`, and `<html data-deployment="online">`). The server routes are accounts (`/api/auth`, `/api/account`), saved rounds (`/api/attempts`, `/api/rounds`) and a health check (`/api/health`).

## Set up the Vercel project

1. Push the repository to GitHub and import it in Vercel. Vercel detects Next.js. Keep the default build command, `npm run build`, and the default output.
2. Under **Settings → Environment Variables**, add these for **Production** (and **Preview**, if you use previews). They are read both while building and while running:

   | Variable | Value |
   |---|---|
   | `FARSHORE_DEPLOYMENT_MODE` | `online` |
   | `MONGODB_URI` | Your Atlas connection string |
   | `MONGODB_DATABASE` | `farshore` |
   | `BETTER_AUTH_URL` | Your site's address, for example `https://farshore.vercel.app` (no trailing slash) |
   | `BETTER_AUTH_SECRET` | A new random secret of at least 32 characters. Don't reuse the one in `.dev.vars` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Real email for confirmation and password resets (Gmail with an app password works; see `docs/ONLINE-SETUP.md`) |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional "Continue with Google". Add `<BETTER_AUTH_URL>/api/auth/callback/google` as a redirect URI |
3. In MongoDB Atlas, open **Network Access** and allow Vercel to connect. Vercel's addresses change, so this usually means `0.0.0.0/0`, protected by the database user's strong password.
4. Deploy. If the build log says `FARSHORE: building on Vercel without FARSHORE_DEPLOYMENT_MODE=online`, the variable is missing. Add it and redeploy.

Accounts only accept requests from `BETTER_AUTH_URL`, so sign-in works on that address. A preview deployment has its own address, so sign-in there needs its own `BETTER_AUTH_URL`.

The `.cache` folder, `.env` and `.dev.vars` are not deployed (`.gitignore`). The local inbox (Mailpit) is for `npm run dev` only, so the hosted site needs real email or Google sign-in.

## Try the online edition on your computer

```powershell
$env:FARSHORE_DEPLOYMENT_MODE = "online"; npm.cmd run build; npm.cmd start
```

Or preview it in development with `$env:FARSHORE_DEPLOYMENT_MODE = "online"; npm.cmd run dev`. Remove the variable (`Remove-Item Env:FARSHORE_DEPLOYMENT_MODE`) to return to the local game.

`tests/deployment.test.mjs` checks the switch, and that no route or setting reaches a model service.
