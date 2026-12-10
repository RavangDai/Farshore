// The townspeople, all together: each is a rig (the body), a brain (the
// state machine), a crowd agent (where it walks, steered around everybody
// else and the player), and a kinematic capsule the player cannot walk
// through. Reusable: a region hands in definitions, spots and models.
//
// Cost control: bodies far from the camera pose at a lower rate and vanish
// past a distance; brains and agents keep running (they are cheap), so the
// town goes on when you look away.

import type { Scene } from "@babylonjs/core/scene";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { CrowdAgent } from "recast-navigation";
import type { PhysicsManager } from "../../engine/world/physics/physics-manager.ts";
import { NpcBrain, type NpcState, type RoutineStop } from "./npc-brain.ts";
import { NpcRig, type MotionLibrary } from "./npc-rig.ts";
import type { Navigation } from "./navigation.ts";

export type Spot = { x: number; y: number; z: number; yaw: number };

export type NpcSpec = {
  id: string;
  routine: readonly RoutineStop[];
  walk?: string;
  speed?: number;
};

type Mover = ReturnType<PhysicsManager["addMover"]>;

export type Npc = {
  spec: NpcSpec;
  rig: NpcRig;
  brain: NpcBrain;
  agent: CrowdAgent;
  mover: Mover;
  pos: Vector3;
  yaw: number;
  speed: number;
  state: NpcState;
  /** In a conversation (or served at a stall): the brain holds still and faces the player. */
  talking: boolean;
  greetAt: number;
  target: string | null;
  lastClip: string;
  /** Distance to the camera last frame. */
  distance: number;
  /** Casting a shadow now (near the camera only). */
  casting: boolean;
};

/** Townspeople cast shadows within this distance of the camera; farther, a shadow is a few pixels. */
export const SHADOW_DISTANCE = 28;
/** Eyes and eyebrows are drawn within this distance of the camera (and always in conversation). */
export const DETAIL_DISTANCE = 16;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class NpcManager {
  readonly people = new Map<string, Npc>();
  private spots: Map<string, Spot>;
  private time = 0;
  private random: () => number;
  /** Counters for the overlay and the reports. */
  recoveries = 0;
  /** Called when a person starts or stops casting a shadow (the region adds or removes the meshes). */
  onCasting: ((npc: Npc, on: boolean) => void) | null = null;
  /** The last recoveries (who, where they were stuck, where they were going): the dev overlay and tests read it. */
  readonly recoveryLog: { id: string; x: number; z: number; spot: string; t: number }[] = [];
  private visibleCount = 0;

  constructor(
    private scene: Scene,
    private nav: Navigation,
    private physics: PhysicsManager,
    spots: Map<string, Spot>,
    private lib: MotionLibrary,
    random: () => number,
  ) {
    this.random = random;
    // Every spot on the mesh (a spot the mesh cannot reach is reported, not silently used).
    this.spots = new Map();
    for (const [id, s] of spots) {
      const p = nav.snap(s, 2.5);
      if (!p) {
        console.warn(`[npc] spot ${id} is not on the navigation mesh`);
        continue;
      }
      this.spots.set(id, { x: p.x, y: p.y, z: p.z, yaw: s.yaw });
    }
  }

  spot(id: string) {
    return this.spots.get(id);
  }

  get spotCount() {
    return this.spots.size;
  }

  /** Add one person: the model is a container (named people) or an instantiation of one. */
  add(spec: NpcSpec, container: AssetContainer, unique: boolean) {
    let roots: import("@babylonjs/core/node").Node[];
    let meshes: AbstractMesh[];
    if (unique) {
      container.addAllToScene();
      roots = container.rootNodes.slice();
      meshes = container.meshes.slice();
    } else {
      const inst = container.instantiateModelsToScene(name => name, false, { doNotInstantiate: true });
      roots = inst.rootNodes;
      meshes = roots.flatMap(r => r.getChildMeshes(false));
    }
    const rig = new NpcRig(this.scene, spec.id, roots, meshes, this.lib);
    const start = spec.routine[0];
    const at = this.spots.get(start.spot);
    if (!at) throw new Error(`${spec.id}: no spot ${start.spot}`);
    const brain = new NpcBrain(spec.routine, this.random);
    const agent = this.nav.addWalker(at, { speed: spec.speed ?? 1.3 });
    const mover = this.physics.addMover(spec.id, 0.3, 1.7);
    mover.teleport(at.x, at.y, at.z);
    const npc: Npc = { spec, rig, brain, agent, mover, pos: new Vector3(at.x, at.y, at.z), yaw: at.yaw, speed: 0, state: brain.state, talking: false, greetAt: 0, target: null, lastClip: "", distance: 0, casting: false };
    rig.place(at.x, at.y, at.z, at.yaw);
    rig.setActivity(start.activity);
    this.people.set(spec.id, npc);
    return npc;
  }

  /** A new day for someone (a named person after the first meeting): keep the current stop if it is in the new loop. */
  setRoutine(id: string, routine: readonly RoutineStop[]) {
    const npc = this.people.get(id);
    if (!npc) return;
    const here = npc.brain.stop.spot;
    const start = Math.max(0, routine.findIndex(s => s.spot === here));
    npc.brain = new NpcBrain(routine, this.random, start);
    npc.spec = { ...npc.spec, routine };
  }

  setTalking(id: string, on: boolean) {
    const npc = this.people.get(id);
    if (npc) npc.talking = on;
  }

  /** A nod, a shake, a call: over whatever the person is doing. */
  gesture(id: string, clip: string) {
    this.people.get(id)?.rig.playGesture(clip);
  }

  /** Each frame. `player` is the hero's feet, `velocity` his, `eye` the camera. */
  update(dt: number, player: Vector3, velocity: Vector3, eye: Vector3) {
    this.time += dt;
    this.nav.update(dt, player, velocity);
    let visible = 0;
    for (const npc of this.people.values()) {
      const a = npc.agent.position();
      const prev = npc.pos.clone();
      npc.pos.set(a.x, a.y, a.z);
      const moved = Math.hypot(npc.pos.x - prev.x, npc.pos.z - prev.z);
      npc.speed = npc.speed + (moved / Math.max(1e-3, dt) - npc.speed) * Math.min(1, dt * 10);
      const stop = npc.brain.stop;
      const spot = this.spots.get(stop.spot);
      const toPlayer = Math.hypot(player.x - npc.pos.x, player.z - npc.pos.z);
      // Senses.
      const arrived = !spot || Math.hypot(spot.x - npc.pos.x, spot.z - npc.pos.z) < 0.5;
      const v = npc.agent.velocity();
      const vlen = Math.hypot(v.x, v.z);
      const ahead = vlen > 0.1 && toPlayer < 1.5 && ((player.x - npc.pos.x) * v.x + (player.z - npc.pos.z) * v.z) / (vlen * Math.max(0.01, toPlayer)) > 0.6;
      const greet = !npc.talking && toPlayer < 3.2 && this.time - npc.greetAt > 45 && (npc.brain.state === "idle");
      if (greet) npc.greetAt = this.time;
      const cmd = npc.brain.update({ dt, arrived, moved, blocked: ahead, talking: npc.talking, greet, lost: false });
      if (cmd.recover && spot) {
        // Back on the mesh at the stop it was heading for.
        this.recoveries++;
        this.recoveryLog.push({ id: npc.spec.id, x: Math.round(npc.pos.x * 10) / 10, z: Math.round(npc.pos.z * 10) / 10, spot: stop.spot, t: Math.round(this.time) });
        if (this.recoveryLog.length > 60) this.recoveryLog.shift();
        npc.agent.teleport(spot);
        npc.mover.teleport(spot.x, spot.y, spot.z);
        npc.pos.set(spot.x, spot.y, spot.z);
      }
      // Where to go.
      if (cmd.target !== npc.target) {
        npc.target = cmd.target;
        const t = cmd.target ? this.spots.get(cmd.target) : null;
        if (t) npc.agent.requestMoveTarget(t);
        else npc.agent.resetMoveTarget();
      }
      npc.agent.maxSpeed = (npc.spec.speed ?? 1.3) * cmd.pace;
      npc.state = cmd.state;
      // Facing.
      let want = npc.yaw;
      if (cmd.face === "player") want = Math.atan2(player.x - npc.pos.x, player.z - npc.pos.z);
      else if (cmd.face === "spot" && spot && arrived) want = spot.yaw;
      else if (vlen > 0.15) want = Math.atan2(v.x, v.z);
      npc.yaw = wrap(npc.yaw + wrap(want - npc.yaw) * Math.min(1, dt * (cmd.face === "path" ? 6 : 4)));
      // The body.
      if (cmd.clip !== npc.lastClip) {
        npc.lastClip = cmd.clip;
        if (cmd.clip === "call") npc.rig.playGesture("call");
        else npc.rig.setActivity(cmd.clip);
      }
      const d = Math.hypot(eye.x - npc.pos.x, eye.z - npc.pos.z);
      npc.distance = d;
      npc.rig.setVisible(d < 120);
      npc.rig.setDetail(d < DETAIL_DISTANCE || npc.talking);
      if (npc.rig.isVisible) visible++;
      const cast = npc.rig.isVisible && d < SHADOW_DISTANCE;
      if (cast !== npc.casting) {
        npc.casting = cast;
        this.onCasting?.(npc, cast);
      }
      npc.rig.place(npc.pos.x, npc.pos.y, npc.pos.z, npc.yaw);
      const walking = npc.state === "walking" || npc.state === "returning" ? npc.speed : 0;
      npc.rig.update(dt, walking, d < 30 ? 0 : d < 60 ? 1 / 20 : 1 / 8);
      npc.mover.place(npc.pos.x, npc.pos.y, npc.pos.z);
    }
    this.visibleCount = visible;
  }

  /** State counts (the overlay and the acceptance report). */
  census() {
    const states: Record<string, number> = {};
    for (const n of this.people.values()) states[n.state] = (states[n.state] ?? 0) + 1;
    return { people: this.people.size, visible: this.visibleCount, recoveries: this.recoveries, ...states };
  }

  dispose() {
    for (const n of this.people.values()) {
      n.mover.remove();
      try {
        this.nav.removeWalker(n.agent);
      } catch {
        /* The crowd is going too. */
      }
      n.rig.dispose();
    }
    this.people.clear();
  }
}
