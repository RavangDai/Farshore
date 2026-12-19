# M4.5 checkpoint: cinematic 3D voyage

A working log so the overhaul can resume without repeating done work. Newest state at the top of each list.

## Status (2026-12-18)

| Stage | State |
| --- | --- |
| M4.5A audit + baseline | Done. Baseline captures and numbers in `.tmp/m45-review/before/` (old scene, all 7 routes). |
| B ship + sail | Code written: `src/engine/ships/` (geo, ship-materials, sail-cloth, farshore-ship). Not yet seen in a browser. |
| C ocean + buoyancy + wake | Code written: `src/engine/voyage/ocean/` (gerstner, ocean). Not yet seen in a browser. |
| D Kael + crew | Code written: `src/engine/voyage/crew.ts` (Kael IK/coat, instanced rowers, helmsman, hauler). Not yet seen. |
| E camera + lighting | Camera script done (`src/lib/story/voyage.ts` VOYAGE_SHOTS/shotCamera). Atmosphere module next. |
| F islands | Ground material done (`src/engine/voyage/islands/terrain.ts`). Island builders next (lotus, cyclops first). |
| G UI + SFX | `rope` and `slap` recipes added to `sounds.ts`; cues rebuilt in `voyageCues`. Film UI not yet changed. |
| H optimization + QA | Not started. |

## Baseline (old scene, headless Edge, Intel Arc, 1366x768)

31-43 draw calls, ~96-101k active triangles, GPU ~1.8-2.2 ms, CPU 0.9-2.0 ms, ready in ~540-670 ms.
Seen: black hull, rigid sign-like sail, oversized captions over the film, mirror-flat sea, cone islands, amphorae, permanent header bar.

## Findings

- **01 Hushbloom -> 03 Gale Reaches** (the screenshot): not an indexing bug. `ArcadeApp` sails to the first trial still pending; in that save trial 2 was already cleared or assisted. A regression test is to be added.

## Decisions

- Assets: Poly Haven CC0 only (`scripts/build-voyage-assets.mjs` -> `public/assets/voyage/`, 2.51 MiB, manifest with sha256). Trees were dropped (1-2M tris); canopies are generated in code.
- Ship lines are data (`src/systems/ship/farshore-layout.ts`): a raised foredeck (2.3 m) so Kael's face clears the bulwark at the prow; cargo off the gangway.
- Each route mirrors the scene (`voyageRoute(to).side`) so the sail faces the establishing camera.
- The ocean is one Gerstner table shared by the GPU shader and the CPU buoyancy (`floatShip` samples 12 points).
- Deck script (`src/lib/story/voyage-deck.ts`) is pure: Kael's walk (distance-timed feet), the stroke, oar poses, seats, cues come from the same functions, so tests can check feet, catches and sounds.
- Crew: one pose per side shared by instanced rowers; no rowing clips exist, so arms are two-bone IK to the oar handles.
- Lights: sun, hemi, prow lantern + one extra (lightning or stern lantern). Shadows tight on the ship; DOF and light shafts only in the CINEMATIC tier.

## Next

1. Island builders (all 8; lotus and cyclops first), atmosphere (sky, fog, grading, lightning, rain), quality tiers.
2. Rewrite `src/engine/voyage/voyage-scene.ts` on the new modules; expose `farshoreVoyage.duration`.
3. Film UI: phased captions, no header bar, smaller title, gamepad skip.
4. Browser QA via the harness (`node harness.mjs <label> [routes]` from the session scratchpad; output `.tmp/m45-review/`).
5. Tests, docs (credits, audio design), `tsc`, `npm test`, `npm run build`, arcade build.
