// The air of the trials: volumetric fog and light, and rain, as shader source
// both renderers share (Babylon for the trials at sea, three.js for the garden,
// the cave and the hall).
//
// Two full-screen passes over a finished picture and its depth:
//
//   march       at half size: walks each pixel's ray through the air, adding the
//               light the fog there scatters toward the eye and losing what is
//               behind it. At every step it asks the sun's own shadow map whether
//               the light reaches that air, so a cliff, a sail or a column throws
//               a shaft of shade through the fog, not a painted streak. Lamps
//               glow in it (solved exactly, not stepped), lightning fills it.
//   composite   at full size: the picture through that air, kept sharp at every
//               edge, with the rain drawn into it.
//
// The rain is not particles. Drops falling past a moving eye all run parallel to
// one direction, the rain's motion less the eye's, so they are drawn on nested
// cylinders round that line: streaks lean, lengthen and stream at the glass
// exactly as she turns and gathers way. Each cylinder stands at a real distance,
// so rock and rigging hide what is behind them and the fog dims what is far.
//
// GLSL in the dialect both libraries accept (texture2D, gl_FragColor).

/** Lamps that can glow in the fog at once. */
export const LAMPS = 8;

/** Uniform names the march needs (vec4 unless noted), for the bindings. */
export const MARCH_UNIFORMS = ["invViewProjection", "lightMatrix", "eye", "sunDir", "sunColour", "skyColour", "air", "bank", "drift", "flash", "flashColour", "shadowInfo", "lampAt", "lampColour", "marchSize"] as const;
export const COMPOSITE_UNIFORMS = ["invViewProjection", "eye", "sunDir", "sunColour", "skyColour", "flash", "flashColour", "rainAxis", "rain", "fogSize", "grade"] as const;

const WORLD = `
vec3 worldAt(vec2 uv, float depth) {
  vec4 p = invViewProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
// How strongly fog throws light on toward the eye: a bright lobe round the lamp, a faint one all about.
float lobe(float c, float g) {
  float d = 1.0 + g * g - 2.0 * g * c;
  return (1.0 - g * g) / (d * sqrt(d));
}
`;

export type MarchOptions = {
  /** Steps along each ray. */
  steps: number;
  /** The sun's shadow map: "depth" holds 0 - 1 along the light in red, "compare" is a depth texture the hardware compares (three.js), "none" leaves the air unshaded. */
  shadow: "depth" | "compare" | "none";
  /** Farthest the ray is walked (m); past it the fog is worked out in one go. */
  far: number;
  /** How fine the fog's clouds are: 1 at sea (some 90 m across), more in a garden or a room. */
  grain?: number;
  /** One lamp that throws a cone of light and its own shadows through the fog (three.js only). */
  spot?: boolean;
};

/**
 * The march. `air`: density at the ground (per metre), how fast it thins with height (1/m), the ground's level, the
 * lobe's sharpness. `bank`: a bank of heavier weather standing across the way: its near face along z, its depth, its
 * extra density, and how streaked with falling rain the air is. `drift`: the noise's offset (x, y, z) and strength.
 */
export const marchFragment = (o: MarchOptions) => `
precision highp float;
varying vec2 vUV;
uniform highp sampler2D depthMap;
uniform sampler2D noiseMap;
${o.shadow === "none" ? "" : o.shadow === "compare" ? "uniform highp sampler2DShadow shadowMap;" : "uniform highp sampler2D shadowMap;"}
uniform mat4 invViewProjection;
uniform mat4 lightMatrix;
uniform vec3 eye;
uniform vec4 sunDir;
uniform vec4 sunColour;
uniform vec4 skyColour;
uniform vec4 air;
uniform vec4 bank;
uniform vec4 drift;
uniform vec4 flash;
uniform vec4 flashColour;
uniform vec4 shadowInfo;
uniform vec4 lampAt[${LAMPS}];
uniform vec4 lampColour[${LAMPS}];
uniform vec4 marchSize;
${o.spot ? `uniform highp sampler2DShadow spotMap;
uniform mat4 spotMatrix;
uniform vec4 spotAt;
uniform vec4 spotWay;
uniform vec4 spotColour;
// The lamp's cone at a point of the air: its spread, its falling off, and whatever stands in its way.
vec3 beamAt(vec3 p) {
  vec3 q = p - spotAt.xyz;
  float r2 = dot(q, q), cone = smoothstep(spotWay.w, spotColour.w, dot(q, spotWay.xyz) / sqrt(max(1e-4, r2)));
  if (cone <= 0.0) return vec3(0.0);
  vec4 s = spotMatrix * vec4(p, 1.0);
  vec3 k = s.xyz / s.w * 0.5 + 0.5;
  return spotColour.rgb * (spotAt.w * cone * texture(spotMap, vec3(k.xy, k.z - 0.0012)) / (0.7 + r2 * 0.16));
}` : ""}
${WORLD}
float lit(vec3 p) {
${o.shadow === "none" ? "  return 1.0;" : `  vec4 s = lightMatrix * vec4(p, 1.0);
  vec3 q = s.xyz / s.w;
  vec2 uv = q.xy * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return sunDir.w;
  // Toward the map's edge the shade gives way to the light the air beyond it is given: no seam down the sky.
  vec2 rim = abs(q.xy);
  float inside = 1.0 - smoothstep(0.62, 0.98, max(rim.x, rim.y));
  float d = (q.z + shadowInfo.x) / shadowInfo.y;
  ${o.shadow === "compare" ? "float open = texture(shadowMap, vec3(uv, min(1.0, d - shadowInfo.z)));" : `float m = texture2D(shadowMap, uv).r;
  // Soft over a hand's breadth of depth: the fog has no hard edges.
  float open = clamp(1.0 - (d - m - shadowInfo.z) * shadowInfo.w, 0.0, 1.0);`}
  return mix(sunDir.w, open, inside);`}
}
float thick(vec3 p) {
  float h = max(0.0, p.y - air.z);
  float d = air.x * exp(-h * air.y);
  // Drifting: two sizes of cloud, sliding over one another.
  vec3 q = (p + drift.xyz) * ${(o.grain ?? 1).toFixed(2)};
  float n = texture2D(noiseMap, q.xz * 0.0105 + q.y * 0.011).g * 0.62 + texture2D(noiseMap, q.zx * 0.031 + vec2(q.y * 0.037, 0.0)).b * 0.38;
  d *= 1.0 + (n - 0.5) * 2.6 * drift.w;
  float b = smoothstep(bank.x, bank.x + max(1.0, bank.y), p.z);
  if (bank.w > 0.0) {
    // Rain in sheets: tall curtains, denser and thinner, sweeping down the wind.
    float curtain = texture2D(noiseMap, vec2(q.x * 0.017 + q.y * 0.004, q.z * 0.0062)).r;
    d += air.x * bank.w * smoothstep(0.42, 0.74, curtain) * exp(-h * air.y * 0.25);
  }
  return max(0.0, d) + b * bank.z;
}
void main(void) {
  // The full-size depth, at this half-size pixel's own corner.
  float depth = texture2D(depthMap, vUV).r;
  vec3 end = worldAt(vUV, depth);
  vec3 ray = end - eye;
  float reach = length(ray);
  ray /= reach;
  float to = min(reach, ${o.far.toFixed(1)});
  float c = dot(ray, sunDir.xyz);
  float forward = lobe(c, air.w) * 0.8 + 0.13;
  // A 4 x 4 ordered dither: the composite's own 4 x 4 filter cancels it exactly.
  vec2 cell = floor(mod(gl_FragCoord.xy, 4.0));
  vec2 half2 = floor(cell * 0.5), odd = cell - half2 * 2.0;
  float jitter = (4.0 * mod(odd.x * 2.0 + odd.y * 3.0, 4.0) + mod(half2.x * 2.0 + half2.y * 3.0, 4.0) + 0.5) / 16.0;
  vec3 sum = vec3(0.0);
  float through = 1.0, was = 0.0;
  for (int i = 0; i < ${o.steps}; i++) {
    float f = (float(i) + 1.0) / ${o.steps.toFixed(1)};
    float t = to * f * sqrt(f);
    float span = t - was;
    vec3 p = eye + ray * (was + span * jitter);
    was = t;
    float d = thick(p);
    float pass = exp(-d * span);
    vec3 light = skyColour.rgb + sunColour.rgb * (forward * lit(p));
    if (flash.w > 0.0) {
      vec3 b = flash.xyz - p;
      light += flashColour.rgb * flash.w / (1.0 + dot(b, b) * flashColour.w);
    }
${o.spot ? "    if (spotAt.w > 0.0) light += beamAt(p);" : ""}
    sum += through * (1.0 - pass) * light;
    through *= pass;
  }
  if (reach > to) {
    // Beyond the last step: the same fog, thinning upward, with no shade in it.
    float up = ray.y, from = eye.y + ray.y * to - air.z, run = min(reach, 1400.0) - to, k = air.y * up;
    float d = air.x * exp(-max(0.0, from) * air.y);
    float depthOf = abs(k) > 1e-4 ? d * (1.0 - exp(-clamp(k * run, -6.0, 40.0))) / k : d * run;
    depthOf += bank.z * run * step(bank.x, eye.z + ray.z * to + 1.0) * exp(-max(0.0, from) * air.y * 0.8);
    float pass = exp(-max(0.0, depthOf));
    vec3 light = skyColour.rgb + sunColour.rgb * forward * sunDir.w;
    if (flash.w > 0.0) light += flashColour.rgb * flash.w * 0.06;
    sum += through * (1.0 - pass) * light;
    through *= pass;
  }
  // Lamps: the light a ray gathers passing a point source, exactly.
  for (int i = 0; i < ${LAMPS}; i++) {
    vec4 l = lampAt[i];
    if (l.w <= 0.0) continue;
    vec3 q = eye - l.xyz;
    float b = dot(ray, q), s = 1.0 / sqrt(max(0.04, dot(q, q) - b * b));
    float glow = s * (atan((reach + b) * s) - atan(b * s));
    float away = max(0.0, -b);
    sum += lampColour[i].rgb * glow * l.w * exp(-air.x * 0.5 * away) * smoothstep(0.0, 1.5, reach + b + 1.5);
  }
  gl_FragColor = vec4(sum, through);
}
`;

/**
 * The composite. `rainAxis`: where the rain comes from as the eye sees it (unit), and how far it has streamed (m).
 * `rain`: its amount (0 - 1), a streak's length (m), its brightness, and a drop's width (m). `fogSize`: the march's
 * size in pixels and one over it. `grade`: the sight distance the edges are kept over, and spare.
 */
export const compositeFragment = (o: { rainLayers: number; sceneSampler: string; fogSampler: string }) => `
precision highp float;
varying vec2 vUV;
uniform sampler2D ${o.sceneSampler};
uniform sampler2D ${o.fogSampler};
uniform highp sampler2D depthMap;
uniform mat4 invViewProjection;
uniform vec3 eye;
uniform vec4 sunDir;
uniform vec4 sunColour;
uniform vec4 skyColour;
uniform vec4 flash;
uniform vec4 flashColour;
uniform vec4 rainAxis;
uniform vec4 rain;
uniform vec4 fogSize;
uniform vec4 grade;
${WORLD}
float hash1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(void) {
  float depth = texture2D(depthMap, vUV).r;
  vec3 end = worldAt(vUV, depth);
  vec3 ray = end - eye;
  float reach = length(ray);
  ray /= reach;
  // Four bilinear reads at the corners between pixels make an exact 4 x 4 box over the dither; a read from across an
  // edge is all but left out.
  vec2 corner = floor(vUV * fogSize.xy + 0.5) * fogSize.zw;
  vec4 fog = vec4(0.0);
  float weight = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 off = vec2(i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0) * fogSize.zw;
    float there = length(worldAt(corner + off, texture2D(depthMap, corner + off).r) - eye);
    float w = 1.0 / (0.02 + abs(there - reach) / max(1.0, min(reach, there)));
    fog += texture2D(${o.fogSampler}, corner + off) * w;
    weight += w;
  }
  fog /= weight;
  vec3 colour = texture2D(${o.sceneSampler}, vUV).rgb * fog.a + fog.rgb;
${o.rainLayers > 0 ? `
  if (rain.x > 0.0) {
    vec3 axis = rainAxis.xyz;
    vec3 u = normalize(abs(axis.y) < 0.96 ? cross(axis, vec3(0.0, 1.0, 0.0)) : cross(axis, vec3(1.0, 0.0, 0.0))), v = cross(axis, u);
    float along = dot(ray, axis), out2 = sqrt(max(1e-5, 1.0 - along * along));
    float turn = atan(dot(ray, v), dot(ray, u)) / 6.2831853 + 0.5;
    // Straight up the rain's path the drops come head on, too small and quick to see.
    float open = smoothstep(0.10, 0.42, out2);
    vec3 water = skyColour.rgb * 1.5 + sunColour.rgb * (0.1 + 0.3 * lobe(dot(ray, sunDir.xyz), 0.6)) + flashColour.rgb * flash.w * 0.09;
    float streaks = 0.0;
    float pixel = fwidth(ray.x) + fwidth(ray.y) + fwidth(ray.z);
    for (int i = 0; i < ${o.rainLayers}; i++) {
      float k = float(i), radius = 1.7 * pow(1.72, k);
      float away = radius / out2;
      if (away > reach) break;
      // As many streaks round each cylinder as keep the same count of drops in every cubic metre.
      float cells = floor(60.0 + 64.0 * k + radius * 20.0);
      float across = turn * cells, id = floor(across);
      float r1 = hash1(vec2(id, k * 7.0 + 1.0)), r2 = hash1(vec2(id, k * 7.0 + 3.0));
      float period = 1.6 + 2.6 * r2;
      float run = (radius * along / out2 + rainAxis.w * (0.92 + 0.16 * r1)) / period + r1 * 17.0;
      float lap = floor(run), r3 = hash1(vec2(id + lap * 13.0, k + 11.0));
      if (r3 > rain.x * 1.05) continue;
      float s = (run - lap) * period / (rain.y * (0.7 + 0.6 * r2));
      if (s > 1.0) continue;
      // A drop is thinner than a pixel past a few metres: it is drawn a pixel wide and that much fainter.
      float size = rain.w * (0.6 + 0.8 * r3), least = pixel * away * 0.75, wide = max(size, least);
      float side = abs(fract(across) - (0.2 + 0.6 * r2)) / cells * 6.2831853 * radius / wide;
      streaks += (1.0 - smoothstep(0.3, 1.0, side)) * min(1.0, size / least) * sin(3.14159 * s) * exp(-away * 0.035) * smoothstep(0.9, 2.4, away);
    }
    float a = clamp(streaks * open * rain.z, 0.0, 0.75);
    colour = mix(colour, colour * 0.72 + water, a);
  }` : ""}
  gl_FragColor = vec4(colour, 1.0);
}
`;
