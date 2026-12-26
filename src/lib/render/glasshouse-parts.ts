// The Glass Conservatory's building and planting, as geometry (glasshouse-world.ts
// lights it and moves through it). Everything is laid out from the plan in
// encounters/glasshouse.ts, so what stands in the way on screen is what stands
// in the way in the rules. Metres; +z is the door's end.

import * as THREE from "three";
import { CELL, COLS, FERNS, LENGTH, PLAN, ROWS, WIDTH, cellX, cellZ } from "../encounters/glasshouse.ts";

/** A small deterministic generator: the same glasshouse every time. */
export function dice(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Half the hall's width to its glass, how high the walls stand, and how far the vault rises above them. */
export const HALL = { half: WIDTH / 2 + 0.12, end: LENGTH / 2 + 0.12, wall: 4.4, rise: 6.4, rib: 3.1, door: 2.6, doorHigh: 3.7 } as const;
/** How tall a bed's kerb stands, its planting, and a hedge. */
export const HIGH = { kerb: 0.72, plants: 0.62, hedge: 2.75 } as const;

/** A point on the vault's outline: `u` runs in metres from the foot of the west wall, over the top, to the foot of the east. */
const ARC_STEPS = 34;
export const PROFILE: { x: number; y: number; at: number }[] = (() => {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i <= 4; i++) out.push({ x: -HALL.half, y: (HALL.wall * i) / 4 });
  for (let i = 1; i < ARC_STEPS; i++) {
    const a = Math.PI * (1 - i / ARC_STEPS);
    out.push({ x: Math.cos(a) * HALL.half, y: HALL.wall + Math.sin(a) ** 0.86 * HALL.rise });
  }
  for (let i = 4; i >= 0; i--) out.push({ x: HALL.half, y: (HALL.wall * i) / 4 });
  let run = 0;
  return out.map((p, i) => ({ ...p, at: (run += i ? Math.hypot(p.x - out[i - 1].x, p.y - out[i - 1].y) : 0) }));
})();
/** The vault's height over a point across the hall. */
export const roofAt = (x: number) => {
  const k = Math.max(-1, Math.min(1, x / HALL.half));
  return HALL.wall + Math.sqrt(Math.max(0, 1 - k * k)) ** 0.86 * HALL.rise;
};

/* ------------------------------------------------------------- the frame -- */

/** Every iron bar of the building, as one instanced box: ribs, purlins, glazing bars, the gables and their door frames. */
export function ironwork(material: THREE.Material) {
  const bars: { a: THREE.Vector3; b: THREE.Vector3; w: number; d: number }[] = [];
  const bar = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, d = w) => bars.push({ a: new THREE.Vector3(ax, ay, az), b: new THREE.Vector3(bx, by, bz), w, d });
  const ribs = Math.round((HALL.end * 2) / HALL.rib);
  for (let r = 0; r <= ribs; r++) {
    const z = -HALL.end + (r / ribs) * HALL.end * 2;
    for (let i = 1; i < PROFILE.length; i++) bar(PROFILE[i - 1].x, PROFILE[i - 1].y, z, PROFILE[i].x, PROFILE[i].y, z, 0.15, 0.24);
    if (r < ribs) for (let k = 1; k < 3; k++) {
      const zz = z + (k / 3) * ((HALL.end * 2) / ribs);
      for (let i = 1; i < PROFILE.length; i++) bar(PROFILE[i - 1].x, PROFILE[i - 1].y, zz, PROFILE[i].x, PROFILE[i].y, zz, 0.05, 0.07);
    }
  }
  // Purlins down the length: heavy at the wall head and the ridge.
  PROFILE.forEach((p, i) => {
    const head = i === 4 || i === PROFILE.length - 5, ridge = Math.abs(p.x) < 0.5;
    if (i % 2 && !head && !ridge) return;
    bar(p.x, p.y, -HALL.end, p.x, p.y, HALL.end, head ? 0.2 : ridge ? 0.24 : 0.06, head ? 0.26 : 0.08);
  });
  for (const end of [-1, 1]) {
    const z = end * HALL.end, door = end > 0 ? HALL.door / 2 : 0;
    for (let i = -8; i <= 8; i++) {
      const x = (i / 8) * (HALL.half - 0.2) * 0.98, over = Math.abs(x) < door + 0.2;
      bar(x, over ? HALL.doorHigh : 0, z, x, roofAt(x) - 0.05, z, i % 4 ? 0.07 : 0.16, i % 4 ? 0.09 : 0.2);
    }
    for (const y of [1.1, 2.4, 3.7, 5.2, 6.8, 8.4, 9.8]) {
      const k = y <= HALL.wall ? 1 : Math.sqrt(Math.max(0, 1 - ((y - HALL.wall) / HALL.rise) ** (2 / 0.86)));
      const reach = HALL.half * k;
      if (door && y < HALL.doorHigh) { bar(-reach, y, z, -door, y, z, 0.06, 0.08); bar(door, y, z, reach, y, z, 0.06, 0.08); }
      else bar(-reach, y, z, reach, y, z, y === 3.7 ? 0.2 : 0.07, 0.1);
    }
    if (door) for (const s of [-1, 1]) bar(s * door, 0, z, s * door, HALL.doorHigh, z, 0.2, 0.26);
  }
  // Tie rods across the nave, low enough to be seen overhead.
  for (let r = 1; r < ribs; r += 2) {
    const z = -HALL.end + (r / ribs) * HALL.end * 2;
    bar(-HALL.half, HALL.wall + 0.1, z, HALL.half, HALL.wall + 0.1, z, 0.045);
    bar(0, HALL.wall + 0.1, z, 0, HALL.wall + HALL.rise, z, 0.045);
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, bars.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), way = new THREE.Vector3(), mid = new THREE.Vector3(), size = new THREE.Vector3();
  bars.forEach(({ a, b, w, d }, i) => {
    way.subVectors(b, a);
    const l = way.length();
    q.setFromUnitVectors(up, way.normalize());
    m.compose(mid.addVectors(a, b).multiplyScalar(0.5), q, size.set(w, l + w * 0.4, d));
    mesh.setMatrixAt(i, m);
  });
  mesh.frustumCulled = false;
  return mesh;
}

/** The glass: one inward-facing skin over the vault and both gables. `uv` is in metres along the glass, so the panes can be cut in the shader. */
export function glazing() {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const spans = 12;
  PROFILE.forEach((p, i) => {
    const a = PROFILE[Math.max(0, i - 1)], b = PROFILE[Math.min(PROFILE.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    for (let k = 0; k <= spans; k++) {
      const z = -HALL.end + (k / spans) * HALL.end * 2;
      position.push(p.x, p.y, z);
      normal.push((b.y - a.y) / l, -(b.x - a.x) / l, 0);
      uv.push(z + HALL.end, p.at);
    }
  });
  for (let i = 0; i < PROFILE.length - 1; i++) for (let k = 0; k < spans; k++) {
    const a = i * (spans + 1) + k, b = a + 1, c = a + spans + 1, d = c + 1;
    index.push(a, c, b, b, c, d);
  }
  for (const end of [-1, 1]) {
    const door = end > 0 ? HALL.door / 2 : 0, z = end * HALL.end, cols = 24;
    for (let i = 0; i < cols; i++) {
      const x0 = -HALL.half + (i / cols) * HALL.half * 2, x1 = -HALL.half + ((i + 1) / cols) * HALL.half * 2;
      const low = Math.abs((x0 + x1) / 2) < door ? HALL.doorHigh : 0, start = position.length / 3;
      for (const [x, y] of [[x0, low], [x1, low], [x1, roofAt(x1)], [x0, roofAt(x0)]]) { position.push(x, y, z); normal.push(0, 0, -end); uv.push(x + HALL.half + 100, y); }
      index.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/* ----------------------------------------------------- boxes in the world -- */

/** Merged boxes with their texture laid in metres, darkened toward the floor. */
export class Blocks {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private colour: number[] = [];
  private index: number[] = [];

  box(cx: number, cz: number, w: number, d: number, y0: number, y1: number, options: { tile?: number; shade?: number; yaw?: number; tint?: [number, number, number]; top?: boolean } = {}) {
    const { tile = 1.4, shade = 0.45, yaw = 0, tint = [1, 1, 1], top = true } = options, hw = w / 2, hd = d / 2, c = Math.cos(yaw), s = Math.sin(yaw);
    const face = (points: [number, number, number][], n: [number, number, number], uv: [number, number][]) => {
      const start = this.position.length / 3;
      points.forEach(([x, y, z], i) => {
        this.position.push(cx + x * c + z * s, y, cz - x * s + z * c);
        this.normal.push(n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c);
        this.uv.push(uv[i][0] / tile, uv[i][1] / tile);
        const k = y - y0 < 0.02 && y0 < 0.1 ? 1 - shade : 1;
        this.colour.push(tint[0] * k, tint[1] * k, tint[2] * k);
      });
      this.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
    };
    face([[-hw, y0, hd], [hw, y0, hd], [hw, y1, hd], [-hw, y1, hd]], [0, 0, 1], [[cx - hw, y0], [cx + hw, y0], [cx + hw, y1], [cx - hw, y1]]);
    face([[hw, y0, -hd], [-hw, y0, -hd], [-hw, y1, -hd], [hw, y1, -hd]], [0, 0, -1], [[cx + hw, y0], [cx - hw, y0], [cx - hw, y1], [cx + hw, y1]]);
    face([[hw, y0, hd], [hw, y0, -hd], [hw, y1, -hd], [hw, y1, hd]], [1, 0, 0], [[cz + hd, y0], [cz - hd, y0], [cz - hd, y1], [cz + hd, y1]]);
    face([[-hw, y0, -hd], [-hw, y0, hd], [-hw, y1, hd], [-hw, y1, -hd]], [-1, 0, 0], [[cz - hd, y0], [cz + hd, y0], [cz + hd, y1], [cz - hd, y1]]);
    if (top) face([[-hw, y1, hd], [hw, y1, hd], [hw, y1, -hd], [-hw, y1, -hd]], [0, 1, 0], [[cx - hw, -cz - hd], [cx + hw, -cz - hd], [cx + hw, -cz + hd], [cx - hw, -cz + hd]]);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colour, 3));
    g.setIndex(this.index);
    return g;
  }
}

export type Patch = { x: number; z: number; w: number; d: number };
/** The plan's squares of the given marks, gathered into as few rectangles as will cover them. */
export function patches(marks: string): Patch[] {
  const used = new Set<number>(), out: Patch[] = [], is = (c: number, r: number) => r < ROWS && c < COLS && marks.includes(PLAN[r][c]) && !used.has(r * COLS + c);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (!is(c, r)) continue;
    let w = 1, h = 1;
    while (is(c + w, r)) w++;
    while (Array.from({ length: w }, (_, i) => is(c + i, r + h)).every(Boolean)) h++;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used.add((r + j) * COLS + c + i);
    out.push({ x: (cellX(c) + cellX(c + w - 1)) / 2, z: (cellZ(r) + cellZ(r + h - 1)) / 2, w: w * CELL, d: h * CELL });
  }
  return out;
}

/* ------------------------------------------------------------- the leaves -- */

/** The leaf sheet's quarters: a fern frond, a broad leaf, a spray of ivy, a flower. */
export const LEAF = { frond: [0, 0.5], broad: [0.5, 0.5], ivy: [0, 0], bloom: [0.5, 0] } as const;

export function paintLeaves(size = 1024) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!, half = size / 2, r = dice(5);
  const leaf = (x: number, y: number, angle: number, l: number, w: number, fill: string, vein?: string) => {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(w, -l * 0.25, w * 0.85, -l * 0.75, 0, -l);
    c.bezierCurveTo(-w * 0.85, -l * 0.75, -w, -l * 0.25, 0, 0);
    c.fillStyle = fill;
    c.fill();
    if (vein) { c.strokeStyle = vein; c.lineWidth = Math.max(1, w * 0.09); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -l * 0.92); c.stroke(); }
    c.restore();
  };
  const green = (light: number, warm = 0) => `rgb(${Math.round(40 + 60 * light + 60 * warm)},${Math.round(72 + 92 * light)},${Math.round(38 + 40 * light)})`;
  // A frond: root at the foot of its quarter, leaflets shortening to the tip.
  c.save();
  c.beginPath(); c.rect(0, 0, half, half); c.clip();
  c.strokeStyle = "#5c5a30"; c.lineWidth = size / 170;
  c.beginPath(); c.moveTo(half / 2, half); c.lineTo(half / 2, half * 0.03); c.stroke();
  for (let i = 0; i < 26; i++) {
    const t = i / 26, y = half * (0.97 - t * 0.93), l = half * 0.46 * Math.sin(Math.PI * (0.14 + 0.86 * (1 - t))) ** 0.7;
    for (const side of [-1, 1]) leaf(half / 2, y, side * (1.22 - t * 0.35), l, half * 0.028, green(0.35 + 0.4 * t + 0.2 * r()), "rgba(20,40,16,.5)");
  }
  c.restore();
  // A broad leaf, veined, with its edge torn here and there.
  c.save();
  c.translate(half * 1.5, half * 0.99);
  const g = c.createLinearGradient(-half * 0.4, 0, half * 0.4, 0);
  g.addColorStop(0, green(0.25)); g.addColorStop(0.5, green(0.62)); g.addColorStop(1, green(0.32));
  c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(half * 0.56, -half * 0.2, half * 0.42, -half * 0.8, 0, -half * 0.96); c.bezierCurveTo(-half * 0.42, -half * 0.8, -half * 0.56, -half * 0.2, 0, 0);
  c.fillStyle = g; c.fill();
  c.strokeStyle = "rgba(196,214,150,.55)"; c.lineWidth = size / 190; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -half * 0.93); c.stroke();
  c.lineWidth = size / 420;
  for (let i = 1; i < 9; i++) for (const side of [-1, 1]) { const y = -half * (0.06 + i * 0.09); c.beginPath(); c.moveTo(0, y); c.quadraticCurveTo(side * half * 0.18, y - half * 0.05, side * half * 0.34, y - half * 0.16); c.stroke(); }
  c.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 5; i++) { const side = i % 2 ? 1 : -1, y = -half * (0.2 + 0.13 * i); c.beginPath(); c.moveTo(side * half * 0.5, y); c.lineTo(side * half * 0.17, y + half * 0.035); c.lineTo(side * half * 0.5, y + half * 0.05); c.fill(); }
  c.restore();
  // Ivy: a spray that fills its quarter, darker underneath.
  c.save();
  c.beginPath(); c.rect(0, half, half, half); c.clip();
  for (let i = 0; i < 150; i++) {
    const a = r() * Math.PI * 2, d = r() ** 0.6 * half * 0.4, x = half / 2 + Math.cos(a) * d, y = half * 1.5 + Math.sin(a) * d;
    leaf(x, y, r() * Math.PI * 2, half * (0.1 + 0.07 * r()), half * (0.035 + 0.02 * r()), green(0.08 + 0.62 * (i / 150) + 0.18 * r(), r() < 0.08 ? 0.5 : 0), "rgba(190,210,140,.25)");
  }
  c.restore();
  // A pale flower with a dark heart.
  c.save();
  c.translate(half * 1.5, half * 1.5);
  for (let i = 0; i < 12; i++) leaf(0, 0, (i / 12) * Math.PI * 2, half * 0.44, half * 0.09, i % 2 ? "#dcbcf4" : "#a878d6", "rgba(90,40,130,.6)");
  c.fillStyle = "#33124a"; c.beginPath(); c.arc(0, 0, half * 0.09, 0, 7); c.fill();
  c.restore();
  // Bleed the edges' colour outward, so mip-mapped leaves have no dark fringe.
  const picture = c.getImageData(0, 0, size, size), d = picture.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { const bloom = (i / 4) % size > half && i / 4 / size > half; d[i] = bloom ? 170 : 62; d[i + 1] = bloom ? 125 : 104; d[i + 2] = bloom ? 210 : 54; }
  const out = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), size, size, THREE.RGBAFormat);
  out.colorSpace = THREE.SRGBColorSpace;
  out.flipY = true;
  out.generateMipmaps = true;
  out.minFilter = THREE.LinearMipmapLinearFilter;
  out.magFilter = THREE.LinearFilter;
  out.anisotropy = 4;
  out.needsUpdate = true;
  return out;
}

const _side = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _way = new THREE.Vector3();

/** Leaves as bent cards, all in one mesh. The colour's alpha channel is how far a leaf may sway. */
export class Leaves {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private colour: number[] = [];
  private index: number[] = [];

  /** One leaf from `at`, growing along `way` and drooping by `droop` metres at the tip. */
  card(kind: keyof typeof LEAF, at: THREE.Vector3, way: THREE.Vector3, length: number, width: number, options: { droop?: number; steps?: number; tint?: number; sway?: number; facing?: THREE.Vector3; warm?: number } = {}) {
    const { droop = 0, steps = 1, tint = 1, sway = 0, facing, warm = 0 } = options, [u0, v0] = LEAF[kind], start = this.position.length / 3;
    _way.copy(way).normalize();
    if (facing) _side.crossVectors(_way, facing).normalize(); else _side.crossVectors(_way, _up).normalize();
    if (!Number.isFinite(_side.x) || _side.lengthSq() < 0.1) _side.set(1, 0, 0);
    _n.crossVectors(_side, _way).normalize();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      _p.copy(at).addScaledVector(_way, length * t);
      _p.y -= droop * t * t;
      for (const s of [-1, 1]) {
        this.position.push(_p.x + _side.x * s * width / 2, _p.y + _side.y * s * width / 2, _p.z + _side.z * s * width / 2);
        this.normal.push(_n.x + _side.x * s * 0.35, _n.y + 0.25, _n.z + _side.z * s * 0.35);
        this.uv.push(u0 + 0.005 + (s < 0 ? 0 : 0.49), v0 + 0.005 + 0.49 * t);
        const k = tint * (0.55 + 0.45 * t);
        this.colour.push(k * (1 + warm), k, k * (1 - warm * 0.4), sway * t);
      }
      if (i) { const a = start + i * 2; this.index.push(a - 2, a - 1, a, a - 1, a + 1, a); }
    }
  }

  /** A plant: leaves arching out all round from one crown. */
  tuft(kind: keyof typeof LEAF, x: number, y: number, z: number, count: number, length: number, width: number, rise: number, r: () => number, options: { droop?: number; steps?: number; tint?: number; sway?: number; turn?: number } = {}) {
    const at = new THREE.Vector3(), way = new THREE.Vector3(), turn = options.turn ?? r() * 6.3;
    for (let i = 0; i < count; i++) {
      const a = turn + (i / count) * Math.PI * 2 + (r() - 0.5) * 0.7, l = length * (0.7 + 0.5 * r());
      way.set(Math.sin(a), rise * (0.7 + 0.6 * r()), Math.cos(a));
      this.card(kind, at.set(x + Math.sin(a) * 0.03, y, z + Math.cos(a) * 0.03), way, l, width * (0.8 + 0.4 * r()), { ...options, droop: (options.droop ?? 0) * (0.7 + 0.6 * r()), tint: (options.tint ?? 1) * (0.75 + 0.4 * r()) });
    }
  }

  get count() { return this.index.length / 3; }

  /** One geometry for each `size`-metre square of the floor, sharing their vertices, so a lamp's shadow only draws the leaves it falls on. */
  build(size = 6): THREE.BufferGeometry[] {
    const position = new THREE.Float32BufferAttribute(this.position, 3), normal = new THREE.Float32BufferAttribute(this.normal, 3), uv = new THREE.Float32BufferAttribute(this.uv, 2);
    const n = this.colour.length / 4, colour = new Float32Array(n * 3), sway = new Float32Array(n);
    for (let i = 0; i < n; i++) { colour.set(this.colour.slice(i * 4, i * 4 + 3), i * 3); sway[i] = this.colour[i * 4 + 3]; }
    const color = new THREE.BufferAttribute(colour, 3), bend = new THREE.BufferAttribute(sway, 1), squares = new Map<string, number[]>();
    for (let i = 0; i < this.index.length; i += 3) {
      const a = this.index[i] * 3, key = `${Math.floor(this.position[a] / size)},${Math.floor(this.position[a + 2] / size)}`;
      let list = squares.get(key);
      if (!list) squares.set(key, (list = []));
      list.push(this.index[i], this.index[i + 1], this.index[i + 2]);
    }
    return [...squares.values()].map(list => {
      const g = new THREE.BufferGeometry(), box = new THREE.Box3();
      g.setAttribute("position", position);
      g.setAttribute("normal", normal);
      g.setAttribute("uv", uv);
      g.setAttribute("color", color);
      g.setAttribute("sway", bend);
      g.setIndex(list);
      for (const i of list) box.expandByPoint(_p.fromBufferAttribute(position, i));
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      return g;
    });
  }
}

/** Everything green: the hedges' faces, the beds, the hiding ferns and what has climbed the ironwork. `full` 0-1 thins it for the lower settings. */
export function planting(full: number) {
  const L = new Leaves(), r = dice(77), at = new THREE.Vector3(), way = new THREE.Vector3(), out = new THREE.Vector3();
  // Hedges: ivy thick on every face, sprawling over the top.
  for (const h of patches("#")) {
    const faces: [number, number, number, number, number][] = [[0, 1, h.w, h.x, h.z + h.d / 2], [0, -1, h.w, h.x, h.z - h.d / 2], [1, 0, h.d, h.x + h.w / 2, h.z], [-1, 0, h.d, h.x - h.w / 2, h.z]];
    for (const [nx, nz, run, fx, fz] of faces) {
      const n = Math.round(run * HIGH.hedge * 11 * full);
      for (let i = 0; i < n; i++) {
        const s = (r() - 0.5) * run * 1.02, y = 0.05 + r() * (HIGH.hedge - 0.1), size = 0.5 + 0.34 * r(), a = r() * 6.3;
        out.set(nx + (r() - 0.5) * 0.7, 0.35 + (r() - 0.5) * 0.6, nz + (r() - 0.5) * 0.7);
        way.set(nz * Math.cos(a), Math.sin(a), nx * Math.cos(a));
        at.set(fx + nz * s + nx * (0.02 - 0.1 * r()), y, fz + nx * s + nz * (0.02 - 0.1 * r())).addScaledVector(way, -size / 2);
        L.card("ivy", at, way, size, size, { facing: out, tint: (0.5 + 0.6 * (y / HIGH.hedge)) * (0.75 + 0.4 * r()), sway: 0.25, warm: r() < 0.1 ? 0.35 : 0 });
      }
    }
    for (let i = 0; i < h.w * h.d * 7 * full; i++) L.tuft(r() < 0.3 ? "frond" : "ivy", h.x + (r() - 0.5) * h.w, HIGH.hedge - 0.12, h.z + (r() - 0.5) * h.d, 3, 0.55, 0.4, 0.8, r, { droop: 0.16, tint: 1, sway: 0.6 });
  }
  // Beds: a low, uneven planting that a crouching man is hidden behind.
  for (const b of patches("=w")) {
    const n = Math.round(b.w * b.d * 4.6 * full);
    for (let i = 0; i < n; i++) {
      const x = b.x + (r() - 0.5) * (b.w - 0.35), z = b.z + (r() - 0.5) * (b.d - 0.35), k = r();
      if (k < 0.45) L.tuft("frond", x, HIGH.kerb - 0.05, z, 7, 0.6, 0.24, 1.1, r, { droop: 0.24, steps: 3, sway: 0.7, tint: 0.95 });
      else if (k < 0.85) L.tuft("broad", x, HIGH.kerb - 0.05, z, 6, 0.55, 0.3, 1.0, r, { droop: 0.2, steps: 2, sway: 0.5, tint: 0.85 });
      else { L.tuft("broad", x, HIGH.kerb - 0.05, z, 4, 0.4, 0.2, 0.8, r, { droop: 0.12, sway: 0.4, tint: 0.7 }); for (let j = 0; j < 3; j++) L.card("bloom", at.set(x + (r() - 0.5) * 0.3, HIGH.kerb + 0.3 + r() * 0.25, z + (r() - 0.5) * 0.3), way.set(r() - 0.5, 0.2, r() - 0.5), 0.2, 0.2, { facing: out.set(r() - 0.5, 1, r() - 0.5), tint: 1.15, sway: 1 }); }
    }
    // Trailing over the kerb.
    for (let i = 0; i < (b.w + b.d) * 3 * full; i++) {
      const edge = r() < b.w / (b.w + b.d), s = r() < 0.5 ? -1 : 1;
      const x = edge ? b.x + (r() - 0.5) * b.w : b.x + s * b.w / 2, z = edge ? b.z + s * b.d / 2 : b.z + (r() - 0.5) * b.d;
      out.set(edge ? 0 : s, 0.3, edge ? s : 0);
      L.card("ivy", at.set(x, HIGH.kerb - 0.02 - 0.25 * r(), z).addScaledVector(out, 0.03), way.set(edge ? r() - 0.5 : 0, 1, edge ? 0 : r() - 0.5), 0.36, 0.36, { facing: out, tint: 0.8, sway: 0.2 });
    }
  }
  // The ferns to hide in: a ring of tall fronds with a hollow in the middle.
  for (const f of FERNS) {
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + ring * 0.21 + (r() - 0.5) * 0.2, out2 = 0.34 + ring * 0.1;
      way.set(Math.sin(a) * (0.3 + ring * 0.26), 1, Math.cos(a) * (0.3 + ring * 0.26));
      L.card("frond", at.set(f.x + Math.sin(a) * out2, 0.36, f.z + Math.cos(a) * out2), way, 2.15 - ring * 0.42 + r() * 0.25, 0.62, { droop: 0.55 + ring * 0.28, steps: 6, sway: 1, tint: 0.95 + 0.25 * r(), facing: out.set(Math.sin(a), 0.2, Math.cos(a)) });
    }
  }
  // What hangs from the roof and climbs the walls.
  for (let i = 0; i < 46 * full; i++) {
    const x = (r() - 0.5) * WIDTH * 0.94, z = (r() - 0.5) * LENGTH * 0.96, top = roofAt(x) - 0.1, l = 1.2 + r() * 3.2;
    for (let k = 0; k < l / 0.3; k++) L.card("ivy", at.set(x + Math.sin(k * 0.8 + i) * 0.07, top - k * 0.3, z + Math.cos(k * 0.7 + i) * 0.07), way.set(0.2 * Math.sin(k), -1, 0.2 * Math.cos(k)), 0.42, 0.3 - 0.018 * k, { facing: out.set(Math.sin(k + i), 0, Math.cos(k + i)), tint: 0.7, sway: 0.3 + k * 0.06 });
  }
  for (let i = 0; i < 340 * full; i++) {
    const s = r() < 0.5 ? -1 : 1, z = (r() - 0.5) * LENGTH, clump = Math.sin(z * 0.9 + s) * 0.5 + Math.sin(z * 0.37) * 0.5, y = r() ** 1.6 * (2.2 + 2 * clump);
    if (clump < -0.25) continue;
    out.set(-s, 0.2, (r() - 0.5) * 0.4);
    L.card("ivy", at.set(s * (WIDTH / 2 - 0.03), y, z), way.set(0, Math.cos(i), Math.sin(i)), 0.6, 0.6, { facing: out, tint: 0.6 + 0.3 * r(), sway: 0.15 });
  }
  return L;
}

/**
 * Wakeroot: arched leaves, dark at the edge with the light running up the vein,
 * and three buds that hold most of it. Its colours are light, not paint: draw it unlit.
 */
export function wakeroot(): THREE.BufferGeometry {
  const at: number[] = [], colour: number[] = [], index: number[] = [];
  const put = (x: number, y: number, z: number, r: number, g: number, b: number) => { at.push(x, y, z); colour.push(r, g, b); return at.length / 3 - 1; };
  const STEPS = 8;
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4, long = 0.34 + 0.1 * ((i * 7) % 5) / 4, lean = 0.5 + 0.55 * ((i * 3) % 4) / 3, sx = Math.sin(a), sz = Math.cos(a);
    let out = 0.02, up = 0, row: number[] = [];
    for (let k = 0; k <= STEPS; k++) {
      const t = k / STEPS, bend = 0.25 + lean * t * 1.5;
      if (k) { out += Math.sin(bend) * long / STEPS; up += Math.cos(bend) * long / STEPS; }
      const wide = 0.052 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)), 0.8) + 0.002, lit = 0.25 + 0.75 * t * t, fold = wide * 0.45;
      const next = [
        put(sx * out + sz * wide, up + fold, sz * out - sx * wide, 0.015, 0.16 + 0.2 * t, 0.13 + 0.16 * t),
        put(sx * out, up, sz * out, 0.16 * lit, 1.05 * lit, 0.78 * lit),
        put(sx * out - sz * wide, up + fold, sz * out + sx * wide, 0.02, 0.22 + 0.24 * t, 0.18 + 0.2 * t),
      ];
      if (k) for (const j of [0, 1]) index.push(row[j], row[j + 1], next[j], next[j], row[j + 1], next[j + 1]);
      row = next;
    }
  }
  // Three buds on thin stems, five petals wrapped shut.
  for (let i = 0; i < 3; i++) {
    const a = 0.6 + i * 2.1, tall = 0.33 + i * 0.07, px = Math.sin(a) * 0.075, pz = Math.cos(a) * 0.075, around = 10, rings = 7;
    let row: number[] = [];
    for (let k = 0; k <= rings; k++) {
      const t = k / rings, stem = k < 2, y = stem ? tall * k : tall + (t - 2 / rings) / (1 - 2 / rings) * 0.13, u = stem ? 0 : (y - tall) / 0.13;
      const wide = stem ? 0.005 : 0.034 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + u * 0.9)), 0.75) + 0.001, next: number[] = [];
      for (let j = 0; j <= around; j++) {
        const b = j / around * Math.PI * 2 + u * 0.9, petal = 0.5 + 0.5 * Math.cos(b * 5 - u * 4.5), r = wide * (1 + 0.16 * petal), glow = stem ? 0.35 : 0.45 + 1.25 * u * (0.45 + 0.55 * petal);
        const drift = stem ? k : 1;
        next.push(put(px * drift + Math.sin(b) * r, y, pz * drift + Math.cos(b) * r, 0.42 * glow, 1.12 * glow, 0.92 * glow));
      }
      if (k) for (let j = 0; j < around; j++) index.push(row[j], row[j + 1], next[j], next[j], row[j + 1], next[j + 1]);
      row = next;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
  g.setIndex(index);
  return g;
}
