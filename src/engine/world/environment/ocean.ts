// OceanSystem: the sea around the island.
//
// A dense grid over the shallows (2 m) carries the water depth at each
// vertex, read from the terrain, so the plugin can colour turquoise shallows
// and deep blue, break foam on the sand and fade the swell near shore. A
// coarse outer plane runs to the horizon. Both share one PBR material, so the
// sea reflects the sky's image-based light and takes fog like everything else.

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import type { TerrainField } from "./terrain-field.ts";
import { worldPlugin } from "./world-material-plugin.ts";

/** A square sea grid centred on the origin, carrying the water depth per vertex (`ow_depth`); `hole` leaves the middle open for a denser grid. */
export function seaGrid(name: string, scene: Scene, size: number, step: number, depthAt: (x: number, z: number) => number, hole = 0) {
  const n = Math.round(size / step) + 1;
  const half = size / 2;
  const positions: number[] = [], normals: number[] = [], depth: number[] = [], indices: number[] = [];
  const index = new Int32Array(n * n).fill(-1);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = -half + i * step, z = -half + j * step;
      // The outer plane leaves a hole exactly where the dense grid lies; the edges share grid lines.
      if (hole > 0 && Math.abs(x) < hole - 1e-3 && Math.abs(z) < hole - 1e-3) continue;
      index[j * n + i] = positions.length / 3;
      positions.push(x, 0, z);
      normals.push(0, 1, 0);
      depth.push(depthAt(x, z));
    }
  }
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = index[j * n + i], b = index[j * n + i + 1], c = index[(j + 1) * n + i], d = index[(j + 1) * n + i + 1];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      indices.push(a, b, c, b, d, c);
    }
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  mesh.setVerticesData("ow_depth", new Float32Array(depth), false, 1);
  return mesh;
}

export class Ocean {
  readonly meshes: Mesh[];
  readonly material: PBRMaterial;

  /** `step`: the near grid's spacing (2 m; 4 m on Low, which halves the swell and foam detail). */
  constructor(scene: Scene, field: TerrainField, waterLevel = 0, step = 2) {
    const m = new PBRMaterial("ocean", scene);
    m.metallic = 0;
    m.roughness = 0.07;
    m.albedoColor = new Color3(1, 1, 1);
    m.environmentIntensity = 1.1;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    m.alpha = 0.999;
    m.backFaceCulling = true;
    m.specularIntensity = 1.2;
    worldPlugin(m)?.setSurface("ocean");
    this.material = m;
    const depthAt = (x: number, z: number) => Math.max(0, waterLevel - field.heightAt(x, z));
    // The dense grid covers the terrain; beyond it the sea is deep everywhere.
    const inner = seaGrid("ocean-near", scene, field.size, step, depthAt);
    // 4004 m in 26 m cells puts grid lines on the dense grid's edges (+-130 m for a 260 m island grid).
    const cell = field.size / 10;
    const outer = seaGrid("ocean-far", scene, cell * (2 * Math.round(2002 / cell)), cell, () => 30, field.size / 2);
    this.meshes = [inner, outer];
    for (const mesh of this.meshes) {
      mesh.material = m;
      mesh.position.y = waterLevel;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.alphaIndex = 10;
      mesh.freezeWorldMatrix();
    }
    // The swell moves vertices: never cull the near grid by its flat bounds.
    inner.alwaysSelectAsActiveMesh = true;
  }

  dispose() {
    for (const m of this.meshes) m.dispose();
    this.material.dispose();
  }
}
