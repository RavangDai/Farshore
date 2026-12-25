// The voyage's sky and the Veil, painted from code for each route's weather:
// no image is downloaded, so the arcade edition (which ships no open-world
// assets) can sail too.
//
// The sky is a dome with a painted panorama (the gradient, clouds, stars) and
// the world plugin's sky surface on top (the sun's glow, the horizon haze that
// meets the fog). The Veil is a ring of pale light standing on the horizon all
// round, as far out as the sea goes: the wall of storm no ship has passed.

import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { paintedTexture } from "../world/environment/world-materials.ts";
import { worldPlugin } from "../world/environment/world-material-plugin.ts";
import type { VoyageWeather } from "../../lib/story/voyage.ts";

/** A seeded random (mulberry32): the same route always gets the same clouds. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

/** The panorama: the canvas's top row is the zenith and its bottom row the horizon; it wraps all the way round. */
export function paintSky(ctx: CanvasRenderingContext2D, w: number, h: number, weather: VoyageWeather, seed: number) {
  const random = seeded(seed);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, weather.sky[0]);
  sky.addColorStop(0.62, weather.sky[1]);
  sky.addColorStop(1, weather.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  if (weather.stars) {
    for (let i = 0; i < 520; i++) {
      const y = Math.pow(random(), 1.6) * h * 0.8;
      ctx.fillStyle = `rgba(235,240,255,${(0.25 + random() * 0.75) * (1 - y / (h * 0.8))})`;
      const r = random() < 0.08 ? 1.6 : 0.8;
      ctx.fillRect(random() * w, y, r, r);
    }
  }
  // Clouds: soft lobes, flatter and smaller towards the horizon, with darker undersides.
  const count = Math.round(weather.clouds * 90);
  for (let i = 0; i < count; i++) {
    const y = h * (0.3 + Math.pow(random(), 0.7) * 0.66);
    const near = 1 - (y / h - 0.3) / 0.7;
    const rx = (40 + random() * 120) * (0.45 + near * 0.9), ry = rx * (0.22 + random() * 0.12);
    const x = random() * w;
    for (const dx of [0, -w, w]) {
      for (let lobe = 0; lobe < 4; lobe++) {
        const lx = x + dx + (random() - 0.5) * rx, ly = y + (random() - 0.5) * ry;
        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, rx * 0.7);
        const a = (0.18 + random() * 0.3) * (0.4 + weather.clouds * 0.6);
        g.addColorStop(0, rgba(weather.cloudColour, a));
        g.addColorStop(1, rgba(weather.cloudColour, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(lx, ly, rx * 0.7, ry * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Overcast: one more veil of cloud over everything, so the sky reads as a lid.
  if (weather.clouds > 0.8) {
    ctx.fillStyle = rgba(weather.cloudColour, (weather.clouds - 0.8) * 3);
    ctx.fillRect(0, 0, w, h);
  }
}

/** The sky dome: an inverted hemisphere (with a skirt below the horizon the sea hides), drawn at infinite distance. */
export function skyDome(scene: Scene, weather: VoyageWeather, seed: number) {
  const rings = 20, segs = 48, radius = 950;
  const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const e = -0.14 + (i / rings) * (Math.PI / 2 + 0.14);
    // v = 0 is the canvas's top row (paintedTexture uploads it unflipped): the zenith.
    const v = 1 - Math.max(0, e) / (Math.PI / 2);
    for (let j = 0; j <= segs; j++) {
      const theta = (j / segs) * Math.PI * 2;
      const x = Math.cos(theta) * Math.cos(e), y = Math.sin(e), z = Math.sin(theta) * Math.cos(e);
      positions.push(x * radius, y * radius, z * radius);
      normals.push(-x, -y, -z);
      uvs.push(j / segs, v);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const mesh = new Mesh("voyage-sky", scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  const texture = paintedTexture("voyage-sky", scene, 1024, 256, (ctx, w, h) => paintSky(ctx, w, h, weather, seed));
  const mat = new PBRMaterial("voyage-sky", scene);
  mat.unlit = true;
  mat.albedoTexture = texture;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mat.disableDepthWrite = true;
  worldPlugin(mat)?.setSurface("sky");
  mesh.material = mat;
  mesh.infiniteDistance = true;
  mesh.isPickable = false;
  mesh.applyFog = false;
  return { mesh, material: mat, texture };
}

/** The Veil's light: vertical shafts of pale storm, brightest at the sea and fading upwards, none with an edge. */
export function paintVeil(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  const random = seeded(seed);
  // How bright each column stands and how high it reaches: soft-sided shafts, summed round the ring.
  const bright = new Float32Array(w), reach = new Float32Array(w);
  for (let i = 0; i < 90; i++) {
    const x = random() * w, half = 5 + random() * random() * 46, strength = 0.1 + random() * 0.3, tall = 0.35 + random() * 0.6;
    for (let k = Math.ceil(-half * 2.4); k <= half * 2.4; k++) {
      const at = (Math.round(x + k) + w * 2) % w, soft = strength * Math.exp(-((k / half) ** 2));
      bright[at] += soft;
      reach[at] += soft * tall;
    }
  }
  const image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const up = 1 - (y + 0.5) / h, base = 0.5 * Math.exp(-up * 3.6) * (1 - up);
    for (let x = 0; x < w; x++) {
      const tall = bright[x] > 0 ? reach[x] / bright[x] : 0.5, k = Math.max(0, 1 - up / tall);
      const o = (y * w + x) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = 255;
      image.data[o + 3] = 255 * Math.min(1, base + bright[x] * 0.5 * k * k * (3 - 2 * k));
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** The Veil itself: an open ring `radius` out, `height` tall, added to whatever is behind it and untouched by the fog. */
export function veilRing(scene: Scene, radius: number, height: number, tint: Color3, seed: number) {
  const segs = 64;
  const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let j = 0; j <= segs; j++) {
    const theta = (j / segs) * Math.PI * 2, x = Math.cos(theta), z = Math.sin(theta);
    positions.push(x * radius, -30, z * radius, x * radius, height, z * radius);
    normals.push(-x, 0, -z, -x, 0, -z);
    // The canvas's bottom row (the bright foot of the light) at the sea, its top row (clear) at the top.
    uvs.push((j / segs) * 3, 1, (j / segs) * 3, 0);
  }
  for (let j = 0; j < segs; j++) {
    const a = j * 2;
    indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  const mesh = new Mesh("voyage-veil", scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  const texture = paintedTexture("voyage-veil", scene, 1024, 256, (ctx, w, h) => paintVeil(ctx, w, h, seed), true);
  const mat = new PBRMaterial("voyage-veil", scene);
  mat.unlit = true;
  mat.albedoTexture = texture;
  mat.useAlphaFromAlbedoTexture = true;
  mat.albedoColor = tint;
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.applyFog = false;
  mesh.alphaIndex = 5;
  return { mesh, material: mat, texture };
}
