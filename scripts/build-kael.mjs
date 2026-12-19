#!/usr/bin/env node
/**
 * Builds Kael, Farshore's hero, as a rigged GLB (and a lighter LOD) on the
 * shared 65-bone Quaternius skeleton, so every clip in the motion library
 * plays on him unchanged.
 *
 *   public/assets/characters/odysseus.glb       full detail (<= 15,000 triangles)
 *   public/assets/characters/odysseus-lod1.glb  lighter (Lotus, distant cameras)
 *
 * (The file keeps its old internal id: every loader, manifest and test names it.)
 *
 * The references are the painted sheets in art-src/m3/ (kael-stand, kael-run,
 * sheet-kael-back-run, portrait-kael). What comes from the CC0 packs:
 *   - Modular Character Outfits - Fantasy, Peasant parts: the tunic body and
 *     sleeves (re-cut and repainted as the upper sea-coat), trousers, boots, hands;
 *   - Universal Base Characters: the head, eyes, brows, Hair_Long (gathered
 *     into a tied-back tail, one white streak) and Hair_Beard.
 * What is generated here (scripts/kael/geometry.mjs, textures.mjs): the
 * knee-length coat skirt on its own tail bones, the raised collar, the leather
 * harness, the Wayglass on his chest, the ship-wheel buckler on his left
 * forearm, the sheathed curved sword, the rope wraps, and every texture of
 * them. The added bones (coat_fl/bl/fr/br_01-02, scabbard_l) are children of
 * the pelvis; the motion library never keys them, the runtime swings them.
 *
 * Run:  node scripts/build-kael.mjs            (writes public/ and the manifest)
 *       KAEL_OUT=<dir> node scripts/build-kael.mjs   (preview: writes only there)
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { compactPrimitive, dedup, meshopt, prune, simplifyPrimitive, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import * as THREE from "three";
import { FILES, PACKS, addPart, io, packFile, publicUrl, readGltf, sha256, source, triangles } from "./build-character-assets.mjs";
import * as G from "./kael/geometry.mjs";
import * as T from "./kael/textures.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = process.env.KAEL_OUT ? path.resolve(process.env.KAEL_OUT) : path.join(ROOT, "public", "assets", "characters");
const PREVIEW = !!process.env.KAEL_OUT;
const part = name => packFile("outfits", `Exports/glTF (Godot-Unreal)/Modular Parts/${name}.gltf`);
const { add, sub, scale, norm, cross, dot, len, lerp, smooth, clamp, weights, blend } = G;

/** The triangle budget the hero must fit (the full model), and the LOD's. */
export const KAEL_BUDGET = { full: 15000, lod1: 7000 };

const LODS = [
  { suffix: "", texture: 1024, other: 1024, ratio: 1 },
  { suffix: "-lod1", texture: 512, other: 512, ratio: 0.4 },
];

// ---------------------------------------------------------------------------
// Bones added to the skeleton (bind-pose world positions; rotation identity)
// ---------------------------------------------------------------------------

const mirror = ([x, y, z]) => [-x, y, z];
const COAT_CHAINS = {
  fl: [[0.125, 0.99, 0.075], [0.165, 0.73, 0.105]],
  bl: [[0.095, 0.99, -0.165], [0.12, 0.73, -0.215]],
};
export const ADDED_BONES = [
  ...["l", "r"].flatMap(s =>
    ["f", "b"].flatMap(fb => {
      const [a, b] = COAT_CHAINS[`${fb}l`];
      const at = s === "l" ? [a, b] : [mirror(a), mirror(b)];
      return [
        { name: `coat_${fb}${s}_01`, parent: "pelvis", at: at[0] },
        { name: `coat_${fb}${s}_02`, parent: `coat_${fb}${s}_01`, at: at[1] },
      ];
    }),
  ),
  { name: "scabbard_l", parent: "pelvis", at: [0.2, 1.04, 0.05] },
  // The sheathed hilt and the buckler ride bones of their own, so a scene can
  // take them away (scale 0): the Prologue keeps them in the crate until he
  // arms himself, and the drawn blade is then a prop in his hand.
  { name: "sword_hilt_l", parent: "scabbard_l", at: [0.2, 1.04, 0.05] },
  { name: "buckler_l", parent: "lowerarm_l", at: [0.58, 1.456, 0] },
];

// ---------------------------------------------------------------------------
// Atlas layouts (UV rects: u0, v0, u1, v1; v runs down the image)
// ---------------------------------------------------------------------------

const GEAR = {
  strap: [0.0, 0.0, 0.1, 1.0],
  rope: [0.1, 0.0, 0.2, 1.0],
  scabbard: [0.2, 0.0, 0.3, 1.0],
  wood: [0.31, 0.01, 0.99, 0.49],
  turned: [0.31, 0.51, 0.64, 0.69],
  brass: [0.66, 0.51, 0.99, 0.74],
  bezel: [0.66, 0.76, 0.99, 0.99],
  grip: [0.31, 0.71, 0.64, 0.99],
};
const COAT = { skirtL: [0.0, 0.0, 0.5, 0.84], skirtR: [0.5, 0.0, 1.0, 0.84], collar: [0.0, 0.86, 1.0, 0.995] };

// ---------------------------------------------------------------------------
// Reading and cutting the source meshes
// ---------------------------------------------------------------------------

function jointNames(doc) {
  return doc.getRoot().listSkins()[0].listJoints().map(j => j.getName());
}

function primOf(doc, meshName, materialName = null) {
  const mesh = doc.getRoot().listMeshes().find(m => m.getName() === meshName);
  if (!mesh) throw new Error(`no mesh ${meshName}`);
  const prim = mesh.listPrimitives().find(p => !materialName || p.getMaterial()?.getName() === materialName);
  if (!prim) throw new Error(`no ${materialName} primitive in ${meshName}`);
  return prim;
}

/** Plain arrays of a primitive: positions, indices, and per-vertex [bone, weight] lists. */
function primData(prim, names) {
  const pos = prim.getAttribute("POSITION").getArray();
  const idx = prim.getIndices().getArray();
  const J = prim.getAttribute("JOINTS_0"), W = prim.getAttribute("WEIGHTS_0");
  const w = [];
  const j = [], ww = [];
  for (let i = 0; i < pos.length / 3; i++) {
    J.getElement(i, j);
    W.getElement(i, ww);
    w.push(weights(j.map((b, k) => [names[b], ww[k]])));
  }
  const uv = prim.getAttribute("TEXCOORD_0")?.getArray() ?? null;
  return { pos, idx, w, uv };
}

/** Keep only the triangles `keep(centroid, a, b, c)` accepts. */
function cut(prim, keep) {
  const P = prim.getAttribute("POSITION").getArray();
  const idx = prim.getIndices().getArray();
  const out = [];
  const at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  for (let t = 0; t < idx.length; t += 3) {
    const a = at(idx[t]), b = at(idx[t + 1]), c = at(idx[t + 2]);
    const m = scale(add(add(a, b), c), 1 / 3);
    if (keep(m, a, b, c)) out.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  prim.getIndices().setArray(new Uint32Array(out));
  compactPrimitive(prim);
}

/** Where the tail is tied: centre of the leather band (bind pose). */
const TIE = [0, 1.612, -0.118];

/**
 * Gather the back of Hair_Long into a tail: drawn in to the tie at the nape,
 * then hanging as a narrow bundle that stands a little off the collar.
 */
function tieBackHair(prim) {
  const P = prim.getAttribute("POSITION");
  const v = [];
  for (let i = 0; i < P.getCount(); i++) {
    P.getElement(i, v);
    const [x, y, z] = v;
    // 0 on the crown, 1 at and below the tie.
    const t = smooth(1.705, TIE[1], y);
    const below = smooth(TIE[1], 1.5, y);
    const width = lerp(1, 0.2 + 0.08 * below, t);
    const nx = x * width;
    // Toward the tie's depth, then hanging back and down from it.
    const zt = TIE[2] - 0.012 - 0.03 * below;
    const nz = lerp(z, zt + (z - TIE[2]) * 0.25, t);
    const ny = y - 0.018 * below;
    P.setElement(i, [nx, ny, nz]);
  }
}

/** The one white streak: a lock swept back from his right temple (his right is -X). */
function streakFilter(m) {
  // From the hairline over his right temple, swept back along the parting's side: a lock a few centimetres wide.
  const a = [-0.05, 1.796, 0.075], b = [-0.086, 1.742, -0.075];
  const ab = sub(b, a);
  const k = clamp(dot(sub(m, a), ab) / dot(ab, ab));
  const q = add(a, scale(ab, k));
  return len(sub(m, q)) < 0.027 + 0.008 * k && m[1] > 1.69;
}

// ---------------------------------------------------------------------------
// The body the gear is fitted to
// ---------------------------------------------------------------------------

const ZC = -0.025;
const polar = p => ({ phi: Math.atan2(Math.abs(p[0]), p[2] - ZC), r: Math.hypot(p[0], p[2] - ZC) });

/** Largest radius of `verts` round the coat's axis, per angle sample, in a height band. */
function radiusTable(verts, y, band, samples = 49, window = 0.09) {
  const out = new Float32Array(samples);
  for (let s = 0; s < samples; s++) {
    const phi = (s / (samples - 1)) * Math.PI;
    let r = 0;
    for (const p of verts) {
      if (Math.abs(p[1] - y) > band) continue;
      const q = polar(p);
      if (Math.abs(q.phi - phi) < window) r = Math.max(r, q.r);
    }
    out[s] = r;
  }
  // Fill gaps and smooth.
  for (let pass = 0; pass < 3; pass++) {
    const c = out.slice();
    for (let s = 0; s < samples; s++) {
      const a = c[Math.max(0, s - 1)], b = c[Math.min(samples - 1, s + 1)];
      out[s] = Math.max(c[s], (a + 2 * c[s] + b) / 4);
    }
  }
  return out;
}
const sampleTable = (tab, phi) => {
  const f = (clamp(phi, 0, Math.PI) / Math.PI) * (tab.length - 1);
  const i = Math.min(tab.length - 2, Math.floor(f));
  return lerp(tab[i], tab[i + 1], f - i);
};
function vertsOf(data) {
  const out = [];
  for (let i = 0; i < data.pos.length / 3; i++) out.push([data.pos[i * 3], data.pos[i * 3 + 1], data.pos[i * 3 + 2]]);
  return out;
}

// ---------------------------------------------------------------------------
// The coat skirt: two halves from the belt to below the knee, open at the
// front, vented at the back, each half on a front and a back tail chain.
// ---------------------------------------------------------------------------

const SK = { top: 1.088, hem: 0.455, vent: 0.8, cols: 14, rows: 13 };

function skirtShape(beltTab, legTabs) {
  const back = phi => (1 - Math.cos(phi)) / 2;
  return (phi, y) => {
    const t = clamp((SK.top - y) / (SK.top - SK.hem));
    const flare = (0.045 + 0.055 * back(phi)) * Math.pow(t, 1.15) + 0.01 * t;
    let r = sampleTable(beltTab, phi) - 0.006 + flare;
    // Clear the trousers and boot tops.
    const k = (1 - t) * (legTabs.length - 1);
    const i = Math.min(legTabs.length - 2, Math.floor(k));
    const leg = lerp(sampleTable(legTabs[i], phi), sampleTable(legTabs[i + 1], phi), k - i);
    if (t > 0.06) r = Math.max(r, leg + 0.03 * smooth(0.06, 0.2, t));
    return r;
  };
}
const legHeights = () => Array.from({ length: SK.rows + 1 }, (_, j) => lerp(SK.hem, SK.top, j / SK.rows));

function skirtWeights(side, phi, y, t, top) {
  const other = side === "l" ? "r" : "l";
  const front = 1 - smooth(1.0, 2.15, phi);
  const structure = 1 - smooth(0.0, 0.3, t);
  const chain2 = smooth(0.42, 0.85, t);
  const chain1 = 1 - chain2;
  const thighK = (0.12 + 0.5 * front) * smooth(0.1, 0.75, t);
  const motion = s => [
    [`thigh_${s}`, thighK],
    [`coat_f${s}_01`, (1 - thighK) * front * chain1],
    [`coat_b${s}_01`, (1 - thighK) * (1 - front) * chain1],
    [`coat_f${s}_02`, (1 - thighK) * front * chain2],
    [`coat_b${s}_02`, (1 - thighK) * (1 - front) * chain2],
  ];
  // Above the vent the two halves are one cloth down the back seam.
  const joined = smooth(Math.PI - 0.55, Math.PI, phi) * smooth(SK.vent - 0.05, SK.vent + 0.02, y);
  const m = blend([motion(side), 1 - joined / 2], [motion(other), joined / 2]);
  return blend([top, structure], [m, 1 - structure]);
}

function buildSkirt(partCoat, shape, belt) {
  const rows = SK.rows, cols = SK.cols;
  for (const side of ["l", "r"]) {
    const sx = side === "l" ? 1 : -1;
    const rect = side === "l" ? COAT.skirtL : COAT.skirtR;
    const ids = G.grid(
      partCoat,
      cols,
      rows,
      (u, v) => {
        const t = v;
        const y = lerp(SK.top, SK.hem, t);
        const open = 0.22 + 0.3 * t;
        const phi = lerp(open, Math.PI, u);
        const r = shape(phi, y);
        const p = [sx * Math.sin(phi) * r, y, ZC + Math.cos(phi) * r];
        const top = belt.nearest([sx * Math.sin(phi) * (r + 0.02), SK.top, ZC + Math.cos(phi) * (r + 0.02)]).w;
        const uu = side === "l" ? lerp(rect[0], rect[2], u) : lerp(rect[2], rect[0], u);
        return { p, uv: [uu, lerp(rect[1], rect[3], v)], w: skirtWeights(side, phi, y, t, top) };
      },
      { flip: side === "l" },
    );
    // A turned hem: one row tucked in and up, so the edge has a thickness.
    const hem = ids[rows];
    const tuck = hem.map(i => {
      const p = partCoat.pos[i];
      const q = polar(p);
      const r = q.r - 0.009;
      const np = [sx * Math.sin(q.phi) * r, p[1] + 0.006, ZC + Math.cos(q.phi) * r];
      return partCoat.vert(np, [partCoat.uv[i][0], rect[3] + 0.006], partCoat.w[i]);
    });
    for (let i = 0; i < cols; i++) {
      if (side === "l") partCoat.quad(hem[i], hem[i + 1], tuck[i + 1], tuck[i]);
      else partCoat.quad(hem[i], tuck[i], tuck[i + 1], hem[i + 1]);
    }
  }
}

// ---------------------------------------------------------------------------
// The raised collar
// ---------------------------------------------------------------------------

/** The tunic's neckline: its boundary edges near the top, as a function of angle round the neck. */
function neckline(tunic) {
  const { pos, idx } = tunic;
  const count = new Map();
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let t = 0; t < idx.length; t += 3) for (const [a, b] of [[idx[t], idx[t + 1]], [idx[t + 1], idx[t + 2]], [idx[t + 2], idx[t]]]) count.set(key(a, b), (count.get(key(a, b)) ?? 0) + 1);
  const pts = [];
  for (const [k, c] of count) {
    if (c !== 1) continue;
    for (const i of k.split("_").map(Number)) {
      const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
      if (p[1] > 1.45 && Math.abs(p[0]) < 0.14) pts.push(p);
    }
  }
  const NC = [0, 0, -0.035];
  return phi => {
    // phi 0 = front, increasing toward his left (+X), round the back.
    let best = null, bestD = Infinity;
    for (const p of pts) {
      const a = Math.atan2(p[0], p[2] - NC[2]);
      let d = Math.abs(Math.atan2(Math.sin(a - phi), Math.cos(a - phi)));
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };
}

function buildCollar(partCoat, neck, tunicSurface) {
  const OPEN = 0.4;
  const cols = 22, rows = 4;
  const NC = [0, 0, -0.035];
  const ring = [];
  for (let i = 0; i <= cols; i++) {
    const phi = lerp(OPEN, Math.PI * 2 - OPEN, i / cols);
    const p = neck(phi);
    ring.push({ phi, p });
  }
  // Smooth the base ring (the boundary is ragged).
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < ring.length - 1; i++) ring[i].p = scale(add(add(ring[i - 1].p, ring[i + 1].p), scale(ring[i].p, 2)), 0.25);
  }
  G.grid(
    partCoat,
    cols,
    rows,
    (u, v, i) => {
      const { phi, p } = ring[i];
      const out = norm([p[0] - NC[0], 0, p[2] - NC[2]]);
      const backness = (1 - Math.cos(phi)) / 2;
      const front = 1 - backness;
      const h = 0.074 + 0.022 * backness;
      const flare = (0.022 + 0.02 * front * front) * Math.pow(v, 1.3);
      let q = add(add(p, scale(out, 0.011 + flare)), [0, -0.014 + (h + 0.008) * v, 0]);
      // The top folds over a little: a rolled edge.
      if (v === 1) q = add(q, add(scale(out, 0.008), [0, -0.006, 0]));
      const base = tunicSurface.nearest(p).w;
      const top = weights([["neck_01", 0.35], ["spine_03", 0.65]]);
      const w = blend([base, 1 - 0.6 * smooth(0, 1, v)], [top, 0.6 * smooth(0, 1, v)]);
      return { p: q, uv: [lerp(COAT.collar[0], COAT.collar[2], u), lerp(COAT.collar[3], COAT.collar[1], v)], w };
    },
    { flip: true },
  );
}

// ---------------------------------------------------------------------------
// Harness, Wayglass, ring
// ---------------------------------------------------------------------------

function strapGuides(sx) {
  // Over the left shoulder for sx = 1, the right for -1: hip -> chest cross -> shoulder -> back cross -> hip.
  const m = p => [p[0] * sx, p[1], p[2]];
  return [
    [-0.115, 1.125, 0.3],
    [-0.06, 1.22, 0.3],
    [-0.006, 1.315, 0.3],
    [0.07, 1.42, 0.3],
    [0.11, 1.5, 0.2],
    [0.12, 1.62, -0.03],
    [0.11, 1.5, -0.3],
    [0.06, 1.41, -0.35],
    [0.0, 1.31, -0.35],
    [-0.06, 1.22, -0.35],
    [-0.115, 1.125, -0.35],
  ].map(m);
}

function torus(part, centre, axis, R, r, sides, rings, rect, w) {
  const [a, b] = G.basis(norm(axis));
  const n = norm(axis);
  return G.grid(
    part,
    rings,
    sides,
    (u, v) => {
      const A = u * Math.PI * 2, B = v * Math.PI * 2;
      const dir = add(scale(a, Math.cos(A)), scale(b, Math.sin(A)));
      const p = add(centre, add(scale(dir, R + r * Math.cos(B)), scale(n, r * Math.sin(B))));
      return { p, uv: [lerp(rect[0], rect[2], u), lerp(rect[1], rect[3], v)], w, n: add(scale(dir, Math.cos(B)), scale(n, Math.sin(B))) };
    },
    { wrapU: false, flip: false },
  );
}

const WG = 1.14;
function buildWayglass(gear, lens, at, normal, w) {
  const up = norm(sub([0, 1, 0], scale(normal, dot([0, 1, 0], normal))));
  const k = WG;
  // Case and bezel, back plate to the glass.
  G.lathe(gear, at, normal, [[0.0005, -0.004], [0.034, -0.004], [0.041, 0.0], [0.045, 0.007], [0.044, 0.013], [0.039, 0.018], [0.035, 0.0175]].map(([r, h]) => [r * k, h]), 18, GEAR.bezel, w, { ref: up });
  // The glass dome, its face mapped flat (the compass card painted under the glass).
  const first = lens.count;
  G.lathe(lens, at, normal, [[0.0352, 0.017], [0.03, 0.0215], [0.02, 0.0255], [0.0005, 0.0275]].map(([r, h]) => [r * k, h]), 18, [0, 0, 1, 1], w, { ref: up });
  const side = cross(up, normal);
  const R = 0.0352 * k;
  for (let i = first; i < lens.count; i++) {
    const d = sub(lens.pos[i], at);
    lens.uv[i] = [0.5 + (0.5 * dot(d, side)) / R, 0.5 - (0.5 * dot(d, up)) / R];
  }
  // The bail the harness rings through.
  const bail = add(at, add(scale(up, 0.05 * k), scale(normal, 0.004)));
  torus(gear, bail, cross(up, normal), 0.0085, 0.0028, 5, 8, GEAR.brass, w);
  // A short stem from case to bail.
  G.tube(gear, [add(at, add(scale(up, 0.043 * k), scale(normal, 0.006))), add(bail, scale(up, -0.006))], 6, () => ({ r: [0.004, 0.004], w }), GEAR.brass);
}

/**
 * The Wayglass' face: storm-green sea glass over a brass compass rose, the
 * needle's north point lit. Albedo and a glow map (emission), 256 px.
 */
async function paintWayglass(size = 256) {
  const albedo = Buffer.alloc(size * size * 3);
  const glow = Buffer.alloc(size * size * 3);
  const TEAL_DEEP = [0.015, 0.075, 0.09], TEAL = [0.07, 0.3, 0.31], FOAM = [0.42, 0.7, 0.63], BRASS = [0.86, 0.71, 0.42], BRASS_D = [0.52, 0.38, 0.17];
  const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size) * 2 - 1, y = 1 - ((j + 0.5) / size) * 2;
      const r = Math.hypot(x, y), th = Math.atan2(x, y);
      // Glass: deep at the rim, lighter where the light pools, with a rolling sea band low in the glass.
      let c = mixc(TEAL_DEEP, TEAL, G.smooth(1.0, 0.25, r) * (0.75 + 0.25 * y));
      const wave = -0.28 + 0.07 * Math.sin(x * 7.5 + 0.6) + 0.035 * Math.sin(x * 17 + 2.1);
      const sea = G.smooth(wave + 0.03, wave - 0.05, y);
      c = mixc(c, mixc(TEAL_DEEP, TEAL, 0.55), sea * 0.6);
      const crest = Math.exp(-Math.pow((y - wave) / 0.022, 2)) * (0.5 + 0.5 * Math.sin(x * 23));
      c = mixc(c, FOAM, crest * 0.7 * (r < 0.9 ? 1 : 0));
      let g = mixc([0, 0, 0], [0.08, 0.42, 0.38], G.smooth(0.95, 0.1, r) * 0.75 + crest * 0.4);
      // Ticks round the card.
      const tick = r > 0.84 && r < 0.92 && Math.abs(((th / (Math.PI / 12)) % 1 + 1) % 1 - 0.5) > 0.42;
      if (tick || (r > 0.92 && r < 0.95)) c = mixc(c, BRASS, 0.85);
      // The rose: four long points, four short, each split light and dark.
      const card = ((th % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
      const dLong = Math.min(card, Math.PI / 2 - card);
      const diag = ((th + Math.PI / 4) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2);
      const dShort = Math.min(diag, Math.PI / 2 - diag);
      const longR = 0.8 * Math.max(0, 1 - dLong / 0.19), shortR = 0.5 * Math.max(0, 1 - dShort / 0.2);
      const inLong = r < longR, inShort = r < shortR && !inLong;
      if (inLong || inShort || r < 0.07) {
        const split = Math.sin(4 * th) > 0 ? 1 : 0;
        c = mixc(BRASS_D, BRASS, inShort ? 0.35 + 0.3 * split : 0.5 + 0.5 * split);
        // North (up the card) glows: the Wayglass points the way.
        const north = inLong && Math.abs(th) < 0.2 && y > 0;
        if (north) {
          c = mixc(c, [0.62, 0.95, 0.86], 0.55);
          g = mixc(g, [0.3, 0.95, 0.8], 0.85);
        }
      }
      // A soft window-light reflection, top left.
      const hl = Math.exp(-(Math.pow((x + 0.38) / 0.22, 2) + Math.pow((y - 0.42) / 0.12, 2)));
      c = mixc(c, [0.92, 0.97, 0.95], hl * 0.35);
      const o = (j * size + i) * 3;
      for (let d = 0; d < 3; d++) {
        albedo[o + d] = Math.round(255 * Math.pow(Math.min(1, Math.max(0, c[d])), 1 / 2.2));
        glow[o + d] = Math.round(255 * Math.pow(Math.min(1, Math.max(0, g[d])), 1 / 2.2));
      }
    }
  }
  const raw = { raw: { width: size, height: size, channels: 3 } };
  return { albedo: await sharp(albedo, raw).png().toBuffer(), glow: await sharp(glow, raw).png().toBuffer() };
}

// ---------------------------------------------------------------------------
// The ship-wheel buckler (left forearm), the rope wraps, the sword
// ---------------------------------------------------------------------------

/** Forearm cross-sections from the skin: centre (y, z) and half extents, per x. */
function forearmRings(skin, side) {
  const sx = side === "l" ? 1 : -1;
  const xs = [];
  for (let k = 0; k <= 11; k++) xs.push(lerp(0.505, 0.692, k / 11));
  const P = skin.pos, I = skin.idx;
  return xs.map(x => {
    // The cross-section: where the skin's triangle edges cross the plane through x.
    let y0 = 9, y1 = -9, z0 = 9, z1 = -9;
    for (let t = 0; t < I.length; t += 3) {
      for (const [a, b] of [[I[t], I[t + 1]], [I[t + 1], I[t + 2]], [I[t + 2], I[t]]]) {
        const xa = P[a * 3] * sx, xb = P[b * 3] * sx;
        if ((xa - x) * (xb - x) > 0 || xa === xb) continue;
        const k = (x - xa) / (xb - xa);
        const py = lerp(P[a * 3 + 1], P[b * 3 + 1], k), pz = lerp(P[a * 3 + 2], P[b * 3 + 2], k);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
        z0 = Math.min(z0, pz);
        z1 = Math.max(z1, pz);
      }
    }
    if (y0 > y1) throw new Error(`no forearm section at x=${x}`);
    return { x: x * sx, yc: (y0 + y1) / 2, zc: (z0 + z1) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 };
  });
}

function buildRope(gear, rings, side) {
  const path = rings.map(r => [r.x, r.yc, r.zc]);
  G.tube(
    gear,
    path,
    10,
    (t, k) => {
      const r = rings[k];
      const ridge = k % 2 ? 0.0028 : 0;
      const x = Math.abs(r.x);
      const hand = smooth(0.64, 0.7, x) * 0.45;
      return { r: [r.hy + 0.0065 + ridge, r.hz + 0.0065 + ridge], w: weights([[`lowerarm_${side}`, 1 - hand], [`hand_${side}`, hand]]) };
    },
    GEAR.rope,
    { twist: [0, 1, 0] },
  );
}

function buildBuckler(gear, rings) {
  // Over the middle of the left forearm's back (up in the bind pose; outward when the arm hangs).
  const mid = rings[Math.round(rings.length * 0.42)];
  const c = [mid.x, mid.yc + mid.hy + 0.0065 + 0.0028 + 0.006, mid.zc - 0.01];
  const w = weights([["buckler_l", 1]]);
  const n = [0, 1, 0];
  const planar = (ids, rect, R) => {
    for (const row of ids) for (const i of row) {
      const p = gear.pos[i];
      gear.uv[i] = [lerp(rect[0], rect[2], 0.5 + (p[0] - c[0]) / (2 * R)), lerp(rect[1], rect[3], 0.5 + (p[2] - c[2]) / (2 * R))];
    }
  };
  // The face: planks under a shallow dome.
  const face = G.lathe(gear, c, n, [[0.0005, 0], [0.122, 0], [0.126, 0.005], [0.126, 0.014], [0.118, 0.018], [0.07, 0.022], [0.0005, 0.024]], 18, GEAR.wood, w);
  planar(face, GEAR.wood, 0.13);
  // The wheel's rim, banded in brass.
  torus(gear, add(c, [0, 0.013, 0]), n, 0.127, 0.0095, 5, 20, GEAR.brass, w);
  const R0 = 0.033, R1 = 0.12;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const d = [Math.cos(a), 0, Math.sin(a)];
    // Spokes across the face.
    G.beam(gear, add(c, add(scale(d, R0), [0, 0.022, 0])), add(c, add(scale(d, R1), [0, 0.017, 0])), n, [0.016, 0.009], GEAR.turned, w);
    // Turned handles beyond the rim.
    const h0 = add(c, add(scale(d, 0.13), [0, 0.013, 0]));
    const pts = [0, 0.4, 0.8, 1].map(t => add(h0, scale(d, t * 0.058)));
    G.tube(gear, pts, 5, t => ({ r: Array(2).fill(0.0075 + 0.004 * Math.sin(t * Math.PI) + (t > 0.85 ? 0.003 : 0)), w }), GEAR.turned, { caps: true });
  }
  // The brass boss.
  G.lathe(gear, add(c, [0, 0.021, 0]), n, [[0.04, 0], [0.04, 0.005], [0.031, 0.014], [0.014, 0.02], [0.0005, 0.021]], 12, GEAR.brass, w);
  return c;
}

function buildSword(gear, shape) {
  const w = weights([["scabbard_l", 1]]);
  // The scabbard hangs from the left hip across the coat, outside it, and trails back.
  const N = 10;
  const path = [];
  for (let k = 0; k < N; k++) {
    const t = k / (N - 1);
    const y = lerp(1.04, 0.43, t);
    const phi = lerp(1.12, 2.08, Math.pow(t, 0.9));
    const r = shape(phi, y) + 0.032 + 0.01 * t;
    path.push([Math.sin(phi) * r, y, ZC + Math.cos(phi) * r]);
  }
  const outward0 = norm([path[0][0], 0, path[0][2] - ZC]);
  G.tube(gear, path, 7, t => ({ r: [0.0095 - 0.003 * t, 0.024 - 0.011 * Math.pow(t, 1.6)], w }), GEAR.scabbard, { twist: outward0, caps: true });
  // Brass throat and chape.
  const throat = [path[0], G.mix(path[0], path[1], 0.6)];
  G.tube(gear, throat, 8, () => ({ r: [0.0118, 0.0265], w }), GEAR.brass, { twist: outward0 });
  const chape = [G.mix(path[N - 2], path[N - 1], 0.2), path[N - 1]];
  G.tube(gear, chape, 8, t => ({ r: [0.0085 - 0.002 * t, 0.0165 - 0.006 * t], w }), GEAR.brass, { twist: outward0, caps: true });
  // The hilt continues the curve up and forward from the throat (on its own bone: a scene may draw the blade).
  const hw = weights([["sword_hilt_l", 1]]);
  const dir = norm(sub(path[0], path[1]));
  const guard = add(path[0], scale(dir, 0.004));
  G.lathe(gear, guard, dir, [[0.0005, -0.003], [0.03, -0.003], [0.032, 0.0], [0.03, 0.004], [0.0005, 0.004]], 12, GEAR.brass, hw, { ref: outward0 });
  const gripEnd = add(guard, scale(dir, 0.105));
  const grip = [0, 0.33, 0.66, 1].map(t => G.mix(add(guard, scale(dir, 0.006)), gripEnd, t));
  G.tube(gear, grip, 8, t => ({ r: Array(2).fill(0.0125 + 0.002 * Math.sin(t * Math.PI)), w: hw }), GEAR.grip);
  G.lathe(gear, gripEnd, dir, [[0.0005, -0.002], [0.014, -0.002], [0.017, 0.006], [0.013, 0.015], [0.0005, 0.018]], 10, GEAR.brass, hw, { ref: outward0 });
  // A knuckle bow from the guard's front to the pommel, on the outer side.
  const bow = [0, 0.25, 0.5, 0.75, 1].map(t => add(G.mix(add(guard, scale(outward0, 0.026)), add(gripEnd, scale(outward0, 0.008)), t), scale(outward0, 0.022 * Math.sin(t * Math.PI))));
  G.tube(gear, bow, 6, () => ({ r: [0.0042, 0.0042], w: hw }), GEAR.brass);
  return path;
}

// ---------------------------------------------------------------------------
// Turning built parts into glTF
// ---------------------------------------------------------------------------

function addBones(doc) {
  const skin = doc.getRoot().listSkins()[0];
  const joints = skin.listJoints();
  const byName = new Map(joints.map(j => [j.getName(), j]));
  const ibm = skin.getInverseBindMatrices();
  const old = ibm.getArray();
  const added = [];
  for (const b of ADDED_BONES) {
    const parent = byName.get(b.parent);
    const parentWorld = new THREE.Matrix4().fromArray(parent.getWorldMatrix());
    const world = new THREE.Matrix4().makeTranslation(b.at[0], b.at[1], b.at[2]);
    const local = parentWorld.clone().invert().multiply(world);
    const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    local.decompose(t, q, s);
    const node = doc.createNode(b.name).setTranslation(t.toArray()).setRotation(q.toArray()).setScale(s.toArray());
    parent.addChild(node);
    skin.addJoint(node);
    byName.set(b.name, node);
    added.push(world.clone().invert().toArray());
  }
  const next = new Float32Array(old.length + added.length * 16);
  next.set(old);
  added.forEach((m, k) => next.set(m, old.length + k * 16));
  ibm.setArray(next);
  return skin.listJoints().map(j => j.getName());
}

function addMesh(doc, part, material, names) {
  part.smoothNormals();
  const n = part.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2), J = new Uint16Array(n * 4), W = new Float32Array(n * 4);
  const index = new Map(names.map((name, i) => [name, i]));
  for (let i = 0; i < n; i++) {
    P.set(part.pos[i], i * 3);
    N.set(part.nrm[i], i * 3);
    UV.set(part.uv[i], i * 2);
    part.w[i].forEach(([b, w], k) => {
      if (!index.has(b)) throw new Error(`${part.name}: no bone ${b}`);
      J[i * 4 + k] = index.get(b);
      W[i * 4 + k] = w;
    });
  }
  const buffer = doc.getRoot().listBuffers()[0];
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", acc("VEC3", P))
    .setAttribute("NORMAL", acc("VEC3", N))
    .setAttribute("TEXCOORD_0", acc("VEC2", UV))
    .setAttribute("JOINTS_0", acc("VEC4", J))
    .setAttribute("WEIGHTS_0", acc("VEC4", W))
    .setIndices(acc("SCALAR", new Uint32Array(part.idx)))
    .setMaterial(material);
  const mesh = doc.createMesh(part.name).addPrimitive(prim);
  const skin = doc.getRoot().listSkins()[0];
  const armature = skin.listJoints()[0].getParentNode();
  const node = doc.createNode(part.name).setMesh(mesh).setSkin(skin);
  armature.addChild(node);
  return prim;
}

function texture(doc, name, png) {
  return doc.createTexture(name).setImage(png).setMimeType("image/png");
}

function pbr(doc, name, maps, { doubleSided = false } = {}) {
  const m = doc.createMaterial(name).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(1).setMetallicFactor(1).setDoubleSided(doubleSided);
  m.setBaseColorTexture(texture(doc, `${name}_BaseColor`, maps.albedo));
  m.setNormalTexture(texture(doc, `${name}_Normal`, maps.normal));
  const orm = texture(doc, `${name}_ORM`, maps.orm);
  m.setMetallicRoughnessTexture(orm).setOcclusionTexture(orm);
  return m;
}

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------

async function rawImage(bytes, size) {
  const { data } = await sharp(Buffer.from(bytes)).resize(size, size, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return data;
}

/**
 * Repaint the Peasant atlas as Kael's clothes: the tunic and sleeves become
 * the coat's indigo wool (its toggles and buckle brass, the belt leather),
 * the trousers charcoal, the boots salt-stained dark leather. The atlas's own
 * shading and wrinkle normals are kept; what lies where comes from
 * rasterising each part's UV triangles with its bind-pose positions.
 */
async function paintCloth(material, parts, size) {
  const albedo = await rawImage(material.getBaseColorTexture().getImage(), size);
  const ormIn = await rawImage(material.getMetallicRoughnessTexture().getImage(), size);
  const normal = await rawImage(material.getNormalTexture().getImage(), size);
  const { tag, pos } = T.rasterise(size, parts);
  const c = new T.Canvas(size);
  c.normalOverride = new Uint8Array(normal);
  const lumOf = i => (0.3 * albedo[i * 3] + 0.59 * albedo[i * 3 + 1] + 0.11 * albedo[i * 3 + 2]) / 255;
  const satOf = i => {
    const r = albedo[i * 3], g = albedo[i * 3 + 1], b = albedo[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    return mx ? (mx - mn) / mx : 0;
  };
  const S = size;
  for (let i = 0; i < S * S; i++) {
    const t = tag[i];
    const ao = ormIn[i * 3] / 255;
    c.ao[i] = ao;
    if (t < 0) {
      for (let k = 0; k < 3; k++) c.col[i * 3 + k] = albedo[i * 3 + k] / 255;
      continue;
    }
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const lum = lumOf(i), sat = satOf(i);
    const metal = ormIn[i * 3 + 2] / 255 > 0.5;
    const x = i % S, y = Math.floor(i / S);
    let out;
    if (t === 0 || t === 1) {
      const belt = t === 0 && lum < 0.33 && p[1] > 1.035 && p[1] < 1.13;
      if (metal) {
        out = T.brass(p, 0.3);
        out.c = out.c.map(v => v * clamp(0.75 + lum * 0.8, 0.7, 1.25));
      } else if (belt) {
        out = T.leather(p, 11, 0.9);
        out.c = out.c.map(v => v * clamp(lum / 0.22, 0.7, 1.3));
      } else if (lum > 0.36 || sat < 0.3) {
        // The wool: the tunic's cloth, shoulders and sleeves; the old trims become dark piping.
        const salt = 0.22 + 0.25 * smooth(1.25, 1.0, p[1]) + (t === 1 ? 0.25 * smooth(0.35, 0.52, Math.abs(p[0])) : 0);
        out = T.wool(p, x, y, salt);
        const shade = clamp(lum / 0.68, 0.62, 1.22);
        out.c = out.c.map(v => v * shade);
      } else {
        out = T.wool(p, x, y, 0.15);
        out.c = T.mix3(out.c, T.INDIGO_DARK, 0.55).map(v => v * clamp(lum / 0.2, 0.7, 1.2));
        out.r = 0.82;
      }
    } else if (t === 2) {
      out = T.wool(p, x * 1.3, y * 1.3, 0.12, 7);
      const base = [0.13, 0.115, 0.105];
      out.c = T.mix3(base, out.c, 0.12).map(v => v * clamp(lum / 0.2, 0.65, 1.3) * (0.92 + 0.16 * T.fbm(p[0] * 30, p[1] * 30, p[2] * 30, 3, 5)));
      out.r = 0.92;
    } else {
      // Boots: oiled dark leather, salt tide-lines toward the toe.
      out = T.leather(p, 13, 0.62);
      const gaiter = sat > 0.35 && lum > 0.35;
      out.c = out.c.map(v => v * clamp(lum / (gaiter ? 0.5 : 0.3), 0.6, 1.25) * (gaiter ? 0.95 : 1));
      const tide = smooth(0.12, 0.02, p[1]) * smooth(0.35, 0.7, T.fbm(p[0] * 20, p[1] * 40, p[2] * 20, 4, 9));
      out.c = T.mix3(out.c, T.SALT.map(v => v * 0.7), 0.45 * tide);
      if (metal) out = { c: [0.2, 0.2, 0.21], r: 0.5, m: 1 };
    }
    c.col.set(out.c, i * 3);
    c.rough[i] = out.r ?? 0.9;
    c.metal[i] = out.m ?? 0;
  }
  return c.encode();
}

/** The skirt and collar: indigo wool, hem band, facings, a pocket flap a side, salt at the hem. */
async function paintCoat(size) {
  const c = new T.Canvas(size);
  const S = size;
  const seam = (d, width) => 1 - smooth(0, width, Math.abs(d));
  c.paint([0, 0, 1, 1], (u, v, x, y) => {
    const inSkirt = v < 0.85;
    const p = [u * 1.3, v * 0.75, inSkirt ? 0 : 2];
    const hemV = 0.84;
    const toHem = inSkirt ? clamp(v / hemV) : 0;
    const salt = inSkirt ? 0.12 + 0.55 * Math.pow(toHem, 3) : 0.3;
    const o = T.wool(p, x, y, salt);
    let h = o.h;
    let col = o.c;
    if (inSkirt) {
      // Hem band (a turned hem, 3 cm) with its stitch line.
      const band = smooth(hemV - 0.05, hemV - 0.045, v);
      col = T.mix3(col, T.INDIGO_DARK, 0.35 * band);
      h -= 0.25 * seam(v - (hemV - 0.047), 0.004);
      const stitch = seam(v - (hemV - 0.04), 0.0025) * (Math.sin(u * S * 0.9) > 0 ? 1 : 0.3);
      h -= 0.15 * stitch;
      // Front facings at the outer edges, side seams, the back vent.
      for (const e of [0.0, 1.0]) {
        const d = Math.abs(u - e);
        const facing = 1 - smooth(0.018, 0.024, d);
        col = T.mix3(col, T.INDIGO_DARK, 0.3 * facing);
        h -= 0.2 * seam(d - 0.021, 0.003);
      }
      for (const s of [0.25, 0.75]) h -= 0.3 * seam(u - s, 0.003);
      h -= 0.35 * seam(u - 0.5, 0.003) * smooth(0.3, 0.36, v);
      // Pocket flaps with a brass button, one each hip.
      for (const pu of [0.17, 0.83]) {
        const du = (u - pu) / 0.075, dv = (v - 0.16) / 0.04;
        const inFlap = Math.abs(du) < 1 && dv > -1 && dv < 1 - 0.3 * du * du;
        if (inFlap) {
          col = col.map(k => k * 0.9);
          h += 0.12;
          const edge = Math.min(1 - Math.abs(du), dv + 1, 1 - 0.3 * du * du - dv);
          h -= 0.3 * (1 - smooth(0, 0.08, edge));
        }
        const bd = Math.hypot((u - pu) * 2, v - 0.185) / 0.011;
        if (bd < 1) {
          const b = T.brass([u * 3, v * 3, 1], 0.4);
          return { c: b.c, h: 0.6 + 0.35 * Math.sqrt(1 - bd * bd), r: b.r, m: b.m };
        }
      }
    } else {
      // Collar: a stitched band along the top edge and a seam at the base.
      const cv = (v - 0.86) / 0.135;
      h -= 0.3 * seam(cv - 0.12, 0.02) + 0.2 * seam(cv - 0.85, 0.02);
      col = T.mix3(col, T.INDIGO_DARK, 0.25 * smooth(0.9, 1, cv));
    }
    return { c: col, h, r: o.r, m: 0 };
  });
  return c.encode({ normalStrength: 3.2 });
}

async function paintGear(size) {
  const c = new T.Canvas(size);
  const rel = (rect, u, v) => [lerp(rect[0], rect[2], u), lerp(rect[1], rect[3], v)];
  // Strap leather: stitched edges, tiles along v.
  c.paint(GEAR.strap, (u, v) => {
    const p = [u * 0.04, v * 0.6, 0.3];
    const o = T.leather(p, 11, 0.95);
    const edge = 1 - Math.min(u, 1 - u) * 2;
    const stitch = (1 - smooth(0.0, 0.03, Math.abs(Math.min(u, 1 - u) - 0.14))) * (Math.sin(v * 220) > 0 ? 1 : 0);
    return { c: o.c.map(k => k * (1 - 0.25 * smooth(0.7, 1, edge)) * (1 - 0.3 * stitch)), h: o.h - 0.3 * smooth(0.75, 1, edge) - 0.2 * stitch, r: o.r, m: 0 };
  });
  c.paint(GEAR.rope, (u, v) => T.rope(u, v, 18));
  c.paint(GEAR.scabbard, (u, v) => {
    const o = T.leather([u * 0.06, v * 0.8, 0.7], 17, 0.7);
    const seamLine = 1 - smooth(0, 0.04, Math.abs(u - 0.5));
    return { c: o.c.map(k => k * (1 - 0.35 * seamLine)), h: o.h - 0.3 * seamLine, r: o.r, m: 0 };
  });
  c.paint(GEAR.wood, (u, v) => {
    const o = T.wood(u, v, 51, 7);
    // Weathered more toward the rim.
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    o.c = T.mix3(o.c, [0.42, 0.4, 0.37], 0.25 * smooth(0.6, 1, r));
    return o;
  });
  c.paint(GEAR.turned, (u, v) => {
    const g = T.fbm(u * 4, v * 40, 2, 4, 61);
    const col = T.mix3(T.srgb(0x3a281b), T.srgb(0x6b4b31), g);
    return { c: col, h: 0.5 + 0.2 * g, r: 0.6, m: 0 };
  });
  c.paint(GEAR.brass, (u, v) => T.brass([u * 0.3, v * 0.3, 0], 0.2));
  c.paint(GEAR.bezel, (u, v) => {
    const o = T.brass([u * 0.2, v * 0.2, 4], 0.45);
    // Knurled bezel: fine ridges round the case.
    const knurl = Math.sin(u * Math.PI * 2 * 60) * 0.5 + 0.5;
    const ridge = smooth(0.45, 0.75, v);
    return { c: o.c.map(k => k * (0.92 + 0.12 * knurl * ridge)), h: o.h + 0.25 * knurl * ridge, r: o.r, m: o.m };
  });
  c.paint(GEAR.grip, (u, v) => {
    // A cord-wrapped grip.
    const s = (u * 1 + v * 6) % 1;
    const g = Math.pow(Math.abs(Math.sin(s * Math.PI * 2)), 0.6);
    const col = T.mix3(T.srgb(0x1f1813), T.srgb(0x5a4632), g * 0.8);
    return { c: col, h: 0.3 + 0.6 * g, r: 0.75, m: 0 };
  });
  void rel;
  return c.encode({ normalStrength: 3.5 });
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

/** Triangle targets per source mesh for the full model (meshoptimizer, error-bounded). */
const REDUCE = {
  Male_Peasant_Feet: [0.4, 0.008],
  Male_Peasant_Body: [0.58, 0.006],
  "Male_Peasant_Arms:MI_Kael_Cloth": [0.55, 0.006],
  "Male_Peasant_Arms:MI_Regular_Male": [0.3, 0.007],
  Male_Peasant_Legs: [0.8, 0.005],
  // The head (Superhero_Male's), brows, eyes, the crown, the tail, the beard.
  "Sphere.005_Retopology.004": [0.78, 0.0022],
  Face: [0.5, 0.012],
  "Face.001": [0.45, 0.006],
  "Plane.002": [0.75, 0.004],
  Hair_Long: [0.62, 0.005],
  "Plane.006": [0.55, 0.005],
  Kael_Gear: [0.82, 0.0015],
};

export async function buildKael(lod) {
  const doc = await readGltf(part("Male_Peasant_Body"));
  for (const name of ["Male_Peasant_Arms", "Male_Peasant_Legs", "Male_Peasant_Feet"]) await addPart(doc, { file: part(name), nodes: null });
  await addPart(doc, { file: FILES.baseMale, nodes: ["SuperHero_Male"], headOnly: true });
  await addPart(doc, { file: FILES.baseMale, nodes: ["Eyes", "Eyebrows"] });
  await addPart(doc, { file: FILES.hair("Hair_SimpleParted"), nodes: null });
  await addPart(doc, { file: FILES.hair("Hair_Long"), nodes: null });
  await addPart(doc, { file: FILES.hair("Hair_Beard"), nodes: null });
  // Each part brought its own copy of the shared materials: one of each from here on.
  await doc.transform(dedup());
  {
    const first = new Map();
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const m = prim.getMaterial();
        if (!m) continue;
        if (!first.has(m.getName())) first.set(m.getName(), m);
        prim.setMaterial(first.get(m.getName()));
      }
    }
    await doc.transform(prune());
  }
  let names = jointNames(doc);

  // --- Cut and shape the source meshes --------------------------------------
  const tunicPrim = primOf(doc, "Male_Peasant_Body");
  cut(tunicPrim, m => m[1] > 1.045);
  const sleevePrim = primOf(doc, "Male_Peasant_Arms", "MI_Peasant");
  const skinPrim = primOf(doc, "Male_Peasant_Arms", "MI_Regular_Male");
  const forearm = primData(skinPrim, names);
  cut(skinPrim, m => Math.abs(m[0]) > 0.655);
  const legsPrim = primOf(doc, "Male_Peasant_Legs");
  const feetPrim = primOf(doc, "Male_Peasant_Feet");
  // The crown is Hair_SimpleParted; Hair_Long gives only its back, gathered into the tail.
  const tailPrim = primOf(doc, "Hair_Long");
  cut(tailPrim, m => m[2] < -0.045 && m[1] < 1.71);
  tieBackHair(tailPrim);
  const hairPrim = primOf(doc, "Plane.002");

  const tunic = primData(tunicPrim, names);
  const sleeves = primData(sleevePrim, names);
  const legs = primData(legsPrim, names);
  const feet = primData(feetPrim, names);
  const tunicSurface = new G.Surface([tunic]);
  const belt = tunicSurface;

  // --- Bones ------------------------------------------------------------------
  names = addBones(doc);

  // --- Generated parts --------------------------------------------------------
  const coat = new G.Part("Kael_Coat");
  const gear = new G.Part("Kael_Gear");
  const lens = new G.Part("Kael_Wayglass");

  const tunicVerts = vertsOf(tunic);
  const legVerts = [...vertsOf(legs), ...vertsOf(feet)];
  const beltTab = radiusTable(tunicVerts, 1.08, 0.022);
  const legTabs = legHeights().map(y => radiusTable(legVerts, y, 0.035));
  const shape = skirtShape(beltTab, legTabs);
  buildSkirt(coat, shape, belt);
  buildCollar(coat, neckline(tunic), tunicSurface);

  // Harness: two straps crossing at the Wayglass in front and at a ring behind.
  const torsoOnly = (a, b, c) => Math.abs(a[0]) < 0.2 && a[1] > 1.08;
  G.strap(gear, tunicSurface, strapGuides(1), { width: 0.034, lift: 0.004, thick: 0.0045, step: 0.036, uvRect: GEAR.strap, filter: torsoOnly });
  G.strap(gear, tunicSurface, strapGuides(-1), { width: 0.034, lift: 0.0088, thick: 0.0045, step: 0.036, uvRect: GEAR.strap, filter: torsoOnly });
  // The Wayglass at the strap cross, stood off the chest so its rim clears the pecs. It is tipped
  // up 14 degrees, like a medallion on the slope of the chest: the run leans him 30-40 degrees
  // forward, and a disc facing level at rest would show the floor its face mid-stride.
  const chest = tunicSurface.nearest([0, 1.318, 0.3], torsoOnly);
  const chestN = norm([chest.n[0] * 0.3, 0.25, 0.97]);
  const wgUp = norm(sub([0, 1, 0], scale(chestN, chestN[1])));
  const wgSide = cross(wgUp, chestN);
  let clear = 0;
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    const rim = add(chest.p, add(scale(wgSide, Math.cos(ang) * 0.045 * WG), scale(wgUp, Math.sin(ang) * 0.045 * WG)));
    const s0 = tunicSurface.nearest(rim, torsoOnly);
    clear = Math.max(clear, dot(sub(s0.p, rim), chestN));
  }
  buildWayglass(gear, lens, add(chest.p, scale(chestN, clear + 0.009)), chestN, weights([["spine_03", 0.85], ["spine_02", 0.15]]));
  // Brass toggles down the coat's front, above and below the Wayglass.
  for (const y of [1.155, 1.215, 1.415, 1.47]) {
    const s0 = tunicSurface.nearest([0, y, 0.3], torsoOnly);
    const side = norm(cross([0, 1, 0], s0.n));
    const at = add(s0.p, scale(s0.n, 0.006));
    G.tube(gear, [add(at, scale(side, -0.021)), add(at, scale(side, 0)), add(at, scale(side, 0.021))], 5, t => ({ r: Array(2).fill(0.0042 + 0.0016 * Math.sin(t * Math.PI)), w: s0.w }), GEAR.brass, { caps: true });
  }
  // The leather tie round the tail.
  G.tube(gear, [add(TIE, [0, 0.012, 0.004]), add(TIE, [0, -0.012, -0.004])], 9, () => ({ r: [0.026, 0.02], w: weights([["Head", 1]]) }), GEAR.strap, { twist: [1, 0, 0], caps: true });
  const backX = tunicSurface.nearest([0, 1.31, -0.35], torsoOnly);
  torus(gear, add(backX.p, scale(backX.n, 0.016)), backX.n, 0.017, 0.0042, 6, 14, GEAR.brass, backX.w);

  const ringsL = forearmRings(forearm, "l");
  const ringsR = forearmRings(forearm, "r");
  buildRope(gear, ringsL, "l");
  buildRope(gear, ringsR, "r");
  buildBuckler(gear, ringsL);
  buildSword(gear, shape);

  // --- Materials --------------------------------------------------------------
  const size = lod.texture;
  const peasant = doc.getRoot().listMaterials().find(m => m.getName() === "MI_Peasant");
  const tagged = [
    [tunicPrim, 0],
    [sleevePrim, 1],
    [legsPrim, 2],
    [feetPrim, 3],
  ].map(([prim, tag]) => ({ uv: prim.getAttribute("TEXCOORD_0").getArray(), p: prim.getAttribute("POSITION").getArray(), idx: prim.getIndices().getArray(), tag }));
  const cloth = await paintCloth(peasant, tagged, size);
  peasant.setName("MI_Kael_Cloth");
  peasant.getBaseColorTexture().setImage(cloth.albedo).setMimeType("image/png");
  peasant.getNormalTexture().setImage(cloth.normal).setMimeType("image/png");
  peasant.getMetallicRoughnessTexture().setImage(cloth.orm).setMimeType("image/png");
  if (!peasant.getOcclusionTexture()) peasant.setOcclusionTexture(peasant.getMetallicRoughnessTexture());
  peasant.setMetallicFactor(1).setRoughnessFactor(1);

  const coatMat = pbr(doc, "MI_Kael_Coat", await paintCoat(size), { doubleSided: true });
  const gearMat = pbr(doc, "MI_Kael_Gear", await paintGear(size));
  const face = await paintWayglass();
  const lensMat = doc.createMaterial("MI_Kael_Wayglass").setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.08).setMetallicFactor(0).setEmissiveFactor([0.85, 0.85, 0.85]);
  lensMat.setBaseColorTexture(texture(doc, "MI_Kael_Wayglass_BaseColor", face.albedo)).setEmissiveTexture(texture(doc, "MI_Kael_Wayglass_Emissive", face.glow));

  // Hair: near-black brown, one white streak. Skin keeps its texture, a touch warmer.
  for (const m of doc.getRoot().listMaterials()) {
    if (/^MI_Hair/.test(m.getName())) m.setBaseColorFactor([0.068, 0.05, 0.04, 1]);
    if (m.getName() === "MI_Superhero_Male" || m.getName() === "MI_Regular_Male") m.setBaseColorFactor([1.0, 0.93, 0.86, 1]);
  }
  const hairMat = hairPrim.getMaterial();
  const streakMat = hairMat.clone().setName("MI_Kael_HairStreak").setBaseColorFactor([0.78, 0.77, 0.74, 1]);
  {
    const P = hairPrim.getAttribute("POSITION").getArray();
    const idx = hairPrim.getIndices().getArray();
    const keep = [], streak = [];
    for (let t = 0; t < idx.length; t += 3) {
      const m = [0, 1, 2].map(d => (P[idx[t] * 3 + d] + P[idx[t + 1] * 3 + d] + P[idx[t + 2] * 3 + d]) / 3);
      (streakFilter(m) ? streak : keep).push(idx[t], idx[t + 1], idx[t + 2]);
    }
    hairPrim.getIndices().setArray(new Uint32Array(keep));
    const sp = hairPrim.clone().setMaterial(streakMat);
    sp.setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(streak)).setBuffer(doc.getRoot().listBuffers()[0]));
    hairPrim.listParents().find(p => p.propertyType === "Mesh").addPrimitive(sp);
  }

  addMesh(doc, coat, coatMat, names);
  addMesh(doc, gear, gearMat, names);
  addMesh(doc, lens, lensMat, names);

  // --- Budget -----------------------------------------------------------------
  await doc.transform(prune(), dedup(), weld());
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const [r, error] = REDUCE[`${mesh.getName()}:${prim.getMaterial()?.getName()}`] ?? REDUCE[mesh.getName()] ?? [1, 0.002];
      const ratio = r * lod.ratio;
      if (ratio < 0.999) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: lod.ratio < 1 ? Math.max(0.008, error * 2) : error });
    }
  }
  const scene = doc.getRoot().listScenes()[0];
  scene.setName("kael");
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [size, size], slots: /^baseColor/, quality: 88 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [lod.other, lod.other], slots: /^(?!baseColor)/, quality: 84 }),
    prune(),
    unpartition(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `odysseus${lod.suffix}.glb`);
  await io.write(file, doc);
  const perMesh = doc.getRoot().listMeshes().map(m => `${m.getName()}:${m.listPrimitives().reduce((s, p) => s + p.getIndices().getCount() / 3, 0)}`);
  return { file, triangles: triangles(doc), perMesh };
}

const SOURCES = [
  ["outfits", part("Male_Peasant_Body")],
  ["outfits", part("Male_Peasant_Arms")],
  ["outfits", part("Male_Peasant_Legs")],
  ["outfits", part("Male_Peasant_Feet")],
  ["base", FILES.baseMale],
  ["base", FILES.hair("Hair_Long")],
  ["base", FILES.hair("Hair_Beard")],
];

async function main() {
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const built = [];
  for (const lod of LODS) {
    const result = await buildKael(lod);
    const bytes = fs.statSync(result.file).size;
    console.log(`${result.file}  ${(bytes / 1e6).toFixed(2)} MB  ${result.triangles} triangles`);
    console.log("  " + result.perMesh.join("  "));
    const budget = lod.suffix ? KAEL_BUDGET.lod1 : KAEL_BUDGET.full;
    if (result.triangles > budget) throw new Error(`odysseus${lod.suffix}.glb has ${result.triangles} triangles (budget ${budget})`);
    built.push({ lod, ...result, bytes });
  }
  if (PREVIEW) return;
  const manifestPath = path.join(ROOT, "public", "assets", "asset-manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const entries = built.map(({ lod, file, bytes, triangles: tris }) => ({
    id: `character.odysseus${lod.suffix}`,
    kind: "character",
    label: "Kael",
    url: publicUrl(file),
    bytes,
    sha256: sha256(file),
    triangles: tris,
    licence: "CC0-1.0",
    attributionRequired: false,
    builtBy: "scripts/build-kael.mjs",
    // The generated gear is the project's own (scripts/kael/): recorded under modifications, not as a source.
    sources: SOURCES.map(([pack, f]) => source(pack, f)),
    modifications: [
      "Peasant tunic cut at the belt and repainted (with its sleeves) as an indigo wool sea-coat; toggles and buckle brass, belt leather; trousers charcoal; boots salt-stained dark leather",
      "Generated: knee-length coat skirt on eight added tail bones, raised collar, leather harness, the Wayglass compass, a ship-wheel buckler on the left forearm, a sheathed curved sword on an added scabbard bone, rope-wrapped forearms, and all their textures",
      "Hair_Long gathered into a tied-back tail with one white streak; Hair_Beard and brows near-black brown",
      "Head, eyes and brows from Superhero_Male_FullBody (body triangles removed); forearm skin under the rope removed",
      `Reduced with meshoptimizer to ${tris} triangles; textures ${lod.texture}px WebP`,
      "Meshopt-compressed (EXT_meshopt_compression, KHR_mesh_quantization)",
    ],
  }));
  // Replace the hero's entries where they stand (or append them), keeping the file's line endings.
  for (const e of entries) {
    const at = manifest.assets.findIndex(a => a.id === e.id);
    if (at >= 0) manifest.assets[at] = e;
    else manifest.assets.push(e);
  }
  const eol = fs.readFileSync(manifestPath, "utf8").includes("\r\n") ? "\r\n" : "\n";
  fs.writeFileSync(manifestPath, (JSON.stringify(manifest, null, 2) + "\n").replace(/\n/g, eol));
  console.log(`wrote ${publicUrl(manifestPath)}`);
  void PACKS;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
