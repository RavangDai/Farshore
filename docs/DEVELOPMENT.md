# Farshore development notes: the Motion Engine (Phase 1, 2026-12-09)

Phase 1 replaced the painted cards and billboards of the Cyclops' Cave and the
Land of the Lotus-Eaters with rigged 3D characters driven by the **Farshore
Motion Engine**. Every gameplay rule, timing, hitbox, AI, difficulty and
progression setting is unchanged: the motion layer reads game state and never
writes it. The painted figures stay as the fallback if a model fails to load.

Asset sources, licences and the rebuild steps are in [ASSET_LICENSES.md](ASSET_LICENSES.md).

## Layout

```
src/engine/
  animation/                 renderer-agnostic core: no `three` import
    types.ts                 MotionState, MotionInput (what the game tells the body), MotionPose (what the body does)
    springs.ts               critically damped springs, angle springs, smoothing
    gait.ts                  gait phase from distance travelled; footfalls; cadence caps
    locomotion-blend.ts      1D speed blend (idle/walk/jog/sprint), weights sum to 1
    motion-machine.ts        state choice, crossfades, jump/slide/land staging, reactions, lean/twist/pitch springs
    profiles.ts              CAVE_RUNNER, LOTUS_HERO, LOTUS_CREW, LOTUS_WARDEN: allowed states, clips, tuning
    ai-motion.ts             a Warden's AI errand → activity (patrolling, searching, chasing…) → body style
    trail.ts                 breadcrumb ring buffer: the escorted sailor walks the path Odysseus walked
    pace.ts                  box-averaged speed: a stop-start mover's real pace
    assets.ts                file URLs, the bones the rig drives, the extra idle clips (three-free, for preload)
    three/                   the three.js adapter
      character-library.ts   GLTFLoader + MeshoptDecoder, cached; clip table; foot-plant measurement; additive clips
      character-rig.ts       one character: AnimationMixer driven by MotionPose, procedural layer, tint and fade
      cape.ts                Verlet cloth cape pinned to the upper spine
      costumes.ts            props on bones (the Warden's lotus staff)
  camera/
    camera-motion.ts         gait-synced bob, sprint FOV, landing dip, impact kick (offsets only)

src/lib/render/
  cave-hero.ts               the cave's Odysseus: engine state → MotionInput, hurt flash, finish
  lotus-cast.ts              the garden's cast: hero, escort, dazed crew, boarders, Wardens
```

The cave and garden worlds (`cave-world.ts`, `lotus-world.ts`) own their rigs and
call into these. The rest of the game does not know the Motion Engine exists.

## One frame

1. **Game state.** The round commits engine state about 30 times a second
   (`arcade-round.tsx`). The world reads the latest state every display frame.
2. **Glue.** `cave-hero.ts` or `lotus-cast.ts` turns state into a `MotionInput`:
   - planar speed and lateral speed
   - jump and slide progress (0–1)
   - stamps that change once per event (landed, struck and its kind, interacted)
   - the terminal state (death, victory)
   - `dt`, plus `frozen` for pause and hit-stop

   It reads only state; it never writes it.
3. **MotionMachine** (`motion-machine.ts`) chooses one state from the profile's
   allowed set. Priority: death, victory, full-body reaction, slide, jump or fall,
   land, then locomotion (idle, walk, run, sprint, strafe). It then sets clip
   weights and times, layers upper-body hit reactions additively, and springs the
   lean, twist, sprint pitch, body drop, head scan and cheer.
4. **CharacterRig** (`character-rig.ts`) applies the pose:
   - Mixer actions run at `timeScale` 0. Weights and times are set by hand, so the
     legs follow the gait rather than the clock.
   - A procedural layer adds lean, twist and pitch on the spine, head steadying,
     head scan and raised arms.
   - It reports each foot's world position and the frame's footfalls.
5. **Outputs.**
   - Footfalls make dust (`cave-world.ts` `footDust`) and footstep sounds.
     The sounds go through `onFootstep` → `arcade-round.tsx` → the next audio
     frame, and the surface is stone, sand or wood.
   - `CameraMotion` turns the gait phase, landings and hits into camera offsets.

### Rules the code keeps

- **Delta time throughout.** Speeds are per second, and springs use half-lives. Nothing assumes 60 Hz.
- **No React state per frame.** Worlds hold rigs in plain objects. The dev hook reads them on demand.
- **No allocation per frame in the motion path.** Every vector is scratch or preallocated: the input, pose, trail and pace rings, and the footstep pool of eight.
- **Only supported states activate.** A profile lists its states, and the machine never enters one outside that list. The cave runner cannot crouch; a Warden never slides.
- **Reduced motion keeps limbs.** In still mode the camera bob, FOV and shake are off, but legs still walk. The garden passes real time as `motionDt` even though its scene `dt` is 0 in still mode. A still screen should not show frozen legs.
- **Fallback.** Until the models load, or if they never do, the card and billboards are drawn as before. The worlds announce "ready" only once the rigs have loaded, with a 12 s limit.

## Gait: legs that match the ground

- Phase advances by `speed · dt / metresPerCycle`. Each locomotion clip carries
  its stride (`metresPerCycle`, measured at build time), and the blend mixes strides
  the same way it mixes weights.
- Clip time is `phase` mapped through the clip's measured left-foot plant, so
  every locomotion clip plants the same foot at the same phase.
- Cadence is capped (`maxCadence`). Faster than that, the stride lengthens instead.
- The cave runs at arcade speed (15–28 m/s). `speedScale` 2.6 reads it as a human
  sprint (6–11 m/s) at 1.2–1.5 strides a second. The world still moves at the
  real speed; only the legs are scaled.
- Footfalls fire when the phase crosses each foot's plant, so dust and sound land
  on the frame the foot does.

## The cave: smoothing between commits

The engine commits about 30 times a second. To keep the run smooth at 60 to 90 fps,
`cave-world.ts` predicts between commits (`advanceView`):

- distance advances at the current speed for up to 40 ms
- the lane eases toward its target
- the jump and slide timers count down

The prediction moves the hero and the camera, never the world, and every
commit corrects it. Rules and hitboxes use the committed state only.

## The garden: speeds from glides

Odysseus glides one tile in 170 ms, so his speed is continuous while a key is
held. Wardens step one tile and then wait for their next step, from 250 to 1050 ms
depending on difficulty and stage. Their instantaneous speed would stop and start
the legs on every tile, so `Pace` averages each Warden's distance over exactly
one step period (`wardenStepMs`): a steady walk or run at the true average speed.

Warden bodies follow the AI's own errand (`wardenModes`, or `debug.state` in
the trained garden):

| Errand | Activity | Body |
|---|---|---|
| patrol | patrolling | walk, light head sweep |
| search | searching | walk with a head scan; lantern stance when still |
| pursuit / intercept | chasing | run with a forward lean; startle on entering the chase |
| guard | guarding | spell-ready stance, slow scan |
| (search → patrol) | returning | walk with a scan for 1.5 s |

The escorted sailor follows the `Trail` 0.78 tiles behind Odysseus, so he only
walks where Odysseus walked and never cuts through a hedge. Rescued sailors walk
the dock and fade into the boat. The boat is a painted card, so a 3D figure
cannot sit inside it.

**Diagonal input.** Holding two directions in the campaign garden alternates
the axis step by step, and slides along a wall when one axis is blocked
(`arcade-round.tsx`). Holding one direction behaves as before. The Rescue Race
and Lotus Hunt are untouched.

## Adding things

**A clip.** Add it to the `CLIPS` table in `scripts/build-character-assets.mjs`
(canonical name → `[pack, source clip]`; a source ending `_Loop` loops), rebuild,
and run `npm test`. The build measures each clip's stride from the source's
root motion and stores it with the loop flag in the clip's `extras`.

**A character.** Pick an outfit, head and hair from the packs (the same
skeleton), add an entry to the build script, rebuild, and add its URL to
`MOTION_ASSETS` for the trials that need it. The asset test checks it has every
bone in `RIG_BONES`.

**A behaviour.**
1. Add a profile in `profiles.ts`: its allowed states, locomotion clips, reactions and tuning.
2. Drive it from a glue module that builds `MotionInput` from your game state.
3. Unit-test the state timeline with `MotionMachine` directly. No three.js is needed (see `tests/motion-engine.test.mjs`).

## Checks

- `npm test` runs all suites, including:
  - `tests/motion-engine.test.mjs`: gait, blend, state timelines, reactions, Warden table, trail, pace and camera.
  - `tests/character-assets.test.mjs`: manifest, sha256, licences, budget, clips and bones.
  - `tests/cave-runner.test.mjs`: hit kinds are stamped for the renderer.
- In development, `window.__motion()` returns the live rigs' state:
  - the cave: state, gait phase, cadence, lean, foot heights, active layers, draw calls, triangles and shader programs
  - the garden: the hero, the escort, every Warden's errand and activity, and the boarders

  It pairs with `window.__round.state()` (engine state) and `window.__farshore.play(trial)`.
- Browser verification used headless Edge on the real GPU with `playwright-core`.
  It sampled `__motion` over time to check that feet alternate, cadence rises with
  speed, Warden activity matches the engine's errands, and footstep sounds are
  played (`__farshoreAudioLog`). The before and after screenshots are in
  `docs/screenshots/phase1-motion/`.

## Pitfalls met

- **three's `PropertyMixer` writes a bone only when its mixed value changes.**
  Procedural rotations added after `mixer.update` therefore accumulate frame on
  frame: the runner slowly hunched over. `CharacterRig` restores the sampled pose
  of the bones it touches before each update.
- **CSP and GLB textures.** `GLTFLoader` fetches embedded images as `blob:` URLs
  through `ImageBitmapLoader`, which `connect-src` blocks. A loader plugin swaps
  in `TextureLoader`, which goes through `img-src`, which allows `blob:`. The CSP is unchanged.
- **Shader variants mid-play.** Switching `alphaHash` on for the invulnerability
  blink compiled a new program for every material at the first hit (a 0.67 s
  stall). Fades now use an alpha hash that is on from the start, and the textures
  have no alpha of their own.
- **The engine clock stops when a run ends.** A final blow's hit-stop never
  counted down, so the death clip never faded in. Past the end, only a pause freezes him.
- **Billboards and 3D.** A painted card tilted to the camera cannot hide a 3D
  figure "inside" it without the sea hiding it too: the rescued crew fade aboard instead.
- **Test rounds and the database.** Rounds played in a browser test are saved as
  guest rounds in MongoDB. Test scripts should answer `/api/attempts` locally
  (as the "not configured" 503) to keep them out.

## Performance

Measured with headless Edge on the Intel Arc iGPU (1366×768, cinematic quality),
10 s per trial. The display caps delivery at about 90 Hz, so CPU time per frame
shows the headroom:

| | Frame time before | Frame time after | CPU per frame (after) | Draw calls / triangles (after) |
|---|---|---|---|---|
| Cyclops' Cave | 11.16 ms avg, p95 11.2 | 11.21 ms avg, p95 11.2 | 3.3 ms avg, p95 5.0 | 199 / 53k |
| Lotus garden | 11.27 ms avg, p95 11.2 | 11.32 ms avg, p95 11.3 | 4.5 ms avg, p95 6.7 | 275 / 354k |

The motion path allocates nothing per frame. On the lite quality tier the cape
hangs rigid (no simulation) and characters cast no shadows.

## Phase 2 note

The motion core does not import `three`, so a Babylon.js adapter for the open
world could reuse the state machine, gait, blend, profiles, AI mapping and camera
motion, with only a new `three/`-style adapter. The existing trials stay on three.js.
