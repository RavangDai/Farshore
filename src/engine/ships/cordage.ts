// The surfaces no photograph tiles well enough for: a hemp rope's three laid
// strands and the plain weave of sailcloth, as height fields worked out here and
// turned into albedo and normal pixels. Every wave in them has a whole number of
// periods across the tile, so they repeat without a seam. Plain arrays, no
// renderer: the tests read them.
//
// Rows run with v (the first row at v = 0) and the normals lean along +u and +v:
// the OpenGL convention the ship's materials share (ship-materials.ts).

/** Radii along a rope that one full turn of its strands takes (Geo.lay). */
export const ROPE_LAY = 7.5;

const TAU = Math.PI * 2;
const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** Smooth noise on a wrapping lattice (`cells` a side), 0 - 1. */
function wrapNoise(u: number, v: number, cells: number, seed: number) {
  const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y);
  const f = x - i, g = y - j, s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g);
  const at = (a: number, b: number) => hash((((a % cells) + cells) % cells) + (((b % cells) + cells) % cells) * cells + seed * 911);
  return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
}

/** Normal pixels (rgb, height in alpha) of a wrapping height field; `depth` is the slope of a full-height step across the tile. */
export function reliefPixels(height: Float32Array, size: number, depth: number) {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const l = height[y * size + ((x + size - 1) % size)], r = height[y * size + ((x + 1) % size)];
    const d = height[((y + size - 1) % size) * size + x], u = height[((y + 1) % size) * size + x];
    const nx = (l - r) * depth, ny = (d - u) * depth, n = 127.5 / Math.sqrt(nx * nx + ny * ny + 1);
    out.set([nx * n + 127.5, ny * n + 127.5, n + 127.5, height[y * size + x] * 255], (y * size + x) * 4);
  }
  return out;
}

/** Three strands laid round the rope: u once round it, v one full turn along it. */
export function ropePixels(size = 128) {
  const height = new Float32Array(size * size), albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const strand = 3 * (u + v), across = (strand - Math.floor(strand)) * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - across * across));
    // The yarns in a strand are twisted the other way, and stray fibres break them up.
    const yarn = 0.5 + 0.5 * Math.sin(TAU * (15 * u - 6 * v));
    const fibre = wrapNoise(u + v * 2, v * 3 - u, 32, 3);
    const h = (height[y * size + x] = round * (0.8 + 0.12 * yarn + 0.08 * fibre));
    const tone = (0.3 + 0.7 * round) * (0.76 + 0.16 * yarn + 0.24 * fibre) * (0.84 + 0.32 * wrapNoise(u, v, 5, 8));
    for (const [k, c] of [178, 146, 102].entries()) albedo[(y * size + x) * 4 + k] = Math.min(255, c * Math.sqrt(tone) * (0.94 + 0.06 * h));
    albedo[(y * size + x) * 4 + 3] = 255;
  }
  return { size, albedo, normal: reliefPixels(height, size, size * 0.06) };
}

/**
 * Sailcloth as a detail map (Babylon's packing: grey albedo, normal y,
 * roughness, normal x): `threads` each way, over one and under one.
 */
export function weavePixels(size = 128, threads = 8) {
  const height = new Float32Array(size * size), grey = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const a = Math.abs(Math.sin(Math.PI * threads * u)), b = Math.abs(Math.sin(Math.PI * threads * v));
    const over = (Math.floor(u * threads) + Math.floor(v * threads)) % 2 === 0;
    const h = over ? Math.sqrt(a) * (0.45 + 0.55 * b) : Math.sqrt(b) * (0.45 + 0.55 * a);
    const slub = wrapNoise(u, v, threads, over ? 1 : 2);
    height[y * size + x] = h * (0.82 + 0.18 * slub);
    grey[y * size + x] = 0.5 + (h - 0.62) * 0.42 + (slub - 0.5) * 0.18;
  }
  const relief = reliefPixels(height, size, size * 0.045), out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = Math.max(0, Math.min(255, grey[i] * 255));
    out[i * 4 + 1] = relief[i * 4 + 1];
    out[i * 4 + 2] = 128;
    out[i * 4 + 3] = relief[i * 4];
  }
  return { size, pixels: out };
}
