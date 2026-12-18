# Deploying FARSHORE to Vercel (the online edition)

FARSHORE has two editions built from the same code. One environment variable chooses between them:

| | Local game (default) | Online edition (`FARSHORE_DEPLOYMENT_MODE=online`) |
|---|---|---|
| Where | `npm run dev` on your own computer | Vercel (or any hosted Node server) |
| Language models | Ollama, Kaggle, Colab or an account's AI connection | None |
| The Oracle's question before a trial, live commentary, recaps | Yes | No: every trial starts straight away |
| Oracle of Delphi (Pythia's chat) | Yes | Hidden |
| Spoken voice | Kokoro-82M and the recorded lines | The recorded narration, voices and music only |
| AI API keys, AI connection in Account, no-internet switches | Yes | Hidden; the routes answer 404 |
| Rule-based rivals, trained Lotus rival (PPO in the browser), AI Lab charts | Yes | Yes |
| Accounts, email confirmation, saved progress (MongoDB) | Yes | Yes |

Nothing is deleted from the local game: leave `FARSHORE_DEPLOYMENT_MODE` unset and every AI feature works as before.

A third value, `arcade`, builds FARSHORE ARCADE: everything below, plus no story campaign, open world or accounts. It is what the `Dockerfile` builds; see [`DEPLOY-DOCKER.md`](DEPLOY-DOCKER.md).

## What the switch does

`server/lib/deployment.ts` reads `FARSHORE_DEPLOYMENT_MODE`. With `online`:

- Every model route (`/api/arcade`, `/api/oracle`, `/api/delphi`, `/api/commentary`, `/api/decide`, `/api/athena`, `/api/mystery`, `/api/turn`) answers at once, before it reads the request, the session or the database. A status request returns "no model"; every job returns 404. No model service is contacted and no `FARSHORE_*` AI setting is read, even if one is set.
- `/api/voice` never loads Kokoro. `/api/ai-settings` and `/api/offline` answer 404. The voice is not warmed at startup.
- The page tells the interface which edition it is (`app/page.tsx`, and `<html data-deployment="online">`). The interface never asks for a model, so there is no "Looking for your AI rival" wait. It hides the Oracle of Delphi (menu, map and result screen), the AI status sigils, Settings → AI & Oracle, the live-commentary and AI-voice controls, the AI connection tab in Account, the model rows in the briefing and the round report, and the language-model card in the AI Lab. The earlier `?voyage` and `?mystery` modes open the arcade.
- The build (`next.config.ts`) leaves the voice and Oracle runtimes (transformers.js, Kokoro, phonemizer, ONNX Runtime for Node) out of every server function. On Linux, ONNX Runtime alone installs hundreds of MB of CUDA libraries, past Vercel's 250 MB function limit. The online build's largest function is about 56 MB.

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
   | `ONNXRUNTIME_NODE_INSTALL_CUDA` | `skip` (optional: skips a large CUDA download during `npm install` that the online edition never uses) |

   Don't add `FARSHORE_MODEL_URL`, `FARSHORE_API_KEY` or any other AI setting. The online edition ignores them, and they don't belong on a public server. `FARSHORE_ENCRYPTION_KEY` is not needed, because the online edition stores no AI API keys.
3. In MongoDB Atlas, open **Network Access** and allow Vercel to connect. Vercel's addresses change, so this usually means `0.0.0.0/0`, protected by the database user's strong password.
4. Deploy. If the build log says `FARSHORE: building on Vercel without FARSHORE_DEPLOYMENT_MODE=online`, the variable is missing. Add it and redeploy.

Accounts only accept requests from `BETTER_AUTH_URL`, so sign-in works on that address. A preview deployment has its own address, so sign-in there needs its own `BETTER_AUTH_URL`.

The `.cache` folder, `.env` and `.dev.vars` are not deployed (`.gitignore`). The local inbox (Mailpit) is for `npm run dev` only, so the hosted site needs real email or Google sign-in.

## Try the online edition on your computer

```powershell
$env:FARSHORE_DEPLOYMENT_MODE = "online"; npm.cmd run build; npm.cmd start
```

Or preview it in development with `$env:FARSHORE_DEPLOYMENT_MODE = "online"; npm.cmd run dev`. Remove the variable (`Remove-Item Env:FARSHORE_DEPLOYMENT_MODE`) to return to the full local game.

`tests/deployment.test.mjs` checks the switch: no model settings are read online, every AI route checks the mode first, the saved no-internet switches are ignored, and the online build leaves the AI runtimes out.
