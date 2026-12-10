# Farshore 2.0 Phase 3: the open world

Phase 3 adds an open-world mode with one island, **The Forgotten Shore**. It runs on
Babylon.js at `/open-world`; the Main Menu's **Open World** entry goes there. The
eight trials and their engines are unchanged. The checkpoint before this work is
the git tag `phase3-checkpoint` (`74dd670`).

Nothing from later phases was started: no Ithaca harbour, NPC schedules, combat,
mission engine, sailing, multiplayer, Fates director or Steam work.

![The opening title over the island](phase3/01-opening-title.webp)

## Playing it

Open the Main Menu, choose **Open World**, and wait for the loading screen. It
counts the bytes actually downloaded, then each build step. On a first visit a
14-second opening film flies in from the sea to the beach, where the hero gets up.
Esc, Enter, Space or the **Skip** button cuts straight to play; the pause menu
can replay the film. With the game's Reduced motion setting on (it starts from
the system setting, as in the rest of Farshore), the film is a 4.5-second still
shot behind the hero with the title.

Click the island to capture the mouse. The objective, **Echoes of the Shore**, has
seven steps that can be done in any order:

1. Wake on Shipwreck Beach.
2. Explore the shore (three of the five places).
3. Find the Temple of Athena.
4. Examine the inscription.
5. Take up the bronze owl (only after reading the inscription).
6. Light the beacon on the watchtower.
7. Find what the sea cave hides (the Mariner's Token).

The oil lamp in the cave mouth is optional; once taken, F lights or dims it. The
shrine in the olive grove, the wreck and the cave carvings can be read for the
island's story.

| Key (default) | Action |
|---|---|
| W A S D or arrows | Move (camera-relative; diagonals are normalised) |
| Mouse | Look (pointer lock; drag with the right button or touch if lock is refused) |
| Wheel | Camera distance (2.5–6 m) |
| Shift | Sprint (stamina) |
| Space | Jump (buffered, with coyote time; no double jump) |
| C or Ctrl | Crouch (toggle) |
| E | Interact |
| F | Oil lamp, once you have it |
| V | Camera: explore or over-the-shoulder |
| M | Island map |
| Esc | Pause and resume |
| H | Show or fold the controls panel |

These are the `open-world` profile of the shared Phase 2 input system, so they
appear, and can be rebound, in Settings › Controls with "The Forgotten Shore"
chosen as the game. A standard-mapping gamepad is read through the same profile,
with the right stick for the camera; no physical pad was tested in this phase.

## Execution checkpoints

Each checkpoint was checked in a real browser before the next one started. The
evidence column names what was run; the scripts and screenshots are described
under "Test results".

| Checkpoint | Contents | Status | Evidence |
|---|---|---|---|
| A. Engine initialisation | `/open-world` route; one canvas; WebGPU with WebGL 2 fallback; Havok physics; disposal | Done | Both backends booted (Intel Arc, Edge). Rebuilding the island in one page four times keeps one canvas, and the JS heap after a forced GC stays within 253–261 MB (see "Resource disposal"). |
| B. Character controller | Animated hero, walk, run, sprint, jump, collision, third-person camera | Done | Measured speeds 4.49 m/s (run), 4.49 diagonal, 6.46 sprint; jump rise 1.14 m; walking into the watchtower for 3 s stops 4.0 m from its axis (collider radius 3.6 m + 0.35 m capsule = 3.95 m). |
| C. Terrain and environment | Coastal island, terrain, Greek architecture, vegetation, ocean, five landmarks | Done | All five places reached and used in the browser; screenshots of each. |
| D. Gameplay integration | HUD, input, interactables, objective, save and checkpoints | Done | The full objective completed on WebGL 2; save and reload restored progress on WebGPU. |
| E. Cinematic polish | Lighting, ambience, opening film, presets, optimisation | Done, with the limits listed below | All four presets load on both backends with frame times measured. |

## Architecture

```
app/open-world/page.tsx            route (server component; metadata only)
  open-world-shell.tsx             next/dynamic(..., { ssr: false }): Babylon and Havok load on this route only
src/OpenWorldApp.tsx               React shell: loading/error screens, HUD, panels, pause menu
src/engine/world/                  the reusable world engine
  core/engine-manager.ts           EngineManager: WebGPU, else WebGL 2; one canvas; disposal
  core/world-runtime.ts            WorldManager + SceneManager: boot sequence, the loop, gameplay glue
  core/fixed-step.ts               60 Hz fixed clock with interpolation (max 5 steps a frame)
  core/world-store.ts              the only link to React: snapshots, only on change
  core/performance-manager.ts      PerformanceManager: frame statistics, adaptive render scale
  assets/asset-manager.ts          AssetManager: manifest-sized downloads with byte progress, GLB/texture loading
  physics/physics-manager.ts       PhysicsManager: Havok V2, collision groups, static bodies, raycasts
  player/player-controller.ts      PlayerController: PhysicsCharacterController capsule, speeds, stamina, jump, crouch, sea and fall recovery
  character/hero.ts                CharacterAnimationController: shared motion machine, foot sync, cape, oil lamp
  camera/third-person-camera.ts    ThirdPersonCamera: follow, collision, zoom, shoulder mode, sprint FOV, reduced motion
  camera/opening.ts                the opening film's camera path
  environment/terrain-*.ts         TerrainManager: seeded height field, layer weights, chunked mesh
  environment/atmosphere.ts        EnvironmentManager: sun, sky, fog, shadows (CSM), bloom, SSAO, cave darkness
  environment/ocean.ts             the sea (depth-aware shallows, foam, swell)
  environment/world-material-plugin.ts  one PBR plugin: terrain splat, wind sway, ocean, sky, cave shading, near-camera foliage dissolve
  environment/kit.ts, model-library.ts  procedural architecture; thin-instanced pack models with range culling
  audio/world-audio.ts             WorldAudioManager: synthesised beds, surface footsteps, echo, ducking
  progress/progress.ts             objective, interactions, save validation, the one-prompt picker (InteractionSystem)
  progress/world-save.ts           CheckpointManager storage: IndexedDB, versioned
  input/world-input.ts             WorldInputAdapter: InputManager("open-world") + mouse look, wheel, sticks
  settings/world-preferences.ts    presets and their budgets, camera preferences
src/world/                         content, separate from the engine
  types.ts                         RegionDefinition and friends
  regions/index.ts                 the region registry (an island = definition + texture sets + build function)
  regions/forgotten-shore/         the island: region.ts (data), build.ts (geometry, vegetation, flames)
src/components/open-world/         loading screen, HUD, reading panel, map, pause menu, opening overlay, dev overlay
```

**One of everything.** `WorldRuntime.start()` creates one engine, one scene, one
Havok world and one render loop, in a fixed order with progress reported at each
step. `dispose()` can run at any point of that sequence; a disposed runtime
throws `AbortError` out of `start()` at its next await. React's effect owns the
runtime and disposes it on unmount or retry. `dispose()` also drops every
reference to what it built, so a stale closure cannot keep an island alive (a
leak found and fixed in this phase).

**Simulation and rendering.** Input, the character controller and Havok step at
60 Hz; the hero's pose and the camera are rendered from positions interpolated
between the last two steps. Babylon's animation clock is off: the hero is posed
by the motion engine shared with the trials (`src/engine/animation`).

**React costs nothing per frame.** The runtime writes to `WorldStore` only when
something shown changes: the compass by 2°, stamina by 2%, a new place, a new
prompt, a toast. The dev overlay updates twice a second.

**Interactions.** Each interactable has a radius, a facing cone and an anchor on
the object. The prompt goes to the nearest one in reach, in front of the hero and
in sight; sight is a Havok raycast from the chest against terrain and solid
architecture. The current target is kept by a small margin so the prompt does not
flicker between two.

**Saving.** One record per island in IndexedDB (`farshore-open-world`, store
`saves`), apart from the arcade's localStorage saves, which the open world never
writes. It is saved on every discovery or interaction, on reaching a checkpoint,
on pause, when leaving, and every 30 seconds. A save is version 1 and names its
region; on load, `parseWorldSave` drops unknown ids, drops an interaction whose
requirement is missing (the owl without the inscription), and replaces an
impossible position with the checkpoint's. Mid-air and in-sea positions are saved
as the last safe ground. **Restart the island** in the pause menu asks first, and
clears only this island's record.

**Recovery.** Past wading depth (1.15 m) a current pushes the hero back toward
shore and stops him swimming further out. Deeper than 2.05 m, after 4 s in deep
water, or below the kill height (−7 m), the controller returns him to the last
dry, walkable ground he stood on, with a toast. That point is not updated for half
a second after any teleport (see "Bugs found by these checks").

**Regions are registrable.** `src/world/regions/index.ts` maps an id to a
`RegionModule` (definition, texture sets, build function). The runtime takes a
module and knows nothing about this island in particular.

### Three.js or Babylon.js

The eight trials stay on three.js (and React Three Fiber where they used it);
nothing in them changed. The open world is Babylon.js 9 because of what an open
world needs out of the box:

- **Physics and character.** Havok Physics V2 with `PhysicsCharacterController`
  ships with Babylon. Three.js would need a separate physics engine (Rapier or
  cannon-es) and a hand-written kinematic controller.
- **WebGPU with a WebGL 2 fallback.** One API and one material system for both;
  the runtime picks at boot.
- **Rendering features.** PBR, cascaded shadow maps, SSAO2, the default
  post-process pipeline, thin instances and material plugins are all built in.
  Three.js has equivalents, but as add-ons to assemble.

The cost is a second 3D engine in the repository: about 2 MiB of Havok WASM plus
Babylon's modules. Both load only on `/open-world` (`ssr: false`, dynamic import),
so the arcade's pages do not download them. The two engines share no runtime
state. What they do share lives above them: the motion machine, the input system,
the HUD components and the audio mixer.

## Graphics presets

Presets are in Settings › Display ("Open world: graphics") and in the pause menu.
Automatic picks one from the GPU and backend. Every field below changes what is
rendered. Resolution, shadows and post-processing change at once; grass, particle
and sea detail change on the next load.

| | Low | Medium | High | Cinematic |
|---|---|---|---|---|
| Max pixel ratio (adaptive floor) | 1.0 (0.6) | 1.0 (0.7) | 1.25 (0.75) | 2.0 (0.8) |
| Shadows (cascades, map, distance) | 1, 1024, 45 m, hard | 2, 1024, 70 m, soft | 3, 2048, 90 m, soft | 4, 2048, 120 m, soft |
| SSAO | off | off | half resolution | full |
| Bloom / sharpen / MSAA | off / off / 1× | on / off / 1× | on / on / 1× | on / on / 4× |
| Grass and flowers placed | 35% | 60% | 100% | 100% |
| Small vegetation drawn to | 34 m | 48 m | 62 m | 80 m |
| Particles (flames, cave drips) | 40% | 70% | 100% | 100% |
| Near sea grid | 4 m (simplified swell and foam) | 2 m | 2 m | 2 m |

The sea reflects the sky's image-based light on every preset. Planar
(scene-mirroring) reflections and light shafts were planned for High and
Cinematic but are **not implemented**, so those settings were removed rather than
shipped as switches that do nothing.

**Adaptive resolution.** The PerformanceManager watches the median of the last 90
frames. Above 18.2 ms for 2 s, it lowers the render scale by 0.1, never below the
preset's floor. Under 14.6 ms for 4 s, it raises it by 0.05. It ignores the first
seconds after play begins, after a teleport or recovery, and after a preset
change, so one hitch does not cost resolution.

## Performance report

**Measured on:** Intel Core Ultra 5 125H with Intel Arc Graphics (integrated
Xe-LPG), 15.5 GB RAM, Windows 11 Home, Microsoft Edge 158.0.4370.61 driven
headless by Playwright, viewport 1366×633 at a device pixel ratio of 1, served by
`next dev`. The route: five stops (beach, grove, temple, watchtower, cave mouth),
walking forward 6 s at each with the camera turning. Frame time is the interval
between `requestAnimationFrame` callbacks. Headless Edge does not lock to the
display's refresh rate, so these numbers are indicative, not a monitor-synced
frame rate. Draw calls come from Babylon's instrumentation.

| Backend | Preset | Frames | Avg ms (fps) | p50 | p95 | p99 | > 33 ms | Draw calls avg | Render scale at end |
|---|---|---|---|---|---|---|---|---|---|
| WebGPU | Low | 2019 | 14.9 (67) | 13.2 | 25.1 | 30.8 | 13 | 270 | 0.65 |
| WebGPU | Medium | 2072 | 14.5 (69) | 12.6 | 25.6 | 31.2 | 12 | 276 | 0.85 |
| WebGPU | High | 1718 | 17.5 (57) | 16.0 | 27.6 | 36.6 | 27 | 367 | 0.75 |
| WebGPU | Cinematic | 1488 | 20.2 (50) | 19.6 | 31.5 | 41.6 | 48 | 453 | 0.8 |
| WebGL 2 | Low | 2287 | 13.1 (76) | 11.4 | 24.0 | 28.5 | 5 | 271 | 0.8 |
| WebGL 2 | Medium | 2294 | 13.1 (76) | 11.4 | 23.7 | 28.7 | 1 | 277 | 0.9 |
| WebGL 2 | High | 1843 | 16.3 (61) | 15.1 | 26.4 | 29.8 | 6 | 368 | 0.75 |
| WebGL 2 | Cinematic | 1714 | 17.5 (57) | 16.7 | 26.9 | 33.0 | 16 | 454 | 0.8 |

The WebGPU Medium and High rows were measured after the adaptive-scale change;
the other rows were measured just before it. That change only affects when
resolution is lowered and raised, not what is drawn. Low's scale ended lowest
because the opening film, which flies over the whole island, ran before the
route.

**What this means.**
- On this integrated GPU, Low and Medium average 67–76 fps and High 57–61 fps.
  Cinematic averages 50–57 fps and is not a 60 fps preset here.
- No preset holds a steady 60. About one frame in twenty takes 24–28 ms on every
  preset and both backends.
- That spike is not script time. Over 15 s of walking on Medium, the game's own
  per-frame logic averaged 0.85 ms (p95 1.5 ms). Babylon's `scene.render()`
  (command encoding) averaged 9.1 ms (p95 12.8 ms). The longer intervals line up
  with GPU or compositor scheduling under headless Edge.
- A windowed, vsync-locked measurement on a real display has not been made.

**Per-frame scene size** at the temple steps, looking north (averaged over 20
frames; the same headless Edge and WebGPU):

| | Low | Medium | High | Cinematic |
|---|---|---|---|---|
| Scene meshes | 140 | 140 | 140 | 140 |
| Active meshes | 82 | 88 | 88 | 88 |
| Triangles (millions) | 4.32 | 4.78 | 7.24 | 9.22 |
| Draw calls | 260 | 270 | 363 | 450 |

Triangles are Babylon's active-index count divided by three, which counts every
thin instance (each tuft of grass) separately.

**Load time** (`ready in …`, from the request to the first playable frame; dev
server, so unminified and compiled on demand): 10.3–15.6 s on WebGPU and
7.2–20.6 s on WebGL 2 in the runs above; higher presets take longer. Shader warm-up behind the loading screen
is part of that. Without it, the first two seconds of play ran at about one frame
a second while WebGPU compiled pipelines. A production-server load time was not
measured. The download is 11.8 MiB of world files (33 files) plus 1.5 MiB of
character files (the hero and his animation clips).

**Optimisations in place:**
- **Vegetation:** thin instancing with one mesh per model part, and
  distance-limited redraw of small plants.
- **Merged geometry:** the procedural architecture is merged into one vertex
  buffer per material.
- **Collision:** simplified shapes (boxes, cylinders, a terrain mesh); grass,
  pebbles and plants have no colliders.
- **Assets:** frustum culling, 1K WebP textures, meshopt-compressed GLBs,
  simplified rock models, lazy route loading.
- **Shadows and resolution:** preset-limited shadow distance and cascades;
  adaptive resolution.
- **Lights and shaders:** lights are kept enabled at zero intensity, so lighting
  a torch never recompiles a shader.
- **React:** no state updates per frame.

**Next optimisation step** (not done): Babylon's WebGPU snapshot rendering, or
fewer distinct materials, to cut the 9 ms of command encoding.

## Test results

Everything below was run in this phase. Nothing is estimated.

**Unit tests:** `npm test` reports 690 tests: 688 pass and 2 fail. The new
`tests/open-world.test.mjs` adds 7 tests, all passing:
- the objective completes in two different orders;
- requirements and one-off interactions behave;
- saves round-trip, and edited saves are cleaned;
- places and checkpoints resolve;
- the prompt picker works, including its hysteresis;
- preferences are clamped and the arcade preference key matches;
- every world asset's size, sha256 and licence match the manifest.

The two failures are in `tests/oracle.test.mjs` (keyword fallback note) and
`tests/voice.test.mjs` (remote voice engine). Neither imports anything this phase
changed (`git diff` shows no change under `src/lib` or to those tests). They
reflect this machine's local AI configuration: the "No AI, no internet" switch is
on in `.cache/offline.json`.

**Type check and build:** `npx tsc --noEmit` is clean. `npm run build` succeeds,
and the route list includes `ƒ /open-world`.

**Browser checks** (headless Edge on the hardware above; `/api/attempts` stubbed;
WebGPU unless stated):

| Acceptance test | Result |
|---|---|
| Open World launches | Yes, from the menu entry and the URL, on WebGPU and on WebGL 2 (`?backend=webgl2`). The automatic fallback when WebGPU is missing is in `engine-manager.ts`, but in this phase it was exercised only by forcing WebGL 2. |
| All eight original games still launch | Yes. Each trial was entered from the Voyage Map, given input and screenshotted, with no page errors and a live canvas (`phase3/10-eight-games-still-run.webp`). |
| WebGPU works / WebGL 2 works | Yes / yes. The full objective was completed on WebGL 2. |
| Feet animate naturally | Inspected by eye while walking, running and turning (shared motion machine with foot-phase sync); not measured automatically. |
| Walking and sprinting; diagonal normalised | 4.49 m/s with W, 4.49 m/s with W+D, 6.46 m/s with Shift+W (targets 4.5 and 6.5). |
| Jumping and landing | Rise 1.14 m, airborne then grounded. A second press 0.25 s into a jump raised him only 0.21 m more, the rest of the first jump's arc: no double jump. |
| Cannot pass through walls | Walking into the watchtower for 3 s ends 4.0 m from its axis (its collider plus the capsule: 3.95 m). Collision shapes can be shown (`phase3/09-dev-collision-view.webp`). |
| Cannot fall through terrain | Feet 0.13 m above the terrain at the tower's foot after the wall test. Dropped into 4.1 m of water off the beach, he sank past 2.05 m and was back on the beach 0.7 s later, once, with one toast. |
| Camera does not pass through solid obstacles | In the narrow cella the camera is pulled in by its collision ray; when it ends up inside the hero, his body is hidden. Foliage within 1.9 m of the camera dissolves (`phase3/07-grove-webgpu-vs-webgl2.webp`). |
| Inputs clear when focus is lost | Holding W, then a window blur: 0 m moved in the next second, and the game paused. |
| HUD reflects actual input | The controls panel shows the open-world profile's keys from the player's bindings; keycaps light while held (shared Phase 2 component). |
| Glass HUD matches Farshore | Frosted dark glass, antique-gold Cinzel and Cormorant type, the shared keycaps (`phase3/02`–`05`). |
| Prompts match objects | Each prompt appeared only facing its object: wreck, shrine, inscription, owl (blocked until the inscription is read, with the reason shown), beacon, lamp, carvings, token. |
| All five landmarks reachable | Each was entered and named on arrival. The map marks found places by name and unfound ones with "?". |
| The objective can be completed | Yes: 7/7 with the completion toast (`phase3/06-objective-complete-webgl2.webp`). |
| Save and reload | After reading the inscription and taking the owl, a reload restored the position at the temple, the steps done and the owl gone, and skipped the opening. |
| Pause and exit | Esc pauses and resumes. "Save and leave to the menu" saves, then returns to the main menu. |
| Repeated entry does not leak | See "Resource disposal". |
| Graphics settings function | All four presets load and render on both backends with different draw calls, frame times and pictures (`phase3/08-low-vs-cinematic.webp`, taken before the foliage fix). Changing the preset live changes shadows, post-processing and resolution. |
| Production build succeeds | Yes. |

**Resource disposal:**
- **Rebuilding in one page.** Before the fix, every rebuilt island stayed in
  memory: old runtimes, scenes, engines and physics worlds, about 28 MB each after
  GC. React's stored effect cleanup held the old runtime. After the fix, five
  builds in one page gave 252.8, 257.4, 260.0, 259.5 and 260.5 MB after a forced
  GC, with one canvas and 140 meshes each time.
- **Leaving and re-entering through the menu.** Five times in one tab: one canvas
  and 140 meshes on every entry. The heap after GC was 260, 313, 333, 345 and
  352 MB. Each entry is a fresh page load, the increments shrink each time, and
  disabling the back-forward cache made no difference. This was not traced
  further.
- **Calling `dispose()` in place.** The canvas is removed, the engine and scene
  report disposed, the AudioContext is closed and `window.__world` is gone.

**Bugs found by these checks and fixed:**
- **Rebuilds leaked the whole island.** React's stored effect cleanup kept the
  old runtime. `dispose()` now drops its references, and the effect drops its own.
- **A teleport could make the sea "safe".** Right after a teleport, Havok's first
  support check can still report the old ground. A hero placed in mid-air over
  deep water recorded that spot as safe ground, so each recovery put him back in
  the sea: three toasts in 2 s. The safe point now waits half a second after any
  teleport. In normal play he is only placed on real ground, so this was found by
  the test, not seen in play.
- **The collision-view checkbox did nothing on the first click.** The viewer
  module loads on demand, and the box only ticked once it arrived. It now ticks
  at once and undoes itself if the module fails.
- **Four terrain AO/roughness maps shipped unused.** The terrain reads roughness
  from the albedo's alpha. The build no longer writes them (37 files became 33).

**Screenshots** (`docs/phase3/`):
1. The opening title.
2. The HUD with a prompt at the wreck.
3. Reading the inscription.
4. The island map.
5. The pause menu with settings.
6. The objective complete (WebGL 2).
7. The grove on WebGPU and on WebGL 2.
8. Low against Cinematic.
9. The collision view.
10. The eight games.
11. The main menu with the new entry.

There are no "before" screenshots: before this phase there was no open world to
show.

## Developer tools

They appear only in development builds (`next dev`):
- **Statistics overlay** (pause menu › Settings): backend and renderer, FPS and
  frame time, draw calls, active and total meshes, triangles, render scale and
  preset, physics step time, position, velocity, grounded state, animation state
  and load time.
- **Show collision shapes**, drawn with Babylon's PhysicsViewer.
- **Return to the spawn point.**
- **`window.__world`**, the runtime, for scripted tests.

## Known limitations

- No steady 60 fps on this integrated GPU (see the report). Cinematic is below 60
  here.
- No planar water reflections and no light shafts.
- Pines and cypresses come from a stylised pack and read more like northern firs
  than Mediterranean cypresses. The sea stack off the beach is brighter than the
  cliffs.
- The hero model is the CC0 base character re-dressed in bronze, gold, navy and a
  code-drawn crimson cape. It is an original combination, but simpler than the
  concept art.
- Footsteps on sand reuse the grass sample, filtered.
- Interaction animations reuse the pick-up and reach clips. There are no
  object-specific animations, such as raising the owl.
- The ambience is synthesised, not recorded, so it is plainer than recorded
  ambience.
- The heap growth when re-entering through the menu is not explained (see above).
- WebGPU's automatic fallback was not tested on a browser without WebGPU in this
  phase.
- Grass density, particle density and sea detail change on the next load, not
  live.

## Assets and licences

Every open-world file, its source, licence and changes are in
[ASSET_LICENSES.md](ASSET_LICENSES.md#open-world-the-forgotten-shore-built-2026-12-09)
and `public/assets/world/world-manifest.json`. The licences are CC0 (Poly Haven,
Quaternius), MIT (the Havok runtime) and project-original (the architecture,
inscriptions and audio, made in code). The four reference images in `docs/` guided
the art direction and are not used in the game.
