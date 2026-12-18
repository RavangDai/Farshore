// The strait's water: one WebGL pass over the sea plane, under the canvas.
//
// Every pixel below the horizon is projected onto the water (`strait-world`)
// and shaded there, so detail shrinks toward the horizon and Charybdis is a
// flattened funnel lying on the same plane as the ship. Layers, back to front:
//   - deep water, its colour darkening into Charybdis' funnel;
//   - the long swell the hull rides (the same waves as `swellAt`);
//   - a moving wave texture advected by Charybdis' current (two-phase flow
//     mapping, so it streams toward her eye without stretching), and finer
//     ripples on top, both feeding the surface normal;
//   - surface light: sky reflection by Fresnel, a moonlit glint, turquoise
//     light through the crests;
//   - foam: crest foam riding the current, the whirlpool's rotating spiral
//     arms and rim, surf at the foot of Scylla's crag, the ship's contact line,
//     bow wave and wake, and rings where the oars bite;
//   - rain rings, lightning, haze.
// If WebGL2 is unavailable the scene paints a simpler sea itself.

import { CENTRE_X, EYE, FOCAL, HORIZON, SHIP_LINE, UNITS_PER_METRE, type V, toWorld } from "./strait-world";
import { STRAIT } from "../encounters/strait-physics";

export type SeaSplash = { at: V; age: number; strength: number };
export type SeaParams = {
  /** Logical-to-stage camera and the canvas scale. */
  cam: { k: number; ox: number; oy: number };
  pxPerLogical: number;
  /** Seconds; frozen while paused or still. */
  time: number;
  /** Charybdis' strength now (1 is phase 2 on Normal) and how near the ship is to her (0-1). */
  strength: number;
  danger: number;
  /** The hull's waterline ends on the stage, and its speed through the water along its heading (m/s). */
  stern: V;
  bow: V;
  through: number;
  rowing: number;
  splashes: SeaSplash[];
  flash: number;
  /** 0 lite, 1 balanced, 2 cinematic. */
  detail: number;
};

const MAX_SPLASHES = 10;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 uRes;
uniform vec4 uCam;       // k, ox, oy, px per logical unit
uniform float uTime;
uniform vec2 uEye;       // world
uniform float uStrength;
uniform float uDanger;
uniform vec4 uHull;      // stern x,z, bow x,z (world)
uniform float uThrough;  // m/s through the water
uniform float uRowing;
uniform vec4 uSplash[${MAX_SPLASHES}]; // world x, z, age s, strength
uniform float uFlash;
uniform float uDetail;

const float HORIZON = ${HORIZON.toFixed(1)};
const float SHIP_LINE = ${SHIP_LINE.toFixed(1)};
const float FOCAL = ${FOCAL.toFixed(1)};
const float CENTRE_X = ${CENTRE_X.toFixed(1)};
const float CAM_H = ${(SHIP_LINE - HORIZON).toFixed(1)};
const float UPM = ${UNITS_PER_METRE.toFixed(4)};
const float TAU = 6.2831853;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.07 + vec2(11.3, 7.1); a *= 0.5; }
  return s / 0.875;
}
// Ridged noise: sharp crests, as wind-driven chop has.
float ridge(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { float n = 1.0 - abs(noise(p) * 2.0 - 1.0); s += a * n * n; p = p * 2.13 + vec2(5.2, 1.3); a *= 0.5; }
  return s / 0.875;
}

// --- the Gullet's current (world units / s): inward as the ship feels it, plus the swirl. ---
float currentMs(float metres) { return ${STRAIT.far.toFixed(3)} + ${STRAIT.near.toFixed(3)} * exp(-max(metres, 0.0) / ${STRAIT.reach.toFixed(3)}); }
vec2 flowAt(vec2 w) {
  vec2 rel = w - uEye;
  float d = max(length(rel), 1.0);
  vec2 dir = rel / d;
  float inward = uStrength * currentMs(d / UPM) * UPM;
  float swirl = uStrength * 9000.0 / (d + 140.0);
  // Far out the sea also runs with the wind, gently, toward the eye's side of the strait.
  vec2 wind = vec2(-14.0, 4.0);
  return -dir * inward + vec2(dir.y, -dir.x) * swirl + wind;
}

// --- The long swell (the hull rides the same waves: strait-world.ts SWELLS). ---
const vec4 SW0 = vec4(0.92, 0.39, 620.0, 7.0);
const vec4 SW1 = vec4(-0.35, 0.94, 410.0, 5.0);
const vec4 SW2 = vec4(0.6, -0.8, 260.0, 3.0);
const vec3 SWS = vec3(70.0, 55.0, 46.0);
float calm(vec2 w) { return 0.35 + 0.65 * min(1.0, length(w - uEye) / 520.0); }
vec3 swell(vec2 w) {
  // height, d/dx, d/dz
  vec3 r = vec3(0.0);
  vec4 s[3]; s[0] = SW0; s[1] = SW1; s[2] = SW2;
  for (int i = 0; i < 3; i++) {
    float k = TAU / s[i].z;
    float ph = k * (s[i].x * w.x + s[i].y * w.y - SWS[i] * uTime);
    r.x += s[i].w * sin(ph);
    r.y += s[i].w * k * s[i].x * cos(ph);
    r.z += s[i].w * k * s[i].y * cos(ph);
  }
  return r * calm(w);
}

// --- The moving wave texture, carried by the current (two-phase flow map). ---
float waves(vec2 w, vec2 flow, float scale) {
  const float T = 2.6;
  float p0 = fract(uTime / T), p1 = fract(uTime / T + 0.5);
  float blend = abs(1.0 - 2.0 * p0);
  vec2 a = (w - flow * p0 * T) * scale;
  vec2 b = (w - flow * p1 * T) * scale + vec2(0.37, 0.71);
  return mix(ridge(a), ridge(b), blend);
}

vec3 sky(float up) {
  vec3 horizon = vec3(0.20, 0.28, 0.35), zenith = vec3(0.05, 0.08, 0.14);
  return mix(horizon, zenith, smoothstep(0.0, 0.55, up)) * (1.0 + 1.6 * uFlash) + vec3(0.25, 0.2, 0.4) * uFlash;
}

// Vhorrak's crag: the same edge as cragEdge() in strait-world.ts.
float cragEdge(float y) {
  return 1050.0 + max(0.0, 560.0 - y) * 0.42 + max(0.0, 230.0 - y) * 0.9 + sin(y / 37.0) * 9.0 + sin(y / 17.0 + 1.3) * 5.0 + sin(y / 71.0 + 0.4) * 12.0;
}

vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
// Voronoi blocks: x nearest distance, y the gap to the second (small at a crack), zw the cell.
vec4 voronoi(vec2 x) {
  vec2 n = floor(x), f = fract(x);
  float f1 = 9.0, f2 = 9.0;
  vec2 id = vec2(0.0);
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g) * 0.8 + 0.1;
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < f1) { f2 = f1; f1 = d; id = n + g; } else if (d < f2) { f2 = d; }
    }
  return vec4(sqrt(f1), sqrt(f2) - sqrt(f1), id);
}

// The crag, painted: slate blocks each turned its own way to the light from the upper left,
// banded like a painting, cracked between, grained, streaked by rain, mossed on the ledges.
vec3 crag(vec2 st, float edge) {
  vec2 warp = vec2(noise(st / 70.0), noise(st / 70.0 + 7.3)) - 0.5;
  // Great masses of rock, each turned its own way to the light...
  vec4 mass = voronoi((st + warp * 90.0) / vec2(330.0, 250.0));
  vec2 mr = hash22(mass.zw * 3.7 + 1.9);
  float massLight = 0.72 + 0.5 * mr.x;
  // ...broken into blocks of every size.
  vec2 q = (st + warp * 46.0) / (vec2(150.0, 104.0) * (0.65 + 0.7 * mr.y));
  vec4 v = voronoi(q);
  vec2 id = v.zw;
  vec2 r = hash22(id * 1.37 + 4.1), r2 = hash22(id * 2.71 + 9.7);
  vec2 centre = id + hash22(id) * 0.8 + 0.1;
  vec2 inCell = q - centre;
  // A third of the blocks show a ledge on top, the rest face the sea.
  bool ledge = r.y > 0.66;
  vec3 nrm = ledge ? normalize(vec3((r.x - 0.5) * 0.6, -1.2, 0.7)) : normalize(vec3(-0.35 - r.x * 0.9, (r.y - 0.45) * 0.9, 1.0));
  // Within a ledge block the top gives way to its face partway down.
  if (ledge && inCell.y > -0.05 + (r2.y - 0.5) * 0.2) nrm = normalize(vec3(-0.5 - r.x * 0.5, 0.15, 1.0));
  float grain = fbm3(st / 10.0);
  float fine = noise(st / 2.6);
  vec3 n2 = normalize(nrm + vec3(grain - 0.5, fine - 0.5, 0.0) * 0.45);
  vec3 L = normalize(vec3(-0.6, -0.62, 0.5));
  float diff = max(dot(n2, L), 0.0);
  diff = mix(diff, floor(diff * 4.0 + 0.5) / 4.0, 0.4);
  vec3 slate = mix(vec3(0.20, 0.23, 0.28), vec3(0.27, 0.29, 0.32), r2.x);
  slate = mix(slate, vec3(0.24, 0.25, 0.25), step(0.8, r.x) * 0.5);
  vec3 col = slate * (0.3 + 1.2 * diff) * massLight * (0.86 + 0.28 * r2.y) + vec3(0.02, 0.03, 0.05);
  // Moss where the rock faces up.
  float up = clamp(-n2.y, 0.0, 1.0);
  float moss = smoothstep(0.45, 0.7, up) * smoothstep(0.42, 0.66, fbm3(st / 18.0 + id * 3.1));
  col = mix(col, vec3(0.31, 0.38, 0.13) * (0.55 + 0.8 * diff), moss * 0.9);
  // Shade under each block's overhang; light on its upper-left lip.
  col *= 1.0 - 0.3 * smoothstep(-0.05, 0.45, inCell.y);
  // Cracks: deep between the masses, finer and broken between blocks.
  float width = 0.012 + 0.035 * noise(st / 40.0);
  float crack = (1.0 - smoothstep(0.004, width, v.y)) * smoothstep(0.25, 0.5, noise(st / 26.0 + 3.0));
  float rift = 1.0 - smoothstep(0.004, 0.032, mass.y);
  float lip = (1.0 - smoothstep(0.02, 0.12, v.y)) * step(inCell.y + inCell.x * 0.4, -0.12);
  col += vec3(0.20, 0.22, 0.24) * lip * 0.5;
  col *= 1.0 - 0.5 * crack;
  col *= 1.0 - 0.7 * rift;
  // Hairline fractures running down the faces.
  float fracture = smoothstep(0.93, 0.985, noise(vec2(st.x / 2.2 + noise(st / 30.0) * 6.0, st.y / 40.0)));
  col *= 1.0 - 0.45 * fracture * (1.0 - up);
  // Rain running down the faces.
  float streak = smoothstep(0.62, 0.92, noise(vec2(st.x / 5.0, st.y / 110.0)));
  col *= 1.0 - 0.22 * streak * (1.0 - up);
  col += vec3(0.05, 0.07, 0.09) * smoothstep(0.82, 0.98, noise(vec2(st.x / 3.0, st.y / 60.0 - uTime * 0.8))) * (1.0 - up);
  // A wet rim along the sea-facing edge.
  float rim = 1.0 - smoothstep(0.0, 7.0, st.x - edge);
  col += vec3(0.10, 0.13, 0.16) * rim;
  // The top of the crag fades into the storm.
  float haze = 1.0 - smoothstep(30.0, 600.0, st.y);
  col = mix(col, vec3(0.08, 0.11, 0.17), haze * 0.72);
  return col * (1.0 + 0.7 * uFlash);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 st = (px / uCam.w - uCam.yz) / uCam.x;
  float edge = cragEdge(st.y);
  if (st.x > edge) {
    outColor = vec4(crag(st, edge), 1.0);
    return;
  }
  float rows = st.y - HORIZON;
  if (rows < 0.6) { outColor = vec4(sky(0.2), 1.0); return; }
  float rho = CAM_H / rows;
  vec2 w = vec2(CENTRE_X + (st.x - CENTRE_X) * rho, FOCAL * rho);
  // World units a screen pixel covers here: detail finer than this fades to its average.
  float footprint = rho * rho * FOCAL / CAM_H / (uCam.x * uCam.w);
  float sharp = 1.0 - smoothstep(4.0, 26.0, footprint);
  float sharpFine = 1.0 - smoothstep(1.5, 8.0, footprint);
  float far = smoothstep(1800.0, 5200.0, w.y);

  vec2 rel = w - uEye;
  float d = length(rel);
  vec2 dir = rel / max(d, 1.0);
  vec2 flow = flowAt(w);
  float throatR = 58.0 * (1.0 + 0.12 * uDanger);
  float funnelR = 190.0 * (0.9 + 0.15 * uStrength) * (1.0 + 0.1 * uDanger);
  float armsR = 640.0 * (0.85 + 0.15 * uStrength);

  // ---- Height field: swell + advected chop + fine ripples + the Gullet's funnel ----
  vec3 sw = swell(w);
  float e = max(3.0, footprint * 1.2);
  // The chop varies across the sea, so no two stretches repeat.
  float rough = 0.7 + 0.6 * noise(w / 900.0 + uTime * 0.02);
  float chopAmp = 9.0 * sharp * rough, fineAmp = 3.0 * sharpFine;
  float h0 = waves(w, flow, 1.0 / 70.0), hx = waves(w + vec2(e, 0.0), flow, 1.0 / 70.0), hz = waves(w + vec2(0.0, e), flow, 1.0 / 70.0);
  vec2 fineFlow = flow * 1.25;
  float f0 = waves(w, fineFlow, 1.0 / 19.0), fx = waves(w + vec2(e, 0.0), fineFlow, 1.0 / 19.0), fz = waves(w + vec2(0.0, e), fineFlow, 1.0 / 19.0);
  // Far off the long swell lines up into bands: let it fade into the chop there.
  vec2 grad = sw.yz * (1.0 - 0.8 * far) + (vec2(hx - h0, hz - h0) * chopAmp + vec2(fx - f0, fz - f0) * fineAmp) / e;

  // The funnel: the sea falls away toward the eye, steepest near the throat.
  float fd = d / funnelR;
  float funnelSlope = 2.2 * (1.0 - smoothstep(0.0, 1.25, fd)) * (0.6 + 0.4 * uStrength);
  grad += dir * funnelSlope;

  // Oar splashes: rings spreading from each bite.
  float splashFoam = 0.0;
  for (int i = 0; i < ${MAX_SPLASHES}; i++) {
    vec4 s = uSplash[i];
    if (s.w <= 0.0) continue;
    vec2 q = w - s.xy;
    float sd = length(q);
    float r = s.z * 95.0;
    float env = exp(-s.z * 2.2) * s.w;
    float ring = (sd - r) / (5.0 + s.z * 14.0);
    grad += (q / max(sd, 1.0)) * cos(ring * 2.5) * exp(-ring * ring) * env * 1.2;
    splashFoam += exp(-sd * sd / (90.0 + s.z * 900.0)) * exp(-s.z * 3.5) * s.w;
  }

  vec3 n = normalize(vec3(-grad.x, 1.0, -grad.y));
  vec3 view = normalize(vec3(w.x - CENTRE_X, -CAM_H, w.y));
  float cosV = max(dot(n, -view), 0.0);
  float fres = 0.03 + 0.97 * pow(1.0 - cosV, 5.0);
  vec3 refl = reflect(view, n);

  // ---- Colour ----
  vec3 deep = vec3(0.016, 0.055, 0.098);
  vec3 body = vec3(0.028, 0.12, 0.16);
  float crest = clamp((sw.x / 12.0) * 0.5 + 0.5, 0.0, 1.0) * 0.5 * (1.0 - far) + h0 * 0.6;
  vec3 col = mix(deep, body, clamp(crest, 0.0, 1.0));
  // Turquoise light through the thin crests, facing the moon.
  vec3 moon = normalize(vec3(-0.45, 0.62, 0.64));
  float through = pow(clamp(h0 * 1.4 - 0.25, 0.0, 1.0), 2.0) * (0.55 + 0.45 * max(dot(n, moon), 0.0));
  col += vec3(0.05, 0.30, 0.30) * through * (0.6 + 0.6 * sharp);
  col = mix(col, sky(refl.y), fres * 0.8);
  float glint = pow(max(dot(refl, moon), 0.0), 140.0) * (0.7 + 2.5 * uFlash);
  col += vec3(0.75, 0.85, 0.9) * glint * sharp;

  // ---- the Gullet ----
  float ang = atan(rel.y, rel.x);
  float lr = log(max(d, 6.0));
  float spin = uTime * (0.75 + 0.55 * uStrength + 0.7 * uDanger);
  // A rotating logarithmic spiral: its arms seem to run inward as it turns.
  float phi = ang + 2.8 * lr - spin;
  float zone = 1.0 - smoothstep(funnelR * 0.5, armsR, d);
  // Her water: turquoise, brightest on the funnel's walls, the far wall facing us brighter still.
  float farWall = 0.65 + 0.35 * smoothstep(-0.4, 0.6, dir.y);
  float wallBand = smoothstep(throatR * 0.9, funnelR * 0.55, d) * (1.0 - smoothstep(funnelR * 0.7, funnelR * 1.35, d));
  col = mix(col, vec3(0.03, 0.27, 0.30), zone * 0.7);
  col = mix(col, vec3(0.05, 0.48, 0.50) * farWall, wallBand * (0.75 + 0.2 * sin(phi * 5.0 + uTime)));
  // Foam arms spiralling in, broken into streaks.
  float armWave = sin(phi * 4.0 + 1.8 * noise(vec2(phi * 1.1, lr * 2.2)));
  float streakN = noise(vec2(phi * 6.5, lr * 15.0 - uTime * 1.4));
  float foamArm = smoothstep(0.3, 0.9, armWave * 0.55 + streakN * 0.75 - 0.1);
  float armMask = smoothstep(throatR * 0.8, funnelR * 0.6, d) * (1.0 - smoothstep(armsR * 0.55, armsR * 1.1, d));
  vec3 foamCol = mix(vec3(0.45, 0.88, 0.86), vec3(0.88, 0.99, 0.98), streakN);
  col = mix(col, foamCol, foamArm * armMask * (0.7 + 0.25 * uDanger) * (0.55 + 0.45 * sharp));
  // Spray churning on the throat's lip.
  float lipRing = exp(-pow((d - throatR * 1.35) / (throatR * 0.4), 2.0)) * (0.55 + 0.45 * noise(vec2(phi * 12.0, uTime * 2.4)));
  col = mix(col, vec3(0.78, 0.96, 0.96), lipRing * 0.8);
  // The throat: no light comes back from it.
  float throat = 1.0 - smoothstep(throatR * 0.45, throatR * 1.15, d);
  col = mix(col, vec3(0.0, 0.008, 0.016), throat);
  col += vec3(0.06, 0.2, 0.22) * (1.0 - smoothstep(throatR, throatR * 2.2, d)) * (1.0 - throat) * (0.5 + 0.5 * noise(vec2(phi * 4.0, uTime)));
  // Her current, written on the open sea: long streaks lying along the flow.
  float flowSpeed = length(flow);
  vec2 fdir = flow / max(flowSpeed, 1.0);
  vec2 along = vec2(dot(w, fdir), dot(w, vec2(-fdir.y, fdir.x)));
  float streaks = smoothstep(0.68, 0.94, noise(vec2(along.x / 80.0 - uTime * flowSpeed / 80.0, along.y / 6.5))) * smoothstep(25.0, 120.0, flowSpeed) * sharp;

  // ---- Foam on the open sea: on the crests, carried by the current ----
  float crestFoam = smoothstep(0.64, 0.9, h0 + sw.x / 30.0) * smoothstep(0.35, 0.8, waves(w, flow, 1.0 / 32.0));
  crestFoam *= (0.4 + 0.6 * zone) * sharp;
  col = mix(col, vec3(0.72, 0.92, 0.92), clamp(crestFoam * 0.7 + streaks * 0.4, 0.0, 1.0));

  // ---- Surf at the foot of Vhorrak's crag and around the stacks before it ----
  float cliffDx = st.x - edge;
  float surfNoise = noise(vec2(st.y * 0.06, uTime * 0.9)) * 0.6 + noise(vec2(st.x * 0.05 + uTime * 0.4, st.y * 0.09)) * 0.4;
  float surge = 0.5 + 0.5 * sin(uTime * 1.7 + st.y * 0.035);
  float surfBand = smoothstep(-14.0 - 26.0 * surge, -2.0, cliffDx);
  float surf = surfBand * smoothstep(0.45, 0.8, surfNoise + 0.2 * surge + noise(vec2(st.x * 0.15, st.y * 0.2 - uTime * 2.0)) * 0.35) * smoothstep(540.0, 620.0, st.y) * 0.75;
  vec3 stacks[2]; stacks[0] = vec3(1180.0, 772.0, 92.0); stacks[1] = vec3(1246.0, 892.0, 58.0);
  for (int i = 0; i < 2; i++) {
    vec2 q = (st - stacks[i].xy) / vec2(1.0, 0.45);
    float sd = length(q) / stacks[i].z;
    surf = max(surf, (1.0 - smoothstep(0.95, 1.35 + 0.25 * surge, sd)) * smoothstep(0.3, 0.7, surfNoise + 0.2 * surge));
  }
  col = mix(col, vec3(0.84, 0.97, 0.97), surf * 0.85);

  // ---- The ship: its shadow, contact foam, bow wave and wake ----
  vec2 S = uHull.xy, B = uHull.zw;
  vec2 hd = normalize(B - S);
  vec2 hn = vec2(-hd.y, hd.x);
  vec2 q = w - S;
  float hl = length(B - S);
  float alongHull = dot(q, hd), lat = dot(q, hn);
  float segT = clamp(alongHull / hl, 0.0, 1.0);
  float hullDist = length(q - hd * segT * hl);
  float speed = clamp(uThrough / 4.0, 0.0, 1.5);
  col *= 1.0 - 0.4 * exp(-hullDist / 34.0);
  float contact = exp(-pow(hullDist / (7.0 + 9.0 * speed), 2.0)) * (0.3 + 0.4 * noise(vec2(alongHull * 0.08 - uTime * 3.0, lat * 0.2))) * (0.4 + 0.6 * speed);
  vec2 qb = w - B;
  float bowWave = exp(-dot(qb, qb) / (900.0 + 2500.0 * speed)) * speed;
  // The wake: a turbulent wash straight behind and the two arms of the V.
  float behind = -alongHull;
  float wakeLen = 140.0 + 340.0 * speed;
  float fadeWake = smoothstep(0.0, 18.0, behind) * (1.0 - smoothstep(0.0, wakeLen, behind));
  float washW = 12.0 + behind * 0.14;
  float wash = exp(-pow(lat / washW, 2.0)) * (0.45 + 0.55 * noise(vec2(behind * 0.06 + uTime * 2.5, lat * 0.25)));
  float armW = 5.0 + behind * 0.05;
  float vArms = exp(-pow((abs(lat) - behind * 0.34) / armW, 2.0)) * (0.5 + 0.5 * noise(vec2(behind * 0.1, uTime)));
  float wake = (wash * 0.9 + vArms * 0.7) * fadeWake * smoothstep(0.05, 0.6, speed);
  float shipFoam = clamp(contact + bowWave * 0.9 + wake + splashFoam, 0.0, 1.0);
  col = mix(col, vec3(0.86, 0.97, 0.97), shipFoam * 0.9);

  // ---- Rain rings ----
  if (uDetail > 0.5 && w.y < 3200.0) {
    vec2 cell = floor(w / 34.0);
    float rnd = hash(cell);
    float life = fract(uTime * 1.3 + rnd * 7.0);
    vec2 centre = (cell + vec2(hash(cell + 3.1), hash(cell + 7.7))) * 34.0;
    float rr = length(w - centre);
    col += vec3(0.45, 0.6, 0.65) * exp(-pow((rr - life * 13.0) / 1.6, 2.0)) * (1.0 - life) * 0.16 * step(0.55, rnd) * sharp;
  }

  // ---- Haze toward the horizon ----
  float haze = smoothstep(1900.0, 9500.0, w.y);
  col = mix(col, vec3(0.16, 0.23, 0.30) * (1.0 + 1.2 * uFlash), haze);
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
  outColor = vec4(col, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Strait water shader: ${log}`);
  }
  return shader;
}

/** The WebGL water. `create` returns null where WebGL2 is unavailable. */
export class StraitSea {
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private splashData = new Float32Array(MAX_SPLASHES * 4);
  lost = false;
  /** The time the water was last drawn at, for the browser checks. */
  lastTime = 0;

  private constructor(
    readonly canvas: HTMLCanvasElement,
    private gl: WebGL2RenderingContext,
    private program: WebGLProgram,
  ) {
    canvas.addEventListener("webglcontextlost", e => {
      e.preventDefault();
      this.lost = true;
    });
  }

  static create(canvas: HTMLCanvasElement): StraitSea | null {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: "high-performance" });
    if (!gl) return null;
    try {
      const program = gl.createProgram()!;
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "link failed");
      gl.useProgram(program);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(program, "aPos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const sea = new StraitSea(canvas, gl, program);
      for (const name of ["uRes", "uCam", "uTime", "uEye", "uStrength", "uDanger", "uHull", "uThrough", "uRowing", "uSplash", "uFlash", "uDetail"]) sea.uniforms[name] = gl.getUniformLocation(program, name);
      return sea;
    } catch (error) {
      console.warn(error);
      return null;
    }
  }

  /** Size the drawing buffer: `scale` of the 2D canvas's pixels (the water is soft; a smaller buffer is cheaper). */
  resize(width: number, height: number) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  render(p: SeaParams) {
    if (this.lost) return;
    const { gl, uniforms: u } = this;
    const w = this.canvas.width, h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.program);
    gl.uniform2f(u.uRes, w, h);
    gl.uniform4f(u.uCam, p.cam.k, p.cam.ox, p.cam.oy, p.pxPerLogical);
    gl.uniform1f(u.uTime, p.time);
    const eye = toWorld(EYE.x, EYE.y);
    gl.uniform2f(u.uEye, eye.x, eye.z);
    gl.uniform1f(u.uStrength, p.strength);
    gl.uniform1f(u.uDanger, p.danger);
    const stern = toWorld(p.stern.x, p.stern.y), bow = toWorld(p.bow.x, p.bow.y);
    gl.uniform4f(u.uHull, stern.x, stern.z, bow.x, bow.z);
    gl.uniform1f(u.uThrough, p.through);
    gl.uniform1f(u.uRowing, p.rowing);
    this.splashData.fill(0);
    p.splashes.slice(-MAX_SPLASHES).forEach((s, i) => {
      const at = toWorld(s.at.x, s.at.y);
      this.splashData.set([at.x, at.z, s.age, s.strength], i * 4);
    });
    gl.uniform4fv(u.uSplash, this.splashData);
    gl.uniform1f(u.uFlash, p.flash);
    gl.uniform1f(u.uDetail, p.detail);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lastTime = p.time;
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
