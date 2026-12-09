// Critically damped springs, exact for any time step (after Daniel Holden's
// "Spring-It-On"), so a long frame never overshoots and a still frame (dt 0)
// changes nothing. Each spring is a tiny mutable object: no allocation per update.

const LN2x4 = 4 * Math.LN2;

/** Move `s.value` toward `goal`; `halflife` is the seconds to cover half the distance. */
export function springTo(s: { value: number; velocity: number }, goal: number, halflife: number, dt: number) {
  if (dt <= 0) return s.value;
  const y = LN2x4 / (Math.max(1e-4, halflife) * 2);
  const j0 = s.value - goal;
  const j1 = s.velocity + j0 * y;
  const e = Math.exp(-y * dt);
  s.value = e * (j0 + j1 * dt) + goal;
  s.velocity = e * (s.velocity - j1 * y * dt);
  return s.value;
}

export type Spring = { value: number; velocity: number };
export const spring = (value = 0): Spring => ({ value, velocity: 0 });

/** Shortest signed angle from `a` to `b`, in radians. */
export function angleDelta(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** A spring on an angle that always turns the short way round. */
export function springAngle(s: Spring, goal: number, halflife: number, dt: number) {
  return springTo(s, s.value + angleDelta(s.value, goal), halflife, dt);
}

/** Linear approach at a fixed rate per second, for weight fades. */
export function approach(value: number, goal: number, ratePerSecond: number, dt: number) {
  const step = ratePerSecond * dt;
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}

/** First-order low-pass, frame-rate independent. `tau` in seconds. */
export function smoothTo(value: number, goal: number, tau: number, dt: number) {
  if (dt <= 0) return value;
  return goal + (value - goal) * Math.exp(-dt / Math.max(1e-4, tau));
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const clamp01 = (x: number) => clamp(x, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
