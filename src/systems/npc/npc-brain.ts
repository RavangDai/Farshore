// What a townsperson is doing, as a small finite-state machine. Pure logic
// (no renderer, no navigation): the NPC manager senses the world, hands the
// senses in, and carries out what comes back (walk to a spot, play a clip,
// face someone). The tests drive it directly.
//
//   idle         standing at a stop, looking about
//   working      at a stop doing its job (mending nets, chopping, tending a stall)
//   walking      on the way to the next stop of the routine
//   waiting      stopped on the way because someone stands in the path
//   talking      in a conversation with the player (faces him, gestures)
//   interacting  a short reaction: a greeting call as the player passes
//   recovering   was stuck (no progress, off the mesh): put back on the mesh
//   returning    walking back to where it belongs (after a conversation or a recovery)
//
// The routine is a loop of stops; each stop has an activity (a clip) and a
// stay. Named people have short loops near their work; townsfolk wander
// between public places.

export type NpcState = "idle" | "working" | "walking" | "waiting" | "talking" | "interacting" | "recovering" | "returning";

export const NPC_STATES: readonly NpcState[] = ["idle", "working", "walking", "waiting", "talking", "interacting", "recovering", "returning"];

export type Activity = string;

export type RoutineStop = {
  /** A spot id (the region's build gives positions and facings). */
  spot: string;
  /** The clip while there ("idle" counts as idle, anything else as working). */
  activity: Activity;
  /** Seconds to stay: [min, max]. */
  stay: readonly [number, number];
};

export type BrainSenses = {
  dt: number;
  /** Close enough to the current target (or there already). */
  arrived: boolean;
  /** Metres covered toward the target in this step (stuck detection). */
  moved: number;
  /** The player stands in the way, close, ahead. */
  blocked: boolean;
  /** In a conversation (or at its stall) with the player. */
  talking: boolean;
  /** The player came near for the first time in a while (a greeting). */
  greet: boolean;
  /** The navigation says the walker is not on the mesh. */
  lost: boolean;
};

export type BrainCommand = {
  state: NpcState;
  /** The spot to walk to, or null to stand. */
  target: string | null;
  /** Clip to play while standing (walking clips are the rig's own). */
  clip: Activity;
  /** Whom to face while standing. */
  face: "spot" | "player" | "path";
  /** Put the walker back on the mesh now (once, on entering recovery). */
  recover: boolean;
  /** Walking pace: 1 normal, below 1 an amble. */
  pace: number;
};

const STUCK_SECONDS = 4.5;
const WAIT_MAX = 3.2;
const GREET_SECONDS = 2.6;

export class NpcBrain {
  readonly routine: readonly RoutineStop[];
  private index: number;
  private stayLeft: number;
  state: NpcState;
  /** Seconds spent in the current state. */
  age = 0;
  private stuck = 0;
  private wait = 0;
  private before: NpcState | null = null;
  private recoverNow = false;
  private random: () => number;
  /** Counters for the tests and the dev overlay. */
  readonly visits: number[];
  transitions = 0;

  constructor(routine: readonly RoutineStop[], random: () => number = Math.random, start = 0) {
    if (!routine.length) throw new Error("A routine needs at least one stop");
    this.routine = routine;
    this.random = random;
    this.index = start % routine.length;
    this.stayLeft = this.pickStay();
    this.state = this.stop.activity === "idle" ? "idle" : "working";
    this.visits = routine.map(() => 0);
    this.visits[this.index]++;
  }

  get stop() {
    return this.routine[this.index];
  }

  get stopIndex() {
    return this.index;
  }

  private pickStay() {
    const [a, b] = this.stop.stay;
    return a + (b - a) * this.random();
  }

  private go(state: NpcState) {
    if (state === this.state) return;
    this.state = state;
    this.age = 0;
    this.transitions++;
  }

  private atStop() {
    this.go(this.stop.activity === "idle" ? "idle" : "working");
  }

  update(s: BrainSenses): BrainCommand {
    this.age += s.dt;
    // A conversation interrupts anything (the walker stops where it is).
    if (s.talking && this.state !== "talking") {
      this.before = this.state === "interacting" || this.state === "waiting" ? "walking" : this.state;
      this.go("talking");
    }
    switch (this.state) {
      case "talking":
        if (!s.talking) {
          // Back to the stop: walk if it moved away, else carry on there.
          if (s.arrived) this.atStop();
          else this.go("returning");
        }
        break;
      case "idle":
      case "working":
        this.stayLeft -= s.dt;
        if (s.greet && this.state === "idle") {
          this.before = this.state;
          this.go("interacting");
          break;
        }
        if (this.stayLeft <= 0) {
          if (this.routine.length > 1) {
            this.index = (this.index + 1) % this.routine.length;
            this.stayLeft = this.pickStay();
            this.stuck = 0;
            this.go("walking");
          } else this.stayLeft = this.pickStay();
        }
        break;
      case "interacting":
        if (this.age >= GREET_SECONDS) this.go(this.before === "working" ? "working" : "idle");
        break;
      case "walking":
      case "returning":
        if (s.lost) {
          this.recoverNow = true;
          this.go("recovering");
          break;
        }
        if (s.arrived) {
          this.visits[this.index]++;
          this.stuck = 0;
          this.atStop();
          break;
        }
        if (s.blocked) {
          this.before = this.state;
          this.wait = 0;
          this.go("waiting");
          break;
        }
        // No progress for a while: stuck behind something the crowd cannot solve.
        // Progress is any real movement (over 0.15 m/s): slowing for a corner or a crowd is not stuck.
        this.stuck = s.moved > 0.15 * s.dt ? Math.max(0, this.stuck - s.dt) : this.stuck + s.dt;
        if (this.stuck > STUCK_SECONDS) {
          this.stuck = 0;
          this.recoverNow = true;
          this.go("recovering");
        }
        break;
      case "waiting":
        this.wait += s.dt;
        if (!s.blocked || this.wait > WAIT_MAX) this.go(this.before === "returning" ? "returning" : "walking");
        break;
      case "recovering":
        // One step on the mesh again, then walk to where it belongs.
        if (!this.recoverNow) this.go("returning");
        break;
    }
    const recover = this.recoverNow;
    this.recoverNow = false;
    const moving = this.state === "walking" || this.state === "returning";
    const standing = this.state === "idle" || this.state === "working";
    return {
      state: this.state,
      target: moving || this.state === "recovering" ? this.stop.spot : null,
      clip: this.state === "talking" ? "talk" : this.state === "interacting" ? "call" : this.state === "waiting" ? "idle" : standing ? this.stop.activity : "idle",
      face: this.state === "talking" || this.state === "interacting" || this.state === "waiting" ? "player" : standing ? "spot" : "path",
      recover,
      pace: this.state === "returning" ? 1.1 : 1,
    };
  }
}
