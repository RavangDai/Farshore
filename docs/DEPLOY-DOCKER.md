# Deploying FARSHORE ARCADE with Docker

FARSHORE ARCADE is the eight trials on their own, packaged as a Docker image you can run on any server. The story campaign (`/odyssey`) and the open world (`/open-world`) stay in the code for later. They are only switched off in this build.

One environment variable picks the edition, and the `Dockerfile` sets it to `arcade` by default:

| | Local game (default) | Online edition (`online`) | **FARSHORE ARCADE (`arcade`)** |
|---|---|---|---|
| Where | `npm run dev` on your computer | Vercel or any Node host | **Docker, on any server** |
| The eight trials, rescue race, Lotus hunt, AI Lab charts | Yes | Yes | **Yes** |
| Language models, Oracle's question, commentary, Pythia, built-in voice | Yes | No | **No** |
| Story campaign (`/odyssey`) and open world (`/open-world`) | Yes | Yes | **No: both send players to the trials** |
| Accounts, email, MongoDB | Yes | Yes (needs Atlas and email) | **No: guests only** |
| Where progress is saved | Account or device | Account or device | **The player's browser** |
| Settings it needs | `.env` | Mongo, auth and email settings | **None** |

The rivals play by the game's own rules. The trained Lotus rival runs in the player's browser. Narration, voices and music are the recorded files.

## Build and run

You need Docker (Docker Desktop on Windows or Mac). From the repository folder:

```sh
docker build -t farshore-arcade .
docker run -d --name farshore-arcade -p 3000:3000 --restart unless-stopped farshore-arcade
```

Then open <http://localhost:3000>. The first build takes several minutes, because it installs the packages and builds the game. Later builds reuse the install layer as long as `package-lock.json` hasn't changed.

- **No environment variables are needed.** Account, database and AI settings are ignored in this edition even if you pass them, so don't pass any.
- **Port.** The server listens on `PORT`, 3000 unless the host sets another. To use a different outside port, change the left side of `-p`, for example `-p 8080:3000`.
- **Health check.** `GET /api/health` answers `{"status":"ok"}`. The image has a built-in `HEALTHCHECK` that uses it, so `docker ps` shows `healthy`.
- **What's in the image.** The image contains the standalone Next.js server and the game's art, audio and models. It leaves out the open world's island and townsfolk (dropped while building), the source art under `public/` that the game never loads (`.dockerignore`), and `training/`, `docs/`, `tests/`, the notebooks and every `.env` file.

To update a running server after pulling new code:

```sh
git pull
docker build -t farshore-arcade .
docker rm -f farshore-arcade
docker run -d --name farshore-arcade -p 3000:3000 --restart unless-stopped farshore-arcade
```

## Put it on the internet

The image runs the same way on every host. Serve the public site over HTTPS. The server sends `Strict-Transport-Security` in production, so once a browser has visited over HTTPS it keeps using HTTPS for that address.

- **A VPS** (any Linux server with Docker): clone the repository, then build and run as above. Put a TLS proxy in front. With [Caddy](https://caddyserver.com/), for example, `caddy reverse-proxy --from play.example.com --to localhost:3000` gets and renews the certificate itself.
- **Render, Railway or Fly.io**: create a service from the GitHub repository. Each of them finds the `Dockerfile` and builds it. Set the health-check path to `/api/health` where the host asks for one. Each host terminates HTTPS for you.
- **A container registry**: build once and push the image, for example to GitHub's registry:
  ```sh
  docker tag farshore-arcade ghcr.io/<your-user>/farshore-arcade:latest
  docker push ghcr.io/<your-user>/farshore-arcade:latest
  ```
  Then run that image on any host. The image is built for your computer's CPU (x64 on most PCs). For an ARM server, build on the server itself, or use `docker buildx build --platform linux/arm64`.

## Try it without Docker

```powershell
$env:FARSHORE_DEPLOYMENT_MODE = "arcade"; npm.cmd run build; npm.cmd start
```

Or preview it in development with `$env:FARSHORE_DEPLOYMENT_MODE = "arcade"; npm.cmd run dev`. Remove the variable (`Remove-Item Env:FARSHORE_DEPLOYMENT_MODE`) to return to the full local game.

## How it works

- `server/lib/deployment.ts`: `arcade` is a hosted edition (`isOnlineDeployment()` is true), so everything the online edition leaves out (`docs/DEPLOY-VERCEL.md`) is left out here too: every AI route answers at once with "no model", and the voice and Oracle runtimes stay out of the build (`next.config.ts`). `isArcadeEdition()` also does the following:
  - `server/lib/runtime-config.ts` reads no database, sign-in or mail setting, so accounts are off and `/api/attempts` has no database.
  - `app/odyssey/page.tsx` and `app/open-world/page.tsx` redirect to `/`.
  - `app/page.tsx` passes `arcadeOnly` to the interface. In the interface:
    - `app/online-shell.tsx` asks for no session and shows no account chip or sign-in.
    - `src/ArcadeApp.tsx` keeps the last five rounds in the browser only.
    - `src/components/cinema/main-menu.tsx` shows Begin/Continue, Voyage Map, Restart Trials and How to Play (no Odyssey, Chapter Select or Free Roam).
    - `settings-panel.tsx` hides the open-world settings.
- `Dockerfile`: `ARG FARSHORE_DEPLOYMENT_MODE=arcade` is used both while building and while running. For the arcade it deletes `public/assets/world` and every character or animation `.glb` except the five the cave and Lotus trials load (`src/engine/animation/assets.ts`).
- `tests/deployment.test.mjs` checks the mode, that guests stay guests, the redirects and menu, the build config, and that the Docker image keeps every 3D file the trials load.

## Bringing the open world back

Nothing is deleted from the code. Build the online edition with `docker build --build-arg FARSHORE_DEPLOYMENT_MODE=online -t farshore-online .` (it adds the Odyssey, the open world and accounts, and needs the MongoDB, auth and email settings in `docs/DEPLOY-VERCEL.md`). You can also leave the variable unset for the full local game with `npm run dev`.

## Known limits

- Search engines are asked not to index the site (`robots: noindex` in `app/layout.tsx`). Change it there if you want the game to be found.
- The content security policy (`proxy.ts`) only lets the game's own site frame it (`frame-ancestors 'self'`), so another site, such as a portfolio, should link to the game rather than embed it in an iframe.
- Progress lives in each player's browser. Clearing site data, or switching to another browser or device, starts a new voyage.
