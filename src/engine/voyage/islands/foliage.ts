import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { Geo } from "../../ships/geo.ts";
import { writeVertices } from "../../ships/write-vertices.ts";
import { paintedTexture } from "../../world/environment/world-materials.ts";
import { rand } from "../ocean/spray.ts";

function paintFoliage(ctx: CanvasRenderingContext2D) {
  // Grass blades in the left half, fern stems and leaflets in the right half.
  for (let i = 0; i < 32; i++) {
    const x = 64 + (rand(i, 1) - 0.5) * 51;
    const tip = Math.min(122, Math.max(6, x + (rand(i, 2) - 0.5) * 101));
    const y = 6 + rand(i, 3) * 69;
    ctx.fillStyle = ["#556039", "#6b7746", "#81864e", "#a19858"][i % 4];
    ctx.beginPath();
    ctx.moveTo(x - 3, 125);
    ctx.quadraticCurveTo(x + (tip - x) * 0.12, (125 + y) * 0.6, tip, y);
    ctx.quadraticCurveTo(x + (tip - x) * 0.45 + 4, (125 + y) * 0.51, x + 3, 125);
    ctx.fill();
  }
  for (const [tipX, tipY] of [[144, 57], [159, 31], [186, 10], [212, 17], [238, 42], [246, 65]]) {
    const stemX = 190, stemY = 125;
    ctx.strokeStyle = "#687247";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(stemX, stemY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    for (let j = 1; j < 9; j++) {
      const u = j / 9;
      const x = stemX + (tipX - stemX) * u, y = stemY + (tipY - stemY) * u;
      const span = 15 * Math.sin(u * Math.PI) + 2;
      for (const side of [-1, 1]) {
        ctx.fillStyle = side < 0 ? "#587540" : "#748947";
        ctx.beginPath();
        ctx.ellipse(x + span * side * 0.45, y - span * 0.25, span * 0.65, 2.4, -side * 0.43, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

export class FoliageKit {
  private readonly material: PBRMaterial;

  constructor(scene: Scene) {
    const material = (this.material = new PBRMaterial("voyage-foliage", scene));
    material.albedoTexture = paintedTexture("voyage-grass-and-ferns", scene, 256, 128, paintFoliage, true);
    material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    material.alphaCutOff = 0.37;
    material.metallic = 0;
    material.roughness = 0.9;
    material.backFaceCulling = false;
    material.twoSidedLighting = true;
  }

  plant(name: string, parent: TransformNode, terrain: Geo, seed: number, count: number, ferns: number, wind: number) {
    const p = terrain.positions, faces = terrain.indices;
    const geo = new Geo();
    const upper: { first: number; height: number; phase: number }[] = [];
    for (let i = 0; i < count * 7 && upper.length < count * 2; i++) {
      const tri = Math.floor(rand(i, seed, 1) * terrain.triangles) * 3;
      const a = faces[tri] * 3, b = faces[tri + 1] * 3, c = faces[tri + 2] * 3;
      const width = Math.max(Math.abs(p[b] - p[a]), Math.abs(p[c] - p[a]), Math.abs(p[b + 2] - p[a + 2]), Math.abs(p[c + 2] - p[a + 2]));
      const rise = Math.max(p[a + 1], p[b + 1], p[c + 1]) - Math.min(p[a + 1], p[b + 1], p[c + 1]);
      if (width < 0.4 || rise > width * 0.54) continue;
      const u = Math.sqrt(rand(i, seed, 2)), v = rand(i, seed, 3);
      const x = p[a] * (1 - u) + p[b] * u * v + p[c] * u * (1 - v);
      const y = p[a + 1] * (1 - u) + p[b + 1] * u * v + p[c + 1] * u * (1 - v);
      const z = p[a + 2] * (1 - u) + p[b + 2] * u * v + p[c + 2] * u * (1 - v);
      if (y < 2.5) continue;
      const fern = rand(i, seed, 4) < ferns;
      const height = (fern ? 1.7 : 1.3) * (0.65 + rand(i, seed, 5));
      const radius = height * (fern ? 0.85 : 0.65);
      const angle = rand(i, seed, 6) * Math.PI;
      const phase = x * 0.11 + z * 0.08;
      const left = fern ? 0.501 : 0.001, right = fern ? 0.999 : 0.499;
      for (const rot of [angle, angle + Math.PI / 2]) {
        const dx = Math.cos(rot), dz = Math.sin(rot);
        const o = geo.vertex(x - dx * radius, y - 0.32, z - dz * radius, left, 0.995, -dz, 0, dx);
        geo.vertex(x + dx * radius, y - 0.32, z + dz * radius, right, 0.995, -dz, 0, dx);
        geo.vertex(x + dx * radius, y + height, z + dz * radius, right, 0.005, -dz, 0, dx);
        geo.vertex(x - dx * radius, y + height, z - dz * radius, left, 0.005, -dz, 0, dx);
        geo.quad(o, o + 1, o + 2, o + 3);
        upper.push({ first: (o + 2) * 3, height, phase });
      }
    }
    if (!upper.length) return null;
    const mesh = new Mesh(name, parent.getScene());
    const positions = Float32Array.from(geo.positions);
    const data = new VertexData();
    data.positions = positions;
    data.normals = geo.normals;
    data.uvs = geo.uvs;
    data.indices = geo.indices;
    data.applyToMesh(mesh, true);
    mesh.material = this.material;
    mesh.parent = parent;
    mesh.isPickable = false;
    return {
      mesh,
      update(t: number) {
        for (let i = 0; i < upper.length; i += 2) {
          const tuft = upper[i];
          const bend = tuft.height * (0.14 + wind * 0.2) * Math.sin(t * (2.6 + wind) + tuft.phase);
          for (let j = i; j < i + 2; j++) {
            const { first } = upper[j];
            positions[first] = geo.positions[first] + bend;
            positions[first + 2] = geo.positions[first + 2] + bend * 0.46;
            positions[first + 3] = geo.positions[first + 3] + bend;
            positions[first + 5] = geo.positions[first + 5] + bend * 0.46;
          }
        }
        writeVertices(mesh, VertexBuffer.PositionKind, positions);
      },
    };
  }

  dispose() {
    this.material.dispose(false, true);
  }
}
