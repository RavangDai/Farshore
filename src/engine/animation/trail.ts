// A breadcrumb trail: where the leader has been, so a follower can walk it.
//
// The leader's rendered positions go into a fixed ring buffer whenever it has
// moved a little. A follower asks for the point a given distance back along
// that path. Because the path is the one the leader actually walked, a
// follower on it never cuts a corner through a wall: no extra navigation is
// needed. Allocation-free after construction.

export class Trail {
  private xs: Float32Array;
  private zs: Float32Array;
  /** Length of the segment ending at each point. */
  private seg: Float32Array;
  private head = -1;
  private count = 0;
  private readonly cap: number;
  private readonly spacing: number;

  constructor(capacity = 256, spacing = 0.05) {
    this.cap = capacity;
    this.spacing = spacing;
    this.xs = new Float32Array(capacity);
    this.zs = new Float32Array(capacity);
    this.seg = new Float32Array(capacity);
  }

  /** Forget the path and start again at (x, z): a teleport, a respawn. */
  reset(x: number, z: number) {
    this.head = 0;
    this.count = 1;
    this.xs[0] = x;
    this.zs[0] = z;
    this.seg[0] = 0;
  }

  /** Record the leader's position; ignored until it has moved `spacing`. */
  push(x: number, z: number) {
    if (this.count === 0) {
      this.reset(x, z);
      return;
    }
    const d = Math.hypot(x - this.xs[this.head], z - this.zs[this.head]);
    if (d < this.spacing) return;
    this.head = (this.head + 1) % this.cap;
    this.xs[this.head] = x;
    this.zs[this.head] = z;
    this.seg[this.head] = d;
    this.count = Math.min(this.cap, this.count + 1);
  }

  /** Total length of path remembered. */
  length() {
    let total = 0;
    for (let i = 0, k = this.head; i < this.count - 1; i++, k = (k - 1 + this.cap) % this.cap) total += this.seg[k];
    return total;
  }

  /**
   * The point `back` units behind the leader along the path, into `out`.
   * Clamps to the oldest point remembered. Returns false if the trail is empty.
   */
  sample(back: number, out: { x: number; z: number }) {
    if (this.count === 0) return false;
    let k = this.head;
    let left = Math.max(0, back);
    for (let i = 0; i < this.count - 1; i++) {
      const len = this.seg[k];
      const prev = (k - 1 + this.cap) % this.cap;
      if (left <= len && len > 0) {
        const t = left / len;
        out.x = this.xs[k] + (this.xs[prev] - this.xs[k]) * t;
        out.z = this.zs[k] + (this.zs[prev] - this.zs[k]) * t;
        return true;
      }
      left -= len;
      k = prev;
    }
    out.x = this.xs[k];
    out.z = this.zs[k];
    return true;
  }
}
