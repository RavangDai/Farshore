// Vhorrak's six tendrils: necks as thick as a mast that come out of the crag and
// arch over the strait, each with a horned head, jaws that open, and violet eyes.
// Built and moved in code: the necks are bent afresh every frame from the rock to
// wherever their heads are.

import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Geo, type V3 } from "../ships/geo.ts";
import { emissive, meshFrom, plain } from "../voyage/islands/kit.ts";
import { horn, lump } from "../voyage/islands/shapes.ts";
import { ease, mix } from "./loose.ts";

/** Wet scales as a normal map: staggered scallops, each a shallow dome lapping the next. */
function scales(scene: Scene) {
  const N = 256, cells = 16, h = new Float32Array(N * N), px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let best = 0;
    const row = Math.floor((y / N) * cells);
    for (let r = row - 1; r <= row + 1; r++) {
      const u = (x / N) * cells + (((r % 2) + 2) % 2) * 0.5, c = Math.round(u), dx = u - c, dy = (y / N) * cells - r - 0.35;
      const d = Math.hypot(dx * 1.7, dy * 1.05);
      if (d < 1) best = Math.max(best, Math.sqrt(1 - d * d) * (0.75 + dy * 0.25));
    }
    h[y * N + x] = best;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const at = (a: number, b: number) => h[((b + N) % N) * N + ((a + N) % N)];
    const nx = (at(x - 1, y) - at(x + 1, y)) * 2.2, ny = (at(x, y - 1) - at(x, y + 1)) * 2.2, l = Math.hypot(nx, ny, 1), o = (y * N + x) * 4;
    px[o] = (nx / l) * 127 + 128;
    px[o + 1] = (ny / l) * 127 + 128;
    px[o + 2] = (1 / l) * 127 + 128;
    px[o + 3] = 255;
  }
  const texture = RawTexture.CreateRGBATexture(px, N, N, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

/** A skin stretched over oval sections [z, half-width, top, bottom], closed at the far end. */
function loft(geo: Geo, sections: readonly (readonly [number, number, number, number])[], sides: number, colours: number[], back: readonly number[], belly: readonly number[]) {
  const o = geo.count;
  sections.forEach(([z, w, top, bottom], i) => {
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2, c = Math.cos(a), y = c > 0 ? c * top : -c * bottom;
      // Squarer than an oval: a skull has planes.
      const x = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.8) * w;
      geo.vertex(x, y, z, (j / sides) * 3, i * 0.42);
      const k = 0.5 - 0.5 * c;
      colours.push(mix(back[0], belly[0], k * k), mix(back[1], belly[1], k * k), mix(back[2], belly[2], k * k), 1);
    }
  });
  const stride = sides + 1;
  for (let i = 0; i + 1 < sections.length; i++) for (let j = 0; j < sides; j++) {
    const a = o + i * stride + j, b = a + 1, c = a + stride + 1, d = a + stride;
    geo.quad(a, d, c, b);
  }
}

const BACK = [0.085, 0.075, 0.15], BELLY = [0.25, 0.21, 0.25];
const RINGS = 26, SIDES = 14, SPINES = 9;

type Tendril = {
  head: TransformNode; jaw: TransformNode; neck: Mesh; positions: Float32Array; normals: Float32Array; spines: InstancedMesh[]; parts: InstancedMesh[];
  thick: number;
};

/** Where a head is and what it is doing this frame. */
export type TendrilPose = { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; open: number; scale: number };

export class Tendrils {
  readonly heads: Tendril[] = [];
  /** What throws a shadow. */
  readonly meshes: (Mesh | InstancedMesh)[] = [];
  /** The meshes lights are chosen by: an instance takes its source's. */
  readonly lit: Mesh[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly eyes: PBRMaterial;

  constructor(scene: Scene, bases: readonly { at: V3; thick: number }[]) {
    const bump = scales(scene);
    const skin = (name: string, tile: number) => {
      const m = plain(name, scene, "#ffffff", 0.36);
      const map = tile === 1 ? bump : bump.clone();
      m.bumpTexture = map;
      m.environmentIntensity = 0.8;
      m.sheen.isEnabled = true;
      m.sheen.color = Color3.FromHexString("#7d5cc8");
      m.sheen.intensity = 0.16;
      this.owned.push(m);
      return m;
    };
    this.owned.push(bump);
    const hide = skin("tendril-hide", 1);
    const bone = plain("tendril-bone", scene, "#cfc3b4", 0.45), dark = plain("tendril-spine", scene, "#4b3a72", 0.4), gum = plain("tendril-mouth", scene, "#4a1230", 0.35);
    this.eyes = emissive("tendril-eye", scene, "#c78bff", 5);
    this.owned.push(bone, dark, gum, this.eyes);

    // The skull and its upper jaw; the lower jaw is its own piece on a hinge.
    const skull = new Geo(), skullColours: number[] = [];
    loft(skull, [[-1.1, 0.72, 0.74, 0.74], [-0.5, 0.9, 0.92, 0.62], [0.15, 0.98, 1.0, 0.34], [0.7, 0.92, 0.98, 0.2], [1.15, 0.74, 0.78, 0.15], [1.6, 0.58, 0.5, 0.14], [2.2, 0.5, 0.42, 0.15], [2.7, 0.44, 0.42, 0.17], [3.05, 0.3, 0.3, 0.14], [3.2, 0.02, 0.06, 0.02]], 18, skullColours, BACK, BELLY);
    const jaw = new Geo(), jawColours: number[] = [];
    loft(jaw, [[-0.35, 0.6, 0.02, 0.5], [0.3, 0.74, 0.02, 0.44], [1.0, 0.58, 0.02, 0.33], [1.8, 0.42, 0.02, 0.26], [2.45, 0.34, 0.03, 0.22], [2.8, 0.2, 0.04, 0.14], [2.9, 0.02, 0.02, 0.02]], 14, jawColours, BELLY, BELLY.map(v => v * 0.8));
    const mouth = new Geo();
    lump(mouth, 0, -0.16, 0.6, 0.55, 0.32, 10, 2);
    lump(mouth, 0, -0.16, 1.5, 0.4, 0.24, 10, 3);

    const teeth = new Geo(), lower = new Geo(), spikes = new Geo(), eyes = new Geo();
    for (const s of [-1, 1]) {
      for (let k = 0; k < 8; k++) {
        const u = k / 7, z = mix(0.75, 2.95, u), x = s * mix(0.72, 0.3, Math.pow(u, 1.3)), long = (k === 5 ? 0.62 : k === 6 ? 0.5 : 0.26 + (k % 2) * 0.08);
        horn(teeth, [[x, -0.05, z], [x * 1.04, -0.12 - long * 0.5, z + 0.03], [x * 0.96, -0.12 - long, z - 0.05]], 0.075, 0.008, 6);
        if (k < 7) horn(lower, [[x * 0.76, 0, z - 0.18], [x * 0.8, long * 0.4, z - 0.16], [x * 0.76, long * 0.78, z - 0.22]], 0.062, 0.008, 6);
      }
      // Horns swept back from the brow and the cheek.
      horn(spikes, [[s * 0.55, 0.72, 0.25], [s * 0.85, 1.35, -0.55], [s * 1.0, 1.75, -1.6], [s * 0.86, 1.95, -2.7]], 0.24, 0.02, 9);
      horn(spikes, [[s * 0.85, 0.2, -0.2], [s * 1.35, 0.35, -0.8], [s * 1.55, 0.3, -1.6]], 0.17, 0.015, 8);
      horn(spikes, [[s * 0.7, -0.35, 0], [s * 1.05, -0.6, -0.5], [s * 1.15, -0.72, -1.1]], 0.12, 0.012, 7);
      // A heavy brow over each eye.
      horn(spikes, [[s * 0.92, 0.42, 0.15], [s * 0.86, 0.7, 0.75], [s * 0.56, 0.6, 1.4]], 0.15, 0.05, 7);
      lump(eyes, s * 0.8, 0.44, 0.92, 0.165, 0.85, 10, 1);
    }
    for (let k = 0; k < 4; k++) horn(spikes, [[0, 0.78 - k * 0.02, 0.7 - k * 0.5], [0, 1.2 + k * 0.06, 0.42 - k * 0.56], [0, 1.36 + k * 0.1, 0.05 - k * 0.6]], 0.13, 0.01, 6);

    const source = (geo: Geo, name: string, material: PBRMaterial, colours?: number[]) => {
      const m = meshFrom(geo, name, scene, material, null);
      if (colours) m.setVerticesData(VertexBuffer.ColorKind, colours);
      m.receiveShadows = true;
      m.position.y = -1e4;
      this.owned.push(m);
      this.lit.push(m);
      return m;
    };
    const upper = [source(skull, "tendril-skull", hide, skullColours), source(teeth, "tendril-teeth", bone), source(spikes, "tendril-horns", dark), source(eyes, "tendril-eyes", this.eyes)];
    const below = [source(jaw, "tendril-jaw", hide, jawColours), source(lower, "tendril-jaw-teeth", bone), source(mouth, "tendril-tongue", gum)];
    const spine = new Geo();
    horn(spine, [[0, -0.1, 0.22], [0, 0.5, 0.02], [0, 1, -0.5]], 0.2, 0.01, 6);
    const spineSource = source(spine, "tendril-spine", dark);

    bases.forEach(({ thick }, i) => {
      const head = new TransformNode(`tendril-head-${i}`, scene), hinge = new TransformNode(`tendril-jaw-${i}`, scene);
      hinge.parent = head;
      hinge.position.set(0, -0.2, 0.15);
      const place = (list: Mesh[], parent: TransformNode) => list.map(m => {
        const inst = m.createInstance(`${m.name}-${i}`);
        inst.parent = parent;
        inst.position.set(0, 0, 0);
        inst.isPickable = false;
        inst.alwaysSelectAsActiveMesh = true;
        return inst;
      });
      const parts = [...place(upper, head), ...place(below, hinge)];
      const spines = Array.from({ length: SPINES }, (_, k) => {
        const inst = spineSource.createInstance(`tendril-spine-${i}-${k}`);
        inst.isPickable = false;
        inst.alwaysSelectAsActiveMesh = true;
        inst.rotationQuaternion = new Quaternion();
        return inst;
      });
      const n = (RINGS + 1) * (SIDES + 1), positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), uvs = new Float32Array(n * 2), colours = new Float32Array(n * 4), indices: number[] = [];
      for (let r = 0; r <= RINGS; r++) for (let j = 0; j <= SIDES; j++) {
        const v = r * (SIDES + 1) + j, k = (0.5 - 0.5 * Math.cos((j / SIDES) * Math.PI * 2)) ** 2;
        uvs.set([(j / SIDES) * 2, r * 0.7], v * 2);
        // Banded and blotched along the back, plain below.
        const mottle = 0.72 + 0.5 * Math.abs(Math.sin(r * 1.9 + Math.sin(j * 1.7 + i) * 0.9)) * (1 - k * 0.7);
        colours.set([mix(BACK[0], BELLY[0], k) * mottle, mix(BACK[1], BELLY[1], k) * mottle, mix(BACK[2], BELLY[2], k) * mottle, 1], v * 4);
        if (r < RINGS && j < SIDES) {
          const a = v, b = a + 1, d = a + SIDES + 1, c = d + 1;
          indices.push(a, d, c, a, c, b);
        }
      }
      const neck = new Mesh(`tendril-neck-${i}`, scene);
      neck.setVerticesData(VertexBuffer.PositionKind, positions, true);
      neck.setVerticesData(VertexBuffer.NormalKind, normals, true);
      neck.setVerticesData(VertexBuffer.UVKind, uvs);
      neck.setVerticesData(VertexBuffer.ColorKind, colours);
      neck.setIndices(indices);
      neck.material = hide;
      neck.isPickable = false;
      neck.alwaysSelectAsActiveMesh = true;
      neck.receiveShadows = true;
      this.owned.push(neck, head, hinge);
      this.heads.push({ head, jaw: hinge, neck, positions, normals, spines, parts, thick });
      this.lit.push(neck);
      this.meshes.push(neck, ...parts, ...spines);
    });
  }

  private readonly m = new Matrix();
  private readonly q = new Quaternion();

  /** Put head `i` at its pose, and bend its neck to it from `base`; `sway` keeps the neck alive (s). */
  pose(i: number, base: V3, p: TendrilPose, sway: number) {
    const t = this.heads[i];
    t.head.position.set(p.x, p.y, p.z);
    t.head.rotation.set(p.pitch, p.yaw, p.roll);
    t.head.scaling.setAll(p.scale * t.thick);
    t.jaw.rotation.x = 0.08 + p.open * 0.72;
    // Out of the rock, up, over, and down into the back of the skull.
    const back = 1.05 * p.scale * t.thick, cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
    const fx = sy * cp, fy = -sp, fz = cy * cp;
    const ex = p.x - fx * back, ey = p.y - fy * back, ez = p.z - fz * back;
    const reach = Math.hypot(ex - base[0], ey - base[1], ez - base[2]);
    const wag = Math.sin(sway * 0.7 + i * 1.9) * reach * 0.05, lift = reach * 0.42;
    const sweep = Math.min(13, reach * 0.42);
    const c1 = [base[0] + Math.max(17, reach * 0.4) + wag * 0.4, base[1] + lift * 0.06, base[2]], c2 = [ex - fx * sweep - wag, ey - fy * sweep + Math.min(9, lift * 0.5), ez - fz * sweep];
    const P = t.positions, N = t.normals, at = [0, 0, 0], d = [0, 0, 0];
    let ux = 0, uy = 1, uz = 0;
    for (let r = 0; r <= RINGS; r++) {
      const u = r / RINGS, a = 1 - u, b0 = a * a * a, b1 = 3 * a * a * u, b2 = 3 * a * u * u, b3 = u * u * u;
      const end = [ex, ey, ez];
      for (let k = 0; k < 3; k++) {
        at[k] = b0 * base[k] + b1 * c1[k] + b2 * c2[k] + b3 * end[k];
        d[k] = 3 * a * a * (c1[k] - base[k]) + 6 * a * u * (c2[k] - c1[k]) + 3 * u * u * (end[k] - c2[k]);
      }
      const l = Math.hypot(d[0], d[1], d[2]) || 1, dx = d[0] / l, dy = d[1] / l, dz = d[2] / l;
      // The back of the neck stays the outside of its bend, carried from ring to ring.
      if (r === 0) { ux = 0; uy = 1; uz = 0.2; }
      const dot = ux * dx + uy * dy + uz * dz;
      ux -= dx * dot; uy -= dy * dot; uz -= dz * dot;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const rx = uy * dz - uz * dy, ry = uz * dx - ux * dz, rz = ux * dy - uy * dx;
      const swell = 1 + 0.05 * Math.sin(u * 9 - sway * 2.2 + i), radius = t.thick * p.scale * mix(1.35, 0.72, ease(u * 1.05)) * swell;
      for (let j = 0; j <= SIDES; j++) {
        const g = (j / SIDES) * Math.PI * 2, c = Math.cos(g), s = Math.sin(g), o = (r * (SIDES + 1) + j) * 3;
        const nx = ux * c + rx * s, ny = uy * c + ry * s, nz = uz * c + rz * s;
        // Flatter below than above, with a ridge along the back.
        const w = radius * (1 - 0.14 * Math.max(0, -c) + 0.1 * Math.pow(Math.max(0, c), 8));
        P[o] = at[0] + nx * w; P[o + 1] = at[1] + ny * w; P[o + 2] = at[2] + nz * w;
        N[o] = nx; N[o + 1] = ny; N[o + 2] = nz;
      }
      const k = (r - 4) / 2.4;
      if (k >= 0 && Number.isInteger(Math.round(k)) && Math.abs(k - Math.round(k)) < 0.21 && Math.round(k) < SPINES) {
        const spine = t.spines[Math.round(k)], size = t.thick * p.scale * mix(1.5, 0.95, u);
        Matrix.FromValuesToRef(rx, ry, rz, 0, ux, uy, uz, 0, dx, dy, dz, 0, 0, 0, 0, 1, this.m);
        Quaternion.FromRotationMatrixToRef(this.m, this.q);
        spine.rotationQuaternion!.copyFrom(this.q);
        spine.position.set(at[0] + ux * radius * 0.92, at[1] + uy * radius * 0.92, at[2] + uz * radius * 0.92);
        spine.scaling.set(size, size * 1.1, size);
      }
    }
    t.neck.updateVerticesData(VertexBuffer.PositionKind, P);
    t.neck.updateVerticesData(VertexBuffer.NormalKind, N);
  }

  /** A point of head `i` in the world: `z` forward of its skull, `y` up. */
  point(i: number, y: number, z: number, out: Vector3) {
    return Vector3.TransformCoordinatesFromFloatsToRef(0, y, z, this.heads[i].head.computeWorldMatrix(true), out);
  }

  dispose() {
    for (const o of this.owned.reverse()) o.dispose();
  }
}

