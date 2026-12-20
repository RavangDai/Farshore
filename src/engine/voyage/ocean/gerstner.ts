// The voyage's sea surface: a sum of Gerstner waves (M4.5).
//
// One table drives both sides: `waveGLSL()` writes the shader function from it
// (the ocean's vertices and its per-pixel normals), and `sampleWaves()` /
// `waterHeight()` evaluate the same sum on the CPU, so the Farshore floats on
// exactly the sea that is drawn: heave, pitch and roll come from the surface
// under her bow, stern and sides.
//
// The waves run with the wind (toward her port bow, from the starboard
// quarter). Their height grows with the weather's `storm`; their choppiness
// (the horizontal pinch that sharpens crests) too. The sum of steepness stays
// below 1, so crests never loop over themselves.

export type Wave = {
  /** Direction of travel, degrees from the wind's. */
  angle: number;
  /** Wavelength, metres. */
  length: number;
  /** Share of the sea's height. */
  amp: number;
  /** Steepness share (0 - 1): how sharp its crests get at full chop. */
  steep: number;
  /** Phase offset, radians. */
  phase: number;
};

export const WAVES: readonly Wave[] = [
  { angle: 0, length: 58, amp: 1, steep: 0.55, phase: 0 },
  { angle: 28, length: 37, amp: 0.55, steep: 0.6, phase: 1.7 },
  { angle: -34, length: 23, amp: 0.34, steep: 0.62, phase: 4.1 },
  { angle: 62, length: 14.5, amp: 0.19, steep: 0.7, phase: 2.6 },
  { angle: -71, length: 9.2, amp: 0.11, steep: 0.72, phase: 5.3 },
  { angle: 12, length: 5.8, amp: 0.065, steep: 0.75, phase: 0.9 },
];

const G = 9.81;

/** The wind's heading on the water (towards which it blows): the ship frame's port bow (unit x, z). */
export const WAVE_WIND: readonly [number, number] = [-0.6, 0.8];

export type SeaState = {
  /** Each wave's unit direction (x, z), wavenumber, angular speed, amplitude, horizontal reach (Q*A) and phase. */
  dx: Float64Array;
  dz: Float64Array;
  k: Float64Array;
  w: Float64Array;
  a: Float64Array;
  qa: Float64Array;
  ph: Float64Array;
  /** The sea's tallest wave amplitude (metres), for cameras and spray. */
  height: number;
};

/**
 * The sea for a storm level 0 (glass-calm) to 1 (a full storm). `mirror` -1
 * mirrors the whole field across the ship's course (x to -x): each route
 * mirrors its layout, and the wind and waves mirror with it.
 */
export function seaState(storm: number, mirror: 1 | -1 = 1): SeaState {
  const n = WAVES.length;
  const s: SeaState = { dx: new Float64Array(n), dz: new Float64Array(n), k: new Float64Array(n), w: new Float64Array(n), a: new Float64Array(n), qa: new Float64Array(n), ph: new Float64Array(n), height: 0 };
  const base = Math.atan2(WAVE_WIND[0], WAVE_WIND[1]);
  const height = 0.3 + Math.max(0, Math.min(1, storm)) * 1.15;
  const chop = 0.25 + 0.75 * Math.max(0, Math.min(1, storm));
  WAVES.forEach((wave, i) => {
    const ang = base + (wave.angle * Math.PI) / 180;
    s.dx[i] = Math.sin(ang) * mirror;
    s.dz[i] = Math.cos(ang);
    s.k[i] = (2 * Math.PI) / wave.length;
    s.w[i] = Math.sqrt(G * s.k[i]);
    s.a[i] = wave.amp * height;
    s.qa[i] = (wave.steep * chop) / (s.k[i] * n);
    s.ph[i] = wave.phase;
  });
  s.height = height;
  return s;
}

/** The surface point that started at (x, z): its displacement (dx, dy, dz) and the crest pinch (1 flat - 0 folding). */
export function sampleWaves(s: SeaState, x: number, z: number, t: number, out: Float64Array = new Float64Array(4)) {
  let px = 0, py = 0, pz = 0, pinch = 0;
  for (let i = 0; i < s.k.length; i++) {
    const th = s.k[i] * (s.dx[i] * x + s.dz[i] * z) - s.w[i] * t + s.ph[i];
    const c = Math.cos(th), sn = Math.sin(th);
    px += s.qa[i] * s.dx[i] * c;
    pz += s.qa[i] * s.dz[i] * c;
    py += s.a[i] * sn;
    pinch += s.qa[i] * s.k[i] * sn;
  }
  out[0] = px;
  out[1] = py;
  out[2] = pz;
  out[3] = 1 - pinch;
  return out;
}

/** The water's height at a world point (x, z): the displaced surface found by fixed-point iteration (3 steps). */
export function waterHeight(s: SeaState, x: number, z: number, t: number) {
  let x0 = x, z0 = z;
  const { dx, dz, k, w, a, qa, ph } = s;
  // The inverse steps only need horizontal displacement. The final sample only needs height.
  for (let step = 0; step < 3; step++) {
    let px = 0, pz = 0;
    for (let i = 0; i < k.length; i++) {
      const c = Math.cos(k[i] * (dx[i] * x0 + dz[i] * z0) - w[i] * t + ph[i]);
      px += qa[i] * dx[i] * c;
      pz += qa[i] * dz[i] * c;
    }
    x0 = x - px;
    z0 = z - pz;
  }
  let height = 0;
  for (let i = 0; i < k.length; i++) {
    height += a[i] * Math.sin(k[i] * (dx[i] * x0 + dz[i] * z0) - w[i] * t + ph[i]);
  }
  return height;
}

export type Float = { heave: number; pitch: number; roll: number };

/** The bow-to-stern pitch alone, for samples of the camera's bow-impact history. */
export function pitchAt(s: SeaState, z: number, t: number, length: number, beam: number) {
  const L = length * 0.38, halfSpan = beam * 0.42 * 0.5;
  let bow = 0, stern = 0;
  for (let i = -1; i <= 1; i++) {
    bow += waterHeight(s, i * halfSpan, z + L, t);
    stern += waterHeight(s, i * halfSpan, z - L, t);
  }
  return bowPitch(bow, stern, L);
}

const bowPitch = (bow: number, stern: number, length: number) => -Math.atan2((bow - stern) / 3, 2 * length) * 0.75;

/**
 * How the Farshore rides the sea at (x, z): heave from the mean of the water
 * under her, pitch from bow against stern, roll from side against side. Her
 * mass and length average the short waves away (several points along each
 * line), and the result is eased, so she lifts and leans rather than jitters.
 */
export function floatShip(s: SeaState, x: number, z: number, t: number, length: number, beam: number, out: Float = { heave: 0, pitch: 0, roll: 0 }): Float {
  const L = length * 0.38, B = beam * 0.42;
  let sum = 0, bow = 0, stern = 0, port = 0, star = 0;
  for (let i = -1; i <= 1; i++) {
    const o = i * 0.5;
    const b = waterHeight(s, x + o * B, z + L, t);
    const st = waterHeight(s, x + o * B, z - L, t);
    const p = waterHeight(s, x - B, z + o * L, t);
    const sb = waterHeight(s, x + B, z + o * L, t);
    bow += b;
    stern += st;
    port += p;
    star += sb;
    sum += b + st + p + sb;
  }
  out.heave = (sum / 12) * 0.85;
  // Bow up (bow water higher) is a negative pitch about +x in Babylon's left-handed frame.
  out.pitch = bowPitch(bow, stern, L);
  // Starboard side lifted leans her to port: positive roll about +z.
  out.roll = Math.atan2((star - port) / 3, 2 * B) * 0.6;
  return out;
}

const f = (n: number) => {
  const s = n.toPrecision(7);
  return s.includes(".") || s.includes("e") ? s : `${s}.0`;
};

/**
 * The GLSL for this sea: `vec4 fsWaves(vec2 p, float t, out vec3 nrm)` returns
 * the displacement (xyz) and the crest pinch (w), and writes the surface
 * normal. `scale` multiplies every amplitude (the shader's uniform for the
 * weather), so one compiled shader serves every route; the CPU side builds
 * its SeaState with the same storm level.
 */
export function waveGLSL(): string {
  const n = WAVES.length;
  const base = Math.atan2(WAVE_WIND[0], WAVE_WIND[1]);
  const lines = WAVES.map((wave, i) => {
    const ang = base + (wave.angle * Math.PI) / 180;
    const k = (2 * Math.PI) / wave.length;
    return `  fsWave(p, t, vec2(${f(Math.sin(ang))}, ${f(Math.cos(ang))}), ${f(k)}, ${f(Math.sqrt(G * k))}, ${f(wave.amp)} * height, ${f(wave.steep / (k * n))} * chop, ${f(wave.phase)}, d, nrm); // wave ${i}`;
  });
  return `
void fsWave(vec2 p, float t, vec2 dir, float k, float w, float a, float qa, float ph, inout vec4 d, inout vec3 nrm) {
  float th = k * dot(dir, p) - w * t + ph;
  float c = cos(th), s = sin(th);
  d.xz += qa * dir * c;
  d.y += a * s;
  d.w += qa * k * s;
  nrm.xz -= dir * (k * a * c);
  nrm.y -= qa * k * s;
}
vec4 fsWaves(vec2 p, float t, float height, float chop, out vec3 nrm) {
  vec4 d = vec4(0.0);
  nrm = vec3(0.0, 1.0, 0.0);
${lines.join("\n")}
  d.w = 1.0 - d.w;
  nrm = normalize(nrm);
  return d;
}`;
}

/** The storm level's height and chop, as the shader's uniforms take them. */
export const seaUniforms = (storm: number) => ({ height: 0.3 + Math.max(0, Math.min(1, storm)) * 1.15, chop: 0.25 + 0.75 * Math.max(0, Math.min(1, storm)) });
