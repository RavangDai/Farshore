// The prologue's additions to the Forgotten Shore: what the storm left on the
// beach (oars, planks, torn sail, crates, rope), the mast fallen across the
// path inland (a real collider: jump it), the crate that held Odysseus's arms,
// footprints in the sand toward the grove, lotus petals up the road to the
// temple, and the ship's boat drawn up on the beach. All procedural, built on
// the terrain where it lies; nothing here is a copy of another game's art.

import { Vector3, Quaternion, Matrix } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { WorldRuntime } from "../../engine/world/core/world-runtime.ts";
import { GROUP, type ColliderPart } from "../../engine/world/physics/physics-manager.ts";
import { plainMaterial } from "../../engine/world/environment/world-materials.ts";
import { PlayerShip } from "../../world/regions/ithaca/ship-model.ts";
import { freshShip } from "../../systems/ship/ship.ts";
import type { Armoury } from "../actors.ts";
import { PROLOGUE } from "./layout.ts";

export class PrologueSet {
  private rt: WorldRuntime;
  private owned: { dispose(): void }[] = [];
  private casters: Mesh[] = [];
  private footprints: Mesh[] = [];
  private petals: Mesh[] = [];
  /** The arms in the crate (hidden once taken). */
  private arms: TransformNode[] = [];
  readonly boat: PlayerShip;
  /** Where the crate's prompt anchors. */
  readonly crateAt: Vector3;
  /** Where the boat's prompt anchors (the plank down to the sand). */
  readonly boatAt: Vector3;
  /** Seats aboard the boat (world), for the departure. */
  readonly seats: Vector3[] = [];
  private boatDrift = 0;
  private boatHome: Vector3;
  /** The hull's collider: there only while the boat lies on the beach (no invisible wall before, none left behind after). */
  private boatBody: ReturnType<NonNullable<WorldRuntime["physics"]>["addCompound"]> = null;
  private boatHull: ColliderPart;

  constructor(rt: WorldRuntime, armoury: Armoury) {
    this.rt = rt;
    const scene = rt.scene!;
    const field = rt.field!;
    const ground = (x: number, z: number) => rt.groundHeight(x, z, 8) ?? field.heightAt(x, z);
    const mat = (name: string, hex: string, r: number, metal = 0) => {
      const m = plainMaterial(`prologue-${name}`, scene, hex, r, metal);
      this.owned.push(m);
      return m;
    };
    const wet = mat("wet-wood", "#4b3828", 0.7);
    const wood = mat("wood", "#6b5034", 0.8);
    const linen = mat("linen", "#cbbf9f", 0.92);
    linen.backFaceCulling = false;
    const rope = mat("rope", "#7f6a49", 0.95);
    const pine = mat("mast", "#5a4128", 0.78);
    const place = (m: Mesh, cast = true) => {
      m.isPickable = false;
      m.receiveShadows = true;
      this.owned.push(m);
      if (cast) {
        this.casters.push(m);
        rt.atmosphere?.addCaster(m);
      }
      return m;
    };
    const colliders = new Map<number, ColliderPart[]>();
    const collide = (group: number, part: ColliderPart) => {
      const list = colliders.get(group) ?? [];
      list.push(part);
      colliders.set(group, list);
    };

    // The fallen mast across the path: a beam from end to end on the ground, tilted with it.
    {
      const b = PROLOGUE.beam;
      const [cx, cz] = b.centre;
      const [ax, az] = b.along;
      const half = b.length / 2;
      const p1 = new Vector3(cx - ax * half, 0, cz - az * half);
      const p2 = new Vector3(cx + ax * half, 0, cz + az * half);
      p1.y = ground(p1.x, p1.z) + b.radius * 0.85;
      p2.y = ground(p2.x, p2.z) + b.radius * 0.85;
      const mid = p1.add(p2).scale(0.5);
      const dir = p2.subtract(p1);
      const len = dir.length();
      dir.normalize();
      const mast = place(CreateCylinder("prologue-mast", { height: len, diameterTop: b.radius * 1.7, diameterBottom: b.radius * 2, tessellation: 14 }, scene));
      mast.material = pine;
      mast.position.copyFrom(mid);
      // Cylinder's axis is +Y: turn it onto the beam's direction.
      const axis = Vector3.Cross(Vector3.Up(), dir);
      const angle = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(Vector3.Up(), dir))));
      mast.rotationQuaternion = axis.lengthSquared() > 1e-6 ? Quaternion.RotationAxis(axis.normalize(), angle) : Quaternion.Identity();
      // A broken stump of yard and a tangle of rope over it.
      const yard = place(CreateCylinder("prologue-yard", { height: 3.2, diameter: 0.16, tessellation: 8 }, scene));
      yard.material = pine;
      yard.position.set(mid.x + 0.6, mid.y + 0.25, mid.z - 0.4);
      yard.rotation.set(1.2, 0.9, 0.3);
      const coil = place(CreateTorus("prologue-mast-rope", { diameter: 0.7, thickness: 0.07, tessellation: 16 }, scene));
      coil.material = rope;
      coil.position.set(mid.x - 1.4, mid.y + b.radius * 0.6, mid.z + 0.5);
      coil.rotation.x = 0.3;
      // The collider: a box along the beam (yaw from the direction, roll from the slope).
      const yaw = Math.atan2(-dir.z, dir.x);
      const roll = Math.asin(Math.max(-1, Math.min(1, dir.y)));
      collide(GROUP.solid, { kind: "box", centre: mid, size: new Vector3(len, b.radius * 1.9, b.radius * 1.9), yaw, roll });
      // The ends: rocks of wreckage and two crates close the gaps, so the way inland is over.
      for (const [s, w] of [[-1, 1.3], [1, 1.1]] as const) {
        const ex = cx + ax * (half + 0.6) * s, ez = cz + az * (half + 0.6) * s;
        const crate = place(CreateBox(`prologue-end-crate-${s}`, { width: 1.1, height: 1.0, depth: 1.0 }, scene));
        crate.material = wet;
        crate.position.set(ex, ground(ex, ez) + 0.45, ez);
        crate.rotation.y = s * 0.5;
        collide(GROUP.prop, { kind: "box", centre: crate.position.clone(), size: new Vector3(1.1, 1.0, 1.0), yaw: s * 0.5 });
        const stack = place(CreateBox(`prologue-end-plank-${s}`, { width: w * 2.2, height: 0.9, depth: 0.12 }, scene));
        stack.material = wood;
        stack.position.set(ex + ax * 1.1 * s, ground(ex, ez) + 0.42, ez + az * 1.1 * s);
        stack.rotation.set(0.25, Math.atan2(ax, az), 0.4 * s);
        collide(GROUP.prop, { kind: "box", centre: stack.position.clone(), size: new Vector3(w * 2.2, 0.9, 0.4), yaw: Math.atan2(ax, az) });
      }
    }

    // Debris along the beach.
    for (const d of PROLOGUE.debris) {
      const [x, z] = d.at;
      const y = ground(x, z);
      if (d.kind === "oar") {
        const shaft = place(CreateCylinder(`prologue-oar-${x}`, { height: 3.4, diameter: 0.07, tessellation: 6 }, scene));
        shaft.material = wet;
        shaft.position.set(x, y + 0.06, z);
        shaft.rotation.set(Math.PI / 2, d.yaw, 0.05);
        const blade = place(CreateBox(`prologue-oar-blade-${x}`, { width: 0.2, height: 0.03, depth: 0.75 }, scene));
        blade.material = wet;
        blade.position.set(x + Math.sin(d.yaw) * 1.8, y + 0.05, z + Math.cos(d.yaw) * 1.8);
        blade.rotation.y = d.yaw;
      } else if (d.kind === "plank") {
        const plank = place(CreateBox(`prologue-plank-${x}`, { width: 0.32, height: 0.06, depth: 2.6 }, scene));
        plank.material = wet;
        plank.position.set(x, y + 0.04, z);
        plank.rotation.set(0.04, d.yaw, 0.08);
      } else if (d.kind === "cloth") {
        const cloth = place(CreateGround(`prologue-sail-${x}`, { width: 2.6, height: 1.8, subdivisions: 6 }, scene), false);
        cloth.material = linen;
        cloth.position.set(x, y + 0.04, z);
        cloth.rotation.y = d.yaw;
        // Rumple it over the sand.
        const pos = cloth.getVerticesData("position")!;
        for (let i = 0; i < pos.length; i += 3) pos[i + 1] = Math.sin(pos[i] * 3.1 + pos[i + 2] * 2.3) * 0.07 + Math.max(0, 0.18 - Math.hypot(pos[i] - 0.4, pos[i + 2] + 0.2) * 0.2);
        cloth.updateVerticesData("position", pos);
        cloth.createNormals(true);
      } else if (d.kind === "crate") {
        const crate = place(CreateBox(`prologue-crate-${x}`, { width: 0.9, height: 0.7, depth: 0.7 }, scene));
        crate.material = wet;
        crate.position.set(x, y + 0.3, z);
        crate.rotation.set(0.12, d.yaw, 0.18);
        collide(GROUP.prop, { kind: "box", centre: crate.position.clone(), size: new Vector3(0.9, 0.7, 0.7), yaw: d.yaw });
      } else {
        const coil = place(CreateTorus(`prologue-rope-${x}`, { diameter: 0.6, thickness: 0.06, tessellation: 16 }, scene));
        coil.material = rope;
        coil.position.set(x, y + 0.04, z);
      }
    }

    // The crate of arms: split open, the sword and shield inside.
    {
      const [x, z] = PROLOGUE.crate.at;
      const yaw = PROLOGUE.crate.yaw;
      const y = ground(x, z);
      const base = place(CreateBox("prologue-arms-crate", { width: 1.3, height: 0.5, depth: 0.85 }, scene));
      base.material = wood;
      base.position.set(x, y + 0.22, z);
      base.rotation.y = yaw;
      const lid = place(CreateBox("prologue-arms-lid", { width: 1.3, height: 0.06, depth: 0.85 }, scene));
      lid.material = wet;
      lid.position.set(x + Math.cos(yaw) * 0.2, y + 0.08, z - Math.sin(yaw) * 0.2 - 0.6);
      lid.rotation.set(0.1, yaw + 0.3, 0.2);
      collide(GROUP.prop, { kind: "box", centre: base.position.clone(), size: new Vector3(1.3, 0.5, 0.85), yaw });
      const sword = armoury.make("sabre", "crate");
      sword.position.set(x, y + 0.52, z);
      sword.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, Math.PI / 2, 0.2);
      const shield = armoury.make("buckler", "crate");
      shield.position.set(x - Math.cos(yaw) * 0.25, y + 0.58, z + Math.sin(yaw) * 0.25);
      shield.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, -1.2, 0);
      this.arms.push(sword, shield);
      this.owned.push(sword, shield);
      this.crateAt = new Vector3(x, y + 0.7, z);
    }

    // Footprints: two feet a stride apart, pressed into the sand toward the grove.
    {
      const print = mat("print", "#3e3328", 1);
      print.alpha = 0.55;
      print.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      const list = PROLOGUE.footprints;
      for (let i = 0; i < list.length; i++) {
        const [x, z] = list[i];
        const [nx, nz] = list[Math.min(i + 1, list.length - 1)];
        const [px, pz] = list[Math.max(0, i - 1)];
        const heading = Math.atan2(nx - px, nz - pz);
        for (const side of [-1, 1]) {
          const ox = Math.cos(heading) * 0.14 * side, oz = -Math.sin(heading) * 0.14 * side;
          const along = side * 0.3;
          const fx = x + ox + Math.sin(heading) * along, fz = z + oz + Math.cos(heading) * along;
          const disc = CreateDisc(`prologue-print-${i}-${side}`, { radius: 0.13, tessellation: 10 }, scene);
          disc.material = print;
          disc.scaling.set(0.62, 1.15, 1);
          const n = field.normalAt(fx, fz, [0, 1, 0]);
          disc.position.set(fx, ground(fx, fz) + 0.025, fz);
          // Lie flat on the slope, toe forward.
          const up = new Vector3(n[0], n[1], n[2]);
          const fwd = new Vector3(Math.sin(heading), 0, Math.cos(heading));
          const right = Vector3.Cross(up, fwd).normalize();
          const f2 = Vector3.Cross(right, up).normalize();
          const m = Matrix.Identity();
          // The disc faces -Z: x = right, y = forward along the ground, z = down into it.
          Matrix.FromXYZAxesToRef(right, f2, up.scale(-1), m);
          disc.rotationQuaternion = Quaternion.FromRotationMatrix(m);
          disc.isPickable = false;
          this.owned.push(disc);
          this.footprints.push(disc);
        }
      }
    }

    // Lotus petals on the road to the temple (shown once the trail matters).
    {
      const petal = mat("petal", "#f1d9e6", 0.6);
      petal.emissiveColor = new Color3(0.12, 0.06, 0.1);
      petal.backFaceCulling = false;
      let seed = 7;
      const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (const [x, z] of PROLOGUE.petals) {
        for (let k = 0; k < 4; k++) {
          const px = x + (r() - 0.5) * 1.4, pz = z + (r() - 0.5) * 1.4;
          const d = CreateDisc(`prologue-petal-${x}-${k}`, { radius: 0.07, tessellation: 6 }, scene);
          d.material = petal;
          d.scaling.set(0.55, 1, 1);
          d.position.set(px, ground(px, pz) + 0.03, pz);
          d.rotation.set(Math.PI / 2 + (r() - 0.5) * 0.4, r() * Math.PI * 2, 0);
          d.isPickable = false;
          d.setEnabled(false);
          this.owned.push(d);
          this.petals.push(d);
        }
      }
    }

    // The ship's boat, drawn up on the beach (hidden until the crew is together).
    {
      const [bx, bz] = PROLOGUE.boat.at;
      const boat = new PlayerShip(scene, { hull: mat("boat-hull", "#3a2c20", 0.7), deck: mat("boat-deck", "#8a6a48", 0.8), wood: mat("boat-wood", "#6f5236", 0.8), bronze: mat("boat-bronze", "#a87440", 0.35, 1), rope: mat("boat-rope", "#8c7650", 0.95), linen: mat("boat-linen", "#e6dcc4", 0.9) }, new Vector3(bx, Math.max(0, ground(bx, bz)) - 0.6, bz), PROLOGUE.boat.yaw, 9, 3);
      const state = freshShip();
      state.condition = 55;
      boat.apply(state);
      boat.root.setEnabled(false);
      this.boat = boat;
      this.boatHome = boat.root.position.clone();
      this.boatAt = boat.world(1.9, 1.1, -0.5);
      for (const [sx, sz] of [[0, -0.36], [-0.7, 0.1], [0.7, -0.05], [0, 0.28]] as const) this.seats.push(boat.world(sx, boat.deck, sz * 9));
      // A box a little inside the hull (the prompt's plank at 1.9 m stays outside it), from the sand to the gunwale.
      const centre = boat.world(0, 0, 0);
      centre.y = Math.max(0, ground(bx, bz)) + 0.35;
      this.boatHull = { kind: "box", centre, size: new Vector3(2.4, 1.5, 8.2), yaw: boat.root.rotation.y };
    }

    for (const [group, parts] of colliders) rt.physics!.addCompound(`prologue-${group}`, parts, group);
  }

  /** The arms leave the crate (the hero has them). */
  takeArms() {
    for (const a of this.arms) a.setEnabled(false);
  }

  showArms(on: boolean) {
    for (const a of this.arms) a.setEnabled(on);
  }

  showPetals(on: boolean) {
    for (const p of this.petals) p.setEnabled(on);
  }

  showBoat(on: boolean) {
    this.boat.root.setEnabled(on);
    this.hullSolid(on);
  }

  private hullSolid(on: boolean) {
    const physics = this.rt.physics;
    if (!physics) return;
    if (on && !this.boatBody) this.boatBody = physics.addCompound("prologue-boat", [this.boatHull], GROUP.solid);
    if (!on && this.boatBody) {
      physics.removeCompound(this.boatBody);
      this.boatBody = null;
    }
  }

  /** The boat pushed off: `t` seconds after launch it rows out to sea. */
  sail(t: number) {
    this.hullSolid(false);
    const yaw = this.boat.root.rotation.y;
    const out = Math.max(0, t - 1.2) * 1.6;
    this.boatDrift = out;
    this.boat.root.position.set(this.boatHome.x - Math.sin(yaw) * out * 0.2 + out * 0.15, Math.max(-0.2, this.boatHome.y + Math.min(0.5, t * 0.25)) + Math.sin(t * 1.3) * 0.06, this.boatHome.z - out);
    this.boat.root.rotation.x = Math.sin(t * 1.1) * 0.03;
  }

  /** A point on the boat's deck now (ship-local). */
  aboard(x: number, z: number) {
    return this.boat.world(x, this.boat.deck, z * this.boat.length);
  }

  get drift() {
    return this.boatDrift;
  }

  dispose() {
    for (const c of this.casters) this.rt.atmosphere?.removeCaster(c);
    for (const o of this.owned) o.dispose();
    this.boat.dispose();
  }
}
