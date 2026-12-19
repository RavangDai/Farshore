// Meshes from different scans and packs carry different vertex attributes
// (tangents, second UVs, colours), and Mesh.MergeMeshes refuses to join those.
// Trim every part to what all of them share (always positions and normals;
// UVs if every part has them) before merging.

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";

export function harmonize(parts: Mesh[]) {
  const shared = new Set<string>([VertexBuffer.PositionKind, VertexBuffer.NormalKind]);
  if (parts.every(p => p.isVerticesDataPresent(VertexBuffer.UVKind))) shared.add(VertexBuffer.UVKind);
  for (const p of parts) {
    if (!p.isVerticesDataPresent(VertexBuffer.NormalKind)) {
      const normals: number[] = [];
      VertexData.ComputeNormals(p.getVerticesData(VertexBuffer.PositionKind)!, p.getIndices()!, normals);
      p.setVerticesData(VertexBuffer.NormalKind, normals);
    }
    for (const kind of p.getVerticesDataKinds()) if (!shared.has(kind)) p.removeVerticesData(kind);
  }
}

/** Merge parts into one mesh (disposing them), after trimming them to a shared set of attributes. */
export function mergeParts(parts: Mesh[]) {
  if (parts.length === 1) return parts[0];
  harmonize(parts);
  return Mesh.MergeMeshes(parts, true, true);
}
