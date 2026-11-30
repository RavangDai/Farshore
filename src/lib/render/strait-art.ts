// The strait's painted pieces, made once and cached: Scylla's crag, the skin
// of her six necks, the rock lips they rise from, the wreckage Charybdis is
// swallowing, and the foreground crests.
//
// The crag follows the reference's painted foot rocks (`strait-rocks`): big
// slate blocks lit from the upper left, each a top face, a sea-facing face and
// a shadowed face, with grain, fractures, wet streaks and moss, so the two
// read as one cliff. Nothing here is flat colour: every face carries a noise
// grain and its own light.

import { cachedLayer, hash } from "./scene-kit";

type RGB = [number, number, number];
const rgb = (c: RGB, k = 1, a = 1) => `rgba(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)},${a})`;

/** A tileable grain: smooth value noise in a few octaves, mid-grey on average. */
export function grainTile() {
  return cachedLayer("strait-grain", 256, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    const lattice = (period: number, seed: number) => {
      const n = period;
      const v = Array.from({ length: n * n }, (_, i) => hash(i * 1.731 + seed * 97.3));
      return (x: number, y: number) => {
        const fx = (x / w) * n, fy = (y / h) * n;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const at = (i: number, j: number) => v[((j % n) + n) % n * n + (((i % n) + n) % n)];
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
        return a + (b - a) * sy;
      };
    };
    const octaves = [lattice(6, 1), lattice(13, 2), lattice(29, 3), lattice(61, 4)];
    const weights = [0.45, 0.28, 0.17, 0.1];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (let o = 0; o < octaves.length; o++) v += octaves[o](x, y) * weights[o];
        const c = Math.round(Math.max(0, Math.min(255, (v - 0.5) * 1.9 * 255 + 128)));
        const i = (y * w + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = c;
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  });
}

// ---------------------------------------------------------------------------
// Rock blocks
// ---------------------------------------------------------------------------

type P = { x: number; y: number };

/** One slate block seen from the front left: top, sea-facing left face, shadowed right face. */
export type Block = { top: P; left: P; right: P; hl: number; hr: number; hm: number; tone: RGB; seed: number; moss: number };

function face(g: CanvasRenderingContext2D, pts: P[], fill: string, grain: CanvasPattern | null, grainAlpha: number, seed: number) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (grain) {
    g.save();
    g.clip();
    g.globalCompositeOperation = "overlay";
    g.globalAlpha = grainAlpha;
    g.translate(hash(seed) * 256, hash(seed * 3.3) * 256);
    g.fillStyle = grain;
    g.fillRect(-600, -600, 1600, 1600);
    g.restore();
  }
}

/** Draw a block: faces, light on the upper edges, fractures, wet streaks, moss, ambient occlusion at the foot. */
export function drawBlock(g: CanvasRenderingContext2D, b: Block, grain: CanvasPattern | null) {
  const T = b.top;
  const L = { x: T.x + b.left.x, y: T.y + b.left.y };
  const R = { x: T.x + b.right.x, y: T.y + b.right.y };
  const F = { x: L.x + b.right.x, y: L.y + b.right.y };
  const down = (p: P, h: number): P => ({ x: p.x + (hash(b.seed + p.x) - 0.5) * 6, y: p.y + h });
  const Tb = down(T, b.hm), Lb = down(L, b.hl), Rb = down(R, b.hr);
  const leftFace = [L, T, Tb, Lb];
  const rightFace = [T, R, Rb, Tb];
  const topFace = [T, R, F, L];
  face(g, leftFace, rgb(b.tone, 0.95), grain, 0.55, b.seed);
  face(g, rightFace, rgb(b.tone, 0.58), grain, 0.5, b.seed + 1);
  face(g, topFace, rgb(b.tone, 1.32), grain, 0.45, b.seed + 2);
  g.save();
  // Fractures down the faces.
  g.lineCap = "round";
  for (let k = 0; k < 3; k++) {
    const onLeft = k !== 1;
    const a = onLeft ? L : T, c = onLeft ? T : R, h = onLeft ? b.hl : b.hr;
    const u = 0.2 + hash(b.seed * 5.1 + k) * 0.6;
    const x = a.x + (c.x - a.x) * u, y = a.y + (c.y - a.y) * u;
    g.strokeStyle = `rgba(10,12,20,${0.35 + hash(b.seed + k) * 0.25})`;
    g.lineWidth = 1.4 + hash(b.seed * 2 + k) * 1.4;
    g.beginPath();
    g.moveTo(x, y + 2);
    let px = x, py = y + 2;
    const len = h * (0.35 + hash(b.seed * 7 + k) * 0.55);
    for (let s = 1; s <= 4; s++) {
      px += (hash(b.seed * 11 + k * 3 + s) - 0.5) * 9;
      py += len / 4;
      g.lineTo(px, py);
    }
    g.stroke();
    // The lit lip of the crack.
    g.strokeStyle = `rgba(170,182,196,${onLeft ? 0.22 : 0.1})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x - 2, y + 3);
    g.lineTo(x - 2 + (px - x) * 0.4, y + 3 + (py - y) * 0.4);
    g.stroke();
  }
  // Rain streaks darkening the faces below the ledges.
  g.save();
  g.beginPath();
  [...leftFace].forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.closePath();
  g.clip();
  for (let k = 0; k < 4; k++) {
    const u = hash(b.seed * 13 + k);
    const x = L.x + (T.x - L.x) * u, y = L.y + (T.y - L.y) * u;
    const grad = g.createLinearGradient(x, y, x, y + b.hl);
    grad.addColorStop(0, "rgba(8,12,20,0.28)");
    grad.addColorStop(1, "rgba(8,12,20,0)");
    g.fillStyle = grad;
    g.fillRect(x - 3 - hash(b.seed + k) * 4, y, 4 + hash(b.seed * 3 + k) * 6, b.hl);
  }
  g.restore();
  // Light catching the upper edges; the far edges of the top fall into shade.
  g.strokeStyle = "rgba(205,214,222,0.55)";
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(L.x, L.y);
  g.lineTo(T.x, T.y);
  g.stroke();
  g.strokeStyle = "rgba(190,200,210,0.32)";
  g.beginPath();
  g.moveTo(T.x, T.y);
  g.lineTo(R.x, R.y);
  g.stroke();
  g.strokeStyle = "rgba(6,8,14,0.55)";
  g.lineWidth = 1.4;
  g.beginPath();
  [Lb, L, F, R, Rb].forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.stroke();
  // Moss along the top's front edges.
  if (b.moss > 0) {
    const tufts = Math.round(4 + b.moss * 10);
    for (let m = 0; m < tufts; m++) {
      const u = hash(b.seed * 17 + m);
      const v = hash(b.seed * 19 + m) * 0.45;
      const x = L.x + (T.x - L.x) * u + (F.x - L.x) * v * 0.3, y = L.y + (T.y - L.y) * u + (F.y - L.y) * v * 0.3 + 2;
      const r = 3 + hash(b.seed * 23 + m) * 6 * b.moss;
      g.fillStyle = m % 3 ? "rgba(96,116,44,0.92)" : "rgba(128,148,62,0.95)";
      g.beginPath();
      g.ellipse(x, y, r * 1.3, r * 0.75, 0, 0, Math.PI * 2);
      g.fill();
      if (m % 2) {
        g.fillStyle = "rgba(160,178,86,0.85)";
        g.beginPath();
        g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.6, r * 0.35, 0, 0, Math.PI * 2);
        g.fill();
      }
      // A trailing strand down the face.
      if (hash(b.seed * 29 + m) > 0.6) {
        g.strokeStyle = "rgba(84,104,40,0.7)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + 2, y + 8, x - 1, y + 10 + hash(m + b.seed) * 14);
        g.stroke();
      }
    }
  }
  // Ambient occlusion where the block meets what is below it.
  const ao = g.createLinearGradient(0, Tb.y - 26, 0, Tb.y + 4);
  ao.addColorStop(0, "rgba(4,6,12,0)");
  ao.addColorStop(1, "rgba(4,6,12,0.45)");
  g.fillStyle = ao;
  g.beginPath();
  [L, T, R, Rb, Tb, Lb].forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.closePath();
  g.save();
  g.clip();
  g.fillRect(Math.min(Lb.x, L.x) - 4, Tb.y - 30, Math.abs(R.x - L.x) + 20, 40);
  g.restore();
  g.restore();
}

/** Where the crag's sea-facing edge runs, by stage height. */
export const cliffEdge = (y: number) => 1050 + Math.max(0, 560 - y) * 0.42 + (y < 230 ? (230 - y) * 0.9 : 0);

const TONES: RGB[] = [
  [76, 84, 98],
  [82, 88, 100],
  [70, 79, 92],
  [80, 88, 94],
  [74, 82, 88],
];

function makeBlock(x: number, y: number, scale: number, seed: number, mossy: number): Block {
  const r = (k: number) => hash(seed * 1.37 + k * 7.13);
  const wl = (46 + r(1) * 50) * scale, wr = (52 + r(2) * 60) * scale;
  return {
    top: { x, y },
    left: { x: -wl, y: -wl * (0.42 + r(3) * 0.2) },
    right: { x: wr, y: -wr * (0.34 + r(4) * 0.22) },
    hl: (70 + r(5) * 90) * scale,
    hr: (64 + r(6) * 80) * scale,
    hm: (78 + r(7) * 96) * scale,
    tone: TONES[Math.floor(r(8) * TONES.length)].map(v => v * (0.92 + r(9) * 0.16)) as RGB,
    seed,
    moss: r(10) < mossy ? 0.4 + r(11) * 0.6 : 0,
  };
}

/** Scylla's crag, from the storm down to the painted rocks at its foot (stage x 1000-2700). */
export function cragLayer() {
  return cachedLayer("strait-crag-painted", 1700, 960, g => {
    const ox = 1000;
    g.translate(-ox, 0);
    // The mass behind the blocks: crevices read as deep shadow, never sky.
    const back = g.createLinearGradient(0, 0, 0, 960);
    back.addColorStop(0, "#151b26");
    back.addColorStop(1, "#0d1118");
    g.fillStyle = back;
    g.beginPath();
    g.moveTo(cliffEdge(960) + 26, 960);
    for (let y = 940; y >= 0; y -= 20) g.lineTo(cliffEdge(y) + 30 + Math.sin(y * 0.07) * 8, y);
    g.lineTo(2700, 0);
    g.lineTo(2700, 960);
    g.closePath();
    g.fill();
    const grain = g.createPattern(grainTile(), "repeat");
    const blocks: Block[] = [];
    let seed = 3;
    for (let y = 30; y < 1010; y += 50) {
      for (let x = cliffEdge(y) + 34; x < 2760; x += 88 + hash(seed * 1.9) * 64) {
        const s = 0.85 + hash(seed * 2.3) * 0.5 + (y > 520 ? 0.2 : 0);
        blocks.push(makeBlock(x + (hash(seed * 3.1) - 0.5) * 30, y + (hash(seed * 4.3) - 0.5) * 22, s, seed * 1.618, y < 520 ? 0.35 : 0.5));
        seed++;
      }
    }
    // Far blocks first: higher up, then further right.
    blocks.sort((a, b) => a.top.y - b.top.y || b.top.x - a.top.x);
    for (const b of blocks) drawBlock(g, b, grain);
    // The crag fades into the storm toward the top, on the rock only.
    g.globalCompositeOperation = "source-atop";
    const haze = g.createLinearGradient(0, 0, 0, 560);
    haze.addColorStop(0, "rgba(16,24,40,0.8)");
    haze.addColorStop(0.6, "rgba(16,24,40,0.25)");
    haze.addColorStop(1, "rgba(16,24,40,0)");
    g.fillStyle = haze;
    g.fillRect(ox, 0, 1700, 560);
    // Rain sheen: faint cold light running down the wet rock.
    g.globalCompositeOperation = "soft-light";
    for (let k = 0; k < 60; k++) {
      const x = cliffEdge(400) + hash(k * 3.7) * 1300, y = hash(k * 5.9) * 900;
      const s = g.createLinearGradient(x, y, x, y + 120);
      s.addColorStop(0, "rgba(160,190,220,0.35)");
      s.addColorStop(1, "rgba(160,190,220,0)");
      g.fillStyle = s;
      g.fillRect(x, y, 2, 120);
    }
    g.globalCompositeOperation = "source-over";
  });
}

/** A cluster of blocks to stand in front of a neck where it leaves the rock. */
export function lipLayer(i: number, width: number) {
  const w = Math.round(width * 2.6), h = Math.round(width * 1.9);
  return cachedLayer(`strait-lip-${i}-${w}`, w, h, g => {
    const grain = g.createPattern(grainTile(), "repeat");
    const s = width / 110;
    const parts = [
      makeBlock(w * 0.3, h * 0.48, s * 0.95, 400 + i * 31, 0.6),
      makeBlock(w * 0.62, h * 0.52, s * 1.05, 401 + i * 31, 0.5),
      makeBlock(w * 0.46, h * 0.62, s * 0.8, 402 + i * 31, 0.7),
    ];
    for (const b of parts) drawBlock(g, b, grain);
  });
}

// ---------------------------------------------------------------------------
// Scylla's necks
// ---------------------------------------------------------------------------

export type NeckStyle = {
  /** Dorsal scales, their lit edge, the belly plates. */
  back: RGB;
  lit: RGB;
  belly: RGB;
  /** The eye's light and the warning glow along the spine. */
  eye: string;
  /** What runs along the spine: a frill, horns' ridge, spots, fins, pale scutes or bone plates. */
  crest: "frill" | "ridge" | "spots" | "fins" | "scutes" | "bones";
  crestColor: string;
};

/** One look per head, after the six heads of the reference. */
export const NECK_STYLES: NeckStyle[] = [
  { back: [44, 66, 128], lit: [96, 136, 214], belly: [176, 182, 206], eye: "#5ff5d0", crest: "frill", crestColor: "#5d8ee8" },
  { back: [74, 58, 138], lit: [132, 112, 210], belly: [196, 186, 172], eye: "#b8f5a0", crest: "ridge", crestColor: "#d8ccb0" },
  { back: [58, 76, 112], lit: [110, 140, 186], belly: [170, 178, 196], eye: "#6fe8ff", crest: "spots", crestColor: "#6fe8ff" },
  { back: [70, 46, 128], lit: [140, 98, 214], belly: [188, 172, 204], eye: "#ff9a5a", crest: "fins", crestColor: "#a65cf0" },
  { back: [92, 96, 138], lit: [156, 162, 206], belly: [206, 200, 196], eye: "#ffc04a", crest: "scutes", crestColor: "#c9cde6" },
  { back: [56, 56, 120], lit: [110, 110, 196], belly: [196, 190, 170], eye: "#ffd34a", crest: "bones", crestColor: "#e2d6b4" },
];

/**
 * A neck's skin as a strip to be laid along its curve: across the strip, the
 * pale belly plates (top) and the scaled back (bottom); along it, scales
 * repeating every 256 pixels.
 */
export function neckSkin(i: number) {
  const style = NECK_STYLES[i];
  return cachedLayer(`strait-neck-${i}`, 256, 64, (g, w, h) => {
    // Round body: dark at both edges, lit a third of the way from the back.
    const body = g.createLinearGradient(0, 0, 0, h);
    body.addColorStop(0, rgb(style.belly, 0.42));
    body.addColorStop(0.1, rgb(style.belly, 0.82));
    body.addColorStop(0.3, rgb(style.belly, 0.96));
    body.addColorStop(0.42, rgb(style.belly, 0.7));
    body.addColorStop(0.46, rgb(style.back, 0.55));
    body.addColorStop(0.62, rgb(style.back, 1.05));
    body.addColorStop(0.8, rgb(style.lit, 0.95));
    body.addColorStop(0.93, rgb(style.back, 0.8));
    body.addColorStop(1, rgb(style.back, 0.35));
    g.fillStyle = body;
    g.fillRect(0, 0, w, h);
    // Belly plates: broad bands across the pale side, each shaded like a lapped plate.
    for (let x = 0; x < w; x += 11) {
      const plate = g.createLinearGradient(x, 0, x + 11, 0);
      plate.addColorStop(0, "rgba(40,30,40,0.32)");
      plate.addColorStop(0.25, "rgba(255,250,240,0.16)");
      plate.addColorStop(1, "rgba(40,30,40,0.05)");
      g.fillStyle = plate;
      g.fillRect(x, 3, 11, h * 0.4);
    }
    // Scales on the back: offset rows of lapped arcs, lit on their upper edge.
    for (let row = 0; row < 5; row++) {
      const y = h * 0.47 + row * 6.2;
      const size = 7 - row * 0.4;
      for (let x = (row % 2) * size; x < w + size; x += size * 1.7) {
        g.fillStyle = rgb(style.back, 0.82 + hash(x * 0.37 + row) * 0.25);
        g.beginPath();
        g.ellipse(x % w, y, size, size * 0.72, 0, 0, Math.PI);
        g.fill();
        g.strokeStyle = rgb(style.lit, 1.05, 0.55);
        g.lineWidth = 1;
        g.beginPath();
        g.ellipse(x % w, y, size, size * 0.72, 0, Math.PI * 0.15, Math.PI * 0.85);
        g.stroke();
        g.strokeStyle = "rgba(8,6,24,0.45)";
        g.beginPath();
        g.ellipse(x % w, y + 1.5, size, size * 0.72, 0, Math.PI * 0.05, Math.PI * 0.4);
        g.stroke();
      }
    }
    if (style.crest === "spots")
      for (let x = 6; x < w; x += 23) {
        g.fillStyle = "rgba(111,232,255,0.75)";
        g.beginPath();
        g.ellipse(x, h * 0.74 + (x % 3) * 2, 4, 2.6, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "rgba(220,255,255,0.6)";
        g.beginPath();
        g.ellipse(x - 1, h * 0.73, 1.6, 1, 0, 0, Math.PI * 2);
        g.fill();
      }
    if (style.crest === "ridge")
      for (let x = 0; x < w; x += 32) {
        g.fillStyle = "rgba(30,20,60,0.25)";
        g.fillRect(x, h * 0.48, 9, h * 0.5);
      }
    // A seam between belly and back.
    g.strokeStyle = "rgba(14,10,30,0.6)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, h * 0.445);
    g.lineTo(w, h * 0.445);
    g.stroke();
  });
}

// ---------------------------------------------------------------------------
// Wreckage for the whirlpool
// ---------------------------------------------------------------------------

export const DEBRIS_KINDS = 6;

/** One piece of wreckage: planks, a broken oar, a barrel, an amphora, a torn sail, a crate. Drawn on its side, about 1:1 stage pixels. */
export function debrisSprite(kind: number) {
  const sizes: [number, number][] = [[64, 16], [96, 14], [30, 30], [24, 34], [46, 28], [30, 26]];
  const [w, h] = sizes[kind % DEBRIS_KINDS];
  return cachedLayer(`strait-debris-${kind}`, w + 8, h + 8, g => {
    g.translate(4, 4);
    g.lineJoin = "round";
    g.strokeStyle = "rgba(20,12,6,0.9)";
    g.lineWidth = 2;
    const wood = (x: number, y: number, ww: number, hh: number) => {
      const grad = g.createLinearGradient(0, y, 0, y + hh);
      grad.addColorStop(0, "#9a6a3a");
      grad.addColorStop(1, "#5a3a1c");
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + ww - 6, y);
      g.lineTo(x + ww, y + hh * 0.4);
      g.lineTo(x + ww - 3, y + hh);
      g.lineTo(x, y + hh);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = "rgba(40,24,10,0.6)";
      g.lineWidth = 1;
      for (let k = 1; k < 3; k++) {
        g.beginPath();
        g.moveTo(x + 3, y + (hh * k) / 3);
        g.lineTo(x + ww - 8, y + (hh * k) / 3 + 1);
        g.stroke();
      }
      g.strokeStyle = "rgba(20,12,6,0.9)";
      g.lineWidth = 2;
    };
    switch (kind % DEBRIS_KINDS) {
      case 0:
        wood(0, 0, w, h * 0.55);
        wood(6, h * 0.5, w - 10, h * 0.5);
        break;
      case 1:
        wood(0, h * 0.3, w * 0.72, h * 0.36);
        g.fillStyle = "#7a4d27";
        g.beginPath();
        g.ellipse(w * 0.82, h * 0.5, w * 0.16, h * 0.48, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        break;
      case 2: {
        const grad = g.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, "#5c3a1d");
        grad.addColorStop(0.45, "#a4713f");
        grad.addColorStop(1, "#4a2c14");
        g.fillStyle = grad;
        g.beginPath();
        g.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.strokeStyle = "#3a3a3a";
        g.lineWidth = 2.4;
        for (const x of [w * 0.28, w * 0.72]) {
          g.beginPath();
          g.moveTo(x, 2);
          g.quadraticCurveTo(x + (x < w / 2 ? -3 : 3), h / 2, x, h - 2);
          g.stroke();
        }
        break;
      }
      case 3: {
        const grad = g.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, "#7a3a1e");
        grad.addColorStop(0.4, "#c4703c");
        grad.addColorStop(1, "#6a2e16");
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(w * 0.38, 0);
        g.lineTo(w * 0.62, 0);
        g.quadraticCurveTo(w * 1.05, h * 0.35, w * 0.6, h);
        g.lineTo(w * 0.4, h);
        g.quadraticCurveTo(-w * 0.05, h * 0.35, w * 0.38, 0);
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(20,10,4,0.7)";
        g.beginPath();
        g.moveTo(w * 0.2, h * 0.42);
        g.lineTo(w * 0.8, h * 0.42);
        g.stroke();
        break;
      }
      case 4: {
        g.fillStyle = "#d9cdb0";
        g.beginPath();
        g.moveTo(0, h * 0.2);
        g.quadraticCurveTo(w * 0.5, -h * 0.1, w, h * 0.25);
        g.lineTo(w * 0.86, h * 0.95);
        g.quadraticCurveTo(w * 0.45, h * 0.7, w * 0.08, h);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(60,70,120,0.7)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(w * 0.1, h * 0.5);
        g.lineTo(w * 0.85, h * 0.55);
        g.stroke();
        break;
      }
      default: {
        g.fillStyle = "#8a5c30";
        g.fillRect(0, 0, w, h);
        g.strokeRect(0, 0, w, h);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(w, h);
        g.moveTo(w, 0);
        g.lineTo(0, h);
        g.stroke();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Foreground crests
// ---------------------------------------------------------------------------

/** A tileable strip of near waves breaking past the camera: dark bodies, turquoise faces, foam caps. */
export function crestStrip(layer: number) {
  return cachedLayer(`strait-crests-${layer}`, 1200, 150, (g, w, h) => {
    const n = 7 + layer * 2;
    // Each wave three times, a tile apart, so the ones crossing an edge wrap.
    for (let k = 0; k < n * 3; k++) {
      const i = k % n;
      const shift = (Math.floor(k / n) - 1) * w;
      const cx = (i / n) * w + hash(i * 3.1 + layer) * 60 - shift;
      const width = 260 + hash(i * 1.7 + layer) * 220;
      const top = h * (0.18 + hash(i * 5.3 + layer) * 0.3);
      const body = g.createLinearGradient(0, top, 0, h);
      body.addColorStop(0, "rgba(18,92,104,0.95)");
      body.addColorStop(0.25, "rgba(8,48,64,0.97)");
      body.addColorStop(1, "rgba(3,16,26,1)");
      g.fillStyle = body;
      g.beginPath();
      g.moveTo(cx - width / 2, h);
      g.bezierCurveTo(cx - width * 0.3, h * 0.7, cx - width * 0.16, top, cx + width * 0.05, top);
      g.bezierCurveTo(cx + width * 0.2, top, cx + width * 0.28, top + 16, cx + width * 0.34, top + 26);
      g.bezierCurveTo(cx + width * 0.42, h * 0.75, cx + width * 0.5, h, cx + width * 0.62, h);
      g.closePath();
      g.fill();
      // The foam cap, tumbling down the face.
      g.strokeStyle = "rgba(220,250,248,0.9)";
      g.lineCap = "round";
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(cx - width * 0.14, top + 10);
      g.bezierCurveTo(cx - width * 0.05, top - 4, cx + width * 0.16, top - 3, cx + width * 0.3, top + 18);
      g.stroke();
      for (let s = 0; s < 14; s++) {
        const u = hash(i * 9.1 + s + layer * 3);
        g.fillStyle = `rgba(230,252,250,${0.4 + hash(s + i) * 0.5})`;
        g.beginPath();
        g.arc(cx - width * 0.12 + u * width * 0.44, top + 6 + hash(s * 2.3 + i) * 22 + u * 14, 1.5 + hash(s * 4.1 + i) * 3, 0, Math.PI * 2);
        g.fill();
      }
      // Light through the thin crest.
      g.strokeStyle = "rgba(90,210,205,0.45)";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx - width * 0.24, top + 30);
      g.quadraticCurveTo(cx - width * 0.05, top + 12, cx + width * 0.18, top + 16);
      g.stroke();
    }
  });
}
