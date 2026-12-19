// Per-frame vertex animation (the sail's cloth, its sheets, the spray, the Sky-Ray's wings) without the
// cost Mesh.updateVerticesData carries: it marks every material's attributes dirty and rebuilds the
// mesh's vertex arrays on each call, so the shaders' defines were re-derived every frame.

import type { Mesh } from "@babylonjs/core/Meshes/mesh";

/**
 * Write `data` straight into the mesh's GPU buffer for `kind`. The buffer must have been made updatable
 * (VertexData.applyToMesh(mesh, true)); a static one falls back to updateVerticesData. The mesh's bounds
 * stay as built, as they did with updateVerticesData(kind, data, false): give a moving mesh room
 * (alwaysSelectAsActiveMesh) if it can leave them.
 */
export function writeVertices(mesh: Mesh, kind: string, data: Float32Array) {
  const buffer = mesh.getVertexBuffer(kind);
  if (buffer?.isUpdatable()) buffer.updateDirectly(data, 0);
  else mesh.updateVerticesData(kind, data, false, false);
}
