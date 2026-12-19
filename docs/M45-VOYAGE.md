# M4.5: the cinematic 3D voyage

The crossing between two islands is a 15.5-second film rendered in real time with Babylon.js 9 on WebGL 2. It replaces the M4 voyage scene. When the 3D film cannot run, the painted film plays instead (see [Fallbacks](#fallbacks)). This note covers how the film is built, what was measured, and what is still open. The working log is `docs/M45-CHECKPOINT.md`. Credits and licences are in `docs/ART-CREDITS.md` and `docs/ASSET_LICENSES.md`. The film's UI and sound are in `docs/UI_DESIGN.md` and `docs/AUDIO-DESIGN.md`.

## The film

`render(t)` draws the frame for film time `t` and holds no other state, so a seek, a skipped frame or a held frame always shows the same picture. The timeline lives in `src/lib/story/voyage.ts`, which has no Babylon dependency, so the tests can check it.

| Time (s) | Shot | What it shows |
| --- | --- | --- |
| 0 – 3 | Establishing | Wide, ahead and to one side: the Farshore under sail, with the island just cleared astern. Caption 0.6 – 2.8 s: "Trial *n* cleared". |
| 3 – 6 | Hull | Low on the water, tracking the hull: oars biting, the wash, spray off the stem. Kael walks forward along the gangway. |
| 6 – 9 | Lantern | Close on Kael at the prow lantern. The new Veilstone catches at 6.9 s (ignite) and its light spills on his face. Caption from 7.25 s: "Veilstone *k* of 8" and the island's revelation. |
| 9 – 12 | Wayglass | Over his shoulder onto the Wayglass. The needle swings from the island astern to the one ahead (9.9 – 11.5 s). |
| 12 – 15.5 | Reveal | The camera rises off the deck to the island ahead under its own sky. Its title comes up at 13.7 s ("Trial *n* of 8"), then the picture fades to the briefing (14.9 – 15.5 s). |

Each route is mirrored (`voyageRoute(to).side`) so the sail always faces the establishing camera, and each route has its own camera variant. Skipping works with Enter, Space, Escape, a controller's A, B or Start, or the small Skip button.

## Where the code is

| File | What it does |
| --- | --- |
| `src/engine/voyage/voyage-scene.ts` | The scene. Builds everything, waits until all of it has loaded and compiled (`ready`), then draws frames. It also owns lights, shadows, post-processing, the weather, lightning and the camera. |
| `src/lib/story/voyage.ts` | The shot list, beats, camera per shot, captions, cues, and the seven route weathers (`VOYAGE_WEATHER`, `routeWeather`). Pure. |
| `src/lib/story/voyage-deck.ts` | The deck script: Kael's walk with distance-timed feet, the stroke, oar poses, rower seats and lean. Pure. |
| `src/lib/story/voyage-quality.ts` | The four tiers and their budgets, the mapping from the game's setting, and the step-down after a slow crossing. Pure. |
| `src/lib/story/voyage-assets.ts` | The files each route loads, and which ground set each island uses. |
| `src/systems/ship/farshore-layout.ts` | The ship's lines as data: deck heights, half-breadths, the stem, the castle, the Veilstone ring and its sockets. |
| `src/engine/ships/farshore-ship.ts` | The Farshore, built in code from those lines: hull, decks, rig, oars, lanterns, the stone ring, cargo, and each island's marks. |
| `src/engine/ships/ship-materials.ts` | The ship's PBR materials and the wear plugin (paint chips, salt, algae, wet deck). |
| `src/engine/ships/sail-cloth.ts` | The sail: a cloth grid whose shape is a pure function of time and wind, painted with the emblem. |
| `src/engine/ships/write-vertices.ts` | Writes per-frame vertex animation straight into the GPU buffer (see [Found in browser QA](#found-in-browser-qa-and-fixed)). |
| `src/engine/voyage/ocean/gerstner.ts` | The wave table and `floatShip`. The GPU and the buoyancy share it. Pure. |
| `src/engine/voyage/ocean/ocean.ts`, `grid.ts`, `spray.ts` | The sea material and plugin, the radial grid that follows the camera, and the spray. |
| `src/engine/voyage/crew.ts` | Kael (the rigged character, IK, coat springs) and the crew (instanced rowers, helmsman, hand at the mast). |
| `src/engine/voyage/islands/*` | The eight island builders (`islands.ts`), terrain shapes (`shapes.ts`), the triplanar ground material (`terrain.ts`, `ground-tint.ts`), and the rock and glow kits (`kit.ts`). |
| `src/engine/voyage/sky.ts` | The sky dome and the Veil ring, painted in code: no image is downloaded. |
| `src/components/menu/voyage-film.tsx` | The screen. It runs the clock, plays the cues, shows the captions, handles skipping, and falls back to the painted film on failure. |
| `scripts/build-voyage-assets.mjs` | Builds `public/assets/voyage/` from the Poly Haven CC0 sources and writes a manifest with the size and sha256 of every file. |
| `scripts/measure-voyage-performance.mjs` | Whole-film frame times per tier in a real browser (see [Performance](#performance)). |

## Ship and sail

- **Hull.** Twelve clinker strakes a side. Each strake is a real plank band that laps the one below, and two of them are painted cream. The hull also has a keel, a stem post that curls aft over the bow, a stern post, and a transom with lit windows.
- **Decks and rig.**
  - The decks are the main deck, the stern castle with its stair and rails, and the raised foredeck. Kael reads the stones from the foredeck, so his face clears the bulwark.
  - The rig has a mast with iron bands, a braced yard, shrouds and ratlines, stays, lifts, braces and sheets, and coils of rope.
  - There are sixteen oars through iron-ringed ports: one mesh, instanced, posed every frame from the stroke.
- **Lanterns and cargo.**
  - The prow lantern hangs on its chain with the ring of eight Veilstones, and there are two stern lanterns.
  - The cargo is CC0 barrels, crates and buckets, with a lashed tarp.
  - Each cleared island leaves a mark on the ship, such as petals, scars, sail patches, glass, coral or driftwood planks.
- **Materials.**
  - Every surface is PBR: albedo, normal, and occlusion/roughness/metal maps from Poly Haven CC0 sets, with no flat colours.
  - The wear plugin (`FS_WEAR`) works in the ship's own frame, so the waterline stays on the hull as she rolls.
- **Sail.**
  - Indigo canvas `#22344D` with cream borders `#E2D3AE`, sewn in vertical cloths, carrying Kael's compass rose in a ring with a wave curling over its lower right.
  - The head is tied to the yard and the clews are held by the sheets. The cloth bellies with the wind and flutters along the leech and foot.
  - **UV orientation (spec §13):** u runs from the starboard edge to the port edge and v from head to foot, so the emblem reads true from ahead, where the establishing shots look from. From astern, lit through, it reads mirrored, as real canvas would. This was checked in the final captures from both sides (`final/x6-sail-front-cyclops.png`, `final/06-sail-cyclops.png`).

## Sea

- **Waves.** One Gerstner table (`gerstner.ts`) drives both the vertex shader and the buoyancy. `floatShip` samples twelve points under the hull for heave, pitch and roll, so the ship rides the waves the water draws. Storms raise the sea state, and mirrored routes mirror it.
- **Grid.** A radial grid follows the camera. Its rings widen toward the horizon, and the last ring lands exactly at 5,200 m on every tier (the ring spacing is found by bisection).
- **Surface.** Per-pixel wave normals plus three scrolling ripple layers. Deep water, turquoise shallows round the islands, and light scattered through thin crests.
- **Foam and wake.**
  - Foam forms on pinching crests, as whitecaps with the storm, in the hull's wash, in a Kelvin wake astern, in rings where the oars bite, and as surf at the shore.
  - The sea is cut away inside the waterline, so it never shows through the deck.
- **Spray.** Oar splashes at the catch, drips as the blades leave, and bow spray. Each droplet is a pure function of time, so a seek shows exactly what a smooth run would.

## Kael and the crew

- **Kael** is the game's rigged character: indigo knee-length sea-coat with spring-driven tails, X-harness, brass Wayglass, buckler, curved sword, sea boots. The deck script moves him in four ways:
  - He walks forward from the mast to the prow on distance-timed feet, below 1.7 m/s, and never steps back.
  - His head turns to the island astern and then to the stones.
  - His right hand reaches the lantern's stone ring and his left holds the Wayglass, both by two-bone IK.
  - His coat tails move on springs in the wind across the deck.
- **Kael in other scenes (spec §13).** Verified in the browser with the same look in the Prologue (`/journey`), on the open-world shore and in the harbor. Captures are in `.tmp/m45-review/kael-scenes*/`.
- **Crew.**
  - Sixteen rowers face aft on the benches, with their hands on the oar handles by IK and leaning with the stroke.
  - Each side shares one pose across eight instanced bodies, and LOW draws four a side.
  - A helmsman stands on the castle and a hand at the mast hauls the halyard.

## Islands

Each island is built in code from a terrain shape and dressed with CC0 rock scans, triplanar ground textures, glow sprites and set pieces. All eight are distinct and follow the paintings in `docs/Farshore-Cinematic-Assets/environments`. None of them has a temple, classical columns or ruins.

| Trial | Island | Builder | What it looks like |
| --- | --- | --- | --- |
| 1 | The Hushbloom Garden (Isle of Somnar) | `hushbloom` | Terraced garden isle: three arcaded terraces climb the front slope, with blossom spilling down the piers, lanterns between the arches and a curving stair up from the shore gate. |
| 2 | The Deepshepherd's Hollow (Isle of Grael) | `hollow` | Basalt crag split by a wide inlet. The rounded cave mouth is ringed with rim rocks, and a tunnel is carved through to a lit forge at its end. |
| 3 | The Gale Reaches | `gale` | Chalk plateau with slender sea stacks off a ragged shore, a lantern tower on the cliff edge, buoys riding the approach, wind ribbons streaming round the stacks, and the Sky-Ray gliding overhead. |
| 4 | The Glass Conservatory (Isle of Vitrine) | `conservatory` | A glass barrel-vaulted hall on iron ribs, with a square glass tower at the crossing. Violet light glows inside and crystals stand at the door and round the plateau. |
| 5 | The Choir Narrows | `narrows` | Sheer gorge walls split into buttresses either side of the narrows. The Choir's tall hooded figures stand on the rocks at the mouth, faces lit pale. |
| 6 | The Gullet Strait | `gullet` | A crag with a tower and a stair down the cliff, tendril necks curling over the water each with a violet lure, and a whirlpool before it. |
| 7 | The Driftwreck Crossing (The Still Isle) | `driftwreck` | Two low islets joined by an arched causeway broken in two places, a storm lantern tower, wrecks in the shallows, and the pilings of an old pier. |
| 8 | The Hall of Twelve Rings (Saltspire) | `saltspire` | A salt spire rising from a plateau. In front stands the hall: an arcade of twelve bays open to the sea under a slate roof, with a ring standing in each bay. |

The coast fades the surface noise to zero, so the land meets the sea without a step. Terrain shapes can carve (`carve(x, z)`), and the Hollow uses that to cut its tunnel and approach.

## Weather

A crossing sails under the sky of the island it leaves (`routeWeather`), so the seven crossings get seven different skies in story order. Saltspire's cold clear dawn is the eighth island's own sky and is never a crossing sky.

| Crossing to | Sky |
| --- | --- |
| Deepshepherd's Hollow | Violet dusk |
| Gale Reaches | Grey coastal drizzle |
| Glass Conservatory | Clear windy daylight |
| Choir Narrows | Crimson sunset |
| Gullet Strait | Moonlit mist |
| Driftwreck Crossing | Violet thunderstorm (lightning, rain) |
| Saltspire | Green-white supernatural storm |

## Quality tiers

| Tier | DPR cap | Sea grid | Islands | Shadows | Post | Rowers a side | Coat springs | Rain / spray | Probe |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LOW | 1 | 96 × 72 | about half the rocks and dressing | none | none | 4 | off | 700 / 120 | 64 |
| MEDIUM | 1 | 160 × 100 | all | 1024 | bloom, FXAA | 8 | on | 1400 / 260 | 128 |
| HIGH | 1.25 | 224 × 128 | all | 2048 | bloom, MSAA 4× | 8 | on | 2200 / 400 | 256 |
| CINEMATIC | 1.5 | 256 × 144 | all | 2048 | bloom, MSAA 4×, depth of field | 8 | on | 2800 / 520 | 256 |

- **Which tier plays.** The game's Cinematic setting plays CINEMATIC, and Balanced plays MEDIUM. Lite shows the painted film. With reduced motion the crossing is skipped and the game goes straight to the briefing.
- **Step-down.** A crossing whose median frame ran slower than 20 ms, or whose slowest tenth ran slower than 33 ms, makes the next crossing one tier lower (`noteFrameTimes`). This is how HIGH is reached. A tier is never raised automatically, because the player's setting is the ceiling.

## Performance

Measured in headless Microsoft Edge 159 on Windows 11 with an Intel Arc integrated GPU (Core Ultra 5 125H; ANGLE, Direct3D 11) at 1366 × 768, with a development build and the audio running. `scripts/measure-voyage-performance.mjs` plays each film from its first frame to its last and records every requestAnimationFrame interval, the GPU time per frame from timer queries, the most draw calls and triangles in one frame, stalls over 100 ms, and any shader effect created during playback. The four routes cover a clear sky (Hollow), drizzle with stacks and ribbons (Gale Reaches), night mist (Gullet Strait) and the supernatural storm (Saltspire). The ranges are over those routes.

**Uncapped** (vsync off, to show headroom; 4 routes a tier, started 2026-12-19T18:16 UTC):

| Tier | Median frame (ms) | 95th pct (ms) | 99th pct (ms) | Worst (ms) | Over 16.7 ms (60 FPS budget) | Mean FPS | GPU median (ms) | Draw calls | Triangles | Stalls > 100 ms | Shaders made in play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LOW | 6.4 – 6.9 | 9.5 – 9.9 | 11.3 – 13.0 | 27 – 52 | 0.3 % | 139 – 148 | 2.6 – 2.9 | 75 – 79 | 202 k – 246 k | 0 | 0 |
| MEDIUM | 10.7 – 12.0 | 14.4 – 15.1 | 16.9 – 27.9 | 29 – 83 | 1.6 % | 82 – 91 | 6.0 – 6.6 | 164 – 171 | 587 k – 690 k | 0 | 0 |
| HIGH | 10.8 – 12.7 | 14.8 – 15.9 | 27.1 – 29.9 | 34 – 80 | 2.3 % | 78 – 90 | 7.3 – 8.2 | 163 – 170 | 618 k – 721 k | 0 | 0 |
| CINEMATIC | 13.0 – 14.1 | 25.6 – 30.5 | 33.1 – 34.1 | 36 – 93 | 13.6 % | 69 – 73 | 10.4 – 11.2 | 251 – 263 | 1.04 M – 1.25 M | 0 | 0 |

**With vsync** (the display's 90 Hz, as a player sees it; started 2026-12-19T18:36 UTC):

| Tier | Median frame (ms) | 95th pct (ms) | 99th pct (ms) | Worst (ms) | Mean FPS | Frames over 16.7 ms | Frames over 33.4 ms | Stalls > 100 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LOW | 11.1 | 11.2 | 11.3 – 22.2 | 22 – 72 | 88 – 90 | 0.9 % | 0.1 % | 0 |
| MEDIUM | 11.1 | 22.3 | 22.6 – 23.9 | 33 – 78 | 74 – 79 | 18.5 % | 0.3 % | 0 |
| HIGH | 11.1 – 11.2 | 22.3 – 22.5 | 23.7 – 32.9 | 35 – 47 | 66 – 76 | 27.0 % | 0.5 % | 0 |
| CINEMATIC | 11.2 – 11.4 | 22.4 – 22.6 | 33.3 – 33.9 | 44 – 100 | 59 – 65 | 44.3 % | 1.2 % | 0 |

Load, from the call to the first frame: 3.7 – 6.1 s, and 6.4 – 10.9 s for the first film in a page (which also loads the scene's code and renders the film's sounds).

Audio: running in every film.

**Against 60 FPS.** LOW, MEDIUM and HIGH hold it on this machine: 0.3 %, 1.6 % and 2.3 % of frames went over 16.7 ms uncapped, and their 95th percentiles are 9.9, 15.1 and 15.9 ms. CINEMATIC does not hold it: its median is 13 – 14 ms, but 13.6 % of its frames went over 16.7 ms and its 95th percentile reached 31 ms. The default (Balanced) plays MEDIUM.

**On the 90 Hz display.** With vsync, a frame that misses one 11.1 ms refresh shows for 22.2 ms. Every tier's median holds the refresh, but from MEDIUM up a fifth to almost half of the frames miss it, so the mean falls to 74 – 79 FPS at MEDIUM and 59 – 65 FPS at CINEMATIC. On a 60 Hz display the same frames have 16.7 ms each.

**Run to run.** This laptop slows by up to about 1.6 times under sustained load (a CPU-only benchmark measured 253 ms cool and up to 461 ms during the runs), and the system twice entered Modern Standby during long runs, which invalidated one vsync run. The tables come from runs with the machine kept awake. Two earlier runs the same day gave CINEMATIC 95th percentiles of 15 – 17 ms. The code changed since then only before the first frame, and a back-to-back check with the audio on and off made no difference, so the gap follows the machine's state.

The BEFORE baseline is the M4 scene on the same machine: 31 – 43 draw calls, 96 – 101 k triangles, GPU about 2 ms. The new scene spends far more: 163 – 171 draw calls and 0.59 – 0.72 M triangles at MEDIUM and HIGH, and about 1.1 M at CINEMATIC.

## Found in browser QA and fixed

Browser QA found these. None of them would show in TypeScript or the unit tests.

- **The foredeck's face was built facing the bow.** It is a single-sided quad, so from the main deck it was culled. Any low camera looking forward saw under the foredeck, out through the single-sided hull, to the sea and the glass mark on the outside. It shows plainly in the reveal on the crossing to the Gullet Strait. The quad now faces aft.

- **Per-frame vertex uploads re-dirtied materials.** `Mesh.updateVerticesData` marks every material on the mesh as having dirty attributes. That rebuilt the shader defines of the sail, the sheets, the spray and the Sky-Ray on every frame. These meshes now have updatable buffers written with `VertexBuffer.updateDirectly` (`write-vertices.ts`).
- **The lit Veilstone rebuilt its shader every frame.** `setStoneLight` assigned `emissiveIntensity` and a new `albedoColor`. Both go through Babylon setters that mark the material dirty, which caused 751 `createEffect` calls per film from the ignite on. The glow now lives in `emissiveColor` at intensity 1 and changes in place.
- **Scrolling textures compiled a second shader mid-film.** At t = 0 the gale ribbons' and the Veil's texture offsets were 0. That gives an identity texture matrix, so the warm-up compiled the direct-UV variant, and the real variant compiled when the island came into view. On the Gale Reaches this froze the film for 250 – 700 ms at 9 s. The offsets now never sit at 0.
- **The reflection probe swap.** The probe's cube texture is assigned to the materials after the first warm-up render. That changes their shaders, so the scene now waits for `whenReadyAsync` again before it reports ready.
- **`Math.hypot` in per-vertex and per-bone loops.** It allocated on every call. These loops now use `Math.sqrt`.
- **A second film still compiled shaders as shots changed.** In a page that had already played one crossing, the next film compiled new variants at the cuts: the Sky-Ray at 0.1 s, the Gale Reaches' ground at 9 s, Saltspire's rocks at 3 s and its hall at 12 s. Babylon hot-swaps shaders, so a mesh reports ready on its old program while the new one compiles; only the engine knows. The build now pre-rolls the film: it draws the first frame of every shot and either side of every beat, holds each until `engine.areAllEffectsReady()`, and ends at t = 0, which also resets Kael's coat springs.
- **The film's sounds were made in its frames.** The game renders its sound effects in code the first time each one plays, and the film played its cues from its frame loop. With audio running (always, in play), the opening shot stalled for 300 – 500 ms as the sea, wind, rain and sail were rendered, and again for about 100 ms at the Veilstone's blessing, the reveal's rumble and the thunder. The harness had missed this because its first film in a page played with audio locked. Three changes fix it:
  - The result screen renders the next crossing's sounds while the player reads it (`voyageSounds`, the same pattern the briefing already uses for its trial).
  - The film waits for any that are left before its first frame (`VoyageAudio.prepare` now returns a promise).
  - The plucked-string synthesis behind the sail and the game's lyre sounds now uses the damped-sine recurrence instead of an `exp` and a `sin` per sample. It is 14.7 times faster over the 19 sounds that use it, and its output matches the old to within −129 dB.

After these fixes, no shader effect is created and no sound is rendered at any time during playback, on any route or tier tested, and no film has a stall over 100 ms. `tests/voyage-m45.test.mjs` guards each fix, and the foredeck's winding, in source.

## Fallbacks

The scene shows nothing until every file has loaded and every shader has compiled. If anything fails, the screen calls `onFail` and the game plays the painted film instead. Development builds log the reason as `[voyage] could not be built: …`. Failures include no WebGL 2, a missing or blocked file, an error in a frame, or a load over 20 s. The ship and islands never fall back to placeholder primitives.

This was checked by blocking `/assets/voyage/**` in the browser: 17 requests were aborted and the painted film played. The captures are in `.tmp/m45-review/transition/fallback-*.png`.

## Assets and licences

- **Voyage assets.** 29 files, 2.51 MiB in all, every one Poly Haven CC0 and hosted locally in `public/assets/voyage/`:
  - `voyage-props.glb`: 734 KiB (barrels, crates, buckets).
  - `voyage-rocks.glb`: 212 KiB (rock scans).
  - 27 WebP texture maps: 1.59 MiB.
- **Manifest.** `voyage-manifest.json` records the source, licence, size and sha256 of every file. A test checks every byte of each file against it.
- **Characters.** Kael and the crew are the game's own rigged characters and are not counted here.
- **Painted in code.** The sky, the Veil, the sail's painting and the ripple maps are drawn in code.

See `docs/ASSET_LICENSES.md` and `docs/ART-CREDITS.md`.

## Browser compatibility

- **Needs WebGL 2.** The voyage throws if `engine.webGLVersion < 2`, and the painted film plays instead.
- **Tested:** Microsoft Edge 159 (Chromium), headless, on Windows 11 with Intel Arc integrated graphics (ANGLE, Direct3D 11).
- **Not tested:**
  - Chrome is expected to match Edge (same engine) but was not run.
  - Firefox, Safari, mobile GPUs, and discrete NVIDIA or AMD GPUs.

## Spec §13 investigations

- **Trial 1 → trial 3 "skip".** This is not an indexing bug. Continue sails to the first trial still to clear (`nextPendingTrial`), and in that save trial 2 had already been won (trials open in any order). The film numbers both islands by the story ("Trial 1 cleared", "Trial 3 of 8"). This is covered by a regression test.
- **Kael in every scene.** Verified in the browser in the Prologue, the shore, the harbor and the voyage.
- **Sail UV orientation.** Correct (see [Ship and sail](#ship-and-sail)).
- **Greek architecture.** None in the voyage: the M4 amphorae and cone islands are gone.
- **No silent fallback to primitives.** See [Fallbacks](#fallbacks).

## Known limitations

- **One long frame as the film appears.** The first frame after the scene is ready can take 120 – 410 ms. It falls in the first third of the stage's 0.7 s fade-in from black. It is not a shader compile, a sound or a garbage collection (each was measured), and the browser attributes no script to it, so its cause is not identified.
- **Loading.** In a development build a crossing loads in 3.7 – 6.1 s, and the first in a page in 6.4 – 13 s, since it also fetches the scene's code and renders the film's sounds when the result screen has not had time to. Production builds were not timed. Rendering those sounds on the result screen blocks the page for up to about 0.4 s at a time while it is read.
- **One machine.** All numbers come from one integrated GPU in headless Edge, and they vary from run to run with the laptop's power state (see [Performance](#performance)). Weaker GPUs, mobile devices, Firefox and Safari were not measured, so the step-down after a slow crossing is the safety net there.
- **CINEMATIC does not hold 60 FPS here.** About one frame in seven goes over 16.7 ms uncapped, from depth of field and MSAA at 1.5 DPR. A crossing that runs slow steps the next one down a tier; its threshold (median over 20 ms, or the slowest tenth over 33 ms) is not crossed on this machine, so CINEMATIC keeps playing as chosen.
- **Steep views of the sea.** Seen steeply from close above, the ripple normal map reads as a cellular pattern. Only an inspection camera sees the water like that; the film's shots do not.
- **The rowers row in unison.** Each side shares one pose across its instanced bodies. They row in time by design, with no individual variation.
- **Memory.** The first film leaves about 110 MB of code and module state resident. It stays flat across later films, measured over five crossings in one page, so it is not a leak.
- **Measuring needs a development build.** The measurement script drives the film through development-only hooks.
- **Saltspire's own sky is never seen in a crossing.** No crossing leaves the eighth island, so its cold clear dawn never plays.
- **Sound was not checked by ear in this pass.** The cues' timing, order and gating are unit-tested (`tests/voyage.test.mjs`), and the voyage plays its cues through the game's existing mixer (`docs/AUDIO-DESIGN.md`).
- **Seen outside the voyage, not changed.**
  - The harbor quest list still uses classical names (Thalia, Nestor, Doros).
  - The Prologue's wreck site has a flat grey untextured slab, dark untextured boxes and amphora-like pots.

## Verifying

- `node --experimental-strip-types --test tests/voyage.test.mjs tests/voyage-m45.test.mjs` runs the pure parts: timeline, cameras, deck script, waves, grid, islands, tiers, the manifest, the route, and the frame-cost guards.
- `node scripts/measure-voyage-performance.mjs` measures performance against a running development server. Set `FARSHORE_BASE` to its URL.
- The comparison gallery is `.tmp/m45-review/index.html`, an untracked folder with the BEFORE and AFTER captures per category, per route and per tier.
