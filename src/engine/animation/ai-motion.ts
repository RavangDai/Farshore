// Animation that reflects what an AI is actually doing.
//
// The Lotus wardens' brains live in the encounter engine (odyssey-games.ts)
// and are not touched here. This maps each warden's real errand, plus whether
// its body is moving, onto what the player should read from its body: a calm
// patrol walk, a searching sweep with the light held up, a lean-forward run
// once it has seen you, a short "returning to patrol" settle afterwards.

import type { MotionInput } from "./types.ts";

/** Errands as the engine names them (`WardenMode`), plus the trained garden's debug labels. */
export type WardenErrand = "patrol" | "pursuit" | "intercept" | "guard" | "search";

export type WardenActivity = "idle" | "patrolling" | "investigating" | "searching" | "chasing" | "guarding" | "returning";

/** Seconds a warden that gave up a search reads as "returning to patrol". */
export const RETURN_SECONDS = 1.5;

/** The activity a warden's errand and movement add up to. Pure: the test table pins it. */
export function wardenActivity(mode: WardenErrand, previous: WardenErrand | null, secondsInMode: number, moving: boolean): WardenActivity {
  switch (mode) {
    case "pursuit":
    case "intercept":
      return "chasing";
    case "search":
      return moving ? "searching" : "investigating";
    case "guard":
      return "guarding";
    case "patrol":
      if (previous === "search" && secondsInMode < RETURN_SECONDS) return "returning";
      if ((previous === "pursuit" || previous === "intercept") && secondsInMode < RETURN_SECONDS) return "returning";
      return moving ? "patrolling" : "idle";
  }
}

/** How each activity carries itself: idle stance, head sweep, forward urgency. */
export const ACTIVITY_STYLE: Record<WardenActivity, { idle: string; scan: number; urgency: number }> = {
  idle: { idle: "idle", scan: 0.15, urgency: 0 },
  patrolling: { idle: "idle", scan: 0.1, urgency: 0 },
  investigating: { idle: "lantern", scan: 1, urgency: 0 },
  searching: { idle: "lantern", scan: 0.65, urgency: 0.2 },
  chasing: { idle: "cast_idle", scan: 0, urgency: 1 },
  guarding: { idle: "cast_idle", scan: 0.35, urgency: 0.3 },
  returning: { idle: "idle", scan: 0.4, urgency: 0 },
};

/** Map the trained garden's shared debug label (`"Patrol" | "Pursuit" | "Intercept"`) to an errand. */
export function errandFromLabel(label: string | undefined): WardenErrand {
  const l = (label ?? "").toLowerCase();
  if (l.startsWith("pursu")) return "pursuit";
  if (l.startsWith("intercept")) return "intercept";
  if (l.startsWith("search")) return "search";
  if (l.startsWith("guard")) return "guard";
  return "patrol";
}

/** Per-warden memory between frames. */
export type WardenTrack = { mode: WardenErrand; previous: WardenErrand | null; since: number; activity: WardenActivity; alerts: number };

export const createWardenTrack = (): WardenTrack => ({ mode: "patrol", previous: null, since: 99, activity: "idle", alerts: 0 });

/**
 * Advance a warden's track by one frame and write its style into `input`.
 * Spotting the player (any switch into a chase) bumps `alerts`, which the
 * caller passes on as a reaction stamp: the warden startles before running.
 */
export function updateWarden(track: WardenTrack, mode: WardenErrand, moving: boolean, dt: number, input: MotionInput) {
  if (mode !== track.mode) {
    const chasing = mode === "pursuit" || mode === "intercept";
    const was = track.mode === "pursuit" || track.mode === "intercept";
    if (chasing && !was) track.alerts++;
    track.previous = track.mode;
    track.mode = mode;
    track.since = 0;
  } else track.since += dt;
  track.activity = wardenActivity(track.mode, track.previous, track.since, moving);
  const style = ACTIVITY_STYLE[track.activity];
  input.idleClip = style.idle;
  input.scan = style.scan;
  input.urgency = style.urgency;
  return track.activity;
}
