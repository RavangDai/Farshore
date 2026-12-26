# FARSHORE art credits

Some entries below name the characters and places of the game's earlier Odyssey-based story (Odysseus, Polyphemus, Scylla and others); those images now stand for FARSHORE's own characters, as `src/lib/lore/names.ts` names them.

## Illustrated arcade edition

The 2026 illustrated FARSHORE assets are original images generated with the built-in Image Generation tool using the user-provided FARSHORE UI concept as a style reference. `public/art/farshore/` contains the moonlit sea backdrop, eight-trial/four-character atlas, and transparent Odysseus/ship sprites. Saved paths and the production prompt set are documented in [FARSHORE-VISUAL-DESIGN.md](FARSHORE-VISUAL-DESIGN.md). The reference screenshot is not used as the interface.

## Painted environments and the sea chart (M3 Priority 1, 2026-12-18)

The ten environment paintings in `docs/Farshore-Cinematic-Assets/environments/` (the title sea, the eight trial places and the Hushbloom close-up) and the Chart of the Sundered Sea (`docs/Farshore-Cinematic-Assets/map/voyage-map.png`) are original images. The project owner generated them with OpenAI image generation (ChatGPT) from the briefs in [M3-ART-REQUEST.md](M3-ART-REQUEST.md) §1–3. On 2026-12-18 they replaced the earlier Greek-themed paintings at the same paths.

Each source PNG is the generator's file, byte for byte, with its C2PA Content Credentials manifest: OpenAI, `gpt-image`, digital source type `trainedAlgorithmicMedia`.

The game loads only WebP copies:
- `scripts/build-cinematic-assets.mjs` makes the menu plates, the cards and the chart;
- the environment step of `scripts/build-gameplay-assets.py` makes the trial backdrops.

Re-encoding drops the C2PA data, so the PNGs are the provenance record. The glows, particles and glints drawn over each painting are code, anchored to it in `src/lib/cinema/art.ts`.

## Trial sprites, atlas A (M3, 2026-12-18)

Nine trial sprites are original images the project owner generated with OpenAI image generation (ChatGPT) from the briefs in [M3-ART-REQUEST.md](M3-ART-REQUEST.md) §4, one painting per sprite:
- Kael standing, running and leaping;
- the dreambloom and the Farshore under sail;
- Gorrath, his boulder, the Veilkeeper lantern brazier and the Wayglass.

The paintings are in `art-src/m3/sprites/`, each the generator's file byte for byte, 1254 × 1254 RGBA, with its C2PA Content Credentials manifest (OpenAI, `gpt-image`, `trainedAlgorithmicMedia`). The delivery note is beside them.

`scripts/build-sprite-atlas.mjs` assembles them into atlas A (`public/art/cinematic/GAMEPLAY/art.png`) and cuts it into the WebPs the game loads (`public/assets/farshore/`):
- it clears faint specks and the generator's red and yellow halo;
- it scales every subject to the same cell;
- it draws Kael's three poses at one scale.

## Trial sprites, atlas B, and Kael's sheets (M3, 2026-12-18)

Eleven more trial sprites, from the same owner, generator and briefs (§4 B), one painting per sprite:
- Vessaline's crucible and the potion flask;
- the Wayharp and a Hollow Choir wraith;
- Vhorrak's tendril head and the Gullet whirlpool;
- the salvage bundle, the raft and the Veilstorm bolt;
- Kael's bow and a ring target.

Two character references came with them in `art-src/m3/sheets/`:
- `sheet-kael-back-run.png` (1254 × 1254), Kael running seen from behind;
- `portrait-kael.png` (1086 × 1448, opaque), his head and shoulders.

Every file keeps its C2PA manifest (OpenAI, `gpt-image`), byte for byte. The atlas B delivery note is `art-src/m3/M3-ATLAS-B-README.md`.

`scripts/build-sprite-atlas.mjs` builds them as it does atlas A:
- it writes atlas B (`public/art/cinematic/GAMEPLAY/art 2.png`), replacing the 2026-11 sheet;
- it cuts the eleven WebPs;
- it takes the Wayharp's painted strings off the sprite, because the game draws them;
- it cuts the HUD medallion `public/art/farshore/portrait-kael.webp` from the portrait.

Vessaline's crucible and the potion flask were drawn for the potion duel, which the stealth trial replaced on 2026-12-25. The files are kept.

Kael's 3D model and the Gullet Strait's repaint both use these sheets and `kael-stand.png`, `kael-run.png` and `farshore-side.png` as references (see the sections below).

The originals are never rewritten. The points the renderers hang light and props on (Gorrath's raised palm and glow-worms, the brazier flame, the prow lantern, the bloom's throat, the compass pivot) are measured on the built sprites in `SPRITE_POINTS` (`src/lib/assets/manifest.ts`).

## 3D characters and motion (2026-12-09)

The rigged hero, sailor and warden in the 3D trials, and their animation, are built from Quaternius' CC0 packs (Universal Animation Library 1 and 2, Universal Base Characters, Modular Character Outfits – Fantasy). Sources, changes, sizes and checksums are listed in [ASSET_LICENSES.md](ASSET_LICENSES.md) and `public/assets/asset-manifest.json`. The Warden's lotus staff is drawn in code.

Since 2026-12-18 the hero is Kael, built by `scripts/build-kael.mjs` from CC0 Quaternius parts. The M3 sheets above are his reference. His coat skirt, collar, harness, Wayglass, buckler, sword, rope wraps and all their textures are generated in code (`scripts/kael/`). The red cape drawn in code before is gone.

## Island of Aeolus (2026-12-01)

`public/assets/aeolus/` is cut from the five user-supplied images in `docs/` ("Aeolus Wind Gauntlet: Aegean Run" gameplay reference, the coastline/islet/harbour sheet, the ship/buoy/Aeolus sheet, the sailing sprite atlas and the painterly water texture) by `scripts/build-aeolus-assets.py`: the sea made seamless, four coast pieces with their matting haze cleared and their painted sea kept as translucent shallows, and the ship, buoy and Aeolus with their alpha. The wind ribbons are drawn in code, not taken from the atlas. The gameplay reference itself is not shown in play.

## Voyage map


Original generated game assets, made for this project with OpenAI image generation:

- `public/art/title.png`: Mediterranean sea, Greek ship, and distant Ithaca at dusk.
- `public/art/locations.png`: 3 × 2 scenery atlas. Row 1: Cyclops cave, Aeolus' island, Circe's palace. Row 2: Underworld, dangerous straits, Ithaca garden. Scenery is reused for related episodes.
- `public/art/portraits.png`: 5 × 4 character atlas with transparent background, in the row-major order in `src/lib/story/cast.ts`. Each is an original stylized mythological interpretation. No actor or film images were used.

The atlas is rendered with percentage background positions, avoiding a separate image dependency for every character. Idle motion, entrances, title drift, and text reveal are CSS/React animations. These are not full walking or combat sprite sheets.

Water currents, shore foam, reflections, and the captain's brows, blink, and speaking mouth are original SVG/CSS overlays on the existing artwork. Character reactions are authored from the encounter and decision, rather than acoustic emotion detection or phoneme-level lip sync.

Three pixel typefaces are bundled under the SIL Open Font License (see `public/fonts/OFL.txt`): Press Start 2P by CodeMan38 (https://github.com/google/fonts/tree/main/ofl/pressstart2p) for the logo, numerals and countdowns; Pixelify Sans by Stefie Justprince (https://github.com/google/fonts/tree/main/ofl/pixelifysans) for everything players read; and VT323 by Peter Hull (https://github.com/google/fonts/tree/main/ofl/vt323) for AI data and map numerals.

The pixel art in `public/art/farshore/px/` is derived from the painted FARSHORE art in the same folder by `scripts/pixelate-art.mjs`: each tile is downscaled, mapped to one shared 64-colour palette (k-means in OKLab, seeded with the interface colours) with ordered Bayer dithering, and sprites get a one-pixel ink outline. The portrait sheet combines painted faces with the earlier portraits in `public/art/portraits.png`, redrawn in the same palette. Menus, cinematics and overlays use the pixel sheets; gameplay canvases keep the painted originals.

The original version used a moonlit image from the supplied presentation. The laptop edition uses the new pixel assets listed above.

## The voyage between islands (real time)

The crossing (`src/engine/voyage/`, `src/engine/ships/`) is made in code at run time, with a small set of CC0 files for its surfaces and rocks:

- **Made in code (project original):** the Farshore (`src/engine/ships/farshore-ship.ts`: planked hull, raised stern and foredeck, ribs, rails, mast and yard, rigging, sixteen oars, lanterns, the stone ring and the Veilstones, the marks of each island), its sail cloth and Kael's compass-rose and curling-wave emblem (`sail-cloth.ts`), the weathering on its wood and paint (`ship-materials.ts`), the Wayglass, the sea (`ocean/`: Gerstner waves, foam, spray, wake), the sky, clouds, moon, stars, the Veil, rain and lightning (`sky.ts`, `voyage-scene.ts`), and the eight islands' shapes, ruins, crystals, lights and creatures (`islands/`).
- **Poly Haven, CC0 1.0** (`public/assets/voyage/`, built by `scripts/build-voyage-assets.mjs`, listed with sizes and SHA-256 in `voyage-manifest.json`, 36 files, 3.93 MiB): eleven texture sets as WebP, the ship's three woods at 1024 px and the rest at 512 px (lichen_rock, cliff_side, rocks_ground_06, seaworn_sandstone_brick, leafy_grass, coast_sand_01, wood_planks, weathered_brown_planks, rough_wood, rust_coarse_01, hessian_380); cargo models (wine_barrel_01, wooden_crate_01, wooden_bucket_01, modular_wooden_pier) simplified into `voyage-props.glb`; rock scans (rock_face_01, rock_face_02, mountainside, coastal_cliff_02, rock_moss_set_01, namaqualand_cliff_01) simplified, geometry only, into `voyage-rocks.glb`. No attribution is required; it is given here anyway.
- **Kael and the crew** are the game's own characters (`public/assets/characters/`, credited above under the motion engine and the M3 art), posed on deck by two-bone IK in `src/engine/voyage/crew.ts`.

The island designs follow the environment paintings in `docs/Farshore-Cinematic-Assets/environments/`. They use round Veilkeeper arches and towers, with no classical columns, temples or other Greek motifs (see [BRANDING-AUDIT.md](BRANDING-AUDIT.md)).

## Arcade scenes

The October 8 arcade revision drew its encounters as original code-native SVG scenes: Polyphemus and his throwing arm, projectile arcs, a detailed galley and rowing crew, Sirens and song waves, and an Ithaca hall with twelve axes, a bow, sight, and flying arrows. No raster assets or third-party sprites were downloaded for them. They were retired on October 28, 2026, once every encounter had moved to the current stage renderers.

## Detailed encounter items

The October 19 encounter detail pass adds the original transparent sprite atlas `public/art/farshore/trial-items-v2.png`, produced with the built-in Image Generation tool. Its full prompt, contents, and engine integration are recorded in [FARSHORE-DETAIL-PASS.md](FARSHORE-DETAIL-PASS.md).

## Music and sound

The menus' music and ambience loops and the sampled interface and stinger effects come from the FARSHORE audio asset pack (`docs/ai-eval/Farshore-Audio-Assets`): original procedural starters made by its `tools/generate_starter.py`, with no commercial samples. They are mastered for the game (loudness, loop seams, fades) by `scripts/audio/master_audio.py`; `public/audio/farshore/generation-status.json` records each file's origin. The pack's voice lines were rendered again with Kokoro-82M (below) in place of its Flite starters. The four original procedural voyage themes in `src/lib/audio/voyage-audio.ts` still score the earlier modes.

Every gameplay sound effect and the ambience beds under the loops are original and rendered in code (`src/lib/audio/sounds.ts`), from physical models rather than recordings: plucked strings built from their partials for the lyre, struck bronze, stone, wood and glass bodies, glottal-pulse throats for Polyphemus, a sung vowel ensemble for the Sirens, scattered grains for gravel, rain and fire, and shaped noise for wind, surf and thunder. Reverbs are generated impulse responses. During development an AudioSet classifier (Xenova/ast-finetuned-audioset-10-10-0.4593) was used only as a listening check, to confirm that each sound is heard as what it represents; it is not part of the game.

## Voices

The recorded voice lines in `public/audio/farshore/voice` and `public/audio/farshore/tutorial` were rendered offline with the speech model [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad (Apache-2.0), using kokoro-js and Transformers.js (Apache-2.0) and eSpeak NG (GPL-3.0) for phonemes. They are AI-generated audio. The game ships only the rendered files: it runs no speech model, and none of those tools is a dependency of the game (removed 2026-12-17). The lines that name the new world's people and places were rendered again on 2026-12-17 with `scripts/audio/render-*.mjs`, which use the tools from a folder outside the project. [AUDIO-DESIGN.md](AUDIO-DESIGN.md#voice-lines) explains how, and how a human recording can replace any line.

Several of the painted images listed on this page were made with image generation tools, as each entry says. A store page that asks about AI-generated content should declare both.

## Gameplay sprites and the Lotus-Eaters ruin

There are 24 trial sprites in `public/assets/farshore/` (characters, enemies, objects, effects):
- Nine come from the M3 atlas A above.
- Eleven come from the M3 atlas B above.
- One, the shield, keeps its cut from the 2026-11 atlas B, which is in git history before the M3 art. It is never shown.
- Three (sailor, maze wall, wind bag) were cut from the first, the 2026-11 atlas A, which is in git history before the M3 art. They were not repainted and are not shown in a trial; only the Hushbloom's no-WebGL board still draws the sailor.

The loading-film plates are the owner's eight gameplay paintings in the same folder.

The Lotus-Eaters' illustrated cast and props (the Lotus Warden, the hero with his shield, the two bound sailors, the olive tree, the rowboat, the laurel relic, the lotus bloom and the torch stand) were cut by the same script, with OpenCV GrabCut, from the target reference image supplied by the project owner (`public/e6a230f9-31d4-4649-9d7f-e02557ea7030.png`); `public/assets/farshore/sprites.json` records each one's crop box. Since 2026-12-18 the game no longer loads the hero (Kael's M3 run sprite stands in until his 3D model loads) or the laurel relic (a code-drawn Wayglass charm). The letter on the rowboat's sail is painted over in code with a compass rose (`farshoreRowboat` in `src/lib/render/farshore-ornament.ts`).

Scylla & Charybdis is built from layers cut from its own target reference, supplied by the project owner (`public/Odysseus shields against Scylla.png`), by `scripts/scylla_cutouts.py` (called from the same build script). The layers are the angled hull, the sail, the pennant, the six heads (each cut at the jaw) and the rocks at the cliff foot. The painted oars were removed from the hull with OpenCV inpainting so the scene can draw oars that row. Since 2026-12-18:
- the reference's hero is painted out of the hull: the sky above the far rail is cleared, and the deck and rail below it are rebuilt from a strip of the painting's own planking;
- the eye on the bow is filled from the bow's red planking and covered by a code-drawn brass compass rose;
- the sail layer is repainted from the M3 `farshore-side.png` (Kael's compass rose), warped onto the reference's sail;
- Kael himself is his M3 stand sprite, drawn on the deck by `src/components/play/scenes/strait-scene.tsx`.

`sprites.json` notes both changes (`paintedOut` on the hull, `repaint` on the sail). The sky, sea, whirlpool, crag, necks, wreckage, ship's-wheel ward, bolts and weather are drawn in code: the sea, the whirlpool and the crag in a WebGL shader (`src/lib/render/strait-sea.ts`), the neck skins, wreckage and near crests in `src/lib/render/strait-art.ts`.

Every material in the 3D ruin (`src/lib/render/lotus-world.ts`: limestone paving, masonry, mossy coping, rock, the sea shader, fog, glows and particles) is generated in code at run time, with normal maps derived from the same painted height fields. No third-party textures or models are used.

