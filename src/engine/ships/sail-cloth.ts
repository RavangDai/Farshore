// The Farshore's sail (M4.5): a square sail of indigo canvas (#22344D) with
// cream borders (#E2D3AE), sewn in vertical cloths, carrying Kael's compass
// rose in a ring with a wave curling over its lower right, as the reference
// art draws it.
//
// The cloth is a grid hung from the yard: its head is tied to the yard at the
// robands, its clews are held by the sheets, and between them it bellies with
// the wind, flutters along its free edges (the leech and the foot) and lifts
// with every gust. The shape is a pure function of time and the wind (no
// simulation state), so a seek or a still frame always shows the same cloth.
// Positions and normals are rewritten in place every frame: nothing allocates.

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { paintedTexture } from "../world/environment/world-materials.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { writeVertices } from "./write-vertices.ts";

export const SAIL_CANVAS = "#22344d";
export const SAIL_TRIM = "#e2d3ae";

/**
 * The sail's face as a 2D painting. u runs from the starboard edge (left of the
 * image) to the port edge, so the emblem reads true from ahead of the ship,
 * where the establishing shots look from; from astern, lit through, it reads
 * mirrored as real canvas would.
 */
export function paintSail(ctx: CanvasRenderingContext2D, w: number, h: number, options: { patches?: boolean; canvas?: string; trim?: string } = {}) {
  const canvas = options.canvas ?? SAIL_CANVAS, trim = options.trim ?? SAIL_TRIM;
  ctx.fillStyle = canvas;
  ctx.fillRect(0, 0, w, h);
  // Weathering: sun-bleached toward the head, darker and stained toward the foot, mottled all over.
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, "rgba(160,180,200,0.10)");
  fade.addColorStop(0.55, "rgba(0,0,0,0)");
  fade.addColorStop(1, "rgba(10,12,18,0.22)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 38;
    ctx.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${0.012 + rnd() * 0.018})` : `rgba(0,0,0,${0.015 + rnd() * 0.03})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.6, r, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // The weave: fine horizontal and vertical threads.
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = `rgba(0,0,0,${0.035 + rnd() * 0.03})`;
    ctx.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 3) {
    ctx.fillStyle = `rgba(255,255,255,${0.015 + rnd() * 0.02})`;
    ctx.fillRect(x, 0, 1, h);
  }
  // Cloths sewn edge to edge: a darker seam and a line of stitches every ninth of the width.
  const cloths = 9;
  for (let i = 1; i < cloths; i++) {
    const x = (i / cloths) * w;
    ctx.fillStyle = "rgba(6,10,18,0.32)";
    ctx.fillRect(x - 2, 0, 4, h);
    ctx.fillStyle = "rgba(226,211,174,0.18)";
    for (let y = 4; y < h; y += 9) ctx.fillRect(x + 4, y, 1.5, 4);
  }
  // The reef band and its points: a cream strip a fifth of the way down with short rope ties.
  const reef = h * 0.2;
  ctx.fillStyle = "rgba(226,211,174,0.22)";
  ctx.fillRect(0, reef - 3, w, 6);
  ctx.fillStyle = trim;
  for (let x = w * 0.04; x < w * 0.97; x += w / 22) {
    ctx.fillRect(x, reef - 1, 3, 14);
    ctx.fillRect(x - 1, reef - 4, 5, 4);
  }
  // Patches where the Gale Reaches tore her (stitched round in cream thread).
  if (options.patches) {
    for (const [px, py, pw, ph] of [[0.16, 0.62, 0.11, 0.09], [0.71, 0.3, 0.08, 0.12], [0.58, 0.78, 0.1, 0.07]]) {
      ctx.fillStyle = "#2b3f58";
      ctx.fillRect(px * w, py * h, pw * w, ph * h);
      ctx.strokeStyle = "rgba(226,211,174,0.55)";
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.strokeRect(px * w + 3, py * h + 3, pw * w - 6, ph * h - 6);
      ctx.setLineDash([]);
    }
  }

  // ---- the emblem: an eight-point compass rose in a ring, a wave curling over its lower right ----
  const cx = w * 0.5, cy = h * 0.47, R = h * 0.27;
  ctx.save();
  ctx.translate(cx, cy);
  // The ring: a broad cream band with a thin inner line.
  ctx.strokeStyle = trim;
  ctx.lineWidth = R * 0.085;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = R * 0.02;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.86, 0, Math.PI * 2);
  ctx.stroke();
  // Sixteen tick marks between the rings.
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r0 = R * 0.88, r1 = R * (i % 4 === 0 ? 0.97 : 0.93);
    ctx.lineWidth = R * (i % 4 === 0 ? 0.022 : 0.012);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }
  // The star: four long cardinal points past the ring, four short ones between; each point lit on one half.
  const point = (angle: number, length: number, width: number) => {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const tip = [ca * length, sa * length];
    const left = [Math.cos(angle - Math.PI / 2) * width, Math.sin(angle - Math.PI / 2) * width];
    const right = [Math.cos(angle + Math.PI / 2) * width, Math.sin(angle + Math.PI / 2) * width];
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(left[0], left[1]);
    ctx.lineTo(tip[0], tip[1]);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#b9a77f";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(tip[0], tip[1]);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(20,28,40,0.55)";
    ctx.lineWidth = R * 0.008;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(tip[0], tip[1]);
    ctx.stroke();
  };
  for (let i = 0; i < 4; i++) point(Math.PI / 4 + (i * Math.PI) / 2, R * 0.66, R * 0.1);
  for (let i = 0; i < 4; i++) point(-Math.PI / 2 + (i * Math.PI) / 2, R * 1.24, R * 0.15);
  // The hub.
  ctx.fillStyle = canvas;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = trim;
  ctx.lineWidth = R * 0.03;
  ctx.stroke();
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.035, 0, Math.PI * 2);
  ctx.fill();

  // The wave: a breaking crest rising from the ring's lower right, curling back over itself into a spiral.
  ctx.save();
  ctx.translate(R * 0.5, R * 0.62);
  const s = R * 0.62;
  // Body of the wave (canvas colour edged in cream, so it cuts into the ring).
  ctx.fillStyle = canvas;
  ctx.strokeStyle = trim;
  ctx.lineWidth = R * 0.05;
  ctx.beginPath();
  ctx.moveTo(-s * 1.25, s * 0.55);
  ctx.bezierCurveTo(-s * 0.8, s * 0.42, -s * 0.45, s * 0.1, -s * 0.22, -s * 0.38);
  ctx.bezierCurveTo(-s * 0.05, -s * 0.8, s * 0.42, -s * 0.95, s * 0.72, -s * 0.62);
  ctx.bezierCurveTo(s * 0.98, -s * 0.33, s * 0.86, s * 0.05, s * 0.55, s * 0.02);
  ctx.bezierCurveTo(s * 0.3, 0, s * 0.28, -s * 0.32, s * 0.48, -s * 0.36);
  ctx.bezierCurveTo(s * 0.62, -s * 0.38, s * 0.62, -s * 0.18, s * 0.5, -s * 0.16);
  ctx.bezierCurveTo(s * 0.68, s * 0.25, s * 1.05, s * 0.5, s * 1.3, s * 0.58);
  ctx.lineTo(-s * 1.25, s * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // The curl's inner lines and the spray thrown off its lip.
  ctx.lineWidth = R * 0.028;
  ctx.beginPath();
  ctx.moveTo(-s * 0.85, s * 0.45);
  ctx.bezierCurveTo(-s * 0.45, s * 0.25, -s * 0.2, -s * 0.15, s * 0.02, -s * 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-s * 0.55, s * 0.5);
  ctx.bezierCurveTo(-s * 0.2, s * 0.3, 0, 0, s * 0.18, -s * 0.28);
  ctx.stroke();
  ctx.fillStyle = trim;
  for (const [dx, dy, r] of [[0.9, -0.78, 0.05], [1.05, -0.62, 0.035], [1.12, -0.45, 0.025], [0.74, -0.92, 0.03]]) {
    ctx.beginPath();
    ctx.arc(s * dx, s * dy, s * r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();

  // The borders: a cream tape all round, the bolt rope's shadow inside it.
  const b = w * 0.028;
  ctx.fillStyle = trim;
  ctx.fillRect(0, 0, w, b * 1.2);
  ctx.fillRect(0, h - b, w, b);
  ctx.fillRect(0, 0, b, h);
  ctx.fillRect(w - b, 0, b, h);
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(b, b * 1.2, w - 2 * b, 3);
  ctx.fillRect(b, h - b - 3, w - 2 * b, 3);
  ctx.fillRect(b, b, 3, h - 2 * b);
  ctx.fillRect(w - b - 3, b, 3, h - 2 * b);
  // Grommets along the head where the robands tie it to the yard.
  ctx.fillStyle = "#6b5a3a";
  for (let i = 0; i <= 16; i++) {
    ctx.beginPath();
    ctx.arc(b + (i / 16) * (w - 2 * b), b * 0.6, b * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }
}

export type SailWind = {
  /** 0 - 1: the weather's wind; gusts ride on it. */
  strength: number;
  /** +1: the wind fills her from the starboard quarter (the belly bulges to port and forward); -1 the mirror. */
  side: 1 | -1;
};

/** The head and the clews stay intact, where the sail is tied to the rig. */
function fraySail(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#fff";
  for (let y = 20; y < height - 15; y++) {
    const fade = Math.min(1, (y - 20) / 36, (height - 15 - y) / 25);
    const left = fade * (2 + 2 * Math.sin(y * 0.09) ** 2 + 4 * Math.sin(y * 1.64) ** 8);
    const right = fade * (2 + 3 * Math.sin(y * 0.12) ** 2 + 3 * Math.cos(y * 1.21) ** 8);
    ctx.fillRect(0, y, left, 1);
    ctx.fillRect(width - right, y, right, 1);
  }
  for (let x = 16; x < width - 16; x++) {
    const fade = Math.min(1, (x - 16) / 30, (width - 16 - x) / 30);
    const depth = fade * (2 + 3 * Math.cos(x * 0.051) ** 2 + 5 * Math.sin(x * 1.69) ** 10);
    ctx.fillRect(x, height - depth, 1, depth);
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
  private readonly weave: Texture;

  constructor(scene: Scene, parent: TransformNode, detail: { cols: number; rows: number }, canvasNormal: Texture, options: { patches?: boolean; frayed?: boolean } = {}) {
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

    this.texture = paintedTexture("farshore-sail-paint", scene, 1024, 768, (ctx, w, h) => {
      paintSail(ctx, w, h, options);
      if (options.frayed) fraySail(ctx, w, h);
    }, options.frayed);
    this.texture.anisotropicFilteringLevel = 8;
    this.weave = canvasNormal.clone();
    this.weave.uScale = 7;
    this.weave.vScale = 5;
    const m = (this.material = new PBRMaterial("farshore-sail", scene));
    m.albedoTexture = this.texture;
    if (options.frayed) {
      m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      m.alphaCutOff = 0.48;
    }
    m.bumpTexture = this.weave;
    m.bumpTexture.level = 0.55;
    m.invertNormalMapX = true;
    m.metallic = 0;
    m.roughness = 0.92;
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    m.environmentIntensity = 0.75;
    // Canvas lets the light through: lit from behind, the cloth glows and the emblem shows through.
    m.subSurface.isTranslucencyEnabled = true;
    m.subSurface.translucencyIntensity = 0.58;
    m.subSurface.tintColor = new Color3(0.55, 0.62, 0.78);
    m.subSurface.minimumThickness = 0.02;
    m.subSurface.maximumThickness = 0.3;
    mesh.material = m;
  }

  /** Shape the cloth for time `t` (seconds) in this wind. */
  update(t: number, wind: SailWind) {
    const { cols, rows, pos, rest } = this;
    const w = Math.max(0.05, Math.min(1, wind.strength));
    // Gusts: slow swells of pressure with a quicker shiver on top.
    const gust = 1 + 0.16 * Math.sin(t * 0.73 + 0.4) + 0.08 * Math.sin(t * 1.91 + 1.3) + 0.05 * Math.sin(t * 3.7);
    const depth = (0.83 + 1.30 * w) * gust;
    const lateral = wind.side * (0.18 + 0.35 * w) * gust;
    const flutter = 0.025 + 0.11 * w * w;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      // Vertical profile: tied flat at the head, fullest a little below the middle, the foot's middle still full.
      const prof = Math.pow(Math.sin(Math.PI * v * 0.85), 0.7);
      for (let j = 0; j <= cols; j++) {
        const u = j / cols;
        const k = (i * (cols + 1) + j) * 3;
        const across = Math.sin(Math.PI * u);
        // The belly: fullest at the centre, leaning toward the lee side.
        const lee = 1 + 0.36 * wind.side * (0.5 - u);
        const belly = depth * across * prof * lee;
        // Free edges flutter: the leeches (u near 0 or 1) and the foot, in waves running aft-down the cloth.
        const edge = Math.max(Math.pow(1 - across, 2.2), Math.pow(v, 6) * 0.6) * v;
        const ripple = flutter * edge * (Math.sin(t * 9.5 - u * 14 + v * 6) + 0.5 * Math.sin(t * 15.3 - v * 11 + u * 3.1));
        // The head scallops between robands; the clews are held by the sheets.
        const scallop = i === 0 ? -0.035 * Math.abs(Math.sin(u * Math.PI * 16)) : 0;
        const tension = Math.sin((u * 11.5 + v * 1.9) * Math.PI) * across * v * v * (0.025 + 0.055 * w);
        const footLift = across * Math.pow(v, 2.4) * (0.31 + 0.26 * w) * gust;
        pos[k] = rest[k] - lateral * across * prof * 0.48 + ripple * 0.20;
        pos[k + 1] = rest[k + 1] + scallop + footLift - Math.abs(ripple) * 0.1;
        pos[k + 2] = belly + ripple + tension;
      }
    }
    this.normals();
    writeVertices(this.mesh, VertexBuffer.PositionKind, pos);
    writeVertices(this.mesh, VertexBuffer.NormalKind, this.nrm);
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
    this.mesh.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.weave.dispose();
  }
}
