# Prompt: reorganize the Farshore folders and files

Open a new Claude Code session in `D:\Farshore\Farshore` and paste everything below the line. The facts in it come from a read-only survey of the repo on 2026-12-13. Ask for one step at a time if you want to review between steps.

---

Reorganize the folders and files of this repo (FARSHORE, a Next.js 16 game) so things are easy to find, without changing what the game does. Work in the numbered steps below, verify after each one, and stop to ask me before anything that deletes a file I might want, or rewrites git history.

## Ground rules

- Don't commit or push; I review and commit. Move tracked files with `git mv` so history follows them.
- Start with `git status`. If the tree isn't clean, stop and ask.
- Make sure `npm run dev` isn't running (ask me to stop it). Every write inside the project rebuilds the dev server, and a page opened mid-rebuild can hang without hydrating.
- Never touch `Farshore-Phase-5/` (excluded in `.git/info/exclude`; it must never be committed), `.env`, `.env.local` or `.dev.vars`.
- Don't empty `.tmp/` (about 31 GB) or `.cache/` (1.5 GB). `.tmp/asset-sources/` feeds `build-character-assets.mjs`, `build-world-assets.mjs` and `fetch-quaternius.py`. `.cache/` holds the voice model, the Oracle index, `audio-build/`, the local accounts and `offline.json`. To get space back, list each subfolder's size and ask me.
- Keep these at the root: `app/`, `instrumentation.ts`, `proxy.ts`, `next.config.ts`, `postcss.config.mjs`, `tsconfig.json`, `AGENTS.md` (`next dev` rewrites it), `CLAUDE.md`, `Dockerfile`, `.dockerignore`. Don't move `app/` into `src/`.
- Don't move `training/` (`training/lotus_env_server.mjs` imports `../src/`), `colab/` or `kaggle/`. `tests/model-server-notebook.test.mjs` opens both notebooks by path, and they must stay byte-identical, including the "Open in Colab" URL inside them.
- Line endings are mixed (check with `git ls-files --eol`). Keep each file's own.
- FARSHORE ARCADE (`FARSHORE_DEPLOYMENT_MODE=arcade`, `docs/DEPLOY-DOCKER.md`) is the deployed build, and must keep working:
  - The `Dockerfile` names files under `public/assets` (the characters it keeps).
  - `.dockerignore` lists source art under `public/`.
  - `tests/deployment.test.mjs` checks both.

  If you move any of those files, update all three.

## Baseline, before any change

1. `npx tsc --noEmit`
2. `FARSHORE_MODEL_CACHE=<a new empty temp folder> npm test`. Run it from the repo root, because some tests use paths relative to the working folder. The temp cache keeps the real `.cache/offline.json` out of the tests.

Write down which tests already fail. Don't fix them, and don't add to them.

## Steps, in order

After each step, run `npx tsc --noEmit` and `npm test` (as above), and `git grep` every old path you moved.

1. **Untrack junk that `.gitignore` already lists but was committed before the rule existed.**
   - Run `git rm -r --cached training/.venv training/runs .playwright-mcp`. That's 2,400+ files: a Windows Python virtualenv, training-run checkpoints and logs, and MCP console logs.
   - Add `.playwright-mcp/` to `.gitignore`.
   - Keep the files on disk (the venv trains the Lotus rival), and keep `training/checkpoints/` tracked.
2. **Remove the dead pixel skin.**
   - Delete `src/styles/farshore-pixel.css`, `farshore-pixel-shell.css` and `farshore-pixel-motion.css`. Nothing imports them, and they style `[data-skin="pixel"]`, which nothing sets.
   - Delete `scripts/css-codemod.mjs` (a one-time rewrite for that skin).
   - Delete `public/fonts/pixelify-sans.ttf` and `public/fonts/vt323.ttf` (only that skin used them).
   - Update `docs/UI_DESIGN.md` (around line 111) and the font credits.
   - Do **not** touch `src/lib/render/pixel-fx.ts`, `src/lib/render/palette.generated.ts`, `src/components/fx/pixel-fx.tsx` or `public/art/farshore/px/`. Despite the name, they're live.
3. **Move source art out of `public/`** (everything in `public/` is served). Create a top-level `art-src/`, which is not served, add it to `.dockerignore`, and move these into it:
   - **The 5 loose PNGs in the `public/` root.**
     - Keep the exact filenames of `Odysseus shields against Scylla.png` and `e6a230f9-31d4-4649-9d7f-e02557ea7030.png`: the `"source"` values in `public/assets/farshore/sprites.json` and `tests/asset-manifest.test.mjs` match those names.
     - Update the input paths in `scripts/oracle/build_assets.py`, `scripts/scylla_cutouts.py` and `scripts/build-gameplay-assets.py`.
     - Update the mentions of the two Oracle PNGs in `docs/UI_DESIGN.md`.
   - **`public/art/cinematic/GAMEPLAY/`** (the input to `build-gameplay-assets.py`).
   - Already done on 2026-12-13, nothing to do: the images nothing used were deleted, and so was the coursework evidence (the screenshot folders, `docs/phase3`–`phase5`, the design and concept references and `Phase_4_Requirements.pdf`). The deleted source art was the ChatGPT, Moonlit Siren and Oracle midnight-counsel PNGs, `public/Aeolus-Wind-Gauntlet-Assets/`, and the PNG copies of the paintings in `public/art/cinematic/`. The asset scripts now read those paintings from `docs/Farshore-Cinematic-Assets/environments/`; move that path with the pack.
   - **From `docs/`:**
     - `docs/Farshore-Cinematic-Assets/`. It is the input to `build-cinematic-assets.mjs`, and its `environments/` is also read by `scripts/oracle/build_assets.py` (`ENV`) and `scripts/build-gameplay-assets.py` (`ENV_SRC`).
     - `docs/ai-eval/Farshore-Audio-Assets/`. It is the input to `scripts/audio/master_audio.py` (`PACK`), so also update:
       - `tests/audio-library.test.mjs`
       - the comment in `src/lib/audio/library.ts`
       - `README.md` (around line 237)
       - `docs/AUDIO-DESIGN.md` and `docs/ART-CREDITS.md`
       - the pack's own `tools/` scripts
     - The three docs-root PNGs that `scripts/build-aeolus-assets.py` reads: `Painterly Aegean water texture-1.png`, `Greek Coastline, Islet, and Harbor Sprites-3.png` and `Greek ship, golden buoy, Aeolus-4.png`.
   - **Keep `public/favicon.svg` and `public/story-sources.md`:** the game loads both.
   - Then delete the `public/` lines in `.dockerignore` whose files are gone.
4. **Tidy `docs/`.**
   - **`docs/phases/`.** Move `PHASE_2_CONTROLS.md`, `PHASE_3_OPEN_WORLD.md`, `PHASE_4_ITHACA.md` and `PHASE_5_CAMPAIGN.md` here. They no longer link any images. Fix any relative links between docs that the move breaks; the verify scripts already write to `.tmp/phase4` and `.tmp/phase5`, so they need no change.
   - **Ask me about** `docs/superpowers/` (an agent's plan and spec).
   - **Leave `docs/ai-eval/lotus-race.md` where it is.** Players see that path in `src/components/ai/lab/lab-metrics.tsx` and `src/components/cinema/model-lab.tsx`, and `rag-eval.mjs` and `ai-eval.mjs` write into `docs/ai-eval/`.
5. **Split `scripts/` into subfolders:**
   - `scripts/dev/`: run-framework, start-production, dev-accounts, check-mongo, local-online-env, local-inbox
   - `scripts/assets/`
   - `scripts/audio/` (already exists)
   - `scripts/verify/`
   - `scripts/eval/`

   Then update:
   - the `package.json` scripts
   - `tests/local-inbox.test.mjs` (it imports `../scripts/local-inbox.mjs`)
   - the sibling imports (`./start-production.mjs`, `./local-online-env.mjs`)
   - every `ROOT` or `../` depth and every `new URL("../…", import.meta.url)`
   - the usage lines in `README.md`, `docs/DEVELOPMENT.md` and `docs/AI_ARCHITECTURE.md`
   - the code comments that name script paths

   Nothing type-checks `scripts/`, so run each moved script with `--help` or a dry run. The `Dockerfile` runs `npm run build`, which runs `scripts/run-framework.mjs`; run `npm run build` once at the end.
6. **Move the five entry files to `src/apps/`:** `src/ArcadeApp.tsx`, `VoyageApp.tsx`, `MysteryApp.tsx`, `OdysseyApp.tsx` and `OpenWorldApp.tsx`.
   - Every relative import inside them moves one level deeper. ArcadeApp alone has about 100.
   - The dynamic imports in `app/online-shell.tsx`, `app/odyssey/odyssey-shell.tsx` and `app/open-world/open-world-shell.tsx` change.
   - Keep ArcadeApp's 26 CSS imports in exactly the same order: the cascade depends on it.
   - `tests/deployment.test.mjs` reads `src/ArcadeApp.tsx` by path; update it.
7. **Document the layout.**
   - Rewrite the layout block in `README.md` (around lines 95–125) to match.
   - Add `docs/STRUCTURE.md`, with one line per top-level folder and per `src/` subfolder, saying which code belongs to which part of the game:
     - **The trials (arcade):** ArcadeApp, `src/lib`, `src/components/{cinema,play,hud,ai,...}`
     - **The open world and campaign:** `src/world`, `src/engine/world`, `src/systems/{combat,dialogue,economy,npc,ship}`, `src/campaign`, `src/components/{odyssey,open-world}`, `app/odyssey`, `app/open-world`
     - **Shared by both:** `src/engine/animation`, `src/engine/camera`, `src/systems/input`

     This is so the open world is easy to pick up again later.

Two more changes are optional. Make them only if I say yes after the steps above:
- **Gather the legacy modes in one folder.** VoyageApp and MysteryApp use `src/lib/voyage`, `src/lib/mystery`, `src/components/voyage`, `server/turn.ts`, `server/mystery.ts`, `app/api/turn` and `app/api/mystery`, plus their tests and `scripts/verify-mystery.mjs`.
- **Split `src/styles/` by owner.** The cascade order is load-bearing. Update `app/layout.tsx`, the App files, `app/account/reset-password/reset-form.tsx` and the `@import` in `global.css`.

## Import rules that bite

- `tsconfig.json` maps `@/*` to `./src/*`, but only 6 files use it.
- In `src/`, about half of the relative imports carry a `.ts`/`.tsx` extension and half don't. `server/` mostly uses `.ts`, and `app/` never does.
- Tests run under `node --experimental-strip-types`, which resolves no alias and needs explicit extensions. Every file a test reaches, directly or through its own imports, must keep relative imports ending in `.ts`. The tests import into `../src` 238 times and into `../server` 61 times.
- Some tests and scripts read files by path string, which the compiler doesn't check: `deployment`, `lotus-onnx`, `character-assets`, `asset-manifest`, `audio-library`, `map-layout` and `model-server-notebook` under `tests/`, and most scripts. After each move, `git grep` the old path.

## When you're done

- `npx tsc --noEmit` is clean, `npm test` has no new failures, and `npm run build` passes.
- FARSHORE ARCADE still builds. Run `docker build -t farshore-arcade .` if Docker is running; otherwise build with `FARSHORE_DEPLOYMENT_MODE=arcade npm run build`.
- With `npm run dev`, open the game. Start a trial, the Lotus race and the Voyage Map, and watch the browser console for 404s.
- Give me a table of every move and delete (old path → new path), what you updated for each one, and the test results before and after.
