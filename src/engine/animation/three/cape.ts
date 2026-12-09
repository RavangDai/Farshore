// A short cloth cape for a rigged character (three.js).
//
// A small Verlet grid hangs from the shoulders. It is simulated in the rig
// root's local space: wind from the character's own speed blows it back, and
// the root's acceleration (starting, stopping, turning) swings it, so a
// runner at 25 m/s gets a streaming cape without the cloth ever having to
// keep up with world-space motion. Each frame it is kept behind the back.
// All buffers are allocated once. On the lite tier (`simulate: false`) the
// cape is posed analytically instead: no simulation, same silhouette.

import * as THREE from "three";
import type { CharacterRig } from "./character-rig.ts";

const COLS = 6;
const ROWS = 8;
const N = COLS * ROWS;

const _l = new THREE.Vector3();
const _r = new THREE.Vector3();
const _n = new THREE.Vector3();
const _s = new THREE.Vector3();
const _back = new THREE.Vector3();
const _centre = new THREE.Vector3();
const _rootPos = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _hip = new THREE.Vector3();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisBack = new THREE.Vector3(0, 0, -1);

export class Cape {
  readonly mesh: THREE.Mesh;
  private rig: CharacterRig;
  private simulate: boolean;
  private pos = new Float32Array(N * 3);
  private prev = new Float32Array(N * 3);
  private rest: { h: number; v: number };
  private geometry: THREE.BufferGeometry;
  private material: THREE.MeshStandardMaterial;
  private lastRoot = new THREE.Vector3();
  private lastVel = new THREE.Vector3();
  private primed = false;
  private clock = 0;
  /** World units per model metre. */
  private unit: number;

  constructor(rig: CharacterRig, options: { colour: number; trim?: number; simulate: boolean }) {
    this.rig = rig;
    this.simulate = options.simulate;
    this.unit = rig.unit;
    const width = 0.52 * this.unit;
    const length = 0.92 * this.unit;
    this.rest = { h: width / (COLS - 1), v: length / (ROWS - 1) };

    this.geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(this.pos, 3);
    position.setUsage(THREE.DynamicDrawUsage);
    const normal = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
    normal.setUsage(THREE.DynamicDrawUsage);
    const colour = new Float32Array(N * 3);
    const main = new THREE.Color(options.colour);
    const trim = new THREE.Color(options.trim ?? options.colour);
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        // A woven band along the hem, and a little shading toward the top where it folds.
        const c = j === ROWS - 1 ? trim : main;
        const shade = j === 0 ? 0.78 : 1;
        colour.set([c.r * shade, c.g * shade, c.b * shade], (j * COLS + i) * 3);
      }
    }
    const index: number[] = [];
    for (let j = 0; j < ROWS - 1; j++) {
      for (let i = 0; i < COLS - 1; i++) {
        const a = j * COLS + i;
        index.push(a, a + COLS, a + 1, a + 1, a + COLS, a + COLS + 1);
      }
    }
    this.geometry.setAttribute("position", position);
    this.geometry.setAttribute("normal", normal);
    this.geometry.setAttribute("color", new THREE.BufferAttribute(colour, 3));
    this.geometry.setIndex(index);
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.name = "cape";
    rig.root.add(this.mesh);
    rig.adopt(this.material, options.colour);
    this.pin();
    this.drape(0);
    this.prev.set(this.pos);
    this.writeNormals();
  }

  /** Where the top row hangs: between the shoulders, a hand's width behind the spine. */
  private pin() {
    const b = this.rig.bones;
    const root = this.rig.root;
    b.armL.getWorldPosition(_l);
    b.armR.getWorldPosition(_r);
    b.spine3.getWorldPosition(_centre);
    b.neck.getWorldPosition(_n);
    root.worldToLocal(_l);
    root.worldToLocal(_r);
    root.worldToLocal(_centre);
    root.worldToLocal(_n);
    b.pelvis.getWorldPosition(_hip);
    root.worldToLocal(_hip);
    // Back = across-the-shoulders x spine-up, pointing away from the face (local -z).
    _s.subVectors(_l, _r);
    const half = _s.length() * 0.42;
    _n.sub(_centre);
    _back.crossVectors(_s, _n).normalize();
    if (_back.z > 0) _back.negate();
    // Half the chest's lean, half the body's back: a stumble tips the cape forward with him.
    _back.lerp(_axisBack, 0.5).normalize();
    // The clasp sits on the spine between the shoulder blades, square to the
    // body. A sprinter's shoulders swing about 30 degrees a stride; a cape
    // pinned to them would swing from one shoulder to the other.
    _centre.lerp(_n.add(_centre), 0.55).addScaledVector(_back, 0.1 * this.unit);
    _centre.y -= 0.03 * this.unit;
    _s.copy(_axisX);
    for (let i = 0; i < COLS; i++) {
      const t = i / (COLS - 1);
      const k = i * 3;
      const along = (t - 0.5) * 2 * half;
      // Slightly curved round the back.
      const round = Math.sin(t * Math.PI) * 0.03 * this.unit;
      this.pos[k] = _centre.x + _s.x * along + _back.x * round;
      this.pos[k + 1] = _centre.y + _s.y * along + Math.sin(t * Math.PI) * 0.015 * this.unit;
      this.pos[k + 2] = _centre.z + _s.z * along + _back.z * round;
      this.prev[k] = this.pos[k];
      this.prev[k + 1] = this.pos[k + 1];
      this.prev[k + 2] = this.pos[k + 2];
    }
  }

  /** Hang every row from the pins, trailing back by `angle` radians (the lite cape, and the first frame). */
  private drape(angle: number) {
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    for (let j = 1; j < ROWS; j++) {
      const d = j * this.rest.v;
      for (let i = 0; i < COLS; i++) {
        const k = (j * COLS + i) * 3;
        const top = i * 3;
        // Hems flare out slightly.
        const flare = ((i / (COLS - 1)) - 0.5) * 0.06 * j * this.rest.v;
        this.pos[k] = this.pos[top] + flare;
        this.pos[k + 1] = this.pos[top + 1] - d * c;
        this.pos[k + 2] = this.pos[top + 2] + _back.z * d * sn + _back.z * 0.02 * j * this.unit;
      }
    }
  }

  /** Hang straight again (a retry, a teleport). */
  reset() {
    this.primed = false;
    this.pin();
    this.drape(0);
    this.prev.set(this.pos);
  }

  update(dt: number, speed: number, velocity: THREE.Vector3 | null = null) {
    const root = this.rig.root;
    this.pin();
    if (!this.simulate || dt <= 0) {
      if (!this.simulate) this.drape(Math.min(1.15, 0.12 + speed * 0.05));
      this.flush();
      return;
    }
    // The root's acceleration, in its own frame: the fictitious force that swings the cloth.
    root.getWorldPosition(_rootPos);
    if (!this.primed) {
      this.primed = true;
      this.lastRoot.copy(_rootPos);
      this.lastVel.set(0, 0, 0);
    }
    const steps = Math.min(3, Math.max(1, Math.ceil(dt / (1 / 60))));
    const h = dt / steps;
    // Velocity (given, or from the root's movement), then acceleration; a teleport is not a swing.
    if (velocity) _acc.copy(velocity);
    else _acc.subVectors(_rootPos, this.lastRoot).divideScalar(dt);
    if (_acc.lengthSq() > 2500 * this.unit * this.unit) _acc.copy(this.lastVel);
    _s.subVectors(_acc, this.lastVel).divideScalar(dt);
    this.lastVel.copy(_acc);
    this.lastRoot.copy(_rootPos);
    this.clock += dt;
    root.getWorldQuaternion(_q).invert();
    // Felt at half strength: a jump's arc should lift the hem, not stand it on end.
    _s.applyQuaternion(_q).multiplyScalar(0.45).clampLength(0, 25);
    const g = -9.8 * this.unit;
    // Wind from running: blows the cape back (local -z) and lifts it a little.
    const wind = Math.min(1, speed / 9);
    const flutter = Math.sin(this.clock * 13) * 0.6 + Math.sin(this.clock * 29) * 0.4;
    const ax = -_s.x;
    const ay = g - _s.y + wind * 1.6 * this.unit;
    const az = -_s.z - wind * 9 * this.unit;
    const damp = 0.965;
    for (let step = 0; step < steps; step++) {
      const h2 = h * h;
      for (let p = COLS; p < N; p++) {
        const k = p * 3;
        const row = (p / COLS) | 0;
        const loose = row / (ROWS - 1);
        const x = this.pos[k];
        const y = this.pos[k + 1];
        const z = this.pos[k + 2];
        // Air drag is strongest sideways: the cloth streams back, it does not flap like a flag.
        this.pos[k] += (x - this.prev[k]) * damp * 0.88 + ax * h2 + flutter * wind * 2.5 * loose * this.unit * h2 * ((p % COLS) - 2.5);
        this.pos[k + 1] += (y - this.prev[k + 1]) * damp + ay * h2 + flutter * wind * 2 * loose * this.unit * h2;
        this.pos[k + 2] += (z - this.prev[k + 2]) * damp + az * h2;
        this.prev[k] = x;
        this.prev[k + 1] = y;
        this.prev[k + 2] = z;
      }
      for (let it = 0; it < 4; it++) {
        for (let j = 0; j < ROWS; j++) {
          for (let i = 0; i < COLS; i++) {
            const p = j * COLS + i;
            if (i < COLS - 1) this.link(p, p + 1, this.rest.h);
            if (j < ROWS - 1) this.link(p, p + COLS, this.rest.v);
          }
        }
        this.keepBehind();
      }
    }
    this.flush();
  }

  /** Pull two particles to their rest distance; the top row never moves. */
  private link(a: number, b: number, rest: number) {
    const ka = a * 3;
    const kb = b * 3;
    const dx = this.pos[kb] - this.pos[ka];
    const dy = this.pos[kb + 1] - this.pos[ka + 1];
    const dz = this.pos[kb + 2] - this.pos[ka + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const diff = (d - rest) / d;
    const wa = a < COLS ? 0 : 0.5;
    const wb = b < COLS ? 0 : 0.5;
    const total = wa + wb;
    if (total === 0) return;
    const fa = (diff * wa) / total;
    const fb = (diff * wb) / total;
    this.pos[ka] += dx * fa;
    this.pos[ka + 1] += dy * fa;
    this.pos[ka + 2] += dz * fa;
    this.pos[kb] -= dx * fb;
    this.pos[kb + 1] -= dy * fb;
    this.pos[kb + 2] -= dz * fb;
  }

  /**
   * The body, crudely: a plane through the shoulders facing back, and below
   * them a back line running down to behind the hips. No particle may pass in
   * front of either, so a forward stumble cannot fold the cape through his legs.
   */
  private keepBehind() {
    const margin = 0.02 * this.unit;
    const hipBack = _hip.z - 0.14 * this.unit;
    const span = Math.max(0.05 * this.unit, _centre.y - _hip.y);
    for (let p = COLS; p < N; p++) {
      const k = p * 3;
      const d = (this.pos[k] - _centre.x) * _back.x + (this.pos[k + 1] - _centre.y) * _back.y + (this.pos[k + 2] - _centre.z) * _back.z;
      if (d < margin) {
        const push = margin - d;
        this.pos[k] += _back.x * push;
        this.pos[k + 1] += _back.y * push;
        this.pos[k + 2] += _back.z * push;
      }
      const y = this.pos[k + 1];
      if (y < _centre.y) {
        const t = Math.min(1, (_centre.y - y) / span);
        const limit = _centre.z + (hipBack - _centre.z) * t;
        if (this.pos[k + 2] > limit) this.pos[k + 2] = limit;
      }
    }
  }

  private flush() {
    this.writeNormals();
    this.geometry.attributes.position.needsUpdate = true;
  }

  /** Grid normals from neighbouring particles (no allocation, unlike computeVertexNormals). */
  private writeNormals() {
    const nrm = this.geometry.attributes.normal.array as Float32Array;
    const P = this.pos;
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const p = j * COLS + i;
        const l = (j * COLS + Math.max(0, i - 1)) * 3;
        const r = (j * COLS + Math.min(COLS - 1, i + 1)) * 3;
        const u = (Math.max(0, j - 1) * COLS + i) * 3;
        const d = (Math.min(ROWS - 1, j + 1) * COLS + i) * 3;
        const ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2];
        const bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2];
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        nrm[p * 3] = nx;
        nrm[p * 3 + 1] = ny;
        nrm[p * 3 + 2] = nz;
      }
    }
    this.geometry.attributes.normal.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
