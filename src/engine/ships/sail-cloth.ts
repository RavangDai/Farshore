// The Farshore's sail (M4.5): a square sail of weathered indigo canvas sewn in
// vertical cloths, carrying Kael's compass rose in a ring with a wave curling
// over its lower right, as the reference art draws it (sail-paint.ts: its
// colour and the relief of its seams and creases; cordage.ts: its weave).
//
// The cloth is a grid hung from the yard: its head is tied to the yard at the
// robands, its clews are held by the sheets, and between them it bellies with
// the wind. Pressure rolls across it from the weather leech to the lee one, the
// leeches bow and shiver, the foot lifts with every gust. Each sewn cloth
// bellies a little between its seams, the bolt rope runs round the edges and
// the reef points hang from the reef band.
// The shape is a pure function of time and the wind (no simulation state), so a
// seek or a still frame always shows the same cloth. Positions and normals are
// rewritten in place every frame: nothing allocates.

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Material } from "@babylonjs/core/Materials/material";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { RegisterClass } from "@babylonjs/core/Misc/typeStore";
import type { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { paintedTexture } from "../world/environment/world-materials.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { writeVertices } from "./write-vertices.ts";
import { Geo, retube } from "./geo.ts";
import { ROPE_LAY, weavePixels } from "./cordage.ts";
import { sailPicture, type ClothPicture } from "./sail-paint.ts";

let weavePattern: ReturnType<typeof weavePixels> | undefined;

/**
 * Cloth lit from behind. Its far side is the side the sun is on, a millimetre away, so the shadow map cannot tell
 * whether this face is behind it: left alone, the light through the canvas comes and goes in black blots.
 */
class ClothLightPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, "FsClothLight", 235, {}, true, true);
  }
  getClassName() {
    return "FsClothLightPlugin";
  }
  isCompatible(shaderLanguage: ShaderLanguage) {
    return shaderLanguage === ShaderLanguage.GLSL;
  }
  getCustomCode(shaderType: string): Record<string, string> | null {
    return shaderType === "fragment" ? { "!aggShadow\\+=shadow;numLights\\+=1\\.0;": "if(preInfo.NdotLUnclamped<0.0)shadow=max(shadow,0.92);aggShadow+=shadow;numLights+=1.0;" } : null;
  }
}
RegisterClass("BABYLON.FsClothLightPlugin", ClothLightPlugin);

/**
 * A cloth's material: its picture, the relief of its sewing and creases, and
 * (seen close) the threads themselves, `metres` the cloth's size.
 */
export function clothMaterial(name: string, scene: Scene, picture: ClothPicture, metres: readonly [number, number], options: { alpha?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; relief: boolean }) {
  const { width, height, colour, relief } = picture;
  const albedo = paintedTexture(`${name}-paint`, scene, width, height, ctx => {
    ctx.putImageData(new ImageData(colour, width, height), 0, 0);
    options.alpha?.(ctx, width, height);
  }, !!options.alpha);
  albedo.anisotropicFilteringLevel = 8;
  albedo.wrapU = albedo.wrapV = Texture.CLAMP_ADDRESSMODE;
  const m = new PBRMaterial(name, scene);
  m.albedoTexture = albedo;
  if (options.alpha) {
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    m.alphaCutOff = 0.48;
  }
  m.metallic = 0;
  m.roughness = 0.92;
  m.backFaceCulling = false;
  m.twoSidedLighting = true;
  new ClothLightPlugin(m);
  const textures: Texture[] = [albedo];
  if (options.relief) {
    const raw = (pixels: Uint8Array, w: number, h: number, label: string) => {
      const t = RawTexture.CreateRGBATexture(pixels, w, h, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
      t.name = `${name}-${label}`;
      t.gammaSpace = false;
      t.anisotropicFilteringLevel = 8;
      textures.push(t);
      return t;
    };
    const folds = raw(relief, width, height, "relief");
    folds.wrapU = folds.wrapV = Texture.CLAMP_ADDRESSMODE;
    m.bumpTexture = folds;
    // Both: the rows run with v, as the ship's other relief does (ship-materials.ts).
    m.invertNormalMapX = true;
    m.invertNormalMapY = true;
    const { size, pixels } = (weavePattern ??= weavePixels());
    const weave = raw(pixels, size, size, "weave");
    weave.wrapU = weave.wrapV = Texture.WRAP_ADDRESSMODE;
    // Eight threads to the tile, some six millimetres each.
    weave.uScale = Math.round(metres[0] / 0.05);
    weave.vScale = Math.round(metres[1] / 0.05);
    m.detailMap.texture = weave;
    m.detailMap.isEnabled = true;
    m.detailMap.diffuseBlendLevel = 0.42;
    m.detailMap.roughnessBlendLevel = 0;
    m.detailMap.bumpLevel = 0.75;
  }
  return { material: m, albedo, dispose: () => { m.dispose(); for (const t of textures) t.dispose(); } };
}

export type SailWind = {
  /** 0 - 1: the weather's wind; gusts ride on it. */
  strength: number;
  /** +1: the wind fills her from the starboard quarter (the belly bulges to port and forward); -1 the mirror. */
  side: 1 | -1;
  /** A sudden gust on top (0 - 1): the belly deepens, the foot lifts and the edges rattle. */
  gust?: number;
};

/**
 * Wear along the free edges: an uneven thinning of the tape and a few torn
 * nicks in the foot. The head and the clews stay intact, where the sail is tied.
 */
function fraySail(ctx: CanvasRenderingContext2D, width: number, height: number) {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Smooth noise along an edge, a knot every `step` pixels.
  const noise = (length: number, step: number) => {
    const knots = Array.from({ length: Math.ceil(length / step) + 2 }, rnd);
    return (p: number) => {
      const i = Math.floor(p / step), f = p / step - i, s = f * f * (3 - 2 * f);
      return knots[i] + (knots[i + 1] - knots[i]) * s;
    };
  };
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#fff";
  // Worked out at 1024 by 768, whatever the picture's size.
  ctx.scale(width / 1024, height / 768);
  width = 1024;
  height = 768;
  const port = noise(height, 23), starboard = noise(height, 31), foot = noise(width, 27);
  for (let y = 20; y < height - 15; y++) {
    const fade = Math.min(1, (y - 20) / 36, (height - 15 - y) / 25);
    ctx.fillRect(0, y, fade * 4 * port(y) ** 2, 1);
    ctx.fillRect(width - fade * 4 * starboard(y) ** 2, y, 4, 1);
  }
  for (let x = 16; x < width - 16; x++) {
    const fade = Math.min(1, (x - 16) / 30, (width - 16 - x) / 30);
    const depth = fade * 7 * foot(x) ** 2;
    ctx.fillRect(x, height - depth, 1, depth);
  }
  for (let n = 0; n < 7; n++) {
    const x = width * (0.08 + rnd() * 0.84), w = 4 + rnd() * 9, d = 8 + rnd() * 14;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, height);
    ctx.lineTo(x + (rnd() - 0.5) * w, height - d);
    ctx.lineTo(x + w / 2, height);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * The cloth. Grid u (0 starboard edge - 1 port edge) by v (0 head - 1 foot),
 * in the yard's frame: x across, y up, z forward (the belly pushes +z).
 */
export class SailCloth {
  readonly mesh: Mesh;
  readonly material: PBRMaterial;
  readonly texture: DynamicTexture;
  private readonly cols: number;
  private readonly rows: number;
  private readonly pos: Float32Array;
  private readonly nrm: Float32Array;
  private readonly rest: Float32Array;
  private readonly cloth: { dispose(): void };
  /** The film's time and the wind's force, for what is tied to the cloth. */
  private readonly air = { t: 0, force: 0 };
  /** The bolt rope round the edges and the reef points, moving with the cloth. */
  readonly lines: Mesh | null = null;
  private readonly lineSpecs: { at: number; points: number; radius: number; sides: number; fill: (path: Float32Array) => void }[] = [];
  private linePos = new Float32Array(0);
  private lineNrm = new Float32Array(0);
  private readonly linePath: Float32Array;

  constructor(scene: Scene, parent: TransformNode, detail: { cols: number; rows: number }, options: { patches?: boolean; frayed?: boolean; rope?: Material } = {}) {
    const { cols, rows } = detail;
    this.cols = cols;
    this.rows = rows;
    const S = FARSHORE.sail, Y = FARSHORE.yard;
    const n = (cols + 1) * (rows + 1);
    this.pos = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
    this.rest = new Float32Array(n * 3);
    const uvs = new Float32Array(n * 2);
    const indices: number[] = [];
    // The head hangs just under the yard (the yard's own frame has its axis at y = 0).
    const head = S.top - Y.height, foot = S.foot - Y.height;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      const half = S.halfTop + (S.halfFoot - S.halfTop) * v - 0.24 * Math.sin(Math.PI * v);
      for (let j = 0; j <= cols; j++) {
        const u = j / cols;
        const k = i * (cols + 1) + j;
        this.rest[k * 3] = half - 2 * half * u;
        this.rest[k * 3 + 1] = head + (foot - head) * v;
        this.rest[k * 3 + 2] = 0;
        uvs[k * 2] = u;
        uvs[k * 2 + 1] = v;
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 2, d = a + cols + 1;
      // Wound so the front face is the +z side (the side the normals face).
      indices.push(a, c, b, a, d, c);
    }
    this.pos.set(this.rest);
    const mesh = (this.mesh = new Mesh("farshore-sail", scene));
    const data = new VertexData();
    data.positions = this.pos;
    data.normals = this.nrm;
    data.uvs = uvs;
    data.indices = indices;
    data.applyToMesh(mesh, true);
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;

    const size = cols >= 54 ? 1536 : cols >= 36 ? 1024 : 768;
    const picture = sailPicture(size, size * 0.75, !!options.patches);
    const cloth = clothMaterial("farshore-sail", scene, picture, [2 * S.halfTop, S.top - S.foot], { alpha: options.frayed ? fraySail : undefined, relief: cols >= 36 });
    this.cloth = cloth;
    this.texture = cloth.albedo;
    const m = (this.material = cloth.material);
    m.environmentIntensity = 0.55;
    // Canvas lets a little light through: lit from behind, the cloth glows and the emblem shows through (but it
    // stays a deep navy under a bright overcast).
    m.subSurface.isTranslucencyEnabled = true;
    m.subSurface.translucencyIntensity = 0.3;
    m.subSurface.tintColor = new Color3(0.34, 0.42, 0.66);
    m.subSurface.minimumThickness = 0.02;
    m.subSurface.maximumThickness = 0.3;
    mesh.material = m;

    this.linePath = new Float32Array((2 * cols + 2 * rows + 1) * 3);
    if (options.rope) this.lines = this.buildLines(scene, options.rope);
  }

  /** A point of the grid (row i, column j), lifted `z` out of the cloth, into a path. */
  private put(path: Float32Array, n: number, i: number, j: number, z: number) {
    const k = (i * (this.cols + 1) + j) * 3;
    path[n * 3] = this.pos[k];
    path[n * 3 + 1] = this.pos[k + 1];
    path[n * 3 + 2] = this.pos[k + 2] + z;
  }

  /** The cloth at (u, v), bilinear between the grid's points. */
  private sample(u: number, v: number, out: Float32Array, n: number, z: number) {
    const { cols, rows, pos } = this;
    const x = Math.min(cols - 1e-4, u * cols), y = Math.min(rows - 1e-4, v * rows);
    const j = Math.floor(x), i = Math.floor(y), fx = x - j, fy = y - i, W = cols + 1;
    for (let c = 0; c < 3; c++) {
      const a = pos[(i * W + j) * 3 + c], b = pos[(i * W + j + 1) * 3 + c];
      const d = pos[((i + 1) * W + j) * 3 + c], e = pos[((i + 1) * W + j + 1) * 3 + c];
      out[n * 3 + c] = (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
    }
    out[n * 3 + 2] += z;
  }

  private buildLines(scene: Scene, rope: Material) {
    const { cols, rows } = this;
    const geo = new Geo();
    // The paths are built straight, a tenth of a metre a point, and laid along the cloth each frame: the edge rope's
    // turns are shortened by how far it is then stretched.
    const edges = 2 * FARSHORE.sail.halfTop + 2 * FARSHORE.sail.halfFoot + 2 * (FARSHORE.sail.top - FARSHORE.sail.foot);
    geo.lay = (ROPE_LAY * (2 * cols + 2 * rows) * 0.1) / edges;
    const add = (points: number, radius: number, sides: number, fill: (path: Float32Array) => void) => {
      this.lineSpecs.push({ at: geo.count, points, radius, sides, fill });
      geo.tube(Array.from({ length: points }, (_, i) => [i * 0.1, 0, 0] as const), radius, sides, 0.4);
    };
    // The bolt rope: along the head, down the port leech, back along the foot, up the starboard leech.
    add(2 * cols + 2 * rows + 1, 0.024, 5, path => {
      let n = 0;
      for (let j = 0; j <= cols; j++) this.put(path, n++, 0, j, 0.014);
      for (let i = 1; i <= rows; i++) this.put(path, n++, i, cols, 0.014);
      for (let j = cols - 1; j >= 0; j--) this.put(path, n++, rows, j, 0.014);
      for (let i = rows - 1; i >= 0; i--) this.put(path, n++, i, 0, 0.014);
    });
    // Reef points: short ties hanging from the band painted a fifth of the way down.
    for (let k = 0; k < 18; k++) {
      const u = 0.05 + (k / 17) * 0.9, long = 0.05 + 0.014 * ((k * 5) % 4);
      add(5, 0.009, 4, path => {
        // Tied at the band; the free end lifts off the cloth and flicks.
        const { t, force } = this.air;
        for (let p = 0; p < 5; p++) {
          const f = p / 4, whip = Math.sin(t * 11.3 - f * 2.6 + k * 1.9) + 0.5 * Math.sin(t * 17.9 - f * 3.4 + k * 2.7);
          this.sample(u, 0.203 + long * f, path, p, 0.02 + f * (0.03 + force * (0.05 + 0.035 * whip)));
          path[p * 3] += f * f * force * 0.09 * whip + 0.02 * f * (k % 3 - 1);
        }
      });
    }
    this.linePos = new Float32Array(geo.positions);
    this.lineNrm = new Float32Array(geo.normals);
    const mesh = new Mesh("farshore-sail-lines", scene);
    const data = new VertexData();
    data.positions = this.linePos;
    data.normals = this.lineNrm;
    data.uvs = geo.uvs;
    data.indices = geo.indices;
    data.applyToMesh(mesh, true);
    mesh.material = rope;
    mesh.parent = this.mesh;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  }

  /** Shape the cloth for time `t` (seconds) in this wind. */
  update(t: number, wind: SailWind) {
    const { cols, rows, pos, rest } = this;
    const w = Math.max(0.05, Math.min(1, wind.strength)), blow = Math.max(0, Math.min(1, wind.gust ?? 0));
    this.air.t = t;
    this.air.force = Math.min(1.4, w + 0.5 * blow);
    // Slow swells of pressure with a quicker shiver on top, and the gust that is on her now.
    const press = (1 + 0.13 * Math.sin(t * 0.73 + 0.4) + 0.07 * Math.sin(t * 1.91 + 1.3) + 0.04 * Math.sin(t * 3.7)) * (1 + 0.26 * blow);
    const depth = (0.83 + 1.30 * w) * press;
    const lateral = wind.side * (0.18 + 0.35 * w) * press;
    const flutter = (0.03 + 0.11 * w * w) * (1 + 1.3 * blow);
    // Pressure rolling over the cloth from the weather leech, faster and deeper the harder it blows.
    const roll = (0.045 + 0.15 * w) * (1 + 0.8 * blow), run = t * (1.7 + 2.3 * w);
    const shiver = cols >= 36 ? (0.006 + 0.014 * w) * (1 + 1.5 * blow) : 0;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      // Vertical profile: tied flat at the head, fullest a little below the middle, the foot's middle still full.
      const prof = Math.pow(Math.sin(Math.PI * v * 0.85), 0.7);
      // The leeches are held only at the yard arm and the clew: between them they bow forward, and in.
      const bow = Math.sin(Math.PI * v) * (0.75 + 0.5 * v);
      for (let j = 0; j <= cols; j++) {
        const u = j / cols;
        const k = (i * (cols + 1) + j) * 3;
        const across = Math.sin(Math.PI * u);
        // 0 at the weather leech, 1 at the lee one.
        const s = wind.side > 0 ? u : 1 - u;
        // The belly: fullest at the centre, leaning toward the lee side.
        const lee = 1 + 0.36 * wind.side * (0.5 - u);
        const belly = depth * (Math.pow(across, 0.86) * prof * lee * 0.94 + 0.17 * bow * (1 - across));
        const wave = Math.sin(run - s * 4.1 - v * 1.7) + 0.45 * Math.sin(run * 1.83 - s * 8.3 - v * 3.9 + 1.1);
        const rolling = roll * wave * prof * Math.pow(across, 0.55);
        // Free edges flutter: the leeches (the weather one hardest) and the foot, in waves running down the cloth.
        const free = Math.max(Math.pow(1 - across, 2.2) * (1.25 - 0.5 * s), Math.pow(v, 6) * 0.6) * v;
        const ripple = flutter * free * (Math.sin(t * 9.5 - s * 14 + v * 6) + 0.5 * Math.sin(t * 15.3 - v * 11 + s * 3.1));
        const shake = shiver * across * v * Math.sin(t * 12.7 - s * 31 - v * 9);
        // The head scallops between robands; the clews are held by the sheets.
        const scallop = i === 0 ? -0.035 * Math.abs(Math.sin(u * Math.PI * 16)) : 0;
        // Folds drawn from the clews, sliding a little as the pressure shifts.
        const tension = Math.sin((u * 11.5 + v * 1.9) * Math.PI + 0.5 * Math.sin(run * 0.5)) * across * v * v * (0.025 + 0.055 * w);
        const footLift = across * Math.pow(v, 2.4) * (0.31 + 0.26 * w) * press;
        // Nine cloths sewn edge to edge: each bellies a little between its seams.
        const cloth = 0.042 * Math.sqrt(Math.abs(Math.sin(u * Math.PI * 9))) * Math.min(1, across * 2.5) * prof;
        pos[k] = rest[k] - lateral * across * prof * 0.48 - (0.5 - u) * bow * 0.22 * w + ripple * 0.20;
        pos[k + 1] = rest[k + 1] + scallop + footLift - Math.abs(ripple) * 0.1;
        pos[k + 2] = belly + rolling + ripple + shake + tension + cloth;
      }
    }
    this.normals();
    writeVertices(this.mesh, VertexBuffer.PositionKind, pos);
    writeVertices(this.mesh, VertexBuffer.NormalKind, this.nrm);
    if (!this.lines) return;
    for (const { at, points, radius, sides, fill } of this.lineSpecs) {
      fill(this.linePath);
      retube(this.linePos, this.lineNrm, at, this.linePath, points, radius, sides);
    }
    writeVertices(this.lines, VertexBuffer.PositionKind, this.linePos);
    writeVertices(this.lines, VertexBuffer.NormalKind, this.lineNrm);
  }

  /** A clew (foot corner) in the yard's frame, for the sheets: 0 the starboard corner, 1 port. */
  clew(which: 0 | 1, out: [number, number, number]) {
    const k = (this.rows * (this.cols + 1) + (which === 0 ? 0 : this.cols)) * 3;
    out[0] = this.pos[k];
    out[1] = this.pos[k + 1];
    out[2] = this.pos[k + 2];
    return out;
  }

  /** Smooth normals from the grid's neighbours (central differences), facing +z where the cloth is flat. */
  private normals() {
    const { cols, rows, pos, nrm } = this;
    const W = cols + 1;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const k = i * W + j;
      const l = i * W + Math.max(0, j - 1), r = i * W + Math.min(cols, j + 1);
      const up = Math.max(0, i - 1) * W + j, dn = Math.min(rows, i + 1) * W + j;
      const ax = pos[r * 3] - pos[l * 3], ay = pos[r * 3 + 1] - pos[l * 3 + 1], az = pos[r * 3 + 2] - pos[l * 3 + 2];
      const bx = pos[dn * 3] - pos[up * 3], by = pos[dn * 3 + 1] - pos[up * 3 + 1], bz = pos[dn * 3 + 2] - pos[up * 3 + 2];
      // a runs toward -x (starboard to port), b runs down: a x b faces +z.
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len; ny /= len; nz /= len;
      nrm[k * 3] = nx;
      nrm[k * 3 + 1] = ny;
      nrm[k * 3 + 2] = nz;
    }
  }

  dispose() {
    this.lines?.dispose();
    this.mesh.dispose();
    this.cloth.dispose();
  }
}
