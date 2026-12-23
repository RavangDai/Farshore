// One skeleton per character instead of one per mesh.
//
// The character GLBs are packed with gltfpack, which quantizes vertex positions
// (KHR_mesh_quantization). A skinned mesh ignores its node transform, so gltfpack
// folds each mesh's dequantization (a scale and offset) into that mesh's own
// inverse bind matrices, and every mesh gets its own skin. Babylon makes a
// skeleton per skin: a citizen arrives with 8 skeletons of 65 bones, the hero
// with 13, and each is recomputed and uploaded every frame. Ithaca's crowd came
// to 254 skeletons and 6.4 ms of the frame.
//
// Here the per-mesh difference D (the same matrix for every bone) is measured
// from the bind matrices, baked into that mesh's positions (and normals, if D
// rotates or scales unevenly), and the mesh then shares the first skeleton.
// Run once on a loaded container, before any instantiation. A mesh whose skin
// differs by more than one matrix keeps its own skeleton.

import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Skeleton } from "@babylonjs/core/Bones/skeleton";

const TOLERANCE = 1e-4;

/** The matrix D with other = D x base for every bone (Babylon multiplies row vectors), or null. */
function offsetBetween(base: Skeleton, other: Skeleton): Matrix | null {
  if (base.bones.length !== other.bones.length) return null;
  let d: Matrix | null = null;
  const inv = new Matrix();
  const candidate = new Matrix();
  for (let i = 0; i < base.bones.length; i++) {
    const a = base.bones[i], b = other.bones[i];
    if (a.name !== b.name || a.getTransformNode() !== b.getTransformNode()) return null;
    a.getAbsoluteInverseBindMatrix().invertToRef(inv);
    b.getAbsoluteInverseBindMatrix().multiplyToRef(inv, candidate);
    if (!d) d = candidate.clone();
    else {
      const x = d.m, y = candidate.m;
      for (let k = 0; k < 16; k++) if (Math.abs(x[k] - y[k]) > TOLERANCE * Math.max(1, Math.abs(x[k]))) return null;
    }
  }
  return d;
}

function bake(mesh: Mesh, d: Matrix) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind, true, true);
  if (!pos) return false;
  const v = new Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    v.set(pos[i], pos[i + 1], pos[i + 2]);
    Vector3.TransformCoordinatesToRef(v, d, v);
    pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z;
  }
  // Uniform scale and offset (what quantization adds) leave normals alone; anything else does not.
  const sx = Math.hypot(d.m[0], d.m[1], d.m[2]), sy = Math.hypot(d.m[4], d.m[5], d.m[6]), sz = Math.hypot(d.m[8], d.m[9], d.m[10]);
  const plain = Math.abs(sx - sy) < 1e-5 * sx && Math.abs(sx - sz) < 1e-5 * sx && Math.abs(d.m[1]) + Math.abs(d.m[2]) + Math.abs(d.m[4]) + Math.abs(d.m[6]) + Math.abs(d.m[8]) + Math.abs(d.m[9]) < 1e-6 * sx;
  const updates: [string, Float32Array | number[]][] = [[VertexBuffer.PositionKind, pos]];
  if (!plain) {
    const n = mesh.getVerticesData(VertexBuffer.NormalKind, true, true);
    if (n) {
      const nm = Matrix.Transpose(d.clone().invert());
      for (let i = 0; i < n.length; i += 3) {
        v.set(n[i], n[i + 1], n[i + 2]);
        Vector3.TransformNormalToRef(v, nm, v);
        v.normalize();
        n[i] = v.x; n[i + 1] = v.y; n[i + 2] = v.z;
      }
      updates.push([VertexBuffer.NormalKind, n]);
    }
  }
  // Float buffers replace the quantized ones (setVerticesData picks the float type).
  for (const [kind, data] of updates) mesh.setVerticesData(kind, data as Float32Array, false);
  mesh.refreshBoundingInfo({ applySkeleton: false, applyMorph: false });
  return true;
}

/** Makes every mesh in the container that can share the first skeleton share it. Returns the skeletons removed. */
export function shareSkeleton(container: AssetContainer): number {
  const skinned = container.meshes.filter((m): m is Mesh => m instanceof Mesh && !!m.skeleton && m.getTotalVertices() > 0);
  if (skinned.length < 2) return 0;
  const base = skinned[0].skeleton!;
  const dropped = new Set<Skeleton>();
  for (const mesh of skinned) {
    // A facial morph's positions use its original bind frame.
    if (mesh.morphTargetManager) continue;
    const own = mesh.skeleton!;
    if (own === base) continue;
    const d = offsetBetween(base, own);
    if (!d || !bake(mesh, d)) continue;
    mesh.skeleton = base;
    dropped.add(own);
  }
  // Remove a skeleton only if no mesh (of any kind) still uses it.
  for (const s of dropped) {
    if (container.meshes.some(m => m.skeleton === s)) continue;
    const i = container.skeletons.indexOf(s);
    if (i >= 0) container.skeletons.splice(i, 1);
    s.dispose();
  }
  return dropped.size;
}

const SIZES: Record<string, number> = {
  [VertexBuffer.PositionKind]: 3,
  [VertexBuffer.NormalKind]: 3,
  [VertexBuffer.TangentKind]: 4,
  [VertexBuffer.UVKind]: 2,
  [VertexBuffer.UV2Kind]: 2,
  [VertexBuffer.ColorKind]: 4,
  [VertexBuffer.MatricesIndicesKind]: 4,
  [VertexBuffer.MatricesWeightsKind]: 4,
  [VertexBuffer.MatricesIndicesExtraKind]: 4,
  [VertexBuffer.MatricesWeightsExtraKind]: 4,
};

/**
 * After shareSkeleton: joins a character's skinned meshes that share skeleton,
 * material, parent and local transform into one mesh per material (a citizen's
 * ten meshes become five or six draws). Only meshes with the same vertex
 * attributes join, so nothing is padded or invented. Returns the meshes removed.
 */
export function mergeByMaterial(container: AssetContainer): number {
  const scene = container.scene;
  const groups = new Map<string, Mesh[]>();
  for (const m of container.meshes) {
    if (!(m instanceof Mesh) || !m.skeleton || !m.material || m.getTotalVertices() === 0 || m.morphTargetManager || m.subMeshes?.length !== 1) continue;
    const kinds = m.getVerticesDataKinds().filter(k => k in SIZES).sort().join(",");
    const t = [m.position, m.rotationQuaternion ?? m.rotation, m.scaling].map(v => v.asArray().map(n => n.toFixed(5)).join(" ")).join("|");
    const key = `${m.skeleton.uniqueId}#${m.material.uniqueId}#${m.parent?.uniqueId ?? "-"}#${kinds}#${t}#${m.sideOrientation}`;
    const list = groups.get(key) ?? [];
    list.push(m);
    groups.set(key, list);
  }
  let removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const first = list[0];
    const kinds = first.getVerticesDataKinds().filter(k => k in SIZES);
    const total = list.reduce((n, m) => n + m.getTotalVertices(), 0);
    const data = new Map<string, Float32Array>();
    for (const k of kinds) data.set(k, new Float32Array(total * SIZES[k]));
    const indexCount = list.reduce((n, m) => n + (m.getTotalIndices() || 0), 0);
    const indices = total > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    let vBase = 0, iBase = 0, ok = true;
    for (const m of list) {
      const n = m.getTotalVertices();
      for (const k of kinds) {
        const src = m.getVerticesData(k, true, true);
        if (!src || src.length !== n * SIZES[k]) { ok = false; break; }
        data.get(k)!.set(src, vBase * SIZES[k]);
      }
      if (!ok) break;
      const idx = m.getIndices(true, true);
      if (!idx) { ok = false; break; }
      for (let i = 0; i < idx.length; i++) indices[iBase + i] = idx[i] + vBase;
      vBase += n;
      iBase += idx.length;
    }
    if (!ok) continue;
    const merged = new Mesh(`${first.name}+${list.length - 1}`, scene);
    scene.removeMesh(merged);
    for (const [k, d] of data) merged.setVerticesData(k, d, false, SIZES[k]);
    merged.setIndices(indices, total);
    const geometry = merged.geometry;
    if (geometry) {
      scene.removeGeometry(geometry);
      container.geometries.push(geometry);
    }
    merged.material = first.material;
    // The glTF loader winds its meshes its own way: without it the joined body draws inside out.
    merged.sideOrientation = first.sideOrientation;
    merged.skeleton = first.skeleton;
    merged.numBoneInfluencers = Math.max(...list.map(m => m.numBoneInfluencers));
    merged.parent = first.parent;
    merged.position.copyFrom(first.position);
    if (first.rotationQuaternion) merged.rotationQuaternion = first.rotationQuaternion.clone();
    else merged.rotation.copyFrom(first.rotation);
    merged.scaling.copyFrom(first.scaling);
    merged.refreshBoundingInfo({ applySkeleton: false, applyMorph: false });
    container.meshes.push(merged);
    for (const m of list) {
      m.dispose(false, false);
      const i = container.meshes.indexOf(m);
      if (i >= 0) container.meshes.splice(i, 1);
    }
    removed += list.length - 1;
  }
  return removed;
}
