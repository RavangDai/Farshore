// Charybdis and the ship: the strait's physics.
//
// The ship is a body on one line through the strait, measured in metres from
// Charybdis' eye. The water itself moves: Charybdis draws it toward her eye,
// faster the nearer it is, so a ship with its oars at rest is carried in, and
// carried in faster the closer it drifts. Water drag acts on the ship's speed
// *through the water*, so its momentum carries on after the oars stop and
// fades over a second or two before the current takes it back.
//
// The oars push only while their blades are in the water. Each stroke is a
// drive (the blades bite and pull) and a recovery (the blades swing forward
// through the air); only the drive pushes, so the ship surges once a stroke.
// Releasing Row lifts the blades out at once, but the stroke still has to
// recover before the next catch: tapping Row cannot beat a steady stroke.
//
// Escape progress is the ship's position and nothing else:
// `escape = pos / length * 100`.

export const STRAIT = {
  /** Metres from Charybdis' eye to open water. */
  length: 200,
  /** Where the ship starts: 30% of the way out. */
  start: 60,
  /** The current toward the eye: its speed far out (m/s), the extra near her (m/s), and how fast that extra fades with distance (m). */
  far: 1.6,
  near: 6.5,
  reach: 36,
  /** Water drag on the speed through the water: linear (1/s) and quadratic (1/m). */
  drag: 0.45,
  dragQuad: 0.025,
  /** One stroke (s), the share of it that is the drive, and the oars' peak push (m/s²). */
  strokeSeconds: 0.9,
  drive: 0.45,
  push: 10.5,
  /** Speed kicks (m/s): a perfect parry and a block drive the ship on; a strike knocks it back toward the eye. */
  perfectKick: 2.2,
  blockKick: 0.9,
  hitKick: -3,
  /** The physics substep (s). */
  substep: 1 / 120,
} as const;

/** The ship as the engine moves it. */
export type HullBody = {
  /** Metres from Charybdis' eye. */
  pos: number;
  /** m/s, positive away from the eye. */
  vel: number;
  /** The oar stroke: 0 at the catch, the drive until `STRAIT.drive`, the recovery to 1; -1 with the oars at rest. */
  stroke: number;
  /** Catches so far: each is a stroke beginning, heard and seen. */
  strokes: number;
  /** The last substep's acceleration, the oars' push in it, and the water's speed at the ship (m/s², m/s², m/s). */
  accel: number;
  push: number;
  flow: number;
};

/** The water's speed at `pos` metres from the eye (m/s; negative is toward her). */
export const currentAt = (pos: number, strength: number) => -strength * (STRAIT.far + STRAIT.near * Math.exp(-Math.max(0, pos) / STRAIT.reach));

/** Whether the blades are in the water at this point of the stroke. */
export const inDrive = (stroke: number) => stroke >= 0 && stroke < STRAIT.drive;

/** The oars' push at this point of the stroke (m/s²): a swell through the drive, nothing in the recovery. */
export const oarPush = (stroke: number) => (inDrive(stroke) ? STRAIT.push * Math.sin((Math.PI * stroke) / STRAIT.drive) : 0);

/** Escape progress (0-100) at a position. */
export const escapeAt = (pos: number) => Math.max(0, Math.min(100, (pos / STRAIT.length) * 100));

/** A catch: the blades bite now if they are at rest; mid-recovery they wait for the stroke to come round. */
export function catchStroke(h: HullBody) {
  if (h.stroke >= 0) return;
  h.stroke = 0;
  h.strokes++;
}

/** Lift the blades out: a drive in progress ends and the stroke recovers. */
export function liftOars(h: HullBody) {
  if (inDrive(h.stroke)) h.stroke = STRAIT.drive;
}

/**
 * Advance the ship `seconds` under the current of `strength`, with the crew
 * rowing at `power` (1 is a full crew) or resting. Mutates `h`.
 */
export function stepHull(h: HullBody, seconds: number, rowing: boolean, strength: number, power: number) {
  let left = seconds;
  while (left > 1e-9) {
    const dt = Math.min(STRAIT.substep, left);
    left -= dt;
    if (rowing) catchStroke(h);
    else liftOars(h);
    if (h.stroke >= 0) {
      h.stroke += dt / STRAIT.strokeSeconds;
      if (h.stroke >= 1) {
        if (rowing) {
          h.stroke -= 1;
          h.strokes++;
        } else h.stroke = -1;
      }
    }
    const push = rowing ? oarPush(h.stroke) * power : 0;
    const flow = currentAt(h.pos, strength);
    const through = h.vel - flow;
    const accel = push - (STRAIT.drag + STRAIT.dragQuad * Math.abs(through)) * through;
    h.vel += accel * dt;
    h.pos += h.vel * dt;
    h.accel = accel;
    h.push = push;
    h.flow = flow;
  }
}
