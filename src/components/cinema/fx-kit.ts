// The drawing kit shared by the menus' effects canvases (ambient-fx.tsx and
// the title and chart detail layers): cached sprites, tiling noise fog, water
// caustics and lightning. Everything here is drawn once into small offscreen
// canvases; a frame only blits them, so a screen's whole atmosphere costs a
// few hundred drawImage calls.

import type { Area, FogSpec, Pt } from "../../lib/cinema/detail-layers";

/** One frame of an effects canvas, in CSS pixels of the canvas (the painting's stage box). */
export type FxFrame = {
  ctx: CanvasRenderingContext2D;
  /** The canvas itself, for layers that need to know how much of the painting is on screen. */
  el: HTMLCanvasElement;
  W: number; H: number;
  /** Pixels per 1% of the painting's width and height. */
  sx: number; sy: number;
  /** Canvas pixels per painting pixel. */
  k: number;
  /** Seconds since the canvas started, and since the last frame (clamped to 0.05). */
  t: number; dt: number;
};
/** Extra layers an effects canvas draws behind (`back`) and in front of (`front`) its particles. */
export type FxDetail = { back?(f: FxFrame): void; front?(f: FxFrame): void; dispose?(): void };
export type FxDetailFactory = (opts: { density: number }) => FxDetail;

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
export function lighten(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16), mix = (c: number) => Math.round(c + (255 - c) * k);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}
const rgbOf = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

const sprites = new Map<string, HTMLCanvasElement>();
export function sprite(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  let s = sprites.get(key);
  if (!s) {
    s = document.createElement("canvas");
    s.width = w; s.height = h;
    draw(s.getContext("2d")!);
    sprites.set(key, s);
  }
  return s;
}

export const glowSprite = (color: string) => sprite(`glow${color}`, 64, 64, c => {
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, rgba(color, 1)); g.addColorStop(0.3, rgba(color, 0.5)); g.addColorStop(1, rgba(color, 0));
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
});
export const petalSprite = (color: string) => sprite(`petal${color}`, 48, 26, c => {
  c.translate(24, 13);
  const g = c.createRadialGradient(-7, -3, 1, 0, 0, 24);
  g.addColorStop(0, lighten(color, 0.55)); g.addColorStop(1, color);
  c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, 22, 11, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = rgba("#ffffff", 0.3); c.lineWidth = 1.2; c.beginPath(); c.moveTo(-16, 0); c.quadraticCurveTo(0, -2, 16, 0); c.stroke();
});
export const streakSprite = (color: string) => sprite(`streak${color}`, 256, 8, c => {
  const g = c.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, rgba(color, 0)); g.addColorStop(0.55, rgba(color, 0.9)); g.addColorStop(1, rgba(color, 0));
  c.fillStyle = g;
  c.globalAlpha = 0.35; c.fillRect(0, 1, 256, 6);
  c.globalAlpha = 1; c.fillRect(0, 3, 256, 2);
});
export const ringSprite = (color: string) => sprite(`ring${color}`, 32, 32, c => {
  c.strokeStyle = rgba(color, 0.85); c.lineWidth = 1.6; c.beginPath(); c.arc(16, 16, 13, 0, Math.PI * 2); c.stroke();
  c.fillStyle = rgba("#ffffff", 0.7); c.beginPath(); c.arc(11, 11, 2.4, 0, Math.PI * 2); c.fill();
});
/** A glint on water: bright in the middle, tapering to both ends. */
export const glintSprite = (color: string) => sprite(`glint${color}`, 64, 8, c => {
  const g = c.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, rgba(color, 0)); g.addColorStop(0.5, rgba(color, 1)); g.addColorStop(1, rgba(color, 0));
  c.fillStyle = g; c.beginPath(); c.ellipse(32, 4, 32, 3.2, 0, 0, Math.PI * 2); c.fill();
});
/** An out-of-focus disc for the nearest specks: soft body, a faint brighter rim. */
export const bokehSprite = (color: string) => sprite(`bokeh${color}`, 96, 96, c => {
  const g = c.createRadialGradient(48, 48, 0, 48, 48, 46);
  g.addColorStop(0, rgba(color, 0.55)); g.addColorStop(0.78, rgba(color, 0.7)); g.addColorStop(0.9, rgba(color, 0.95)); g.addColorStop(1, rgba(color, 0));
  c.fillStyle = g; c.beginPath(); c.arc(48, 48, 46, 0, Math.PI * 2); c.fill();
});
/** A lighthouse beam pointing right from its origin at the left middle: a narrow cone that fades with distance. */
export const beamSprite = (color: string) => sprite(`beam${color}`, 512, 64, c => {
  const img = c.createImageData(512, 64), [r, g, b] = rgbOf(color);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 512; x++) {
    const u = x / 511, half = 0.06 + 0.94 * u, v = Math.abs(y - 31.5) / 32 / half;
    const a = v >= 1 ? 0 : (1 - v * v) ** 2 * (1 - u) ** 0.85 * Math.min(1, u * 30);
    const i = (y * 512 + x) * 4;
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = Math.round(a * 255);
  }
  c.putImageData(img, 0, 0);
});

// Tiling value noise, for fog and caustics.
function hash(ix: number, iy: number, seed: number) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x: number, y: number, px: number, py: number, seed: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const w = (i: number, p: number) => ((i % p) + p) % p;
  const a = hash(w(x0, px), w(y0, py), seed), b = hash(w(x0 + 1, px), w(y0, py), seed);
  const c = hash(w(x0, px), w(y0 + 1, py), seed), d = hash(w(x0 + 1, px), w(y0 + 1, py), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** A copy of a white sprite in another colour. */
const tinted = (key: string, base: HTMLCanvasElement, color: string) => sprite(`${key}${color}`, base.width, base.height, c => {
  c.drawImage(base, 0, 0);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = color; c.fillRect(0, 0, base.width, base.height);
});

/** A 2:1 tile of soft fog wisps, tiling left to right; three variants, each in any colour. */
export const fogTile = (color: string, seed: number) => {
  const variant = seed % 3;
  const base = sprite(`fog-${variant}`, 192, 96, c => {
    const img = c.createImageData(192, 96);
    for (let y = 0; y < 96; y++) for (let x = 0; x < 192; x++) {
      let n = 0, amp = 0.5, total = 0;
      for (let o = 0; o < 4; o++) {
        const cells = 4 << o;
        n += amp * valueNoise((x / 192) * cells, (y / 96) * (cells / 2), cells, cells / 2, variant * 31 + o * 17);
        total += amp; amp *= 0.5;
      }
      n /= total;
      const s = Math.min(1, Math.max(0, (n - 0.36) / 0.42));
      const i = (y * 192 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(s * s * (3 - 2 * s) * 255);
    }
    c.putImageData(img, 0, 0);
  });
  return tinted(`fog-${variant}`, base, color);
};

/** A square tile of water caustics (the bright web light makes through ripples), tiling both ways, in any colour. */
export const causticTile = (color: string) => {
  const base = sprite("caustic", 96, 96, c => {
    const img = c.createImageData(96, 96), pts: Pt[] = [];
    for (let i = 0; i < 11; i++) pts.push([hash(i * 2, 7, 91), hash(i * 2 + 1, 7, 91)]);
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
      const u = x / 96, v = y / 96;
      let f1 = 9, f2 = 9;
      for (const [px, py] of pts) for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const d = Math.hypot(px + ox - u, py + oy - v);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
      const e = Math.max(0, 1 - (f2 - f1) / 0.07);
      const i = (y * 96 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(e * e * e * 255);
    }
    c.putImageData(img, 0, 0);
  });
  return tinted("caustic", base, color);
};

/** A mask the size of an offscreen layer: horizontal opacity stops times a feather at the top and bottom (and a soft ellipse when asked). */
function maskCanvas(w: number, h: number, fade: readonly Pt[] | null, feather: number, ellipse = false) {
  const m = document.createElement("canvas");
  m.width = w; m.height = h;
  const c = m.getContext("2d")!;
  if (ellipse) {
    c.setTransform(1, 0, 0, h / w, 0, 0);
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, "#000"); g.addColorStop(0.55, "#000"); g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g; c.fillRect(0, 0, w, w);
    return m;
  }
  const gx = c.createLinearGradient(0, 0, w, 0);
  for (const [p, a] of fade ?? [[0, 1], [1, 1]]) gx.addColorStop(p, `rgba(0,0,0,${a})`);
  c.fillStyle = gx; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = "destination-in";
  const gy = c.createLinearGradient(0, 0, 0, h);
  gy.addColorStop(0, "rgba(0,0,0,0)"); gy.addColorStop(feather, "#000"); gy.addColorStop(1 - feather, "#000"); gy.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = gy; c.fillRect(0, 0, w, h);
  return m;
}

/**
 * A fog bank: two sheets of the noise tile drifting at different speeds in a
 * small offscreen canvas, masked to the bank's shape and stretched over its
 * area. Fog is soft, so the low resolution never shows.
 */
export class FogBank {
  private off: HTMLCanvasElement;
  private c: CanvasRenderingContext2D;
  private mask: HTMLCanvasElement;
  private tile: HTMLCanvasElement;
  constructor(readonly spec: FogSpec, aspect: number) {
    const [x0, y0, x1, y1] = spec.area, ow = 256;
    const oh = Math.max(24, Math.min(256, Math.round((ow * (y1 - y0)) / ((x1 - x0) * aspect))));
    this.off = document.createElement("canvas");
    this.off.width = ow; this.off.height = oh;
    this.c = this.off.getContext("2d")!;
    this.mask = maskCanvas(ow, oh, spec.fade, 0.32);
    this.tile = fogTile(spec.color, spec.seed);
  }
  /** Draws the bank, shifted by (ox, oy) canvas pixels for parallax. */
  draw(f: FxFrame, ox = 0, oy = 0, alpha = 1) {
    const { spec, off, c } = this, ow = off.width, oh = off.height, [x0, y0, x1, y1] = spec.area;
    const areaW = (x1 - x0) * f.sx;
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, ow, oh);
    // Speed is in % of the painting's width per second; the offscreen spans the area.
    const pxPerSec = (spec.speed * f.sx * ow) / areaW;
    const sheets = [[spec.scale, 1, 0.9], [spec.scale * 1.45, 1.55, 0.6]] as const;
    for (const [scale, speed, a] of sheets) {
      const th = oh * scale, tw = th * 2, y = (oh - th) / 2 + Math.sin(f.t * 0.07 + scale) * oh * 0.06;
      const shift = (((f.t * pxPerSec * speed) % tw) + tw) % tw;
      c.globalAlpha = a;
      for (let x = shift - tw; x < ow; x += tw) c.drawImage(this.tile, x, y, tw, th);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "destination-in";
    c.drawImage(this.mask, 0, 0);
    f.ctx.globalCompositeOperation = "source-over";
    f.ctx.globalAlpha = spec.alpha * alpha;
    f.ctx.drawImage(off, x0 * f.sx + ox, y0 * f.sy + oy, areaW, (y1 - y0) * f.sy);
  }
}

/** Light dancing in shallow water: two sheets of the caustic tile sliding past each other inside a soft ellipse, added to the painting. */
export class Caustics {
  private off: HTMLCanvasElement;
  private c: CanvasRenderingContext2D;
  private mask: HTMLCanvasElement;
  private tile: HTMLCanvasElement;
  constructor(readonly spec: { x: number; y: number; rx: number; ry: number; color: string; alpha: number }, aspect: number) {
    const ow = 192, oh = Math.max(24, Math.round((ow * spec.ry) / (spec.rx * aspect)));
    this.off = document.createElement("canvas");
    this.off.width = ow; this.off.height = oh;
    this.c = this.off.getContext("2d")!;
    this.mask = maskCanvas(ow, oh, null, 0, true);
    this.tile = causticTile(spec.color);
  }
  draw(f: FxFrame) {
    const { spec, off, c } = this, ow = off.width, oh = off.height;
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, ow, oh);
    // Two sheets at different scales sliding apart, so the web never reads as a repeating tile. The sea
    // plane is flat, so the pattern is squashed like the water it lies on.
    const sheets = [[30, f.t * 2.6, f.t * 1.1, 0.7], [21, -f.t * 2, f.t * 1.8 + 7, 0.55]] as const;
    c.globalCompositeOperation = "lighter";
    for (const [ts, dx, dy, a] of sheets) {
      const sh = ts * 0.42, ox = ((dx % ts) + ts) % ts, oy = ((dy % sh) + sh) % sh;
      c.globalAlpha = a;
      for (let x = ox - ts; x < ow; x += ts) for (let y = oy - sh; y < oh; y += sh) c.drawImage(this.tile, x, y, ts, sh);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "destination-in";
    c.drawImage(this.mask, 0, 0);
    const pulse = 0.85 + 0.15 * Math.sin(f.t * 0.9 + spec.x);
    f.ctx.globalCompositeOperation = "lighter";
    f.ctx.globalAlpha = spec.alpha * pulse;
    f.ctx.drawImage(off, (spec.x - spec.rx) * f.sx, (spec.y - spec.ry) * f.sy, spec.rx * 2 * f.sx, spec.ry * 2 * f.sy);
  }
}

/** A forked lightning bolt from (x0, y0) to (x1, y1), as polylines in the same units: the trunk first, then a branch or two. */
export function boltPaths(x0: number, y0: number, x1: number, y1: number): Pt[][] {
  const split = (a: Pt, b: Pt, rough: number, depth: number): Pt[] => {
    if (depth === 0) return [a, b];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / (len || 1), ny = (b[0] - a[0]) / (len || 1);
    const off = (Math.random() - 0.5) * len * rough;
    const m: Pt = [(a[0] + b[0]) / 2 + nx * off, (a[1] + b[1]) / 2 + ny * off];
    return [...split(a, m, rough, depth - 1).slice(0, -1), ...split(m, b, rough, depth - 1)];
  };
  const trunk = split([x0, y0], [x1, y1], 0.45, 5);
  const paths = [trunk];
  for (let i = 0; i < 2; i++) {
    if (i && Math.random() < 0.5) break;
    const from = trunk[Math.floor(rand(0.25, 0.6) * trunk.length)], len = Math.hypot(x1 - x0, y1 - y0) * rand(0.2, 0.38);
    const ang = Math.atan2(y1 - y0, x1 - x0) + (Math.random() < 0.5 ? -1 : 1) * rand(0.4, 0.9);
    paths.push(split(from, [from[0] + Math.cos(ang) * len, from[1] + Math.sin(ang) * len], 0.5, 3));
  }
  return paths;
}

/** The brightness of a flash `f` seconds after it struck: a strike, a dip and a second, weaker strike (two flashes, well under three a second). */
export function flashEnvelope(f: number) {
  if (f < 0) return 0;
  if (f < 0.06) return f / 0.06;
  if (f < 0.15) return 1 - ((f - 0.06) / 0.09) * 0.75;
  if (f < 0.22) return 0.25 + ((f - 0.15) / 0.07) * 0.5;
  return Math.max(0, 0.75 * (1 - (f - 0.22) / 0.5));
}

/** Whether the screen has a dialog over it (its backdrop then holds still). */
export const dialogOpen = () => document.querySelector(".gl-scrim") !== null;

/** Random point in an area. */
export const inArea = (a: Area): Pt => [rand(a[0], a[2]), rand(a[1], a[3])];
