# The crossing's cast

The Gale Reaches crossing has its own people: a close-up Kael and nine crew,
built from CC0 MakeHuman data in Blender and fitted to the game's 65-bone
skeleton, so the shared motion library drives them.

| File | Who | Station |
| --- | --- | --- |
| `kael.glb` | Kael, close-up variant | walks to the prow, reads the stones |
| `oarsman.glb`, `oarswoman.glb`, `veteran.glb`, `youth.glb` | four rowers | every other bench of a side |
| `helmsman.glb` | old helmsman | the steering oar on the castle |
| `rigger.glb` | rope handler | the halyard at the mast |
| `navigator.glb` | navigator with an astrolabe | the castle |
| `lookout.glb` | lookout | the bow |
| `cook.glb` | ship's cook | lashing the tarp over the aft cargo |

`vessaline.glb` is built the same way, for the Glass Conservatory trial. Kael
and the glass crew there are the game's own `odysseus.glb` and `sailor.glb`.

The files are in `public/assets/characters/cast/`, with `cast-manifest.json`
(size, SHA-256, licence) and one shared set of costume and hair textures.
The other crossings and the rest of the game keep their characters
(`odysseus.glb`, `sailor.glb`).

## Rebuilding

Needs Blender 4.5 with the MPFB 2 extension in the profile named by
`BLENDER_USER_RESOURCES`, and the CC0 `makehuman_system_assets` pack
unpacked under `.tmp/asset-sources/mpfb/unpacked/` (or `--assets`).

```sh
blender --background --python scripts/cast/build.py -- --only kael oarsman --preview
node scripts/cast/pack.mjs
node --test --experimental-strip-types tests/cast.test.mjs tests/voyage-m45.test.mjs
```

`build.py` writes `.tmp/cast/<name>.glb` and its textures; `--preview` renders
Cycles stills into `.tmp/cast/preview/`. Without `--only` it builds everyone.
`pack.mjs` writes the game's files.

## How a body is made

1. `body.py`: MPFB's human with the `game_engine` rig, shaped by the targets in
   `specs.py`; expression and gaze shape keys; `_belly` for a round stomach.
2. `paint.py`: the skin painted from the face's landmarks (tone, age, weather,
   stubble, the scalp under the hair).
3. `outfits.py` and `garments.py`: costumes modelled round the body (coats,
   tunics, kilts, wraps, boots, sandals, belts, the Wayglass).
4. `hair.py`: hair, beards, braids and buns as alpha-tested strand cards.
5. `pack.mjs`: re-bases the rig onto the game's joint orientations (armature
   `CastArmature`), thins the crew's meshes for their distance (`DETAIL`) and
   the rowers' hair cards, keeps Kael whole, and meshopt-compresses. It also
   writes each rower's far version (`<name>-far.glb`): under half the
   triangles, fewer hair cards, no lashes and no morphs. Its cloth keeps its
   open edges: collapsing them tore shirts and kilts in the oar shot. The LOW
   and MEDIUM tiers seat those; LOW also seats the four hands its shots show,
   in a far version that keeps more.

## At run time

- `engine/voyage/cast.ts` (`CastWardrobe`) replaces every `cast-*` material
  with one shared PBR material, so the whole crew costs one set of textures.
- A `CastArmature` rig refits the motion library's hip track to the body's own
  leg length (`Rig.legScale`), so feet meet the deck.
- Morph targets: `Blink`, `Squint`, `Concern`, `WindSet`, `Smile`,
  `MouthOpen`; eyes `LookLeft`, `LookRight`, `LookDown`. Weights never go to
  exactly zero: that would make Babylon rebuild the face's shaders mid-film.

## Budgets (tests/cast.test.mjs, tests/voyage-m45.test.mjs)

Rowers at most 40,000 triangles (far rowers 15,000), deck hands 52,000, Kael
130,000. What any one tier downloads for the crossing (headland, deck
fittings, shore field and cast) stays under 12 MiB.
