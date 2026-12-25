// The Farshore's canvas, as it has weathered: the sail's face and the pennant's,
// each worked out as a colour and a relief together, so a seam that is dark is
// also raised, a crease that catches the light is also rubbed pale, and the
// emblem's paint is gone where the cloth has been folded.
//
//   cloth    indigo canvas in nine sewn cloths, each dyed and bleached a little
//            apart, faded in long brush strokes down the sail, grimy and
//            salt-marked toward the foot
//   sewing   flat-felled seams with their stitches and the puckers they pull, a
//            reef band, a hemmed edge
//   creases  gathers under the robands, strain lines fanning out of both clews
//   paint    Kael's compass rose in its ring, the wave over its lower right,
//            cracked along the creases and worn through to the thread
//
// Rows run with v, from the head (0) to the foot (1); u runs from the starboard
// edge to the port edge, so the emblem reads true from ahead of the ship, where
// the establishing shots look from.

export const SAIL_CANVAS = "#22344d";
export const SAIL_TRIM = "#e2d3ae";

/** The sail's size in the cloth, m: slopes in the relief are real ones. */
const WIDE = 9.8, TALL = 7.15;
const CLOTHS = 9, ROBANDS = 16;

export type ClothPicture = { width: number; height: number; colour: Uint8ClampedArray<ArrayBuffer>; relief: Uint8Array };

type Field = (x: number, y: number) => number;

/** Smooth noise that wraps every `cells` units, 0 - 1, from a table read bilinearly. */
function noiseField(seed: number, cells = 64): Field {
  let a = seed * 7919 + 13;
  const table = Float32Array.from({ length: cells * cells }, () => ((a = (a * 16807) % 2147483647) / 2147483647));
  const mask = cells - 1;
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
    const s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g);
    const p = (j & mask) * cells, q = ((j + 1) & mask) * cells, l = i & mask, r = (i + 1) & mask;
    return (table[p + l] * (1 - s) + table[p + r] * s) * (1 - t) + (table[q + l] * (1 - s) + table[q + r] * s) * t;
  };
}

const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** Where paint goes, on black: red how much, green how light a cream; blue marks a patch. */
type Stencil = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
const LIGHT = "rgb(255,255,0)", SHADED = "rgb(255,150,0)", BARE = "rgb(0,0,0)";

/** Kael's emblem: an eight-point compass rose in a ring, a wave curling over its lower right. */
function emblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = LIGHT;
  const ring = (r: number, width: number) => {
    ctx.lineWidth = R * width;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  };
  ring(R, 0.085);
  ring(R * 0.86, 0.02);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2, r0 = R * 0.88, r1 = R * (i % 4 === 0 ? 0.97 : 0.93);
    ctx.lineWidth = R * (i % 4 === 0 ? 0.022 : 0.012);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }
  // The star: four long points past the ring, four short ones between; each lit on one half.
  const point = (angle: number, length: number, width: number) => {
    const tip = [Math.cos(angle) * length, Math.sin(angle) * length];
    for (const side of [-1, 1]) {
      ctx.fillStyle = side < 0 ? LIGHT : SHADED;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(angle + (side * Math.PI) / 2) * width, Math.sin(angle + (side * Math.PI) / 2) * width);
      ctx.lineTo(tip[0], tip[1]);
      ctx.closePath();
      ctx.fill();
    }
  };
  for (let i = 0; i < 4; i++) point(Math.PI / 4 + (i * Math.PI) / 2, R * 0.66, R * 0.1);
  for (let i = 0; i < 4; i++) point(-Math.PI / 2 + (i * Math.PI) / 2, R * 1.24, R * 0.15);
  ctx.fillStyle = BARE;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = R * 0.03;
  ctx.stroke();
  ctx.fillStyle = LIGHT;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.035, 0, Math.PI * 2);
  ctx.fill();

  // The wave: a crest rising from the ring's lower right, curling back over itself into a spiral.
  ctx.translate(R * 0.5, R * 0.62);
  const s = R * 0.62;
  ctx.fillStyle = BARE;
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
  ctx.lineWidth = R * 0.028;
  ctx.beginPath();
  ctx.moveTo(-s * 0.85, s * 0.45);
  ctx.bezierCurveTo(-s * 0.45, s * 0.25, -s * 0.2, -s * 0.15, s * 0.02, -s * 0.5);
  ctx.moveTo(-s * 0.55, s * 0.5);
  ctx.bezierCurveTo(-s * 0.2, s * 0.3, 0, 0, s * 0.18, -s * 0.28);
  ctx.stroke();
  ctx.fillStyle = LIGHT;
  for (const [dx, dy, r] of [[0.9, -0.78, 0.05], [1.05, -0.62, 0.035], [1.12, -0.45, 0.025], [0.74, -0.92, 0.03]]) {
    ctx.beginPath();
    ctx.arc(s * dx, s * dy, s * r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function stencil(w: number, h: number, draw: Stencil) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  draw(ctx, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

/** The relief as normal pixels: `height` in metres on a cloth `wide` by `tall` metres. */
function normals(height: Float32Array, w: number, h: number, wide: number, tall: number) {
  const out = new Uint8Array(w * h * 4), kx = w / (2 * wide), ky = h / (2 * tall);
  for (let y = 0; y < h; y++) {
    const up = Math.max(0, y - 1) * w, down = Math.min(h - 1, y + 1) * w, row = y * w;
    for (let x = 0; x < w; x++) {
      const nx = (height[row + Math.max(0, x - 1)] - height[row + Math.min(w - 1, x + 1)]) * kx;
      const ny = (height[up + x] - height[down + x]) * ky;
      const k = 127.5 / Math.sqrt(nx * nx + ny * ny + 1), o = (row + x) * 4;
      out[o] = nx * k + 127.5;
      out[o + 1] = ny * k + 127.5;
      out[o + 2] = k + 127.5;
      out[o + 3] = 255;
    }
  }
  return out;
}

const PATCHES = [[0.16, 0.62, 0.11, 0.09], [0.71, 0.3, 0.08, 0.12], [0.58, 0.78, 0.1, 0.07]] as const;

let last: { key: string; picture: ClothPicture } | undefined;

/** The sail's face at `w` by `h`. `patches`: where the Gale Reaches tore her. The last one made is kept. */
export function sailPicture(w: number, h: number, patches: boolean): ClothPicture {
  const key = `${w}x${h}:${patches}`;
  if (last?.key === key) return last.picture;
  const paint = stencil(w, h, ctx => {
    emblem(ctx, w * 0.5, h * 0.47, h * 0.27);
    // A narrow hem all round, turned and painted.
    const b = w * 0.0125;
    ctx.fillStyle = SHADED;
    ctx.fillRect(0, 0, w, b * 1.3);
    ctx.fillRect(0, h - b * 1.2, w, b * 1.2);
    ctx.fillRect(0, 0, b, h);
    ctx.fillRect(w - b, 0, b, h);
    if (patches) for (const [x, y, pw, ph] of PATCHES) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgb(0,0,255)";
      ctx.fillRect(x * w, y * h, pw * w, ph * h);
      ctx.globalCompositeOperation = "source-over";
    }
  });
  const colour = new Uint8ClampedArray(w * h * 4), height = new Float32Array(w * h);
  const big = noiseField(3), mid = noiseField(5), fine = noiseField(11);
  // The threads that were spun thick or thin, each way.
  const warp = Float32Array.from({ length: w }, (_, x) => fine(x * 0.61, 3.3) - 0.5), weft = Float32Array.from({ length: h }, (_, y) => fine(7.7, y * 0.57) - 0.5);
  // Each cloth is two lengths joined, at a height of its own.
  const joint = Array.from({ length: CLOTHS }, (_, i) => TALL * (0.36 + 0.38 * mid(i * 3.7, 1.5)));
  const dye = Array.from({ length: CLOTHS * 2 }, (_, i) => 0.9 + 0.2 * mid(i * 5.3, 9.1));
  const seamGap = WIDE / CLOTHS;
  for (let y = 0; y < h; y++) {
    const Y = ((y + 0.5) / h) * TALL, v = Y / TALL, gathered = Math.exp(-Y / 0.85) * smooth(0, 0.12, Y);
    for (let x = 0; x < w; x++) {
      const X = ((x + 0.5) / w) * WIDE, u = X / WIDE, i = y * w + x, o = i * 4;
      const cloth = Math.min(CLOTHS - 1, Math.floor(X / seamGap)), J = joint[cloth];
      // ---- sewing: how far to the nearest seam across, and to this cloth's joint
      const across = X - Math.round(X / seamGap) * seamGap, onSeam = Math.round(X / seamGap) % CLOTHS !== 0;
      const along = Y - J, band = Y - TALL * 0.2;
      const seam = onSeam ? Math.abs(across) : 9, join = Math.abs(along), edge = Math.min(X, WIDE - X, Y, TALL - Y);
      const wander = big(X * 1.7, Y * 1.7), rumple = mid(X * 4.1, Y * 3.1), grit = fine(X * 23, Y * 23);
      let z = 0.0016 * (1 - smooth(0.014, 0.022, seam)) + 0.0016 * (1 - smooth(0.012, 0.02, join)) + 0.0022 * (1 - smooth(0.05, 0.06, Math.abs(band)));
      z += 0.002 * (1 - smooth(0.1, 0.112, edge));
      // Every row of stitches pulls the cloth into puckers that die away from it.
      const reef = Math.abs(Math.abs(band) - 0.055);
      let pull = 0;
      if (seam < 0.45) pull += Math.sin((Y / 0.105 + rumple * 1.7) * Math.PI * 2) * Math.exp(-seam / 0.075);
      if (join < 0.36 || reef < 0.3) pull += Math.sin((X / 0.12 + rumple * 1.5) * Math.PI * 2) * (Math.exp(-join / 0.06) + Math.exp(-reef / 0.05) * 0.7);
      z += pull * 0.0034;
      // ---- creases
      const gather = gathered > 0.003 ? Math.sin((u - 0.028) / 0.944 * ROBANDS * Math.PI * 2 + (wander - 0.5) * 2.4) * gathered : 0;
      let strain = 0;
      for (const cx of [0, WIDE]) {
        const dx = X - cx, dy = TALL - Y, r = Math.sqrt(dx * dx + dy * dy) + 0.05;
        strain += Math.sin(Math.atan2(dy, Math.abs(dx)) * 21 + (wander - 0.5) * 5) * Math.exp(-r / 2.1) * smooth(0.05, 0.5, r);
      }
      z += gather * 0.011 + strain * 0.021 + (wander - 0.5) * 0.02 + (rumple - 0.5) * 0.012 + (fine(X * 9, Y * 7) - 0.5) * 0.0024;
      z += (warp[x] + weft[y]) * 0.0009 + (grit - 0.5) * 0.0005;

      // ---- colour
      const thread = 1 + warp[x] * 0.17 + weft[y] * 0.13 + (grit - 0.5) * 0.1;
      // The dye has gone in long strokes down the cloth, on the crests of its creases and beside the seams.
      const stroke = fine(X * 6.5, Y * 0.42) * 0.6 + mid(X * 15, Y * 0.9) * 0.4;
      const crest = Math.max(0, gather) * 0.32 + Math.max(0, strain) * 0.5 + Math.max(0, pull) * 0.12;
      const worn = Math.min(0.72, Math.max(0, (stroke * 0.75 + wander * 0.55 - 0.66) * 1.15) + crest * 0.55 + 0.16 * smooth(0.08, 0.02, seam) * rumple + 0.1 * (1 - v));
      const grime = smooth(0.62, 1.05, v + (wander - 0.5) * 0.3) * 0.42 + 0.22 * smooth(0.6, 0.85, mid(X * 2.3 + 9, Y * 1.1));
      const tide = v < 0.8 ? 0 : Math.exp(-(((v - 0.9 - (big(X * 1.3, 4.2) - 0.5) * 0.11) / 0.007) ** 2)) * (0.35 + 0.65 * rumple);
      const tone = dye[cloth * 2 + (along > 0 ? 1 : 0)] * thread;
      const patch = paint[o + 2] / 255;
      let r = 32 + (98 - 32) * worn + patch * 14, g = 42 + (106 - 42) * worn + patch * 14, b = 60 + (122 - 60) * worn + patch * 9;
      r += (30 - r) * grime * 0.8;
      g += (31 - g) * grime * 0.8;
      b += (36 - b) * grime * 0.8;
      // ---- the paint, where it has lasted
      const flake = fine(X * 27, Y * 19) * 0.36 + mid(X * 9, Y * 7) * 0.4 + stroke * 0.12 + wander * 0.12;
      const lasts = 1 - smooth(0.58, 0.74, flake + Math.max(0, strain) * 0.35 + Math.abs(pull) * 0.09 + crest * 0.12);
      const cover = (paint[o] / 255) * (0.16 + 0.84 * lasts) * (0.9 + 0.1 * Math.min(1, Math.max(0, thread)));
      const cream = (0.7 + 0.3 * (paint[o + 1] / 255)) * (0.84 + 0.2 * wander) * (1 - grime * 0.45);
      r += (206 * cream - r) * cover;
      g += (190 * cream - g) * cover;
      b += (154 * cream - b) * cover;
      z += cover * 0.0005;
      // Seams hold dirt; two rows of waxed thread run down each.
      const line = Math.max(1 - smooth(0.002, 0.007, Math.abs(seam - 0.018)), 1 - smooth(0.002, 0.007, Math.abs(join - 0.016)), 1 - smooth(0.002, 0.006, Math.abs(Math.abs(band) - 0.055)));
      const stitch = (1 - smooth(0.002, 0.005, Math.abs(seam - 0.01))) * (Y * 38 % 1 < 0.55 ? 1 : 0) + (1 - smooth(0.002, 0.005, Math.abs(join - 0.008))) * (X * 38 % 1 < 0.55 ? 1 : 0) + (1 - smooth(0.002, 0.005, Math.abs(Math.abs(band) - 0.045))) * (X * 38 % 1 < 0.55 ? 1 : 0);
      const shade = tone * (1 - 0.42 * line) + 0.34 * tide * (1 - cover);
      const thr = Math.min(1, stitch) * 0.45;
      colour[o] = r * shade * (1 - thr) + 168 * thr;
      colour[o + 1] = g * shade * (1 - thr) + 154 * thr;
      colour[o + 2] = b * shade * (1 - thr) + 124 * thr;
      colour[o + 3] = 255;
      height[i] = z + patch * 0.0018;
    }
  }
  const picture = { width: w, height: h, colour, relief: normals(height, w, h, WIDE, TALL) };
  last = { key, picture };
  return picture;
}

/** The pennant's face: the sail's cloth again, a pale band down its middle and the star by the hoist. */
export function pennantPicture(w: number, h: number, long: number, hoist: number): ClothPicture {
  const paint = stencil(w, h, ctx => {
    const R = h * 0.33, cx = h * 0.62, cy = h * 0.5;
    ctx.fillStyle = LIGHT;
    ctx.fillRect(0, 0, h * 0.09, h);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4, length = i % 2 ? R * 0.52 : R, width = i % 2 ? R * 0.1 : R * 0.16;
      for (const side of [-1, 1]) {
        ctx.fillStyle = side < 0 ? LIGHT : SHADED;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a + (side * Math.PI) / 2) * width, cy + Math.sin(a + (side * Math.PI) / 2) * width);
        ctx.lineTo(cx + Math.cos(a) * length, cy + Math.sin(a) * length);
        ctx.fill();
      }
    }
    // Two waves running out to the fly.
    ctx.strokeStyle = LIGHT;
    ctx.lineCap = "round";
    for (const [y0, from] of [[0.41, 1.2], [0.59, 1.32]]) {
      ctx.lineWidth = h * 0.06;
      ctx.beginPath();
      for (let x = h * from; x < w * 0.74; x += 2) ctx.lineTo(x, h * (y0 + 0.055 * Math.sin((x / h) * 5.4)));
      ctx.stroke();
    }
  });
  const colour = new Uint8ClampedArray(w * h * 4), height = new Float32Array(w * h);
  const big = noiseField(17), mid = noiseField(19), fine = noiseField(23);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = (x / w) * long, Y = (y / h) * hoist, i = y * w + x, o = i * 4;
    const thread = 1 + (fine(x * 0.61, 3.3) - 0.5) * 0.2 + (fine(7.7, y * 0.57) - 0.5) * 0.16;
    const stroke = fine(X * 1.6, Y * 13) * 0.6 + mid(X * 4, Y * 21) * 0.4, wander = big(X * 3, Y * 3);
    // Whipped by the wind the fly goes first: bleached, thinned and paler toward its end.
    const worn = Math.min(0.8, Math.max(0, stroke * 0.8 + wander * 0.5 - 0.62) + 0.34 * smooth(0.35, 1, x / w));
    const hem = Math.min(Y, hoist - Y), sewn = (1 - smooth(0.004, 0.01, Math.abs(hem - 0.035))) * 0.4;
    const lasts = 1 - smooth(0.54, 0.7, fine(X * 14, Y * 14) * 0.6 + stroke * 0.4 + 0.12 * (x / w));
    const cover = (paint[o] / 255) * (0.2 + 0.8 * lasts), cream = (0.72 + 0.28 * (paint[o + 1] / 255)) * (0.85 + 0.2 * wander);
    const cloth = [31 + 78 * worn, 45 + 73 * worn, 68 + 70 * worn];
    for (const [k, c] of [206, 190, 154].entries()) colour[o + k] = (cloth[k] + (c * cream - cloth[k]) * cover) * thread * (1 - sewn);
    colour[o + 3] = 255;
    height[i] = (wander - 0.5) * 0.012 + (mid(X * 13, Y * 9) - 0.5) * 0.004 + 0.0018 * (1 - smooth(0.03, 0.036, hem)) + Math.sin((X / 0.07 + wander) * Math.PI * 2) * 0.0012 * Math.exp(-Math.abs(hem - 0.035) / 0.03);
  }
  return { width: w, height: h, colour, relief: normals(height, w, h, long, hoist) };
}
