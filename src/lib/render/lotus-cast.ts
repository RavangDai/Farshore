// The Land of the Lotus-Eaters' cast as rigged characters: Odysseus, the
// sailor he leads home, the crew still dazed by the lotus, the crew walking
// down to the boat, and the Lotus Wardens, all driven by the Farshore Motion
// Engine from what the scene already knows (each figure's glide between
// tiles) and what the engine decides (each warden's errand).
//
// The world (lotus-world.ts) keeps its billboards as the fallback until the
// cast has loaded, or if it never does. Nothing here reads back into the game.

import * as THREE from "three";
import {
  LOTUS_CREW,
  LOTUS_HERO,
  LOTUS_WARDEN,
  Pace,
  Trail,
  createWardenTrack,
  errandFromLabel,
  smoothTo,
  spring,
  springAngle,
  updateWarden,
  type MotionProfile,
  type Spring,
  type WardenErrand,
  type WardenTrack,
} from "../../engine/animation/index.ts";
import { characterUrl, loadGltf, loadMotionLibrary, type MotionLibrary } from "../../engine/animation/three/character-library.ts";
import { CharacterRig } from "../../engine/animation/three/character-rig.ts";
import { lotusStaff } from "../../engine/animation/three/costumes.ts";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";

/** The slice of the world's view the cast reads. */
export type CastView = {
  hero: { x: number; y: number; blink: boolean; carrying: boolean; hurt: number };
  wardens: { x: number; y: number }[];
  /** Each warden's errand, as the campaign engine names it; or the race garden's one label for all. */
  wardenModes?: readonly string[];
  wardenLabel?: string;
  /** Milliseconds between a warden's steps. */
  wardenStepMs?: number;
  sailors: { x: number; y: number }[];
  rescued: number;
  hits: number;
  done: boolean;
  won: boolean;
};

export type CastFrame = {
  /** Real seconds since the last frame, even in reduced motion: legs keep walking, the camera does not. */
  dt: number;
  still: boolean;
  quality: "cinematic" | "balanced" | "lite";
  victory: number;
};

type Light = (x: number, z: number) => { r: number; g: number; b: number };

type Actor = {
  rig: CharacterRig;
  yaw: Spring;
  x: number;
  z: number;
  speed: number;
  /** Distance covered this frame (0 on a teleport). */
  step: number;
  blob: THREE.Mesh;
  placed: boolean;
};

type Warden = Actor & { track: WardenTrack; tip: THREE.Object3D; disposeProp: () => void; mode: WardenErrand; pace: Pace };
type Boarder = Actor & { born: number };

const HURT = new THREE.Color(0xff3a30);
/** Seconds a rescued sailor takes down the dock, then to step aboard and fade into the boat. */
const WALK_DOCK = 1.6;
const STEP_ABOARD = 0.5;
const _fill = new THREE.Color();

export class LotusCast {
  ready = false;
  failed = false;
  private group: THREE.Group;
  private shadowTex: THREE.Texture;
  private blobGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private blobMaterial: THREE.MeshBasicMaterial;
  private assets: { hero: GLTF; sailor: GLTF; warden: GLTF; library: MotionLibrary } | null = null;
  private hero: Actor | null = null;
  private follower: Actor | null = null;
  private followerOn = false;
  private trail = new Trail(256, 0.03);
  private sample = { x: 0, z: 0 };
  private wardens: Warden[] = [];
  private sailors: Actor[] = [];
  private boarders: Boarder[] = [];
  private lastRescued = -1;
  private lastHits = -1;
  private lastCarrying = false;
  private interacts = 0;
  private clock = 0;
  private quality: CastFrame["quality"];
  private disposed = false;
  /** Footfalls of the last update, for footstep sound: where, and how loud (the first `stepCount` are live). */
  readonly steps = Array.from({ length: 8 }, () => ({ x: 0, z: 0, intensity: 0 }));
  stepCount = 0;

  constructor(group: THREE.Group, shadowTex: THREE.Texture, quality: CastFrame["quality"]) {
    this.group = group;
    this.shadowTex = shadowTex;
    this.quality = quality;
    this.blobMaterial = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.8 });
    Promise.all([loadGltf(characterUrl("odysseus", "lod1")), loadGltf(characterUrl("sailor", "lod1")), loadGltf(characterUrl("warden", "lod1")), loadMotionLibrary()])
      .then(([hero, sailor, warden, library]) => {
        if (this.disposed) return;
        this.assets = { hero, sailor, warden, library };
        this.ready = true;
      })
      .catch(error => {
        this.failed = true;
        console.warn("The garden cast could not be loaded; the painted figures stand in.", error);
      });
  }

  private make(source: GLTF, profile: MotionProfile, height: number, hero: boolean): Actor {
    const shadows = this.quality !== "lite";
    const rig = new CharacterRig(source, this.assets!.library, profile, {
      height,
      castShadow: shadows,
      tintable: true,
      simulateCoat: this.quality !== "lite",
      rim: hero ? 0.4 : 0,
    });
    this.group.add(rig.root);
    const blob = new THREE.Mesh(this.blobGeometry, this.blobMaterial);
    blob.scale.set(0.5 * height, 1, 0.34 * height);
    blob.renderOrder = 1;
    this.group.add(blob);
    return { rig, yaw: spring(0), x: 0, z: 0, speed: 0, step: 0, blob, placed: false };
  }

  /**
   * Walk an actor to (x, z): its speed is what it covered this frame, its
   * facing turns toward where it is going, and a jump of more than half a
   * tile (a respawn, a retry) is a teleport, not a sprint.
   */
  private move(a: Actor, x: number, z: number, dt: number, tau: number) {
    const dx = x - a.x;
    const dz = z - a.z;
    const d = Math.hypot(dx, dz);
    const teleport = !a.placed || d > 0.6;
    const v = teleport || dt <= 0 ? 0 : d / dt;
    if (!teleport && d > 1e-4) springAngle(a.yaw, Math.atan2(dx, dz), 0.07, dt);
    a.speed = teleport ? 0 : smoothTo(a.speed, v, tau, dt);
    a.step = teleport ? 0 : d;
    a.x = x;
    a.z = z;
    a.placed = true;
    a.rig.root.position.set(x, 0, z);
    a.rig.root.rotation.y = a.yaw.value;
    // World tiles a second, in the rig's own metres a second.
    a.rig.input.speed = a.speed / a.rig.unit;
    a.rig.input.dt = dt;
    a.blob.position.set(x, 0.013, z);
    return teleport;
  }

  /** Light a figure the way the billboards were: the moon and nearby torches tint its self-light. */
  private light(a: Actor, light: Light, intensity: number, keep = 1) {
    const l = light(a.x, a.z);
    if (keep < 1) a.rig.setNeutralFill(_fill.setRGB(l.r, l.g, l.b), intensity, keep);
    else a.rig.setFill(_fill.setRGB(l.r, l.g, l.b), intensity);
  }

  /** Queue an actor's footfalls this frame, `weight` setting how loud they are against Odysseus' own. */
  private collect(a: Actor, weight: number) {
    if (!a.rig.footfalls || weight < 0.05) return;
    const n = (a.rig.footfalls & 1 ? 1 : 0) + (a.rig.footfalls & 2 ? 1 : 0);
    for (let i = 0; i < n && this.stepCount < this.steps.length; i++) {
      const step = this.steps[this.stepCount++];
      step.x = a.x;
      step.z = a.z;
      step.intensity = a.rig.footfallIntensity * weight;
    }
  }

  update(view: CastView, f: CastFrame, light: Light, dock: { x: number; z: number; dirX: number; dirZ: number }, boat: THREE.Vector3 | null) {
    if (!this.assets) return;
    const dt = f.dt;
    this.clock += dt;
    this.stepCount = 0;
    const a = this.assets;

    // --- Odysseus ---------------------------------------------------------------
    // He faces the camera (+z) until he first moves.
    // Taller than a tile is wide, like the painted figures: a top-down view needs the bulk to read.
    if (!this.hero) this.hero = this.make(a.hero, LOTUS_HERO, 1.22, true);
    const hero = this.hero;
    if (this.lastHits < 0) this.lastHits = view.hits;
    const h = hero.rig.input;
    if (view.hits > this.lastHits) {
      h.hitStamp++;
      h.hitKind = "caught";
    }
    this.lastHits = view.hits;
    const teleported = this.move(hero, view.hero.x, view.hero.y, dt, 0.2);
    if (teleported) this.trail.reset(hero.x, hero.z);
    else this.trail.push(hero.x, hero.z);
    // Freeing a sailor: he reaches down and pulls them up.
    if (view.hero.carrying && !this.lastCarrying) h.interactStamp = ++this.interacts;
    h.terminal = view.done ? (view.won ? "victory" : "death") : "none";
    hero.rig.update();
    hero.rig.root.visible = hero.blob.visible = !(view.done && view.won && f.victory > 0.5);
    // Kael keeps more of his own colour than the garden's light would give him.
    this.light(hero, light, 0.4, 0.55);
    hero.rig.setTint(view.hero.hurt > 0.01 ? HURT : null, view.hero.hurt * 0.6, view.hero.blink && !view.done ? 0.35 : 1);
    this.collect(hero, 1);

    // --- The sailor he leads home -------------------------------------------------
    if (view.hero.carrying) {
      if (!this.follower) this.follower = this.make(a.sailor, LOTUS_CREW, 1.1, false);
      const fl = this.follower;
      if (!this.followerOn) {
        // Freed where he stood: on the tile Odysseus has just reached.
        fl.placed = false;
        this.move(fl, hero.x, hero.z, dt, 0.1);
        fl.rig.reset();
        this.followerOn = true;
      }
      // He walks the path Odysseus walked, three quarters of a tile behind:
      // never through a wall, and never quicker than he can run.
      this.trail.sample(0.78, this.sample);
      const dx = this.sample.x - fl.x;
      const dz = this.sample.z - fl.z;
      const d = Math.hypot(dx, dz);
      const reach = Math.min(d, 7.5 * dt);
      const k = d > 1e-5 ? reach / d : 0;
      this.move(fl, fl.x + dx * k, fl.z + dz * k, dt, 0.2);
      fl.rig.root.visible = fl.blob.visible = true;
      fl.rig.update();
      this.light(fl, light, 0.42);
      fl.rig.setTint(null, 0, view.hero.blink ? 0.35 : 1);
      this.collect(fl, 0.6);
    } else if (this.follower) {
      this.follower.rig.root.visible = this.follower.blob.visible = false;
      this.followerOn = false;
    }
    this.lastCarrying = view.hero.carrying;

    // --- Crew still among the lotus -------------------------------------------------
    while (this.sailors.length < view.sailors.length) {
      const s = this.make(a.sailor, LOTUS_CREW, 1.1, false);
      // Swaying where the lotus left them.
      s.rig.input.idleClip = "dazed";
      // Some turned toward the sea, some toward the blooms.
      s.yaw.value = (this.sailors.length % 2 ? 0.5 : -0.4) + this.sailors.length * 0.7;
      this.sailors.push(s);
    }
    this.sailors.forEach((s, i) => {
      const at = view.sailors[i];
      s.rig.root.visible = s.blob.visible = !!at;
      if (!at) return;
      s.placed = false;
      this.move(s, at.x, at.y, dt, 0.3);
      s.rig.update();
      this.light(s, light, 0.4);
    });

    // --- Crew walking down to the boat --------------------------------------------------
    if (this.lastRescued < 0) this.lastRescued = view.rescued;
    for (; this.lastRescued < view.rescued; this.lastRescued++) {
      const b = this.make(a.sailor, LOTUS_CREW, 1.0, false) as Boarder;
      // A second sailor home at once follows a step behind the first.
      b.born = this.clock + 0.35 * (view.rescued - this.lastRescued - 1);
      this.boarders.push(b);
    }
    this.lastRescued = view.rescued;
    for (const b of this.boarders) {
      if (!b.rig.root.visible && b.placed) continue;
      // Down the dock with a real walk, then a step aboard: the boat is a
      // painted card, so he dissolves into it rather than sitting in it.
      const t = Math.max(0, this.clock - b.born);
      const k = Math.min(1, t / WALK_DOCK);
      const aboard = boat ? Math.min(1, Math.max(0, (t - WALK_DOCK) / STEP_ABOARD)) : 0;
      // The dock's planks run out about 2.3 tiles from the gate; the boat lies at 2.75.
      const d = 2.2 * k;
      let x = dock.x + dock.dirX * d;
      let z = dock.z + dock.dirZ * d;
      if (boat && aboard > 0) {
        x += (boat.x - x) * aboard * 0.8;
        z += (boat.z - z) * aboard * 0.8;
      }
      this.move(b, x, z, dt, 0.15);
      b.rig.update();
      b.rig.setTint(null, 0, 1 - aboard);
      b.rig.root.visible = b.blob.visible = aboard < 1;
      b.blob.visible = b.blob.visible && aboard < 0.5;
      this.light(b, light, 0.36);
      this.collect(b, 0.35);
    }

    // --- The Lotus Wardens ------------------------------------------------------------
    while (this.wardens.length < view.wardens.length) {
      const actor = this.make(a.warden, LOTUS_WARDEN, 1.25, false);
      const staff = lotusStaff(actor.rig);
      this.wardens.push({ ...actor, track: createWardenTrack(), tip: staff.tip, disposeProp: staff.dispose, mode: "patrol", pace: new Pace() });
    }
    // A warden steps a tile, then waits for its next step: its legs keep the
    // pace of the whole step period, not the stop and start of each glide.
    const window = Math.min(1.6, Math.max(0.3, (view.wardenStepMs ?? 600) / 1000));
    this.wardens.forEach((w, i) => {
      const at = view.wardens[i];
      w.rig.root.visible = w.blob.visible = !!at;
      if (!at) return;
      if (this.move(w, at.x, at.y, dt, 0.35)) w.pace.reset();
      w.pace.push(w.step, dt);
      w.speed = smoothTo(w.speed, w.pace.speed(window), 0.12, dt);
      w.rig.input.speed = w.speed / w.rig.unit;
      const mode = view.wardenModes?.[i] ? (view.wardenModes[i] as WardenErrand) : errandFromLabel(view.wardenLabel);
      const input = w.rig.input;
      updateWarden(w.track, mode, w.speed > 0.4, dt, input);
      // Spotting him: a startle before the chase.
      if (input.hitStamp !== w.track.alerts) {
        input.hitStamp = w.track.alerts;
        input.hitKind = "alert";
      }
      w.mode = mode;
      w.rig.update();
      this.light(w, light, 0.38);
      // Wardens are heard as they close in: a warning, and no clatter from across the garden.
      this.collect(w, 0.75 * Math.max(0, 1 - Math.hypot(w.x - hero.x, w.z - hero.z) / 5));
    });
  }

  /** Where warden `i`'s staff crown is, for its glow; false until it exists. */
  wardenTip(i: number, out: THREE.Vector3) {
    const w = this.wardens[i];
    if (!w || !w.rig.root.visible) return false;
    w.tip.getWorldPosition(out);
    return true;
  }

  /** Above warden `i`'s head, for its alarm eye. */
  wardenHead(i: number, out: THREE.Vector3) {
    const w = this.wardens[i];
    if (!w || !w.rig.root.visible) return false;
    w.rig.bones.head.getWorldPosition(out);
    out.y += 0.28;
    return true;
  }

  /** What warden `i` is doing, for the dev hook and tests. */
  wardenActivity(i: number) {
    return this.wardens[i]?.track.activity ?? null;
  }

  /** Motion snapshot for the development hook. */
  snapshot() {
    const pose = (a: Actor | null) => a && { state: a.rig.pose.state, speed: +a.speed.toFixed(2), cadence: +a.rig.pose.cadence.toFixed(2), phase: +a.rig.pose.phase.toFixed(3), yaw: +a.yaw.value.toFixed(2), feet: [+a.rig.feet.left.y.toFixed(3), +a.rig.feet.right.y.toFixed(3)] };
    return {
      hero: pose(this.hero),
      follower: this.followerOn ? pose(this.follower) : null,
      wardens: this.wardens.map(w => ({ ...pose(w), mode: w.mode, activity: w.track.activity })),
      sailors: this.sailors.filter(s => s.rig.root.visible).length,
      boarders: this.boarders.map(b => (b.rig.root.visible ? b.rig.pose.state : "aboard")),
    };
  }

  dispose() {
    this.disposed = true;
    const all: Actor[] = [...(this.hero ? [this.hero] : []), ...(this.follower ? [this.follower] : []), ...this.sailors, ...this.boarders, ...this.wardens];
    for (const w of this.wardens) w.disposeProp();
    for (const actor of all) {
      actor.rig.dispose();
      actor.blob.removeFromParent();
    }
    this.blobGeometry.dispose();
    this.blobMaterial.dispose();
    void this.shadowTex;
  }
}
