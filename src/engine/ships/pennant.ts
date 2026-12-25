// The pennant at the masthead: a tapered, swallow-tailed flag of the sail's own
// cloth, flying from its staff (its shape: pennant-shape.ts).

import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { clothMaterial, type SailWind } from "./sail-cloth.ts";
import { pennantPicture } from "./sail-paint.ts";
import { writeVertices } from "./write-vertices.ts";
import { PENNANT, PENNANT_GRID, layPennant } from "./pennant-shape.ts";

const { cols: COLS, rows: ROWS } = PENNANT_GRID, STRIDE = COLS + 1;

/** The swallow tail and the threads the wind has teased out of it. */
function tail(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.globalCompositeOperation = "destination-out";
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let torn = 0.5;
  for (let y = 0; y < h; y++) {
    if (y % 3 === 0) torn = torn * 0.55 + rnd() * 0.45;
    const notch = (1 - Math.abs((2 * y) / (h - 1) - 1)) * w * 0.2;
    ctx.fillRect(w - notch - torn * w * 0.05, y, w, 1);
  }
}

export class Pennant {
  readonly mesh: Mesh;
  private readonly cloth: { dispose(): void };
  private readonly positions = new Float32Array(STRIDE * (ROWS + 1) * 3);
  private readonly normals = new Float32Array(STRIDE * (ROWS + 1) * 3);

  constructor(scene: Scene, mast: TransformNode, fine: boolean) {
    this.mesh = new Mesh("farshore-pennant", scene);
    this.mesh.parent = mast;
    this.mesh.position.set(0, FARSHORE.mast.height + FARSHORE.staff, FARSHORE.mast.z);
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    const uvs: number[] = [], indices: number[] = [];
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
      uvs.push(i / COLS, j / ROWS);
      const a = j * STRIDE + i;
      if (i < COLS && j < ROWS) indices.push(a, a + STRIDE, a + 1, a + 1, a + STRIDE, a + STRIDE + 1);
    }
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.uvs = uvs;
    data.indices = indices;
    data.applyToMesh(this.mesh, true);
    const h = fine ? 192 : 128;
    const cloth = clothMaterial("farshore-pennant", scene, pennantPicture(h * 4, h, PENNANT.long, PENNANT.hoist), [PENNANT.long, PENNANT.hoist], { alpha: tail, relief: true });
    this.cloth = cloth;
    // Thinner than the sail: the sky comes through it.
    cloth.material.environmentIntensity = 0.6;
    cloth.material.subSurface.isTranslucencyEnabled = true;
    cloth.material.subSurface.translucencyIntensity = 0.45;
    cloth.material.subSurface.tintColor = new Color3(0.4, 0.48, 0.7);
    cloth.material.subSurface.minimumThickness = 0.02;
    cloth.material.subSurface.maximumThickness = 0.2;
    this.mesh.material = cloth.material;
  }

  update(t: number, wind: SailWind) {
    const { positions: P, normals: N } = this;
    layPennant(P, t, wind);
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
      const k = (j * STRIDE + i) * 3, l = (j * STRIDE + Math.max(0, i - 1)) * 3, r = (j * STRIDE + Math.min(COLS, i + 1)) * 3;
      const a = (Math.max(0, j - 1) * STRIDE + i) * 3, b = (Math.min(ROWS, j + 1) * STRIDE + i) * 3;
      const ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2], bx = P[b] - P[a], by = P[b + 1] - P[a + 1], bz = P[b + 2] - P[a + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, n = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      N[k] = nx / n;
      N[k + 1] = ny / n;
      N[k + 2] = nz / n;
    }
    writeVertices(this.mesh, VertexBuffer.PositionKind, P);
    writeVertices(this.mesh, VertexBuffer.NormalKind, N);
  }

  dispose() {
    this.mesh.dispose();
    this.cloth.dispose();
  }
}
