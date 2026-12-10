// The open world's progress: places discovered, things done, the lamp, the
// last checkpoint and the objective. Plain data and pure functions (no
// Babylon, no DOM), so the rules and the save format are unit-tested.
//
// The save is versioned and validated on load: anything that does not match
// the region (an unknown place, a position off the island) is dropped rather
// than trusted. It lives in its own IndexedDB database (world-save.ts), apart
// from the arcade's saves, which the open world never reads or writes.

import type { InteractableDef, ObjectiveDef, ObjectiveStep, RegionDefinition } from "../../../world/types.ts";

export const WORLD_SAVE_VERSION = 1;

export type LampState = "none" | "off" | "on";

export type WorldSave = {
  version: 1;
  region: string;
  savedAt: number;
  /** Seconds spent playing (not paused, not loading). */
  playSeconds: number;
  /** Where the hero stood (feet) and faced. */
  position: [number, number, number];
  yaw: number;
  checkpoint: string;
  discovered: string[];
  interacted: string[];
  lamp: LampState;
  /** When the objective was completed (ms since epoch), or null. */
  completedAt: number | null;
  /** The opening film has been seen (it is offered again from the pause menu). */
  openingSeen: boolean;
};

export type StepView = { id: string; label: string; done: boolean };
export type ObjectiveView = { id: string; title: string; steps: StepView[]; complete: boolean };

export class WorldProgress {
  readonly region: RegionDefinition;
  readonly discovered = new Set<string>();
  readonly interacted = new Set<string>();
  lamp: LampState = "none";
  checkpoint: string;
  playSeconds = 0;
  completedAt: number | null = null;
  openingSeen = false;
  /** Profile flags (conversations, purchases, challenges) that objective steps can wait for. */
  flags: (flag: string) => boolean = () => false;

  constructor(region: RegionDefinition) {
    this.region = region;
    this.checkpoint = region.spawn.id;
  }

  interactable(id: string): InteractableDef | undefined {
    return this.region.interactables.find(i => i.id === id);
  }

  /** Mark a landmark found. True the first time. */
  discover(id: string) {
    if (this.discovered.has(id) || !this.region.landmarks.some(l => l.id === id)) return false;
    this.discovered.add(id);
    return true;
  }

  /** Can this be used now? A spent one-off is unavailable; missing requirements give the blocked line. */
  availability(id: string): { ok: true } | { ok: false; reason: "spent" | "blocked"; text?: string } {
    const def = this.interactable(id);
    if (!def) return { ok: false, reason: "spent" };
    if (!def.repeatable && this.interacted.has(id)) return { ok: false, reason: "spent" };
    if (def.afterObjective && this.completedAt === null) return { ok: false, reason: "spent" };
    const missing = (def.requires ?? []).filter(r => !this.interacted.has(r));
    if (missing.length) return { ok: false, reason: "blocked", text: def.blocked ?? "Not yet" };
    return { ok: true };
  }

  /** Record an interaction. True the first time it is done. */
  interact(id: string) {
    if (!this.availability(id).ok) return false;
    const first = !this.interacted.has(id);
    this.interacted.add(id);
    if (id === "cave.lamp" && this.lamp === "none") this.lamp = "on";
    return first;
  }

  stepDone(step: ObjectiveStep) {
    const w = step.when;
    if ("start" in w) return true;
    if ("explored" in w) return this.discovered.size >= w.explored;
    if ("discovered" in w) return this.discovered.has(w.discovered);
    if ("flag" in w) return this.flags(w.flag);
    return this.interacted.has(w.interacted);
  }

  objective(def: ObjectiveDef = this.region.objective): ObjectiveView {
    const steps = def.steps.map(s => ({ id: s.id, label: s.label, done: this.stepDone(s) }));
    return { id: def.id, title: def.title, steps, complete: steps.every(s => s.done) };
  }

  /** Call after any change: stamps completion once. True on the change that completes it. */
  checkComplete(now = Date.now()) {
    if (this.completedAt !== null || !this.objective().complete) return false;
    this.completedAt = now;
    return true;
  }

  toSave(position: [number, number, number], yaw: number, now = Date.now()): WorldSave {
    return {
      version: WORLD_SAVE_VERSION,
      region: this.region.id,
      savedAt: now,
      playSeconds: Math.round(this.playSeconds),
      position: position.map(v => Math.round(v * 100) / 100) as [number, number, number],
      yaw: Math.round(yaw * 1000) / 1000,
      checkpoint: this.checkpoint,
      discovered: [...this.discovered].sort(),
      interacted: [...this.interacted].sort(),
      lamp: this.lamp,
      completedAt: this.completedAt,
      openingSeen: this.openingSeen,
    };
  }

  /** Apply a validated save. */
  restore(save: WorldSave) {
    this.discovered.clear();
    this.interacted.clear();
    for (const d of save.discovered) this.discovered.add(d);
    for (const i of save.interacted) this.interacted.add(i);
    this.lamp = save.lamp;
    this.checkpoint = save.checkpoint;
    this.playSeconds = save.playSeconds;
    this.completedAt = save.completedAt;
    this.openingSeen = save.openingSeen;
  }
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Check a stored value against the format and the region. Returns null when it
 * cannot be used at all (another version, another region, not an object);
 * otherwise a clean save, with unknown ids dropped and a bad position replaced
 * by the checkpoint's.
 */
export function parseWorldSave(raw: unknown, region: RegionDefinition): WorldSave | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== WORLD_SAVE_VERSION || o.region !== region.id) return null;
  const landmarkIds = new Set(region.landmarks.map(l => l.id));
  const interactIds = new Set(region.interactables.map(i => i.id));
  const ids = (v: unknown, allowed: Set<string>) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && allowed.has(x)))] : []);
  const checkpoints = [region.spawn, ...region.checkpoints];
  const checkpoint = typeof o.checkpoint === "string" && checkpoints.some(c => c.id === o.checkpoint) ? o.checkpoint : region.spawn.id;
  const cp = checkpoints.find(c => c.id === checkpoint)!;
  const half = region.terrain.size / 2;
  const p = o.position;
  const position: [number, number, number] =
    Array.isArray(p) && p.length === 3 && p.every(finite) && Math.abs(p[0]) < half && Math.abs(p[2]) < half && p[1] > region.killHeight && p[1] < 200
      ? [p[0], p[1], p[2]]
      : [cp.at[0], Number.NaN, cp.at[2]];
  const interacted = ids(o.interacted, interactIds);
  // A requirement can't be skipped by editing the save: drop anything whose requirements are missing.
  const done = new Set(interacted);
  const valid = interacted.filter(id => (region.interactables.find(i => i.id === id)?.requires ?? []).every(r => done.has(r)));
  const lamp: LampState = o.lamp === "on" || o.lamp === "off" ? (valid.includes("cave.lamp") ? o.lamp : "none") : valid.includes("cave.lamp") ? "on" : "none";
  return {
    version: WORLD_SAVE_VERSION,
    region: region.id,
    savedAt: finite(o.savedAt) ? o.savedAt : 0,
    playSeconds: finite(o.playSeconds) && o.playSeconds >= 0 ? Math.min(o.playSeconds, 1e7) : 0,
    position,
    yaw: finite(o.yaw) ? o.yaw : cp.yaw,
    checkpoint,
    discovered: ids(o.discovered, landmarkIds),
    interacted: valid,
    lamp,
    completedAt: finite(o.completedAt) ? o.completedAt : null,
    openingSeen: o.openingSeen === true,
  };
}

/** The landmark the point stands in (the nearest centre among those whose radius covers it). */
export function landmarkAt(region: RegionDefinition, x: number, z: number) {
  let best: RegionDefinition["landmarks"][number] | null = null;
  let bestD = Infinity;
  for (const l of region.landmarks) {
    const d = Math.hypot(x - l.at[0], z - l.at[1]);
    if (d <= l.radius && d < bestD) {
      best = l;
      bestD = d;
    }
  }
  return best;
}

/** The checkpoint nearest to a point (recovery after a fall or the sea). */
export function nearestCheckpoint(region: RegionDefinition, x: number, z: number) {
  let best = region.spawn;
  let bestD = Infinity;
  for (const c of [region.spawn, ...region.checkpoints]) {
    const d = Math.hypot(x - c.at[0], z - c.at[2]);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

/**
 * Which interactable the player may use: within radius of its anchor, facing it
 * within its cone, and (checked by the caller with a ray) in sight. The nearest
 * wins; the current one is kept while it stays valid (no flicker between two).
 */
export function pickInteractable(
  candidates: readonly { id: string; x: number; y: number; z: number; radius: number; facing?: number }[],
  player: { x: number; y: number; z: number; yaw: number },
  current: string | null,
  visible: (id: string) => boolean,
) {
  let best: string | null = null;
  let bestD = Infinity;
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  for (const c of candidates) {
    const dx = c.x - player.x, dz = c.z - player.z, dy = c.y - player.y;
    const d = Math.hypot(dx, dz);
    const keep = c.id === current ? 0.35 : 0;
    if (d > c.radius + keep || Math.abs(dy) > 2.4) continue;
    if (c.facing !== undefined && d > 0.45) {
      const cos = (dx * fx + dz * fz) / d;
      const limit = Math.cos(((c.facing + (c.id === current ? 12 : 0)) * Math.PI) / 180);
      if (cos < limit) continue;
    }
    const score = d - (c.id === current ? 0.3 : 0);
    if (score < bestD && visible(c.id)) {
      best = c.id;
      bestD = score;
    }
  }
  return best;
}
