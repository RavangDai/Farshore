// The architecture kit: boxes, drums, fluted columns, lathe shapes and lofted
// hulls, written straight into one vertex buffer per material (so a whole
// temple is a handful of draw calls), with texture coordinates in metres
// (the stone's grain stays the same size on a step and on a wall). Every solid
// piece can also leave a simplified collider (a box or a cylinder) for the
// physics world.

import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Material } from "@babylonjs/core/Materials/material";
import type { ColliderPart } from "../physics/physics-manager.ts";

export type Placement = { yaw?: number; pitch?: number; roll?: number };

type Buffer = { positions: number[]; normals: number[]; uvs: number[]; indices: number[] };

const _m = new Matrix();
const _q = new Quaternion();
const _v = new Vector3();
const _n = new Vector3();

export class Kit {
  private scene: Scene;
  private buffers = new Map<Material, Buffer>();
  /** Colliders by membership group. */
  readonly colliders = new Map<number, ColliderPart[]>();
  /** Metres per texture repeat. */
  tile = 2;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  private buf(material: Material) {
    let b = this.buffers.get(material);
    if (!b) this.buffers.set(material, (b = { positions: [], normals: [], uvs: [], indices: [] }));
    return b;
  }

  collide(group: number, part: ColliderPart) {
    let list = this.colliders.get(group);
    if (!list) this.colliders.set(group, (list = []));
    list.push(part);
  }

  private matrix(centre: Vector3, p: Placement = {}) {
    Quaternion.RotationYawPitchRollToRef(p.yaw ?? 0, p.pitch ?? 0, p.roll ?? 0, _q);
    Matrix.ComposeToRef(Vector3.OneReadOnly, _q, centre, _m);
    return _m;
  }

  /** Append local-space geometry transformed by `m`. Normals use the rotation only (uniform scale). */
  private push(material: Material, m: Matrix, pos: number[], nrm: number[], uv: number[], idx: number[]) {
    const b = this.buf(material);
    const base = b.positions.length / 3;
    for (let i = 0; i < pos.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], m, _v);
      Vector3.TransformNormalFromFloatsToRef(nrm[i], nrm[i + 1], nrm[i + 2], m, _n);
      _n.normalize();
      b.positions.push(_v.x, _v.y, _v.z);
      b.normals.push(_n.x, _n.y, _n.z);
    }
    for (const u of uv) b.uvs.push(u);
    for (const i of idx) b.indices.push(base + i);
  }

  /**
   * A box. `size` is full extents; `uvOffset` shifts the grain so neighbouring
   * blocks do not repeat. Collides as a box when `group` is given.
   */
  box(material: Material, centre: Vector3, size: Vector3, p: Placement = {}, group = 0, uvOffset = 0) {
    const hx = size.x / 2, hy = size.y / 2, hz = size.z / 2;
    const t = 1 / this.tile;
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
    // Each face: normal, u axis, v axis, and its extents along them.
    const faces: [number[], number[], number[], number, number, number][] = [
      [[0, 0, 1], [-1, 0, 0], [0, 1, 0], hx, hy, hz],
      [[0, 0, -1], [1, 0, 0], [0, 1, 0], hx, hy, hz],
      [[1, 0, 0], [0, 0, 1], [0, 1, 0], hz, hy, hx],
      [[-1, 0, 0], [0, 0, -1], [0, 1, 0], hz, hy, hx],
      [[0, 1, 0], [1, 0, 0], [0, 0, 1], hx, hz, hy],
      [[0, -1, 0], [1, 0, 0], [0, 0, -1], hx, hz, hy],
    ];
    for (const [n, u, v, eu, ev, en] of faces) {
      const start = pos.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(n[0] * en + u[0] * eu * su + v[0] * ev * sv, n[1] * en + u[1] * eu * su + v[1] * ev * sv, n[2] * en + u[2] * eu * su + v[2] * ev * sv);
        nrm.push(n[0], n[1], n[2]);
        uv.push((eu * su + uvOffset) * t, (ev * sv + uvOffset * 0.37) * t);
      }
      // Front faces in Babylon's left-handed frame: cross(e1, e2) points against the normal (as the ground builder winds).
      idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
    this.push(material, this.matrix(centre, p), pos, nrm, uv, idx);
    if (group) this.collide(group, { kind: "box", centre: centre.clone(), size: size.clone(), yaw: p.yaw, pitch: p.pitch, roll: p.roll });
  }

  /**
   * A solid of revolution about +Y from a profile of [radius, height] pairs
   * (bottom to top). `flutes` cuts that many shallow channels (a Doric shaft).
   * Collides as one cylinder of the widest radius when `group` is given.
   */
  lathe(material: Material, base: Vector3, profile: [number, number][], segments: number, p: Placement = {}, group = 0, flutes = 0, caps = true) {
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
    const t = 1 / this.tile;
    const ring = segments + 1;
    const radiusAt = (r: number, a: number) => (flutes > 0 ? r * (1 - 0.045 * Math.pow(0.5 + 0.5 * Math.cos(a * flutes), 2.2)) : r);
    let len = 0;
    for (let k = 0; k < profile.length; k++) {
      if (k > 0) len += Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]);
      const [r, y] = profile[k];
      const prev = profile[Math.max(0, k - 1)];
      const next = profile[Math.min(profile.length - 1, k + 1)];
      // Profile slope for the normal.
      const dr = next[0] - prev[0];
      const dy = next[1] - prev[1] || 1e-4;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const rr = radiusAt(r, a);
        pos.push(c * rr, y, s * rr);
        // Outward normal: radial, tilted by the profile slope; fluting bends it around the channel.
        const da = flutes > 0 ? (radiusAt(r, a + 0.01) - radiusAt(r, a - 0.01)) / 0.02 : 0;
        let nx = c * dy, ny = -dr, nz = s * dy;
        if (flutes > 0 && rr > 0) {
          const tx = -s, tz = c;
          nx -= (tx * da) / rr * dy;
          nz -= (tz * da) / rr * dy;
        }
        const l = Math.hypot(nx, ny, nz) || 1;
        nrm.push(nx / l, ny / l, nz / l);
        uv.push((a * Math.max(r, 0.05)) * t, len * t);
      }
    }
    for (let k = 0; k < profile.length - 1; k++) {
      for (let i = 0; i < segments; i++) {
        const a = k * ring + i;
        const b = a + ring;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    if (caps) {
      for (const [end, up] of [[0, -1], [profile.length - 1, 1]] as const) {
        const [r, y] = profile[end];
        if (r <= 1e-3) continue;
        const centre = pos.length / 3;
        pos.push(0, y, 0);
        nrm.push(0, up, 0);
        uv.push(0, 0);
        for (let i = 0; i <= segments; i++) {
          const a = (i / segments) * Math.PI * 2;
          const rr = radiusAt(r, a);
          pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
          nrm.push(0, up, 0);
          uv.push(Math.cos(a) * rr * t, Math.sin(a) * rr * t);
        }
        for (let i = 0; i < segments; i++) {
          if (up > 0) idx.push(centre, centre + 1 + i, centre + 2 + i);
          else idx.push(centre, centre + 2 + i, centre + 1 + i);
        }
      }
    }
    this.push(material, this.matrix(base, p), pos, nrm, uv, idx);
    if (group) {
      // The radius a body can touch: the widest point within 2.2 m of the base (a column's
      // capital six metres up must not narrow the gap between shafts at walking height).
      const reach = profile.filter(q => q[1] - profile[0][1] <= 2.2);
      const r = Math.max(...(reach.length ? reach : profile).map(q => q[0]));
      const h = profile[profile.length - 1][1] - profile[0][1];
      if (!p.pitch && !p.roll) this.collide(group, { kind: "cylinder", base: new Vector3(base.x, base.y + profile[0][1], base.z), height: h, radius: r });
      else {
        // A fallen drum: a box around it.
        const centreLocal = new Vector3(0, profile[0][1] + h / 2, 0);
        const c = Vector3.TransformCoordinates(centreLocal, this.matrix(base, p));
        this.collide(group, { kind: "box", centre: c, size: new Vector3(r * 1.8, h, r * 1.8), yaw: p.yaw, pitch: p.pitch, roll: p.roll });
      }
    }
  }

  /** Any triangle list in local space, wound like the rest (cross(e1, e2) against the outward normal). */
  raw(material: Material, centre: Vector3, p: Placement, pos: number[], nrm: number[], uv: number[], idx: number[]) {
    this.push(material, this.matrix(centre, p), pos, nrm, uv, idx);
  }

  /** One static mesh per material. Call once. */
  build(name: string) {
    const meshes: Mesh[] = [];
    for (const [material, b] of this.buffers) {
      if (!b.indices.length) continue;
      const mesh = new Mesh(`${name}-${material.name}`, this.scene);
      const vd = new VertexData();
      vd.positions = b.positions;
      vd.normals = b.normals;
      vd.uvs = b.uvs;
      vd.indices = b.indices;
      vd.applyToMesh(mesh, false);
      mesh.material = material;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      meshes.push(mesh);
    }
    this.buffers.clear();
    return meshes;
  }
}
