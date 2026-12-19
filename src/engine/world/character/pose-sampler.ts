// Skeletal pose sampling and blending in plain typed arrays (no renderer).
//
// The open world drives its hero from the shared motion library
// (farshore-motion.glb): every clip has one rotation track per bone plus the
// pelvis translation, linearly interpolated. This module samples any number of
// weighted clips into one local pose, layers additive clips over it, runs
// forward kinematics into model space (glTF axes: +Y up, +Z forward, +X the
// character's left) and turns bones about model-space axes for the procedural
// layer. All buffers are allocated once; nothing allocates per frame.

export type BoneSkeleton = {
  names: string[];
  /** Index of each bone's parent bone, or -1 for a bone directly under the armature. */
  parent: Int16Array;
  restPos: Float32Array;
  restRot: Float32Array;
};

export type Track = { bone: number; rotation: boolean; times: Float32Array; values: Float32Array };
export type ClipData = { name: string; duration: number; tracks: Track[]; loop: boolean; metresPerCycle: number };

export class Pose {
  readonly rot: Float32Array;
  readonly pos: Float32Array;
  constructor(n: number) {
    this.rot = new Float32Array(n * 4);
    this.pos = new Float32Array(n * 3);
  }
  copyFrom(other: Pose) {
    this.rot.set(other.rot);
    this.pos.set(other.pos);
  }
}

/** Find the key interval containing `t` (times sorted ascending); returns the lower index. */
function keyIndex(times: Float32Array, t: number) {
  let lo = 0;
  let hi = times.length - 1;
  if (t <= times[0]) return 0;
  if (t >= times[hi]) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

const _q = new Float32Array(4);
const _v = new Float32Array(3);

/** Sample one track at `t` into `_q` (rotation, normalised lerp) or `_v` (translation). */
function sampleTrack(track: Track, t: number) {
  const { times, values } = track;
  const i = keyIndex(times, t);
  const j = Math.min(i + 1, times.length - 1);
  const span = times[j] - times[i];
  const f = span > 0 ? Math.min(1, Math.max(0, (t - times[i]) / span)) : 0;
  if (track.rotation) {
    const a = i * 4;
    const b = j * 4;
    // Shortest arc.
    const s = values[a] * values[b] + values[a + 1] * values[b + 1] + values[a + 2] * values[b + 2] + values[a + 3] * values[b + 3] < 0 ? -1 : 1;
    let x = values[a] + (values[b] * s - values[a]) * f;
    let y = values[a + 1] + (values[b + 1] * s - values[a + 1]) * f;
    let z = values[a + 2] + (values[b + 2] * s - values[a + 2]) * f;
    let w = values[a + 3] + (values[b + 3] * s - values[a + 3]) * f;
    const len = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
    x /= len;
    y /= len;
    z /= len;
    w /= len;
    _q[0] = x;
    _q[1] = y;
    _q[2] = z;
    _q[3] = w;
  } else {
    const a = i * 3;
    const b = j * 3;
    _v[0] = values[a] + (values[b] - values[a]) * f;
    _v[1] = values[a + 1] + (values[b + 1] - values[a + 1]) * f;
    _v[2] = values[a + 2] + (values[b + 2] - values[a + 2]) * f;
  }
}

/** Hamilton product a*b written into out (all xyzw arrays, offsets in floats). */
export function qmul(out: Float32Array, o: number, a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number) {
  const ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3];
  const bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** Rotate vector v (3 floats at vo) by unit quaternion q (at qo), into out (at oo). */
export function qrot(out: Float32Array, oo: number, q: ArrayLike<number>, qo: number, v: ArrayLike<number>, vo: number) {
  const x = q[qo], y = q[qo + 1], z = q[qo + 2], w = q[qo + 3];
  const vx = v[vo], vy = v[vo + 1], vz = v[vo + 2];
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  out[oo] = vx + w * tx + (y * tz - z * ty);
  out[oo + 1] = vy + w * ty + (z * tx - x * tz);
  out[oo + 2] = vz + w * tz + (x * ty - y * tx);
}

export type Layer = { clip: ClipData; weight: number; time: number; reverse?: boolean };

const _acc = new Float32Array(4);
const _t = new Float32Array(4);
const _axis = new Float32Array(3);
const _pm = new Float32Array(4);

export class PoseSampler {
  readonly skeleton: BoneSkeleton;
  readonly local: Pose;
  readonly model: Pose;
  private weightRot: Float32Array;
  private weightPos: Float32Array;
  readonly n: number;
  readonly index = new Map<string, number>();

  constructor(skeleton: BoneSkeleton) {
    this.skeleton = skeleton;
    this.n = skeleton.names.length;
    this.local = new Pose(this.n);
    this.model = new Pose(this.n);
    this.weightRot = new Float32Array(this.n);
    this.weightPos = new Float32Array(this.n);
    skeleton.names.forEach((name, i) => this.index.set(name, i));
    this.rest();
  }

  /** The skeleton's bind pose. */
  rest() {
    this.local.rot.set(this.skeleton.restRot);
    this.local.pos.set(this.skeleton.restPos);
  }

  /**
   * Blend weighted clips into the local pose. Bones no layer touches keep their
   * rest transform. Weights need not sum to 1: rotations are normalised and
   * translations divided by the weight that reached them.
   */
  blend(layers: readonly Layer[], count = layers.length) {
    const { rot, pos } = this.local;
    rot.fill(0);
    pos.fill(0);
    this.weightRot.fill(0);
    this.weightPos.fill(0);
    for (let l = 0; l < count; l++) {
      const layer = layers[l];
      const w = layer.weight;
      if (w <= 1e-4) continue;
      const clip = layer.clip;
      const t = layer.reverse ? clip.duration - layer.time : layer.time;
      for (const track of clip.tracks) {
        sampleTrack(track, t);
        const b = track.bone;
        if (track.rotation) {
          const o = b * 4;
          // Keep every contribution in the same hemisphere as the first.
          const s = this.weightRot[b] > 0 && rot[o] * _q[0] + rot[o + 1] * _q[1] + rot[o + 2] * _q[2] + rot[o + 3] * _q[3] < 0 ? -w : w;
          rot[o] += _q[0] * s;
          rot[o + 1] += _q[1] * s;
          rot[o + 2] += _q[2] * s;
          rot[o + 3] += _q[3] * s;
          this.weightRot[b] += w;
        } else {
          const o = b * 3;
          pos[o] += _v[0] * w;
          pos[o + 1] += _v[1] * w;
          pos[o + 2] += _v[2] * w;
          this.weightPos[b] += w;
        }
      }
    }
    const { restRot, restPos } = this.skeleton;
    for (let b = 0; b < this.n; b++) {
      const o = b * 4;
      const wr = this.weightRot[b];
      if (wr <= 1e-6) {
        rot[o] = restRot[o];
        rot[o + 1] = restRot[o + 1];
        rot[o + 2] = restRot[o + 2];
        rot[o + 3] = restRot[o + 3];
      } else {
        const len = Math.sqrt(rot[o] * rot[o] + rot[o + 1] * rot[o + 1] + rot[o + 2] * rot[o + 2] + rot[o + 3] * rot[o + 3]) || 1;
        rot[o] /= len;
        rot[o + 1] /= len;
        rot[o + 2] /= len;
        rot[o + 3] /= len;
      }
      const p = b * 3;
      const wp = this.weightPos[b];
      if (wp <= 1e-6) {
        pos[p] = restPos[p];
        pos[p + 1] = restPos[p + 1];
        pos[p + 2] = restPos[p + 2];
      } else {
        pos[p] /= wp;
        pos[p + 1] /= wp;
        pos[p + 2] /= wp;
      }
    }
  }

  /**
   * Layer an additive clip over the current pose on the bones `mask` allows:
   * each bone's rotation is multiplied by its change since `ref` seconds,
   * scaled by `weight`.
   */
  additive(clip: ClipData, time: number, ref: number, weight: number, mask: Uint8Array) {
    if (weight <= 1e-4) return;
    const rot = this.local.rot;
    for (const track of clip.tracks) {
      if (!track.rotation || !mask[track.bone]) continue;
      sampleTrack(track, ref);
      _acc.set(_q);
      // conj(ref)
      _acc[0] = -_acc[0];
      _acc[1] = -_acc[1];
      _acc[2] = -_acc[2];
      sampleTrack(track, time);
      qmul(_t, 0, _acc, 0, _q, 0);
      scaleRotation(_t, weight);
      const o = track.bone * 4;
      qmul(_acc, 0, rot, o, _t, 0);
      rot.set(_acc, o);
    }
  }

  /**
   * Override the current pose with a clip on the bones `mask` weights (0-1 per
   * bone): each rotation slerps toward the clip's by `weight * mask[bone]`.
   * The sword held ready or the shield raised over a walking gait.
   */
  overlay(clip: ClipData, time: number, weight: number, mask: Float32Array) {
    if (weight <= 1e-4) return;
    const rot = this.local.rot;
    for (const track of clip.tracks) {
      if (!track.rotation) continue;
      const k = weight * mask[track.bone];
      if (k <= 1e-4) continue;
      sampleTrack(track, time);
      const o = track.bone * 4;
      const dot = rot[o] * _q[0] + rot[o + 1] * _q[1] + rot[o + 2] * _q[2] + rot[o + 3] * _q[3];
      const s = dot < 0 ? -1 : 1;
      // Normalised lerp: close enough to slerp for the small arcs between two poses of one stance.
      let x = rot[o] + (_q[0] * s - rot[o]) * k;
      let y = rot[o + 1] + (_q[1] * s - rot[o + 1]) * k;
      let z = rot[o + 2] + (_q[2] * s - rot[o + 2]) * k;
      let w = rot[o + 3] + (_q[3] * s - rot[o + 3]) * k;
      const len = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
      x /= len;
      y /= len;
      z /= len;
      w /= len;
      rot[o] = x;
      rot[o + 1] = y;
      rot[o + 2] = z;
      rot[o + 3] = w;
    }
  }

  /** Forward kinematics: local pose to model space. Parents always precede children. */
  solve() {
    const { parent } = this.skeleton;
    const L = this.local;
    const M = this.model;
    for (let b = 0; b < this.n; b++) {
      const p = parent[b];
      if (p < 0) {
        M.rot[b * 4] = L.rot[b * 4];
        M.rot[b * 4 + 1] = L.rot[b * 4 + 1];
        M.rot[b * 4 + 2] = L.rot[b * 4 + 2];
        M.rot[b * 4 + 3] = L.rot[b * 4 + 3];
        M.pos[b * 3] = L.pos[b * 3];
        M.pos[b * 3 + 1] = L.pos[b * 3 + 1];
        M.pos[b * 3 + 2] = L.pos[b * 3 + 2];
        continue;
      }
      qmul(M.rot, b * 4, M.rot, p * 4, L.rot, b * 4);
      qrot(M.pos, b * 3, M.rot, p * 4, L.pos, b * 3);
      M.pos[b * 3] += M.pos[p * 3];
      M.pos[b * 3 + 1] += M.pos[p * 3 + 1];
      M.pos[b * 3 + 2] += M.pos[p * 3 + 2];
    }
  }

  /**
   * Rotate bone `b` by `angle` about a model-space axis. Uses the parent's model
   * rotation, so call `solve()` (or `solveChain`) first and turn parents before children.
   */
  turn(b: number, ax: number, ay: number, az: number, angle: number) {
    if (Math.abs(angle) < 1e-6 || b < 0) return;
    const p = this.skeleton.parent[b];
    _axis[0] = ax;
    _axis[1] = ay;
    _axis[2] = az;
    if (p >= 0) {
      // Axis into the parent's frame: conj(parentModel) * axis.
      _pm[0] = -this.model.rot[p * 4];
      _pm[1] = -this.model.rot[p * 4 + 1];
      _pm[2] = -this.model.rot[p * 4 + 2];
      _pm[3] = this.model.rot[p * 4 + 3];
      qrot(_axis, 0, _pm, 0, _axis, 0);
    }
    const s = Math.sin(angle / 2);
    _t[0] = _axis[0] * s;
    _t[1] = _axis[1] * s;
    _t[2] = _axis[2] * s;
    _t[3] = Math.cos(angle / 2);
    const o = b * 4;
    qmul(_acc, 0, _t, 0, this.local.rot, o);
    this.local.rot.set(_acc, o);
    this.solveFrom(b);
  }

  /** Re-solve bone `b` and everything after it (children always follow their parents). */
  solveFrom(b: number) {
    const { parent } = this.skeleton;
    const L = this.local;
    const M = this.model;
    for (let i = b; i < this.n; i++) {
      const p = parent[i];
      if (i !== b && !this.descends(i, b)) continue;
      if (p < 0) {
        M.rot.set(L.rot.subarray(i * 4, i * 4 + 4), i * 4);
        M.pos.set(L.pos.subarray(i * 3, i * 3 + 3), i * 3);
        continue;
      }
      qmul(M.rot, i * 4, M.rot, p * 4, L.rot, i * 4);
      qrot(M.pos, i * 3, M.rot, p * 4, L.pos, i * 3);
      M.pos[i * 3] += M.pos[p * 3];
      M.pos[i * 3 + 1] += M.pos[p * 3 + 1];
      M.pos[i * 3 + 2] += M.pos[p * 3 + 2];
    }
  }

  private descends(i: number, ancestor: number) {
    let p = this.skeleton.parent[i];
    while (p >= 0) {
      if (p === ancestor) return true;
      p = this.skeleton.parent[p];
    }
    return false;
  }
}

/** Raise a unit quaternion to a power (scale its angle), in place. */
export function scaleRotation(q: Float32Array, k: number) {
  if (k === 1) return;
  let w = q[3];
  if (w < 0) {
    q[0] = -q[0];
    q[1] = -q[1];
    q[2] = -q[2];
    w = -w;
  }
  const half = Math.acos(Math.min(1, w));
  const s = Math.sin(half);
  if (s < 1e-6) {
    q[0] = q[1] = q[2] = 0;
    q[3] = 1;
    return;
  }
  const ns = Math.sin(half * k) / s;
  q[0] *= ns;
  q[1] *= ns;
  q[2] *= ns;
  q[3] = Math.cos(half * k);
}

/**
 * Where in a locomotion loop each foot touches down: after its highest point
 * (mid-swing), the first moment it is back within a few centimetres of its
 * lowest. Heights are model-space Y of the ball bones.
 */
export function measurePlants(sampler: PoseSampler, clip: ClipData, leftBall: number, rightBall: number) {
  const N = 48;
  const h = [new Float32Array(N), new Float32Array(N)];
  const layer: Layer[] = [{ clip, weight: 1, time: 0 }];
  for (let i = 0; i < N; i++) {
    layer[0].time = (i / N) * clip.duration;
    sampler.blend(layer);
    sampler.solve();
    h[0][i] = sampler.model.pos[leftBall * 3 + 1];
    h[1][i] = sampler.model.pos[rightBall * 3 + 1];
  }
  sampler.rest();
  const plant = (hs: Float32Array) => {
    let hi = 0;
    let lo = 0;
    for (let i = 1; i < N; i++) {
      if (hs[i] > hs[hi]) hi = i;
      if (hs[i] < hs[lo]) lo = i;
    }
    const near = hs[lo] + (hs[hi] - hs[lo]) * 0.12;
    for (let k = 1; k <= N; k++) {
      const i = (hi + k) % N;
      if (hs[i] <= near) return i / N;
    }
    return lo / N;
  };
  return { leftPlant: plant(h[0]), rightPlant: plant(h[1]) };
}
