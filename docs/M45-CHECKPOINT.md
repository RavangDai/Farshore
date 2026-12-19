# M4.5 checkpoint: cinematic 3D voyage

The working log of the overhaul. The technical notes, measured numbers and limitations are in `docs/M45-VOYAGE.md`.

## Status (2026-12-19)

| Stage | State |
| --- | --- |
| A: audit and baseline | Done. M4 baseline captured for all 7 routes in `.tmp/m45-review/before/`: 31 – 43 draws, about 100 k triangles, GPU about 2 ms. |
| B: ship and sail | Done. Built in code from `farshore-layout.ts`: clinker hull, decks, rig, 16 oars, lanterns, Veilstone ring, cargo, island marks, PBR with the wear plugin. The cloth sail is `#22344D` / `#E2D3AE`, and its emblem reads true from ahead. |
| C: sea | Done. One Gerstner table for the GPU and the buoyancy, a radial grid to 5,200 m on every tier, foam, a Kelvin wake, oar rings, surf and spray. |
| D: Kael and crew | Done. Kael walks to the prow on distance-timed feet, with IK to the stone ring and the Wayglass and coat springs. Sixteen instanced rowers have IK hands, and there is a helmsman and a hand at the mast. Kael was verified in the Prologue, shore, harbor and voyage. |
| E: camera and lighting | Done. Five shots over 15.5 s, seven route skies in story order, lightning and rain. Depth of field is on CINEMATIC only. |
| F: islands | Done. All 8 builders are distinct and follow the paintings, with no Greek architecture. The Hollow's cave is carved through to its forge. |
| G: UI and sound | Done. Phased captions, a small Skip button and controller skip. The cues are rebuilt and their timing is unit-tested. They were not checked by ear in this pass. |
| H: optimisation and QA | Done. Four tiers measured over the whole film, with audio running. The shader compiles, per-frame material dirtying, sounds rendered in frames, a culled foredeck face and per-frame allocations were fixed. BEFORE/AFTER gallery: `.tmp/m45-review/index.html`. |

## Findings

- **01 Hushbloom → 03 Gale Reaches.** This is not an indexing bug. Continue sails to the first trial still pending (`nextPendingTrial`), and in that save trial 2 had already been won. The film numbers both islands by the story. Covered by a regression test.
- **No shader is compiled during playback on any route tested.** There were four causes:
  - the reflection probe swap after warm-up;
  - scrolling textures at offset 0 at t = 0, which compiled a direct-UV variant;
  - the lit stone's setters dirtying its material every frame;
  - variants that only a later shot asks for (fixed by the pre-roll).
- **Per-frame vertex uploads** (sail, sheets, spray, Sky-Ray) used `updateVerticesData`, which re-dirtied the materials' defines every frame. They now write the GPU buffer directly (`write-vertices.ts`).
- **The foredeck's face was wound to face the bow.** It was culled from the main deck, and the sea showed through under the foredeck in low shots looking forward. Fixed and guarded by a test.
- **The film's sounds were rendered in its frames.** With audio running, the opening shot stalled for 300 – 500 ms, and the blessing, rumble and thunder for about 100 ms each, while the sounds were made in code on their first cue. The result screen now renders the next crossing's sounds, the film waits for any left before its first frame, and the plucked-string synthesis is 14.7 times faster at the same output. The harness had first blamed garbage collection: its first film in a page played with audio locked, and a forced collection between films changed nothing.
- **A second film still compiled shaders at the cuts.** The build now pre-rolls a frame inside every shot and at every beat, and waits on the engine's effects. No film has a stall over 100 ms now.
- **Kael's coat back looked grey in dusk shots.** Measured: it is dark indigo-purple (red about 50 – 80 of 255), lit by the low sun behind the camera. It is a contrast effect, not a texture fault.

## Decisions

- **Assets.** Poly Haven CC0 only: `scripts/build-voyage-assets.mjs` → `public/assets/voyage/`, 29 files, 2.51 MiB, with a manifest carrying each file's sha256. Trees were dropped (1 – 2 M triangles) and canopies are generated in code.
- **The ship's lines are data** (`src/systems/ship/farshore-layout.ts`). The foredeck is raised (2.3 m) so Kael's face clears the bulwark at the prow, and the cargo is kept off the gangway.
- **Mirroring.** Each route mirrors the scene (`voyageRoute(to).side`) so the sail faces the establishing camera.
- **The deck script is pure** (`src/lib/story/voyage-deck.ts`). Feet, catches, oar poses and sounds all come from the same functions, so tests can check them.
- **Crew.** Each side shares one pose across its instanced rowers. There are no rowing clips, so the arms are two-bone IK to the oar handles.
- **Tier mapping.** The game's Cinematic setting plays CINEMATIC, and Balanced plays MEDIUM. Lite plays the painted film, and reduced motion skips the crossing. A slow crossing steps the next one down a tier.
- **No silent fallbacks.** Nothing is shown until everything has loaded and compiled. Any failure plays the painted film, and development builds log the reason.

## Verifying

- Tests: `node --experimental-strip-types --test tests/voyage.test.mjs tests/voyage-m45.test.mjs`
- Performance: `node scripts/measure-voyage-performance.mjs [tiers] [routes]` against a running development server (`FARSHORE_BASE`).
- Captures: `.tmp/m45-review/` (untracked). `index.html` is the comparison gallery.
