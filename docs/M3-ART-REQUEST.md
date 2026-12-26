# M3 artwork request: FARSHORE (working title)

This is the complete list of artwork the game still needs to drop its old Greek-myth look and show the original world. It is written so it can be handed to an image generator (such as ChatGPT) or an artist as it stands. Section 1 is a shared style guide: paste it before every request. Every asset after that has its own entry.

Measured on 2026-12-18 against what the game actually loads. A headless browser walked every screen, all eight trials (Story and Practice), the Rescue Race and the Lotus Hunt, the voyage map, results, the ending and Settings, and logged every image request. Files the game never loads are listed in section 11 and need no new art.

**Status (2026-12-18):** Delivered and in the game (see [Delivery log](#delivery-log)):
- Priority 1, sections 2 and 3: the ten environment plates and the chart.
- Section 4's atlas A: nine trial sprites.
- Section 4's atlas B: eleven trial sprites, with Kael's back-run sheet and his portrait (`portrait-kael.png`, the HUD medallion).
- Section 9's Kael: a new rigged model built from those references (no red cape).
- Section 10's code-drawn emblems and the favicon.

Still open: sections 5–7, the rest of section 8, the Thornwarden in section 9, section 10's open-world objects and architecture, and section 12.

Names are working names (see [BRANDING-AUDIT.md](BRANDING-AUDIT.md)). **No artwork may contain the game's title, any character's name or any other text**, so the art stays usable if a name changes.

---

## 0. Rules for every asset

| Rule | Requirement |
|---|---|
| File format | PNG, 8 bits per channel, sRGB. Keep the generator's embedded metadata (C2PA "Content Credentials"): it records provenance for the store's AI-content disclosure ([STEAM-AI-DISCLOSURE.md](STEAM-AI-DISCLOSURE.md)). |
| Transparent assets | Real alpha. No painted checkerboard, no white or black halo, no drop shadow or ground shadow unless the entry asks for one. The subject must not touch the canvas edge: leave at least 6 % empty margin on every side. |
| Opaque assets | No transparency, no vignette or border baked into the edges, no letterboxing. |
| Size | The exact pixel size given. If the generator cannot produce it, deliver a larger image at the **same aspect ratio** and I will downscale it. Never upscale a smaller image: anything below the minimum is rejected, not stretched. |
| Text | None: no letters, numbers, runes that read as letters, logos, signatures, watermarks, UI, buttons or map labels. The game draws all text itself. |
| One subject per file | Sprites are delivered one per file. I assemble sheets and atlases from them, which is more reliable than generating a grid. |
| Quality | Final, release-quality painting only. No sketches, no placeholders, no "rough versions to replace later". A file that does not meet its entry is sent back, and until it is replaced the current art stays in the game. |

### Things that must never appear (the old Greek look)

- Greek temples, Doric, Ionic or Corinthian columns, pediments, colonnades, marble statues in classical poses.
- Meander ("Greek key") borders, laurel or olive wreaths, olive sprigs used as ornament.
- Owls, tridents, Ω (omega) or any Greek letter, lightning bolts held by a god, dolphins as ornament, Medusa heads.
- Galleys with a single big painted eye on a striped sail, Corinthian or Spartan helmets, crested helmets, bronze cuirasses, greaves, red capes, togas, chitons, sandals laced up the calf.
- Black-figure or red-figure pottery, amphorae with painted figures.
- A one-eyed giant, a bird-woman siren with feathered wings, a sea monster made of dog or dragon heads on long necks, a bearded wind god's face blowing from a cloud.

### What replaces them (the world's own look)

- **Veilkeeper ruins**: pale, salt-weathered limestone in long low courses, sea-glass and mother-of-pearl inlaid in the joints, round-arched doorways (never columns), beacon pillars topped by glass lanterns, brass fittings gone green. Their sigil is **a horizontal horizon line with a closed eye resting on it** (a gentle arc with lashes, eye shut), carved shallow, never written.
- **Seafaring materials**: tarred ship timber, rope, brass, canvas, lantern glass, salt crust.
- **Light**: warm lantern amber against cold sea blues and teals; every island has its own accent colour (table below).
- **The Veil**: a vast pale wall of standing storm on the horizon, pearl-white with violet and teal lightning inside, always far away.
- **Painting style**: the same painterly cinematic style as the current plates (rich digital painting, soft volumetric light, readable silhouettes, detailed but not photographic). Characters are semi-realistic, not cartoon, not anime, not chibi.

---

## 1. Shared style and continuity guide (paste before every request)

> FARSHORE is an original dark-fantasy seafaring world (working title). Long ago a cataclysm, the Sundering, broke one land into eight islands scattered across the Sundered Sea, ringed by the Veil: a distant wall of pale standing storm that no ship has crossed. A vanished order, the Veilkeepers, left ruins on every island: pale salt-weathered limestone, round arches, sea-glass inlay, beacon pillars with glass lanterns, brass gone green, and their sigil, a horizon line with a closed eye resting on it. Style: painterly cinematic digital painting, volumetric light, warm lantern amber against cold sea blues, semi-realistic. No Greek or Roman elements at all: no temples, columns, laurels, owls, tridents, meanders, Greek letters, helmets, togas or red capes. No text, letters, logos or watermarks anywhere in the image.

### Kael Veyran (the player character)

> Kael Veyran, a sea captain in his mid-thirties. Weathered olive-tan skin, dark hair tied back at the nape with one streak of salt-white hair at the left temple, short dark beard, grey-green eyes, a thin scar through the right eyebrow. He wears a long indigo oiled sea-coat to the knee (colour #22344D) with brass toggles and a high collar, over a dark linen shirt. Both forearms are wrapped in tarred rope. A leather chest harness holds the Wayglass at his sternum: a palm-sized brass compass with a domed glass bowl of seawater and a faintly glowing pale-gold needle. A curved hook-bladed sword hangs at his left hip. On his left arm is a round buckler made from a ship's-wheel hub: dark wood, eight short spoke stubs around the rim, a brass boss. Dark trousers tucked into salt-stained sea boots. No cape, no armour, no helmet.

He must look like the same man in every image: same streak, same coat, same buckler.

### The Farshore (Kael's ship)

> The Farshore: a single-masted oared merchant galley about 30 m long, low and long, dark tar-black hull with a thin pale strake line, eight to ten oars a side, a raised stern deck with a steering oar. One broad square sail in deep indigo (#22344D) with a cream trim border (#E2D3AE) and Kael's mark painted large and centred in cream: a compass rose whose lower half is broken by a single curling wave. At the bow, on a post above the foredeck, a brass lantern cage holds a glass bowl of seawater (the Wayglass's housing) with eight small empty stone sockets around it. Prow: a plain upswept stem post, no animal head, no painted eye.

### The eight islands and their accent colours

The accent is the colour of that island's Veilstone, its light, and the interface on its screens. Each painting leans toward its accent.

| Trial (internal id) | Island and place | Accent | Threat (design) |
|---|---|---|---|
| I `lotus` | The Hushbloom Garden, Isle of Somnar | rose-violet `#E79AB9` | **Thornwardens**: Veilkeeper garden sentinels, human-height stone bodies split and bound by living roots, heads that are iron lantern cages with a violet light inside, which sweep like searchlights. **Dreambloom**: hanging bell-shaped night flowers (like a moonflower), pale violet with a glowing gold throat, shedding drifting violet pollen. Not lotuses, not water lilies. |
| II `cyclops` | The Deepshepherd's Hollow, Isle of Grael | ember orange `#E8743A` | **Gorrath the Deepshepherd**: a colossal cave giant with **no eyes at all** (a smooth, heavy brow of stone-grey hide where eyes would be), who hunts by feeling tremors through broad splayed hands and feet. Colonies of glow-worms grow along his spine and shoulders, glowing teal-green. A broken iron shackle and a length of chain hang from one wrist. **Mossgoats**: shaggy mountain goats whose coats are grown through with glowing moss. |
| III `aeolus` | The Gale Reaches | sky blue `#8FC6EA` | **Saevra the Sky-Ray**: a vast manta-like creature that glides through the sky above the reaches, wings 60 m across, dark slate back, pale belly patterned with faint blue bioluminescent rings, long whip tail trailing cloud. Her wingbeat is the crosswind. **Veilkeeper beacons** (floating stone-and-brass buoy towers with glass lanterns) mark the safe channel. |
| IV `circe` | The Glass Conservatory, Isle of Vitrine | amethyst `#B48CF0` | **Vessaline, the Glass Alchemist**: a former Veilkeeper scholar, tall, in her fifties, silver-streaked black hair pinned up with glass rods, high-collared dark-plum working robe with copper fastenings, leather apron, rolled sleeves, fingertips stained violet, a jeweller's loupe on a chain. Intelligent and cold, not seductive. Her curse turns sailors into **glass husks** (crouching human figures of cloudy glass). **Wakeroot**: a pale-gold root with small white flowers that breaks the curse. |
| V `sirens` | The Choir Narrows | moon blue `#8FB2EE` | **The Hollow Choir**: Tidebound sea-wraiths, tall thin figures in tattered sea-soaked robes hung with kelp, faces hidden behind **mouthless white porcelain masks** with closed painted eyes, pale glow at the throat. They sit on glowing coral spires. No wings, no feathers, no bird or fish features. Kael answers them on the **Wayharp** (see sprite S-B3). |
| VI `scylla` | The Gullet Strait | sea teal `#5FC2BD` | **Vhorrak, the Reef Leviathan**: a coral-crusted horror lodged inside a black sea cliff. It lashes six long barbed tendrils, each ending in a hooked, toothed head with a glowing lantern-like lure in place of eyes, violet bioluminescence. **The Gullet**: a living whirlpool, a turquoise-lit funnel in the sea below. |
| VII `calypso` | The Driftwreck Crossing, the Still Isle | lagoon teal `#56C7BD` | **The Veilstorm**: a storm wall with **green-white** lightning. A graveyard of drifting wrecked hulls on glassy black water. **Liraen**, the Still Isle's gentle, ageless keeper, is seen only far off as a figure with a lantern. |
| VIII `bow` | The Hall of Twelve Rings, Saltspire (the Last Harbor) | old gold `#ECC778` | The Veilkeepers' half-drowned great hall: the rite is one arrow through **twelve bronze rings** on posts in a line (rings, never axes). **Corvane Hask**: a rival captain in his forties, lean, clean-shaven with a sharp grey widow's peak, a long black-and-oxblood captain's coat with silver buttons, a silver-inlaid longbow, a cold half-smile. |

---

## 2. Priority 1: painted environments (10 opaque plates)

The game's backdrops: the main menu, the trial carousel, each trial's briefing, the voyage map's preview card, and the backdrop behind several trials. The build script makes a full-size WebP and a 720 px card from each.

**Every plate**: 1672 × 941 px (16:9), opaque PNG, minimum 1600 × 900. Replace the file in place at `docs/Farshore-Cinematic-Assets/environments/<file>`; `node scripts/build-cinematic-assets.mjs` and `scripts/build-gameplay-assets.py` produce `public/art/cinematic/environments/<name>.webp`, `<name>-card.webp` and `public/assets/farshore/environments/<trial>.webp`. Static artwork; no 3D model. Composition: **keep the left 45 % calm and darker** (menus and briefing panels sit there), with the focal point in the right half at the position given. Cards are cropped around the focal point, so it must read at 720 × 405.

| ID | Exact file | Focal point (x, y of width, height) | Description | Where it is shown | Continuity |
|---|---|---|---|---|---|
| E00 | `00-home.png` | 0.78, 0.30 | Night. The Farshore under full sail on a moonlit, wind-chopped sea, seen from slightly above, three-quarter view heading left, her indigo sail with Kael's mark catching lantern light, lanterns along her rail. Far behind her on the horizon, the Veil: a pale wall of storm lit from within. A Veilkeeper beacon pillar burns on a rocky headland at right. Stars, a thin moon. | Main menu, prologue opening, Settings' glass preview | The Farshore exactly as section 1 describes. This image sets the game's first impression. |
| E01 | `01-lotus-eaters.png` | 0.62, 0.55 | Dusk on the Isle of Somnar. Terraced, overgrown Veilkeeper garden ruins with round arches and stone stairs, still pools, hanging dreambloom vines glowing violet-gold, violet pollen haze drifting, lantern posts. In the middle distance, a Thornwarden stands among the terraces, its lantern-cage head casting a violet beam. A sailor lies asleep against a wall, wrapped in vines. | Trial carousel, briefing, trial card on the map, trial backdrop | Thornwarden and dreambloom as in section 1. Accent rose-violet. |
| E01b | `01-lotus-briefing.png` | 0.75, 0.55 | A closer view of the same garden: one great dreambloom vine over a still pool in the foreground, the arch and stairs behind, the pollen haze lit gold. No figures in the foreground. | Briefing when the Hushbloom is framed close | Same place, light and palette as E01. |
| E02 | `02-cyclops-cave.png` | 0.70, 0.45 | Inside the Deepshepherd's Hollow: a black basalt cavern with molten orange cracks in the floor, walls furred with glowing moss, daylight pouring in through a distant cave mouth at left-centre. In the right half, Gorrath crouches in shadow, eyeless face turned toward the viewer, glow-worm colonies lit along his back, the broken chain at his wrist. Mossgoats near the cave mouth. A Veilkeeper chain anchor set in the wall. | Carousel, briefing, card, trial backdrop | Gorrath has no eyes (no single eye, no eye sockets glowing). Accent ember orange. |
| E03 | `03-aeolus.png` | 0.65, 0.35 | Bright day over the Gale Reaches: white chalk sea stacks rising from turquoise water, wind visible as long pale ribbons of spray and cloud, a line of Veilkeeper beacon buoys marking a channel. Saevra glides high in the sky at upper right, wings spread, cloud trailing from her tail. | Carousel, briefing, card, Settings' daylight preview | Saevra as in section 1 (a ray, not a bird, not a face). Accent sky blue. |
| E04 | `04-circes-palace.png` | 0.60, 0.50 | The Glass Conservatory: an iridescent iron-and-glass greenhouse under a low red sun, crystal growths sprouting from planters, copper pipes and alembics, a workbench of vials with violet light, Vessaline standing at the bench in the right half, turned three-quarters toward the viewer. | Carousel, briefing, card, trial backdrop (behind the potion boards) | Vessaline as in section 1. The centre must stay readable behind two potion grids at left and right. Accent amethyst. |
| E05 | `05-sirens-passage.png` | 0.70, 0.40 | Night in the Choir Narrows: a mist-filled channel between black cliffs, tall coral spires glowing blue-white rising from the water, three or four Hollow Choir wraiths seated on the spires, porcelain masks turned toward the viewer, moonlight through the mist. | Carousel, briefing, card, trial backdrop (behind the Wayharp) | Wraiths as in section 1 (mouthless masks, no wings). Accent moon blue. |
| E06 | `06-scylla-charybdis.png` | 0.68, 0.45 | Storm at the Gullet Strait: a black sea cliff at right with Vhorrak's coral-crusted bulk lodged in it, six barbed tendrils lifting, lure-lights glowing violet. Below and left, the Gullet: a vast whirlpool lit turquoise from its depths. Heavy rain, violet lightning. | Carousel, briefing, card, trial backdrop | Vhorrak and the Gullet as in section 1 (no dog or dragon heads). Accent sea teal. |
| E07 | `07-calypsos-raft.png` | 0.62, 0.40 | The Driftwreck Crossing: glassy black water strewn with drifting wrecked hulls and planks, a towering storm wall with green-white lightning, and far off at left the Still Isle, low and quiet, with one lantern on its shore (Liraen). | Carousel, briefing, card, trial backdrop | Lightning is green-white, never yellow. Accent lagoon teal. |
| E08 | `08-ithaca.png` | 0.70, 0.45 | The Hall of Twelve Rings in Saltspire: a vast half-drowned Veilkeeper hall, round-arched sea doors open to grey water, tide pools across the stone floor, cold shafts of light, and twelve bronze rings on iron posts standing in a straight line down the hall. Corvane Hask stands at the far end, a dark silhouette with a longbow. | Carousel, briefing, card, trial backdrop | Rings, never axes. Corvane as in section 1. Accent old gold. |

---

## 3. Priority 1: the Chart of the Sundered Sea (1 opaque plate)

| | |
|---|---|
| Exact file | `docs/Farshore-Cinematic-Assets/map/voyage-map.png` (built to `public/art/cinematic/map/voyage-map.webp`) |
| Size | 1672 × 941 px (16:9), opaque PNG, minimum 1600 × 900 |
| Static or 3D | Static |
| Description | A painted, slightly elevated view of the Sundered Sea at golden-hour dusk: deep blue water, mist banks, and **eight distinct islands**, each with one landmark that says what it is (below). The Veil glows faintly along the top edge. No ship, no labels, no route line, no compass rose, no frame, no foreground ruins or helmets: the game draws the route, the markers, the names and the ship. |
| In-game use | The voyage map screen. Round markers and island names are laid over each island at the positions below. |
| Continuity | Each landmark matches its environment plate (section 2) and island accent. |

Place each island's landmark centred near these positions (percent of width, height). If they land elsewhere I re-measure the anchors, so close is good enough, but keep the order of the route (a loop starting top-left).

| # | Island | x %, y % | Landmark |
|---|---|---|---|
| 01 | Hushbloom (Somnar) | 11.7, 35.5 | Terraced garden ruin, violet glow, pollen haze |
| 02 | Deepshepherd's Hollow (Grael) | 25.5, 26.8 | Black basalt crag with a glowing cave mouth, moss |
| 03 | Gale Reaches | 44.6, 35.0 | Chalk sea stacks, a beacon buoy line, wind ribbons |
| 04 | Glass Conservatory (Vitrine) | 63.7, 28.8 | A glittering glasshouse on a rocky isle |
| 05 | Choir Narrows | 79.7, 40.0 | Glowing coral spires in mist between cliffs |
| 06 | Gullet Strait | 64.0, 62.9 | Black cliff with a whirlpool beside it |
| 07 | Driftwreck Crossing (Still Isle) | 38.1, 72.2 | Wreck-strewn water, a small quiet isle with one lantern |
| 08 | Hall of Twelve Rings (Saltspire) | 17.7, 65.9 | A harbour town of pale stone with a great domed hall at the water |

---

## 4. Priority 2: trial sprites (20 transparent sprites)

These replace the two 4 × 3 sprite atlases (`public/art/cinematic/GAMEPLAY/art.png` and `art 2.png`). Deliver **one PNG per sprite** to `art-src/m3/sprites/<file>`, transparent, **1024 × 1024 px** (1:1), subject centred and filling about 80 % of the height. Lighting from the upper left. `node scripts/build-sprite-atlas.mjs` assembles them into the atlas and cuts it to `public/assets/farshore/<folder>/<id>.webp`; it does this for atlas A now, and atlas B joins it when its files arrive (until then `scripts/build-gameplay-assets.py` cuts the 2026-11 `art 2.png`). All static artwork; none needs a 3D model.

### From atlas A (`art.png`)

| ID | Exact file | Becomes | Description | In-game use | Continuity |
|---|---|---|---|---|---|
| S-A1 | `kael-stand.png` | `characters/odysseus-stand.webp` | Kael full body, standing ready, three-quarter view facing right, buckler raised slightly, sword sheathed. | Hushbloom scene and Driftwreck scene | Kael per section 1 |
| S-A2 | `kael-run.png` | `characters/odysseus-run.webp` | Kael full body running to the right, coat flaring behind, three-quarter side view. | Hushbloom scene | Same proportions as S-A1 |
| S-A3 | `kael-leap.png` | `characters/odysseus-leap.webp` | Kael mid-leap to the right, knees tucked, arms out for balance, coat streaming. | Driftwreck raft hops; the Hollow's opening film | Same as S-A1 |
| S-A4 | `dreambloom.png` | `objects/lotus.webp` | A single dreambloom: one hanging bell-shaped flower on a short curved stem with two leaves, pale violet petals, glowing gold throat, a few pollen motes. | Glass Conservatory scene (the bloom beside the crucible) | Same flower as in E01 |
| S-A5 | `farshore-side.png` | `objects/ship.webp` | The Farshore in side view sailing right, full sail with Kael's mark, oars out, prow lantern lit, a little white water at the bow. | Choir Narrows (the ship passing), Hushbloom dock, Gale Reaches opening film | The Farshore per section 1 |
| S-A6 | `gorrath.png` | `enemies/cyclops.webp` | Gorrath from the front, hunched and lunging toward the viewer, one huge hand raised above his head (a boulder is drawn separately into it), the other hand splayed on the ground feeling for tremors. Eyeless face, glow-worm colonies along his shoulders, broken chain at the raised wrist. | The Deepshepherd's Hollow (the giant's inset and the opening film) | No eyes. Matches E02 |
| S-A7 | `boulder.png` | `objects/boulder.webp` | A rough basalt boulder, glowing orange cracks running through it, patches of glowing moss. No carved symbols. | The Hollow: the thrown boulders | Basalt and moss as E02 |
| S-A8 | `lantern-brazier.png` | `objects/brazier.webp` | A tall, slender Veilkeeper lantern brazier: wrought-iron stand on three feet, a glass-paned lantern bowl at the top with a live flame, green-bronze fittings. Tall and narrow (height about 2.3 times width). | Hushbloom and the Hollow | Veilkeeper style |
| S-A9 | `wayglass.png` | `objects/wind-compass.webp` | The Wayglass seen from above at a slight angle: a palm-sized brass compass, a domed glass bowl of seawater, a pale-gold glowing needle, worn engraved rim with eight small empty stone sockets. | Gale Reaches opening film | The compass on Kael's harness |

Not needed from atlas A: `sailor`, `maze-wall` and `wind-bag` are never shown.

### From atlas B (`art 2.png`)

| ID | Exact file | Becomes | Description | In-game use | Continuity |
|---|---|---|---|---|---|
| S-B1 | `crucible.png` | `objects/cauldron.webp` | Vessaline's crucible: an iron-banded copper crucible on three clawless iron feet, a glass dome above it trailing copper pipes, violet vapour curling out. Front view, symmetric. No lions, dolphins, tridents or rings for handles. | Glass Conservatory: the centrepiece between the two potion boards | Copper and glass, as E04 |
| S-B2 | `flask.png` | `objects/potion.webp` | A round-bellied glass flask with a long neck and a cork-and-brass stopper, filled with **one saturated mid-blue liquid** (around #3A8FD8) that glows faintly. Upright, front view. | Every tile on both potion boards. The game recolours the liquid for each potion type with colour filters, so the liquid must be a single clean blue with no other colours in the glass. | One flask design used everywhere |
| S-B3 | `wayharp.png` | `objects/lyre.webp` | The Wayharp, seen straight on: a four-string bow-harp of silvered driftwood. Two upswept curved arms rise from a heavy rounded base, joined at the top by a crossbar with **four brass tuning pegs evenly spaced**. **Four strings** run straight down from the pegs to the base, evenly spaced and parallel, filling the middle half of the width. Sea-glass inlays on the arms. Symmetric. | Choir Narrows: the four rhythm lanes run down its four strings | The strings must be straight, vertical and evenly spaced (lanes are laid over them) |
| S-B4 | `choir-wraith.png` | `characters/siren.webp` | One Hollow Choir wraith seated on a glowing coral spire, three-quarter view facing left, head lifted as if singing, mouthless white porcelain mask, tattered robes and kelp, pale glow at the throat. | Choir Narrows: the singer the notes fly from | Wraith per section 1 (no wings) |
| S-B5 | `vhorrak-head.png` | `enemies/scylla-head.webp` | The end of one of Vhorrak's tendrils, striking toward the left: a hooked, barbed head ringed with needle teeth, a glowing violet lantern-like lure where eyes would be, coral crust on the skin, cut cleanly where the tendril would continue. | Gullet Strait opening film | Vhorrak per section 1 |
| S-B6 | `gullet.png` | `effects/whirlpool.webp` | The Gullet from above at a steep angle: a spiralling whirlpool funnel, white foam arms, turquoise light glowing from the centre. Roughly circular footprint. | Gullet Strait | Matches E06 |
| S-B7 | `salvage.png` | `objects/driftwood.webp` | A bundle of salvaged ship planks lashed with rope, one plank still painted, a brass fitting caught in the rope. | Driftwreck: the repair pickups | Wreck timber |
| S-B8 | `raft.png` | `objects/raft.webp` | Seen from above at an angle: a raft of lashed hull planks floating on dark water, a broken rail along one edge. | Driftwreck opening film | Wreck timber |
| S-B9 | `veilstorm-bolt.png` | `effects/lightning.webp` | A single forked lightning bolt, top to bottom, **green-white**, tall and narrow (height about 1.8 times width). | Driftwreck | Green-white, as E07 |
| S-B10 | `kael-bow.png` | `objects/bow.webp` | Kael's bow standing upright: a recurve bow of dark wood with brass nocks and a leather grip, strung. Tall and very narrow (height about 2.9 times width). | Hall of Twelve Rings opening film | Plain, not ornate |
| S-B11 | `ring-target.png` | `objects/axe-target.webp` | One of the twelve: a bronze ring about the size of a hand, green with age, standing upright on top of a tall iron post set in a stone foot. Tall and narrow. | Hall of Twelve Rings opening film | Rings, never axes. The hall itself is code-built and will be redrawn with rings to match. |

Not needed from atlas B: `shield` is never shown.

---

## 5. Priority 2: the Hushbloom cast and props (9 transparent sprites)

Today these are cut out of one reference painting (`public/e6a230f9-31d4-4649-9d7f-e02557ea7030.png`). Deliver them as separate files to `art-src/m3/hushbloom/<file>`: transparent, **1024 × 1024 px**, subject centred. The game shows them small (sizes below), seen from a high three-quarter angle as in a top-down game, so silhouettes must read at that size. I scale and place them. Built to `public/assets/farshore/<folder>/<id>.webp`. Static artwork.

| ID | Exact file | Becomes (shown at) | Description | Continuity |
|---|---|---|---|---|
| H1 | `thornwarden.png` | `enemies/lotus-warden.webp` (133 × 123) | A Thornwarden striding forward, seen from a high three-quarter angle: split stone body bound in dark roots, a staff of twisted root, lantern-cage head glowing violet. | Same design as E01 and the item sheet's I-1 |
| H2 | `kael-garden.png` | `characters/odysseus-lotus.webp` (116 × 128) | Kael walking, from a high three-quarter angle, buckler on his arm. | Kael per section 1 |
| H3 | `sleeper-a.png` | `characters/sailor-bound-a.webp` (78 × 100) | A Farshore sailor asleep sitting up against nothing (slumped forward), wrapped in glowing dreambloom vines. Crew clothes: undyed linen shirt, indigo sash, rolled trousers, bare feet. | Crew clothing used for all sailors |
| H4 | `sleeper-b.png` | `characters/sailor-bound-b.webp` (87 × 106) | A second, different sailor curled on his side asleep in the vines. | As H3 |
| H5 | `salt-pine.png` | `objects/olive-tree.webp` (207 × 208) | A wind-bent salt-pine: twisted pale trunk, sparse silvery needles, roots gripping a stone. Not an olive tree. | Hushbloom plants |
| H6 | `jolly-boat.png` | `objects/rowboat.webp` (147 × 164) | The Farshore's small rowing boat moored at an angle, seen from above: tarred hull, two oars shipped, a stub mast with a tiny indigo sail bearing Kael's mark. | The Farshore's colours |
| H7 | `warden-seal.png` | `objects/laurel.webp` (54 × 50) | A Warden seal: a round disc of pale stone carved with the Veilkeeper sigil, faint gold glow. Must read at 54 px. | Veilkeeper sigil |
| H8 | `dreambloom-small.png` | `objects/lotus-bloom.webp` (77 × 57) | A cluster of two or three dreambloom flowers lying on the ground, glowing. | Same flower as S-A4 |
| H9 | `lantern-post.png` | `objects/torch-stand.webp` (38 × 64) | A slim Veilkeeper lantern post with a small lit glass lantern on top. | As S-A8, smaller and simpler |

---

## 6. Priority 2: the Gullet Strait layers (10 transparent sprites)

Today these are cut out of one reference painting (`public/Odysseus shields against Scylla.png`). The scene stacks them over a code-drawn sea, cliff, whirlpool and tendril necks, and draws the oars, the shield flash and the weather itself. Deliver to `art-src/m3/strait/<file>`, transparent, at **at least twice** the size shown, same aspect. Built to `public/assets/farshore/<folder>/<id>.webp`. Static artwork.

| ID | Exact file | Becomes (shown at) | Description | Continuity |
|---|---|---|---|---|
| G1 | `farshore-hull.png` | `objects/ship-hull.webp` (661 × 580, deliver ≥ 1322 × 1160) | The Farshore's hull without mast, sail or oars, at three-quarter view with the bow toward the lower left, on the deck **Kael standing braced with his buckler raised toward the right**. Oar ports visible but empty. | The Farshore and Kael per section 1 |
| G2 | `farshore-sail.png` | `objects/ship-sail.webp` (233 × 267, deliver ≥ 466 × 534) | The mast and the indigo sail with Kael's mark, seen at the same three-quarter angle as G1, bellied by wind from the left. | Same sail as everywhere |
| G3 | `farshore-pennant.png` | `objects/ship-pennant.webp` (138 × 58, deliver ≥ 276 × 116) | A long cream-and-indigo pennant streaming to the left. | Ship colours |
| G4–G9 | `vhorrak-0.png` … `vhorrak-5.png` | `enemies/scylla-0.webp` … `scylla-5.webp` (about 80–150 px each, deliver ≥ 512 px tall) | Six different tendril heads of Vhorrak, all facing left, each cut cleanly at the neck: two striking high, two mid, two low; mouths open at different widths; lure-lights glowing violet. | Same anatomy as S-B5 |
| G10 | `strait-rocks.png` | `objects/strait-rocks.webp` (576 × 425, deliver ≥ 1152 × 850) | The foot of the black sea cliff: a cluster of wet basalt rocks with surf breaking white, transparent sky above. | Basalt, storm light, as E06 |

---

## 7. Priority 2: the Gale Reaches pieces (7 transparent sprites)

Today these are cut from two supplied sheets in `docs/` by `scripts/build-aeolus-assets.py`. The trial is seen from above at a steep angle in bright daylight, over a painted turquoise sea (`ocean.webp`, which stays: it has no cultural markers). Deliver to `art-src/m3/gale/<file>`, transparent, at **at least twice** the size shown. Built to `public/assets/aeolus/<file>`. Static artwork. The four coast pieces are also the shores the ship collides with: their outlines are traced from the alpha, so give each a clean, solid edge where rock meets water (the shallows may be translucent).

| ID | Exact file | Becomes (size) | Description | Continuity |
|---|---|---|---|---|
| W1 | `saevra.png` | `aeolus.png` (770 × 530) | Saevra seen from below and to one side, banking toward the lower left, wings spread wide, pale ringed belly, long tail trailing a ribbon of cloud. She sits in a top corner and her wingbeat is the gust. | Same creature as E03 |
| W2 | `beacon.png` | `buoy.png` (334 × 548) | A Veilkeeper beacon buoy floating upright: a pale stone float banded in green-bronze, a short tower with a glass lantern lit amber on top, a small indigo pennant, a ring of foam at the waterline. Seen from a high angle. | Veilkeeper style |
| W3 | `farshore-top.png` | `ship.png` (801 × 688) | The Farshore from above at a steep three-quarter angle, heading right, sail full with Kael's mark, oars out. | The player's ship in this trial |
| W4 | `coast-a.png` | `coastline-01.png` (875 × 347) | A long, low chalk-and-limestone coast seen from above: pale rock, scrubby green, wind-bent salt-pines, a low Veilkeeper wall with a round arch, turquoise shallows fading to transparent. | Chalk stacks as E03 |
| W5 | `coast-b.png` | `coastline-02.png` (876 × 272) | A second, flatter coast piece in the same style, with a ruined beacon pillar. | As W4 |
| W6 | `harbour.png` | `harbor.png` (869 × 398) | A small Veilkeeper stone jetty and quay on a rocky shore, a lantern post, moored small boats. | As W4 |
| W7 | `islet.png` | `island.png` (635 × 401) | A round chalk islet with salt-pines and a ring of standing stones (not columns). | As W4 |

---

## 8. Priority 3: the painted sheets (32 pieces)

Three older sheets in `public/art/farshore/` are still drawn by a few screens. Deliver the pieces separately to `art-src/m3/sheets/<file>`; I assemble each sheet in the same cell order.

### `trials-and-cast.png` (4 × 3 tiles, each 3:4 portrait)

Deliver each at **627 × 836 px** (3:4), opaque. Used for the **round portrait on every trial's HUD** (tile 9), the AI Lab's trial pictures (tiles 1–8) and the character portraits.

| Tile | Exact file | Description |
|---|---|---|
| 1 | `vignette-hushbloom.png` | Hushbloom terraces with a glowing dreambloom vine, portrait framing |
| 2 | `vignette-hollow.png` | Gorrath reaching out of the dark toward the viewer, eyeless |
| 3 | `vignette-gale.png` | The Farshore heeling under wind among chalk stacks |
| 4 | `vignette-conservatory.png` | Vessaline holding up a glowing violet flask among glass |
| 5 | `vignette-choir.png` | A Hollow Choir wraith on a coral spire under the moon |
| 6 | `vignette-gullet.png` | Vhorrak's tendrils rising over the turquoise whirlpool |
| 7 | `vignette-driftwreck.png` | Kael leaping between drifting planks under green lightning |
| 8 | `vignette-hall.png` | Kael drawing his bow down a line of bronze rings in a drowned hall |
| 9 | `portrait-kael.png` | **Kael head and shoulders**, face centred and level, looking slightly off-camera, night-sea background. It is cropped to a circle on the HUD, so keep the face inside the middle 60 %. |
| 10 | `portrait-vessaline.png` | Vessaline head and shoulders |
| 11 | `portrait-wraith.png` | A Hollow Choir wraith's masked head and shoulders |
| 12 | `portrait-gorrath.png` | Gorrath's eyeless head and glowing shoulders |

### `odysseus-and-ship.png` (2 × 2, transparent)

Deliver each at **1024 × 1024 px**, transparent. Used by the Rescue Race and Lotus Hunt boards (Kael and the ship at the dock), the 2D voyage crossing, and the Hollow's runner when 3D is unavailable.

| Cell | Exact file | Description |
|---|---|---|
| 1 | `sheet-kael-stand.png` | Kael standing, front three-quarter view, buckler raised |
| 2 | `sheet-kael-back-run.png` | Kael running **directly away from the viewer** (back view, as a camera behind him sees), coat flaring |
| 3 | `sheet-kael-archer.png` | Kael at full draw with his bow, aiming right |
| 4 | `sheet-farshore.png` | The Farshore in side view sailing right, sail with Kael's mark |

### `trial-items-v2.png` (4 × 4, transparent)

Deliver each at **512 × 512 px**, transparent, a bold readable silhouette (they are shown at 24–90 px). Cells 1–4 appear on **every Rescue Race and Lotus Hunt board**; the others are used by the 2D fallbacks.

| Cell | Exact file | Description |
|---|---|---|
| 1 | `item-lost-sailor.png` | A dazed Farshore sailor, full body, hand to his head, crew clothes |
| 2 | `item-thornwarden.png` | A Thornwarden, full body, lantern head glowing (the boards' hunters) |
| 3 | `item-wakeroot.png` | A sprig of wakeroot: pale-gold root with small white flowers, glowing |
| 4 | `item-warden-seal.png` | The Warden seal disc with the Veilkeeper sigil |
| 5 | `item-boulder.png` | Basalt boulder with orange cracks |
| 6 | `item-crate.png` | A cargo crate, brass-cornered |
| 7 | `item-lintel.png` | Two short pale-stone posts with a timber beam across them |
| 8 | `item-mossgoat.png` | A mossgoat, side view |
| 9 | `item-sea-stack.png` | A small chalk sea stack with surf |
| 10 | `item-cask.png` | A brass-banded repair cask |
| 11 | `item-gust.png` | A blue-white curl of wind |
| 12 | `item-raft.png` | A small plank raft on water |
| 13 | `item-red-flask.png` | A round flask of red liquid |
| 14 | `item-wakeroot-leaf.png` | A single wakeroot leaf |
| 15 | `item-glass-husk.png` | A crouching human figure of cloudy glass (a cursed sailor) |
| 16 | `item-veilstone.png` | A Veilstone: a cut crystal glowing from inside |

---

## 9. 3D models (cannot be made by an image generator)

The 3D scenes (the Deepshepherd's Hollow runner, the Hushbloom garden, the open world and the Prologue) use rigged characters. An image generator cannot make these. They need either a change in code, which I can do, or a modelled and rigged character.

| Model | File(s) (internal names, unchanged) | Used in | What it needs | Options |
|---|---|---|---|---|
| Kael (**done 2026-12-18**, option (b) built in code; see the [Delivery log](#delivery-log)) | `public/assets/characters/odysseus.glb`, `odysseus-lod1.glb` (the open-world outfit textures `hero_outfit_*.webp` are deleted) | The Hollow runner (seen from behind), the 3D Hushbloom garden, the open world, the Prologue | His look in section 1: indigo coat, rope forearms, Wayglass harness, buckler. Today: a CC0 Quaternius outfit with a **red cape drawn in code**. | (a) **Code, no new asset**: recolour the code-drawn cape into the coat's indigo skirts, re-dye the outfit texture, and add a code-built buckler and Wayglass. Matches the 2D art closely and keeps the rig and animations. (b) A new rigged model on the same skeleton (Quaternius Universal Animation Library bone names; glTF 2.0 binary; ≤ 15,000 triangles; one or two materials; 1024 px textures; A-pose), from an artist or a licensed pack. |
| Thornwarden | `warden.glb`, `warden-lod1.glb`, `warden-captain.glb` | The 3D Hushbloom garden, the Prologue boss | Stone-and-root sentinel with a lantern-cage head. Today: a CC0 Quaternius figure with a code-drawn lotus staff. | (a) **Code**: replace the staff with a root staff and add a lantern-cage head and root wraps as code-built geometry on the existing rig. (b) A new rigged model, as above. |
| Crew and Saltspire townsfolk | `polites.glb`, `elpenor.glb`, `eurylochus.glb`, `sailor*.glb`, `nestor.glb`, `thalia.glb`, `doros.glb`, `leon.glb`, `andros.glb`, `kallista.glb`, `citizen-*.glb`, `guard-lod1.glb` | Open world, Prologue | Nothing for M3. Their file names are internal and never shown. Their outfits are generic. | Keep |

The ship, the islands, the sea and the sky in the voyages and the open world are built in code and need no files.

---

## 10. Made in code (not requested)

I make these myself as part of M3, so they need no generated art:

- **Done 2026-12-18:** the main menu's crest above the wordmark and the browser tab icon (`public/favicon.svg`), now the Wayglass in its ring.
- **Done 2026-12-18:** the Greek emblems drawn as code in `src/components/cinema/icons.tsx` and `src/components/play/arcade-hud.tsx`, each replaced with a seafaring motif (see the [Delivery log](#delivery-log)):
  - `Trident`: the main-menu crest and the header;
  - `LaurelWreath`: the victory crown on results and on the Rescue Race and Lotus Hunt results;
  - `LaurelBranch`: the voyage map and the menu pages;
  - `Helmet`: a crested helmet icon;
  - `Laurel` and `Meander`: the HUD's frame ornaments.
- The open world's Greek objects, all built from code geometry:
  - the Forgotten Shore's bronze owl relic and the owl carved on its stele;
  - the sail emblems sold at the Saltspire shipyard (an owl with olive border, and a trident). The materials are code-drawn; the sail ids `athena` and `poseidon` are internal and stay.

  Their names and text wait on the decisions in [BRANDING-AUDIT.md](BRANDING-AUDIT.md) §5.
- The classical architecture built in code:
  - on the Forgotten Shore (the Prologue), a Doric peristyle of 4 × 6 columns, a cella and a fallen pediment (`src/world/regions/forgotten-shore/build.ts`);
  - in Saltspire, the agora's stoa colonnade and its broken statue (`src/world/regions/ithaca/build.ts`).

  They become Veilkeeper ruins: round arches, beacon pillars, sea-glass inlay. The marble bust on the shrine's plinth is a CC0 Poly Haven model (`marble_bust_01` in `props.glb`) and will be swapped for a code-built Veilkeeper lantern.
- The wordmark (set in Cinzel), all interface icons, the voyage map's route line and island markers.
- Kael's mark on the sail and the Veilkeeper sigil wherever the game draws them.
- The Hall of Twelve Rings (its targets are drawn as axe heads in code today and will become rings).
- The real-time voyage between islands, the Gullet's sea and whirlpool shader, wind ribbons, rain, sparks and every particle effect.

## 11. Files the game never loads (no art needed)

The crawl confirmed these are never requested. They need no replacement and can be deleted once you agree, which also stops them being served:

- `public/art/title.png`, `public/art/locations.png`, `public/art/portraits.png`, `public/art/farshore/homeward-sea.png` (referenced only by unused CSS), `public/art/farshore/px/*`
- `public/assets/farshore/cinematics/*`, `public/assets/farshore/environments/*-lq.webp`, `public/assets/farshore/characters/sailor.webp`, `objects/wind-bag.webp`, `objects/maze-wall.webp`, `objects/shield.webp`
- The source paintings in `public/` (`Odysseus shields against Scylla.png`, `e6a230f9-31d4-4649-9d7f-e02557ea7030.png`, `public/art/cinematic/GAMEPLAY/*`). The Docker image leaves them out, but `npm run build` and Vercel serve them publicly. Once the new art lands they move to `art-src/` with the other sources.

## 12. Store and library art (only if the game goes on Steam)

Steam's capsules must show the game's title, and the title is not cleared yet ([BRANDING-AUDIT.md](BRANDING-AUDIT.md)). So request **textless key art** now, and add the logo only once the name is final. Sizes are from Steamworks' [standard assets](https://partner.steamgames.com/doc/store/assets/standard) and [library assets](https://partner.steamgames.com/doc/store/assets/libraryassets) pages (read 2026-12-18).

| ID | Exact file | Size | Background | Description |
|---|---|---|---|---|
| K1 | `art-src/store/key-art.png` | 3840 × 2160 | Opaque | Textless key art: Kael at the prow lantern of the Farshore, looking toward the Veil on the horizon, the eight Veilstone colours faint in the lantern. Keep the middle 860 × 380 clear of important detail at hero scale. It is cropped to the header (920 × 430), small (462 × 174), main (1232 × 706), vertical (748 × 896) and library (600 × 900) capsules. |
| K2 | `art-src/store/library-hero.png` | 3840 × 1240 | Opaque | Wide textless panorama of the Sundered Sea and the Veil. "This image cannot include any text." Critical content inside the centred 860 × 380 safe area. |
| K3 | `art-src/store/page-background.png` | 1438 × 810 | Opaque | Quiet, dark, low-contrast sea and storm texture that will not compete with page text. |

The library logo (1280 px wide and/or 720 px tall, transparent PNG, logotype only) is made from the in-game wordmark once the name is final. Store screenshots (1920 × 1080, at least five) must be real gameplay captures, never generated images.

---

## Delivery and integration

1. Put each file at its exact path. Sources in `art-src/` are not served by the game; `art-src` is added to `.dockerignore` when it is created.
2. I check each file: exact size or same aspect ratio, true alpha where required, no text, nothing from the "never appear" list, continuity with the guide in section 1. Anything that fails is sent back with the reason.
3. I run the build scripts (adapted to read separate files instead of atlases and reference cut-outs), re-measure the anchors that depend on the art (map markers, the Wayharp's string positions, the singer's mouth, the Gale Reaches shore outlines, the potion colour filters), and check every screen in the browser before and after.
4. `docs/ART-CREDITS.md` and `docs/STEAM-AI-DISCLOSURE.md` are updated with what each new file is and how it was made.

Totals: 10 environment plates, 1 map, 20 trial sprites, 9 Hushbloom sprites, 10 strait layers, 7 Gale Reaches pieces, 32 sheet pieces (12 tiles, 4 sheet sprites, 16 items) = **89 images**, plus up to 3 store images. Two 3D items have code-only options (section 9).

---

## Delivery log

### 2026-12-18: Priority 1 (E00–E08, E01b and the chart), 11 of 89

**What arrived.** All 11 files at their exact paths and exact size: 1672 × 941, 8-bit RGB, opaque. Each is the generator's original file, unaltered, with its C2PA manifest (OpenAI, ChatGPT, `trainedAlgorithmicMedia`). None has an sRGB chunk; the pipeline treats them as sRGB.

**Checks.**
- No text, letters or watermarks in any file.
- Nothing from the "never appear" list: no columns, laurels, owls, tridents, meanders, helmets or capes.
- Gorrath is not one-eyed, and the Hollow Choir wear masks with no wings.
- Vhorrak's tendril heads are toothed hooks with hanging lures, not dog or dragon heads.

**Build.** `node scripts/build-cinematic-assets.mjs` made the menu plates, cards and chart. The eight trial backdrops in `public/assets/farshore/environments/` were made with the same settings as the environment step of `scripts/build-gameplay-assets.py`. Only that step was run, so the sprites it would re-cut are unchanged.

**Re-measured.**
- **The chart.** The landmarks landed on the requested anchors: every marker sits on its island, and the route runs through open water, along the gap between the Gullet's cliff and its whirlpool. `map-layout.json` and `route.svg` are unchanged.
- **The effects layer, re-anchored to the new paintings** (`src/lib/cinema/art.ts`): every glow, particle area, water glint, lightning point, focal crop and card crop. The Driftwreck's lightning flash is now green-white (a new optional `color` on the flash). The prologue's reading shade is deeper, because the Farshore's prow reaches 44 % of the width in E00.

**Browser check** on the dev server at 1366 × 633 (headless Edge), with no page errors:
- title, prologue and voyage map;
- trial carousel and briefing for all eight trials;
- the Display settings preview;
- all eight trials started as practice: the how-to film, the opening film and the live round.

**Accepted with notes** (regenerate later if strict continuity matters):

| ID | Differs from its entry |
|---|---|
| E02 | Gorrath's eye area is painted as closed, creased lids, not a smooth eyeless brow. His shackle chain runs to the wall anchor instead of hanging broken. He is not one-eyed, so the Greek look is gone. A fix prompt: "the same giant, but no eyes at all: a smooth, unbroken brow of stone-grey hide from forehead to cheekbones; the chain snapped, two links hanging from the cuff". |
| E08 | About 16 rings recede down the hall, not twelve. They converge at the far end, so the count can't be read in play; the code-built hall still draws twelve. |
| E00 | A full moon instead of a thin one. The prow lantern hangs from the stem post instead of a caged bowl on a post. The ship's bow reaches 44 % of the width (handled by the prologue's shade). |
| E07 | Adds a large Veilkeeper causeway with lantern towers, which the entry did not ask for. It is in the world's style. |

**Still showing the old look in play** (Priority 2 and 3 art and code work, not this batch):
- the one-eyed giant and the cauldron in the opening films;
- the winged siren and golden lyre in the Choir Narrows;
- the owl sail in the Gullet;
- Aeolus' face in the Gale Reaches;
- the Doric hall with axe targets.

### 2026-12-18: atlas A trial sprites (S-A1 to S-A9), 9 of 89 (20 of 89 in all)

**What arrived.** All nine files at their exact paths in `art-src/m3/sprites/`:
- each 1254 × 1254 (above the 1024 minimum), 8-bit RGBA, transparent;
- each the generator's original file, unaltered, with its C2PA manifest (OpenAI, ChatGPT, `trainedAlgorithmicMedia`);
- no sRGB or ICC chunk; the pipeline treats them as sRGB.

The pack's note is kept beside them as `art-src/m3/M3-ATLAS-A-README.md`.

**Checks.**
- No text and nothing from the "never appear" list.
- Kael is the same man in all three poses: salt-white streak, indigo coat with brass toggles, roped forearms, the Wayglass at his chest, the hook-bladed sword, the ship's-wheel buckler on his left arm.
- Kael faces and moves right in all three poses.
- The Farshore sails right: bow and white water at the right, oars trailing aft, the sail bellied from the left, Kael's mark centred on it.
- Gorrath raises one hand (screen left) above his shoulder, shackled with a free-hanging chain; the other hand is splayed on the ground. He has glow-worm colonies along his shoulders.
- The edges carry faint specks and a red or yellow halo, as the pack's note said.

**Build.** `node scripts/build-sprite-atlas.mjs` (new) makes the atlas and the sprites:
- reads the originals and never rewrites them;
- clears specks and the faint halo, and recolours the anti-aliased edge from the subject;
- scales each subject to fill a 640 px cell (588 px content box), and writes atlas A (`public/art/cinematic/GAMEPLAY/art.png`, 3 × 3, replacing the 2026-11 sheet);
- cuts the nine WebPs, now up to 596 px on their longer side instead of about 360 px, so the full-height shots are sharper;
- draws Kael's three poses at one scale. He was painted about 10 % larger running and leaping than standing (measured on his head and the Wayglass), so the renderers can swap poses without him changing size.

`scripts/build-gameplay-assets.py` no longer cuts atlas A and now merges `sprites.json`. Atlas B (`art 2.png`) and its twelve sprites are unchanged. The 2026-11 sailor, maze wall and wind bag keep their old cuts; they have no M3 entry and are never shown in a trial.

**Re-measured and re-anchored** (`SPRITE_POINTS` in `src/lib/assets/manifest.ts`, tested to lie on their sprites):
- **Gorrath's raised palm.** The Hollow's rear-view inset draws the boulder in it, lifting it as he winds up. Close in, his hand is above the inset's top edge, so the boulder is kept just inside it to keep the throw readable.
- **His glow-worms.** They replace the old eye glow in the inset (they flare as he winds up) and in the Hollow's opening film, where they wake one by one.
- **The reach shot.** It now cuts out his raised hand and chain, tipped to reach in from the bottom-left corner.
- **The lantern brazier's flame.** It sits inside the glass, about a third of the way down, not at the top; used for the film's glows and the Hushbloom board's.
- **The Farshore's prow lantern.** The Choir Narrows drew the old ship mirrored. The new one is painted sailing the way she rows there, so the mirror is gone, the lantern glow is on her prow and the wake is behind her stern.
- **The dreambloom's throat.** The Hushbloom film opens the bloom from it.
- **The Wayglass needle's pivot.** The Gale Reaches film turns the compass about it; the ring on top would otherwise make it wobble.
- **Kael's pose heights** in the Driftwreck (stand and leap) and the Hushbloom's no-WebGL board (stand and run) come from the shared scale instead of fixed numbers.

**Browser check** on the dev server at 1366 × 633 (headless Edge), no page errors:
- the Hollow's opening film and live round, with the inset at fixed states for the wind-up and the reach;
- the Gale Reaches film;
- the Conservatory's film and round;
- the Choir Narrows with the ship rowing;
- the Driftwreck standing and mid-hop;
- the Hushbloom's no-WebGL board.

Type-check clean; `npm test` 536/536.

**Accepted with notes:**

| ID | Differs from its entry |
|---|---|
| S-A6 | As in E02, Gorrath's eyes are closed, creased lids, not a smooth brow. It matches E02, which is the continuity anchor; the E02 fix prompt would apply to both. |
| S-A8 | The brazier is about 3.2 times as tall as wide, not 2.3. It reads well at its sizes. |
| S-A9 | The Wayglass has a pocket-watch ring on top. The renderers turn it about the needle instead. |
| S-A5 | The prow lantern is a hanging lantern, not the caged Wayglass housing; too small to matter at sprite size (as in E00). |

**Still showing the old look in play:**
- atlas B: the cauldron, the potion flask, the golden lyre, the winged siren, the head in the Gullet's film, the axe targets and the rest (§4 B);
- the Hushbloom cast (§5) and the Gullet layers (§6);
- the HUD portraits;
- the 3D runner in the Hollow (§9);
- the 2026-11 sailor on the Hushbloom's no-WebGL board.

### 2026-12-18: atlas B trial sprites (S-B1 to S-B11), Kael's sheets and his 3D model, 11 of 89 (31 of 89 in all)

**Received** `Farshore-M3-Atlas-B-Character.zip`: the eleven atlas B PNGs into `art-src/m3/sprites/`, and `sheet-kael-back-run.png` and `portrait-kael.png` into `art-src/m3/sheets/`. Only the PNGs were taken from the archive, byte-copied, so each keeps its C2PA manifest (`caBX` chunk). `tests/asset-manifest.test.mjs` checks every one.

**Build.** `node scripts/build-sprite-atlas.mjs` now makes atlas B (`public/art/cinematic/GAMEPLAY/art 2.png`, replacing the 2026-11 sheet) and its eleven WebPs as it does atlas A, and cuts the HUD medallion `public/art/farshore/portrait-kael.webp` from the portrait. `scripts/build-gameplay-assets.py` no longer cuts atlas B; it gained `--only <ids>` to rebuild single sprites. `shield` keeps its 2026-11 cut and is still never shown.

**Re-measured and re-anchored** (`SPRITE_POINTS`, tested to lie on their sprites):
- **The Wayharp's strings.** The Choir Narrows' four lanes now run down the harp's four painted strings. The build measures the strings on `wayharp.png`, takes them off the built `lyre.webp` (the game draws them, so they can glow and pluck), and the test checks there are four, that the lanes' spacing matches them within 2 %, and that none are left in the sprite. The opening film's harp shot uses the same strings.
- **The choir wraith.** She is painted facing the harp, so she is no longer mirrored. The notes leave from her mask's lips, and her throat glows.
- **Vhorrak's tendril head.** The Gullet's film attaches a tendril at the cut and lights the lure.
- **The ring target.** The Hall's film centres its glow on the ring's opening.

**Potion colours** (historical: the potion duel and this file were removed 2026-12-25). The Glass Conservatory recoloured the one blue flask for each brew in code (`src/lib/render/potion-tint.ts`), not with CSS filters: only the liquid changes (pixels whose blue leads red and green), its shading is kept, and glass, cork and brass are untouched. `tests/potion-tint.test.mjs` checks that each of the five brews lands within 8° of its hue, that all five differ from each other and from the plain blue, and that nothing outside the liquid moves. The steam no longer orbits an untinted flask, which read as a sixth brew.

**Kael in 3D** (`node scripts/build-kael.mjs`, new). Built on the shared 65-bone Quaternius skeleton, so every clip in the motion library plays on him unchanged. The red cape is gone.
- Base: CC0 Quaternius parts. The Modular Character Outfits Fantasy peasant tunic is re-cut as the upper coat, with trousers, boots and hands. The Universal Base Characters head, eyes, brows and hair have the hair gathered into a tied-back tail with one white streak at the left temple, plus the beard.
- Generated in `scripts/kael/geometry.mjs` and `textures.mjs`:
  - the knee-length indigo sea-coat skirt on four two-bone tail chains;
  - the raised collar and brass toggles;
  - the leather chest and back harness with the Wayglass on his chest, tipped up so its face reads while he runs;
  - the ship's-wheel buckler on the left forearm;
  - the sheathed curved sword on the left hip;
  - rope-wrapped forearms and weathered sea boots.
- Every surface has a painted PBR texture set: woven wool, leather grain, worn brass, skin, salt staining. Roughness is kept high so nothing shines like plastic.
- 14,873 triangles; the LOD is 6,814. `tests/character-assets.test.mjs` holds him to 15,000 and the LOD to half that.

**Motion.** `src/engine/animation/coat-dynamics.ts` is a damped spring per coat tail, the scabbard and the buckler. It is shared by the three.js rig (the Hollow and the Hushbloom garden) and the Babylon hero (open world, voyage, Prologue). Running, sprinting, jumps, slides, landings and lane changes swing the tails and gear. His body leans and his head leads into a lane change, and his spine gives as he lands. Collision boxes, speeds, scoring and difficulty are unchanged; the full test suite passes.

**Camera and light in the Hollow.** The camera comes in closer (4.8 m behind him instead of 5.7) and aims lower down the lane, so Kael is larger in the lower third and the oncoming hazards stay clear above him. He has a cool rim light and a contact shadow, and a neutral fill keeps the cave's orange from swamping his indigo and brass.

**Everywhere he appears.**
- The Hollow and the Hushbloom garden (3D).
- The Prologue, the open world and the voyages: the Babylon hero now carries the same coat, gear and coat physics. His Prologue weapons are the sabre and buckler ("Blade and buckler").
- The HUD medallion on every trial is `portrait-kael.webp`.
- The Gullet Strait: the reference painting's hero is painted out of the hull layer and Kael's M3 stand sprite stands at the rail. The sail layer is repainted from `farshore-side.png` (his compass rose), a brass Wayglass rose covers the eye on the bow, and his ward is a ship's wheel tethered to his buckler hand, no longer a trident shield. `tests/asset-manifest.test.mjs` checks the repaint's provenance.
- The Hushbloom's sprite fallback (shown only until his 3D cast loads) uses his M3 run sprite, not the 2026-11 bronze hoplite.

**Greek ornaments replaced in code:**

| Was | Now |
|---|---|
| Trident (menu crest, header) | `WayglassMark`, the compass in its ring; also the favicon |
| LaurelWreath (victory crown on results, Rescue Race, Lotus Hunt) | `WayglassCrown`, two rings and eight compass points |
| LaurelBranch (voyage map, menu pages, CTAs) | `WaveCrest` |
| Helmet | `WheelMark`, a ship's wheel |
| HUD Laurel and Meander | Wave crests |
| Meander bands in the Hollow, the Hall, the viewport frame, the online key and the controls card | Brass rope bands and Wayglass stars (`src/lib/render/farshore-ornament.ts`) |
| Laurel banners in the Hall | Compass roses |
| Laurel relics in the Hushbloom | Wayglass charms |
| The Ω on the Hushbloom rowboat's sail | A compass rose |
| Broken marble columns and amphorae on the Hushbloom shore | Rope-lashed mooring posts, rope coils and iron-hooped casks |

**Browser check** on the dev server at 1366 × 633 (headless Edge), no page errors:
- the Hollow, run and posed front, three-quarter, low and back;
- the Choir Narrows (lanes on the strings);
- the Conservatory (five distinct brews);
- the Hall of Twelve Rings;
- the Gullet Strait;
- the Hushbloom round;
- the main menu.

**Still showing the old look in play:**
- the Hushbloom cast apart from Kael (§5), and the Gullet's Vhorrak heads and the ship's scroll stern, which come from the reference painting (§6);
- the classical architecture built in code: the Hall's colonnade and chequered marble floor, the Hollow's fluted columns, and the Forgotten Shore and Saltspire buildings (§10);
- the shipyard's owl and trident sails and the Prologue's bronze owl, which wait on [BRANDING-AUDIT.md](BRANDING-AUDIT.md) §5;
- the Thornwarden (§9).
