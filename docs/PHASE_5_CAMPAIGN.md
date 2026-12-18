# Farshore Phase 5: The Odyssey, the Prologue

> **Development record.** Written before 2026-12-17, when the game became *FARSHORE: Beyond the Veil* and every AI model was removed. Old names (Ithaca, Odysseus, the Oracle) and model features below are historical; the code now uses the names in `src/lib/lore/names.ts`.

Phase 5 turns Farshore into a story campaign, **The Odyssey: The Journey Home**,
played at `/odyssey`. The first playable part is the **Prologue, "Against the
Tide"**: a storm, a wreck on the Forgotten Shore, three crewmen to find, a first
fight, a boss, and a departure that ends on the title of Chapter I.

Chapters I–VIII and the Epilogue exist only as entries in the chapter registry
(numeral, title, one line, focus, the arcade trial planned for it). The game
says plainly that they are "still being charted".

Nothing was deleted: the eight arcade trials, Free Roam on the Forgotten Shore,
the Harbor of Ithaca, the Oracle of Delphi, the AI Lab and their saves all work
as before (see "Test results"). No other rendering engine was added: the campaign
runs on the Phase 3 Babylon.js world runtime. No external AI service is used.

Not built, by design: the Lotus Wilds, the Cyclops chapter or any other island,
RPG progression, a merchant economy in the campaign, multiplayer and any
real-money purchase.

## Playing it

The main menu leads with one of two entries:
- **The Odyssey**, for a fresh profile.
- **Continue Journey**, for a saved journey, with the chapter and current objective under it.

**New Journey** appears once a journey exists and asks before replacing it.
**Chapter Select** replays finished chapters in their own save slot, which never
touches the main journey. **Arcade Trials** is the arcade as it was.

New Journey offers three difficulties: **Story**, **Hero** and **Legend**. Harder
settings change how enemies behave, never how much they hurt. They see further and
react sooner, telegraph for less time and recover faster, press closer, and keep
their footing longer. On Legend two of them may attack at once.

The Prologue, one objective at a time:

| Stage | What happens | Written to the save |
|---|---|---|
| The storm | Title on black, the ship in the storm, the crew shouting. The film holds at the helm: keep the bow in the band with A and D for 7 seconds. The mast breaks; impact. Two presses skip it. | |
| Awakening | Washed up on the beach: "Find the surviving crew". | Checkpoint (the beach) |
| The wreckage | Walk to the wreckage; Polites calls from behind. **Help Polites up** (E). | When he joins |
| The fallen mast | Head inland over the mast (the jump is taught here). | |
| The crate | **Search the crate** (E): Odysseus's xiphos and aspis. | When they are taken |
| The footprints | Follow the drag marks to the olive grove (the sprint is taught here). | |
| The grove ambush | Two Lotus scouts have Elpenor cornered: defend him. The strike is taught on arrival, the shield when a scout first swings. | Checkpoint (the grove); again when the fight is won |
| Elpenor | **Speak with Elpenor**: crew 2 / 3. | When he joins |
| The ruins | Follow the crushed lotus petals to the temple. | |
| The Warden | A short film, then the boss: the Warden of the Shore, in two phases. The dodge is taught when his first unblockable sweep comes. | Checkpoint (the temple); again when he falls |
| Eurylochus | **Cut Eurylochus free**. The lotus-clue film: the others were taken west, over the water. | Checkpoint (after the temple) |
| Regroup | Back to the beach; the crew walk with you. **Launch the ship's boat** waits until all three are near. | |
| Departure | The boat rows out; the journey map; **CHAPTER I / THE FLOWERS OF OBLIVION**; the chapter's end card. | When the chapter ends (the journey moves to Chapter I) |

A fall in a fight fades to black and returns to the last checkpoint at full
health, with the fight fresh and no film replayed. Escape opens the pause menu:
**Resume Journey**, **Restart Checkpoint** (asks first) and **Return to Main
Menu** (saves first). Its tabs show the journey's timeline, the world settings,
the glass material and the controls.

The controls come from the `odyssey` input profile, which can be rebound in the
main Settings, under Controls.

| Action | Keys |
|---|---|
| Strike | J or the left mouse button. Press again inside the window to chain up to three blows; the third is heavy. |
| Shield | Hold K or the right mouse button. Raising it just as a blow lands parries. |
| Dodge roll | Q or Left Alt. You are invulnerable for part of the roll. |
| Interact | E |
| Sprint | Shift |
| Jump | Space |
| Crouch | C |
| Camera view | V |

Most actions also have a gamepad button, but no gamepad was tested.

## Architecture

```
app/odyssey/                      the route: page.tsx (metadata, not indexed) and a client shell (next/dynamic, ssr: false)
src/OdysseyApp.tsx                the app: what the URL asks for (?new, ?view=chapters, ?replay, ?encounter, dev ?stage),
                                  the lobby, boot (profile, director, region, WorldRuntime), pause, save-and-exit
src/campaign/
  chapters.ts                     the registry: Prologue, Chapters I–VIII, Epilogue; each stage's objective, enter effects,
                                  checkpoint and next stage (data only, linted by the tests)
  events.ts, objectives.ts        gameplay and presentation events; eleven objective types and when each is met
  director.ts                     CampaignDirector: facts first, then the objective; advances only on real events;
                                  checkpoints carry the story's facts (crew, items, encounters) for a faithful restart
  crew.ts                         crew records: missing, found, following, waiting, aboard, lost
  save.ts, store.ts               the versioned save (main and replay slots) in its own IndexedDB database, validated on read
  campaign-store.ts               the HUD's state (objective, crew, vitals, boss, subtitles, tutorials, titles, fades)
  cinematic.ts                    the film director: camera keys over the live scene, fades, lines, cues, skip
  combat.ts                       HeroCombat (input to PlayerCombat, hits on the animation's active frames),
                                  Foe (EnemyBrain, body, blade), Encounter (attack turns, the man you protect, win and loss)
  actors.ts, fx.ts, audio.ts      rigged actors on the navigation crowd, the code-built armoury, hit effects, the layered score
  encounter-adapter.ts            CampaignEncounterAdapter: an arcade trial as a story encounter (ticket, result, no false win)
  prologue/
    region.ts, layout.ts          the Prologue on the Forgotten Shore's build (free-roam objective and boats removed);
                                  checkpoints, zones, crew and foe places, the asset list
    controller.ts                 the Prologue's RegionController: story plumbing, films, fights, crew, prompts, restart, departure
    set.ts, storm.ts, films.ts    the story set (mast, debris, crate, footprints, petals, boat), the storm ship and helm, five films
    script.ts, dev-run.ts         every line of dialogue; the development jump to a stage through the real rules
src/systems/combat/               region-independent rules, unit-tested
  moves.ts                        the hero's three-blow chain, dodge, guard and hurt timings; the enemies' moves
  player-combat.ts                the hero's state machine (stamina, chain windows, invulnerability, guard, parry)
  enemy-brain.ts                  the twelve-state enemy machine, difficulty tuning, poise
  boss.ts                         BossEncounter: phases by health, winded windows, armour, leash, victories (defeat, survive, escape)
src/components/odyssey/
  campaign-hud.tsx                the HUD: objective and crew, vitals, foe and boss bars, tutorials, prompts, subtitles,
                                  helm gauge, letterbox, title cards, journey map, end card
  journey.tsx                     New Journey, Chapter Select, the waiting screen, the journey timeline, the pause menu
src/styles/odyssey.css            the campaign's styles (liquid glass, reduced-motion variants)
```

**The engine stays.** The Prologue is the Forgotten Shore's region build plus a
controller, the hook Phase 4 added for Ithaca. The runtime gained four things:
- A `campaign` option: its own input profile and start, and the open world's save
  neither read nor written.
- `placeHero`.
- A film input context.
- `play()` called before `controller.begin()`, so the opening film never runs under
  the loading screen.

**The director.** Every stage is data: an objective, the effects of entering it
(film, music, encounter, tutorial, a crew call, save) and the next stage. The
director records facts first (crew, items, encounters, films seen, flags), then
checks the objective, so it advances only on a real gameplay event. A film
ending or a button press never completes an objective; the tests lint for it.
Entering a stage with a checkpoint snapshots the facts, and Restart Checkpoint
(or a fall) puts them back. So a restart never leaves a won fight without its
foes, or a rescued man free.

**Saving.** The campaign has its own IndexedDB database (`farshore-campaign`)
with a `main` and a `replay` slot. Records are versioned and validated on every
read, and a damaged record is refused, never half-loaded. The journey is written:
- on entering each checkpoint stage;
- when a man joins;
- when the arms are taken;
- when a fight is won;
- when the chapter ends;
- when the game is paused or left through the menu.

The arcade's and the open world's saves are separate and untouched. A
development `?stage=` run writes nothing.

**Combat.** The hero has:
- A three-blow chain: 22, 24 and 36 damage, the third heavy, with a wider arc and
  longer reach.
- A shield. Blocking costs stamina in proportion to the blow, and raising it within
  0.2 s of the blow parries.
- A 0.55 s dodge roll, invulnerable from 0.03 s to 0.36 s.

Hits land on the animation's active frames, not on the key press. Health and
stamina show in the HUD.

**Enemies.** A twelve-state machine: idle, patrol, investigate, detect, approach,
prepare, attack, recover, retreat, return, staggered, defeated.
- *Movement.* Foes path on the Recast navigation crowd and never teleport.
- *Telegraphs.* Every attack is telegraphed first.
- *Turns.* One foe attacks at a time (two on Legend), the nearest takes the turn,
  and a boss keeps its own.
- *Poise.* Poise decides flinching. A light blow staggers only when it breaks a
  foe's footing, and a foe cannot be staggered again for a moment afterwards, so it
  cannot be stun-locked. The Warden's wind-ups are armoured.
- *Difficulty.* It changes sight, field of view, reaction, telegraph, recovery,
  cadence, spacing, leash and poise. It never changes damage.

**The boss framework.** `BossEncounter` runs phases by health, winded windows
after given moves, armour outside them, a leash back to the arena, and three
victory kinds. The Warden of the Shore (320 health) uses it:
- *Phase one.* Slash, cut and heavy blows.
- *Phase two, from half health.* A lunge and an unblockable sweep join in, the tempo
  rises by 15%, and a second scout wakes.
- *Winded windows.* After a heavy blow or a sweep he takes 1.6× damage for 1.4 s.
  Otherwise his armour lets through 0.55× of each blow.

**Story encounters.** `CampaignEncounterAdapter` lets a later chapter send the
player to an arcade trial (`/?campaign=<token>`). The arcade opens that trial's
briefing in story mode with a "Return to the journey" banner. It writes won, lost
or quit against the ticket and goes back before any arcade record is touched: save,
medals, unlocks, online record and last-five history. The campaign trusts a result
only if the token, trial and encounter match a fresh ticket, so a quit, a stale tab
or a replayed URL can never count as a win. The Prologue has no arcade encounter;
the acceptance run tests the round trip with a quit.

**Presentation.** Films are camera keys over the live scene, with letterbox,
fades, subtitles and cues. Skipping takes two presses: the first arms it, the
second skips, so a stray key never does. The score is Farshore's own stems, mixed
per story state:

> silence, storm, shipwreck, exploration, mystery, combat, discovery, boss, escape, victory, home

It is ducked under dialogue and films. The enemies' swings and warnings sound
where they stand.

## Execution checkpoints

The brief's nine checkpoints, in the order they were worked:

| | Checkpoint | Where it lives | How it was checked |
|---|---|---|---|
| A | Audit; the CampaignDirector | `src/campaign/director.ts`, `chapters.ts`, `objectives.ts` | Unit tests: advances only on gameplay events, films and buttons never move the story, the registry lint |
| B | Campaign state and checkpoints | `save.ts`, `store.ts`, `crew.ts` | Unit tests (round trip, refused records, restarts restore the facts, every rescue and won fight saved); acceptance B7, C7, D1–D3, H8, I5 |
| C | The opening and the shipwreck | `prologue/storm.ts`, `films.ts`, `cinematic.ts` | Acceptance B2–B5 (the helm held with the real keys), I4 (skip) |
| D | The Forgotten Shore as the prologue | `prologue/region.ts`, `layout.ts`, `set.ts` | Acceptance B6 onwards; the Free Roam regression (the shore itself unchanged) |
| E | Tutorials and objectives | stage `enter` effects, `campaign-hud.tsx` | Acceptance C1–C6, F1: one objective and one prompt at a time |
| F | Combat and enemy behaviour | `src/systems/combat/*`, `campaign/combat.ts` | Unit tests (chain, invulnerable window, shield and parry, a telegraph before every strike and only with a turn, poise, boss phases and armour); acceptance F5 and G5, won by a bot pressing the real keys |
| G | Crew tracking; the encounter adapter | `crew.ts`, `encounter-adapter.ts` | Unit tests (a wrong token, a stale ticket, a tampered trial, a result collected only once, a quit is not a win); acceptance C3, G2, H2, E1–E4 |
| H | HUD, sound, chapter transition | `campaign-hud.tsx`, `journey.tsx`, `audio.ts`, the departure | Acceptance F2–F3 (pause), H5–H7 (map, title, end card) |
| I | The whole prologue, start to finish | `scripts/verify-phase5-campaign.mjs` | One run from a fresh profile to Chapter I ("Test results") |

## Performance

All figures were measured on this laptop only:
- Intel Xe-LPG integrated graphics, on mains power.
- Headless Edge at 1366 × 633, Medium preset.

They come from the acceptance run in `.tmp/phase5/acceptance.json` unless marked
otherwise.

**Loading.**

| From the click to play | Seconds |
|---|---|
| New Journey (into the storm) | 14.9 |
| Continue Journey | 11 |
| Back from the arcade's story encounter | 11 |
| A Chapter Select replay | 11.4 |
| A development run on WebGL 2 | 10.6 |
| The main menu, after the chapter's end card | 1 |

Some timings from play:
- From the New Journey click to control on the beach: 69.4 s,
  14.9 of them loading. That includes watching the opening
  through and holding the helm.
- After a restart, the fight wakes 1.7 s after the
  screen fades back in.
- The crew walk from the temple to the boat on their own in 18.7 s.

**Frame time.**

| Where | Backend | Frames | Median | p95 | p99 |
|---|---|---|---|---|---|
| The beach, exploring | WebGPU | 1,200 | 11.1 ms | 21.8 ms | 22.3 ms |
| The grove ambush, the bot fighting | WebGPU | 600 | 22.1 ms | 22.4 ms | 33.3 ms |
| The grove ambush, the bot fighting (a fresh page) | WebGL 2 | 600 | 11.2 ms | 22.3 ms | 22.5 ms |

The two ambush rows differ in more than the backend. The WebGPU sample is taken
mid-journey, straight after a restart; the WebGL 2 sample comes from a fresh page.
A separate measurement compared the backends alone. It ran the same ambush on fresh
pages (`/odyssey?stage=defend`, then with `&backend=webgl2`) with the same bot, one
after the other, and reports the mean frame rate over each sample:

| Backend | Nobody at the keys (400 frames) | The bot fighting (600 frames) |
|---|---|---|
| WebGPU | 60.1 fps (p95 22.3 ms) | 58.9 fps (p95 33.2 ms) |
| WebGL 2 | 81.5 fps (p95 22.2 ms) | 77.6 fps (p95 22.3 ms) |

So on this machine WebGL 2 is faster in the fight, as Phase 4 found in the town.
The acceptance run's WebGPU fight was slower than the fresh page's 59 fps mean,
and why was not established. The restart check below found nothing left behind
by restarts.

**What the scene holds.**
- On the beach: 307 meshes, 112
  materials, 158 textures and 8
  skeletons.
- In the ambush: 315 meshes.
- The JS heap: between 431 and 606 MB across the run. No
  collection was forced, so this includes garbage.

**Restarts leave nothing behind.** `scripts/verify-phase5-restarts.mjs` restarts
the Warden fight 10 times. It alternates a fall with Restart Checkpoint from the
boss's second phase, taken with his scout awake and the boss at 155 of 320 health.
It forces a garbage collection after each restart. From the first restart to the
tenth these counts did not change:

| meshes | materials | textures | skeletons | animation groups | particle systems | transform nodes | render observers | lights |
|---|---|---|---|---|---|---|---|---|
| 315 | 112 | 158 | 8 | 0 | 6 | 706 | 1 + 1 | 5 |

The heap moved by −0.3 MB. The record is `.tmp/phase5/restarts.json`.

**Downloads.** The Prologue's own cast and combat clips come to 4.33 MiB: Polites,
Elpenor, Eurylochus, the Warden and his captain, and the combat motion library. A
test holds them under 4.5 MiB, separately from the arcade's budget. The set,
weapons and films are built in code and download nothing.

**Inherited, not new.** The render scale adapts as it has since Phase 3: if the
median of the last 90 frames stays above 18.2 ms, resolution steps down towards
the preset's floor. Phase 5 did not change it and makes no performance-improvement
claims of its own.

## Test results

All of these ran on 2026-12-10 against the development server at
`http://localhost:3000`. The acceptance run, the unit tests, the type check and the
build ran on the final code. The restart, arcade and world checks ran just before
the last change, a one-line save in the campaign's data that none of them reach.

| Check | Result |
|---|---|
| `scripts/verify-phase5-campaign.mjs`: the whole Prologue in a real browser | **53 / 53** checks, 0 console errors |
| `scripts/verify-phase5-restarts.mjs`: 10 checkpoint restarts | **Pass.** Scene counts unchanged, heap −0.3 MB, 0 errors |
| `scripts/verify-phase4-arcade.mjs`: the eight arcade trials | **8 / 8** trials prepare and render |
| `scripts/verify-phase4-ithaca.mjs`: Free Roam on the shore, the Harbor of Ithaca | **84 / 84** checks, 0 console errors |
| `npm test` | **729 / 731.** The two failures are below. |
| `npx tsc --noEmit -p .` | No errors |
| `npm run build` | Succeeds; `/odyssey` is among the routes |

**The acceptance run** starts from a fresh profile and plays to the Chapter I
title. It writes 30 screenshots and `acceptance.json` to `.tmp/phase5/`.
- **A. The main menu.** A fresh profile is offered The Odyssey, without Continue
  or New Journey.
- **B. The opening.** New Journey is started. The storm film is watched through and
  the helm held for its 7 s with the real A and D keys (done after
  7.4 s). The awakening film follows, and the checkpoint
  is saved.
- **C. The beach.** Polites is helped up and the crate searched with E. The save
  then holds the sword and shield.
- **D. Continue.** After a reload, Continue Journey resumes at the same stage, with
  the same crew and arms and no film replayed, and the hero stands where the save
  left him.
- **E. A story encounter.** The arcade opens a trial as a story encounter. Quitting
  returns to the journey unchanged: the ticket is consumed, nothing is won, and the
  arcade's own progress is untouched. A forged token opens nothing.
- **F. The ambush.**
  - Escape pauses, and the Journey tab shows the timeline.
  - Restart Checkpoint mid-fight starts the ambush over at full strength.
  - The bot then wins the ambush with J, K and W in 36.9 s:
    8 hits, 3 blocks, the hero at
    87 health.
- **G. The Warden.**
  - Elpenor is rescued.
  - The Warden's film plays, then his fight starts.
  - A defeat returns to the checkpoint with the boss at full health, the film not
    replayed.
  - The bot then beats him with the real keys in 24.9 s:
    33 hits, 9 blocks, hurt
    5 times, ending at 70 health.
- **H. The departure.**
  - Eurylochus is freed and the lotus-clue film plays.
  - The boat refuses to launch until the crew have walked back on their own.
  - Then come the departure film, the journey map, the Chapter I title and the end
    card.
  - The save moves to Chapter I with the Prologue complete.
- **I. Chapter Select.**
  - The menu names the journey at Chapter I, with no Continue while the chapter is
    unbuilt.
  - Chapter Select shows the Prologue open and the rest charted later.
  - A replay's storm skips on the second press and saves only to the replay slot.
  - New Journey over a journey asks first.
- **J. WebGL 2.** The Prologue boots and plays on WebGL 2, and the development run
  leaves the journey alone.

**What the browser runs found.** The acceptance run took seven attempts. The
earlier attempts, and the probes run alongside them, found:
- *Real problems in the game, all fixed:*
  - The journey was not saved between Polites joining and the crate.
  - The crate's items were recorded after the stage had already advanced, so the
    save missed them.
  - The crew stood frozen, because the controller never updated the navigation crowd.
  - The boat's prompt stayed blocked after the crew arrived.
  - The camera could pass into the boat, which had no collider.
  - Elpenor was stranded off the navigation mesh.
  - A HUD bar set React state from an effect on every frame while it filled, which
    raised "Maximum update depth exceeded" during the helm and stamina recovery. A
    probe reproduced it (2 warnings in 900 frames), and after the fix it gave 0.
- *Faults in the script, also fixed:*
  - Its timing after Restart Checkpoint.
  - Its reading of the helm gauge.
  - A wrong expectation about the menu at an unbuilt chapter.
- *Pages that never started* (see "Known limitations"). These were caused by the
  script itself.

Writing the documentation turned up one more gap: nothing was saved when Elpenor
joined. A save there was added, with a unit test covering every rescue and won
fight, before the final acceptance run.

**The two unit-test failures** predate this phase. Neither test file nor anything
it imports has changed since the last commit (`fbb7e6c`):
- `tests/oracle.test.mjs`, "without the embedding service, retrieval falls back to
  keywords and says so": the expected wording differs from the message the code now gives.
- `tests/voice.test.mjs`, "a remote voice server receives the character's Kokoro
  voice and speed": it expects a remote neural voice to be ready.

## Developer tools

All of these exist only when `NODE_ENV` is not `production`.

- `/odyssey?stage=<id>` starts the Prologue at a stage, such as `wreckage`,
  `defend`, `warden` or `regroup`. The director's real rules are fed the events a
  player would have caused, in order. Such a run never saves.
- `?difficulty=easy|normal|hard` works alongside `?stage`, and `?backend=webgl2`
  forces WebGL 2.
- `window.__odyssey` offers:
  - `controller`, `director` and `store`;
  - `emit(event)`, `skipFilm()`, `teleport(x, z, yaw)` and `zone(id)`;
  - `killAll()` and `hurtHero(damage)`;
  - `counts()`: attacks, hits, blocks, parries, dodges;
  - `helm()`, `music()`, and `films()` (each film and whether it was skipped).
- `window.__world` works as in Phases 3 and 4.
- `scripts/verify-phase5-campaign.mjs` and `scripts/verify-phase5-restarts.mjs` run
  against `http://localhost:3000`. They need Edge, and `FARSHORE_PLAYWRIGHT`
  pointing at a playwright-core install.
  - `FARSHORE_PHASE5_UNTIL=D` stops the acceptance run after a section.
  - `FARSHORE_PHASE5_OUT` changes where results go (default `.tmp/phase5`).
  - Both write into `.tmp/` while the browser runs and copy afterwards (see below).

## Known limitations

- **Only the Prologue is playable.** Chapters I–VIII and the Epilogue are
  registry entries. A journey that reaches Chapter I waits there: the menu names
  the chapter and offers no Continue, and Chapter Select replays the Prologue.
- **No spoken dialogue.** Every line is written and subtitled, and nothing is
  voiced.
- **What the acceptance run does through development hooks.**
  - Places are reached with the development teleport (`zone`), so the walks between
    them are not tested. The zone triggers that move the story are the real ones.
  - The defeat in G4 is dealt with `hurtHero`.
  - The restart check reaches the Warden's second phase with a direct hit.
- **What it does with the real keyboard and mouse.**
  - Holding the helm (A and D).
  - Every interaction (E).
  - Both fights, won with J, K and W.
  - Pausing (Escape).
  - Skipping a film (two presses).
  - The menus and the pause menu's buttons are clicked.
- **Story encounters.** Only a quit was played end to end. A won or lost trial
  reporting back is covered by the adapter's unit tests, not by a browser run.
- **Not tested.** No gamepad and no touch device. Sound was checked from the
  mixer's state (the music state and ducking), not judged by ear. Combat balance
  was judged by the bot, not by players.
- **Headless timing.** Frame times come from headless Edge, whose frame callbacks
  arrive in 11.1 ms steps, so a median reads 11.1 or 22.2 ms. A 60 Hz display was
  not measured, nor was any other hardware.
- **The development server rebuilds on any file write.** Tailwind scans the
  project's files, so `npm run dev` rebuilds whenever any file inside the project
  changes, not only source files.
  - *Measured.* One screenshot written to `docs/phase5/` caused three rebuilds.
    The same write to `.tmp/`, which is ignored, caused none.
  - *The effect.* A page opened during a rebuild could stay on its loading markup
    without React ever starting. Across five earlier acceptance runs this happened
    six times, to `/` and to `/odyssey`, while the script was writing its
    screenshots under `docs/`.
  - *The fix.* The scripts now write to `.tmp/` and copy their results once the
    browser has closed, and the last two runs had no stalls.
  - *Production.* A production build does not watch files.

## Assets and licences

Every source, creator and licence is in `docs/ASSET_LICENSES.md`, in the section
"The Odyssey: the Prologue":
- **Characters and clips.** The Prologue adds five files, all built from Quaternius
  packs (CC0 1.0) and recorded in `public/assets/asset-manifest.json` with their
  source, licence, changes, size and sha256: Polites, Elpenor, Eurylochus, the
  Warden of the Shore and the combat clips. The Lotus scouts reuse Phase 4's warden.
- **Made in code.** The story set, the storm, the weapons, the films and the
  interface are all built in code.
- **Sound.** The music is Farshore's own score stems, recombined per story state.
  The effects are the project's existing sounds plus a few synthesised at runtime.
  No new audio files were added.
- **Nothing proprietary.** Nothing is fetched from another site at runtime, and
  nothing was taken from a commercial game.
