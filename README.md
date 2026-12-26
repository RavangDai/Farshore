# FARSHORE: Beyond the Veil

*Eight stones hold the Veil.*

Generations ago the world split in a night the old charts call **the Sundering**. What was land became eight islands scattered across the Sundered Sea, ringed by **the Veil**, a wall of pale storm no ship has passed. Captain **Kael Veyran** was at sea the night his homeland, Veyr, vanished behind it. Now his compass, the Wayglass, points to the eight **Veilstones** that hold the Veil in place, one at the heart of each island. Gathering them may take him home. It may also wake whatever sleeps beyond.

FARSHORE is a browser game built with Next.js, React and TypeScript.

## What is in the game

- **The eight trials** (FARSHORE ARCADE), each with its own rules, rival, and Easy, Medium and Hard difficulty:

  | Trial | Island | Play |
  |---|---|---|
  | The Hushbloom Garden | Isle of Somnar | Maze rescue past the Thornwardens |
  | The Deepshepherd's Hollow | Isle of Grael | Three-lane runner, chased by Gorrath |
  | The Gale Reaches | The Gale Reaches | Wind sailing between beacons, against Saevra's crosswinds |
  | The Glass Conservatory | Isle of Vitrine | Stealth horror: steal wakeroot, free three crewmates and get out past Vessaline |
  | The Choir Narrows | The Choir Narrows | Four-lane rhythm against the Hollow Choir |
  | The Gullet Strait | The Gullet Strait | Naval boss: Vhorrak and the Gullet |
  | The Driftwreck Crossing | The Still Isle | Raft hopping through the Veilstorm |
  | The Hall of Twelve Rings | Saltspire | Archery contest against Corvane Hask |

- **Rescue Race and Warden Hunt.** Two exhibitions in the Hushbloom Garden against Corvane, who finds his way by route search.
- **AI Lab.** Run any trial at any difficulty and watch every rival decision: what it saw, the options it scored, what it chose and why. See [docs/AI_ARCHITECTURE.md](docs/AI_ARCHITECTURE.md).
- **The Journey** (`/journey`). The story campaign in a Babylon.js 3D world with Havok physics: the Prologue is playable, and the chapters ahead are in progress.
- **Open world** (`/open-world`). The 3D exploration build the campaign runs on.

**No AI models at runtime.** The game runs no language model, no trained neural network, no model server and no API key. Every rival is game code: pathfinding, forecasts from your recent play, and menus of fair options scored by the game. The voice lines are pre-rendered audio files, synthesized offline with a text-to-speech model; the game ships the files, not the model. Content made with AI tools during development (the painted art, the voices, and more) is listed in [docs/STEAM-AI-DISCLOSURE.md](docs/STEAM-AI-DISCLOSURE.md).

## Run it

Install Node.js 22.13 or newer (24 recommended), then:

```sh
npm install
npm run dev
```

Open http://localhost:3000. Guests save on the device, and no database is needed to play. Accounts and cross-device saves need MongoDB; see [docs/ONLINE-SETUP.md](docs/ONLINE-SETUP.md).

On Windows, if PowerShell blocks `npm.ps1`, use `npm.cmd install` and `npm.cmd run dev`, or the Command Prompt.

```sh
npm test          # Node test suites
npm run build     # type-check and production build
npm run preview   # serve the production build on port 3000
```

## Editions

One codebase builds three editions, chosen by `FARSHORE_DEPLOYMENT_MODE`:

| Value | Edition |
|---|---|
| unset | The full game on your own computer |
| `online` | The hosted edition with accounts and saved progress ([docs/DEPLOY-VERCEL.md](docs/DEPLOY-VERCEL.md)) |
| `arcade` | FARSHORE ARCADE: the eight trials for guests, the Docker default ([docs/DEPLOY-DOCKER.md](docs/DEPLOY-DOCKER.md)) |

`docker build -t farshore-arcade .` then `docker run -d -p 3000:3000 farshore-arcade` runs FARSHORE ARCADE with no settings.

## Project layout

```text
app/                 Next.js pages and API routes (thin wrappers around server/)
server/              Request handlers; lib/ holds accounts, database and deployment helpers
src/
  ArcadeApp.tsx      The eight trials (the default game)
  OdysseyApp.tsx     The Journey (the story campaign)
  OpenWorldApp.tsx   The open world
  campaign/          Chapters, the Prologue, combat and story saves
  engine/, world/, systems/   The Babylon.js world: rendering, regions, NPCs, physics
  components/        Screens by area: play, cinema, menu, ai, hud, account
  lib/
    lore/            Every player-facing name (names.ts)
    arcade/          The trial registry, saves, the game runtime, rival menus
    encounters/      The trial engines
    ai/              The explainable rivals and the AI Lab's records
    audio/           Music, sound effects, ambience, voice playback
    telemetry/       Round history for the AI Lab and adaptive difficulty
  styles/            Stylesheets; tokens.css holds the design tokens
public/              Art, audio and fonts
tests/               Node test suites (npm test)
scripts/             Launchers, asset builders and browser checks
docs/                Design notes, deployment guides, credits
```

| To change | Edit |
|---|---|
| A name players see | `src/lib/lore/names.ts` |
| A trial's rules or difficulty | `src/lib/encounters/` and `src/lib/arcade/arcade.ts` |
| How difficulty climbs | `src/lib/encounters/progression.ts` |
| A sound effect / when it plays | `src/lib/audio/sounds.ts` / `src/lib/audio/cues.ts` |

## Documentation

- [Gameplay design](docs/GAMEPLAY_DESIGN.md), [UI design](docs/UI_DESIGN.md), [audio design](docs/AUDIO-DESIGN.md), [game AI](docs/AI_ARCHITECTURE.md)
- [Development](docs/DEVELOPMENT.md), [online setup](docs/ONLINE-SETUP.md), [security](SECURITY.md)
- Open world: [controls](docs/PHASE_2_CONTROLS.md), [world](docs/PHASE_3_OPEN_WORLD.md), [harbor town](docs/PHASE_4_ITHACA.md), [campaign](docs/PHASE_5_CAMPAIGN.md)
- Licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [art credits](docs/ART-CREDITS.md), [asset licences](docs/ASSET_LICENSES.md)
- Earlier designs, kept for reference: [docs/archive/](docs/archive/)
