# M4.5: the cinematic 3D voyage

The crossing between two islands is a film rendered in real time with Babylon.js 9 on WebGL 2: 18.4 seconds, or 21.6 for the Gale Reaches, which has a script of its own (see [Directed crossings](#directed-crossings)). It replaces the M4 voyage scene. When the 3D film cannot run, the painted film plays instead (see [Fallbacks](#fallbacks)). This note covers how the film is built, what was measured, and what is still open. The working log is `docs/M45-CHECKPOINT.md`. Credits and licences are in `docs/ART-CREDITS.md` and `docs/ASSET_LICENSES.md`. The film's UI and sound are in `docs/UI_DESIGN.md` and `docs/AUDIO-DESIGN.md`.

## The film

`render(t)` draws the frame for film time `t` and holds no other state, so a seek, a skipped frame or a held frame always shows the same picture. The timeline lives in `src/lib/story/voyage.ts`, which has no Babylon dependency, so the tests can check it.

| Time (s) | Shot | What it shows |
| --- | --- | --- |
| 0 – 3 | Establishing | Wide, ahead and to one side: the Farshore under sail, with the island just cleared astern. Caption 0.6 – 2.8 s: its name, "Trial *n* cleared". |
| 3 – 6 | Hull | Low on the water, tracking the hull: oars biting, the wash, spray off the stem. Kael walks forward along the gangway. The narrator's line, 3.05 – 7.45 s. |
| 6 – 9 | Lantern | Close on Kael at the prow lantern. The new Veilstone catches at 6.9 s (ignite) and its light spills on his face. Caption 7.7 – 12.6 s: the eight stones, "Veilstone *k* of 8" and the island's revelation. |
| 9 – 12 | Wayglass | Over his shoulder onto the Wayglass. The needle swings from the island astern to the one ahead (9.9 – 11.5 s). |
| 12 – 18.4 | Reveal | The camera rises off the deck to the island ahead under its own sky. Its title comes up at 15.2 s, with "Trial *n* of 8" and the kind of trial, then the picture fades to the briefing (17.7 – 18.4 s). |

Each route is mirrored (`voyageRoute(to).side`) so the sail always faces the establishing camera, and each route has its own camera variant. Skipping works with Enter, Space, Escape, a controller's A, B or Start, or the small Skip button.

## The words

One thing is said at a time, in the lower third, in three voices borrowed from charts: islands in Cinzel, the story (the narrator's line and what each Veilstone reveals) in Cormorant Garamond italic, plain facts in Inter. `src/components/menu/voyage-film.tsx` draws them and `src/styles/farshore-mythic.css` styles them.

- **Only the island ahead is a title.** It is written large on the open water below the island, and light crosses its letters once. The island astern is a smaller line that says it is cleared; it used to open the film as a title of the same size.
- **The stones.** The revelation carries the prow lantern's ring laid flat: eight stones, the ones won in their own colours (`STONE_COLOURS`), the newest catching as its story comes up.
- **On the film's clock.** `wordsLight` and `wordsReach` (`voyage.ts`) give the words' brightness and how much is uncovered at film time `t`; the screen sets them as `--light` and `--reach`. Nothing is a CSS animation, so a held or hidden film holds its words, and the last title stays for the film's own fade.
- **Time to read.** No line runs faster than 21 characters a second, on any route; a test checks it. The narrator's lines ran at 24 – 33 before, so the windows were lengthened and the lines for the Gullet Strait and Saltspire shortened. A still (reduced motion) holds for 4.3 s.
- **Reading over any sky.** The words bring a soft shade of their own that comes and goes with them, so the picture is clean when nobody speaks. High contrast makes it near solid and the type white.

## Directed crossings

A crossing can be written as data and played by the director (`src/lib/story/director.ts`): its shots and camera splines, a clock that maps film time to the deck script's time (so the stone catches and the title falls on their shots), keyframed performance tracks, captions, the still frames for reduced motion, and its own sounds. Everything is a pure function of film time, so a seek, a held frame and the pre-roll draw what the film draws, and skipping leaves nothing to clean up. A route without a script keeps the shots above. So far only the Gale Reaches has one (`src/lib/story/gale-crossing.ts`); add a crossing by writing its script and naming it in `SCRIPTS` in `voyage.ts`.

| Time (s) | Shot | What it shows |
| --- | --- | --- |
| 0 – 4 | departure | Wide: the ship under her navy sail, the island just cleared falling astern. |
| 4 – 5.6 | oars | Down the deck: the rowers' faces as they pull. |
| 5.6 – 6.8 | halyard | The rope handler hauls as a gust takes the sail. |
| 6.8 – 7.8 | helm | The helmsman at the steering oar, the navigator beside with the astrolabe. |
| 7.8 – 9 | lookout | The lookout rises off the rail, points to the beacons and calls them. |
| 9 – 12.6 | medallion | Close on Kael: he takes the compass at his chest, the Veilstone catches, and he looks up. |
| 12.6 – 15 | sea | Over his shoulder: she drops, a sea breaks over the stem, and he grips the rail. |
| 15 – 21.6 | reveal | The camera leaves his shoulder and rises over the bow to the Gale Reaches; its title at 17.2 s, then the fade to the briefing. |

Scripted tracks drive Kael (looks, medallion, grip, brace, a smile), the lookout's point, the gust in the sail, the bow's dip, camera shake, and the shot's lighting (fill, rim and exposure). Each shot can hang its own crew fill light, and the reveal hides the forestay so no line crosses the island. `tests/director.test.mjs` checks the script's ordering, clock, beats, tracks, camera continuity and pre-roll coverage.

## Where the code is

| File | What it does |
| --- | --- |
| `src/engine/voyage/voyage-scene.ts` | The scene. Builds everything, waits until all of it has loaded and compiled (`ready`), then draws frames. It also owns lights, shadows, post-processing, the weather, lightning and the camera. |
| `src/lib/story/voyage.ts` | The shot list, beats, camera per shot, captions, cues, and the seven route weathers (`VOYAGE_WEATHER`, `routeWeather`). Pure. |
| `src/lib/story/voyage-deck.ts` | The deck script: Kael's walk with distance-timed feet, the stroke, oar poses, rower seats and lean. Pure. |
| `src/lib/story/director.ts`, `gale-crossing.ts` | The crossing director and the Gale Reaches' script (see [Directed crossings](#directed-crossings)). Pure. |
| `src/lib/story/voyage-quality.ts` | The four tiers and their budgets, the mapping from the game's setting, and the step-down after a slow crossing. Pure. |
| `src/lib/story/voyage-assets.ts` | The files each route loads, and which ground set each island uses. |
| `src/systems/ship/farshore-layout.ts` | The ship's lines as data: deck heights, half-breadths, the stem, the castle, the Veilstone ring and its sockets. |
| `src/engine/ships/farshore-ship.ts` | The Farshore, built in code from those lines: hull, decks, rig, oars, lanterns, the stone ring, cargo, and each island's marks. |
| `src/engine/ships/ship-materials.ts` | The ship's PBR materials and the wear plugin (paint chips, salt, algae, wet deck). |
| `src/engine/ships/sail-cloth.ts` | The sail: a cloth grid whose shape is a pure function of time and wind, its bolt ropes and reef ties, and the cloth material the pennant shares. |
| `src/engine/ships/sail-paint.ts` | The faces of the sail and the pennant, painted pixel by pixel as a colour and a relief together. |
| `src/engine/ships/pennant.ts`, `pennant-shape.ts` | The masthead pennant, and its shape as a pure function of time and wind. |
| `src/engine/ships/cordage.ts` | The lay of the ropes and the weave of the cloth, as pixels. Pure. |
| `src/engine/voyage/flotsam.ts`, `crossing-dressing.ts` | The Driftwreck's wrecks, broken planks and lashed log rafts, and where they float. |
| `src/lib/story/voyage-motion.ts` | The camera's feel, and the gusts: when each strikes (`gustAt`) and where it is on the water (`gustPatches`). Pure. |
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
  - The wear plugin (`FS_WEAR`) works in the ship's own frame, so the waterline stays on the hull as she rolls. It lays the grain of a single timber over every plank, shades the lap under each strake, sets a row of rivets with their rust along it, and takes the paint off along the grain where the wood stands proud.
  - Its noise is one lookup in a 256 px texture (`wearNoise`), not arithmetic. Written out in the shader, the two dozen it asks for took the driver 2.4 – 2.8 s to compile for each of seven wood materials, and Cinematic took 5 s longer to load.
  - The ropes are three laid strands (`cordage.ts`) wound along every rope's length.
  - Balanced and higher track the edges of strakes, boxes and grids in metres. The wear shader chips paint at exposed edges, polishes iron and darkens the ambient light at deck edges and under the rails. High and Cinematic use Poly Haven height maps for parallax occlusion on wood, iron and canvas fittings.
- **Sail.**
  - Deep navy canvas (indigo `#22344D`, lit with little translucency so it stays dark under the sky) with cream borders `#E2D3AE`, sewn in vertical cloths, carrying Kael's compass rose in a ring with a wave curling over its lower right.
  - The head is tied to the yard and the clews are held by the sheets. The cloth bellies with the wind and flutters along the leech and foot.
  - Its face is worked out per pixel as colour and height together: seams with their stitches and puckers, gathers under the robands, strain lines out of the clews, dye faded in strokes, grime, a tide line, and an emblem whose paint has cracked along the creases.
  - A gust drives a wave of pressure across the cloth, stretches the sheets, flicks the reef ties and swings the prow lantern.
  - Cloth lit from behind takes no shadow from its own far side (`ClothLightPlugin`): a millimetre away, the shadow map cannot tell the two apart and blotted it black.
  - Balanced and higher cut out the frayed leeches and foot and fly a swallow-tail pennant from the masthead. The same alpha masks shape the silhouettes in the sun's shadow map.
  - The pennant flies out over her lee side and a little aft, not along the sail: her own way draws the wind ahead at the masthead. The establishing shots look from straight downwind of the sail, where a flag flying with it shows only its end. `tests/voyage-motion.test.mjs` holds at least half its length across the picture on every route.
  - **UV orientation (spec §13):** u runs from the starboard edge to the port edge and v from head to foot, so the emblem reads true from ahead, where the establishing shots look from. From astern, lit through, it reads mirrored, as real canvas would. This was checked in the final captures from both sides (`final/x6-sail-front-cyclops.png`, `final/06-sail-cyclops.png`).

## Sea

- **Waves.** One Gerstner table (`gerstner.ts`) drives both the vertex shader and the buoyancy. `floatShip` samples twelve points under the hull for heave, pitch and roll, so the ship rides the waves the water draws. Storms raise the sea state, and mirrored routes mirror it.
- **Grid.** A radial grid follows the camera. Its rings widen toward the horizon, and the last ring lands exactly at 5,200 m on every tier (the ring spacing is found by bisection).
- **Surface.** Per-pixel wave normals plus three scrolling ripple layers. Balanced and higher also sample the ripple height in the nearest 18 m of the sea grid. These centimetre-scale ripples sit on top of the Gerstner waves that drive buoyancy. Cinematic adds a half-resolution planar reflection of the ship and islands.
- **Foam and wake.**
  - Foam forms on pinching crests, as whitecaps with the storm, in the hull's wash, in a Kelvin wake astern, in rings where the oars bite, and as surf at the shore.
  - The sea is cut away inside the waterline, so it never shows through the deck.
- **The Gale's sea.** The crossing to the Gale Reaches runs its own wind sea (`GALE_WAVES`, steeper and more broken than the shared table), with the ship's bow and stern waves, clumped foam from a painted spume texture, and the authored coast's signed-distance field so surf follows the rock (`ocean/surf.ts`): spray bursts off the faces that look toward her. The buoyancy reads the same waves.
- **Gusts.** A gust is one event that everything reads (`GUST` in `voyage-motion.ts`): a dark, ruffled patch (cat's paw) runs downwind over the sea and reaches her as the sail, the pennant, the sheets, the lantern and her heel answer it. Up to five patches are on the water at once. Threads of vapour (wisps) are drawn along the wind above 0.45; one that blows at the lens is faded out, as it would arc up the sky like a smear on the glass.
- **Light on the water.** The ship's shadow falls on the sea from Balanced up. The sea reads one tap of the shadow map at every tier (its waves break the edge up), and her shade darkens the water's own colour as well as the sun on it. Reflected rays that dip below the horizon are turned back up, so a wave's face mirrors the sky and not the probe's dark floor. The probe's cube is stored upside down (`INVERTCUBICMAP`), so there up is −y.
- **Spray and air.** Oar splashes at the catch, drips as the blades leave, and bow spray, drawn as fine streaks and soft mist (a two-sprite texture) rather than round puffs. Balanced and higher add wind streaks, spindrift, mist, Veilstone sparks and motes, rain rings on the sea, and splashes on the deck. Their trajectories and the pennant shape are functions of film time, so they can be sought directly.

## Kael and the crew

- **Kael** is the game's rigged character: indigo knee-length sea-coat with spring-driven tails, X-harness, brass Wayglass, buckler, curved sword, sea boots. The deck script moves him in four ways:
  - He walks forward from the mast to the prow on distance-timed feet, below 1.7 m/s, and never steps back.
  - His head turns to the island astern and then to the stones.
  - His right hand reaches the lantern's stone ring and his left holds the Wayglass, both by two-bone IK.
  - His coat tails move on springs in the wind across the deck.
- **Kael in other scenes (spec §13).** Verified in the browser with the same look in the Prologue (`/journey`), on the open-world shore and in the harbor. Captures are in `.tmp/m45-review/kael-scenes*/`.
- **Crew.**
  - Sixteen rowers face aft on the benches, with their hands on the oar handles by IK and leaning with the stroke.
  - Each side shares two poses across its eight instanced bodies.
  - A helmsman stands on the castle and a hand at the mast hauls the halyard.
- **The cast (Gale Reaches).** That crossing carries its own people, built by `scripts/cast` (see [CAST.md](CAST.md)): Kael in a close-up variant, four rowers of different builds, and a helmsman, rope handler, navigator, lookout and cook at their own work, with blinking eyes and face morphs.

## Islands

Each island is built in code from a terrain shape and dressed with CC0 rock scans, triplanar ground textures, glow sprites and set pieces. All eight are distinct and follow the paintings in `docs/Farshore-Cinematic-Assets/environments`. None has a temple. The exception to "no columns or ruins" is the Gale Reaches, whose art direction (the Crossings 2.0 reference) asks for ancient beacon towers: its headland carries colonnaded beacons and a ruined aqueduct.

| Trial | Island | Builder | What it looks like |
| --- | --- | --- | --- |
| 1 | The Hushbloom Garden (Isle of Somnar) | `hushbloom` | Terraced garden isle: three arcaded terraces climb the front slope, with blossom spilling down the piers, lanterns between the arches and a curving stair up from the shore gate. |
| 2 | The Deepshepherd's Hollow (Isle of Grael) | `hollow` | Basalt crag split by a wide inlet. The rounded cave mouth is ringed with rim rocks, and a tunnel is carved through to a lit forge at its end. |
| 3 | The Gale Reaches | `gale` | An authored coast (`scripts/build-gale-kit.py`): dark layered limestone cliffs with turf ledges, sea stacks and talus; three ancient beacons with colonnades, fire bowls and drifting smoke; a ruined aqueduct on the upland; stone channel beacons marking the safe approach; surf on the facing rock; the Sky-Ray overhead. The storm sky breaks open over it, with light shafts. |
| 4 | The Glass Conservatory (Isle of Vitrine) | `conservatory` | A glass barrel-vaulted hall on iron ribs, with a square glass tower at the crossing. Violet light glows inside and crystals stand at the door and round the plateau. |
| 5 | The Choir Narrows | `narrows` | Sheer gorge walls split into buttresses either side of the narrows. The Choir's tall hooded figures stand on the rocks at the mouth, faces lit pale. |
| 6 | The Gullet Strait | `gullet` | A crag with a tower and a stair down the cliff, tendril necks curling over the water each with a violet lure, and a whirlpool before it. |
| 7 | The Driftwreck Crossing (The Still Isle) | `driftwreck` | Two low islets joined by an arched causeway broken in two places, a storm lantern tower, wrecks in the shallows, and the pilings of an old pier. |
| 8 | The Hall of Twelve Rings (Saltspire) | `saltspire` | A salt spire rising from a plateau. In front stands the hall: an arcade of twelve bays open to the sea under a slate roof, with a ring standing in each bay. |

The coast fades surface noise and texture displacement to zero, so the land meets the sea without a step. Terrain shapes can carve (`carve(x, z)`), and the Hollow uses that to cut its tunnel and approach. Balanced and higher bake small height-map offsets and horizon occlusion into the island meshes. Grass and fern cards sway over eligible slopes and cast cutout shadows in the High and Cinematic cascades.

Glows sit on anchors inside each island (`GlowKit.place`): a billboarded sprite takes its parent's position and scale but not its rotation, so a glow parented straight to a turned island landed somewhere else.

## Weather

A crossing sails under the sky of the island it leaves (`routeWeather`), so the seven crossings get seven different skies in story order. Saltspire's cold clear dawn is the eighth island's own sky and is never a crossing sky.

On Balanced and higher, a procedural cloud deck drifts with the wind, lights up around the sun and flashes from within during lightning. Lightning forks beneath the cloud base. High and Cinematic clouds cast moving shadows that dim direct sunlight. Each shot adds small handheld motion, bow-impact shake from the pitch rate, and a rumble after thunder. All three are timed to the scene.

| Crossing to | Sky |
| --- | --- |
| Deepshepherd's Hollow | Violet dusk |
| Gale Reaches | Storm cloud broken by a bright gap over the island, grey drizzle |
| Glass Conservatory | Clear windy daylight |
| Choir Narrows | Crimson sunset |
| Gullet Strait | Moonlit mist |
| Driftwreck Crossing | Moonlight through broken cloud, mist |
| Saltspire | Green-white supernatural storm |

- **Key and fill.** Each sky has a strong warm or cold key and a cooler, weaker fill, so there is a lit side and a shaded side on everything. Before, the fill nearly matched the sun and the ship had no form.
- **The sun and moon.** The disc is drawn in the sky's own shader, behind the clouds, with a halo; `sunThrough` works out how much of it the clouds leave and dims the light shafts to match. The shafts' own disc writes colour only in their pass.

## Quality tiers

| Tier | DPR cap × render scale | Sea grid | Islands | Shadows | Post | Rowers a side | Coat springs | Rain / spray | Probe |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LOW | 1 | 96 × 72 | about half the rocks and dressing | none | none | 8 | off | 700 / 120 | 64 |
| MEDIUM | 1 × 0.90 | 160 × 100 | simplified scans, full dressing | 1024 PCF | bloom, FXAA | 8 | on | 1400 / 260 | 128 |
| HIGH | 1.25 | 224 × 128 | all | 2 × 1536 PCF | bloom, MSAA 4× | 8 | on | 2200 / 400 | 256 |
| CINEMATIC | 1.5 × 0.85 | 256 × 144 | all | 3 × 1536 PCSS | bloom, MSAA 2×, depth of field, SSAO | 8 | on | 2800 / 520 | 256 |

- **The Gale Reaches' own budget.** LOW and MEDIUM seat the far rowers (`*-far.glb`: under half the triangles, no morphs or lashes). LOW also seats the four hands its shots show (helmsman, rope handler, navigator, lookout) in far detail, with more cloth kept than the rowers', and darkens the headland to the textured rock's colour. The crew's hair, trim and fittings cast no shadow and their hair stays out of the occlusion buffer. Its budget also throws more spray (MEDIUM 420, HIGH 700, CINEMATIC 900).
- **Which tier plays.** The game's Cinematic setting plays CINEMATIC, and Balanced plays MEDIUM. Lite shows the painted film. With reduced motion (the device's setting, unless the player turns the game's Reduced motion off) the crossing is shown as a few composed stills of the same scene, one per caption, faded through black (`voyageTableaux`).
- **Lighting.** Cinematic adds near-field sun bounce from the ship's planking, screen-space ambient occlusion from the geometry buffer, the sea mirror and sun shafts on clear routes. The geometry buffer draws the ship and crew, and the islands enter the far shadow cascade. The sea takes cloud shade and planar reflections. A lens flare is available from Balanced upward when the sun is visible.
- **Balanced performance.** The sea interpolates Gerstner normals from the grid and still shades fine ripples and foam per pixel. The single PCF map covers the ship.
- **Step-down.** LOW, MEDIUM and HIGH step down after a median frame over 20 ms or a 90th percentile over 33 ms. CINEMATIC targets 30 FPS and steps down at 33.4 ms median or 50 ms at the 90th percentile (`noteFrameTimes`). The player's choice sets the ceiling.

## Performance

### Ship, wind and light, 2026-12-24

The build before this work (commit `2be62cf`) and the current one, one pass each: laptop on mains, headless Edge at 1366 × 768, uncapped, development build, audio running. The routes were Hollow, Gale Reaches, Glass Conservatory and Saltspire. Each cell is before → now, as the range over the four.

| Tier | Median frame (ms) | 95th percentile (ms) | GPU median (ms) | Load to first frame (s) |
| --- | --- | --- | --- | --- |
| LOW | 4.5–6.2 → 4.0–6.5 | 7.4–13.0 → 6.4–11.0 | 2.7–4.2 → 2.6–4.2 | 2.1–5.7 → 2.2–5.0 |
| MEDIUM | 7.1–11.8 → 7.5–13.6 | 11.6–17.1 → 10.1–31.8 | 4.8–11.9 → 4.9–14.1 | 2.5–7.2 → 3.1–6.3 |
| HIGH | 12.1–14.8 → 11.9–16.0 | 25.1–32.6 → 22.6–32.9 | 11.2–14.4 → 9.1–15.1 | 4.1–9.7 → 4.6–9.3 |
| CINEMATIC | 21.5–28.5 → 23.1–29.7 | 31.1–45.0 → 31.0–48.7 | 21.1–28.4 → 23.1–29.3 | 6.4–14.0 → 5.6–13.2 |

- **Playback.** No shader program was compiled and no frame stalled over 100 ms on any of the sixteen films.
- **MEDIUM on the Gale Reaches.** The 95th percentile was 17.1 ms before and 30.9 and 31.8 ms now in the runs on mains. Four alternating runs of each build on battery were level (before 31.7–33.1 ms, now 32.4–33.3 ms; medians 14.0–15.0 and 14.3–15.2 ms). That film sits on the edge of a missed refresh, so one pass can fall on either side; the comparison on mains is still to be repeated.
- **Load.** The first version of the new wood took CINEMATIC from about 13 to 19 s. Reading the wear noise from a texture brought that back (see [Ship and sail](#ship-and-sail)).

### The Gale Reaches with the new cast, 2026-12-23

The build before this work (commit `a1e6306`) and the current one, measured back to back and alternating, two passes each, Gale Reaches only: laptop on mains, headless Edge at 1366 × 768, vsync on the 90 Hz display, development build, audio running. Each cell is before → now, over the two passes. The far rowers were re-packed after these runs (about 2 % more triangles at MEDIUM).

| Tier | Median frame (ms) | 95th percentile (ms) | GPU median (ms) | Peak draw calls | Submitted triangles |
| --- | --- | --- | --- | --- | --- |
| MEDIUM | 11.1 → 11.2 | 22.2 → 22.3 | 7.9–8.2 → 10.0 | 204 → 245 | 0.70 → 1.13 M |
| HIGH | 11.1 → 22.1–22.2 | 22.3 → 22.4–33.3 | 8.6–8.8 → 12.7–13.0 | 203 → 256 | 0.84 → 1.64 M |
| CINEMATIC | 22.7–33.2 → 22.6–33.3 | 33.4–33.5 → 44.4–44.5 | 20.9–23.7 → 25.4–26.7 | 649 → 687 | 2.37 → 4.11 M |

- **What costs more.** The new people: more detailed than the old crew, and drawn again for shadows, depth and occlusion. HIGH is only reached by stepping down from CINEMATIC; its 22 ms median on this display is over the 20 ms step-down line, so a machine that steps down to it goes on to MEDIUM (the old build held HIGH). HIGH keeps the full rowers: the far ones show it up close in the oar shot.
- **Found while measuring, and fixed.** The reveal's exposure ramp made every material work out its shader again every frame (6,500–7,200 effect requests a film, 600–900 now). With the rope tubes' per-vertex trigonometry, that had raised MEDIUM's median on battery from 22 to 33 ms. Exposure now steps on cuts (`tests/director.test.mjs` holds it). With two cascades the distant shadow map also redrew everyone aboard; they are left out of it unless the camera stands well off her (about 0.5 M fewer triangles a frame at CINEMATIC).
- **Memory.** JS heap at a film's end, garbage included: 414–477 MB (before: 343–474). Eight crossings in one page, skipped at different points: 45–49 MB after collection (before: 43–45), one live WebGL context, two canvases.
- **Load.** Development build, to the first frame: 11.1–13.3 s at MEDIUM and HIGH (before: 9.8–10.6 s), 17.8–18.0 s at CINEMATIC (before: 14.4–15.8 s). Production build, through Settings' Showcase films: 17.1 s for the first film in a page, 7.6 s after. On battery every tier is slower.

### Graphics upgrade, 2026-12-20

Four complete crossings per tier in headless Edge at 1366 × 768 on Intel Arc integrated graphics (ANGLE Direct3D 11). The development build ran with audio and the harness requested uncapped presentation. The routes were Hollow, Gale Reaches, Gullet Strait and Saltspire.

| Tier | Median frame (ms) | 95th percentile (ms) | Mean FPS | GPU median (ms) | Peak draw calls | Submitted triangles |
| --- | --- | --- | --- | --- | --- | --- |
| MEDIUM | 14.3–17.1 | 29.9–33.5 | 57.5–66.8 | 8.3–9.8 | 143–155 | 459–500 k |
| CINEMATIC | 30.4–36.8 | 48.4–51.4 | 27.4–31.9 | 23.8–27.7 | 497–628 | 2.06–3.13 M |

Balanced's 95th percentile exceeded its 16.7 ms target on all four routes. Cinematic met its 33.3 ms median target on Hollow and exceeded it on the other three. The lighter rock pack and shadow caster list reduced Balanced's draw count by about 30 per frame. Cinematic's first crossing in the page took 16.9 s to show its first frame, and subsequent crossings took 7.4–7.9 s. Balanced took 10.3 s for the first crossing and 5.5 s for later ones.

Across the eight runs there were zero newly compiled shader programs during playback, zero browser warnings and zero stalls over 100 ms. Three geometry effect requests during the Cinematic Saltspire crossing reused cached programs. The per-route data is in `.tmp/voyage-upgrade/perf.json`.

### Baseline before the graphics upgrade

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

- **Ship normal maps were lit from below.** `textureFromBytes` flips its images, so their rows run with v and both `invertNormalMapX` and `invertNormalMapY` are needed. With only x set, every seam and crack caught the light on the wrong side.
- **Invisible spray and sparks.** Both used an unlit StandardMaterial with black emission. White emission linked to the diffuse term keeps the texture and vertex tint and preserves their alpha. The spray faces the current camera immediately after a seek.
- **Every bounce-map draw invalidated shadow shaders.** Babylon's reflective shadow map temporarily disables shadows on its light. Using the voyage sun made the draw recheck every shadowed material each frame. The bounce map now has a dedicated light, and the mirror's stand-in readiness check runs during pre-roll.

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
- **Joined character meshes drew inside out.** `mergeByMaterial` made a new mesh without the side orientation the glTF loader gives its meshes, so wherever parts were joined the back faces showed: the far rowers' eyes stared out of a black face, Ithaca's townsfolk and the open-world hero showed the inside of their coats. The joined mesh now copies the orientation (`shared-skeleton.ts`).
- **Every blink rebuilt the face's shaders.** Babylon re-marks a mesh's materials when a morph weight goes to or from zero, so the cast's blinks asked for hundreds of effects a film. Weights now stay at 0.0001 or more (`express` in `crew.ts`).
- **The first frames stalled on the warm-up.** The pre-roll renders many frames back to back, and the film started while the GPU was still drawing them: a 110 – 230 ms gap in its first 0.15 s. The build now waits on a WebGL fence (`gpuIdle`) before it reports ready.

After these fixes, no shader effect is created and no sound is rendered at any time during playback, on any route or tier tested, and no film has a stall over 100 ms. `tests/voyage-m45.test.mjs` guards each fix, and the foredeck's winding, in source.

## Fallbacks

The scene shows nothing until every file has loaded and every shader has compiled. If anything fails, the screen calls `onFail` and the game plays the painted film instead. Development builds log the reason as `[voyage] could not be built: …`. Failures include no WebGL 2, a missing or blocked file, an error in a frame, or a load that stops advancing: no part of the build finishes for 20 s, or it passes 60 s in all. One failure sends the rest of that session's crossings to the painted film, so a slow build must not count as one. The ship and islands never fall back to placeholder primitives.

This was checked by blocking `/assets/voyage/**` in the browser: 17 requests were aborted and the painted film played. The captures are in `.tmp/m45-review/transition/fallback-*.png`.

## Assets and licences

- **Voyage assets.** 36 files, 3.93 MiB in all, from Poly Haven and hosted locally in `public/assets/voyage/`. [Poly Haven CC0 licence](https://polyhaven.com/license)
  - `voyage-props.glb`: 734 KiB (barrels, crates, buckets).
  - `voyage-rocks.glb`: 212 KiB (rock scans).
  - `voyage-rocks-balanced.glb`: simplified meshes for the same rock groups and placements.
  - 27 WebP texture maps and six 64 × 64 terrain height tiles. The ship normal maps carry height in their alpha channels.
- **Manifest.** `voyage-manifest.json` records the source, licence, size and sha256 of every file. A test checks every byte of each file against it.
- **Characters.** Kael and the crew are the game's own rigged characters and are not counted here.
- **Painted in code.** The sky, the Veil, cloud density, the sail and pennant, the ropes' lay, foliage cards, spray masks, and ripple maps are drawn in code.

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
- **Loading.** The first crossing also fetches the scene code and prepares audio when the result screen has not had time to. The latest development-build timings are in [Performance](#performance). Rendering sounds on the result screen blocks the page for up to about 0.4 s at a time.
- **One machine.** All numbers come from one integrated GPU in headless Edge, and they vary from run to run with the laptop's power state (see [Performance](#performance)). Weaker GPUs, mobile devices, Firefox and Safari were not measured, so the step-down after a slow crossing is the safety net there.
- **Steep views of the sea.** Seen steeply from close above, the ripple normal map reads as a cellular pattern. Only an inspection camera sees the water like that; the film's shots do not.
- **The rowers row nearly in unison.** Each side shares two poses across its instanced bodies, mixed bench by bench, the second trailing the catch a little. Each pose has its own lean, sway and glance; on the Gale Reaches the two are different people.
- **Memory.** The first film leaves about 110 MB of code and module state resident. It stays flat across later films, measured over five crossings in one page, so it is not a leak.
- **Measuring needs a development build.** The measurement script drives the film through development-only hooks.
- **Saltspire's own sky is never seen in a crossing.** No crossing leaves the eighth island, so its cold clear dawn never plays.
- **Sound was not checked by ear in this pass.** The cues' timing, order and gating are unit-tested (`tests/voyage.test.mjs`), and the voyage plays its cues through the game's existing mixer (`docs/AUDIO-DESIGN.md`).
- **Seen outside the voyage, not changed.**
  - The harbor quest list still uses classical names (Thalia, Nestor, Doros).
  - The Prologue's wreck site has a flat grey untextured slab, dark untextured boxes and amphora-like pots.

## Verifying

- `node --experimental-strip-types --test tests/voyage*.test.mjs` covers the timeline, cameras, motion, deck script, waves, grid, islands, tiers, manifest, routes, and frame-cost guards.
- `node scripts/measure-voyage-performance.mjs` measures performance against a running development server. Set `FARSHORE_BASE` to its URL.
- The comparison gallery is `.tmp/m45-review/index.html`, an untracked folder with the BEFORE and AFTER captures per category, per route and per tier.
