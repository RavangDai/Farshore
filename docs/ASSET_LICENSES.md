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
| Modular Character Outfits – Fantasy | <https://quaternius.com/packs/modularcharacteroutfitsfantasy.html> | <https://quaternius.itch.io/modular-character-outfits-fantasy> | Ranger (Odysseus, Warden) and Peasant (sailor) outfits |

All four share one humanoid skeleton, so every clip plays on every character.

## Changes made

`scripts/build-character-assets.mjs` records the changes for each file in the manifest. In summary:

- **Odysseus.** Ranger outfit without its hood, in the pack's linen-and-gold colour variant, with its olive trims shifted to bronze. Head, eyes and brows come from the Superhero base (body triangles removed), with parted hair and a beard in dark brown. The red cape is drawn in code (`src/engine/animation/three/cape.ts`), not taken from a pack.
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
2. `node scripts/build-character-assets.mjs` writes the seven GLBs and the manifest.
3. `npm test` checks the result (`tests/character-assets.test.mjs`).

The build-time tools are `@gltf-transform/core`, `@gltf-transform/extensions`,
`@gltf-transform/functions`, `meshoptimizer` and `sharp` (for the WebP textures).
All are dev dependencies only. The game
loads the files with three.js's own `GLTFLoader` and `MeshoptDecoder`, and adds no
runtime dependency.
