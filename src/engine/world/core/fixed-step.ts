// A fixed-timestep clock with render interpolation.
//
// The simulation (character physics, stamina, interaction checks) always
// advances in steps of exactly `step` seconds, however irregular the frames
// are; rendering draws the state `alpha` of the way between the last two
// steps. Long stalls (a tab switch, a debugger pause) are clamped so the
// world never fast-forwards through dozens of catch-up steps.

export class FixedStep {
  readonly step: number;
  readonly maxSteps: number;
  private acc = 0;
  /** Steps run since construction. */
  ticks = 0;

  constructor(hz = 60, maxSteps = 5) {
    this.step = 1 / hz;
    this.maxSteps = maxSteps;
  }

  /**
   * Feed one frame's real elapsed seconds; `tick(step)` runs once per due step.
   * Returns the interpolation factor (0-1) for rendering.
   */
  advance(elapsed: number, tick: (step: number) => void) {
    this.acc += Math.min(Math.max(0, elapsed), this.step * this.maxSteps);
    let n = 0;
    while (this.acc >= this.step && n < this.maxSteps) {
      tick(this.step);
      this.acc -= this.step;
      this.ticks++;
      n++;
    }
    if (n === this.maxSteps && this.acc > this.step) this.acc = 0;
    return this.acc / this.step;
  }

  /** Drop any banked time (after a pause or a teleport). */
  reset() {
    this.acc = 0;
  }
}
