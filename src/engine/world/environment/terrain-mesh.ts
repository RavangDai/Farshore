// TerrainManager: turns a TerrainField into Babylon meshes and colliders.
//
// The grid is split into square chunks (frustum culling, and smaller physics
// shapes); every chunk shares one PBR material whose world plugin blends the
// four surface layers from a per-vertex splat attribute. Colliders are
// triangle meshes built from the same vertices, so what you see is exactly
// what you stand on.

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Scene } from "@babylonjs/core/scene";
import type { TerrainField } from "./terrain-field.ts";
import { worldPlugin, type TerrainTextures } from "./world-material-plugin.ts";

export type TerrainBuild = { chunks: Mesh[]; material: PBRMaterial };

export function buildTerrain(field: TerrainField, scene: Scene, textures: TerrainTextures, chunkCells = 52): TerrainBuild {
  const material = new PBRMaterial("terrain", scene);
  material.metallic = 0;
  material.roughness = 0.92;
  material.environmentIntensity = 0.85;
  material.specularIntensity = 0.6;
  // The plugin writes albedo and normals; the base colour stays white.
  const plugin = worldPlugin(material);
  if (!plugin) throw new Error("World material plugin is not registered");
  plugin.setSurface("terrain", textures);
  plugin.bump = 0.75;

  const n = field.cells + 1;
  const chunks: Mesh[] = [];
  const perSide = Math.ceil(field.cells / chunkCells);
  for (let cz = 0; cz < perSide; cz++) {
    for (let cx = 0; cx < perSide; cx++) {
      const x0 = cx * chunkCells, z0 = cz * chunkCells;
      const x1 = Math.min(field.cells, x0 + chunkCells), z1 = Math.min(field.cells, z0 + chunkCells);
      // Skip chunks that are entirely deep sea floor: nobody sees them through the water.
      let top = -Infinity;
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) top = Math.max(top, field.heights[iz * n + ix]);
      if (top < -6.5) continue;
      const w = x1 - x0 + 1, d = z1 - z0 + 1;
      const positions = new Float32Array(w * d * 3);
      const normals = new Float32Array(w * d * 3);
      const uvs = new Float32Array(w * d * 2);
      const splat = new Float32Array(w * d * 4);
      const nrm: [number, number, number] = [0, 1, 0];
      for (let j = 0; j < d; j++) {
        for (let i = 0; i < w; i++) {
          const ix = x0 + i, iz = z0 + j, k = j * w + i, g = iz * n + ix;
          const x = ix * field.step - field.half, z = iz * field.step - field.half;
          positions[k * 3] = x;
          positions[k * 3 + 1] = field.heights[g];
          positions[k * 3 + 2] = z;
          field.normalAt(x, z, nrm);
          normals[k * 3] = nrm[0];
          normals[k * 3 + 1] = nrm[1];
          normals[k * 3 + 2] = nrm[2];
          uvs[k * 2] = x / 8;
          uvs[k * 2 + 1] = z / 8;
          for (let c = 0; c < 4; c++) splat[k * 4 + c] = field.weights[g * 4 + c];
        }
      }
      // Same winding as Babylon's own ground builder: counter-clockwise in the (x, z) plane.
      const indices = new Uint32Array((w - 1) * (d - 1) * 6);
      let o = 0;
      for (let j = 0; j < d - 1; j++) {
        for (let i = 0; i < w - 1; i++) {
          const a = j * w + i, b = a + 1, c = a + w, e = c + 1;
          indices[o++] = a; indices[o++] = b; indices[o++] = c;
          indices[o++] = b; indices[o++] = e; indices[o++] = c;
        }
      }
      const mesh = new Mesh(`terrain-${cx}-${cz}`, scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.indices = indices;
      vd.applyToMesh(mesh, false);
      mesh.setVerticesData("ow_splat", splat, false, 4);
      mesh.material = material;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
      chunks.push(mesh);
    }
  }
  return { chunks, material };
}
