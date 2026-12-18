// Assembles gameplay sprite atlas A from the M3 sprite paintings and cuts it
// into the sprites the trials draw.
//
//   node scripts/build-sprite-atlas.mjs
//
// Inputs:  art-src/m3/sprites/<file>.png, one transparent painting per sprite
//          as delivered (M3-ART-REQUEST.md section 4). They are read, never
//          written: each carries its C2PA provenance chunk.
// Outputs: public/art/cinematic/GAMEPLAY/art.png      atlas A, 3 x 3 cells
//          public/assets/farshore/<folder>/<id>.webp  each sprite, trimmed
//          public/assets/farshore/sprites.json        their entries (the
//                                                     others are kept)
//
// Atlas B (`art 2.png`) is still the supplied 2026-11 sheet, cut by
// scripts/build-gameplay-assets.py. The 2026-11 atlas A's sailor, maze-wall
// and wind-bag have no M3 replacement and are never shown in a trial: their
// WebPs stay as that sheet built them.
//
// Each painting, before it goes into its cell:
//   1. Alpha edges. The generator leaves faint specks around the subject and a
//      faint halo whose colours are often pure red or yellow. The support is
//      every pixel at alpha >= 40, joined 8-connected; pieces under 64 px are
//      specks and go, so thin parts joined to the body (rigging, the chain,
//      pollen) stay. Fainter pixels survive only within 2 px of what is kept,
//      as its anti-aliased edge, and take the colour of the kept pixel they
//      border.
//   2. Size. Each subject is trimmed and scaled to fill the cell's content box
//      on its longer side. Kael's three poses share one scale instead, so a
//      sprite pixel is the same size of Kael in every pose and the renderers
//      can swap poses without him growing or shrinking: KAEL says how much
//      larger he was painted in each pose than standing (measured on his head
//      and on the Wayglass at his chest).
//   3. Placed centred in its cell; cells are cut at their own bounds, trimmed
//      to the visible pixels plus 4 px, and saved as WebP.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "art-src", "m3", "sprites");
const ATLAS = join(root, "public", "art", "cinematic", "GAMEPLAY", "art.png");
const OUT = join(root, "public", "assets", "farshore");

const CELL = 640;
const MARGIN = 26; // about 4 % of the cell on each side
const BOX = CELL - 2 * MARGIN;
const COLS = 3;

// Alpha cleanup thresholds, in source pixels.
const SUPPORT = 40;
const SPECK = 64;
const TAIL = 2;
const PAD = 4;

// Row-major cell order. `kael` marks the poses that share the standing pose's scale.
const CELLS = [
  { file: "kael-stand.png", folder: "characters", id: "odysseus-stand", kael: 1 },
  { file: "kael-run.png", folder: "characters", id: "odysseus-run", kael: 1.1 },
  { file: "kael-leap.png", folder: "characters", id: "odysseus-leap", kael: 1.1 },
  { file: "dreambloom.png", folder: "objects", id: "lotus" },
  { file: "farshore-side.png", folder: "objects", id: "ship" },
  { file: "gorrath.png", folder: "enemies", id: "cyclops" },
  { file: "boulder.png", folder: "objects", id: "boulder" },
  { file: "lantern-brazier.png", folder: "objects", id: "brazier" },
  { file: "wayglass.png", folder: "objects", id: "wind-compass" },
];
const RETIRED = ["sailor", "maze-wall", "wind-bag"];

/** Steps 1: drop specks and the faint halo, recolour the anti-aliased edge. Returns the cleaned RGBA and its bounds. */
function cleanAlpha(data, w, h) {
  const n = w * h;
  const alpha = i => data[i * 4 + 3];
  // Label the support's 8-connected pieces.
  const label = new Int32Array(n);
  const sizes = [0];
  const stack = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (label[i] || alpha(i) < SUPPORT) continue;
    const id = sizes.length;
    let top = 0, size = 0;
    stack[top++] = i;
    label[i] = id;
    while (top) {
      const p = stack[--top];
      size++;
      const x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (!label[q] && alpha(q) >= SUPPORT) { label[q] = id; stack[top++] = q; }
        }
      }
    }
    sizes.push(size);
  }
  const kept = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (label[i] && sizes[label[i]] >= SPECK) kept[i] = 1;

  // Grow outward from the kept pixels through faint ones, up to TAIL steps, carrying the colour.
  const dist = new Uint8Array(n).fill(255);
  const from = new Int32Array(n).fill(-1);
  let queue = [];
  for (let i = 0; i < n; i++) if (kept[i]) { dist[i] = 0; from[i] = i; queue.push(i); }
  for (let step = 1; step <= TAIL; step++) {
    const next = [];
    for (const p of queue) {
      const x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (dist[q] !== 255 || alpha(q) === 0) continue;
          dist[q] = step;
          from[q] = from[p];
          next.push(q);
        }
      }
    }
    queue = next;
  }

  const out = Buffer.alloc(n * 4);
  let x0 = w, y0 = h, x1 = -1, y1 = -1, dropped = 0;
  for (let i = 0; i < n; i++) {
    if (dist[i] === 255) { if (alpha(i)) dropped++; continue; }
    const src = kept[i] ? i : from[i];
    out[i * 4] = data[src * 4];
    out[i * 4 + 1] = data[src * 4 + 1];
    out[i * 4 + 2] = data[src * 4 + 2];
    out[i * 4 + 3] = alpha(i);
    const x = i % w, y = (i - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { data: out, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, dropped };
}

/** The visible bounds of an RGBA buffer, padded and clipped to it. */
function bounds(data, w, h, pad) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!data[(y * w + x) * 4 + 3]) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

const rows = Math.ceil(CELLS.length / COLS);
const placed = [];
let standScale = 0;
for (const [i, cell] of CELLS.entries()) {
  const { data, info } = await sharp(await readFile(join(SRC, cell.file))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const clean = cleanAlpha(data, info.width, info.height);
  const subject = sharp(clean.data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract({ left: clean.box.x, top: clean.box.y, width: clean.box.w, height: clean.box.h });
  const fit = Math.min(BOX / clean.box.w, BOX / clean.box.h);
  if (cell.kael === 1) standScale = fit;
  let scale = cell.kael ? standScale / cell.kael : fit;
  if (scale > fit) {
    console.warn(`${cell.file}: Kael's shared scale overflows the cell; fitted instead`);
    scale = fit;
  }
  const sw = Math.round(clean.box.w * scale), sh = Math.round(clean.box.h * scale);
  const input = await sharp(await subject.png().toBuffer()).resize(sw, sh, { kernel: "lanczos3" }).png().toBuffer();
  const col = i % COLS, row = Math.floor(i / COLS);
  placed.push({ cell, input, left: col * CELL + Math.round((CELL - sw) / 2), top: row * CELL + Math.round((CELL - sh) / 2), x: col * CELL, y: row * CELL });
  console.log(`${cell.file}: ${clean.box.w}x${clean.box.h} -> ${sw}x${sh} (x${scale.toFixed(3)}), ${clean.dropped} faint or speck pixels cleared`);
}

const atlas = sharp({ create: { width: COLS * CELL, height: rows * CELL, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(placed.map(({ input, left, top }) => ({ input, left, top })));
const sheet = await atlas.raw().toBuffer({ resolveWithObject: true });
await mkdir(dirname(ATLAS), { recursive: true });
await sharp(sheet.data, { raw: sheet.info }).png({ compressionLevel: 9 }).toFile(ATLAS);
console.log(`atlas A: ${sheet.info.width}x${sheet.info.height} -> public/art/cinematic/GAMEPLAY/art.png`);

const metaPath = join(OUT, "sprites.json");
const meta = JSON.parse(await readFile(metaPath, "utf8"));
for (const { cell, x, y } of placed) {
  const cut = sharp(sheet.data, { raw: sheet.info }).extract({ left: x, top: y, width: CELL, height: CELL });
  const { data } = await cut.clone().raw().toBuffer({ resolveWithObject: true });
  const trim = bounds(data, CELL, CELL, PAD);
  await mkdir(join(OUT, cell.folder), { recursive: true });
  await sharp(data, { raw: { width: CELL, height: CELL, channels: 4 } }).extract(trim).webp({ quality: 88, effort: 6, alphaQuality: 100 }).toFile(join(OUT, cell.folder, `${cell.id}.webp`));
  meta[cell.id] = { folder: cell.folder, w: trim.width, h: trim.height, atlas: "art.png", cell: [x, y, CELL, CELL], original: `art-src/m3/sprites/${cell.file}` };
  console.log(`${cell.folder}/${cell.id}.webp ${trim.width}x${trim.height}`);
}
// Their cells are in the 2026-11 sheet (git history before M3), not in this atlas.
for (const id of RETIRED) if (meta[id]) meta[id].atlas = "art.png (2026-11)";
await writeFile(metaPath, `${JSON.stringify(meta, null, 1)}\n`);
