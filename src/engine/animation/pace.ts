// Pace: how fast something is really going, averaged over a window.
//
// Some movers do not move smoothly: a Lotus Warden glides one tile, waits for
// its next step, glides again. Its instantaneous speed flickers between a
// sprint and zero, and a gait driven by that would stop and start on every
// tile. Averaged over one step period, the same movement is a steady walk or
// run, which is what the body should show. A box average over exactly that
// period has no ripple at all (to within a bucket); an exponential one would.
//
// Fixed buckets in a ring: no allocation after construction.

export class Pace {
  /** Seconds each bucket covers. */
  readonly bin: number;
  private bins: Float32Array;
  private head = 0;
  private age = 0;

  constructor(capacity = 72, bin = 0.025) {
    this.bins = new Float32Array(capacity);
    this.bin = bin;
  }

  /** The longest window `speed` can average over, in seconds. */
  get span() {
    return (this.bins.length - 1) * this.bin;
  }

  reset() {
    this.bins.fill(0);
    this.head = 0;
    this.age = 0;
  }

  /** Record `distance` covered over the last `dt` seconds. */
  push(distance: number, dt: number) {
    this.bins[this.head] += distance;
    this.age += dt;
    while (this.age >= this.bin) {
      this.age -= this.bin;
      this.head = (this.head + 1) % this.bins.length;
      this.bins[this.head] = 0;
    }
  }

  /**
   * Average speed over exactly the last `window` seconds (to the nearest
   * bucket, capped to the buffer's span): the current bucket so far, the
   * whole ones before it, and the share of the oldest that falls inside.
   */
  speed(window: number) {
    const n = Math.max(1, Math.min(this.bins.length - 1, Math.round(window / this.bin)));
    const size = this.bins.length;
    let sum = this.bins[this.head];
    for (let i = 1; i < n; i++) sum += this.bins[(this.head - i + size) % size];
    sum += this.bins[(this.head - n + size) % size] * (1 - this.age / this.bin);
    return sum / (n * this.bin);
  }
}
