// The ocean shader's swell (owSwell in world-material-plugin.ts) on the CPU,
// so a ship rides the same waves the sea draws. Plain maths, no engine: the
// voyage timeline and the tests use it too. Keep it in step with the shader.

/** Wave height (metres) at a world point and time; `storm` (0 calm - 1 full storm) scales it as the shader does. */
export function swell(x: number, z: number, t: number, storm: number) {
  const base = Math.sin(x * 0.11 + z * 0.07 + t * 0.9) * 0.22 + Math.sin(x * -0.05 + z * 0.16 + t * 1.3) * 0.13 + Math.sin(x * 0.27 + z * -0.19 + t * 2.1) * 0.05;
  return base * (1 + storm * 3.2);
}

/** The highest the swell can reach at a storm level (the sum of the three waves' amplitudes). */
export const swellPeak = (storm: number) => 0.4 * (1 + storm * 3.2);
