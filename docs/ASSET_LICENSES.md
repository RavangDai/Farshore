# Farshore asset licences

Every 3D character and animation file shipped in `public/assets/` is listed in
`public/assets/asset-manifest.json`, with its source packs, licence, the
changes made to it, its size, triangle count and sha256. `tests/character-assets.test.mjs`
fails if a file is changed without updating the manifest, if a licence is not
on the allowlist, or if the downloads go over budget. The painted 2D art is
credited separately in [ART-CREDITS.md](ART-CREDITS.md).

## Allowed licences

| Licence | Use |
|---|---|
| `CC0-1.0` | Public-domain dedication: commercial use, modification and redistribution without attribution. |
| `project-original` | Made for Farshore. |
| `MIT` | Open-source code only: the Havok physics runtime (`HavokPhysics.wasm` from `@babylonjs/havok`), served locally by the open world. Its notice ships in the npm package. |

A new asset under any other licence needs a decision first. CC-BY can be shipped
if the credit is added here and shown in the game's credits. Anything marked
"non-commercial", "personal use", "editorial" or "no redistribution", and anything
that ships only as part of an engine's marketplace (Unity, Unreal, Fab) under a
licence that ties it to that engine, cannot be used.

## Gameplay HUD

| Source | Use | Licence |
|---|---|---|
| [Kenney Input Prompts](https://kenney.nl/assets/input-prompts) and [pack documentation](https://kenney.nl/knowledge-base/game-assets-2d/using-input-prompts) | Fifteen Xbox and generic-stick SVGs from the [OpenGameArt archive](https://opengameart.org/sites/default/files/kenney_input-prompts_1.zip). Farshore tints the original paths with a CSS mask. | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), attribution optional |
| [Lucide](https://lucide.dev/icons/) | Keyboard, controller, mouse, touch, pin, prompt and disclosure icons through the existing `lucide-react` dependency. | [ISC, with MIT notices for inherited Feather icons](https://lucide.dev/license) |
| Farshore | CSS keyboard keycaps, the SVG ornament, PlayStation face symbols, generic face labels, and existing synthesized interface cues. The archived Kenney pack did not include PlayStation vectors. | Project original |

The fifteen locally served glyphs have source, hash and licence entries in [the asset manifest](../public/assets/asset-manifest.json). The settings preview uses the already-shipped Farshore home artwork. The HUD's native buttons and existing touch interfaces cover the use cases for the reference [Kenney Game Icons](https://kenney.nl/assets/game-icons), [UI Pack](https://kenney.nl/assets/ui-pack) and [Mobile Controls](https://kenney.nl/assets/mobile-controls). Those packs are CC0 and contribute no new runtime files.

## What ships (built 2026-12-09)

| File | What | Triangles | Size |
|---|---|---|---|
| `characters/odysseus.glb` | Odysseus, full detail (Cyclops' Cave) | 31,777 | 801 KiB |
| `characters/odysseus-lod1.glb` | Odysseus, reduced (Lotus garden) | 15,615 | 456 KiB |
| `characters/sailor.glb` | Ithacan sailor, full detail | 19,354 | 582 KiB |
| `characters/sailor-lod1.glb` | Ithacan sailor, reduced (garden crew, rig probe) | 9,369 | 297 KiB |
| `characters/warden.glb` | Lotus Warden, full detail | 30,594 | 707 KiB |
| `characters/warden-lod1.glb` | Lotus Warden, reduced (garden) | 14,850 | 408 KiB |
| `animations/farshore-motion.glb` | 26 animation clips, no meshes | n/a | 754 KiB |

Total: 3.9 MiB. A trial downloads at most 1.9 MiB of it: the cave takes
Odysseus (full), the sailor probe and the motion file; the garden takes the
three reduced characters and the motion file. The garden's figures stand under
60 px tall, so they use the reduced models.

## Sources

All by **Quaternius** (<https://quaternius.com>), licensed **CC0 1.0**, with no
attribution required (credit is given here anyway). The free Standard tier of each pack:

| Pack | Page | Download | Used for |
|---|---|---|---|
| Universal Animation Library | <https://quaternius.com/packs/universalanimationlibrary.html> | <https://quaternius.itch.io/universal-animation-library> | Most clips (idle, walk, jog, sprint, jump, hits, death, sit, interact…) |
| Universal Animation Library 2 | <https://quaternius.com/packs/universalanimationlibrary2.html> | <https://quaternius.itch.io/universal-animation-library-2> | Slide, knockback, victory, lantern idle, dazed idle, get-up |
| Universal Base Characters | <https://quaternius.com/packs/universalbasecharacters.html> | <https://quaternius.itch.io/universal-base-characters> | Heads, eyes, brows, hair and beards |
| Modular Character Outfits – Fantasy | <https://quaternius.com/packs/modularcharacteroutfitsfantasy.html> | <https://quaternius.itch.io/modular-character-outfits-fantasy> | Ranger (Warden) and Peasant (Kael, sailor) outfits |

All four share one humanoid skeleton, so every clip plays on every character.

## Changes made

`scripts/build-character-assets.mjs` records the changes for each file in the manifest. In summary:

- **Kael** (`odysseus.glb`, `odysseus-lod1.glb`; the file names are internal). Since 2026-12-18 built by `scripts/build-kael.mjs`, not by the outfit merge above:
  - From the packs: the Peasant outfit's tunic body and sleeves, re-cut and repainted as the upper sea-coat, with its trousers, boots and hands. From the base characters: the head, eyes and brows, `Hair_Long` gathered into a tied-back tail with one white streak, and `Hair_Beard`.
  - Generated in code (`scripts/kael/geometry.mjs`, `textures.mjs`), with every texture: the knee-length coat skirt on eleven added bones (four two-bone coat chains, the scabbard, its hilt and the buckler, hung from the pelvis and the left forearm; the clips never key them), the raised collar, the harness, the Wayglass, the ship's-wheel buckler, the sheathed curved sword and the rope wraps.
  - 14,873 triangles at full detail, 6,814 in the LOD; textures 1024 and 512 px WebP. The references are the M3 paintings in `art-src/m3/` (see [ART-CREDITS.md](ART-CREDITS.md)), which are not in the model.
  - The red cape drawn in code before (`cape.ts`) is deleted.
- **Sailor.** Peasant outfit with the base head, buzzed hair and beard.
- **Warden.** Hooded Ranger outfit, the green cloth shifted to violet and the leather darkened. The lotus staff is drawn in code (`costumes.ts`).
- **Clips.** In-place versions (no root motion), renamed to Farshore's canonical names. Retargeted to the outfit skeleton: rotations are kept, bone translation and scale tracks are dropped, and the pelvis height is re-based on the character's rest pose. Each clip carries its loop flag and stride length (`metresPerCycle`) in its glTF `extras`.
- **Every file.** Textures resized (1024/512 px full, 512/256 px reduced) and stored as WebP. The reduced models are simplified to about 35% of the vertices with meshoptimizer, and the geometry is meshopt-compressed (`EXT_meshopt_compression`, `KHR_mesh_quantization`).

## Rebuilding

The source packs are not committed. To rebuild:

1. `python -I scripts/fetch-quaternius.py` downloads the four packs through
   itch.io's free "No thanks, just take me to the downloads" path. Each pack goes
   into its own folder under `.tmp/asset-sources/quaternius/` (git-ignored), and
   the script records each archive's sha256.
   If itch.io changes its page, download the four packs by hand from the links
   above into those folders.
2. `node scripts/build-character-assets.mjs` writes the character GLBs (the arcade's seven and Ithaca's twelve) and the manifest; `node scripts/build-kael.mjs` then rebuilds Kael and his entries in it.
3. `npm test` checks the result (`tests/character-assets.test.mjs`).

The build-time tools are `@gltf-transform/core`, `@gltf-transform/extensions`,
`@gltf-transform/functions`, `meshoptimizer` and `sharp` (for the WebP textures).
All are dev dependencies only. The game
loads the files with three.js's own `GLTFLoader` and `MeshoptDecoder`, and adds no
runtime dependency.

## Open world: The Forgotten Shore (built 2026-12-09)

Every runtime file of the open world is listed in
[`public/assets/world/world-manifest.json`](../public/assets/world/world-manifest.json):
its sources (author, page, download link, original file name), licence, the
changes made, its size and its sha256. `tests/open-world.test.mjs` fails if a
file is missing, its size or checksum differs from the manifest, or its licence
is not on the manifest's allowlist (`CC0-1.0`, `MIT`, `project-original`).
`scripts/build-world-assets.mjs` downloads the sources and rebuilds every file.
All files are served from this site: nothing loads from a CDN at runtime.

33 files, 11.8 MiB in total:

| Source | Licence | What the island uses |
|---|---|---|
| [Poly Haven](https://polyhaven.com) textures (1K): `coast_sand_01`, `leafy_grass`, `rocky_trail`, `rock_pitted_mossy`, `marble_01`, `white_sandstone_blocks_02`, `stone_pathway`, `weathered_planks`, `rough_linen`, `rock_face` | [CC0 1.0](https://polyhaven.com/license) | Terrain layers (sand, meadow, trail, limestone): albedo with roughness in its alpha, and an OpenGL normal map. Architecture sets (marble, ashlar, paving, planks, linen, cave rock): albedo, OpenGL normal and AO/roughness/metal maps. All stored as WebP. |
| Poly Haven HDRI `kloofendal_48d_partly_cloudy_puresky` | CC0 1.0 | The sky panorama and its image-based light (a 1K `.hdr` and a WebP of the upper half). |
| Poly Haven models: `rock_face_01`, `rock_face_02`, `rock_07`, `rock_09`, `dry_branches_medium_01`, `marble_bust_01`, `stone_fire_pit`, `shrub_sorrel_01`, `fern_02` | CC0 1.0 | Cliff-foot and beach boulders, driftwood, the shrine's bust, hearth stones, sorrel and ferns, joined into `props.glb`. |
| [Quaternius Stylized Nature MegaKit](https://quaternius.com/packs/stylizednaturemegakit.html) (Standard, [itch.io](https://quaternius.itch.io/stylized-nature-megakit)) | CC0 1.0 | 32 models in `nature.glb`: five twisted trees (the olives), two pines (cypresses and pines), bushes, grasses, flowers, ferns, clover, rocks, pebbles and path stones. |
| [`@babylonjs/havok` 1.3.14](https://www.npmjs.com/package/@babylonjs/havok) | MIT | `HavokPhysics.wasm`, the physics runtime. |

The hero's body, head, hair and his animation clips are the character files listed
above (`odysseus.glb`, `farshore-motion.glb`); the open world loads them as they are.

### Changes made to the open-world files

- **Textures.** Resized to 1K (or less) and stored as WebP; normal maps kept in
  OpenGL convention (the engine flips X for Babylon). Colour is graded in the
  materials, not baked into the files.
- **Hero.** Since 2026-12-18 the open world shows Kael as the character file
  builds him, with no textures of its own: the two re-dyed outfit textures and the
  code-drawn cape are deleted. His coat tails, scabbard and buckler swing in code
  (`src/engine/animation/coat-dynamics.ts`).
- **Props.** Each Poly Haven model simplified (glTF Transform's meshoptimizer
  simplifier) to at most 5,000 triangles; the fire pit and the sorrel were already
  under budget and kept whole. The manifest gives every count. Textures resized to
  512 px WebP, all joined into one meshopt-compressed GLB.
- **Nature.** The 32 models joined into one GLB with one root node per model,
  meshopt-compressed, textures at most 1024 px. The pack's
  `Leaves_TwistedTree_C` texture is autumn red; it was converted to a grey detail
  map (each pixel's value, alpha kept) so the leaves are tinted olive-silver and
  scrub green at runtime.
- **Architecture.** Every building (the wreck, the shrine, the Temple of Athena,
  the watchtower, the sea cave) is modelled in code
  (`src/world/regions/forgotten-shore/build.ts`) from the texture sets above. The
  shrine's and the stele's Greek inscriptions and the cave carvings are painted in
  code. Project original.

### Open-world audio

No new audio files. The ambience (surf, wind, leaves, cicadas, the cave's room
tone and echo, fire) is synthesised at runtime with the Web Audio API
(`src/engine/world/audio/world-audio.ts`). Footsteps, the water splash, pick-ups
and the interface cues reuse Farshore's existing code-rendered effects in
`public/audio/farshore/sfx/` (see [AUDIO-DESIGN.md](AUDIO-DESIGN.md)). Project
original.

### Reference images

Four concept images (`The Forgotten Shore_ Four Ancient Journeys-1.png`,
`Farshore_ The Forgotten Shore-2.png`, `FARSHORE_ The Forgotten Shore-3.png`,
`FARSHORE_ The Living Odyssey-4.png`) were used only as art direction. None of them
ever shipped in `public/` or appeared in the game, and they were removed from the
repository on 2026-12-13.

## Harbor of Ithaca (Phase 4, built 2026-12-10)

Everything Ithaca loads is in one of the two manifests above, with source
pages, download links, licence, changes, size and sha256, and the tests check
every file against them (`tests/character-assets.test.mjs`,
`tests/open-world.test.mjs`). Nothing is fetched from another site at runtime.
No asset was taken from a commercial game.

### The townspeople (`public/assets/asset-manifest.json`)

Twelve files, 7.0 MiB, all built by `scripts/build-character-assets.mjs` from the
same four **Quaternius** packs listed under [Sources](#sources) (**CC0 1.0**):

| File | Who | Triangles | Size |
|---|---|---|---|
| `characters/nestor.glb` | Nestor, the shipwright | 19,354 | 578 KiB |
| `characters/doros.glb` | Doros, the fisherman | 21,430 | 711 KiB |
| `characters/andros.glb` | Andros, the tavern keeper | 19,354 | 576 KiB |
| `characters/leon.glb` | Leon, the trainer | 30,272 | 802 KiB |
| `characters/thalia.glb` | Thalia, the merchant | 22,120 | 579 KiB |
| `characters/kallista.glb` | Kallista, the priestess | 33,004 | 863 KiB |
| `characters/citizen-a-lod1.glb` … `citizen-d-lod1.glb` | Four citizen looks (two men, two women), reduced | 9,038–10,241 | 289–304 KiB each |
| `characters/guard-lod1.glb` | Harbour guard and trainees, reduced | 15,248 | 456 KiB |
| `animations/ithaca-motion.glb` | The town's clips (walk, idle, work, talk, gestures), no meshes | n/a | 909 KiB |

Changes, per file in the manifest: outfits recoloured (each character's dyes
are listed), hair tinted, textures resized and stored as WebP, the reduced
models simplified with meshoptimizer, and the geometry meshopt-compressed.
The clips are retargeted in-place versions of Universal Animation Library 1
and 2 clips, as for the arcade. The arcade's own 4.5 MiB budget is unchanged:
Ithaca's files load only in the open world (the test budgets them separately,
at 7 MiB).

At load time the game also joins each character's per-mesh skeletons into one
and its meshes into one per material (`src/engine/world/assets/shared-skeleton.ts`).
That changes no file and nothing that is drawn: it is a rendering optimisation.

### The town's props and surfaces (`public/assets/world/world-manifest.json`)

| Source | Licence | What Ithaca uses |
|---|---|---|
| [Poly Haven](https://polyhaven.com) textures (1K): `cobblestone_large_01`, `white_plaster_rough_02`, `clay_roof_tiles_02`, `seaworn_sandstone_brick`, `wood_floor_deck` | [CC0 1.0](https://polyhaven.com/license) | Streets and squares, limewashed walls, terracotta roofs, quays and sea walls, piers and decks. Albedo, OpenGL normal and AO/roughness/metal maps as WebP. The Forgotten Shore's sets (marble, ashlar, paving, planks, linen, limestone, sand, meadow, trail) are reused. |
| Poly Haven models: `wooden_crate_01`, `wooden_crate_02`, `Barrel_01`, `wine_barrel_01`, `wicker_basket_01`, `ceramic_vase_01`–`04`, `antique_ceramic_vase_01`, `jug_01`, `planter_pot_clay`, `brass_pot_01`, `brass_goblets`, `brass_diya_lantern`, `vintage_oil_lamp`, `food_pomegranate_01`, `lemon`, `food_apple_01`, `yellow_onion`, `wooden_bowl_01`, `carved_wooden_plate`, `wooden_stool_01`, `wooden_bucket_01`, `wooden_ladder`, `ship_pinnace`, `lambis_shell`, `treasure_chest`, `lion_head` | CC0 1.0 | `ithaca-props.glb` (4.5 MiB, 89,388 triangles): cargo, pottery, food on the stalls, tavern furniture, lamps, the fishing boats and the fountain's lion head. Each model simplified to its triangle budget, skins and animations removed, textures at 512 px WebP, joined into one meshopt-compressed GLB. |
| Quaternius Stylized Nature MegaKit (above) | CC0 1.0 | The town's olives, cypresses and shrubs (the same `nature.glb`). |

### Made in code (project original)

- **Architecture.** The quays, mole, piers, houses, stoa, agora, fountain,
  tavern, shipyard slips, training grounds and the Temple of Athena are modelled
  in `src/world/regions/ithaca/build.ts` from the texture sets above. The mural,
  memorial and inscriptions are painted in code.
- **Ships.** The player's ship (with every sail, finish and upgrade the shipyard
  sells), the merchant ships and the passage boat are modelled in
  `src/world/regions/ithaca/ship-model.ts`. The owl, eye and trident emblems are
  drawn in code. They are not copied from any game or film.
- **Sound.** The harbour lapping, the market murmur, the tavern's room tone, the
  fountain, hammers, saw, training blades, gulls and birds are synthesised at
  runtime with the Web Audio API (`src/engine/world/audio/world-audio.ts`). No new
  audio files.
- **Voices.** The optional spoken dialogue uses the browser's own speech
  synthesis (off by default). No voice files ship.
- **Interface.** The pack, stalls, shipyard and dialogue panels use Farshore's
  liquid glass and [Lucide](https://lucide.dev) icons (ISC), already a dependency.


## The Odyssey: the Prologue (Phase 5, built 2026-12-10)

The story campaign (`/odyssey`) plays on the Forgotten Shore's files above and
adds five files of its own, all recorded in `public/assets/asset-manifest.json`
(source page, download link, source file, licence, modifications, size and
sha256) and checked by `tests/character-assets.test.mjs`, which budgets them
apart from the arcade (`PROLOGUE_ASSETS` in `src/campaign/prologue/layout.ts`:
4.33 MiB with the shared Warden, budget 4.5 MiB). Nothing is fetched from
another site at runtime. No asset was taken from a commercial game.

### The cast and the combat clips (`public/assets/asset-manifest.json`)

Built by `scripts/build-character-assets.mjs` from the **Quaternius** packs listed
under [Sources](#sources) (**CC0 1.0**, no attribution required):

| File | Who | Built from | Triangles | Size |
|---|---|---|---|---|
| `characters/polites.glb` | Polites | Modular Character Outfits – Fantasy `Male_Peasant`; Universal Base Characters head, `Hair_Buzzed`, `Hair_Beard` | 19,354 | 580 KiB |
| `characters/elpenor.glb` | Elpenor | `Male_Peasant`; base head, `Hair_Buzzed` | 18,320 | 562 KiB |
| `characters/eurylochus.glb` | Eurylochus | `Male_Ranger`; base head, `Hair_SimpleParted`, `Hair_Beard` | 31,777 | 813 KiB |
| `characters/warden-captain.glb` | The Warden of the Shore (the boss) | `Male_Ranger` (hooded); base head and eyes | 30,594 | 694 KiB |
| `animations/farshore-combat.glb` | Combat and crew clips: sword idle, three-hit chain and recoveries, shield block, dodge rolls, hits, falls, enemy slashes, cut, lunge, heavy, sweep, crew sitting and pushing off | Universal Animation Library 1 and 2 (Standard) | n/a | 1,076 KiB |

The Lotus scouts reuse `characters/warden.glb` (Phase 4, above). Changes, per
file in the manifest: outfits recoloured (Polites' linen sea-grey blue, the
Warden's ranger cloth a dark lotus crimson with blackened leather), hair
tinted, textures resized and stored as WebP, geometry meshopt-compressed; the
clips are in-place versions retargeted to the outfit skeleton (rotations kept,
pelvis track re-based), renamed to Farshore's clip names and resampled.

### Made in code (project original)

- **The shore's story set.** The fallen mast, debris, the arms crate, the
  footprints, the lotus petals and the ship's boat (`src/campaign/prologue/set.ts`,
  using the ship model from `src/world/regions/ithaca/ship-model.ts`). The storm
  ship, sea and rain (`src/campaign/prologue/storm.ts`).
- **Weapons.** The xiphos, aspis, the scouts' kopides and the Warden's blade and
  shield are modelled in code (`src/campaign/actors.ts`, the Armoury).
- **Films and interface.** The opening, awakening, Warden, lotus-clue and
  departure films are camera keys over the live scene (`src/campaign/prologue/films.ts`);
  the HUD, journey map, title cards, end card, lobby and pause menu are HTML/SVG
  in Farshore's liquid glass with [Lucide](https://lucide.dev) icons (ISC).
- **Writing.** Every line of dialogue and every objective is original. Dialogue
  is shown as subtitles; no voice files ship for the campaign.
- **Sound.** The music is Farshore's own score: the stems in
  `public/audio/farshore/score` rendered for the arcade (MuseScore General
  soundfont, see `LICENSE-MuseScore_General.md` there), recombined per story state
  (`src/campaign/audio.ts`). The effects are the project's existing SFX plus a few
  synthesised at runtime (blade swish, bronze on bronze, shield thud, rain). No new
  audio files.

## The voyage between islands (M4.5, built 2026-12-19)

`public/assets/voyage/voyage-manifest.json` lists the source page, licence, modifications, size and SHA-256 of each of the 36 files (3.93 MiB). `scripts/build-voyage-assets.mjs` rebuilds them from Poly Haven's CC0 assets, and `tests/voyage-m45.test.mjs` verifies their size and hash. The game loads the assets locally at runtime.

| Source | Licence | What the voyage uses |
|---|---|---|
| [Poly Haven](https://polyhaven.com) textures (1K, resized to 512 px WebP): `lichen_rock`, `cliff_side`, `rocks_ground_06`, `seaworn_sandstone_brick`, `leafy_grass`, `coast_sand_01` | [CC0 1.0](https://polyhaven.com/license) | Island surfaces use triplanar albedo with roughness in alpha, an OpenGL normal map and a 64 × 64 terrain height tile. |
| Poly Haven textures: `wood_planks`, `weathered_brown_planks`, `rough_wood` (1024 px WebP), `rust_coarse_01`, `hessian_380` (512 px) | CC0 1.0 | The Farshore's deck, hull, timber, iron and cargo canvas, and the Driftwreck's wrecks and rafts, use albedo, OpenGL normal with displacement in alpha, and AO/roughness/metal maps. The timber set's relief is also the fine grain over every plank. |
| Poly Haven models: `wine_barrel_01`, `wooden_crate_01`, `wooden_bucket_01`, `modular_wooden_pier` | CC0 1.0 | `voyage-props.glb` (734 KiB): cargo lashed on deck and Saltspire's docks, each simplified to its triangle budget (500–6,000) with 512 px WebP textures. |
| Poly Haven models: `rock_face_01`, `rock_face_02`, `mountainside`, `coastal_cliff_02`, `rock_moss_set_01`, `namaqualand_cliff_01` | CC0 1.0 | The geometry-only rock packs use the islands' triplanar textures. Balanced uses lighter meshes for the same six rock groups. |

Everything else in the voyage is made in code (project original): the ship, sail, lanterns, Wayglass, sea, sky, Veil, weather and the islands' shapes. Kael and the crew are the game's own characters (`public/assets/characters/`, listed above), except on the Gale Reaches crossing:

### The crossing's cast (Gale Reaches)

`public/assets/characters/cast/cast-manifest.json` lists the size, SHA-256, licence and source of each file. Built by `scripts/cast` (see [CAST.md](CAST.md)).

| Source | Licence | What the cast uses |
|---|---|---|
| [MakeHuman](http://www.makehumancommunity.org) system assets pack | CC0 1.0 | The eyes and their irises, eyelashes and eyebrows. |
| MakeHuman base mesh and targets, as shipped with MPFB 2 | CC0 1.0 | The bodies and faces, shaped by target weights. |
| MPFB 2.0.18 (the Blender add-on) | GPL 3.0 | A build tool only: none of its code ships with the game. |

The skin and brow colouring, hair, beards, costumes, costume textures and the rig's fitting to the game's skeleton are made by the project's scripts.
