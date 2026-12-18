// The Land of the Lotus-Eaters as a 2.5D isometric island.
//
// The maze data, collision, rescues and guardian AI all live in the engine
// (`odyssey-games.ts`); this module only draws. Logical grid coordinates are
// kept apart from screen coordinates by `IsoView`, which projects a grid point
// (x right-down, y left-down, z up) onto the canvas with a 2:1 isometric
// projection fitted to whatever frame it is given.
//
// Draw order, per frame:
//   1. the moonlit sea (animated);
//   2. the static ground layer, painted once per size: island turf, cliff
//      faces on the two seaward sides, flagstone paths, lotus pools;
//   3. ground effects: pool shimmer, trails, contact shadows, route hint;
//   4. everything that stands, depth-sorted by x + y: stone wall blocks
//      (pre-rendered per neighbour pattern), braziers, the ship, sailors,
//      pickups, guardians and Odysseus, so a wall in front hides legs and a
//      wall behind never clips a head;
//   5. a night pass that darkens everything except where torches, the lotus
//      pools, the characters and the moon light it, then warm and violet
//      additive glows;
//   6. mist banks anchored at pools and island edges, and silhouettes of the
//      characters a wall is hiding.

import type { Point } from "../encounters/odyssey-games";
import { SPRITE_POINTS, kaelPoseScale } from "../assets/manifest";
import { glowSprite, hash, lerp } from "./scene-kit";

export type IsoActor = {
  /** Glided grid position (fractional while walking). */
  x: number;
  y: number;
  kind: "hero" | "guard" | "rival";
  /** Screen-facing: -1 left, 1 right. */
  facing: number;
  moving: boolean;
  /** Walk cycle phase in radians. */
  phase: number;
  blink?: boolean;
  carrying?: boolean;
  warded?: boolean;
  trail: { x: number; y: number }[];
};

export type IsoScene = {
  maze: string[];
  ship: Point;
  sailors: Point[];
  pickups: Point[];
  relics: Point[];
  actors: IsoActor[];
  route: Point[];
  carrying: boolean;
};

export type IsoSprites = {
  run: HTMLImageElement | null;
  stand: HTMLImageElement | null;
  sailor: HTMLImageElement | null;
  lotus: HTMLImageElement | null;
  ship: HTMLImageElement | null;
  brazier: HTMLImageElement | null;
};

const M = 1.0; // turf margin around the maze, in tiles
const WALL = 0.5; // wall height, in tile widths
const CLIFF = 0.8; // cliff height below the turf, in tile widths

type P = { x: number; y: number };

/** The projection: grid (x, y, z in tile widths) to logical screen units. */
export class IsoView {
  tw = 64;
  th = 32;
  ox = 0;
  oy = 0;
  cols = 0;
  rows = 0;
  constructor(cols: number, rows: number, w: number, h: number, top: number, bottom: number) {
    this.cols = cols;
    this.rows = rows;
    const x0 = -0.5 - M, x1 = cols - 0.5 + M, y0 = -0.5 - M, y1 = rows - 0.5 + M;
    // Extents at tw = 1 (th = 0.5).
    const left = (x0 - y1) / 2, right = (x1 - y0) / 2;
    const up = (x0 + y0) / 4 - WALL - 0.4, down = (x1 + y1) / 4 + CLIFF + 0.15;
    const tw = Math.min((w * 0.985) / (right - left), (h - top - bottom) / (down - up));
    this.tw = tw;
    this.th = tw / 2;
    this.ox = w / 2 - ((left + right) / 2) * tw;
    this.oy = top - up * tw + ((h - top - bottom) - (down - up) * tw) / 2;
  }
  p(x: number, y: number, z = 0): P {
    return { x: this.ox + ((x - y) * this.tw) / 2, y: this.oy + ((x + y) * this.th) / 2 - z * this.tw };
  }
}

const isWall = (maze: string[], x: number, y: number) => (maze[y]?.[x] ?? "#") !== ".";
const inGrid = (maze: string[], x: number, y: number) => y >= 0 && y < maze.length && x >= 0 && x < maze[0].length;
/** Interior hedge tiles that are lotus pools instead of stone: fixed by position. */
export const isPool = (maze: string[], x: number, y: number) =>
  x > 0 && y > 0 && y < maze.length - 1 && x < maze[0].length - 1 && isWall(maze, x, y) && hash(x * 31.7 + y * 17.3) < 0.17;

// ---------------------------------------------------------------------------
// Procedural textures, painted once
// ---------------------------------------------------------------------------

const textures = new Map<string, HTMLCanvasElement>();
function texture(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  let t = textures.get(key);
  if (!t) {
    t = document.createElement("canvas");
    t.width = w;
    t.height = h;
    paint(t.getContext("2d")!);
    textures.set(key, t);
  }
  return t;
}

/** Flagstones: irregular slabs with dark joints, moss in the cracks, a few petals. */
function flagstones(variant: number) {
  return texture(`flag${variant}`, 256, 256, g => {
    g.fillStyle = "#3a3340";
    g.fillRect(0, 0, 256, 256);
    const slabs: [number, number, number, number][] = [];
    // Split into rows of slabs with random widths.
    let y = 0;
    let r = 0;
    while (y < 256) {
      const rh = 52 + Math.floor(hash(variant * 17 + r * 3.1) * 34);
      let x = -Math.floor(hash(variant + r) * 40);
      let k = 0;
      while (x < 256) {
        const sw = 58 + Math.floor(hash(variant * 7 + r * 13 + k * 5.3) * 60);
        slabs.push([x, y, sw, Math.min(rh, 256 - y)]);
        x += sw;
        k++;
      }
      y += rh;
      r++;
    }
    slabs.forEach(([sx, sy, sw, sh], i) => {
      const tone = 124 + Math.floor(hash(variant * 3 + i * 1.7) * 34);
      const g2 = g.createLinearGradient(sx, sy, sx + sw, sy + sh);
      g2.addColorStop(0, `rgb(${tone + 14},${tone + 6},${tone + 12})`);
      g2.addColorStop(1, `rgb(${tone - 14},${tone - 20},${tone - 6})`);
      g.fillStyle = g2;
      g.beginPath();
      g.roundRect(sx + 3, sy + 3, sw - 6, sh - 6, 5);
      g.fill();
      // Worn speckle.
      for (let k = 0; k < 18; k++) {
        g.fillStyle = `rgba(${hash(i + k) > 0.5 ? "255,255,255" : "0,0,0"},0.06)`;
        g.fillRect(sx + hash(i * 3 + k) * sw, sy + hash(i * 5 + k) * sh, 3, 2);
      }
      // A crack now and then.
      if (hash(i * 9.1 + variant) > 0.6) {
        g.strokeStyle = "rgba(20,14,24,0.55)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(sx + sw * 0.2, sy + sh * hash(i));
        g.lineTo(sx + sw * 0.5, sy + sh * 0.5);
        g.lineTo(sx + sw * 0.8, sy + sh * hash(i * 2));
        g.stroke();
      }
    });
    // Moss in the joints.
    for (let k = 0; k < 70; k++) {
      const mx = hash(k * 4.1 + variant) * 256, my = hash(k * 6.7 + variant) * 256, mr = 3 + hash(k) * 7;
      const m = g.createRadialGradient(mx, my, 0, mx, my, mr);
      m.addColorStop(0, "rgba(78,112,56,0.75)");
      m.addColorStop(1, "rgba(78,112,56,0)");
      g.fillStyle = m;
      g.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    }
    // Lotus petals blown onto the path.
    for (let k = 0; k < 7; k++) {
      g.fillStyle = hash(k * 3 + variant) > 0.5 ? "rgba(226,140,226,0.8)" : "rgba(250,190,240,0.7)";
      g.beginPath();
      g.ellipse(hash(k * 7.7 + variant) * 256, hash(k * 9.3 + variant) * 256, 6, 3, hash(k) * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Island turf: dark grass, clover, wildflowers. */
function turf() {
  return texture("turf", 256, 256, g => {
    g.fillStyle = "#2c3f26";
    g.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 900; k++) {
      const x = hash(k * 1.3) * 256, y = hash(k * 2.9) * 256;
      const tone = hash(k * 4.7);
      g.strokeStyle = tone > 0.6 ? "rgba(110,150,80,0.55)" : tone > 0.3 ? "rgba(60,96,48,0.6)" : "rgba(30,50,26,0.6)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (hash(k) - 0.5) * 5, y - 4 - hash(k * 3) * 6);
      g.stroke();
    }
    for (let k = 0; k < 26; k++) {
      g.fillStyle = ["#e9a6f0", "#f3e7b8", "#b48cff"][k % 3];
      g.beginPath();
      g.arc(hash(k * 5.5) * 256, hash(k * 8.1) * 256, 2.2, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Ashlar blocks for a wall face, mossy along the top, ivy trailing down. */
function wallFace(variant: number) {
  return texture(`face${variant}`, 256, 160, g => {
    g.fillStyle = "#4a4352";
    g.fillRect(0, 0, 256, 160);
    const rowH = [46, 58, 56];
    let y = 0;
    rowH.forEach((rh, r) => {
      let x = -((r * 37 + variant * 23) % 60);
      let k = 0;
      while (x < 256) {
        const bw = 70 + Math.floor(hash(variant * 11 + r * 7 + k * 3.3) * 50);
        const tone = 118 + Math.floor(hash(variant + r * 5 + k * 9.1) * 30);
        const bg = g.createLinearGradient(0, y, 0, y + rh);
        bg.addColorStop(0, `rgb(${tone + 10},${tone + 4},${tone + 16})`);
        bg.addColorStop(1, `rgb(${tone - 22},${tone - 26},${tone - 12})`);
        g.fillStyle = bg;
        g.beginPath();
        g.roundRect(x + 2, y + 2, bw - 4, rh - 4, 4);
        g.fill();
        g.fillStyle = "rgba(255,255,255,0.08)";
        g.fillRect(x + 4, y + 3, bw - 8, 2);
        x += bw;
        k++;
      }
      y += rh;
    });
    // Moss creeping down from the top.
    mossClumps(g, 256, 26, variant * 5.3 + 2, 6, 16);
    // Ivy strands with leaves.
    for (let k = 0; k < 4 + variant; k++) {
      const sx = 20 + hash(k * 9.9 + variant * 3) * 216;
      const len = 50 + hash(k * 4.4 + variant) * 100;
      g.strokeStyle = "rgba(40,70,30,0.9)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(sx, 0);
      for (let t = 0; t <= len; t += 8) g.lineTo(sx + Math.sin(t / 14 + k) * 6, t);
      g.stroke();
      for (let t = 6; t <= len; t += 9) {
        const lx = sx + Math.sin(t / 14 + k) * 6;
        g.fillStyle = hash(t + k) > 0.5 ? "#4f8a3a" : "#3c6e2e";
        g.beginPath();
        g.ellipse(lx + (t % 18 ? 5 : -5), t, 5, 3, t % 18 ? 0.6 : -0.6, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

/** Clumps of moss: many small fronds around a few centres, never round blobs. */
function mossClumps(g: CanvasRenderingContext2D, w: number, h: number, seed: number, clumps: number, spread: number) {
  for (let k = 0; k < clumps; k++) {
    const cx = hash(seed + k * 2.1) * w, cy = hash(seed + k * 3.7) * h;
    const n = 70 + Math.floor(hash(seed + k) * 60);
    for (let i = 0; i < n; i++) {
      // Two uniform draws make a soft, centre-heavy scatter.
      const r = (hash(seed + k * 31 + i * 1.7) + hash(seed + k * 17 + i * 2.3)) * 0.5 * spread;
      const a = hash(seed + k * 7 + i * 3.1) * Math.PI * 2;
      const x = cx + Math.cos(a) * r * (1 + hash(i) * 0.6), y = cy + Math.sin(a) * r * 0.8;
      const tone = hash(seed + i * 5.9 + k);
      g.fillStyle = tone > 0.75 ? "rgba(132,170,86,0.9)" : tone > 0.4 ? "rgba(84,122,56,0.85)" : "rgba(52,82,40,0.85)";
      const s2 = 1.2 + hash(i * 9.3 + k) * 2.6;
      g.fillRect(x, y, s2, s2 * 0.8);
    }
  }
}

/** The wall's cap: worn stone, speckled, with moss and the odd flower. */
function wallTop(variant: number) {
  return texture(`top${variant}`, 128, 128, g => {
    g.fillStyle = "#726a7c";
    g.fillRect(0, 0, 128, 128);
    for (let k = 0; k < 500; k++) {
      g.fillStyle = hash(k * 1.3 + variant) > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.07)";
      g.fillRect(hash(k * 2.7 + variant) * 128, hash(k * 4.1 + variant) * 128, 2, 2);
    }
    mossClumps(g, 128, 128, variant * 13.7, 3 + variant, 26);
    for (let k = 0; k < 6; k++) {
      g.fillStyle = k % 2 ? "rgba(240,230,250,0.9)" : "rgba(230,160,240,0.9)";
      g.fillRect(hash(k * 7 + variant) * 128, hash(k * 11 + variant) * 128, 2, 2);
    }
  });
}

/** Seaward cliffs: layered pale rock with dark seams and green ledges. */
function cliffFace() {
  return texture("cliff", 512, 256, g => {
    const base = g.createLinearGradient(0, 0, 0, 256);
    base.addColorStop(0, "#8f8a92");
    base.addColorStop(0.5, "#5f5966");
    base.addColorStop(1, "#2a2731");
    g.fillStyle = base;
    g.fillRect(0, 0, 512, 256);
    for (let k = 0; k < 140; k++) {
      const x = hash(k * 1.9) * 512, y = hash(k * 3.1) * 256, w = 20 + hash(k * 4.3) * 70, h = 8 + hash(k * 5.7) * 30;
      g.fillStyle = `rgba(${hash(k) > 0.5 ? "190,180,200" : "20,16,26"},${0.08 + hash(k * 2) * 0.12})`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + w, y + h * 0.3);
      g.lineTo(x + w * 0.8, y + h);
      g.lineTo(x - w * 0.1, y + h * 0.8);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = "rgba(10,8,14,0.4)";
    g.lineWidth = 2;
    for (let k = 0; k < 40; k++) {
      const x = hash(k * 7.3) * 512;
      g.beginPath();
      g.moveTo(x, hash(k) * 60);
      g.lineTo(x + (hash(k * 2) - 0.5) * 30, 120 + hash(k * 3) * 130);
      g.stroke();
    }
    // Grass lip at the top.
    const lip = g.createLinearGradient(0, 0, 0, 26);
    lip.addColorStop(0, "rgba(64,100,48,1)");
    lip.addColorStop(1, "rgba(64,100,48,0)");
    g.fillStyle = lip;
    g.fillRect(0, 0, 512, 26);
  });
}

/** Map an image's unit square onto the parallelogram o, o+u, o+v. */
function quad(c: CanvasRenderingContext2D, img: HTMLCanvasElement, o: P, u: P, v: P, alpha = 1) {
  c.save();
  c.globalAlpha *= alpha;
  c.transform(u.x / img.width, u.y / img.width, v.x / img.height, v.y / img.height, o.x, o.y);
  c.drawImage(img, 0, 0);
  c.restore();
}

/** Clip to a polygon, run `paint`, restore. */
function clipped(c: CanvasRenderingContext2D, pts: P[], paint: () => void) {
  c.save();
  c.beginPath();
  pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  c.closePath();
  c.clip();
  paint();
  c.restore();
}

// ---------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------

type Drawable = { key: number; draw: () => void };

export class LotusIsoRenderer {
  private view: IsoView | null = null;
  private ground: HTMLCanvasElement | null = null;
  private groundKey = "";
  private blocks = new Map<string, { canvas: HTMLCanvasElement; pad: number }>();
  private blockTw = 0;
  private light: HTMLCanvasElement | null = null;
  private torches: { x: number; y: number }[] = [];

  /** The projection used for the last frame (for placing DOM over the canvas or particles). */
  get projection() {
    return this.view;
  }

  render(c: CanvasRenderingContext2D, w: number, h: number, t: number, still: boolean, fx: number, scene: IsoScene, sprites: IsoSprites, scale: number) {
    const maze = scene.maze;
    const cols = maze[0].length, rows = maze.length;
    const key = `${maze.join("")}|${Math.round(w)}x${Math.round(h)}|${scale.toFixed(2)}`;
    if (key !== this.groundKey) {
      this.view = new IsoView(cols, rows, w, h, h * 0.1, h * 0.01);
      this.groundKey = key;
      this.ground = this.paintGround(maze, w, h, scale);
      this.torches = this.placeTorches(maze);
    }
    const v = this.view!;
    if (Math.abs(this.blockTw - v.tw) > 0.5) {
      this.blocks.clear();
      this.blockTw = v.tw;
    }

    // 1. The sea.
    this.drawSea(c, w, h, t, still, fx, v);
    // 2. Ground.
    if (this.ground) c.drawImage(this.ground, 0, 0, w, h);
    // 3. Ground effects.
    this.drawPools(c, maze, t, still, v, sprites);
    this.drawRoute(c, scene.route, t, v);
    for (const a of scene.actors) this.drawTrail(c, a, v);
    for (const a of scene.actors) this.shadow(c, a.x, a.y, 0.34, v);
    for (const s of scene.sailors) this.shadow(c, s.x, s.y, 0.3, v);

    // 4. Everything standing, sorted by depth.
    const list: Drawable[] = [];
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        if (!isWall(maze, x, y) || isPool(maze, x, y)) continue;
        list.push({ key: x + y, draw: () => this.drawBlock(c, maze, x, y, v) });
      }
    for (const tch of this.torches) list.push({ key: tch.x + tch.y + 0.2, draw: () => this.drawBrazier(c, tch.x, tch.y, t, still, v, sprites) });
    const shipAt = this.shipBerth(scene.ship, cols, rows);
    list.push({ key: shipAt.x + shipAt.y, draw: () => this.drawShip(c, shipAt, scene, t, still, v, sprites) });
    for (const m of scene.pickups) list.push({ key: m.x + m.y + 0.45, draw: () => this.drawMoly(c, m, t, still, v, sprites) });
    for (const r of scene.relics) list.push({ key: r.x + r.y + 0.45, draw: () => this.drawRelic(c, r, t, still, v) });
    for (const s of scene.sailors) list.push({ key: s.x + s.y + 0.5, draw: () => this.drawSailor(c, s, t, still, v, sprites) });
    for (const a of scene.actors) list.push({ key: Math.floor(a.x + a.y + 1e-6) + 0.5 + (a.kind === "hero" ? 0.01 : 0), draw: () => this.drawActor(c, a, t, still, v, sprites) });
    list.sort((a, b) => a.key - b.key);
    for (const d of list) d.draw();

    // 5. Night, broken by local light.
    this.drawLighting(c, w, h, t, still, scene, v);

    // 6. Mist and silhouettes.
    if (fx > 0) this.drawMist(c, maze, t, still, fx, v);
    for (const a of scene.actors) if (this.hidden(maze, a)) this.drawXray(c, a, v, sprites);
  }

  // --- Static ground --------------------------------------------------------

  private paintGround(maze: string[], w: number, h: number, scale: number) {
    const v = this.view!;
    const k = Math.min(1.5, Math.max(1, scale));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const c = canvas.getContext("2d")!;
    c.scale(k, k);
    const cols = maze[0].length, rows = maze.length;
    const x0 = -0.5 - M, x1 = cols - 0.5 + M, y0 = -0.5 - M, y1 = rows - 0.5 + M;
    const top = v.p(x0, y0), right = v.p(x1, y0), bottom = v.p(x1, y1), left = v.p(x0, y1);
    const drop = CLIFF * v.tw;
    // Cliff faces on the two seaward sides (south-west and south-east).
    const cliff = cliffFace();
    quad(c, cliff, left, { x: bottom.x - left.x, y: bottom.y - left.y }, { x: 0, y: drop });
    quad(c, cliff, bottom, { x: right.x - bottom.x, y: right.y - bottom.y }, { x: 0, y: drop });
    // Shade the south-east face: the moon is in the north-west.
    c.fillStyle = "rgba(10,8,24,0.35)";
    c.beginPath();
    c.moveTo(bottom.x, bottom.y);
    c.lineTo(right.x, right.y);
    c.lineTo(right.x, right.y + drop);
    c.lineTo(bottom.x, bottom.y + drop);
    c.closePath();
    c.fill();
    // A ragged lower edge where the rock meets the surf.
    c.fillStyle = "rgba(200,220,240,0.35)";
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      const a = { x: lerp(left.x, bottom.x, u), y: lerp(left.y, bottom.y, u) + drop };
      const b = { x: lerp(bottom.x, right.x, u), y: lerp(bottom.y, right.y, u) + drop };
      for (const q of [a, b]) {
        c.beginPath();
        c.ellipse(q.x, q.y - 2, 14 + hash(i) * 10, 3, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    // Turf over the whole plateau.
    clipped(c, [top, right, bottom, left], () => {
      const grass = turf();
      for (let y = Math.floor(y0); y <= Math.ceil(y1); y++)
        for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
          const o = v.p(x - 0.5, y - 0.5);
          quad(c, grass, o, { x: v.tw / 2, y: v.th / 2 }, { x: -v.tw / 2, y: v.th / 2 });
        }
    });
    // Grass lip highlight along the back edges.
    c.strokeStyle = "rgba(150,190,120,0.35)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(left.x, left.y);
    c.lineTo(top.x, top.y);
    c.lineTo(right.x, right.y);
    c.stroke();
    // The maze's paved floor (under walls too, so wall bases sit on stone).
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const o = v.p(x - 0.5, y - 0.5);
        quad(c, flagstones(Math.floor(hash(x * 3.1 + y * 7.7) * 3)), o, { x: v.tw / 2, y: v.th / 2 }, { x: -v.tw / 2, y: v.th / 2 });
      }
    // Paving edge: a darker border where the maze meets the turf.
    const g0 = v.p(-0.5, -0.5), g1 = v.p(cols - 0.5, -0.5), g2 = v.p(cols - 0.5, rows - 0.5), g3 = v.p(-0.5, rows - 0.5);
    c.strokeStyle = "rgba(20,16,26,0.5)";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(g0.x, g0.y);
    c.lineTo(g1.x, g1.y);
    c.lineTo(g2.x, g2.y);
    c.lineTo(g3.x, g3.y);
    c.closePath();
    c.stroke();
    // Cypresses, columns and urns on the turf, as ground-baked props behind the maze.
    for (let i = 0; i < 18; i++) {
      const side = i % 4;
      const u = hash(i * 5.3);
      const gx = side === 0 ? lerp(x0 + 0.6, x1 - 0.6, u) : side === 1 ? x0 + 0.55 : side === 2 ? lerp(x0 + 0.6, x1 - 0.6, u) : x1 - 0.55;
      const gy = side === 0 ? y0 + 0.55 : side === 1 ? lerp(y0 + 0.6, y1 - 0.6, u) : y1 - 0.55;
      if (side >= 2) continue; // the front margins stay clear for readability
      const q = v.p(gx, gy);
      const tall = v.tw * (0.9 + hash(i) * 0.6);
      c.fillStyle = "rgba(0,0,0,0.3)";
      c.beginPath();
      c.ellipse(q.x + 6, q.y, v.tw * 0.18, v.tw * 0.07, 0, 0, Math.PI * 2);
      c.fill();
      const cg = c.createLinearGradient(q.x - v.tw * 0.12, 0, q.x + v.tw * 0.12, 0);
      cg.addColorStop(0, "#2f4f2c");
      cg.addColorStop(1, "#14241a");
      c.fillStyle = cg;
      c.beginPath();
      c.moveTo(q.x, q.y - tall);
      c.quadraticCurveTo(q.x + v.tw * 0.16, q.y - tall * 0.5, q.x + v.tw * 0.08, q.y);
      c.lineTo(q.x - v.tw * 0.08, q.y);
      c.quadraticCurveTo(q.x - v.tw * 0.16, q.y - tall * 0.5, q.x, q.y - tall);
      c.fill();
    }
    return canvas;
  }

  private placeTorches(maze: string[]) {
    const cols = maze[0].length, rows = maze.length;
    const spots: { x: number; y: number }[] = [
      { x: 0, y: 0 },
      { x: cols - 1, y: 0 },
      { x: 0, y: rows - 1 },
      { x: cols - 1, y: rows - 1 },
    ];
    // Along the border, every few tiles; inside, on wall junctions now and then.
    for (let x = 5; x < cols - 3; x += 5) spots.push({ x, y: 0 }, { x, y: rows - 1 });
    for (let y = 5; y < rows - 3; y += 6) spots.push({ x: 0, y }, { x: cols - 1, y });
    for (let y = 2; y < rows - 2; y += 2)
      for (let x = 2; x < cols - 2; x += 2)
        if (isWall(maze, x, y) && !isPool(maze, x, y) && hash(x * 13.1 + y * 5.7) > 0.9) spots.push({ x, y });
    return spots.filter(s => isWall(maze, s.x, s.y) && !isPool(maze, s.x, s.y));
  }

  // --- Sea --------------------------------------------------------------------

  private drawSea(c: CanvasRenderingContext2D, w: number, h: number, t: number, still: boolean, fx: number, v: IsoView) {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#0b1430");
    g.addColorStop(0.45, "#122452");
    g.addColorStop(1, "#071029");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    // The moon, high in the north-west, and its path on the water.
    const moon = { x: w * 0.12, y: h * 0.1 };
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.5;
    c.drawImage(glowSprite("#9fbfff"), moon.x - 220, moon.y - 220, 440, 440);
    c.globalAlpha = 0.9;
    c.drawImage(glowSprite("#eef4ff"), moon.x - 34, moon.y - 34, 68, 68);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    // Swell: short crests drifting, finer toward the horizon.
    const n = Math.round(160 * Math.max(0.3, fx));
    for (let i = 0; i < n; i++) {
      const k = hash(i * 3.3);
      const y = h * (0.05 + k * 0.95);
      const len = 6 + k * 30;
      const x = ((hash(i * 7.1) * (w + 200) + (still ? 0 : t * (0.006 + k * 0.012))) % (w + 200)) - 100;
      const nearMoon = Math.max(0, 1 - Math.abs(x - moon.x - (y - moon.y) * 0.35) / (w * 0.25));
      c.globalAlpha = (0.08 + 0.12 * Math.sin(t / 700 + i)) * (0.6 + k) + nearMoon * 0.25;
      c.strokeStyle = nearMoon > 0.3 ? "#dfe8ff" : "#7c9ad8";
      c.lineWidth = 1 + k * 1.4;
      c.beginPath();
      c.moveTo(x - len, y);
      c.quadraticCurveTo(x, y - len * 0.25, x + len, y);
      c.stroke();
    }
    c.globalAlpha = 1;
    // Surf breaking at the cliff foot.
    const cols = v.cols, rows = v.rows;
    const left = v.p(-0.5 - M, rows - 0.5 + M), bottom = v.p(cols - 0.5 + M, rows - 0.5 + M), right = v.p(cols - 0.5 + M, -0.5 - M);
    const drop = CLIFF * v.tw;
    c.strokeStyle = "rgba(230,240,255,0.45)";
    c.lineWidth = 3;
    for (const [a, b] of [[left, bottom], [bottom, right]] as const) {
      c.beginPath();
      for (let i = 0; i <= 30; i++) {
        const u = i / 30;
        const x = lerp(a.x, b.x, u), y = lerp(a.y, b.y, u) + drop + 6 + Math.sin(u * 20 + (still ? 0 : t / 400)) * 3;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
    }
  }

  // --- Ground effects -------------------------------------------------------------

  private drawPools(c: CanvasRenderingContext2D, maze: string[], t: number, still: boolean, v: IsoView, sprites: IsoSprites) {
    for (let y = 0; y < maze.length; y++)
      for (let x = 0; x < maze[0].length; x++) {
        if (!isPool(maze, x, y)) continue;
        const a = v.p(x - 0.42, y - 0.42), b = v.p(x + 0.42, y - 0.42), cc = v.p(x + 0.42, y + 0.42), d = v.p(x - 0.42, y + 0.42);
        // Stone kerb, then dark water.
        c.fillStyle = "#585064";
        c.beginPath();
        c.moveTo(a.x, a.y - 3);
        c.lineTo(b.x + 3, b.y);
        c.lineTo(cc.x, cc.y + 3);
        c.lineTo(d.x - 3, d.y);
        c.closePath();
        c.fill();
        const mid = v.p(x, y);
        const water = c.createRadialGradient(mid.x, mid.y, 2, mid.x, mid.y, v.tw * 0.5);
        water.addColorStop(0, "#4b2f8c");
        water.addColorStop(1, "#160f38");
        c.fillStyle = water;
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.lineTo(cc.x, cc.y);
        c.lineTo(d.x, d.y);
        c.closePath();
        c.fill();
        c.strokeStyle = "rgba(200,170,255,0.35)";
        c.lineWidth = 1;
        for (let k = 0; k < 2; k++) {
          const r = (((still ? 0.4 : t / 2400) + k * 0.5) % 1) * v.tw * 0.32;
          c.globalAlpha = 1 - r / (v.tw * 0.32);
          c.beginPath();
          c.ellipse(mid.x, mid.y, r, r * 0.5, 0, 0, Math.PI * 2);
          c.stroke();
        }
        c.globalAlpha = 1;
        if (sprites.lotus) {
          const lw = v.tw * 0.62, lh = (sprites.lotus.height / sprites.lotus.width) * lw;
          c.drawImage(sprites.lotus, mid.x - lw / 2, mid.y - lh * 0.72, lw, lh);
        }
      }
  }

  private drawRoute(c: CanvasRenderingContext2D, route: Point[], t: number, v: IsoView) {
    route.forEach((p, i) => {
      const q = v.p(p.x, p.y);
      c.globalAlpha = 0.35 + 0.35 * Math.sin(t / 250 - i * 0.6);
      c.fillStyle = "#ffd98a";
      c.beginPath();
      c.ellipse(q.x, q.y, 4, 2, 0, 0, Math.PI * 2);
      c.fill();
    });
    c.globalAlpha = 1;
  }

  private drawTrail(c: CanvasRenderingContext2D, a: IsoActor, v: IsoView) {
    if (a.trail.length < 2) return;
    const color = a.kind === "hero" ? "#ffcf5a" : "#5ff0ff";
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    c.lineJoin = "round";
    for (let i = 1; i < a.trail.length; i++) {
      const p0 = v.p(a.trail[i - 1].x, a.trail[i - 1].y), p1 = v.p(a.trail[i].x, a.trail[i].y);
      const k = i / a.trail.length;
      c.strokeStyle = color;
      c.globalAlpha = k * 0.6;
      c.lineWidth = v.tw * 0.09 * k + 1.5;
      c.beginPath();
      c.moveTo(p0.x, p0.y);
      c.lineTo(p1.x, p1.y);
      c.stroke();
    }
    c.restore();
  }

  private shadow(c: CanvasRenderingContext2D, x: number, y: number, size: number, v: IsoView) {
    const q = v.p(x, y);
    const g = c.createRadialGradient(q.x, q.y, 0, q.x, q.y, v.tw * size);
    g.addColorStop(0, "rgba(0,0,0,0.55)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.save();
    c.translate(q.x, q.y);
    c.scale(1, 0.5);
    c.translate(-q.x, -q.y);
    c.fillRect(q.x - v.tw * size, q.y - v.tw * size, v.tw * size * 2, v.tw * size * 2);
    c.restore();
  }

  // --- Standing things ---------------------------------------------------------------

  private block(maze: string[], x: number, y: number, v: IsoView) {
    const left = !isWall(maze, x, y + 1) || isPool(maze, x, y + 1) || !inGrid(maze, x, y + 1);
    const right = !isWall(maze, x + 1, y) || isPool(maze, x + 1, y) || !inGrid(maze, x + 1, y);
    const variant = Math.floor(hash(x * 5.1 + y * 9.3) * 3);
    const shrub = hash(x * 7.3 + y * 2.9) > 0.84;
    const key = `${variant}${left ? "L" : ""}${right ? "R" : ""}${shrub ? "S" : ""}`;
    let b = this.blocks.get(key);
    if (!b) {
      const tw = v.tw, th = v.th, wh = WALL * tw, pad = Math.ceil(tw * 0.1);
      const canvas = document.createElement("canvas");
      const k = 1.5;
      canvas.width = Math.ceil((tw + pad * 2) * k);
      canvas.height = Math.ceil((th + wh + pad * 2) * k);
      const c = canvas.getContext("2d")!;
      c.scale(k, k);
      // Local projection: the top face's top corner at (pad + tw/2, pad).
      const T = { x: pad + tw / 2, y: pad };
      const R = { x: T.x + tw / 2, y: T.y + th / 2 }, B = { x: T.x, y: T.y + th }, L = { x: T.x - tw / 2, y: T.y + th / 2 };
      const down = { x: 0, y: wh };
      const face = wallFace(variant);
      if (left) {
        quad(c, face, L, { x: B.x - L.x, y: B.y - L.y }, down);
        // Moonlit from the north-west: the south-west face catches a little light.
        c.fillStyle = "rgba(120,140,220,0.08)";
        c.beginPath();
        c.moveTo(L.x, L.y);
        c.lineTo(B.x, B.y);
        c.lineTo(B.x, B.y + wh);
        c.lineTo(L.x, L.y + wh);
        c.closePath();
        c.fill();
      }
      if (right) {
        quad(c, face, B, { x: R.x - B.x, y: R.y - B.y }, down);
        c.fillStyle = "rgba(8,6,20,0.42)";
        c.beginPath();
        c.moveTo(B.x, B.y);
        c.lineTo(R.x, R.y);
        c.lineTo(R.x, R.y + wh);
        c.lineTo(B.x, B.y + wh);
        c.closePath();
        c.fill();
      }
      // Ambient occlusion where the wall meets the ground.
      for (const [a, z] of [[L, B], [B, R]] as const) {
        if ((a === L && !left) || (a === B && !right)) continue;
        const g = c.createLinearGradient(0, a.y + wh - 10, 0, a.y + wh);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,0.4)");
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(a.x, a.y + wh - 12);
        c.lineTo(z.x, z.y + wh - 12);
        c.lineTo(z.x, z.y + wh);
        c.lineTo(a.x, a.y + wh);
        c.closePath();
        c.fill();
      }
      // The cap.
      quad(c, wallTop(variant), T, { x: R.x - T.x, y: R.y - T.y }, { x: L.x - T.x, y: L.y - T.y });
      // A shrub or a tuft of flowers on some caps.
      if (shrub) {
        const bx = T.x + (variant - 1) * tw * 0.12, by = T.y + th * 0.5;
        c.fillStyle = "rgba(0,0,0,0.25)";
        c.beginPath();
        c.ellipse(bx + 3, by + 2, tw * 0.2, tw * 0.07, 0, 0, Math.PI * 2);
        c.fill();
        // A ragged cluster of leafy lobes, darker at the base.
        for (let k = 0; k < 5; k++) {
          const lx = bx + (hash(k * 2.3 + variant) - 0.5) * tw * 0.26, ly = by - tw * (0.04 + hash(k * 4.1) * 0.12);
          const lr = tw * (0.07 + hash(k * 1.9 + variant) * 0.05);
          const leaf = c.createRadialGradient(lx - lr * 0.3, ly - lr * 0.4, 1, lx, ly, lr);
          leaf.addColorStop(0, "#86b35e");
          leaf.addColorStop(0.7, "#3d6a31");
          leaf.addColorStop(1, "#22391c");
          c.fillStyle = leaf;
          c.beginPath();
          c.ellipse(lx, ly, lr, lr * 0.85, 0, 0, Math.PI * 2);
          c.fill();
        }
        for (let k = 0; k < 6; k++) {
          c.fillStyle = k % 2 ? "#f0b8f4" : "#c891ff";
          c.beginPath();
          c.arc(bx + (hash(k * 3.1) - 0.5) * tw * 0.24, by - tw * 0.08 + (hash(k * 5.7) - 0.5) * tw * 0.14, 1.6, 0, Math.PI * 2);
          c.fill();
        }
      }
      // A lit lip along the cap's front edges.
      c.strokeStyle = "rgba(220,230,255,0.35)";
      c.lineWidth = 1.5;
      c.beginPath();
      if (left) {
        c.moveTo(L.x, L.y);
        c.lineTo(B.x, B.y);
      }
      if (right) {
        c.moveTo(B.x, B.y);
        c.lineTo(R.x, R.y);
      }
      c.stroke();
      b = { canvas, pad };
      this.blocks.set(key, b);
    }
    return b;
  }

  private drawBlock(c: CanvasRenderingContext2D, maze: string[], x: number, y: number, v: IsoView) {
    const b = this.block(maze, x, y, v);
    const top = v.p(x - 0.5, y - 0.5, WALL);
    c.drawImage(b.canvas, top.x - v.tw / 2 - b.pad, top.y - b.pad, b.canvas.width / 1.5, b.canvas.height / 1.5);
  }

  private drawBrazier(c: CanvasRenderingContext2D, x: number, y: number, t: number, still: boolean, v: IsoView, sprites: IsoSprites) {
    const base = v.p(x, y, WALL);
    const s = sprites.brazier;
    const h = v.tw * 0.8;
    if (s) c.drawImage(s, base.x - (h * s.width) / s.height / 2, base.y - h, (h * s.width) / s.height, h);
    const flick = still ? 1 : 0.85 + 0.15 * Math.sin(t / 70 + x * 3) * Math.sin(t / 190 + y);
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.9 * flick;
    // Centred on the flame inside the lantern's glass.
    const flame = base.y - h * (1 - SPRITE_POINTS.brazier.flame.y);
    c.drawImage(glowSprite("#ffb050"), base.x - v.tw * 0.35, flame - v.tw * 0.35, v.tw * 0.7, v.tw * 0.7);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  /** Where the ship lies: in the sea beyond the nearest edge of the island. */
  private shipBerth(ship: Point, cols: number, rows: number) {
    const dS = rows - 1 - ship.y, dE = cols - 1 - ship.x, dN = ship.y, dW = ship.x;
    const min = Math.min(dS, dE, dN, dW);
    if (min === dS) return { x: ship.x, y: rows - 0.5 + M + 1.2, side: "s" as const };
    if (min === dE) return { x: cols - 0.5 + M + 1.2, y: ship.y, side: "e" as const };
    if (min === dW) return { x: -0.5 - M - 1.6, y: ship.y, side: "w" as const };
    return { x: ship.x, y: -0.5 - M - 1.6, side: "n" as const };
  }

  private drawShip(c: CanvasRenderingContext2D, at: { x: number; y: number; side: string }, scene: IsoScene, t: number, still: boolean, v: IsoView, sprites: IsoSprites) {
    const sea = v.p(at.x, at.y, at.side === "s" || at.side === "e" ? -CLIFF : -CLIFF * 0.2);
    const bob = still ? 0 : Math.sin(t / 900) * 3;
    const s = sprites.ship;
    // Gangway glow on the ship tile: where a rescued sailor must be brought.
    const tile = v.p(scene.ship.x, scene.ship.y);
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = scene.carrying ? 0.55 + 0.25 * Math.sin(t / 200) : 0.25;
    c.drawImage(glowSprite("#ffcf6a"), tile.x - v.tw * 0.6, tile.y - v.tw * 0.3, v.tw * 1.2, v.tw * 0.6);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    c.strokeStyle = "rgba(255,207,106,0.8)";
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(tile.x, tile.y, v.tw * 0.3, v.tw * 0.15, 0, 0, Math.PI * 2);
    c.stroke();
    if (!s) return;
    const sh = v.tw * 2.1, sw = (s.width / s.height) * sh;
    // Wake and reflection under the hull.
    c.fillStyle = "rgba(200,220,255,0.25)";
    c.beginPath();
    c.ellipse(sea.x, sea.y + 4, sw * 0.45, 7, 0, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.translate(sea.x, sea.y + bob);
    c.rotate(still ? 0 : Math.sin(t / 1300) * 0.03);
    if (at.side === "s" || at.side === "w") c.scale(-1, 1);
    c.drawImage(s, -sw / 2, -sh * 0.86, sw, sh);
    c.restore();
    // The stern lantern.
    c.globalCompositeOperation = "lighter";
    c.drawImage(glowSprite("#ffb763"), sea.x - 24, sea.y - sh * 0.45 - 24, 48, 48);
    c.globalCompositeOperation = "source-over";
  }

  private drawMoly(c: CanvasRenderingContext2D, m: Point, t: number, still: boolean, v: IsoView, sprites: IsoSprites) {
    const q = v.p(m.x, m.y);
    const bob = still ? 0 : Math.sin(t / 380 + m.x) * 3;
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.7;
    c.drawImage(glowSprite("#fff0b0"), q.x - v.tw * 0.45, q.y - v.tw * 0.55 + bob, v.tw * 0.9, v.tw * 0.9);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    if (sprites.lotus) {
      const lw = v.tw * 0.55, lh = (sprites.lotus.height / sprites.lotus.width) * lw;
      c.save();
      c.filter = "hue-rotate(-75deg) saturate(1.6) brightness(1.25)";
      c.drawImage(sprites.lotus, q.x - lw / 2, q.y - lh * 0.85 + bob, lw, lh);
      c.restore();
    }
  }

  private drawRelic(c: CanvasRenderingContext2D, r: Point, t: number, still: boolean, v: IsoView) {
    const q = v.p(r.x, r.y, 0.38 + (still ? 0 : Math.sin(t / 420 + r.x) * 0.04));
    c.globalCompositeOperation = "lighter";
    c.drawImage(glowSprite("#ffd98a"), q.x - v.tw * 0.3, q.y - v.tw * 0.3, v.tw * 0.6, v.tw * 0.6);
    c.globalCompositeOperation = "source-over";
    const rr = v.tw * 0.14;
    c.strokeStyle = "#f2c56c";
    c.fillStyle = "#f2c56c";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(q.x, q.y, rr, Math.PI * 0.75, Math.PI * 2.25);
    c.stroke();
    for (let k = 0; k < 7; k++) {
      const a = Math.PI * 0.8 + (k / 6) * Math.PI * 1.4;
      c.beginPath();
      c.ellipse(q.x + Math.cos(a) * rr, q.y + Math.sin(a) * rr, rr * 0.3, rr * 0.13, a + Math.PI / 2, 0, Math.PI * 2);
      c.fill();
    }
  }

  private drawSailor(c: CanvasRenderingContext2D, s: Point, t: number, still: boolean, v: IsoView, sprites: IsoSprites) {
    const q = v.p(s.x, s.y);
    const img = sprites.sailor;
    const h = v.tw * 1.2;
    if (img) {
      const w = (img.width / img.height) * h;
      const sway = still ? 0 : Math.sin(t / 900 + s.x) * 0.03;
      c.save();
      c.translate(q.x, q.y + v.tw * 0.06);
      c.rotate(sway);
      c.drawImage(img, -w / 2, -h, w, h);
      c.restore();
    }
    // Crew marker: a bronze pin with three heads.
    const m = v.p(s.x, s.y, 1.45 + (still ? 0 : Math.sin(t / 320 + s.y) * 0.04));
    const r = v.tw * 0.17;
    c.fillStyle = "rgba(36,24,8,0.9)";
    c.strokeStyle = "#ffcf6a";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(m.x, m.y, r, 0, Math.PI * 2);
    c.moveTo(m.x - r * 0.45, m.y + r * 0.85);
    c.lineTo(m.x, m.y + r * 1.5);
    c.lineTo(m.x + r * 0.45, m.y + r * 0.85);
    c.fill();
    c.stroke();
    c.fillStyle = "#ffcf6a";
    for (const dx of [-0.42, 0, 0.42]) {
      c.beginPath();
      c.arc(m.x + dx * r, m.y - r * 0.15, r * 0.2, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(m.x + dx * r, m.y + r * 0.35, r * 0.26, r * 0.2, 0, Math.PI, 0);
      c.fill();
    }
  }

  private drawActor(c: CanvasRenderingContext2D, a: IsoActor, t: number, still: boolean, v: IsoView, sprites: IsoSprites) {
    const q = v.p(a.x, a.y);
    const img = a.moving ? sprites.run : sprites.stand;
    if (!img || a.blink) return;
    const walk = a.moving && !still;
    // A walk cycle from one painted pose: two footfalls per cycle, a lean
    // into the stride, and a squash on each landing.
    const step = walk ? Math.abs(Math.sin(a.phase)) : 0;
    const bob = step * v.tw * 0.07;
    const lean = walk ? 0.07 * a.facing + Math.sin(a.phase * 2) * 0.025 : 0;
    const squash = walk ? 1 - (1 - step) * 0.05 : 1 + (still ? 0 : Math.sin(t / 900) * 0.008);
    // Running and standing share one scale, so the figure keeps its size between them.
    const h = v.tw * 1.6 * kaelPoseScale(a.moving ? "odysseus-run" : "odysseus-stand");
    const w = (img.width / img.height) * h;
    if (a.kind === "guard") {
      // The garden's guardians: spectral, cyan, a little translucent.
      c.save();
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = 0.55;
      c.drawImage(glowSprite("#5ff0ff"), q.x - v.tw * 0.6, q.y - h * 0.9, v.tw * 1.2, h);
      c.restore();
    }
    // The follower: a sailor at Odysseus' heels.
    if (a.carrying && sprites.sailor) {
      const fh = v.tw * 1.1, fw = (sprites.sailor.width / sprites.sailor.height) * fh;
      const fq = v.p(a.x - 0.32 * a.facing, a.y + 0.32 * a.facing);
      c.drawImage(sprites.sailor, fq.x - fw / 2, fq.y - fh + v.tw * 0.05, fw, fh);
    }
    c.save();
    c.translate(q.x, q.y + v.tw * 0.04 - bob);
    c.rotate(lean);
    c.scale(a.facing < 0 ? -1 : 1, squash);
    if (a.kind === "guard") {
      c.filter = "brightness(0.55) sepia(1) hue-rotate(140deg) saturate(3)";
      c.globalAlpha = 0.85;
    }
    c.drawImage(img, -w / 2, -h, w, h);
    c.restore();
    // Odysseus' gold ring; the moly ward makes it a halo.
    if (a.kind === "hero") {
      c.strokeStyle = a.warded ? "rgba(255,245,200,0.95)" : "rgba(255,207,90,0.85)";
      c.lineWidth = a.warded ? 3 : 2;
      c.beginPath();
      c.ellipse(q.x, q.y, v.tw * 0.34, v.tw * 0.17, 0, 0, Math.PI * 2);
      c.stroke();
    }
    // Dust at each footfall.
    if (walk && step < 0.12) {
      c.fillStyle = "rgba(200,190,220,0.25)";
      c.beginPath();
      c.ellipse(q.x - a.facing * v.tw * 0.12, q.y, v.tw * 0.1, v.tw * 0.04, 0, 0, Math.PI * 2);
      c.fill();
    }
  }

  /** True when a wall in front stands over a character's tile. */
  private hidden(maze: string[], a: IsoActor) {
    const x = Math.round(a.x), y = Math.round(a.y);
    return [[1, 0], [0, 1], [1, 1]].some(([dx, dy]) => isWall(maze, x + dx, y + dy) && !isPool(maze, x + dx, y + dy));
  }

  private drawXray(c: CanvasRenderingContext2D, a: IsoActor, v: IsoView, sprites: IsoSprites) {
    const img = a.moving ? sprites.run : sprites.stand;
    if (!img || a.blink) return;
    const q = v.p(a.x, a.y);
    const h = v.tw * 1.6 * kaelPoseScale(a.moving ? "odysseus-run" : "odysseus-stand"), w = (img.width / img.height) * h;
    c.save();
    c.globalAlpha = 0.22;
    c.translate(q.x, q.y + v.tw * 0.04);
    c.scale(a.facing < 0 ? -1 : 1, 1);
    c.filter = a.kind === "hero" ? "brightness(0) invert(1) sepia(1) saturate(4) hue-rotate(-10deg)" : "brightness(0) invert(1) sepia(1) saturate(4) hue-rotate(140deg)";
    c.drawImage(img, -w / 2, -h, w, h);
    c.restore();
  }

  // --- Light ---------------------------------------------------------------------

  private drawLighting(c: CanvasRenderingContext2D, w: number, h: number, t: number, still: boolean, scene: IsoScene, v: IsoView) {
    const lw = Math.max(1, Math.round(w / 2)), lh = Math.max(1, Math.round(h / 2));
    if (!this.light || this.light.width !== lw || this.light.height !== lh) {
      this.light = document.createElement("canvas");
      this.light.width = lw;
      this.light.height = lh;
    }
    const l = this.light.getContext("2d")!;
    l.setTransform(0.5, 0, 0, 0.5, 0, 0);
    l.globalCompositeOperation = "source-over";
    // Night: deep blue, thinner toward the moon in the north-west.
    const night = l.createLinearGradient(0, 0, w, h);
    night.addColorStop(0, "rgba(10,14,40,0.28)");
    night.addColorStop(1, "rgba(6,8,26,0.52)");
    l.clearRect(0, 0, w, h);
    l.fillStyle = night;
    l.fillRect(0, 0, w, h);
    l.globalCompositeOperation = "destination-out";
    const hole = (x: number, y: number, r: number, strength: number) => {
      const g = l.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      l.fillStyle = g;
      l.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const lights: { x: number; y: number; r: number; color: string; a: number }[] = [];
    for (const tch of this.torches) {
      const flick = still ? 1 : 0.88 + 0.12 * Math.sin(t / 80 + tch.x * 3) * Math.sin(t / 210 + tch.y);
      const q = v.p(tch.x, tch.y, WALL + 0.6);
      lights.push({ x: q.x, y: q.y + v.tw * 0.5, r: v.tw * 2.6 * flick, color: "#ffa347", a: 0.9 });
    }
    for (let y = 0; y < scene.maze.length; y++)
      for (let x = 0; x < scene.maze[0].length; x++)
        if (isPool(scene.maze, x, y)) {
          const q = v.p(x, y);
          lights.push({ x: q.x, y: q.y, r: v.tw * 1.5, color: "#b56bff", a: 0.75 });
        }
    for (const a of scene.actors) {
      const q = v.p(a.x, a.y, 0.5);
      lights.push(a.kind === "hero" ? { x: q.x, y: q.y, r: v.tw * (a.warded ? 2.6 : 1.9), color: a.warded ? "#fff0b0" : "#ffd28a", a: 0.85 } : { x: q.x, y: q.y, r: v.tw * 1.3, color: "#5ff0ff", a: 0.6 });
    }
    for (const s of scene.sailors) {
      const q = v.p(s.x, s.y, 0.5);
      lights.push({ x: q.x, y: q.y, r: v.tw * 1, color: "#ffcf6a", a: 0.5 });
    }
    for (const m of scene.pickups) {
      const q = v.p(m.x, m.y, 0.3);
      lights.push({ x: q.x, y: q.y, r: v.tw * 1, color: "#fff0b0", a: 0.55 });
    }
    const ship = v.p(scene.ship.x, scene.ship.y);
    lights.push({ x: ship.x, y: ship.y, r: v.tw * 1.4, color: "#ffcf6a", a: 0.6 });
    for (const lt of lights) hole(lt.x, lt.y, lt.r, lt.a);
    c.drawImage(this.light, 0, 0, w, h);
    // Colour from each source, added over the lit ground.
    c.save();
    c.globalCompositeOperation = "lighter";
    for (const lt of lights) {
      c.globalAlpha = lt.a * 0.32;
      c.drawImage(glowSprite(lt.color), lt.x - lt.r, lt.y - lt.r * 0.6, lt.r * 2, lt.r * 1.2);
    }
    c.restore();
  }

  // --- Mist --------------------------------------------------------------------------

  private drawMist(c: CanvasRenderingContext2D, maze: string[], t: number, still: boolean, fx: number, v: IsoView) {
    const banks: P[] = [];
    for (let y = 0; y < maze.length; y++) for (let x = 0; x < maze[0].length; x++) if (isPool(maze, x, y)) banks.push({ x, y });
    const cols = maze[0].length, rows = maze.length;
    for (let i = 0; i < 6; i++) banks.push({ x: -1.2, y: (rows * (i + 0.5)) / 6 }, { x: (cols * (i + 0.5)) / 6, y: -1.2 });
    c.save();
    c.globalCompositeOperation = "lighter";
    banks.forEach((b, i) => {
      const drift = still ? 0 : t / 5000 + i;
      for (let k = 0; k < 3; k++) {
        const q = v.p(b.x + Math.sin(drift + k * 2) * 0.4, b.y + Math.cos(drift * 0.8 + k) * 0.3, 0.2 + k * 0.15);
        const r = v.tw * (0.9 + k * 0.35);
        c.globalAlpha = (0.08 + 0.04 * Math.sin(drift * 2 + k)) * fx;
        c.drawImage(glowSprite("#c8bdf0"), q.x - r, q.y - r * 0.45, r * 2, r * 0.9);
      }
    });
    c.restore();
  }
}
