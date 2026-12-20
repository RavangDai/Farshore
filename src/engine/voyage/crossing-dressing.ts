import { Color3 } from "@babylonjs/core/Maths/math.color";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Material } from "@babylonjs/core/Materials/material";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import { Geo } from "../ships/geo.ts";
import type { ShipMaterials } from "../ships/ship-materials.ts";
import { VOYAGE_SHIP } from "../../lib/story/voyage.ts";
import { smooth, span } from "../../lib/story/cinema.ts";
import { wreck } from "./islands/islands.ts";
import { seeded } from "./sky.ts";

type Piece = { mesh: Mesh; x: number; y: number; z: number; seed: number; born: number };

function dress(scene: Scene, name: string, geo: Geo, material: Material) {
  geo.computeNormals();
  const data = new VertexData();
  data.positions = geo.positions;
  data.uvs = geo.uvs;
  data.normals = geo.normals;
  data.indices = geo.indices;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

/** World-space dressing along the ship's course, sampled by the film clock. */
export class CrossingDressing {
  private readonly petals: Piece[] = [];
  private readonly flotsam: Piece[] = [];
  private readonly owned: { dispose(): void }[] = [];

  constructor(scene: Scene, ship: ShipMaterials, options: { petals: boolean; wrecks: boolean; detail: number }) {
    const random = seeded(1_740_821);
    if (options.wrecks) {
      const timber = new Geo(), dark = new Geo();
      const field = [[-17, 74, 0.65, -0.32, 19], [23, 118, -0.28, 0.29, 24], [-27, 142, 1.2, -0.51, 27], [12, 190, 0.71, 0.82, 21], [-35, 230, 2.4, -0.68, 31]] as const;
      for (const [x, z, yaw, roll, length] of field.slice(0, options.detail ? field.length : 3)) wreck(timber, dark, x, z, yaw, roll, length);
      this.owned.push(dress(scene, "driftwreck-channel-ribs", timber, ship.timber), dress(scene, "driftwreck-channel-planking", dark, ship.dark));
      for (let i = 0; i < (options.detail ? 15 : 7); i++) {
        const size = 0.55 + random() * 2.1, geo = new Geo();
        geo.box(0, 0, 0, size * 0.25, 0.11, size, 0, 1);
        if (i % 3 === 0) geo.box(0.11, 0.11, 0, size * 0.52, 0.07, size * 0.29, 0.52, 1);
        const mesh = dress(scene, `driftwreck-debris-${i}`, geo, ship.timber);
        this.owned.push(mesh);
        this.flotsam.push({ mesh, x: (i % 2 ? -1 : 1) * (9 + random() * 27), y: 0, z: 37 + i * 7.8, seed: random() * 6.28, born: 0 });
      }
    }
    if (options.petals) {
      const pigment = new PBRMaterial("hushbloom-petal-pigment", scene);
      pigment.albedoColor = Color3.FromHexString("#d594b1").toLinearSpace();
      pigment.roughness = 0.78;
      pigment.metallic = 0;
      pigment.backFaceCulling = false;
      pigment.twoSidedLighting = true;
      this.owned.push(pigment);
      const shape = new Geo();
      shape.vertex(0, -0.043, 0.001, 0.5, 0);
      shape.vertex(-0.022, -0.005, -0.006, 0, 0.44);
      shape.vertex(0, 0.007, 0.007, 0.5, 0.56);
      shape.vertex(0.020, -0.004, -0.005, 1, 0.46);
      shape.vertex(-0.012, 0.029, 0.003, 0.25, 0.86);
      shape.vertex(0.001, 0.042, 0.017, 0.52, 1);
      shape.vertex(0.014, 0.024, 0.005, 0.79, 0.83);
      shape.indices.push(0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 5, 2, 5, 6, 2, 6, 3);
      const first = dress(scene, "hushbloom-petal", shape, pigment);
      for (let i = 0; i < (options.detail ? 22 : 10); i++) {
        const mesh = i === 0 ? first : first.clone(`hushbloom-petal-${i}`)!;
        mesh.scaling.setAll(0.75 + random() * 0.75);
        this.owned.push(mesh);
        this.petals.push({ mesh, x: -2.7 + random() * 5.4, y: 2.8 + random() * 3.1, z: 4.7 + random() * 8.2, seed: random() * 6.28, born: random() * 6.7 - 1.8 });
      }
    }
  }

  update(t: number, water: (x: number, z: number) => number, side: number) {
    for (const { mesh, x: startX, z: startZ, seed } of this.flotsam) {
      const x = startX + 0.16 * t + 0.12 * Math.sin(t + seed), z = startZ + 0.33 * t;
      const y = water(x, z);
      mesh.position.set(x, y + 0.035, z);
      mesh.rotation.set((water(x, z - 0.48) - water(x, z + 0.48)) * 0.8, seed + 0.035 * t, (water(x + 0.4, z) - water(x - 0.4, z)) * 0.8);
    }
    for (const { mesh, x: startX, y: startY, z: startZ, seed, born } of this.petals) {
      const age = t - born;
      const fade = smooth(span(age, 0, 0.35)) * (1 - smooth(span(age, 2.2, 3.7)));
      mesh.visibility = fade;
      mesh.rotation.set(seed + age * 2.3, seed - age * 1.24, Math.sin(seed + age * 2.1) * 0.65);
      mesh.position.set(startX - side * age * 1.0 + Math.sin(seed + age * 2) * 0.26, startY - age * 0.37, startZ + VOYAGE_SHIP.speed * born + age * 2.45);
    }
  }

  dispose() {
    for (const entry of this.owned) entry.dispose();
  }
}
