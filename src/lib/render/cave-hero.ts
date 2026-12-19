// Kael in the cave: the rigged runner, driven by the Farshore Motion Engine
// from the cave engine's state. His coat tails and sword swing on springs
// (coat-dynamics.ts); a cool rim and a mostly neutral fill keep the indigo
// coat reading against the cave's orange light.
//
// The world (cave-world.ts) owns placement and keeps its flat hero card as
// the fallback: until the rig has loaded, or if it never does, the card runs
// as before. Nothing here reads back into the simulation.

import * as THREE from "three";
import { CAVE_RUNNER, CameraMotion, clamp01, smoothTo } from "../../engine/animation/index.ts";
import { loadGltf, loadMotionLibrary, characterUrl } from "../../engine/animation/three/character-library.ts";
import { CharacterRig } from "../../engine/animation/three/character-rig.ts";
import { JUMP_MS, SLIDE_MS, type CaveState } from "../encounters/cave-runner.ts";
import { HERO } from "../lore/names.ts";

/** The engine state, advanced to this display frame (see CaveWorld.render). */
export type CaveView = {
  /** Odysseus' x in lane units, z lead in metres (how far the view runs ahead of the last commit). */
  laneX: number;
  lead: number;
  /** ms of jump and slide left, and whether the run is advancing. */
  jump: number;
  slide: number;
  running: boolean;
};

const HURT = new THREE.Color(0xff3020);
/** The rim's strength in the cave, and how much of the zone's warm tint his fill keeps. */
const RIM = 0.5;
const FILL = 0.34;
const FILL_TINT = 0.3;
/** Odysseus' height in world metres: the painted card's figure stands about this tall. */
const HEIGHT = 2.05;

export class CaveHero {
  rig: CharacterRig | null = null;
  failed = false;
  readonly camera = new CameraMotion({ bob: 0.035, sway: 0.02, maxFov: 5 });
  private disposed = false;
  private speed = 0;
  private lastX: number | null = null;
  private lastLift: number | null = null;

  constructor(scene: THREE.Scene, simulateCoat: boolean) {
    Promise.all([loadGltf(characterUrl("odysseus")), loadMotionLibrary()])
      .then(([gltf, library]) => {
        if (this.disposed) return;
        const rig = new CharacterRig(gltf, library, CAVE_RUNNER, {
          height: HEIGHT,
          tintable: true,
          simulateCoat,
          rim: RIM,
        });
        // He runs away from the camera, down -z.
        rig.root.rotation.y = Math.PI;
        scene.add(rig.root);
        this.rig = rig;
      })
      .catch(error => {
        this.failed = true;
        console.warn(`${HERO.first} could not be loaded; the painted runner stands in.`, error);
      });
  }

  /** The rig is in, or will never be: either way the cave can open. */
  get settled() {
    return !!this.rig || this.failed;
  }

  /**
   * Feed one display frame of engine state to the rig. `x` is his world x,
   * `lift` his jump height; `dt` is real seconds, frozen through hit-stop
   * and pause so a hit lands as a held frame.
   */
  update(s: CaveState, view: CaveView, x: number, lift: number, dt: number, paused: boolean) {
    const rig = this.rig;
    if (!rig) return;
    const input = rig.input;
    input.dt = dt;
    // The engine's clock stops when the run ends, and with it the hit-stop of
    // a final blow: past the end, only a pause holds him.
    input.frozen = paused || (s.hitstop > 0 && !s.done);
    // He stands at the line through the countdown, gathers speed when the run
    // starts, and slows to a halt once it is over.
    const target = view.running && !s.done ? s.speed : 0;
    if (!input.frozen) this.speed = smoothTo(this.speed, target, s.done ? 0.45 : 0.22, dt);
    input.speed = this.speed;
    // Sideways speed in his own frame: he faces -z, so his local +x is world -x.
    if (this.lastX !== null && dt > 0 && !input.frozen) input.lateral = -(x - this.lastX) / dt;
    else if (!input.frozen) input.lateral = 0;
    // The cloth feels the lane change and the jump, not the view's catch-up between commits.
    rig.velocity.set(-input.lateral, this.lastLift !== null && dt > 0 ? (lift - this.lastLift) / dt : 0, 0);
    rig.velocityGiven = true;
    this.lastX = x;
    this.lastLift = lift;
    // Until the commit that lands him arrives, he stays at the end of the jump: reaching for the floor.
    input.air = s.jump > 0 ? Math.min(0.999, 1 - view.jump / JUMP_MS) : -1;
    input.slide = s.slide > 0 ? Math.min(0.999, 1 - view.slide / SLIDE_MS) : -1;
    input.landStamp = s.landedAt;
    input.hitStamp = s.struckAt;
    input.hitKind = s.struckBy ?? "block";
    input.terminal = s.done ? (s.won ? "victory" : "death") : "none";
    rig.root.position.set(x, lift, -view.lead);
    rig.update();
  }

  /** The hurt flash and the invulnerable ghosting, as the card had them; `mood` is the zone's hero tint. */
  tint(s: CaveState, now: number, mood: THREE.Color) {
    const rig = this.rig;
    if (!rig) return;
    rig.setNeutralFill(mood, FILL, FILL_TINT);
    // The run's clock stops when it ends: the last hit's flash then fades on real time.
    if (!s.done) this.doneAt = -1;
    else if (this.doneAt < 0) this.doneAt = performance.now();
    const after = s.done ? clamp01(1 - (performance.now() - this.doneAt) / 420) : 1;
    const struck = clamp01(1 - (s.elapsed - s.struckAt) / 420) * after;
    // Invulnerable, he blinks; but not while he falls or stands in the daylight.
    const ghost = !s.done && s.invulnerable > 0 && Math.floor(now / 90) % 2 === 1;
    rig.setTint(s.struckAt > 0 && struck > 0 ? HURT : null, struck * 0.55, ghost ? 0.4 : 1);
  }

  private doneAt = -1;

  /** A retry restarts every stamp. */
  reset() {
    this.rig?.reset();
    this.speed = 0;
    this.lastX = null;
    this.lastLift = null;
  }

  dispose() {
    this.disposed = true;
    this.rig?.dispose();
    this.rig = null;
  }
}
