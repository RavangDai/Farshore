# FARSHORE: how the game AI works

FARSHORE runs no AI model of any kind: no language model, no trained neural network, no model server or API key, no live speech synthesis, no speech recognition. Every rival is game code that runs in the browser, deterministic from the round's seed. The voices the game plays are audio files that were synthesized once, offline, with the Kokoro-82M text-to-speech model; the game ships only the files. [STEAM-AI-DISCLOSURE.md](STEAM-AI-DISCLOSURE.md) lists all content made with AI tools during development.

What "AI" means here is classic game AI: search, forecasting from statistics, rule-based planning, and difficulty that responds to how you play. The AI Lab on the main menu shows every decision with its reasons.

The model-era design (language-model rival lines, commentary, the retrieval Oracle, the trained garden rival, the model server notebooks) was removed on 2026-12-17. Its write-up and measurements are kept for reference in `docs/archive/ai-models/`.

## How the rivals play

In every campaign round the rival's tactic comes from `gamePlan` (`src/lib/arcade/arcade.ts`), which reads your recent rounds, and the rival's moves come from its engine:

| Trial | The rival's rules |
|---|---|
| Hushbloom Garden | Thornwardens patrol waypoints and, from Medium up, chase with A* once they detect you. The tactic shapes the second warden (*pincer* cuts you off, *undertow* takes the junction ahead or the path home). |
| Deepshepherd's Hollow | Gorrath tracks your lane on Easy and forecasts it with a Markov model on Medium and Hard (`src/lib/ai/cyclops.ts`). Every throw is telegraphed and leaves an escape lane (`patternIsFair`, `escapeLanes`). |
| Gale Reaches | Saevra sends telegraphed crosswinds: toward the nearer shore on Easy and Medium, off the next beacon from your predicted course on Hard. |
| Glass Conservatory | Vessaline walks her rounds by lamplight and acts only on what she sees and hears (`src/lib/encounters/glasshouse.ts`): she comes to look at a noise, gives chase once she is sure of you, and searches the ferns after losing you. She is never faster than Kael at a run, and is never told where he is hiding. |
| Choir Narrows | The composition controller (`src/lib/ai/sirens.ts`) learns from each verse and plays its top fair pattern for the next. |
| Gullet Strait | The phase planner (`src/lib/ai/scylla.ts`) plays its top-scored attack plan at each phase's start. |
| Driftwreck Crossing | Telegraphed lightning, thrown only when a safe hop is verified; the tactic chooses where it strikes. |
| Hall of Twelve Rings | Corvane Hask flies each shot option 40 times through the hall's physics (`src/lib/ai/antinous.ts`) and plays the best-scored one. |

The Rescue Race and the Warden Hunt put Corvane in the garden with you. He moves by route search (`src/lib/ai/lotus-agent.ts`): `carefulAction` takes the shortest path that avoids every warden and the tiles beside them, and `rivalAction` adds a fair coin between equally safe steps so no two hunts replay the same.

### Menus and the game's pick

Several rivals choose from a menu of options that the game builds and scores (`src/lib/arcade/decisions.ts`). Every option on a menu is fair by construction: the cave's doctrines pass the same fairness vetoes, the Choir's patterns keep a playable gap, Corvane's block shots only appear when replaying your last arrow shows they would really cost you a ring. The rival plays the top-scored option (`settle`). The engines keep the code path that applies a chosen option (`acceptChoice`), which the tests use to check that any option keeps the round fair.

## The player model (`src/lib/ai/player-model.ts`)

Online behavioural statistics, not machine learning:

- **Occupancy:** exponentially decayed dwell time per option, with a 9 s half-life.
- **Transitions:** a Laplace-smoothed transition matrix, used for the Markov forecast.
- **Reaction time:** measured from a locked telegraph to your answer.
- **Success and failure per option:** which lane or note you defend worst. It is reported only after two samples.

These feed the rivals' option scores, the forecasts and the round report.

## Adaptive pressure

Your last five rounds of each trial (kept on the device, and in MongoDB for signed-in players through `/api/rounds`) set a pressure for the next round. The pressure moves each tuning a bounded step within its difficulty, never past the next difficulty's value. See `GAMEPLAY_DESIGN.md` ("Adaptive pressure") and `src/lib/encounters/progression.ts`.

## Explainability: the AI Lab

In campaign and practice rounds the rival's reasoning stays out of the way: you see only the in-world warnings (the cave's target ring, the wardens' glow, sounds). An AI Lab run shows all of it. `src/components/ai/ai-inspector.tsx` has three modes, cycled with F3:

| Mode | What it shows |
|---|---|
| Immersive | The game only |
| AI Insights | A compact panel: the current action and its short reason |
| AI Lab | The full pipeline: perception, memory, the scored candidate table, the decision, the result, live metrics and the timeline |

The **AI Lab** screen runs any trial at any difficulty without touching the campaign. Every figure it shows is recorded, never estimated:

- **Decision logs.** `LabRecorder` (`src/lib/ai/lab-trace.ts`) sees every engine step of a lab run and keeps every decision the rival commits, with each option's score, the reason, the readings, the forecast and the outcome.
- **Storage.** `src/lib/ai/lab-store.ts` keeps the last 30 runs and their traces in `localStorage` (`farshore-lab-v2`).
- **Charts.** *Survival by round*, *Difficulty comparison* and *Strategy distribution* read the round history (`src/lib/telemetry/memory.ts`), which records every finished round with its time, outcome, difficulty and the tactic the game chose.
- **Difficulty** tab: how each trial grows harder, stage by stage, on Easy, Medium and Hard, read from `src/lib/encounters/progression.ts`, the table the engines play by.
- **Your last 5** tab: each trial's five most recent rounds and the pressure they set.

## Testing it

- `tests/decisions.test.mjs`: menus keep their promises on every tier; a stale or off-menu choice is ignored; the Choir's and the cave's fairness hold under any option.
- `tests/plans.test.mjs`: every plan changes play in every trial.
- `tests/cave-runner.test.mjs`, `tests/mythic.test.mjs`: the engines, including the cave's invariant checker across thousands of situations.
- `tests/lotus-race.test.mjs`, `tests/lotus-hunt.test.mjs`: the race and hunt rules, and that the guardian-aware route search avoids the patrol that plain A* walks into.
- `tests/deployment.test.mjs`: no model endpoint, AI runtime package, speech synthesis or deleted AI route can come back into the app, server or source.
