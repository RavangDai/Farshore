# Farshore 2.0 Phase 4: the Harbor of Ithaca

Phase 4 adds a second open-world region, **The Harbor of Ithaca**. It is a working
harbour town on the Phase 3 Babylon.js engine. There are 26 townspeople, six
market stalls (three that trade with you), a shipyard and a boardable ship, a tavern, training grounds and a Temple
of Athena. One objective, **Welcome to Ithaca**, ties them together. The Phase 3
engine was extended, not rewritten. The Forgotten Shore and the eight arcade
trials still work (see "Test results").

Nothing from later phases was started. There is no mission engine, Lotus or
Cyclops expansion, sailing, combat, daily NPC schedules, Fates director,
multiplayer, Steam or real-money purchase. Drachmae are earned and spent only
in the game.

![Arriving at the Grand Harbor](phase4/01-arrival.webp)

## Playing it

The boat for Ithaca waits on Shipwreck Beach once **Echoes of the Shore** is
complete. **E: Travel to Ithaca** plays a crossing card while the shore is taken
down and the town loads. The card shows real progress: bytes downloaded, then
build steps. The return boat waits at the end of the mole (**Sail to the
Forgotten Shore**). There is no controllable sailing. The wallet, pack, ship and
flags travel with you, and each island keeps its own save.

The objective **Welcome to Ithaca** has nine steps, in order:

1. Arrive at the Grand Harbor.
2. Speak with Doros the fisherman.
3. Find the Central Agora.
4. Meet Thalia the merchant.
5. Accept the welcome allowance (+100 drachmae, once).
6. Buy a supply at the market.
7. Meet Nestor at the shipyard.
8. Inspect your ship.
9. Climb to the Temple of Athena.

The new keys are I for the pack and drachmae (also shown in the HUD's key strip),
and 1–4 or the mouse to choose a reply. Space or Enter finishes the line being
spoken. The rest is the Phase 3 `open-world` input profile, rebindable in
Settings › Controls.

| District | What is there |
|---|---|
| Grand Harbor | The mole, quays and piers. Doros mends nets. Porters, a deckhand, a quay guard and fishing boats. The memorial, cargo bound for Scheria, a painted Cyclops charm and a damaged boat on the fishermen's beach. |
| Central Agora | Thalia (general supplies), Phaedra (herbs) and Kastor (equipment and materials). The fountain, the stoa mural of the fleet leaving, and a broken statue of a king without a face. |
| Shipyard | Nestor, two shipwrights at work, slips and timber. The player's ship *The Odysseus* is moored at the Long Pier. |
| Residential | The terraced houses and lanes above the harbour, with citizens walking between them. |
| Temple of Athena | Up the processional stair: the owl statue, the frieze of the contest of the gods and a votive shrine. Kallista introduces the Oracle of Delphi. |
| Training Grounds | Leon's three drills (platform, hurdle, timed gates) and a way to the arcade trials. |
| The Wandering Sailor | Andros's tavern: rest (a checkpoint), rumours and the lotus-eater's words scratched on the wall. |
| The ship | Gangway, deck, the cargo hold (opens the pack) and the captain's place at the steering oars. |

## Execution checkpoints

Each checkpoint was checked in a real browser before the next. The evidence
names a check in `docs/phase4/acceptance.json` (from
`scripts/verify-phase4-ithaca.mjs`) or a unit test in `tests/ithaca.test.mjs`.

| Checkpoint | Contents | Status | Evidence |
|---|---|---|---|
| A. City foundation | Region registered, travel from the shore, terrain and coast, districts, collisions, routes | Done | M1–M4 travel both ways. A6: every one of the town's routine spots is reachable on the navigation mesh from the harbour. G6: a wall stops a 3-second run. G4 and G5: the gangway carries you off the ship and back on. |
| B. Architecture and atmosphere | Harbor, agora, shipyard, temple, tavern, detail, lighting, spatial audio | Done | Screenshots 01–13. K1–K7: per-district sound beds measured from the mix, five positional emitters, ducking during conversation. |
| C. Living NPCs | Navigation mesh, six named characters, two more merchants and 18 citizens, locomotion, activities, dialogue | Done | A2 (26 people), O1 and O2 (13 moved in 45 s, 0 recoveries), B1–B5 and D1–D4, F1–F3, H3–H4, I1, J1–J3. The brain's state machine has unit tests. |
| D. Functional economy | Inventory, merchants, buy and sell, persistent currency, reload | Done | D3–D12, E1–E4, L1. Seven economy unit tests. |
| E. Shipyard | Original ship, boarding, previews, purchases, persistence | Done | F4–F11, G1–G5, L1, Q5. Screenshots 06–09. |
| F. Integration and polish | Objective, glass HUD, discoveries, optimisation, regression, documentation | Done, with the limits under "Performance" | H2 (objective complete), N1 (frost slider), the eight trials (8/8), the shore regression, P1 and Q6, and this document. |

## Architecture

```
src/world/regions/ithaca/
  region.ts        the region: terrain, districts, landmarks, story and temple interactables, checkpoints, the objective
  build.ts         the town in code: quays, mole, piers, houses, stoa, agora, fountain, tavern, slips, training ground,
                   temple and its ramp; props from ithaca-props.glb; collider parts that also feed the navigation mesh
  ship-model.ts    the original ship: hull, sails (four), hull bands, upgrades, deck, gangway; apply(profile.ship) rebuilds what changed
  people.ts        26 people: model, voice, routine (spots, activities, stays), first-meeting stop
  dialogues.ts     eight conversation trees (data only)
  controller.ts    the region's controller: people, conversations, shops, shipyard, training, sound emitters, cameras
src/systems/                       reusable, region-independent rules
  economy/items.ts, economy.ts     items (category, rarity, icon, use or "stored supply"), merchants, buy/sell/pay, validation
  ship/ship.ts                     ship state, prices, previews (withChoice), repairs, validation
  dialogue/dialogue.ts             conditions, replies, cooldowns, cycles, the runner, a lint
  npc/navigation.ts, nav-worker.ts Recast navmesh bake (module worker, IndexedDB cache), crowd, path queries
  npc/npc-brain.ts                 the eight-state machine (idle, working, walking, waiting, talking, interacting, recovering, returning)
  npc/npc-manager.ts, npc-rig.ts   agents, senses, recovery, shadow/detail distance; skinned rigs posed by the shared sampler
src/engine/world/
  progress/profile.ts, profile-session.ts   the traveller's profile (wallet, pack, ship, flags, open regions)
  assets/shared-skeleton.ts        one skeleton per character, one mesh per material (see "Performance")
  audio/world-audio.ts             new beds (harbour lapping, market murmur, tavern room), panned emitters, indoor muffling
src/components/open-world/
  panels.tsx                       pack, stall, shipyard and dialogue panels (liquid glass)
  world-hud.tsx, pause-menu.tsx    wallet and discoveries in the HUD; the pause menu's Glass tab
```

**The engine stays.** Ithaca is a `RegionDefinition` plus a build function, like
the shore. One thing is new: a region *controller* (`ITHACA_CONTROLLER`). The
runtime calls it for interaction candidates, updates, panels, cameras and
disposal. The Forgotten Shore has none and runs exactly as before. The runtime
gained `travel()`, `groundAt()` (raycast spawning, so nobody lands on the
seabed below a mole) and a `showText()` panel. It also gained development-only
hooks, listed under "Developer tools".

**Saving.** Each island keeps its own versioned record in IndexedDB, as in
Phase 3, so travelling to Ithaca never overwrites the shore's progress. Phase 4
adds one shared record, the **profile** (store `profile`, version 1). It holds
the drachmae, pack, stall stock, transaction history, ship, conversation flags,
unlocked regions and the last checkpoint. A fresh profile starts with 250
drachmae. An existing one is never reset: a damaged economy resets only itself
and says so. Every load is validated. Unknown items are dropped, counts are
clamped, duplicate history is removed and the balance can never be negative.

**Economy.** `buy`, `sell` and `pay` take a request id. A repeated id is refused
as a duplicate, so a double click cannot charge twice. Purchases check the stall,
the item, the quantity, stock, funds and how many you can carry. The pack has
categories, rarity and icons. Rations and dried figs restore stamina, and the
Greek lantern can be lit. Everything else is labelled a stored supply for later voyages.

| Item | Price | Item | Price |
|---|---|---|---|
| Travel rations | 15 | Cedar timber | 40 |
| Healing herbs | 25 | Bronze fittings | 60 |
| Olive oil | 10 | Greek lantern | 45 |

**The townspeople.** There are six named characters (Nestor, Thalia, Doros,
Kallista, Leon, Andros), two more merchants (Phaedra, Kastor) and 18 citizens:
- three stall-keepers (fish, pottery, fruit);
- two guards, a shipwright and a caulker, a porter and a deckhand;
- a gardener, two drinkers at the tavern and an elder;
- two townsfolk, a worshipper and two trainees.

- **Navigation.** It is a Recast mesh baked from the same collider parts Havok
  uses, so it cannot disagree with the walls. The bake runs in a module worker
  (about 3 s) and is cached in IndexedDB against a hash of the geometry. A
  reload loads it in a few milliseconds (6 ms in L3).
- **Movement.** A Recast crowd steers the walkers round each other and round
  the player.
- **Animation.** Walk animation follows real speed, so feet do not slide.
- **Behaviour.** The brain moves each person between routine stops (work,
  idle, walk) and stops to face the player when greeted or spoken to. It waits
  when blocked and puts the walker back on the mesh only if it is truly stuck.
  Nothing calls a model.

**Dialogue.** The eight trees are data, and every reply does something real:

- sets a flag, opens a stall or the shipyard, inspects the ship;
- pays the allowance, starts a drill, rests, saves;
- opens the map or controls, travels, or leaves for the arcade (Leon to the
  trials, Kallista to the Oracle).

Conditions read flags, purse and pack. Rumours have cooldowns. Characters greet
a first meeting differently from a later one. A lint (in the unit tests) rejects
unknown nodes, dead buttons and nodes with no way out. Nestor opens, as the
brief asks, with "The sea does not forgive an unprepared captain. Let me see
your vessel.", followed by *Inspect my ship*, *What upgrades do you offer?*,
*Tell me about Ithaca* and *Farewell*.

**Dialogue presentation.**
- *Voice.* Optional and off by default (the speaker button). It uses the
  browser's speech synthesis with a per-character pitch and rate.
- *Camera.* A two-shot over the shoulder. It tries a place over either
  shoulder at three distances. It takes the first with a clear line, past
  architecture and props, to both faces and the point between them, so it
  does not frame through a wall or a lamp post. With Reduced motion it cuts instead of
  gliding.

**The ship.** *The Odysseus* is modelled in code: a black-pitched hull, a
linen sail, a deck, rails, benches and steering oars. The shipyard sells:

| Choice | Price | What changes on the model |
|---|---|---|
| Hull reinforcement | 150 | Bronze bands along the hull |
| Athena's Wisdom sail | 100 | Bleached sail with a gold owl and olive border |
| Crimson Odyssey sail | 100 | Madder-red sail with a black-figure eye |
| Poseidon's Tide sail | 100 | Indigo sail with a pale trident and waves |
| Reinforced mast | 120 | Bronze collars on a heavier mast |
| Cargo expansion | 80 | A cargo net and more stowed cargo |
| Bronze prow ornament | 70 | A bronze ram and painted eyes |
| Shields on the rail | 60 | Round shields along both rails |
| Ochre or azure strakes | 40 | A coloured band along the sheer strake |
| Repairs | 2 per point | The hull's condition (it arrives at 72) |

- **Preview and pay.** Every choice is previewed on the real model under an
  orbit camera (drag to turn, wheel to zoom, slow auto-turn unless Reduced
  motion). Cancelling or leaving restores the ship and charges nothing.
  Confirming pays once. An upgrade already fitted cannot be bought again. A
  sail or finish you own is re-applied for free.
- **Renaming.** The name can be changed: 2–28 characters, starting with a letter.
- **For later voyages.** Hull strength, storm rating and cargo are stored for
  the sailing phase but not used now. The shipyard says so.

**Glass.** The new panels and the HUD wallet use Farshore's own liquid glass
components (`LiquidGlassSurface`, `GlassButton`, `GlassTabs`, `GlassSlider`).
The pause menu's new Glass tab drives the shared appearance (frost, transparency,
refraction, reflections) and saves it to the same key as the arcade. Glass is
used only on the interface panels, never on the 3D scene.

**Sound.** Each district has its own bed: lapping water at the harbour, the
market murmur in the agora, and the tavern's room tone with the sea muffled
indoors. The beds crossfade as you walk. The fountain, two hammers, a saw and
the training blades are positional emitters, panned and attenuated. Gulls and
birds call from time to time. A conversation ducks everything. All of it is
synthesised at runtime, with no new audio files.

## Performance

**Setup.** All figures come from the development laptop: Intel Arc (Xe-LPG)
integrated graphics, headless Microsoft Edge at 1366×633, the Medium preset
the engine picks for this GPU, and the development server.
`scripts/measure-phase4-performance.mjs` stands the hero at each place,
waits 3.5 s, then times 600 consecutive frames. Results are in
`docs/phase4/performance.json`. Headless Edge delivers frames on an 11.1 ms
grid, so a median reads 11.1 or 22.2 ms and says little. The mean frame rate
is the figure to read. "Render CPU" is the scene's own render time per frame
(CPU side), and draws are the draw calls the engine counted. Two earlier
runs that day are in `performance-earlier.json`. The range column spans all
three runs.

| Place | WebGPU fps (mean) | Range over 3 runs | Render CPU (median, ms) | Draws | WebGL 2 fps (mean) | Range over 3 runs |
|---|---|---|---|---|---|---|
| Harbour (arrival) | 56.7 | 54.1–59.3 | 14.6 | 575 | 67.2 | 1 valid run |
| Agora | 55.8 | 48.6–55.8 | 14.9 | 546 | 62.4 | 62.4–75.7 |
| Shipyard | 54.6 | 54.6–66.2 | 15.0 | 479 | 66.1 | 66.1–84.6 |
| Tavern (inside) | 61.1 | 61.1–62.0 | 13.3 | 472 | 68.6 | 68.6–78.8 |
| Temple precinct | 72.3 | 72.3–77.2 | 10.4 | 311 | 84.9 | 84.9–87.2 |
| Residential | 79.8 | 70.5–79.8 | 9.5 | 358 | 82.8 | 79.8–87.2 |
| Training grounds | 82.7 | 76.2–82.7 | 9.2 | 341 | 80.7 | 80.7–83.4 |
| Forgotten Shore (arrival) | 81.5 | 66.3–81.5 | 4.6 | 234 | 89.6 | 89.6–89.8 |

- **The 60 fps target.**
  - *WebGL 2.* Every place averages above 60 fps.
  - *WebGPU.* It is reached in the tavern, temple, residential lanes and training
    grounds, and on the shore. It is not reached in the three busiest
    districts: harbour, agora and shipyard average 55–57 fps in the final run.
  - *In the acceptance run.* After 45 s of people walking, the agora measured
    an 11.2 ms median and a 32.3 ms 95th percentile over 1,200 frames on
    WebGPU (P1). In the two runs before it, the medians were 22.2 and 20.1 ms.
    On WebGL 2 it averaged 70.9 fps over 600 frames (Q6).
- **Where the time goes.**
  - *CPU, not pixels.* The busy districts spend about 15 ms of CPU per frame
    on 475–575 draws. The Low preset and lower render scales hardly moved the
    figures. The engine's own adaptive resolution dropped to 0.8 at the
    shipyard without a matching gain.
  - *WebGL 2 is faster here.* On this GPU, WebGL 2 is cheaper per draw than
    WebGPU: 11.6–12.8 ms of render CPU against 14.6–15.0. That is why it is
    faster at every busy place. The engine still prefers WebGPU when it is
    available, as Phase 3 chose. Changing that default is left as a decision
    for later.
  - *Run-to-run spread.* The same place varied by up to 12 fps between runs.
    The laptop's power and heat state is the likely cause. That is why the
    table gives ranges, not one best figure.
- **Development-server timing.** First load on the development server took
  16.4 s on WebGPU and 26.9 s on WebGL 2. Both include a cold navigation bake
  and shader compiles. A reload loads the navigation mesh from the cache in
  6 ms (L3).

**What was done for frame rate in this phase.** Each change was measured at
the agora before and after.

- *Shared skeletons.* gltfpack had given every part of a character its own
  copy of the skeleton, because quantisation was folded into each part's bind
  pose. `shared-skeleton.ts` folds that difference into the part's vertices
  instead. Then all parts share one skeleton, and parts with the same
  material are joined into one mesh. Result: 102 skeletons and 39 meshes
  fewer across the cast, and the hero goes from 13 meshes and 13 skeletons
  to 8 and 1.
- *Shadow casting.* The cascaded shadow map was drawing every caster into
  every cascade. A light-space test now gives each cascade only the casters
  inside it. Townspeople cast shadows only within 28 m, and their eyes and
  eyebrows are drawn only within 16 m. People beyond 120 m are not drawn.
- *Result.* At the agora, draws fell from 1,061 to about 546, skeletons from
  254 to 27, and render CPU from 22.8 ms to about 15 ms.

## Test results

Everything below was run in this phase. Nothing is estimated or simulated.

**Type-check:** `npx tsc --noEmit -p .` reports no errors.

**Unit tests:** `npm test` runs 708 tests: 706 pass and 2 fail.

- *Phase 4's tests.* The 18 tests in `tests/ithaca.test.mjs` all pass. They cover:
  - prices, buying, selling, duplicates, funds, stock, carrying capacity and the allowance;
  - ship prices and previews, free re-fitting of owned sails, repairs, names and loading;
  - the dialogue lint and action whitelist, Nestor's exact line, cooldowns and first meetings;
  - profile loading and the objective's order and one-time stamp;
  - the cast size and the brain's eight states;
  - a real Recast bake around a wall.
- *The two failures.* They are the same two Phase 3 recorded, and neither
  touches Phase 4's code. Both depend on this machine's settings.
  `oracle.test.mjs` (keyword fallback note) assumes no embedding service is
  configured, but `.env` here sets `FARSHORE_EMBED_URL`. `voice.test.mjs`
  (remote voice server) expects the remote Kokoro engine, but here it
  resolves to the built-in one.

**Browser acceptance:** `scripts/verify-phase4-ithaca.mjs` drives the game in
headless Microsoft Edge at 1366×633 against the development server. Result:
84 of 84 checks pass, with 0 console errors. It writes `docs/phase4/acceptance.json` (every check with its
evidence) and the screenshots. Each item of the brief's acceptance list
maps to these checks:

| Acceptance test (brief §35) | Checks |
|---|---|
| Ithaca launches | A1, A4 (spawn on the mole), A2 (26 people) |
| Travel from the Forgotten Shore works | M3, M4 (the boat appears once the shore is complete, and carries you over) |
| Existing regions remain accessible | M1, M2 (to the shore and back, purse kept) |
| All eight original games still work | `scripts/verify-phase4-arcade.mjs`, below |
| Character movement is smooth | B6, G4–G6, I4 move the hero with the real keyboard. Frame times are under "Performance". Smoothness was not separately measured. |
| Every district is reachable | A6 (every spot in a townsperson's routine, in every district, has a path on the navigation mesh from the harbour). C1 and H1 discover the agora and temple on foot. Screenshots 01–13. |
| Buildings have correct collisions | G6 (a 3 s run into the tavern wall stops at the wall), G1 (the deck holds you), G4 and G5 (gangway), A4 |
| NPCs move naturally and avoid obstacles | O1 (13 of 26 changed place in 45 s), O2 (0 recoveries). A unit test bakes around a wall. "Naturally" was judged only from screenshots. |
| Dialogue options perform real actions | B3 (a reply leads on), D3 (pays the allowance), D5 (opens the stall), F4 (opens the shipyard), I2 (starts a drill), J2 (rest sets the checkpoint), J3 (a rumour). The lint test rejects a reply that does nothing. |
| Purchases deduct the correct amount and the inventory receives the items | D6, F7, F9, E3 (ledger) |
| Insufficient currency prevents a purchase | F11 (the 120 dr mast with 77 dr). D9 (more than the stall holds). Unit tests. |
| Selling works | D10 |
| Duplicate transactions are prevented | D7 (a replayed request id) |
| Ship customisation changes the actual ship | F6 and F7 (the sail material on the 3D model changes), screenshots 07–08 and 20 |
| Previews do not deduct currency | F6, Q5 |
| Purchased upgrades persist | L1 (after a reload), F10 (never charged twice) |
| The player can board and exit the ship | G1, G4, G5 (on foot, by the gangway), G2 and G3 (the hold) |
| The glass UI matches Farshore's styling | N1 (the frost slider drives the shared glass), screenshots 03–05, 07, 11, 13, 17 |
| Input is restored after dialogue closes | B6 |
| Save and reload preserve progress | L1–L3 |
| Objective progress does not grant repeated rewards | D3, D12 (the allowance once only, even when asked for through the action directly). A unit test (the objective stamps once). |
| WebGPU and WebGL2 compatibility | A–P run on WebGPU. Q1–Q6 repeat the core loop on WebGL 2. |
| Region transitions dispose of resources | M5 (after Ithaca → shore → Ithaca the scene holds the same meshes, materials, textures, geometries, skeletons and lights as a fresh boot, and one canvas) |
| The production build succeeds | Below |

**The eight arcade trials:** `scripts/verify-phase4-arcade.mjs` starts each
trial as a practice round through the development hook. It skips the how-to
film, sends 24 key presses, and photographs the round twice a second apart.
A live round draws different frames, and page errors fail the trial.
- *Result.* 8 of 8 run: Cyclops, Circe, Sirens, Scylla, Bow, Lotus, Aeolus and
  Calypso. Results are in `docs/phase4/arcade.json`, and the contact sheet is
  screenshot 19.
- *Limits.* It is a smoke test: it does not play rounds to the end. Their
  rules are covered by the existing unit tests, which pass.

**Production build:** `npm run build` (type-check, then `next build --webpack`)
succeeds. In `next start`, a traveller with Ithaca unlocked boots straight into
the harbour. The navigation mesh baked in the module worker in 2.9 s, and the
console showed no errors. The production check is not automated: the
development hooks the acceptance script uses do not exist in production.

| Screenshot | Shows |
|---|---|
| 01 | Arrival at the Grand Harbor (HUD, objective, purse, discoveries) |
| 02 | Doros, first meeting, two-shot camera |
| 03, 04 | Thalia's stall, buying and selling |
| 05 | The pack: categories, rarity, item uses, purse |
| 06–08 | The shipyard: overview, the Athena's Wisdom sail previewed on the ship, after the upgrades |
| 09 | On deck, at the hold |
| 10, 11 | The Temple of Athena. Kallista and the Oracle. |
| 12 | The training grounds |
| 13 | Inside The Wandering Sailor with Andros |
| 14–16 | The crossing to the shore, the boat back, the crossing to Ithaca |
| 17 | The pause menu's Glass tab |
| 18 | The Central Agora from its south steps: stoa, stalls, fountain and townspeople |
| 19 | The eight arcade trials |
| 20, 21 | WebGL 2: the shipyard preview (Poseidon's Tide) and the agora |

## Developer tools

All of these exist only when `NODE_ENV` is not `production`:

- `/open-world?region=ithaca` boots Ithaca directly. In production, Ithaca
  opens only after the shore objective.
- `?backend=webgl2` forces WebGL 2.
- `window.__world.devTeleport(x, z, yaw, hint)` stands the hero at a point.
  `hint` is the height to search down from, about 2.3 inside the tavern.
- `window.__world.devInteract()` presses E on the current prompt.
- `window.__world.devComplete()` completes the current island's objective.
- `controller.debugPath(from, to)` and `controller.debugReach(from)` query the
  navigation mesh. `people.recoveryLog` lists the last stuck walkers.

## Known limitations

- **Frame rate.** On this laptop (Intel Xe-LPG integrated graphics, Medium
  preset), 60 fps is reached everywhere on WebGL 2, but not everywhere on
  WebGPU, which the engine picks by default.
  - *Where it falls short.* On WebGPU the harbour, agora and shipyard average
    55–57 fps in the final run. They are CPU-bound on draw calls (see
    "Performance").
  - *Why.* After joining, each person is still 5–7 meshes, one per outfit
    material in the Quaternius models. Bringing that to one needs a texture
    atlas in the character build, which this phase did not do.
  - *What helps.* The Low preset and lower render scales barely help, because
    pixels are not the bottleneck.
  - *Untested.* No other hardware was measured.
- **Headless timing.** Frame times come from headless Edge, whose frame
  callbacks arrive in 11.1 ms steps. A median reads 11.1 or 22.2 ms, and the
  mean frame rate is the more telling figure. A 60 Hz display was not
  measured.
- **What the acceptance script does through development hooks.** Positions are
  reached with `devTeleport`. The shore objective is completed with
  `devComplete` before the boat to Ithaca is tested, because the shore's
  playthrough is Phase 3's test. Replies are chosen through the same function
  the reply buttons and number keys call.
- **What it does with the real keyboard.** E, I, the hurdle jump, the sprint,
  walking down and up the gangway, the wall test and the input check after a
  conversation.
- **Not tested.** No gamepad and no touch device. The optional spoken dialogue
  (the browser's speech synthesis, off by default) is not exercised by any
  automated check and was not listened to.
- **Sound.** It was checked from the mix itself: bed levels, the signal level
  on the beds bus, the emitter count and ducking. It was not judged by ear.
- **Townspeople.**
  - They follow short routines between stops, not daily schedules, which are
    a later phase.
  - A walker that cannot make progress for 4.5 s is put back on the mesh. In
    the measured 45 s this happened 0 times, and in a 90 s observation once.
- **Ship numbers.** Hull strength, storm rating and cargo capacity are stored
  for the sailing phase and do nothing yet. The shipyard says so.
- **First visit to the cave.** In the first arcade check after the dev
  server restarted, the Cyclops' Cave sat on "Preparing the trial" while the
  dev server compiled it. The script now waits for preparation. In the
  recorded run every trial was ready in under 1.5 s.

## Assets and licences

All of Ithaca's assets are CC0 1.0 (Quaternius characters and animations, Poly
Haven textures and props) or made in code for this project. Each file has its
source, licence, changes, size and sha256 in the two manifests. The tests check
them, and nothing is loaded from another site at runtime. See
[ASSET_LICENSES.md](ASSET_LICENSES.md#harbor-of-ithaca-phase-4-built-2026-12-10).
