# FARSHORE - Eight Trials. One Journey Home.

**FARSHORE** is the game's official name; Homer's *The Odyssey* is its story inspiration. The illustrated arcade interface follows the supplied FARSHORE concept, with an interactive eight-trial selector, temple menus, matching character art, and a shared arcade HUD. See [visual design and asset prompts](docs/FARSHORE-VISUAL-DESIGN.md).

## Immersive gameplay stage and explainable AI

Gameplay now opens in a full-viewport, fixed-16:9 stage (`F` for fullscreen, `Escape` to pause) instead of a small canvas embedded in the page — see [UI_DESIGN.md](docs/UI_DESIGN.md). Cyclops' Cave was rebuilt as a true perspective three-lane runner with a real explainable-AI opponent: every decision Polyphemus makes is recorded with the actual candidates it scored, the one it chose, a grounded reason, and a fairness guarantee that it withholds any attack it can't prove is survivable. Press **F3** during any encounter to cycle Immersive → AI Insights → AI Lab and watch that reasoning live. A dedicated **AI Lab** (Professor mode, from the main menu) lets you run any encounter at any difficulty, side by side, with no effect on your campaign save.

**Where the AI is.** Pretrained models write and speak; the game's rules play the eight trials. A language model (served from a Colab or Kaggle GPU notebook in the normal setup) writes the Oracle's questions, the rival's taunt, the live commentary, the closing recap and Pythia's answers. Kokoro-82M speaks them. Every rival's moves come from its engine: pathfinding, forecasts and menus of fair options scored by the game. The one model that plays is a trained PPO Odysseus, run in the browser with ONNX Runtime Web, in the Lotus Rescue Race and the Lotus Hunt. A language model is too slow to steer a game frame by frame, so it narrates; the small trained policy reads the game's state as numbers and picks a move in milliseconds. The earlier design, in which the model chose rival moves and Athena answered questions in Ithaca, was switched off on 2026-11-14; its code and tests remain. Full detail in [AI_ARCHITECTURE.md](docs/AI_ARCHITECTURE.md), [GAMEPLAY_DESIGN.md](docs/GAMEPLAY_DESIGN.md), and [UI_DESIGN.md](docs/UI_DESIGN.md).

The online app uses MongoDB, Better Auth email/password accounts, arcade saves across devices, and private AI provider settings. Run `npm.cmd run dev` and open http://localhost:3000. Database setup can wait: guest games work on the device without it. Configuration and Node hosting instructions are in [ONLINE-SETUP.md](docs/ONLINE-SETUP.md).

The paragraphs below describe gameplay and the earlier local setup. For the current online build and security boundary, use the setup guide and [SECURITY.md](SECURITY.md).

An eight-encounter Greek mythology arcade adventure: Lotus maze rescue, Cyclops cave runner, Aeolus wind sailing, Circe falling-potion match-3, Sirens four-lane rhythm, a Scylla & Charybdis naval boss fight, Calypso raft hopping, and the archery contest at Ithaca.

**The Oracle's Key: retrieval-augmented generation.** Before each campaign encounter, the Oracle asks a multiple-choice question about that episode of the *Odyssey*; answer it to open the way. Its library is all 24 books of Samuel Butler's public-domain translation, Bulfinch's chapters on the wanderings and 31 Wikipedia articles saved at fixed revisions, about 1,500 passages tagged by trial. Each question starts from a facet of the trial you have not met lately; the game searches by meaning (EmbeddingGemma or Qwen3-Embedding, served by Ollama, Colab or Kaggle) and by keywords (BM25), leaves out passages your recent questions came from, reranks the shortlist with a cross-encoder when the Kaggle notebook serves one, and picks three varied passages. Your connected model writes the question from those passages only, and the server checks the quoted evidence against the text, and checks that it is not one of your recent questions in other words, before you see it. *How the Oracle chose this question* shows every step. Turn it off in Settings. Details: [AI_ARCHITECTURE.md](docs/AI_ARCHITECTURE.md#the-oracles-key-retrieval-augmented-generation). To rebuild the text corpus: `node scripts/build-oracle-corpus.mjs`.

**The Oracle of Delphi.** The light on the map's eastern shore (also in the main menu and on every result screen) is Pythia's temple. Talk with her, by typing or by voice, about why you lost, what you do too often, what lies ahead. She is your connected model, answering from telemetry the game recorded in your own rounds: every sentence is checked against that record before you see it, and *Vision source* lists the facts behind it. Ask for a prophecy and save the card; the journal keeps it until a later round fulfils it or breaks it, judged by the game's rules, never by the model. She remembers you between visits, on this device or with your account. Details: [AI_ARCHITECTURE.md](docs/AI_ARCHITECTURE.md#the-oracle-of-delphi). To rebuild the temple's image layers: `python scripts/oracle/build_assets.py` (numpy, opencv-python, Pillow).

**Rescue Race against a trained AI.** In the Land of the Lotus-Eaters briefing, **Race the trained AI** puts you on one board and a reinforcement-learning rival on a second: the same garden, ship, sailors and guardians, one shared clock. The rival is a PPO policy trained with Stable-Baselines3 on the game's own rules and run in your browser with ONNX Runtime Web; no language model is involved. Pick the classic garden, the showcase garden with a patrolled crossing, or a new random garden; **Race Again** and **New Maze** restart. Races are exhibitions and never change your voyage. Training, evaluation and export: [training/README.md](training/README.md); results: [docs/ai-eval/lotus-race.md](docs/ai-eval/lotus-race.md).

Choose **New Game** after the cinematic opening, follow the connected island map, and complete each encounter to unlock the next. After each encounter, **Next encounter** plays a short crossing filmed from Olympus: Odysseus walks down from the island he won, sails the chart's route and walks up onto the next island, while the rival prepares its strategy. Enter, Space or Escape skip it, it is left out under reduced motion, and **Settings > Showcase** can preview it without changing your voyage. Every island has Easy, Medium, and Hard difficulty, its own briefing, practice, pause/resume, retries, and saved scores and medals. Keyboard and touch controls work without sound. The How to Play screen includes a real A* rescue demonstration.

The existing arcade engines, audio, local/account saves, optional model preparation, and earlier modes are preserved. Three- and five-stop saves migrate without losing clears. The original Cyclops grid game remains available as practice in its briefing. Details of the adaptation and save behavior are in [ODYSSEY-ADAPTATION.md](docs/ODYSSEY-ADAPTATION.md).

Online, every encounter needs a **connected model**. In **No-internet mode** with no model on this computer, or with **No AI, no internet** switched on, the game runs the trials with the same rivals and skips the Oracle's question and commentary. When a briefing opens, the game uses up to five recent attempts to pick the rival's tactic and explain the choice. It uses the gentler tactic after two losses in a row. The model writes the rival's opening taunt and live spoken commentary. Game code owns the rival's moves, scoring, collisions, warnings, and progress. See [Connect the AI rival](#connect-the-ai-rival-required-to-play).

Guests save on the device; signed-in players synchronize through MongoDB. New Game confirms before resetting a voyage. Failed attempts do not unlock islands. Practice and demonstrations do not advance progress. The retained accessibility passage is explicitly confirmed, marked Assisted, and earns no medal. Unfinished encounters restart after a reload.

```powershell
npm.cmd run dev
npm.cmd test
npm.cmd run build
```

Keep the Node server running. Earlier modes remain in **Settings > Earlier Farshore modes**: [Circe's mystery](http://localhost:3000/?mystery) and the [original advice voyage](http://localhost:3000/?voyage), each with separate progress.

## Earlier modes and original voyage notes

The sections below preserve setup, source, art, and AI notes for the earlier modes. The arcade rules are documented above.

## Story and map

The journey now starts with the Cicones after Troy, includes the Laestrygonians and the Phaeacian court, and ends with Penelope’s recognition and peace on Ithaca. Open **What happens in Homer?** beneath an encounter to compare the game with the poem. **Story & Sources** on the title screen includes links and a downloadable [presentation source guide](public/story-sources.md).

The map uses real Natural Earth coastlines, selectable shores, route progress, zoom, and source notes. Legendary locations are marked as illustrative; Oceanus is symbolic. It is a narrative map, not a proven historical itinerary.

To rebuild its vector layer, download the [Natural Earth land GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_land.geojson), then run `node scripts/build-map.mjs <path-to-ne_50m_land.geojson>` from the project root. This regenerates `src/lib/story/map-land.ts` without adding a runtime dependency.

Choices can change the route: keeping the wind bag sealed leads to an earlier arrival; sparing Helios’s cattle preserves the remaining companions and avoids the shipwreck and captivity. Otherwise, the full route follows fifteen chapters. Old saves retain their counsel and scores; new chapters are added ahead of an ongoing voyage. Begin a new voyage to experience the revised story from the Cicones. Replay the introduction from **How to play** without resetting progress.

Dialogue now appears in character-linked speech bubbles, with animated scenery and clearer time/trust feedback. Select **Enable music & sounds** on the title screen for an original retro maritime soundtrack. Music changes with the voyage, with separate music/effect volumes in **Music & Settings**. Audio is synthesized locally with Web Audio; it needs no downloads or account. It pauses in hidden tabs and during dictation, and music lowers during spoken replies.

The sea has separate moving currents, foam, and shimmering reflections, masked to the water in each landscape. Odysseus blinks and speaks with small pixel mouth movements, expressive brows, nods, and a head shake. His acting follows the scene and his decision; it does not analyze emotion in your voice. Speaking motion follows both the text reveal and spoken replies.

Settings also include instant dialogue and **Scene motion**: **Follow device** respects your system's reduced-motion preference, **Animated** explicitly enables the scenery and character acting, and **Still** stops the motion. Scenery pauses while a menu is open or the tab is hidden. **Show full text** skips an individual text reveal. Audio, volume, and reading preferences are saved in this browser.

Dictation depends on the browser's speech service as well as microphone access. Wait for **Listening**, speak, then stop and review the transcript before sending. A connection failure is different from no speech being detected. The game now reports microphone permission, capture, service, network, and silence failures separately, with retry and typing options. Existing text remains intact.

Brave exposes a speech API without a working recognition service. On Windows, Farshore offers **Voice typing** in Brave: click it to focus the counsel box, then press **Windows + H** to start [Windows voice typing](https://support.microsoft.com/en-US/accessibility/windows/use-voice-typing-to-talk-instead-of-type-on-your-pc). The webpage cannot open the Windows voice panel itself. This requires an internet connection and a working microphone. Other supported browsers keep the **Dictate** control. See [Brave's speech-recognition issue](https://github.com/brave/brave-browser/issues/2802). Progress is local to each browser, so switching browsers does not move your save.

## Start in VS Code (Windows, macOS, or Linux)

1. Install Node.js 24 from https://nodejs.org/ if needed. Node 22.13 or newer also works. Restart VS Code after installing Node.
2. Extract the ZIP. In VS Code, choose **File > Open Folder** and select **Farshore-VSCode**, the folder containing `package.json`.
3. Choose **Terminal > New Terminal**. Run these commands one at a time:

```sh
npm install
npm run dev
```

4. Open **http://localhost:3000** in your browser. Press **Begin voyage**. Earlier modes are available in Settings.
5. Leave the terminal running while you play. Press **Ctrl+C** in the terminal to stop.

Next time, only run `npm run dev`. Installation requires internet. All artwork and fonts are included locally. Story mode needs no API key or external model.

Use the npm command to start the game and server endpoints. Live Server does not run the account or model APIs.

## If Windows PowerShell blocks npm.ps1

In VS Code's terminal dropdown, choose **Command Prompt**, or use:

```bat
npm.cmd install
npm.cmd run dev
```

No PowerShell security policy change is needed. If npm is not recognized, install Node and restart VS Code. For a different port, run `npm run dev -- --port 53173` and open the printed address. Match `BETTER_AUTH_URL` to that origin when enabling accounts.

## Project layout

```text
app/                 Next.js pages and API routes (thin wrappers around server/)
server/              Request handlers behind the Next.js API routes
  lib/               Server-only helpers: accounts, database, model calls, the built-in voice
src/
  ArcadeApp.tsx      The eight-trial arcade (the default game)
  VoyageApp.tsx      The earlier advice voyage (?voyage)
  MysteryApp.tsx     The mystery case (?mystery)
  components/
    play/            The encounter screen: stage, HUD, the three engines' views
    ai/              AI inspector and AI Lab
    menu/            Voyage map, trial selection, preferences
    voyage/          The advice voyage's portraits, speech bubbles and map
    ui/              Shared buttons, dialogs and text areas
  lib/
    arcade/          Trials, saves, the game runtime, commentary and the rivals' voices
    encounters/      The game engines: the cave runner, mythic duels, adventures
    ai/              The explainable AI opponents
    render/          The 3D cave and sprite drawing
    audio/           Music, sound effects, ambience, and what each game event sounds like
    speech/          Spoken voices and dictation
    story/           Lore, cast, and the Mediterranean map
    voyage/, mystery/, online/   The earlier modes and online saves
  styles/            Stylesheets; tokens.css holds the design tokens
public/              Art and fonts
tests/               Node test suites (npm test)
scripts/             Development and production launchers, the model evaluation and the map builder
docs/                Design notes, credits, model evaluation results and screenshots
colab/               The model-server notebook, for a Google Colab GPU
kaggle/              The same notebook, for a Kaggle GPU (read its account warning)
```

| To change | Edit |
| --- | --- |
| A trial's rules or difficulty | `src/lib/encounters/` and `src/lib/arcade/arcade.ts` |
| A character's voice | `src/lib/arcade/rivals.ts` |
| A sound effect | `src/lib/audio/sounds.ts` |
| When a sound plays | `src/lib/audio/cues.ts` |
| An encounter's ambience | `src/lib/audio/ambience.ts` |
| The music | `src/lib/audio/voyage-audio.ts` |

Changes appear while `npm run dev` is running. In VS Code, **Terminal > Run Task > Run Farshore** is also available after installation.

## Connect the AI rival (required to play)

Any OpenAI-compatible chat server works. This project normally runs its models on a notebook GPU, on Colab or Kaggle; a model on your own computer works the same way.

**On Colab or Kaggle (the setup this project uses; personal use, at your account's risk).** One notebook serves both hosts. [`colab/farshore_model_server.ipynb`](colab/farshore_model_server.ipynb) and [`kaggle/farshore_model_server.ipynb`](kaggle/farshore_model_server.ipynb) are the same file, so when one host fails or runs out of GPU time, the other runs the same models.
- **On Colab:** open it, choose a T4 GPU runtime and *Run all*.
- **On Kaggle:** choose *File → Import Notebook*, set the accelerator to GPU T4 x2 and Internet on, and use *Run All*.

It serves the models behind an API key and a Cloudflare tunnel, tests each job, and prints every `.env` line filled in. Paste them over the old ones and restart the game server.

Its default preset, **Standard**, fits Colab's single 15 GB T4, in about 13 GB:
- Qwen3.5 9B writes the Oracle's questions and speaks as Pythia.
- Qwen3.5 4B comments.
- EmbeddingGemma searches the Oracle's library.

On Kaggle's two T4s the gateway also runs the BAAI/bge-reranker-v2-m3 cross-encoder. Colab's single T4 has no room for it, so there the game keeps the shortlist in its search order. Switching hosts therefore changes only the address, the key and the two reranker lines.

The other presets are Gemma 4 12B, the measured Gemma 3 setup, Fast, and two Power presets (Qwen3.5 27B or 35B) that need Kaggle's two GPUs.

The voice is the game's built-in Kokoro on your computer; the notebook can serve Kokoro from Colab if you turn it on. The paraphrase check (all-MiniLM-L6-v2) and the trained Lotus rival also run on your computer.

**On this computer.** The recommended model is **`qwen3:4b-instruct`** (Qwen3-4B-Instruct-2507, Apache 2.0): it scores 69.6 on MMLU-Pro against 22.2 for Llama 3.2 3B, follows JSON schemas reliably, and has no slow thinking phase, which matters for live commentary. Install Ollama from https://ollama.com/, run `ollama pull qwen3:4b-instruct` and, for the Oracle's passage search, `ollama pull embeddinggemma:300m`. Then set in `.env` and restart the game server:

```env
FARSHORE_MODEL_URL=http://127.0.0.1:11434/v1/chat/completions
FARSHORE_MODEL_NAME=qwen3:4b-instruct
```

On a CPU-only laptop a commentary line takes about 3 to 7 seconds. The bard's opening line is written while you read the briefing, which also warms the model's prompt cache for the encounter. Setting `OLLAMA_NUM_PARALLEL=2` for Ollama keeps both the Oracle's and the commentary's prompts cached.

Both hosts restrict this kind of use. Kaggle's [Acceptable Use Policy](https://www.kaggle.com/aup) lists "server farming" and "activity unrelated to ML data science" as abuse, and [Colab's FAQ](https://research.google.com/colaboratory/faq.html) disallows "web service offerings not related to interactive compute with Colab", so either may end the session or act on the account. Ollama on your own computer, or a hosted API, has no such risk.

**Online accounts.** Signed-in players add an OpenAI, Groq or OpenRouter connection under Account.

**No internet.** Settings → AI & Oracle → *No-internet mode* runs everything on this computer, with no change to `.env`. With no model running here, you **play without AI**: every trial starts, the rivals play as always, and the Oracle's question, the taunt, the commentary and the recap are left out; starting Ollama brings them back within 15 s. With Ollama running, Ollama writes the Oracle's questions, the commentary and Pythia's words, and searches the Oracle's library, which is bundled with the game. The voice is the built-in Kokoro, model files load from `.cache` without downloading. Accounts still work with your `MONGODB_URI`, but a signed-in player's saved AI connection is not used in this mode. Pull the two models once while online (`ollama pull qwen3:4b-instruct`, `ollama pull embeddinggemma:300m`) and run Kokoro and the Oracle once so their files are cached. The switch survives a restart (`.cache/offline.json`). `FARSHORE_OFFLINE=on` in `.env` fixes it on, and `FARSHORE_OFFLINE_MODEL`, `FARSHORE_OFFLINE_EMBED_MODEL` and `FARSHORE_OFFLINE_URL` change what it uses. Only a game server on your own computer can be switched; a hosted one refuses. When a remote model service (Kaggle, Colab) cannot be reached, the status suggests the switch.

**No AI at all.** Settings → AI & Oracle → *No AI, no internet* plays the game directly. It is no-internet mode with no model at all, even if Ollama runs here. Every trial starts straight away, with no Oracle's question, taunt, commentary or recap, and Pythia is silent. Turning it off returns to your no-internet setting. `FARSHORE_NO_AI=on` in `.env` fixes it on.

**A model for each job.** `FARSHORE_MODEL_NAME` is the main model. It writes the Oracle's questions, the commentary and Pythia's words unless the settings below name other models. It also answers the switched-off requests (rival plans, in-game decisions, Athena and debriefs) that the tests and `scripts/ai-eval.mjs` still send. Five optional settings name other models for the other jobs:

- `FARSHORE_COMMENTARY_MODEL`: a smaller, faster model for the live commentary;
- `FARSHORE_ORACLE_MODEL`: the model that writes the Oracle's questions;
- `FARSHORE_PYTHIA_MODEL`: the model that speaks as Pythia in the Oracle of Delphi;
- `FARSHORE_EMBED_MODEL`: the embedding model for the Oracle's library search;
- `FARSHORE_RERANK_MODEL`: a cross-encoder that reorders the Oracle's shortlist, at a `/v1/rerank` endpoint (the notebook serves one on Kaggle).

To compare models on the game's real requests, including 16 Oracle questions, run `node --experimental-strip-types scripts/ai-eval.mjs --url <chat URL> --model <name> [--key <key>]`. To compare embedding models (and a reranker) on the library search, run `scripts/rag-eval.mjs --embed <embeddings URL> --model <name> [--rerank <rerank URL>]`. Results go to [docs/ai-eval](docs/ai-eval/README.md).

Optional settings: Voices are covered in [Voices and sound](#voices-and-sound). Voice, commentary and volume can be switched off in Settings.

## Mock AI service (testing every AI state)

Every model request from the arcade (rival status, the Oracle's questions, the taunt, live commentary and the recap, and the switched-off strategy, in-game decision, Athena and debrief requests) goes through one module, `server/lib/model-api.ts`. It asks the mock service, `server/lib/mock-ai.ts`, first. When a mock mode is set, the mock answers and no model is called. With no mode set, normal play uses the live model.

Since 2026-11-14 the game itself no longer asks for a strategy (`POST /api/arcade`), in-game decisions (`/api/decide`) or Athena (`/api/athena`). The rows below about strategies, and the table of in-game decisions and Athena, describe what those requests return to the tests and to `scripts/ai-eval.mjs`; in play, the modes reach the Oracle, the taunt, the commentary and the recap.

| Mode | What the player sees |
| --- | --- |
| `success` | A strategy after about 1.5 s. Asking again gives a different one. |
| `slow` | The loading state for about 12 s, with elapsed time, Cancel and (after a first strategy) Keep the previous strategy. Cancel stops the request and waits for the player. |
| `uncertain` / `uncertain-once` | The low-confidence state: the strategy did not pass the game's checks and was set aside. `-once` recovers on the retry. |
| `error` / `error-once` | The error state, "The rival is not ready", with "Prepare the rival again". `-once` recovers on the retry. |
| `offline` | The "No AI rival connected" state with connection steps. |

The same modes drive the switched-off in-game decisions (`/api/decide`) and Athena (`/api/athena`), which only the tests and `scripts/ai-eval.mjs` call now:

| Mode | In-game decisions | Athena |
| --- | --- | --- |
| `success` | The model's pick in about 0.6 s, cycling through the menu, so it sometimes differs from the game's own top option. | An answer naming the fact it used, so the "Athena used" chips show. |
| `slow` | No answer before the wait runs out: the inspector shows the menu while the model is choosing, then *Game's pick*. | "Athena considers the hall…" for about 12 s. |
| `uncertain` | The reply is rejected at once, and the game's own pick is labelled as such. | "Athena's answer could not be checked against the hall". |
| `error` / `offline` | As `uncertain`, with the reason "could not be reached". | "Athena cannot be reached". |

Set a mode in either of two ways:

- **For one browser window** (local server only): open `http://localhost:3000/api/ai-mock?mode=error-once`. The page lists every mode, and `?mode=off` returns to the live model.
- **For the whole server**: start it with `FARSHORE_AI_MOCK=slow` (for example `$env:FARSHORE_AI_MOCK="slow"; npm.cmd run dev` in PowerShell).

The mock needs no model, API key or network. `tests/mock-ai.test.mjs` covers it.

**Before/after captures.** The in-play "Opponent plan" panel was reworked after the first usability round: action and target first, one short reason, the forecast labelled as a prediction, the last observed result kept apart, and the algorithm under "How it decided". Add `?ui=baseline` to the URL (for example `http://localhost:3000/?ui=baseline`) to show the panel as it was first tested.

## Design tokens

Colour, type and spacing are defined once in `src/styles/tokens.css`:

- **Colour:** background, surface, text, muted text, one accent (gold), an AI colour (cyan), error and success.
- **Type:** four font families and five text sizes.
- **Spacing:** one scale (4, 8, 12, 16, 24, 32 and 48 px).

The other stylesheets read these variables. `docs/UI_DESIGN.md` explains when each one is used.

## Voices and sound

**Voices.** The bard and every rival speak with natural Kokoro-82M voices, run inside the game server: no API key or extra service. The model (about 180 MB) downloads into `.cache/models` the first time, and **Settings** shows the progress. The server loads it while it starts (`instrumentation.ts`), so the voice is ready before the first screen, and it speaks the prologue, crossing and test lines into `.cache/voice` ahead of time, so those play at once. Lines the game already knows (a rival's taunt, the bard's opening line) are fetched while you read the briefing. A line someone is waiting to hear always goes ahead of one fetched early, and a line nobody waits for any more is dropped.

Each character has their own voice, every one graded C or better by Kokoro's own table, placed in their world with EQ and a short, clean reverb: Polyphemus booms through the cave, the Sirens sing as a drifting chorus, Poseidon's storm rolls. Nothing is pitch-shifted, so voices keep their natural formants, and every line is brought to the same loudness. Greek names are respelled for the voice only (Scylla is "Silla", not "SIGH-luh"; see `src/lib/speech/lexicon.ts`).

Measured on a Core Ultra 5 125H (`scripts/voice-bench.mjs`, results in [docs/ai-eval/voice-bench.md](docs/ai-eval/voice-bench.md)): the `uint8` export on 8 threads loads in about 3 s, has a line's first piece ready in about 0.9 s and speaks 3.4 times faster than real time, as clearly as full precision. `FARSHORE_TTS_DTYPE` and `FARSHORE_TTS_THREADS` override it; `FARSHORE_VOICE_WARM=off` leaves loading until the game first asks. `FARSHORE_TTS=browser` turns the built-in voice off, and `FARSHORE_TTS_URL` sends lines to any OpenAI-compatible `/v1/audio/speech` server instead, such as the Colab notebook. When the browser speaks, Farshore picks its most natural installed voices (Edge's "Natural" voices, Google's, or Apple's Premium ones) rather than the default.

**Sound.** One audio manager (`src/lib/audio/voyage-audio.ts`) mixes six channels: master, music, ambience, voice, effects and interface, each with its own slider in **Settings > Sound & voice**, beside **Cinematic narration** and **Subtitles**. The FARSHORE audio pack (`docs/ai-eval/Farshore-Audio-Assets`) gives every place its own music and ambience loop, crossfaded between screens and fetched per place. The menu, the voyage map, each trial's introduction, gameplay, victory and defeat each have their own music state, and war drums rise under the music as a pursuer closes in. Each island also has an identity of occasional sounds: Lotus chimes, the Cyclops' distant roar and footfalls, Aeolus' sails and thunder, Circe's potions and magic, the Sirens' far song, Scylla's roars and the maelstrom, Calypso's raft and spray, Ithaca's bowstrings and targets. Gameplay effects stay physical models made in code (plucked lyre strings, struck bronze and stone, splashes, Polyphemus' roar), rendered when a briefing opens and following what happens, so footsteps quicken with your speed.

The pack's 21 voice lines were re-rendered with the game's own Kokoro voices (`scripts/audio/render-voices.mjs`): the bard narrates the opening (once per device), each trial's arrival and the homecoming (once per voyage), victory and defeat (when no live recap is coming); Circe, the Sirens, Polyphemus and Odysseus speak at real moments in play; the Oracle, in one hushed voice of its own, speaks only for something that happened: a rival prepared or changed its tactic, a lead that changed hands, or no language model for the trained-rival race. Music and ambience dip while anyone speaks, and a live line from the model never has a recorded one talk over it. `scripts/audio/master_audio.py` masters the pack (loudness per category, seamless loops, de-clicked effects) into `public/audio/farshore`. The bard also narrates each trial's **How to play** film, which a first-time player sees over a live demonstration. It has 36 more lines in the same voice, rendered by `scripts/audio/render-tutorial.mjs` and mastered by `scripts/audio/master_tutorial.py` (see `docs/GAMEPLAY_DESIGN.md`). Sound starts on a player's first click or key press, and pauses in a background tab.

## Earlier advice voyage: optional local AI

The default **Story mode** uses authored scenes and simple wording rules, not a trained AI model. AI is optional and not installed with this project.

If you already run an OpenAI-compatible model server, copy `.env.example` to `.env` and set its full chat-completions URL, model name, and any key. Restart `npm run dev`, then select AI dialogue in the game's Settings.

For the project's planned Ollama setup, install Ollama from https://ollama.com/ and run `ollama pull llama3.2:3b`. While Ollama is running, use:

```env
FARSHORE_MODEL_URL=http://127.0.0.1:11434/v1/chat/completions
FARSHORE_MODEL_NAME=llama3.2:3b
FARSHORE_API_KEY=
```

Local Llama 3.2 3B was connected and verified through the API and browser on September 23, 2026. Browser dictation and spoken replies depend on browser support. Voice input may use its online speech service; typing always works.

Keep Ollama running while you play. Settings checks the model service's `/models` endpoint and confirms that the configured model is listed. If Ollama was closed, open it and select **Check connection again**. A successful status check confirms availability; a real turn still needs to produce a valid reply. The app allows up to 90 seconds for a reply, including loading the model. A failed turn keeps your counsel and offers **Try AI again** or **Send in Story mode**. Story mode is used only when you choose it.

## Deploy FARSHORE ARCADE (Docker)

`docker build -t farshore-arcade .` builds FARSHORE ARCADE: the eight trials alone, for guests. It has no AI, no accounts or database, and no story campaign or open world (both stay in the code; their routes send players to the trials). It needs no settings. Run it with `docker run -d -p 3000:3000 farshore-arcade`. Build, hosting (VPS, Render, Railway, Fly.io) and what is left out: [`docs/DEPLOY-DOCKER.md`](docs/DEPLOY-DOCKER.md). Without Docker: `FARSHORE_DEPLOYMENT_MODE=arcade` with `npm run build` and `npm start`.

## Deploy online (Vercel)

Set `FARSHORE_DEPLOYMENT_MODE=online` to build the online edition from this same code: no language model, Ollama, Kaggle or Colab, no AI API keys and no built-in voice. Every trial starts straight away with the recorded narration, voices and music. The rule-based rivals, the trained Lotus rival, the AI Lab charts, accounts and saved progress stay. Leave the variable unset for the full local game. Vercel setup, environment variables and what is hidden: [`docs/DEPLOY-VERCEL.md`](docs/DEPLOY-VERCEL.md).

## Other commands

```sh
npm test
npm run build
npm run preview
```

Build checks TypeScript and creates the production Next.js app. Preview serves that build on port 3000. Production requires server environment variables from the setup guide; machine-wide local AI is development-only.

Guest saves and earlier-mode progress are scoped to the browser and local address. Signed-in arcade progress follows the account when both deployments use the same database. Different local ports have separate guest saves.

The online edition uses React, TypeScript, Next.js, MongoDB, Better Auth, Tailwind CSS, and Radix UI. Original design notes, narrative sources, HCI limitations, and art credits are in [`docs/PROJECT-NOTES.md`](docs/PROJECT-NOTES.md) and [`docs/ART-CREDITS.md`](docs/ART-CREDITS.md).
