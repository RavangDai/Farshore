// Scattering models from the vegetation and prop packs with thin instances.
//
// Each model in a pack (one root node per model) has its meshes baked into
// world space at the origin, standing on y = 0, so a placement is just a
// scale, a turn and a position. Every model is one draw call per material;
// small things (grass, flowers) draw only within a distance the graphics
// preset sets.

import type { Scene } from "@babylonjs/core/scene";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Meshes/thinInstanceMesh";

export type Model = {
  name: string;
  meshes: Mesh[];
  /** Height and footprint radius at scale 1 (metres). */
  height: number;
  radius: number;
};

export type Instance = { x: number; y: number; z: number; yaw: number; scale: number; tilt?: number; stretch?: number };

const _q = new Quaternion();
const _s = new Vector3();
const _t = new Vector3();
const _m = new Matrix();

export class ModelLibrary {
  readonly models = new Map<string, Model>();
  private container: AssetContainer;
  private placed = new Map<string, { model: Model; matrices: Float32Array; xz: Float32Array; count: number; range: number; drawn: Float32Array }>();
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private lastScale = 1;

  constructor(container: AssetContainer) {
    this.container = container;
    container.addAllToScene();
    const root = container.meshes.find(m => m.name === "__root__");
    if (!root) throw new Error("Model pack without a root");
    for (const node of root.getChildren(undefined, true)) {
      const meshes = (node.getChildMeshes(false) as AbstractMesh[]).filter((m): m is Mesh => m.getTotalVertices() > 0) as Mesh[];
      if (!meshes.length) continue;
      for (const m of meshes) {
        m.computeWorldMatrix(true);
        m.setParent(null);
        // Bake the pack's handedness flip and node scale into the vertices (faces re-wind on a mirror).
        m.bakeCurrentTransformIntoVertices();
        m.isPickable = false;
        m.receiveShadows = true;
        m.isVisible = false;
      }
      // Recentre: the base of the model (the trunk, the foot of a rock) at the origin, standing on y = 0.
      let minY = Infinity, maxY = -Infinity;
      for (const m of meshes) {
        const p = m.getVerticesData("position");
        if (!p) continue;
        for (let i = 1; i < p.length; i += 3) {
          minY = Math.min(minY, p[i]);
          maxY = Math.max(maxY, p[i]);
        }
      }
      const foot = minY + (maxY - minY) * 0.06;
      let cx = 0, cz = 0, count = 0;
      for (const m of meshes) {
        const p = m.getVerticesData("position");
        if (!p) continue;
        for (let i = 0; i < p.length; i += 3) {
          if (p[i + 1] > foot) continue;
          cx += p[i];
          cz += p[i + 2];
          count++;
        }
      }
      cx = count ? cx / count : 0;
      cz = count ? cz / count : 0;
      let radius = 0;
      for (const m of meshes) {
        m.position.set(-cx, -minY, -cz);
        m.rotation.setAll(0);
        m.rotationQuaternion = null;
        m.scaling.setAll(1);
        m.bakeCurrentTransformIntoVertices();
        m.refreshBoundingInfo();
        const b = m.getBoundingInfo().boundingBox;
        radius = Math.max(radius, Math.hypot(b.maximum.x, b.maximum.z), Math.hypot(b.minimum.x, b.minimum.z));
      }
      this.models.set(node.name, { name: node.name, meshes, height: maxY - minY, radius });
    }
  }

  get(name: string) {
    const m = this.models.get(name);
    if (!m) throw new Error(`No model ${name} in the pack`);
    return m;
  }

  /**
   * Place instances of a model (appending to any placed before). One thin-instanced
   * mesh per model part: Babylon keeps thin-instance matrices on the geometry, so
   * clones sharing it cannot hold separate lists. `range` > 0 draws only the
   * instances within that distance of the camera (see updateRanges). Returns the
   * meshes (for shadows).
   */
  scatter(name: string, instances: Instance[], options: { range?: number } = {}) {
    const model = this.get(name);
    if (!instances.length) return [];
    let placed = this.placed.get(name);
    if (!placed) this.placed.set(name, (placed = { model, matrices: new Float32Array(0), xz: new Float32Array(0), count: 0, range: 0, drawn: new Float32Array(0) }));
    const add = new Float32Array(instances.length * 16);
    const xz = new Float32Array(instances.length * 2);
    instances.forEach((inst, i) => {
      Quaternion.RotationYawPitchRollToRef(inst.yaw, inst.tilt ?? 0, 0, _q);
      _s.set(inst.scale, inst.scale * (inst.stretch ?? 1), inst.scale);
      _t.set(inst.x, inst.y, inst.z);
      Matrix.ComposeToRef(_s, _q, _t, _m);
      _m.copyToArray(add, i * 16);
      xz[i * 2] = inst.x;
      xz[i * 2 + 1] = inst.z;
    });
    const merged = new Float32Array(placed.matrices.length + add.length);
    merged.set(placed.matrices);
    merged.set(add, placed.matrices.length);
    const mergedXz = new Float32Array(placed.xz.length + xz.length);
    mergedXz.set(placed.xz);
    mergedXz.set(xz, placed.xz.length);
    placed.matrices = merged;
    placed.xz = mergedXz;
    placed.count += instances.length;
    placed.range = options.range ?? placed.range;
    // The drawn buffer: all instances, or the near ones packed at the front.
    placed.drawn = new Float32Array(merged);
    for (const mesh of model.meshes) {
      mesh.isVisible = true;
      mesh.doNotSyncBoundingInfo = true;
      mesh.thinInstanceSetBuffer("matrix", placed.drawn, 16, !placed.range);
      // Bounds over every instance, kept when only the near ones draw.
      mesh.thinInstanceRefreshBoundingInfo(false);
      mesh.freezeWorldMatrix();
    }
    this.lastX = Number.NaN;
    return model.meshes;
  }

  /**
   * Range-limited models draw only the instances near (x, z); the list is
   * rebuilt when the camera has moved a few metres.
   */
  updateRanges(x: number, z: number, scale = 1) {
    if (Math.hypot(x - this.lastX, z - this.lastZ) < 3 && scale === this.lastScale) return;
    this.lastX = x;
    this.lastZ = z;
    this.lastScale = scale;
    for (const placed of this.placed.values()) {
      if (!placed.range) continue;
      const r2 = (placed.range * scale) ** 2;
      let n = 0;
      for (let i = 0; i < placed.count; i++) {
        const dx = placed.xz[i * 2] - x;
        const dz = placed.xz[i * 2 + 1] - z;
        if (dx * dx + dz * dz > r2) continue;
        if (n !== i) placed.drawn.set(placed.matrices.subarray(i * 16, i * 16 + 16), n * 16);
        n++;
      }
      for (const mesh of placed.model.meshes) {
        mesh.isVisible = n > 0;
        if (!n) continue;
        mesh.thinInstanceCount = n;
        mesh.thinInstanceBufferUpdated("matrix");
      }
    }
  }

  dispose() {
    this.placed.clear();
    this.container.removeAllFromScene();
    this.container.dispose();
  }
}
