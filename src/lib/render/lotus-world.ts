// The Land of the Lotus-Eaters as a real-time 3D coastal ruin (three.js).
//
// The engine's grid stays the only authority for movement and collision: a
// tile (x, y) is drawn at world (x, 0, y), one unit per tile, y up. Nothing
// here feeds back into the game.
//
// What is built once per maze:
//   - the paved floor: one limestone texture painted for the whole maze, with
//     baked occlusion where it meets the walls and a matching normal map;
//   - the walls: one merged mesh, masonry sides and a mossy, flowering cap,
//     only the faces that can be seen; they cast and receive moon shadows;
//   - an irregular rocky coastline of instanced faceted boulders around a rock
//     plinth, with olive trees, lotus blooms, mooring posts, rope and casks,
//     each placed on purpose;
//   - a dock on the side nearest the ship's tile, a low balustrade where the
//     maze wall opens onto it, and the waiting boat;
//   - a shader sea with wave displacement, moving normals, moonlight on the
//     water, shallows and foam against the rocks.
// What moves each frame: the characters (camera-facing billboards anchored at
// the feet, with contact shadows), torch and lotus light, particles, low fog,
// and the camera's opening move and victory reveal.

import * as THREE from "three";
import { Atmosphere, type Lamp } from "./storm-three.ts";
import type { Point } from "../encounters/odyssey-games";
import { LotusCast } from "./lotus-cast.ts";
import { paintWayglassCharm } from "./farshore-ornament.ts";

export type LotusActor = { x: number; y: number; facing: number; moving: boolean; phase: number };
export type LotusWorldView = {
  maze: string[];
  ship: Point;
  sailors: Point[];
  pickups: Point[];
  relics: Point[];
  hero: LotusActor & { blink: boolean; carrying: boolean; ward: number; hurt: number };
  wardens: LotusActor[];
  /** The engine's own guardian state: patrolling, or pursuing after a detection. */
  pursuit: boolean;
  /** Per warden: hunting you (pursuit, intercept, guard or search) rather than patrolling. Falls back to `pursuit`. */
  hunting?: boolean[];
  rescued: number;
  done: boolean;
  won: boolean;
  /** Times caught so far (a catch throws Odysseus down). */
  hits: number;
  /** Each warden's errand (campaign garden), or the race garden's one label: what their bodies show. */
  wardenModes?: readonly string[];
  wardenLabel?: string;
  /** Milliseconds between a warden's steps: the period its gait is paced over. */
  wardenStepMs?: number;
};
export type LotusSprites = {
  hero: HTMLImageElement | null;
  warden: HTMLImageElement | null;
  sailorA: HTMLImageElement | null;
  sailorB: HTMLImageElement | null;
  olive: HTMLImageElement | null;
  boat: HTMLImageElement | HTMLCanvasElement | null;
  lotus: HTMLImageElement | null;
  torch: HTMLImageElement | null;
};
export type LotusFrame = {
  t: number;
  dt: number;
  still: boolean;
  /** 0-1: particles and glow. */
  fx: number;
  quality: "cinematic" | "balanced" | "lite";
  /** 0-1 through the opening film; 1 once play has begun. */
  intro: number;
  /** 0-1 through the victory reveal. */
  victory: number;
  shake: number;
  /** 0-1: how near the storm is. Mist lies in the garden from the start; rain, wind and lightning come with this. */
  storm?: number;
  /** Real seconds since the last frame, even in reduced motion (`dt` is 0 then): the cast keeps walking. */
  motionDt?: number;
  /**
   * A footfall, for the footstep sound: what is underfoot, 0-1 weight, and -1..1 pan.
   * One call with weight 0 comes first, as the cast appears: from then on its feet sound the steps.
   */
  onFootstep?: (surface: "stone" | "wood", intensity: number, pan: number) => void;
};

const MOTE_HOT = new THREE.Color(0xff7ac0);
const MOTE_CALM = new THREE.Color(0xd6a0ff);
const FLAME = new THREE.Color(0xff9a40);
const SPLASH = new THREE.Color(0x9fb6d8);
const COLD_MOON = new THREE.Color(0xa9c0ee);
const GOLD_AIR = new THREE.Color(0xffd98a);
const WALL_T = 0.46;
const WALL_H = 0.74;
const CAP_H = 0.07;
const SEA_Y = -0.42;
const PITCH = (54 * Math.PI) / 180;
const FOV = 30;

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const isWall = (maze: string[], x: number, y: number) => (maze[y]?.[x] ?? "#") !== ".";

// ---------------------------------------------------------------------------
// Procedural materials
// ---------------------------------------------------------------------------

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** A tangent-space normal map from a greyscale height canvas (light = high). */
function normalFrom(height: HTMLCanvasElement, strength: number) {
  const w = height.width, h = height.height;
  const src = height.getContext("2d")!.getImageData(0, 0, w, h).data;
  const out = canvas(w, h);
  const g = out.getContext("2d")!;
  const img = g.createImageData(w, h);
  const at = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return out;
}

function tex(c: HTMLCanvasElement, srgb: boolean, repeat = false, anisotropy = 4) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

/** Limestone flagstones for the whole maze, with occlusion baked where the floor meets a wall. */
function paintFloor(maze: string[], px: number) {
  const cols = maze[0].length, rows = maze.length;
  const color = canvas(cols * px, rows * px), height = canvas(cols * px, rows * px);
  const c = color.getContext("2d")!, h = height.getContext("2d")!;
  c.fillStyle = "#a89070";
  c.fillRect(0, 0, color.width, color.height);
  h.fillStyle = "#202020";
  h.fillRect(0, 0, color.width, color.height);
  for (let ty = 0; ty < rows; ty++)
    for (let tx = 0; tx < cols; tx++) {
      // Each tile is cut into two to four stones.
      const split = hash(tx * 3.1 + ty * 7.3);
      const stones: [number, number, number, number][] =
        split < 0.35 ? [[0, 0, 1, 1]] : split < 0.7 ? [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] : [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 1, 0.5]];
      stones.forEach(([sx, sy, sw, sh], i) => {
        const x = (tx + sx) * px, y = (ty + sy) * px, w = sw * px, hh = sh * px;
        const k = hash(tx * 11.3 + ty * 5.7 + i * 2.9);
        const base = [226 + k * 20, 204 + k * 18, 160 + k * 16].map(v => Math.round(Math.min(255, v)));
        const grad = c.createLinearGradient(x, y, x + w, y + hh);
        grad.addColorStop(0, `rgb(${base[0] + 8},${base[1] + 6},${base[2] + 4})`);
        grad.addColorStop(1, `rgb(${base[0] - 22},${base[1] - 22},${base[2] - 20})`);
        c.fillStyle = grad;
        c.beginPath();
        c.roundRect(x + 2, y + 2, w - 4, hh - 4, 5);
        c.fill();
        h.fillStyle = `rgb(${200 + k * 40},${200 + k * 40},${200 + k * 40})`;
        h.beginPath();
        h.roundRect(x + 3, y + 3, w - 6, hh - 6, 6);
        h.fill();
        // Weathering: speckle, worn patches, the odd crack.
        for (let s = 0; s < 14; s++) {
          const sx2 = x + hash(i + s * 1.7 + tx) * w, sy2 = y + hash(i * 3 + s * 2.3 + ty) * hh, r = 4 + hash(s * 3 + i) * 10;
          const wg = c.createRadialGradient(sx2, sy2, 0, sx2, sy2, r);
          wg.addColorStop(0, hash(s + tx * ty) > 0.5 ? "rgba(255,248,228,0.18)" : "rgba(120,96,60,0.16)");
          wg.addColorStop(1, "rgba(0,0,0,0)");
          c.fillStyle = wg;
          c.fillRect(sx2 - r, sy2 - r, r * 2, r * 2);
        }
        if (hash(tx * 9.1 + ty * 1.3 + i) > 0.72) {
          c.strokeStyle = "rgba(90,70,40,0.55)";
          h.strokeStyle = "#555";
          for (const g of [c, h]) {
            g.lineWidth = 1.5;
            g.beginPath();
            g.moveTo(x + w * 0.15, y + hh * hash(tx + i));
            g.lineTo(x + w * 0.5, y + hh * 0.55);
            g.lineTo(x + w * 0.85, y + hh * hash(ty + i * 3));
            g.stroke();
          }
        }
      });
      // Moss and grass in the joints, more toward the walls.
      const nearWall = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => isWall(maze, tx + dx, ty + dy)).length;
      for (let s = 0; s < 6 + nearWall * 8; s++) {
        const x = tx * px + hash(tx * 17 + ty * 3 + s) * px, y = ty * px + hash(ty * 13 + tx * 7 + s) * px;
        c.fillStyle = hash(s * 5 + tx) > 0.5 ? "rgba(96,124,58,0.75)" : "rgba(70,98,44,0.75)";
        c.fillRect(x, y, 2 + hash(s) * 3, 2 + hash(s * 2) * 3);
      }
    }
  // Ambient occlusion where the floor runs under a wall's foot.
  const half = WALL_T / 2;
  for (let ty = 0; ty < rows; ty++)
    for (let tx = 0; tx < cols; tx++) {
      if (!isWall(maze, tx, ty)) continue;
      const cx = (tx + 0.5) * px, cy = (ty + 0.5) * px;
      const g = c.createRadialGradient(cx, cy, px * half * 0.8, cx, cy, px * (half + 0.32));
      g.addColorStop(0, "rgba(30,20,10,0.55)");
      g.addColorStop(1, "rgba(30,20,10,0)");
      c.fillStyle = g;
      c.fillRect(cx - px, cy - px, px * 2, px * 2);
    }
  return { color, normal: normalFrom(height, 1.4) };
}

/** Masonry for the wall sides: ashlar courses under a draping band of moss and violet flowers. */
function paintWallSide() {
  const w = 512, hgt = 256;
  const color = canvas(w, hgt), height = canvas(w, hgt);
  const c = color.getContext("2d")!, h = height.getContext("2d")!;
  c.fillStyle = "#6f6350";
  c.fillRect(0, 0, w, hgt);
  h.fillStyle = "#222";
  h.fillRect(0, 0, w, hgt);
  const courses = [0.24, 0.5, 0.76, 1];
  let y0 = 0.14 * hgt;
  courses.forEach((end, r) => {
    const y1 = end * hgt;
    let x = -((r * 61) % 90);
    let k = 0;
    while (x < w) {
      const bw = 80 + hash(r * 7 + k * 3.3) * 70;
      const tone = hash(r * 13 + k * 5.1);
      const col = [178 + tone * 34, 160 + tone * 30, 128 + tone * 26].map(Math.round);
      const g = c.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, `rgb(${col[0] + 12},${col[1] + 10},${col[2] + 8})`);
      g.addColorStop(1, `rgb(${col[0] - 30},${col[1] - 30},${col[2] - 26})`);
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(x + 3, y0 + 3, bw - 6, y1 - y0 - 6, 5);
      c.fill();
      h.fillStyle = `rgb(${190 + tone * 50},${190 + tone * 50},${190 + tone * 50})`;
      h.beginPath();
      h.roundRect(x + 3, y0 + 3, bw - 6, y1 - y0 - 6, 5);
      h.fill();
      x += bw;
      k++;
    }
    y0 = y1;
  });
  // Moss draping from the cap: a solid band with ragged drips, flowers in it.
  for (let x = 0; x < w; x += 3) {
    const drip = 0.14 * hgt + Math.max(0, Math.sin(x * 0.05) * 14 + Math.sin(x * 0.13) * 10 + (hash(x) - 0.5) * 12);
    const g = c.createLinearGradient(0, 0, 0, drip);
    g.addColorStop(0, "#4f7a34");
    g.addColorStop(0.7, "#3f6a2c");
    g.addColorStop(1, "#2c4a22");
    c.fillStyle = g;
    c.fillRect(x, 0, 3, drip);
    h.fillStyle = "#cfcfcf";
    h.fillRect(x, 0, 3, drip);
  }
  for (let i = 0; i < 70; i++) {
    const x = hash(i * 2.7) * w, y = hash(i * 4.1) * hgt * 0.16;
    c.fillStyle = hash(i * 9) > 0.45 ? "#b880f0" : "#e6b8ff";
    c.beginPath();
    c.arc(x, y, 2.6, 0, Math.PI * 2);
    c.fill();
  }
  // A few hanging ivy strands.
  for (let i = 0; i < 9; i++) {
    const x = hash(i * 7.7) * w, len = 40 + hash(i * 3.1) * 110;
    c.strokeStyle = "#2f5326";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x, 20);
    for (let t = 20; t < len; t += 6) c.lineTo(x + Math.sin(t / 12 + i) * 4, t);
    c.stroke();
    for (let t = 26; t < len; t += 9) {
      c.fillStyle = hash(t + i) > 0.5 ? "#4f8a3a" : "#3c6e2e";
      c.beginPath();
      c.ellipse(x + Math.sin(t / 12 + i) * 4 + (t % 18 ? 4 : -4), t, 4.5, 2.6, t % 18 ? 0.6 : -0.6, 0, Math.PI * 2);
      c.fill();
    }
  }
  return { color, normal: normalFrom(height, 3) };
}

/** The cap: moss and grass with violet flowers. */
function paintWallTop() {
  const w = 256;
  const color = canvas(w, w), height = canvas(w, w);
  const c = color.getContext("2d")!, h = height.getContext("2d")!;
  c.fillStyle = "#b9a888";
  c.fillRect(0, 0, w, w);
  h.fillStyle = "#808080";
  h.fillRect(0, 0, w, w);
  // Coping stones first.
  for (let k = 0; k < 4; k++) {
    c.strokeStyle = "rgba(90,74,52,0.5)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo((k * w) / 4 + (hash(k) - 0.5) * 10, 0);
    c.lineTo((k * w) / 4 + (hash(k * 3) - 0.5) * 10, w);
    c.stroke();
  }
  for (let i = 0; i < 110; i++) {
    const x = hash(i * 1.3) * w, y = hash(i * 2.9) * w, t = hash(i * 4.7), r = 8 + hash(i * 7.7) * 22;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, t > 0.6 ? "rgba(132,176,84,0.8)" : t > 0.3 ? "rgba(92,138,58,0.7)" : "rgba(52,88,36,0.7)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    h.fillStyle = t > 0.5 ? "#a0a0a0" : "#606060";
    h.fillRect(x, y, 3, 3);
  }
  // Violet flower clusters in the moss, as on the reference's walls.
  for (let i = 0; i < 26; i++) {
    const cx = hash(i * 5.5) * w, cy = hash(i * 8.1) * w;
    for (let j = 0; j < 5; j++) {
      const x = cx + (hash(i * 3 + j) - 0.5) * 26, y = cy + (hash(i * 7 + j) - 0.5) * 20;
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        c.fillStyle = hash(i + j) > 0.5 ? "#9d5ff0" : "#c48cff";
        c.beginPath();
        c.ellipse(x + Math.cos(a) * 3.4, y + Math.sin(a) * 3.4, 3, 1.9, a, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = "#ffe9a8";
      c.fillRect(x - 1, y - 1, 2.4, 2.4);
    }
  }
  return { color, normal: normalFrom(height, 2) };
}

/** Weathered limestone rock with lichen. */
function paintRock() {
  const w = 256;
  const color = canvas(w, w), height = canvas(w, w);
  const c = color.getContext("2d")!, h = height.getContext("2d")!;
  c.fillStyle = "#857a6c";
  c.fillRect(0, 0, w, w);
  h.fillStyle = "#808080";
  h.fillRect(0, 0, w, w);
  for (let i = 0; i < 260; i++) {
    const x = hash(i * 1.9) * w, y = hash(i * 3.1) * w, r = 6 + hash(i * 4.3) * 26;
    const tone = hash(i * 7.1);
    c.fillStyle = `rgba(${tone > 0.5 ? "190,182,168" : "60,56,58"},${0.12 + hash(i) * 0.14})`;
    c.beginPath();
    c.ellipse(x, y, r, r * 0.6, hash(i * 2) * 3, 0, Math.PI * 2);
    c.fill();
    h.fillStyle = `rgba(${tone > 0.5 ? "220,220,220" : "40,40,40"},0.2)`;
    h.beginPath();
    h.ellipse(x, y, r, r * 0.6, hash(i * 2) * 3, 0, Math.PI * 2);
    h.fill();
  }
  for (let i = 0; i < 120; i++) {
    c.fillStyle = hash(i) > 0.5 ? "rgba(140,150,90,0.5)" : "rgba(200,190,120,0.35)";
    c.beginPath();
    c.arc(hash(i * 5.3) * w, hash(i * 6.7) * w, 1.5 + hash(i * 2) * 3, 0, Math.PI * 2);
    c.fill();
  }
  return { color, normal: normalFrom(height, 2) };
}

/** A soft round dot, for glows, particles and shadows. */
function softDot(inner: string, outer: string, size = 128) {
  const c = canvas(size, size);
  const g = c.getContext("2d")!;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** A sprite canvas drawn through a filter (the gold moly bloom). */
function filtered(img: HTMLImageElement, filter: string) {
  const c = canvas(img.width, img.height);
  const g = c.getContext("2d")!;
  g.filter = filter;
  g.drawImage(img, 0, 0);
  return c;
}

/** A relic: a shard of the Wayglass in its brass setting. */
function wayglassRelic() {
  const c = canvas(96, 104);
  paintWayglassCharm(c.getContext("2d")!, 48, 58, 40);
  return c;
}

/** The crew marker over a waiting sailor: a bronze pin with three heads. */
function crewPin() {
  const c = canvas(96, 128);
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(36,24,8,0.92)";
  g.strokeStyle = "#ffcf6a";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(48, 46, 36, 0, Math.PI * 2);
  g.moveTo(30, 76);
  g.lineTo(48, 112);
  g.lineTo(66, 76);
  g.fill();
  g.stroke();
  g.fillStyle = "#ffcf6a";
  for (const dx of [-15, 0, 15]) {
    g.beginPath();
    g.arc(48 + dx, 38, 7, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(48 + dx, 58, 10, 8, 0, Math.PI, 0);
    g.fill();
  }
  return c;
}

/** The warden's alarm: a burning eye. */
function alarmEye() {
  const c = canvas(96, 64);
  const g = c.getContext("2d")!;
  g.shadowColor = "#ff3a6a";
  g.shadowBlur = 14;
  g.fillStyle = "rgba(255,80,110,0.95)";
  g.beginPath();
  g.moveTo(8, 32);
  g.quadraticCurveTo(48, -4, 88, 32);
  g.quadraticCurveTo(48, 68, 8, 32);
  g.fill();
  g.fillStyle = "#2a0010";
  g.beginPath();
  g.arc(48, 32, 11, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#fff0f0";
  g.beginPath();
  g.arc(52, 28, 3.5, 0, Math.PI * 2);
  g.fill();
  return c;
}

// ---------------------------------------------------------------------------
// Geometry builders
// ---------------------------------------------------------------------------

type Faces = { top?: boolean; px?: boolean; nx?: boolean; pz?: boolean; nz?: boolean };

class MergedBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[][] = [[], []];
  private quad(group: number, a: number[], b: number[], c: number[], d: number[], n: number[], uvs: number[][]) {
    const base = this.pos.length / 3;
    for (const [p, t] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [d, uvs[3]]] as const) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.uv.push(t[0], t[1]);
    }
    this.idx[group].push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  /** A box with world-space UVs; `v0`/`v1` map its height into the side texture. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, f: Faces, v0: number, v1: number) {
    if (f.top) this.quad(1, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]);
    if (f.pz) this.quad(0, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[x0, v0], [x1, v0], [x1, v1], [x0, v1]]);
    if (f.nz) this.quad(0, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[-x1, v0], [-x0, v0], [-x0, v1], [-x1, v1]]);
    if (f.px) this.quad(0, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[-z1, v0], [-z0, v0], [-z0, v1], [-z1, v1]]);
    if (f.nx) this.quad(0, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[z0, v0], [z1, v0], [z1, v1], [z0, v1]]);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    const all = [...this.idx[0], ...this.idx[1]];
    g.setIndex(all);
    g.addGroup(0, this.idx[0].length, 0);
    g.addGroup(this.idx[0].length, this.idx[1].length, 1);
    return g;
  }
}

/** A boulder: an icosahedron pushed about by noise, faceted. */
function boulderGeometry(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.84 + hash(seed + Math.round(v.x * 5) * 13 + Math.round(v.y * 5) * 7 + Math.round(v.z * 5) * 3) * 0.28;
    v.multiplyScalar(k);
    v.y *= 0.7;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  if (!g.index) return g;
  const nonIndexed = g.toNonIndexed();
  g.dispose();
  return nonIndexed;
}

/** A cask, turned on a lathe: bellied staves between flat heads. */
function caskGeometry() {
  const pts = [[0, 0], [0.13, 0], [0.155, 0.06], [0.175, 0.2], [0.155, 0.34], [0.13, 0.4], [0.0, 0.4]].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 14);
}

// ---------------------------------------------------------------------------
// The sea
// ---------------------------------------------------------------------------

function seaMaterial(island: { cx: number; cz: number; hx: number; hz: number }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMoon: { value: new THREE.Vector3(-0.5, 0.75, 0.4).normalize() },
      uIsland: { value: new THREE.Vector4(island.cx, island.cz, island.hx, island.hz) },
      uCamera: { value: new THREE.Vector3() },
      uFog: { value: new THREE.Color(0x070d22) },
      uGlow: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      float wave(vec2 p) {
        return 0.022 * sin(p.x * 1.3 + uTime * 1.1) + 0.018 * sin(p.y * 1.7 - uTime * 0.9) + 0.01 * sin((p.x + p.y) * 2.9 + uTime * 1.7);
      }
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.y += wave(w.xz);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uMoon;
      uniform vec4 uIsland;
      uniform vec3 uCamera;
      uniform vec3 uFog;
      uniform float uGlow;
      varying vec3 vWorld;
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
      void main() {
        vec2 p = vWorld.xz;
        // Moving surface normals: two scrolling noise layers.
        float e = 0.08;
        vec2 q1 = p * 0.9 + vec2(uTime * 0.12, uTime * 0.07);
        vec2 q2 = p * 1.9 - vec2(uTime * 0.09, -uTime * 0.13);
        float hC = fbm(q1) * 0.6 + fbm(q2) * 0.4;
        float hX = fbm(q1 + vec2(e, 0)) * 0.6 + fbm(q2 + vec2(e, 0)) * 0.4;
        float hZ = fbm(q1 + vec2(0, e)) * 0.6 + fbm(q2 + vec2(0, e)) * 0.4;
        vec3 n = normalize(vec3((hC - hX) * 1.8, 1.0, (hC - hZ) * 1.8));
        // Distance from the island's edge, for shallows and foam.
        vec2 d2 = abs(p - uIsland.xy) - uIsland.zw;
        float d = length(max(d2, 0.0)) + min(max(d2.x, d2.y), 0.0);
        float shallow = smoothstep(3.0, 0.2, d);
        vec3 deep = vec3(0.04, 0.08, 0.2);
        vec3 near = vec3(0.07, 0.26, 0.36);
        vec3 col = mix(deep, near, shallow * 0.85);
        // Night sky in the water at grazing angles; moonlight glinting.
        vec3 v = normalize(uCamera - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        col = mix(col, vec3(0.12, 0.16, 0.3), fres * 0.6);
        vec3 r = reflect(-uMoon, n);
        float spec = pow(max(dot(r, v), 0.0), 40.0);
        float glints = smoothstep(0.86, 0.98, fbm(p * 3.0 + uTime * 0.25));
        col += vec3(0.7, 0.78, 0.95) * (spec * 0.35 + glints * spec * 0.8);
        // Long swell lines.
        float swell = smoothstep(0.55, 1.0, sin(p.x * 0.9 + p.y * 0.5 + uTime * 0.8 + fbm(p * 0.7) * 3.0));
        col += vec3(0.1, 0.16, 0.24) * swell * 0.9;
        // Moonlit facets: the swell's slopes catch the light.
        col += vec3(0.16, 0.2, 0.3) * max(0.0, dot(n, normalize(vec3(-0.5, 0.75, 0.4))) - 0.7) * 2.2;
        col += vec3(0.5, 0.58, 0.75) * smoothstep(0.9, 0.99, fbm(p * 2.4 - uTime * 0.2)) * 0.35;
        // Foam where the swell breaks on the rocks, pulsing in and out.
        float band = smoothstep(1.1, 0.15, d) * smoothstep(-0.4, 0.15, d);
        float surf = 0.5 + 0.5 * sin(d * 9.0 - uTime * 2.2 + fbm(p * 2.0) * 4.0);
        float foam = band * smoothstep(0.45, 0.75, fbm(p * 4.0 + vec2(uTime * 0.3, 0.0)) * 0.7 + surf * 0.45);
        col = mix(col, vec3(0.86, 0.92, 0.96), clamp(foam, 0.0, 1.0) * 0.85);
        // Fog toward the horizon.
        float dist = length(uCamera - vWorld);
        col = mix(col, uFog, smoothstep(26.0, 60.0, dist));
        gl_FragColor = vec4(pow(col * uGlow, vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------

class Motes {
  readonly points: THREE.Points;
  private n: number;
  private p: Float32Array;
  private v: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private gravity: Float32Array;
  private cursor = 0;
  constructor(n: number, dot: THREE.Texture) {
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n).fill(1);
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.gravity = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.p, 3));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: dot }, uScale: { value: 300 } },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute vec3 color;
        varying vec3 vColor;
        uniform float uScale;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).r;
          gl_FragColor = vec4(vColor * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: THREE.Color, gravity = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.n;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.life[i] = life;
    this.max[i] = life;
    this.size[i] = size;
    this.gravity[i] = gravity;
    this.col.set([color.r, color.g, color.b], i * 3);
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      this.v[i * 3 + 1] -= this.gravity[i] * dt;
      this.p[i * 3] += this.v[i * 3] * dt;
      this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt;
      this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const k = this.life[i] / this.max[i];
      this.size[i] = Math.max(0, this.size[i]) * (k < 0.2 ? 0.92 : 1);
    }
    const g = this.points.geometry;
    (g.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute("size") as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// The world
// ---------------------------------------------------------------------------

type Board = { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; shadow: THREE.Mesh; w: number; h: number };
type Torch = { light: THREE.PointLight; flame: THREE.Sprite; x: number; z: number; y: number };
type Bloom = { light: THREE.PointLight | null; glow: THREE.Sprite; phase: number };
type WardenBoard = Board & { glow: THREE.Sprite; eye: THREE.Sprite; light: THREE.PointLight | null };

export class LotusWorld {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 200);
  private host: HTMLElement;
  private gl: HTMLCanvasElement;
  private built = "";
  private group = new THREE.Group();
  private maze: string[] = [];
  private cols = 0;
  private rows = 0;
  private size = { w: 0, h: 0, ratio: 1 };
  private fit = { dist: 20, target: new THREE.Vector3() };
  private moon = new THREE.DirectionalLight(0xfff0dc, 1.9);
  private hemi = new THREE.HemisphereLight(0xb8c4e8, 0x4a3a2c, 0.9);
  /** A faint warm fill from the east, so the shaded faces keep their masonry. */
  private fill = new THREE.DirectionalLight(0xffc89a, 0.45);
  private torches: Torch[] = [];
  private blooms: Bloom[] = [];
  private sea: THREE.Mesh | null = null;
  private seaMat: THREE.ShaderMaterial | null = null;
  private boat: Board | null = null;
  private dock = { x: 0, z: 0, dirX: 0, dirZ: 1 };
  private hero: Board | null = null;
  private follower: Board | null = null;
  private wardens: WardenBoard[] = [];
  private sailors: Board[] = [];
  private pins: THREE.Sprite[] = [];
  private relics: THREE.Sprite[] = [];
  private molies: THREE.Sprite[] = [];
  private ward: THREE.Mesh | null = null;
  private ring: THREE.Mesh | null = null;
  private motes: Motes;
  private fog: THREE.Sprite[] = [];
  private textures: THREE.Texture[] = [];
  private spriteTex = new Map<HTMLImageElement, THREE.Texture>();
  private dot: THREE.Texture;
  private shadowTex: THREE.Texture;
  private follow = new THREE.Vector3();
  private lastPursuit = false;
  private pulse = 0;
  private boarders: Board[] = [];
  private lastRescued = 0;
  private lastHurt = 0;
  private quality: "cinematic" | "balanced" | "lite" = "cinematic";
  /** The rigged cast; the billboards above stand in until it has loaded. */
  private cast: LotusCast | null = null;
  private tip = new THREE.Vector3();
  private head = new THREE.Vector3();
  private stepsAnnounced = false;
  /** Mist, moonbeams and rain over the finished picture (storm-three.ts); null on the Lite setting. */
  private air: Atmosphere | null = null;
  private airFor = "";
  /** Paving, rock and wall tops, which darken and shine as they get wet. */
  private wettable: { material: THREE.MeshStandardMaterial; rough: number; colour: THREE.Color }[] = [];
  private wet = 0;
  private strikeAt = -10;
  private nextStrike = 6;
  private readonly gale = new THREE.Vector3(1.6, 0, 0.8);

  constructor(host: HTMLElement) {
    this.host = host;
    this.gl = document.createElement("canvas");
    this.gl.className = "sc-lotus-gl";
    this.gl.setAttribute("aria-hidden", "true");
    host.prepend(this.gl);
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.gl, antialias: true, powerPreference: "high-performance" });
    } catch (error) {
      this.gl.remove();
      throw error;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x060b1c);
    this.scene.fog = new THREE.Fog(0x070d22, 28, 62);
    this.scene.add(this.hemi, this.moon, this.moon.target, this.fill, this.group);
    this.moon.castShadow = true;
    this.moon.shadow.bias = -0.0008;
    this.moon.shadow.normalBias = 0.02;
    this.dot = tex(softDot("rgba(255,255,255,1)", "rgba(255,255,255,0)"), false);
    this.shadowTex = tex(softDot("rgba(0,0,0,0.75)", "rgba(0,0,0,0)"), false);
    this.motes = new Motes(700, this.dot);
    this.scene.add(this.motes.points);
  }

  // --- Building -----------------------------------------------------------------

  private build(view: LotusWorldView, sprites: LotusSprites) {
    const maze = view.maze;
    this.maze = maze;
    this.cols = maze[0].length;
    this.rows = maze.length;
    const cols = this.cols, rows = this.rows;
    const cx = (cols - 1) / 2, cz = (rows - 1) / 2;
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const keep = <T extends THREE.Texture>(t: T) => (this.textures.push(t), t);

    // Which border wall opens onto the dock: the one beside the ship's tile.
    const ship = view.ship;
    const sides = [
      { side: "w", d: ship.x, gate: { x: 0, y: ship.y }, dx: -1, dz: 0 },
      { side: "e", d: cols - 1 - ship.x, gate: { x: cols - 1, y: ship.y }, dx: 1, dz: 0 },
      { side: "n", d: ship.y, gate: { x: ship.x, y: 0 }, dx: 0, dz: -1 },
      { side: "s", d: rows - 1 - ship.y, gate: { x: ship.x, y: rows - 1 }, dx: 0, dz: 1 },
    ].sort((a, b) => a.d - b.d)[0];
    const gateOpen = sides.d === 1;
    const gate = sides.gate;
    const isGate = (x: number, y: number) => gateOpen && x === gate.x && y === gate.y;
    this.dock = { x: gate.x, z: gate.y, dirX: sides.dx, dirZ: sides.dz };

    // Floor.
    const floor = paintFloor(maze, 96);
    const floorMat = new THREE.MeshStandardMaterial({ map: keep(tex(floor.color, true, false, aniso)), normalMap: keep(tex(floor.normal, false, false, aniso)), roughness: 0.92, metalness: 0 });
    floorMat.normalScale.set(0.9, 0.9);
    const wets = (material: THREE.MeshStandardMaterial) => this.wettable.push({ material, rough: material.roughness, colour: material.color.clone() });
    wets(floorMat);
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(cols, rows).rotateX(-Math.PI / 2), floorMat);
    floorMesh.position.set(cx, 0, cz);
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);

    // Walls: one merged mesh.
    const side = paintWallSide(), top = paintWallTop();
    const sideMap = keep(tex(side.color, true, true, aniso)), sideNormal = keep(tex(side.normal, false, true, aniso));
    const topMap = keep(tex(top.color, true, true, aniso)), topNormal = keep(tex(top.normal, false, true, aniso));
    const sideMat = new THREE.MeshStandardMaterial({ map: sideMap, normalMap: sideNormal, roughness: 0.95 });
    const topMat = new THREE.MeshStandardMaterial({ map: topMap, normalMap: topNormal, roughness: 1 });
    wets(sideMat);
    const b = new MergedBuilder();
    const H = WALL_H, half = WALL_T / 2, o = 0.035;
    // Only cells inside the grid are walls: the border must show its outer faces.
    const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && isWall(maze, x, y) && !isGate(x, y);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        if (!wall(x, y)) continue;
        const e = wall(x + 1, y), wW = wall(x - 1, y), s = wall(x, y + 1), n = wall(x, y - 1);
        // Core and connectors (stone), then the cap on top (moss), overhanging where exposed.
        b.box(x - half, x + half, 0, H, y - half, y + half, { px: !e, nx: !wW, pz: !s, nz: !n }, 0, 0.88);
        b.box(x - half - (wW ? 0 : o), x + half + (e ? 0 : o), H, H + CAP_H, y - half - (n ? 0 : o), y + half + (s ? 0 : o), { top: true, px: !e, nx: !wW, pz: !s, nz: !n }, 0.88, 1);
        if (e) {
          b.box(x + half, x + 1 - half, 0, H, y - half, y + half, { pz: true, nz: true }, 0, 0.88);
          b.box(x + half, x + 1 - half, H, H + CAP_H, y - half - o, y + half + o, { top: true, pz: true, nz: true }, 0.88, 1);
        }
        if (s) {
          b.box(x - half, x + half, 0, H, y + half, y + 1 - half, { px: true, nx: true }, 0, 0.88);
          b.box(x - half - o, x + half + o, H, H + CAP_H, y + half, y + 1 - half, { top: true, px: true, nx: true }, 0.88, 1);
        }
      }
    const wallMesh = new THREE.Mesh(b.build(), [sideMat, topMat]);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    this.group.add(wallMesh);

    // Rock plinth under the paving, hidden by the shore boulders.
    const rock = paintRock();
    const rockMat = new THREE.MeshStandardMaterial({ map: keep(tex(rock.color, true, true, aniso)), normalMap: keep(tex(rock.normal, false, true, aniso)), roughness: 0.9 });
    wets(rockMat);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(cols + 0.5, 1.2, rows + 0.5), rockMat);
    plinth.position.set(cx, -0.6 - 0.001, cz);
    plinth.receiveShadow = true;
    this.group.add(plinth);

    // An irregular rocky coast: boulders all around, bigger outcrops at the corners.
    const rocks: { x: number; z: number; r: number; y: number }[] = [];
    const hx = cols / 2 + 0.25, hz = rows / 2 + 0.25;
    const perimeter = 2 * (hx + hz) * 2;
    const count = Math.round(perimeter / 0.42);
    for (let i = 0; i < count; i++) {
      const u = i / count;
      // Walk the rectangle's edge.
      let px: number, pz: number, nx: number, nz: number;
      const along = u * perimeter, wl = hx * 2, hl = hz * 2;
      if (along < wl) { px = cx - hx + along; pz = cz - hz; nx = 0; nz = -1; }
      else if (along < wl + hl) { px = cx + hx; pz = cz - hz + (along - wl); nx = 1; nz = 0; }
      else if (along < wl * 2 + hl) { px = cx + hx - (along - wl - hl); pz = cz + hz; nx = 0; nz = 1; }
      else { px = cx - hx; pz = cz + hz - (along - wl * 2 - hl); nx = -1; nz = 0; }
      // Keep the dock's run of shore clear.
      if (Math.abs(px - (gate.x + sides.dx * 0.8)) < 0.9 && Math.abs(pz - (gate.y + sides.dz * 0.8)) < 0.9) continue;
      const r = 0.28 + hash(i * 3.1) * 0.34;
      const out = 0.05 + hash(i * 5.7) * 0.45;
      rocks.push({ x: px + nx * out, z: pz + nz * out, r, y: SEA_Y + r * (0.25 + hash(i) * 0.35) });
      if (hash(i * 9.3) > 0.55) rocks.push({ x: px + nx * (out + 0.5), z: pz + nz * (out + 0.5), r: r * 0.7, y: SEA_Y + r * 0.1 });
    }
    // Corner outcrops, where the trees and lotus grow.
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
    corners.forEach(([sx, sz], k) => {
      for (let j = 0; j < 7; j++) {
        const a = hash(k * 11 + j) * Math.PI * 2;
        const d = 0.4 + hash(k * 7 + j * 3) * 0.9;
        rocks.push({ x: cx + sx * (hx + 0.5) + Math.cos(a) * d, z: cz + sz * (hz + 0.4) + Math.sin(a) * d * 0.7, r: 0.5 + hash(k + j * 5) * 0.45, y: SEA_Y + 0.2 });
      }
    });
    const geoA = boulderGeometry(3), geoB = boulderGeometry(17);
    for (const [geo, set] of [[geoA, rocks.filter((_, i) => i % 2 === 0)], [geoB, rocks.filter((_, i) => i % 2 === 1)]] as const) {
      const inst = new THREE.InstancedMesh(geo, rockMat, set.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
      const tint = new THREE.Color();
      set.forEach((rk, i) => {
        // Each boulder its own weathering: warm grey to sea-darkened brown.
        tint.setRGB(0.72 + hash(i * 7.7) * 0.28, 0.68 + hash(i * 7.7) * 0.26, 0.62 + hash(i * 5.3) * 0.22);
        inst.setColorAt(i, tint);
        e.set(hash(i * 2.1) * 0.6, hash(i * 3.3) * Math.PI * 2, hash(i * 4.4) * 0.6);
        q.setFromEuler(e);
        sc.set(rk.r * (1 + hash(i) * 0.4), rk.r, rk.r * (1 + hash(i * 2) * 0.4));
        p.set(rk.x, rk.y, rk.z);
        m.compose(p, q, sc);
        inst.setMatrixAt(i, m);
      });
      inst.castShadow = true;
      inst.receiveShadow = true;
      this.group.add(inst);
    }

    // The sea.
    this.seaMat = seaMaterial({ cx, cz, hx: hx + 0.1, hz: hz + 0.1 });
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(90, 90, 180, 180).rotateX(-Math.PI / 2), this.seaMat);
    this.sea.position.set(cx, SEA_Y, cz);
    this.group.add(this.sea);

    // Dock, balustrade and boat.
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.85 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x4a2e18, roughness: 0.9 });
    const marble = new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.55 });
    const dock = new THREE.Group();
    const along = (d: number) => new THREE.Vector3(gate.x + sides.dx * d, 0, gate.y + sides.dz * d);
    for (let k = 0; k < 7; k++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(sides.dx ? 0.25 : 0.9, 0.06, sides.dx ? 0.9 : 0.25), wood);
      const at = along(0.55 + k * 0.28);
      plank.position.set(at.x, -0.04, at.z);
      plank.rotation.y = (hash(k) - 0.5) * 0.04;
      plank.castShadow = true;
      plank.receiveShadow = true;
      dock.add(plank);
    }
    for (const d of [0.75, 1.55, 2.3]) for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.8, 8), darkWood);
      const at = along(d);
      post.position.set(at.x + (sides.dz ? s * 0.5 : 0), -0.2, at.z + (sides.dx ? s * 0.5 : 0));
      post.castShadow = true;
      dock.add(post);
    }
    if (gateOpen) {
      // A low marble balustrade where the maze wall opens onto the landing.
      for (const s of [-0.34, 0, 0.34]) {
        const baluster = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.32, 10), marble);
        baluster.position.set(gate.x + (sides.dz ? s : sides.dx * 0.3), 0.16, gate.y + (sides.dx ? s : sides.dz * 0.3));
        baluster.castShadow = true;
        dock.add(baluster);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(sides.dz ? 0.9 : 0.1, 0.06, sides.dx ? 0.9 : 0.1), marble);
      rail.position.set(gate.x + (sides.dz ? 0 : sides.dx * 0.3), 0.34, gate.y + (sides.dx ? 0 : sides.dz * 0.3));
      rail.castShadow = true;
      dock.add(rail);
    }
    this.group.add(dock);
    if (sprites.boat) {
      this.boat = this.board(sprites.boat, 1.45);
      const at = along(2.75);
      this.boat.mesh.position.set(at.x, SEA_Y + 0.02, at.z);
      this.boat.shadow.visible = false;
    }

    // Olive trees on two corner outcrops, lotus blooms on the others and by the dock.
    const outcrop = (sx: number, sz: number) => new THREE.Vector3(cx + sx * (hx + 0.55), SEA_Y + 0.55, cz + sz * (hz + 0.45));
    if (sprites.olive) {
      for (const [sx, sz, s] of [[-1, -1, 1.9], [1, 1, 1.7]] as const) {
        const tree = this.board(sprites.olive, s, true);
        const at = outcrop(sx, sz);
        tree.mesh.position.copy(at);
        tree.shadow.position.set(at.x + 0.3, at.y + 0.02, at.z - 0.2);
        tree.shadow.scale.set(1.4, 0.8, 1);
      }
    }
    const lotusSpots = [outcrop(1, -1), outcrop(-1, 1), new THREE.Vector3(cx + (sides.side === "w" ? hx + 0.4 : -hx - 0.4), SEA_Y + 0.35, cz)];
    lotusSpots.forEach((at, k) => {
      if (!sprites.lotus) return;
      const bloom = this.board(sprites.lotus, 0.55, true);
      bloom.mesh.position.set(at.x + (k === 2 ? 0 : 0.35), at.y - 0.05, at.z);
      bloom.shadow.visible = false;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: 0xc37bff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.set(1.6, 1.6, 1);
      glow.position.set(bloom.mesh.position.x, bloom.mesh.position.y + 0.25, bloom.mesh.position.z);
      this.group.add(glow);
      const light = k < 2 ? new THREE.PointLight(0xb36bff, 3.5, 3.4, 1.6) : null;
      if (light) {
        light.position.set(glow.position.x, glow.position.y + 0.3, glow.position.z);
        this.group.add(light);
      }
      this.blooms.push({ light, glow, phase: k * 1.7 });
    });

    // Mooring posts with rope, and casks, placed along the outer walk.
    const timber = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.9 });
    const hemp = new THREE.MeshStandardMaterial({ color: 0xb08c5a, roughness: 0.95 });
    const post = new THREE.CylinderGeometry(0.13, 0.15, 1, 10);
    const lashing = new THREE.TorusGeometry(0.15, 0.035, 6, 14);
    const coil = new THREE.TorusGeometry(0.17, 0.05, 6, 16);
    for (const [x, z, hgt] of [[-0.95, cz - 2.4, 0.9], [cols - 0.05, cz + 2.6, 0.55], [cx + 3.2, -0.95, 0.7], [cx - 4.1, rows - 0.05, 0.45]] as const) {
      const col = new THREE.Mesh(post, timber);
      col.scale.set(1, hgt, 1);
      col.position.set(x, hgt / 2 - 0.02, z);
      col.rotation.z = (hash(x + z) - 0.5) * 0.08;
      col.castShadow = true;
      col.receiveShadow = true;
      this.group.add(col);
      const tie = new THREE.Mesh(lashing, hemp);
      tie.rotation.x = Math.PI / 2;
      tie.position.set(x, hgt * 0.78, z);
      this.group.add(tie);
      // A coil of rope at its foot.
      const rope = new THREE.Mesh(coil, hemp);
      rope.rotation.x = Math.PI / 2;
      rope.scale.set(1, 1, 0.6);
      rope.position.set(x + 0.42, 0.04, z + 0.25);
      rope.castShadow = true;
      this.group.add(rope);
    }
    const stave = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.8 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x3b3b3e, roughness: 0.5, metalness: 0.6 });
    const cask = caskGeometry();
    const hoop = new THREE.TorusGeometry(0.168, 0.012, 4, 18);
    for (const [x, z, tilt] of [[-0.85, 1.2, 0], [-0.8, 1.55, 0.6], [cols - 0.15, 1.4, 0], [cx + 1.5, rows - 0.1, 1.3]] as const) {
      const a = new THREE.Group();
      const body = new THREE.Mesh(cask, stave);
      body.castShadow = true;
      a.add(body);
      for (const hy of [0.09, 0.31]) {
        const ring = new THREE.Mesh(hoop, iron);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = hy;
        a.add(ring);
      }
      a.scale.setScalar(1.15);
      a.position.set(x, tilt > 1 ? 0.18 : 0, z);
      a.rotation.z = tilt > 1 ? Math.PI / 2 : tilt * 0.3;
      this.group.add(a);
    }

    // Torches at the maze's four corners: warm light that flickers.
    const corner = [[0, 0], [cols - 1, 0], [0, rows - 1], [cols - 1, rows - 1]];
    corner.forEach(([x, y], k) => {
      const tx = x + (x === 0 ? -0.75 : 0.75), tz = y + (y === 0 ? -0.75 : 0.75);
      if (sprites.torch) {
        const stand = this.board(sprites.torch, 1.15, true);
        stand.mesh.position.set(tx, 0, tz);
        stand.shadow.scale.set(0.5, 0.5, 1);
      }
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: 0xffa045, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
      flame.scale.set(1.3, 1.3, 1);
      flame.position.set(tx, 1.0, tz);
      this.group.add(flame);
      const light = new THREE.PointLight(0xff9a40, 7, 6.5, 1.5);
      light.position.set(tx, 1.15, tz);
      this.group.add(light);
      this.torches.push({ light, flame, x: tx, z: tz, y: 0.85 + k * 0 });
    });

    // Low fog banks drifting over the shore and the lotus.
    const fogTex = keep(tex(softDot("rgba(150,165,210,0.5)", "rgba(150,165,210,0)"), false));
    for (let k = 0; k < 10; k++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fogTex, transparent: true, opacity: 0.18, depthWrite: false, fog: true }));
      const a = (k / 10) * Math.PI * 2;
      s.position.set(cx + Math.cos(a) * (hx + 0.9), SEA_Y + 0.35, cz + Math.sin(a) * (hz + 0.7));
      s.scale.set(4.5, 1.4, 1);
      s.userData.phase = k;
      this.fog.push(s);
      this.group.add(s);
    }

    // Moon and shadows.
    // The moon low in the south-west: the faces we see are lit, shadows fall behind the walls.
    this.moon.position.set(cx - 8, 13, cz + 7);
    this.moon.target.position.set(cx, 0, cz);
    this.fill.position.set(cx + 10, 6, cz + 2);
    this.fill.target = this.moon.target;
    const sh = this.moon.shadow.camera as THREE.OrthographicCamera;
    sh.left = -cols * 0.75;
    sh.right = cols * 0.75;
    sh.top = rows * 0.9;
    sh.bottom = -rows * 0.9;
    sh.near = 1;
    sh.far = 40;
    sh.updateProjectionMatrix();
    this.applyQuality(this.quality);

    // Characters and pickups.
    if (sprites.hero) this.hero = this.board(sprites.hero, 1.1);
    if (sprites.sailorA) this.follower = this.board(sprites.sailorA, 0.92);
    if (this.follower) this.follower.mesh.visible = this.follower.shadow.visible = false;
    const ward = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.46, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    ward.position.y = 0.02;
    ward.visible = false;
    this.ward = ward;
    this.group.add(ward);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.5, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    ring.position.set(ship.x, 0.02, ship.y);
    this.ring = ring;
    this.group.add(ring);
    this.fitCamera();
    this.built = maze.join("");
  }

  private texFor(img: HTMLImageElement | HTMLCanvasElement) {
    if (img instanceof HTMLImageElement) {
      let t = this.spriteTex.get(img);
      if (!t) {
        t = new THREE.Texture(img);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        t.needsUpdate = true;
        this.spriteTex.set(img, t);
      }
      return t;
    }
    const t = tex(img, true);
    this.textures.push(t);
    return t;
  }

  /**
   * A character or prop as a billboard: a plane anchored at its feet that
   * turns to face the camera, so it stands upright on screen, with a soft
   * contact shadow under it.
   */
  private board(img: HTMLImageElement | HTMLCanvasElement, height: number, lit = false): Board {
    const w = (img.width / img.height) * height;
    const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const mat = new THREE.MeshBasicMaterial({ map: this.texFor(img), transparent: true, alphaTest: 0.35, depthWrite: true, side: THREE.DoubleSide, fog: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(w, height, 1);
    mesh.renderOrder = 2;
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.85 }));
    shadow.scale.set(w * 0.75, 1, w * 0.32);
    shadow.position.y = 0.012;
    this.group.add(mesh, shadow);
    void lit;
    return { mesh, mat, shadow, w, h: height };
  }

  /** Face the camera: the plane tilts back with the camera's pitch, pivoting on its feet. */
  private face(b: Board, x: number, y: number, z: number, flip = 1, lean = 0, squash = 1) {
    b.mesh.position.set(x, y, z);
    b.mesh.quaternion.copy(this.camera.quaternion);
    b.mesh.rotateZ(lean);
    b.mesh.scale.set(b.w * flip, b.h * squash, 1);
    b.shadow.position.set(x, 0.012 + Math.max(0, y) * 0, z);
  }

  private applyQuality(q: LotusFrame["quality"]) {
    this.quality = q;
    const size = q === "cinematic" ? 2048 : q === "balanced" ? 1024 : 512;
    this.renderer.shadowMap.enabled = q !== "lite";
    this.moon.castShadow = q !== "lite";
    if (this.moon.shadow.mapSize.x !== size) {
      this.moon.shadow.mapSize.set(size, size);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    if (this.airFor !== q) {
      this.air?.dispose();
      this.air = q === "lite" ? null : new Atmosphere(this.renderer, this.moon, q, { far: 60, rain: true, grain: 7 });
      this.airFor = q;
    }
    this.size.ratio = Math.min(q === "cinematic" ? 1.75 : q === "balanced" ? 1.25 : 1, window.devicePixelRatio || 1);
  }

  // --- Camera ---------------------------------------------------------------------

  /** Fit the maze (and a little shore) to the frame: a binary search on distance. */
  private fitCamera() {
    const cols = this.cols, rows = this.rows;
    const target = new THREE.Vector3((cols - 1) / 2, 0, (rows - 1) / 2 + 0.15);
    const m = 1.35;
    const corners = [
      new THREE.Vector3(-m, 0, -m),
      new THREE.Vector3(cols - 1 + m, 0, -m),
      new THREE.Vector3(-m, 0, rows - 1 + m),
      new THREE.Vector3(cols - 1 + m, 0, rows - 1 + m),
      new THREE.Vector3(-m, WALL_H, -m),
      new THREE.Vector3(cols - 1 + m, WALL_H, -m),
    ];
    let lo = 4, hi = 80;
    for (let i = 0; i < 30; i++) {
      const d = (lo + hi) / 2;
      this.placeCamera(target, d, 0, 0);
      this.camera.updateMatrixWorld();
      const fits = corners.every(c => {
        const p = c.clone().project(this.camera);
        // Leave the top to the HUD and a strip of shore at the bottom for subtitles.
        return Math.abs(p.x) <= 1.0 && p.y <= 0.84 && p.y >= -0.8;
      });
      if (fits) hi = d;
      else lo = d;
    }
    this.fit.dist = hi;
    this.fit.target.copy(target);
  }

  private placeCamera(target: THREE.Vector3, dist: number, yaw: number, extraPitch: number) {
    const pitch = PITCH + extraPitch;
    this.camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    this.camera.lookAt(target);
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    if (w === this.size.w && h === this.size.h && this.renderer.getPixelRatio() === this.size.ratio) return false;
    this.size.w = w;
    this.size.h = h;
    this.renderer.setPixelRatio(this.size.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    (this.motes.points.material as THREE.ShaderMaterial).uniforms.uScale.value = h * 0.9;
    return true;
  }

  // --- Frame -----------------------------------------------------------------------

  render(view: LotusWorldView, sprites: LotusSprites, f: LotusFrame) {
    if (this.quality !== f.quality) this.applyQuality(f.quality);
    const key = view.maze.join("");
    if (key !== this.built) {
      if (!sprites.hero) return false; // wait for the cast before building
      this.build(view, sprites);
    }
    if (this.resize() && this.cols) this.fitCamera();
    const t = f.t / 1000;
    const dt = f.dt;

    // Camera: the opening move, a gentle follow during play, the victory reveal.
    const intro = clamp01(f.intro);
    const settle = ease(clamp01((intro - 0.35) / 0.65));
    const heroAt = new THREE.Vector3(view.hero.x, 0, view.hero.y);
    const followTo = heroAt.clone().sub(this.fit.target).multiplyScalar(0.08);
    this.follow.lerp(followTo, Math.min(1, dt * 2));
    const target = this.fit.target.clone().add(this.follow.clone().multiplyScalar(settle));
    let dist = this.fit.dist, yaw = 0, pitchExtra = 0;
    if (intro < 1 && !f.still) {
      // From high over the sea, swinging in toward the lotus gardens, down to the game's view.
      dist = lerp(this.fit.dist * 1.65, this.fit.dist, settle);
      yaw = lerp(-0.42, 0, settle);
      pitchExtra = lerp(0.22, 0, settle);
      target.x += lerp(this.cols * 0.18, 0, settle);
    }
    if (f.victory > 0) {
      const v = ease(clamp01(f.victory / 0.6));
      const boat = this.boat?.mesh.position ?? heroAt;
      target.lerp(new THREE.Vector3(boat.x, 0, boat.z), v * 0.7);
      dist = lerp(dist, this.fit.dist * 0.68, v);
      pitchExtra -= v * 0.08;
    }
    this.placeCamera(target, dist, yaw, pitchExtra);
    if (f.shake > 0) {
      this.camera.position.x += (Math.sin(t * 61) * 0.06 + Math.sin(t * 37) * 0.04) * f.shake;
      this.camera.position.y += Math.sin(t * 53) * 0.05 * f.shake;
    }
    this.camera.updateMatrixWorld();

    // Light: darkness, then the moon finds the island; gold spreads at the end.
    const dawn = f.still ? 1 : clamp01((intro - 0.12) / 0.3);
    this.renderer.toneMappingExposure = lerp(0.08, 1.05, dawn) + f.victory * 0.25;
    this.moon.intensity = 1.9 * dawn;
    this.hemi.intensity = 0.9 * dawn + f.victory * 0.6;
    this.fill.intensity = 0.45 * dawn;
    this.hemi.color.setHex(0xb8c4e8).lerp(new THREE.Color(0xffd98a), f.victory * 0.7);
    for (const tch of this.torches) {
      const flick = f.still ? 1 : 0.82 + 0.1 * Math.sin(t * 13 + tch.x) + 0.08 * Math.sin(t * 29 + tch.z * 3);
      tch.light.intensity = 7 * flick * lerp(0.4, 1, dawn);
      tch.flame.scale.setScalar(1.2 + 0.15 * flick);
      tch.flame.material.opacity = 0.7 + 0.2 * flick;
      if (f.fx > 0 && !f.still && Math.random() < 0.08 * f.fx) this.motes.emit(tch.x, tch.y + 0.1, tch.z, (Math.random() - 0.5) * 0.2, 0.5 + Math.random() * 0.4, (Math.random() - 0.5) * 0.2, 1.2, 0.05, new THREE.Color(0xffa040), -0.1);
    }
    for (const bl of this.blooms) {
      const p = f.still ? 0.8 : 0.75 + 0.25 * Math.sin(t * 1.6 + bl.phase);
      bl.glow.material.opacity = 0.45 * p + 0.1;
      if (bl.light) bl.light.intensity = 3.5 * p;
    }
    if (this.seaMat) {
      this.seaMat.uniforms.uTime.value = f.still ? 0 : t;
      this.seaMat.uniforms.uCamera.value.copy(this.camera.position);
      this.seaMat.uniforms.uGlow.value = lerp(0.15, 1, dawn);
    }
    this.fog.forEach(s => {
      const ph = s.userData.phase as number;
      s.material.opacity = (0.07 + 0.04 * Math.sin(t * 0.3 + ph)) * Math.max(0.3, f.fx);
      s.position.x += f.still ? 0 : Math.sin(t * 0.1 + ph) * dt * 0.05;
    });
    if (this.boat) {
      const bob = f.still ? 0 : Math.sin(t * 1.2) * 0.03;
      const sail = f.still ? 0 : Math.sin(t * 0.9) * 0.04;
      const pos = this.boat.mesh.position;
      const sailAway = f.victory > 0.6 ? (f.victory - 0.6) * 1.2 : 0;
      this.face(this.boat, pos.x + this.dock.dirX * sailAway * 0.02, SEA_Y + 0.02 + bob, pos.z + this.dock.dirZ * sailAway * 0.02, this.dock.dirX < 0 ? -1 : 1, sail);
    }

    // Characters: the rigged cast once it has loaded, the billboards until then.
    if (!this.cast) this.cast = new LotusCast(this.group, this.shadowTex, this.quality);
    if (this.cast.ready) {
      this.cast.update(view, { dt: f.motionDt ?? dt, still: f.still, quality: this.quality, victory: f.victory }, (x, z) => this.lightAt(x, z), this.dock, this.boat?.mesh.position ?? null);
      if (f.onFootstep) {
        if (!this.stepsAnnounced) f.onFootstep("stone", 0, 0);
        this.stepsAnnounced = true;
        for (let i = 0; i < this.cast.stepCount; i++) {
          const step = this.cast.steps[i];
          f.onFootstep(this.onDock(step.x, step.z) ? "wood" : "stone", step.intensity, Math.max(-1, Math.min(1, (step.x - (this.cols - 1) / 2) / Math.max(1, this.cols / 2))));
        }
      }
    }
    this.placeHero(view, t, f);
    this.placeWardens(view, t, f);
    this.placeItems(view, t, f);
    this.events(view, t, f);
    this.weather(f, t, dawn);
    this.motes.update(dt);
    if (this.air) this.air.render(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
    return true;
  }

  /** The storm coming in over the garden: mist among the hedges, then wind, rain on the paving, and lightning. */
  private weather(f: LotusFrame, t: number, dawn: number) {
    const air = this.air;
    if (!air) return;
    const L = air.look, storm = f.still ? Math.min(0.35, f.storm ?? 0) : (f.storm ?? 0) * (1 - f.victory), rain = f.still ? 0 : clamp01((storm - 0.15) / 0.6);
    this.wet += (rain - this.wet) * (f.still ? 1 : Math.min(1, f.dt * 0.35));
    for (const w of this.wettable) {
      w.material.roughness = lerp(w.rough, 0.34, this.wet);
      w.material.color.copy(w.colour).multiplyScalar(lerp(1, 0.68, this.wet));
    }
    // Lightning, out over the sea behind the garden.
    if (!f.still && storm > 0.45 && t > this.nextStrike) {
      if (this.nextStrike > 0) this.strikeAt = t;
      this.nextStrike = t + lerp(13, 5, storm) * (0.6 + 0.8 * Math.abs(Math.sin(t * 12.9898)));
      air.flash.at.set((this.cols - 1) / 2 + Math.sin(t * 7) * this.cols, 9, -this.rows * 0.5);
    }
    const since = t - this.strikeAt, flash = since < 0 ? 0 : Math.max(Math.exp(-since * 11), since > 0.13 ? 0.7 * Math.exp(-(since - 0.13) * 9) : 0);
    air.flash.power = flash * 1.6;
    air.flash.reach = 0.004;
    this.hemi.intensity += flash * 2.2;
    this.moon.intensity *= lerp(0.86, 0.34, storm);
    this.moon.color.set(0xfff0dc).lerp(COLD_MOON, 0.35 + 0.65 * storm);
    this.hemi.intensity *= lerp(0.8, 0.62, storm);
    this.fill.intensity *= lerp(1, 0.4, storm);
    // Mist pools between the walls and thins above them; as the rain comes it lifts and fills the air.
    L.ground = SEA_Y;
    L.thin = lerp(1.1, 0.4, storm);
    L.density = lerp(0.24, 0.05, storm) * dawn;
    L.drift = f.still ? 0.4 : 1;
    L.lobe = 0.35;
    L.far = 0.8;
    L.sun.set(0xffe9cf).multiplyScalar(0.5 * dawn * lerp(1, 0.4, storm)).lerp(GOLD_AIR, f.victory * 0.4);
    L.sky.set(0x7f95c8).multiplyScalar(lerp(0.34, 0.3, storm) * dawn);
    L.rain = rain;
    L.sheets = rain * 0.7;
    L.shine = 0.75;
    L.drop = 0.0028;
    this.lampsLit(air.lamps, dawn);
    this.gale.set(lerp(0.5, 3.2, storm), 0, lerp(0.25, 1.5, storm));
    air.update(f.dt, this.gale, this.camera, 11);
    // Drops striking the paving.
    if (rain > 0 && f.fx > 0) for (let i = 0; i < rain * f.fx * 5; i++) {
      this.motes.emit(Math.random() * (this.cols - 1), 0.03, Math.random() * (this.rows - 1), (Math.random() - 0.5) * 0.5, 0.55 + Math.random() * 0.5, (Math.random() - 0.5) * 0.5, 0.2 + Math.random() * 0.1, 0.035, SPLASH, 5);
    }
  }

  private lampsLit(lamps: Lamp[], dawn: number) {
    let n = 0;
    for (const torch of this.torches.slice(0, 5)) {
      const lamp = lamps[n] ?? (lamps[n] = { x: 0, y: 0, z: 0, strength: 0, colour: FLAME });
      lamp.x = torch.x; lamp.y = torch.y; lamp.z = torch.z;
      lamp.strength = 0.05 * torch.light.intensity / 7 * dawn;
      n++;
    }
  }

  /** Whether a point is out on the dock's planks rather than the maze's paving. */
  private onDock(x: number, z: number) {
    return x < -0.5 || z < -0.5 || x > this.cols - 0.5 || z > this.rows - 0.5;
  }

  private placeHero(view: LotusWorldView, t: number, f: LotusFrame) {
    const hero = this.hero;
    if (!hero) return;
    const h = view.hero;
    if (this.cast?.ready) {
      hero.mesh.visible = hero.shadow.visible = false;
      if (this.follower) this.follower.mesh.visible = this.follower.shadow.visible = false;
      this.placeWard(h, t, f);
      return;
    }
    const walk = h.moving && !f.still;
    const step = walk ? Math.abs(Math.sin(h.phase)) : 0;
    const bob = step * 0.05;
    const lean = walk ? -0.05 * h.facing + Math.sin(h.phase * 2) * 0.02 : f.still ? 0 : Math.sin(t * 1.4) * 0.01;
    const squash = walk ? 1 - (1 - step) * 0.04 : 1 + (f.still ? 0 : Math.sin(t * 2) * 0.01);
    this.face(hero, h.x, bob, h.y + 0.05, h.facing < 0 ? -1 : 1, lean, squash);
    hero.mesh.visible = !h.blink && !(view.done && view.won && f.victory > 0.5);
    // Torchlit and moonlit: tint the illustrated sprite by its surroundings; red while hurt.
    const lightAt = this.lightAt(h.x, h.y);
    hero.mat.color.setRGB(lightAt.r, lightAt.g, lightAt.b).lerp(new THREE.Color(1, 0.25, 0.2), h.hurt);
    hero.shadow.position.set(h.x, 0.012, h.y + 0.05);
    hero.shadow.scale.set(hero.w * 0.75 * (1 - bob), 1, hero.w * 0.3);
    if (this.follower) {
      const on = h.carrying;
      this.follower.mesh.visible = this.follower.shadow.visible = on;
      if (on) {
        const fx = h.x - 0.42 * h.facing, fz = h.y - 0.05;
        this.face(this.follower, fx, step * 0.03, fz, h.facing < 0 ? -1 : 1);
        const l = this.lightAt(fx, fz);
        this.follower.mat.color.setRGB(l.r, l.g, l.b);
      }
    }
    this.placeWard(h, t, f);
  }

  /** The moly ward: a gold ring round his feet while it lasts. */
  private placeWard(h: LotusWorldView["hero"], t: number, f: LotusFrame) {
    if (this.ward) {
      this.ward.visible = h.ward > 0;
      if (h.ward > 0) {
        this.ward.position.set(h.x, 0.02, h.y + 0.05);
        const pulse = f.still ? 1 : 1 + Math.sin(t * 6) * 0.06;
        this.ward.scale.setScalar(pulse);
        (this.ward.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.5 * h.ward;
        if (f.fx > 0 && !f.still && Math.random() < 0.3) this.motes.emit(h.x + (Math.random() - 0.5) * 0.6, 0.1, h.y + (Math.random() - 0.5) * 0.4, 0, 0.6 + Math.random() * 0.4, 0, 0.8, 0.06, new THREE.Color(0xfff0b0));
      }
    }
  }

  private placeWardens(view: LotusWorldView, t: number, f: LotusFrame) {
    view.wardens.forEach((w, i) => {
      const b = this.wardens[i];
      if (!b) return;
      const rigged = !!this.cast?.ready && this.cast.wardenTip(i, this.tip);
      if (rigged) {
        b.mesh.visible = b.shadow.visible = false;
        this.placeWardenLight(b, i, view, t, f, this.tip, this.cast!.wardenHead(i, this.head) ? this.head : null);
        return;
      }
      const walk = w.moving && !f.still;
      const step = walk ? Math.abs(Math.sin(w.phase)) : 0;
      const sway = f.still ? 0 : Math.sin(t * 2 + i) * 0.03;
      this.face(b, w.x, step * 0.04, w.y + 0.05, w.facing < 0 ? -1 : 1, sway);
      const l = this.lightAt(w.x, w.y);
      b.mat.color.setRGB(l.r * 0.95, l.g * 0.9, Math.min(1.2, l.b * 1.1));
      b.shadow.position.set(w.x, 0.012, w.y + 0.05);
      // The staff's lotus: violet on patrol, burning magenta in pursuit.
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
      const flip = w.facing < 0 ? -1 : 1;
      const tip = new THREE.Vector3(w.x, step * 0.04, w.y + 0.05).addScaledVector(right, flip * b.w * 0.33).addScaledVector(up, b.h * 0.86);
      b.glow.position.copy(tip);
      const hot = (view.hunting?.[i] ?? view.pursuit) ? 1 : 0;
      const pulse = f.still ? 1 : 0.8 + 0.2 * Math.sin(t * (hot ? 9 : 3) + i);
      b.glow.material.color.setHex(hot ? 0xff4fa8 : 0xc27bff);
      b.glow.scale.setScalar((0.55 + hot * 0.25) * pulse);
      if (b.light) {
        b.light.position.copy(tip);
        b.light.color.setHex(hot ? 0xff5aa0 : 0xb36bff);
        b.light.intensity = (2.2 + hot * 2) * pulse;
      }
      b.eye.visible = hot > 0;
      b.eye.position.copy(tip.clone().addScaledVector(up, 0.35).addScaledVector(right, -flip * b.w * 0.3));
      if (f.fx > 0 && !f.still && Math.random() < 0.05 * f.fx) this.motes.emit(tip.x, tip.y, tip.z, (Math.random() - 0.5) * 0.2, 0.2, (Math.random() - 0.5) * 0.2, 1.4, 0.05, new THREE.Color(hot ? 0xff7ac0 : 0xd6a0ff));
    });
  }

  /** A rigged warden's lotus light: on its staff's crown, the alarm eye over its head. */
  private placeWardenLight(b: WardenBoard, i: number, view: LotusWorldView, t: number, f: LotusFrame, tip: THREE.Vector3, head: THREE.Vector3 | null) {
    b.glow.position.copy(tip);
    const hot = (view.hunting?.[i] ?? view.pursuit) ? 1 : 0;
    const pulse = f.still ? 1 : 0.8 + 0.2 * Math.sin(t * (hot ? 9 : 3) + i);
    b.glow.material.color.setHex(hot ? 0xff4fa8 : 0xc27bff);
    b.glow.scale.setScalar((0.42 + hot * 0.2) * pulse);
    if (b.light) {
      b.light.position.copy(tip);
      b.light.color.setHex(hot ? 0xff5aa0 : 0xb36bff);
      b.light.intensity = (2.2 + hot * 2) * pulse;
    }
    b.eye.visible = hot > 0 && !!head;
    if (head) b.eye.position.copy(head);
    if (f.fx > 0 && !f.still && Math.random() < 0.05 * f.fx) this.motes.emit(tip.x, tip.y, tip.z, (Math.random() - 0.5) * 0.2, 0.2, (Math.random() - 0.5) * 0.2, 1.4, 0.05, hot ? MOTE_HOT : MOTE_CALM);
  }

  /** Make a warden billboard (called once the sprite has loaded). */
  ensureWardens(count: number, img: HTMLImageElement | null) {
    if (!img || this.wardens.length >= count || !this.built) return;
    while (this.wardens.length < count) {
      const b = this.board(img, 1.0);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: 0xc27bff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
      const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texFor(alarmEye()), transparent: true, depthWrite: false, depthTest: false }));
      eye.scale.set(0.32, 0.21, 1);
      eye.renderOrder = 20;
      const light = this.wardens.length < 2 && this.quality !== "lite" ? new THREE.PointLight(0xb36bff, 2.2, 2.6, 1.6) : null;
      this.group.add(glow, eye);
      if (light) this.group.add(light);
      this.wardens.push({ ...b, glow, eye, light });
    }
  }

  private placeItems(view: LotusWorldView, t: number, f: LotusFrame) {
    // Sailors waiting to be found, with the crew pin over them.
    const want = view.sailors.length;
    while (this.sailors.length < want) {
      const img = (this.sailors.length % 2 ? this.sailorImgB : this.sailorImgA) ?? this.sailorImgA;
      if (!img) break;
      this.sailors.push(this.board(img, 0.95));
      const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texFor(crewPin()), transparent: true, depthWrite: false }));
      pin.scale.set(0.3, 0.4, 1);
      pin.renderOrder = 12;
      this.pins.push(pin);
      this.group.add(pin);
    }
    const rigged = !!this.cast?.ready;
    this.sailors.forEach((b, i) => {
      const s = view.sailors[i];
      b.mesh.visible = b.shadow.visible = this.pins[i].visible = !!s;
      if (!s) return;
      if (rigged) {
        b.mesh.visible = b.shadow.visible = false;
        this.pins[i].position.set(s.x, 1.15 + (f.still ? 0 : Math.sin(t * 2.4 + i) * 0.05), s.y + 0.05);
        return;
      }
      const sway = f.still ? 0 : Math.sin(t * 1.3 + i) * 0.02;
      this.face(b, s.x, 0, s.y + 0.05, i % 2 ? -1 : 1, sway);
      const l = this.lightAt(s.x, s.y);
      b.mat.color.setRGB(l.r, l.g, l.b);
      b.shadow.position.set(s.x, 0.012, s.y + 0.05);
      this.pins[i].position.set(s.x, 1.15 + (f.still ? 0 : Math.sin(t * 2.4 + i) * 0.05), s.y + 0.05);
    });
    // Wayglass relics, floating and glinting.
    while (this.relics.length < view.relics.length) {
      this.relicCanvas ??= wayglassRelic();
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texFor(this.relicCanvas), transparent: true, alphaTest: 0.2 }));
      s.scale.set(0.32, 0.35, 1);
      s.center.set(0.5, 0);
      this.relics.push(s);
      this.group.add(s);
    }
    this.relics.forEach((s, i) => {
      const r = view.relics[i];
      s.visible = !!r;
      if (r) s.position.set(r.x, 0.18 + (f.still ? 0 : Math.sin(t * 2 + i) * 0.05), r.y + 0.05);
    });
    // Moly: gold blooms.
    while (this.molies.length < view.pickups.length && this.molyCanvas) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texFor(this.molyCanvas), transparent: true, alphaTest: 0.2 }));
      s.scale.set(0.5, 0.37, 1);
      s.center.set(0.5, 0);
      this.molies.push(s);
      this.group.add(s);
    }
    this.molies.forEach((s, i) => {
      const m = view.pickups[i];
      s.visible = !!m;
      if (m) s.position.set(m.x, 0.08 + (f.still ? 0 : Math.sin(t * 2.2 + i) * 0.04), m.y + 0.05);
    });
    // The rescue tile: a gold ring, brighter while a sailor follows.
    if (this.ring) {
      const m = this.ring.material as THREE.MeshBasicMaterial;
      m.opacity = view.hero.carrying ? 0.6 + 0.35 * Math.sin(t * 5) : 0.35;
      this.ring.scale.setScalar(1 + (view.hero.carrying && !f.still ? Math.sin(t * 5) * 0.08 : 0) + f.victory * 6);
      if (f.victory > 0) m.opacity = Math.max(0, 0.9 - f.victory);
    }
  }

  private sailorImgA: HTMLImageElement | null = null;
  private sailorImgB: HTMLImageElement | null = null;
  private relicCanvas: HTMLCanvasElement | null = null;
  private molyCanvas: HTMLCanvasElement | null = null;
  /** Sprites that may arrive after the world is built. */
  setSprites(s: LotusSprites, wardens: number) {
    this.sailorImgA = s.sailorA;
    this.sailorImgB = s.sailorB;
    if (!this.molyCanvas && s.lotus) this.molyCanvas = filtered(s.lotus, "hue-rotate(125deg) saturate(1.8) brightness(1.25)");
    this.ensureWardens(wardens, s.warden);
  }

  private events(view: LotusWorldView, t: number, f: LotusFrame) {
    // Rescue: gold bursts at the landing; boarders walk the dock to the boat.
    if (view.rescued > this.lastRescued) {
      const at = view.ship;
      for (let k = 0; k < 60 * Math.max(0.4, f.fx); k++)
        this.motes.emit(at.x, 0.3, at.y, (Math.random() - 0.5) * 2.4, 1 + Math.random() * 1.8, (Math.random() - 0.5) * 2.4, 1.1, 0.08, new THREE.Color(0xffd98a), 2.2);
      if (this.sailorImgA && !this.cast?.ready) {
        const b = this.board(this.sailorImgB ?? this.sailorImgA, 0.82);
        b.mesh.userData.born = t;
        this.boarders.push(b);
      }
    }
    this.lastRescued = view.rescued;
    // Crew boarding: each rescued sailor crosses the dock and steps into the boat.
    this.boarders = this.boarders.filter(b => {
      const k = clamp01((t - (b.mesh.userData.born as number)) / 1.6);
      const d = lerp(0, 3.1, k);
      const x = this.dock.x + this.dock.dirX * d, z = this.dock.z + this.dock.dirZ * d;
      this.face(b, x, Math.abs(Math.sin(k * 12)) * 0.04, z, this.dock.dirX < 0 ? -1 : 1);
      b.mat.opacity = 1 - clamp01((k - 0.85) / 0.15);
      b.mat.transparent = true;
      if (k >= 1) {
        this.group.remove(b.mesh, b.shadow);
        b.mesh.geometry.dispose();
        b.mat.dispose();
        return false;
      }
      return true;
    });
    // Damage: a red-tinged burst.
    if (view.hero.hurt > 0.9 && this.lastHurt <= 0.9) {
      for (let k = 0; k < 30 * Math.max(0.4, f.fx); k++)
        this.motes.emit(view.hero.x, 0.5, view.hero.y, (Math.random() - 0.5) * 2, Math.random() * 1.6, (Math.random() - 0.5) * 2, 0.6, 0.07, new THREE.Color(0xff6a6a), 2.5);
    }
    this.lastHurt = view.hero.hurt;
    // Detection: a ring pulse under every warden when the pursuit begins.
    if (view.pursuit && !this.lastPursuit) this.pulse = 1;
    this.lastPursuit = view.pursuit;
    if (this.pulse > 0) {
      this.pulse = Math.max(0, this.pulse - f.dt * 1.5);
      for (const w of view.wardens)
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * Math.PI * 2;
          this.motes.emit(w.x + Math.cos(a) * (1 - this.pulse) * 1.2, 0.05, w.y + Math.sin(a) * (1 - this.pulse) * 1.2, 0, 0.3, 0, 0.4, 0.06, new THREE.Color(0xff4fa8));
        }
    }
    // Victory: gold rising from every path.
    if (f.victory > 0 && f.victory < 0.9 && !f.still) {
      for (let k = 0; k < 6; k++) {
        const x = Math.random() * this.cols, z = Math.random() * this.rows;
        if (!isWall(this.maze, Math.round(x), Math.round(z))) this.motes.emit(x, 0.05, z, 0, 0.6 + Math.random() * 0.6, 0, 1.4, 0.07, new THREE.Color(0xffe2a0));
      }
    }
    // Petals on the night air, more during the opening.
    if (f.fx > 0 && !f.still && Math.random() < (f.intro < 1 ? 0.9 : 0.25) * f.fx) {
      const x = -2 + Math.random() * (this.cols + 4), z = -2 + Math.random() * (this.rows + 4);
      this.motes.emit(x, 1.6 + Math.random(), z, 0.25 + Math.random() * 0.2, -0.12, 0.1, 6, 0.045, new THREE.Color(Math.random() < 0.5 ? 0xd99cff : 0xffb0e8));
    }
  }

  /** The light a sprite stands in: moonlight plus nearby torches, as a colour multiplier. */
  private lightAt(x: number, z: number) {
    let r = 0.78, g = 0.8, b = 0.92;
    for (const tch of this.torches) {
      const d = Math.hypot(tch.x - x, tch.z - z);
      const k = Math.max(0, 1 - d / 5.5) * 0.35;
      r += k;
      g += k * 0.7;
      b += k * 0.3;
    }
    const exposure = clamp01(this.renderer.toneMappingExposure / 1.15);
    return { r: Math.min(1.15, r) * exposure, g: Math.min(1.1, g) * exposure, b: Math.min(1.1, b) * exposure };
  }

  /** The cast has loaded (or failed, and the painted figures stand in): the garden can open. */
  get ready() {
    return !!this.cast && (this.cast.ready || this.cast.failed);
  }

  /** The cast's motion state, for the development hook (`window.__motion`). */
  motionSnapshot() {
    if (!this.cast?.ready) return null;
    const { calls, triangles } = this.renderer.info.render;
    return { ...this.cast.snapshot(), render: { calls, triangles, programs: this.renderer.info.programs?.length ?? 0 } };
  }

  /** Where a grid point lands on screen (CSS pixels within the host), for DOM overlays. */
  project(x: number, y: number, z = 0) {
    const p = new THREE.Vector3(x, z, y).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.size.w, y: (-p.y * 0.5 + 0.5) * this.size.h };
  }

  dispose() {
    // The cast shares geometry and textures with the loaded characters, which
    // the next round reuses: take it out before the sweep below.
    this.cast?.dispose();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.scene.traverse(child => {
      const item = child as THREE.Mesh;
      if (item.geometry) geometries.add(item.geometry);
      const m = item.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach(x => materials.add(x));
      else if (m) materials.add(m);
    });
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
    this.textures.forEach(t => t.dispose());
    this.spriteTex.forEach(t => t.dispose());
    this.dot.dispose();
    this.shadowTex.dispose();
    this.moon.shadow.map?.dispose();
    this.air?.dispose();
    this.renderer.dispose();
    // dispose() frees the GPU resources but not the context itself: release it, or every round leaves one alive.
    this.renderer.forceContextLoss();
    this.gl.remove();
  }
}
