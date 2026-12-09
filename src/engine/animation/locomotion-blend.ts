// A 1D blend space over speed: idle -> walk -> jog -> sprint.
//
// Each locomotion clip sits at the speed it was authored for. For any speed the
// two neighbouring clips share the weight linearly, so the weights always sum
// to 1 and a speed change slides smoothly from one gait to the next.

export type BlendPoint = { clip: string; speed: number };

/**
 * Fill `out` (indexed like `points`) with weights for `speed`. `points` must be
 * sorted by speed. Speeds outside the range clamp to the end clips.
 */
export function blendWeights(points: readonly BlendPoint[], speed: number, out: number[]) {
  for (let i = 0; i < points.length; i++) out[i] = 0;
  if (!points.length) return out;
  if (speed <= points[0].speed) {
    out[0] = 1;
    return out;
  }
  const last = points.length - 1;
  if (speed >= points[last].speed) {
    out[last] = 1;
    return out;
  }
  for (let i = 0; i < last; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (speed >= a.speed && speed <= b.speed) {
      const t = b.speed > a.speed ? (speed - a.speed) / (b.speed - a.speed) : 0;
      out[i] = 1 - t;
      out[i + 1] = t;
      return out;
    }
  }
  return out;
}

/**
 * The cycle length the current blend implies: the weighted mean of each moving
 * clip's metres per cycle, ignoring the idle clip. Used by the gait clock.
 */
export function blendedStride(points: readonly BlendPoint[], weights: readonly number[], metres: (clip: string) => number, from = 0) {
  let sum = 0;
  let total = 0;
  for (let i = from; i < points.length; i++) {
    const m = metres(points[i].clip);
    if (m <= 0 || weights[i] <= 0) continue;
    sum += m * weights[i];
    total += weights[i];
  }
  if (total > 0) return sum / total;
  // At a standstill the first moving clip sets the stride for the first step.
  for (let i = from; i < points.length; i++) {
    const m = metres(points[i].clip);
    if (m > 0) return m;
  }
  return 1;
}
