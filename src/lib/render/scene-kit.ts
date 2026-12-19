// The shared 2D scene kit for the painted trials.
//
// Each trial scene is one canvas drawn every animation frame from the newest
// engine state, which it reads out of a ref: React never re-renders per frame.
// The logical space is 900 units tall and as wide as the canvas's aspect, so a
// 16:9 frame is 1600 x 900 and a portrait phone is narrower; scenes lay out
// from `w` and `h` rather than assuming a width.
//
// Everything decorative here scales with the quality budget: particle counts,
// the pixel-ratio cap, and whether glow is drawn at all.

import { useEffect, useRef, useState, type RefObject } from "react";

export const SCENE_H = 900;

export type SceneQuality = "cinematic" | "balanced" | "lite";

export type SceneFrame = {
  c: CanvasRenderingContext2D;
  /** Logical width (depends on aspect) and height (always 900). */
  w: number;
  h: number;
  /** Decorative clock in ms; frozen while still or paused. */
  t: number;
  /** Seconds since the last frame, bounded; 0 while paused or still. */
  dt: number;
  still: boolean;
  /** 0 (none) to 1 (full): particles and glow. */
  fx: number;
  quality: SceneQuality;
  /** Device pixels per logical unit, for crisp hairlines. */
  scale: number;
};

export type SceneOptions = {
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
};

const DPR_CAP: Record<SceneQuality, number> = { cinematic: 1.75, balanced: 1.25, lite: 1 };

/**
 * Runs a scene's draw function every frame. The loop stops entirely while the
 * round is paused (one last frame is kept on screen), resizes with its
 * element, and is cancelled on unmount.
 */
export function useSceneLoop(
  canvas: RefObject<HTMLCanvasElement | null>,
  options: SceneOptions,
  draw: (frame: SceneFrame) => void,
  onFirstFrame?: () => void,
  /** A transparent canvas, for layers drawn over another renderer. */
  transparent = false,
) {
  const opts = useRef(options);
  const drawRef = useRef(draw);
  const first = useRef(onFirstFrame);
  opts.current = options;
  drawRef.current = draw;
  first.current = onFirstFrame;

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const c = node.getContext("2d", { alpha: transparent });
    if (!c) return;
    let handle = 0, previous = 0, clock = 0, size = { w: 0, h: 0, ratio: 1 }, drawn = false;
    const measure = () => {
      const box = node.getBoundingClientRect();
      const ratio = Math.min(DPR_CAP[opts.current.quality], Math.max(1, window.devicePixelRatio || 1));
      const pw = Math.max(1, Math.round(box.width * ratio)), ph = Math.max(1, Math.round(box.height * ratio));
      if (node.width !== pw || node.height !== ph) {
        node.width = pw;
        node.height = ph;
      }
      size = { w: box.height > 0 ? (SCENE_H * box.width) / box.height : 1600, h: SCENE_H, ratio: ph / SCENE_H };
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(node);

    const frame = (now: number) => {
      const o = opts.current;
      const raw = previous ? now - previous : 16;
      previous = now;
      const moving = !o.paused && !o.still;
      const dt = moving ? Math.min(0.05, raw / 1000) : 0;
      if (moving) clock += raw;
      if (node.width > 1) {
        c.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
        c.globalAlpha = 1;
        c.globalCompositeOperation = "source-over";
        drawRef.current({ c, w: size.w, h: size.h, t: clock, dt, still: o.still, fx: o.quality === "lite" ? 0 : Math.max(0, Math.min(1, o.effects)), quality: o.quality, scale: size.ratio });
        if (!drawn) {
          drawn = true;
          first.current?.();
        }
      }
      // Paused: keep the last frame and stop asking for more until resumed.
      if (!o.paused) handle = requestAnimationFrame(frame);
      else {
        handle = 0;
        previous = 0;
      }
    };
    handle = requestAnimationFrame(frame);
    const wake = window.setInterval(() => {
      if (!handle && !opts.current.paused) handle = requestAnimationFrame(frame);
    }, 120);
    return () => {
      cancelAnimationFrame(handle);
      clearInterval(wake);
      observer?.disconnect();
    };
  }, [canvas]);
}

/** The scene's logical size (900 tall, width by aspect), kept current on resize: for laying DOM controls over a canvas. */
export function useLogicalSize(host: RefObject<HTMLElement | null>) {
  const [box, setBox] = useState({ w: 1600, h: SCENE_H });
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => {
      const r = node.getBoundingClientRect();
      if (r.height > 0) setBox({ w: (SCENE_H * r.width) / r.height, h: SCENE_H });
    };
    measure();
    const o = new ResizeObserver(measure);
    o.observe(node);
    return () => o.disconnect();
  }, [host]);
  return box;
}

// ---------------------------------------------------------------------------
// Math
// ---------------------------------------------------------------------------

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** Deterministic hash noise in [0, 1). */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---------------------------------------------------------------------------
// Cached offscreen art
// ---------------------------------------------------------------------------

type Offscreen = HTMLCanvasElement;
const offscreenCache = new Map<string, Offscreen>();

function makeCanvas(w: number, h: number): Offscreen {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

/** A soft radial glow, white-hot in the centre, cached per colour. */
export function glowSprite(color: string, size = 64): Offscreen {
  const key = `glow:${color}:${size}`;
  let canvas = offscreenCache.get(key);
  if (!canvas) {
    canvas = makeCanvas(size, size);
    const g = canvas.getContext("2d")!;
    const r = size / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, color);
    grad.addColorStop(0.35, withAlpha(color, 0.45));
    grad.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    offscreenCache.set(key, canvas);
  }
  return canvas;
}

/** A copy of an image drawn through a canvas filter (tint, blur, glow), cached. */
export function filtered(image: CanvasImageSource & { width: number; height: number }, key: string, filter: string, pad = 0): Offscreen {
  const id = `filter:${key}:${filter}:${pad}`;
  let canvas = offscreenCache.get(id);
  if (!canvas) {
    canvas = makeCanvas(image.width + pad * 2, image.height + pad * 2);
    const g = canvas.getContext("2d")!;
    g.filter = filter;
    g.drawImage(image, pad, pad);
    offscreenCache.set(id, canvas);
  }
  return canvas;
}

/** A copy of an image whose pixels `recolour` rewrites (RGBA, in place), cached under `key`. */
export function recoloured(image: CanvasImageSource & { width: number; height: number }, key: string, recolour: (data: Uint8ClampedArray) => void): Offscreen {
  const id = `recolour:${key}`;
  let canvas = offscreenCache.get(id);
  if (!canvas) {
    canvas = makeCanvas(image.width, image.height);
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(image, 0, 0);
    const pixels = g.getImageData(0, 0, canvas.width, canvas.height);
    recolour(pixels.data);
    g.putImageData(pixels, 0, 0);
    offscreenCache.set(id, canvas);
  }
  return canvas;
}

/** A silhouette of an image in one colour, blurred: a glow or rim to draw behind it. */
export function aura(image: CanvasImageSource & { width: number; height: number }, key: string, color: string, blur: number): Offscreen {
  const id = `aura:${key}:${color}:${blur}`;
  let canvas = offscreenCache.get(id);
  if (!canvas) {
    const pad = blur * 2;
    const flat = makeCanvas(image.width + pad * 2, image.height + pad * 2);
    const f = flat.getContext("2d")!;
    f.drawImage(image, pad, pad);
    f.globalCompositeOperation = "source-in";
    f.fillStyle = color;
    f.fillRect(0, 0, flat.width, flat.height);
    canvas = makeCanvas(flat.width, flat.height);
    const g = canvas.getContext("2d")!;
    g.filter = `blur(${blur}px)`;
    g.drawImage(flat, 0, 0);
    offscreenCache.set(id, canvas);
  }
  return canvas;
}

/** Cached offscreen canvas built once by `paint`. */
export function cachedLayer(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void): Offscreen {
  const id = `layer:${key}:${Math.round(w)}x${Math.round(h)}`;
  let canvas = offscreenCache.get(id);
  if (!canvas) {
    canvas = makeCanvas(w, h);
    paint(canvas.getContext("2d")!, canvas.width, canvas.height);
    offscreenCache.set(id, canvas);
  }
  return canvas;
}

export function withAlpha(color: string, alpha: number) {
  if (color.startsWith("#") && (color.length === 7 || color.length === 4)) {
    const full = color.length === 4 ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}` : color;
    const n = parseInt(full.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  return color;
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

/** Draw an image to cover a box, keeping a focal point (0-1) in view. */
export function drawCover(c: CanvasRenderingContext2D, image: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number, fx = 0.5, fy = 0.5, zoom = 1) {
  const scale = Math.max(w / image.width, h / image.height) * zoom;
  const sw = w / scale, sh = h / scale;
  const sx = clamp(image.width * fx - sw / 2, 0, image.width - sw);
  const sy = clamp(image.height * fy - sh / 2, 0, image.height - sh);
  c.drawImage(image, sx, sy, sw, sh, x, y, w, h);
}

/**
 * Draw a sprite by its anchor (0-1 within the image; 0.5,1 is bottom-centre)
 * at a height in logical units, with optional rotation, flip and squash.
 */
export function drawSprite(
  c: CanvasRenderingContext2D,
  image: CanvasImageSource & { width: number; height: number },
  x: number,
  y: number,
  height: number,
  o: { ax?: number; ay?: number; rot?: number; flip?: boolean; alpha?: number; sx?: number; sy?: number } = {},
) {
  const s = height / image.height;
  const w = image.width * s;
  const ax = o.ax ?? 0.5, ay = o.ay ?? 1;
  c.save();
  c.translate(x, y);
  if (o.rot) c.rotate(o.rot);
  c.scale((o.flip ? -1 : 1) * (o.sx ?? 1), o.sy ?? 1);
  if (o.alpha !== undefined) c.globalAlpha *= o.alpha;
  c.drawImage(image, -w * ax, -height * ay, w, height);
  c.restore();
}

/** An additive glow dot from the cached sprite. */
export function glowDot(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 1) {
  if (r <= 0 || alpha <= 0) return;
  const g = glowSprite(color);
  c.globalAlpha = alpha;
  c.drawImage(g, x - r, y - r, r * 2, r * 2);
  c.globalAlpha = 1;
}

/** A jagged lightning path between two points by midpoint displacement. */
export function boltPath(x1: number, y1: number, x2: number, y2: number, roughness: number, seed: number, depth = 5): [number, number][] {
  let points: [number, number][] = [[x1, y1], [x2, y2]];
  let spread = roughness;
  for (let d = 0; d < depth; d++) {
    const next: [number, number][] = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i];
      const mx = (ax + bx) / 2 + (hash(seed + d * 31 + i * 7) - 0.5) * spread;
      const my = (ay + by) / 2 + (hash(seed + d * 17 + i * 13) - 0.5) * spread * 0.35;
      next.push([mx, my], points[i]);
    }
    points = next;
    spread *= 0.55;
  }
  return points;
}

export function strokeBolt(c: CanvasRenderingContext2D, points: [number, number][], alpha: number, width = 3, color = "#e8f4ff", glow = "#9bc8ff") {
  if (alpha <= 0) return;
  c.save();
  c.globalCompositeOperation = "lighter";
  c.lineJoin = "round";
  c.lineCap = "round";
  for (const [lw, col, a] of [[width * 6, glow, 0.18], [width * 2.4, glow, 0.45], [width, color, 1]] as const) {
    c.strokeStyle = col;
    c.globalAlpha = a * alpha;
    c.lineWidth = lw;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  }
  c.restore();
}

// ---------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------

export type ParticleKind = "glow" | "spark" | "smoke" | "drop" | "glyph" | "ember" | "foam";

type Particle = {
  live: boolean;
  kind: ParticleKind;
  x: number; y: number; vx: number; vy: number;
  life: number; age: number;
  size: number; grow: number;
  color: string;
  gravity: number; drag: number;
  spin: number; angle: number;
  glyph: string;
};

/**
 * A fixed pool of particles. Emission is scaled by the effects budget, so a
 * lower setting simply spawns fewer; nothing is allocated per frame.
 */
export class Particles {
  private pool: Particle[];
  private cursor = 0;
  constructor(capacity: number) {
    this.pool = Array.from({ length: capacity }, () => ({ live: false, kind: "glow", x: 0, y: 0, vx: 0, vy: 0, life: 1, age: 0, size: 4, grow: 0, color: "#fff", gravity: 0, drag: 0, spin: 0, angle: 0, glyph: "" }));
  }
  emit(p: Partial<Omit<Particle, "live" | "age">> & { x: number; y: number }) {
    const slot = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    Object.assign(slot, { kind: "glow", vx: 0, vy: 0, life: 1, size: 4, grow: 0, color: "#fff", gravity: 0, drag: 0, spin: 0, angle: 0, glyph: "" }, p, { live: true, age: 0 });
  }
  /** Emit `count` scaled by the effects budget (fractional counts are rolled). */
  burst(count: number, fx: number, make: (i: number) => Partial<Omit<Particle, "live" | "age">> & { x: number; y: number }) {
    const n = count * fx;
    const whole = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    for (let i = 0; i < whole; i++) this.emit(make(i));
  }
  clear() {
    for (const p of this.pool) p.live = false;
  }
  update(dt: number) {
    if (dt <= 0) return;
    for (const p of this.pool) {
      if (!p.live) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.live = false;
        continue;
      }
      p.vy += p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size = Math.max(0, p.size + p.grow * dt);
      p.angle += p.spin * dt;
    }
  }
  draw(c: CanvasRenderingContext2D) {
    c.save();
    for (const p of this.pool) {
      if (!p.live) continue;
      const k = p.age / p.life;
      const fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      if (p.kind === "smoke" || p.kind === "foam") {
        c.globalCompositeOperation = "source-over";
        c.globalAlpha = fade * (p.kind === "foam" ? 0.85 : 0.35);
        c.drawImage(glowSprite(p.color), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else if (p.kind === "drop") {
        c.globalCompositeOperation = "source-over";
        c.globalAlpha = fade * 0.8;
        c.strokeStyle = p.color;
        c.lineWidth = p.size;
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        c.stroke();
      } else if (p.kind === "glyph") {
        c.globalCompositeOperation = "lighter";
        c.globalAlpha = fade;
        c.drawImage(glowSprite(p.color), p.x - p.size * 1.6, p.y - p.size * 1.6, p.size * 3.2, p.size * 3.2);
        c.globalCompositeOperation = "source-over";
        c.fillStyle = "#fff8e6";
        c.font = `${p.size * 1.6}px "Cormorant Garamond Variable", serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.angle);
        c.fillText(p.glyph, 0, 0);
        c.restore();
      } else {
        c.globalCompositeOperation = "lighter";
        c.globalAlpha = fade * (p.kind === "ember" ? 0.9 : 1);
        const r = p.kind === "spark" ? p.size * (1 - k * 0.6) : p.size;
        c.drawImage(glowSprite(p.color), p.x - r, p.y - r, r * 2, r * 2);
      }
    }
    c.restore();
  }
}

// ---------------------------------------------------------------------------
// Weather
// ---------------------------------------------------------------------------

/** Wind-blown rain as one batched stroke per layer. */
export class Rain {
  private drops: { x: number; y: number; speed: number; len: number; layer: number }[] = [];
  constructor(private count: number) {}
  update(w: number, h: number, dt: number, wind: number, intensity: number) {
    const want = Math.round(this.count * intensity);
    while (this.drops.length < want) this.drops.push({ x: Math.random() * (w + 200) - 100, y: Math.random() * h, speed: 900 + Math.random() * 700, len: 18 + Math.random() * 26, layer: Math.random() < 0.6 ? 0 : 1 });
    if (this.drops.length > want) this.drops.length = want;
    for (const d of this.drops) {
      d.y += d.speed * dt * (d.layer ? 1.25 : 0.8);
      d.x += wind * d.speed * dt * 0.25;
      if (d.y > h + 40) {
        d.y = -40 - Math.random() * 80;
        d.x = Math.random() * (w + 300) - 150;
      }
      if (d.x > w + 120) d.x -= w + 240;
      if (d.x < -120) d.x += w + 240;
    }
  }
  draw(c: CanvasRenderingContext2D, wind: number, color = "rgba(190,215,235,1)") {
    c.save();
    c.strokeStyle = color;
    c.lineCap = "round";
    for (const layer of [0, 1]) {
      c.globalAlpha = layer ? 0.42 : 0.2;
      c.lineWidth = layer ? 1.6 : 1;
      c.beginPath();
      for (const d of this.drops) {
        if (d.layer !== layer) continue;
        const len = d.len * (layer ? 1.2 : 0.8);
        c.moveTo(d.x, d.y);
        c.lineTo(d.x - wind * len * 0.3, d.y - len);
      }
      c.stroke();
    }
    c.restore();
  }
}

/** Trauma-based camera shake: add trauma on impacts, read an offset each frame. */
export class Shake {
  trauma = 0;
  add(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }
  offset(t: number, dt: number, strength: number, max = 18): { x: number; y: number; r: number } {
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const k = this.trauma * this.trauma * strength;
    if (k <= 0) return { x: 0, y: 0, r: 0 };
    return {
      x: (Math.sin(t * 0.091) + Math.sin(t * 0.217) * 0.5) * max * k,
      y: (Math.cos(t * 0.083) + Math.sin(t * 0.193) * 0.5) * max * k,
      r: Math.sin(t * 0.05) * 0.012 * k,
    };
  }
}

/** Counts rising edges of an engine counter (hits, parries, notes) across frames. */
export class EdgeWatch {
  private seen = new Map<string, number>();
  /** How much a counter rose since last frame (0 the first time it is seen). */
  rise(key: string, value: number) {
    const before = this.seen.get(key);
    this.seen.set(key, value);
    return before === undefined ? 0 : Math.max(0, value - before);
  }
  reset() {
    this.seen.clear();
  }
}
