import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { paintedTexture } from "../world/environment/world-materials.ts";
import { SAIL_CANVAS, SAIL_TRIM, type SailWind } from "./sail-cloth.ts";
import { writeVertices } from "./write-vertices.ts";

const STRIPS = 20;

/** A two-sided masthead pennant. Each strip bends from a fixed luff. */
export class Pennant {
  readonly mesh: Mesh;
  private readonly positions = new Float32Array((STRIPS + 1) * 6);
  private readonly normals = new Float32Array((STRIPS + 1) * 6);

  constructor(scene: Scene, mast: TransformNode) {
    this.mesh = new Mesh("farshore-pennant", scene);
    this.mesh.parent = mast;
    this.mesh.position.set(0, FARSHORE.mast.height - 0.08, FARSHORE.mast.z);
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    const uvs: number[] = [], indices: number[] = [];
    for (let i = 0; i <= STRIPS; i++) {
      uvs.push(i / STRIPS, 0, i / STRIPS, 1);
      if (i < STRIPS) {
        const top = i * 2;
        indices.push(top, top + 1, top + 2, top + 2, top + 1, top + 3);
      }
    }
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.uvs = uvs;
    data.indices = indices;
    data.applyToMesh(this.mesh, true);

    const texture = paintedTexture("farshore-pennant-cloth", scene, 256, 64, (ctx, w, h) => {
      ctx.fillStyle = SAIL_TRIM;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = SAIL_CANVAS;
      ctx.fillRect(7, 5, w - 7, h - 10);
      ctx.fillStyle = SAIL_TRIM;
      ctx.beginPath();
      ctx.moveTo(41, h * 0.26);
      ctx.lineTo(58, h * 0.5);
      ctx.lineTo(41, h * 0.74);
      ctx.lineTo(24, h * 0.5);
      ctx.fill();
      ctx.globalCompositeOperation = "destination-out";
      for (let y = 0; y < h; y++) {
        const notch = (1 - Math.abs(2 * y / (h - 1) - 1)) * w * 0.32;
        const fray = 1 + 3 * Math.sin(y * 2.4) ** 4;
        ctx.fillRect(w - notch - fray, y, notch + fray, 1);
      }
    }, true);
    const material = new PBRMaterial("farshore-pennant", scene);
    material.albedoTexture = texture;
    material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    material.alphaCutOff = 0.48;
    material.metallic = 0;
    material.roughness = 0.92;
    material.backFaceCulling = false;
    material.twoSidedLighting = true;
    this.mesh.material = material;
  }

  update(t: number, wind: SailWind) {
    const { positions, normals } = this;
    const strength = wind.strength;
    for (let i = 0; i <= STRIPS; i++) {
      const u = i / STRIPS, at = i * 6;
      const length = u * (2.3 + strength * 0.6);
      const ripple = u * (0.08 + strength * 0.15) * Math.sin(t * (5.8 + strength * 5) - u * 14);
      const x = -wind.side * (0.11 + length * 0.55) + ripple;
      const z = -length * 0.84;
      const y = -u * u * (0.57 - 0.42 * strength) + ripple * 0.8;
      positions[at] = x;
      positions[at + 1] = y;
      positions[at + 2] = z;
      positions[at + 3] = x;
      positions[at + 4] = y - 0.76 + 0.25 * u;
      positions[at + 5] = z;
    }
    for (let i = 0; i <= STRIPS; i++) {
      const a = Math.max(0, i - 1) * 6, b = Math.min(STRIPS, i + 1) * 6;
      const dx = positions[b] - positions[a], dz = positions[b + 2] - positions[a + 2];
      const length = Math.sqrt(dx * dx + dz * dz);
      normals[i * 6] = normals[i * 6 + 3] = -dz / length;
      normals[i * 6 + 2] = normals[i * 6 + 5] = dx / length;
    }
    writeVertices(this.mesh, VertexBuffer.PositionKind, positions);
    writeVertices(this.mesh, VertexBuffer.NormalKind, normals);
  }

  dispose() {
    this.mesh.dispose(false, true);
  }
}
