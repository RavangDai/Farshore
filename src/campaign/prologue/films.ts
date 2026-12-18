// The prologue's films as data: camera shots, lines and timed cues. The
// controller builds each one when it is needed (they read the world: the
// storm ship's frame, where the hero lies, where the Warden stands).

import type { FilmDef, FilmLine, Shot, Vec3 } from "../cinematic.ts";
import { LINES, type LineId } from "./script.ts";
import { GAME, WORLD, cap } from "../../lib/lore/names.ts";

export const line = (id: LineId, at: number): FilmLine => ({ at, until: at + LINES[id].seconds, speaker: LINES[id].speaker, text: LINES[id].text });

export type StormHooks = {
  frame: () => { x: number; y: number; z: number; yaw: number };
  title: (numeral: string, title: string, lineText: string | null) => void;
  clearTitle: () => void;
  setLevel: (k: number) => void;
  setProgress: (p: number) => void;
  bolt: (near: boolean) => void;
  sound: (id: "thunder-far" | "wave" | "creak" | "impact" | "sail") => void;
  startHelm: () => void;
  helmVerdict: () => boolean;
  shake: (amount: number, seconds: number) => void;
  sayLine: (id: LineId) => void;
  music: (state: "storm" | "silence") => void;
};

/** Ship-local shot keys: x to starboard, y up from the waterline, z to the bow (metres). */
const k = (t: number, pos: Vec3, target: Vec3, fov?: number) => ({ t, pos, target, fov });

/**
 * Against the Tide: black and the storm's sound (A), the ship in the storm
 * (B), the helm (C, interactive: the film holds until the helm is done),
 * the rocks and the wreck (D). The awakening (E) is its own film.
 */
export function stormFilm(h: StormHooks): FilmDef {
  const helmAt = 22;
  const shots: Shot[] = [
    // A: under the black, the camera already rides the ship.
    { from: 0, to: 6.5, frame: h.frame, keys: [k(0, [-16, 2.4, -12], [0, 3, 2]), k(6.5, [-16, 2.4, -12], [0, 3, 2])] },
    // B1: low over the water, pacing her.
    { from: 6.5, to: 12, frame: h.frame, handheld: 1.4, keys: [k(0, [-15, 2.2, -11], [0, 3.2, 1], 0.9), k(5.5, [-12.5, 3.4, 4], [0, 4, 6], 0.86)] },
    // B2: from the masthead, down at the deck.
    { from: 12, to: 17, frame: h.frame, handheld: 1, keys: [k(0, [1.4, 11.5, -2.6], [0, 1.6, -3.5], 0.95), k(5, [0.6, 10.4, 0.6], [0, 1.8, -4.4], 0.92)] },
    // B3: from the bow back at the helm.
    { from: 17, to: 21, frame: h.frame, handheld: 1.2, keys: [k(0, [0.4, 4.4, 7], [0, 2.6, -5.5], 0.82), k(4, [0.9, 3.9, 5.2], [0, 2.7, -5.6], 0.78)] },
    // C: over the helmsman's shoulder, the bow and the waves ahead (holds while the player steers).
    { from: 21, to: 24, frame: h.frame, handheld: 0.8, keys: [k(0, [1.2, 5.2, -12.6], [0, 2.6, 8], 0.9), k(1, [0.9, 4.8, -11.2], [0, 2.8, 9], 0.88), k(3, [0.7, 4.6, -10.6], [0, 3, 10], 0.88)] },
    // D1: the stack looms out of the rain.
    { from: 24, to: 27.4, frame: h.frame, handheld: 1.6, keys: [k(0, [-2.6, 3.4, -1.5], [0, 5, 30], 0.95), k(3.4, [-2.2, 3.8, 0.5], [0, 6, 26], 1.0)] },
    // D2: the strike, from the side.
    { from: 27.4, to: 31, frame: h.frame, handheld: 2, keys: [k(0, [-11, 3, 6], [0, 3.2, 4], 0.9), k(3.6, [-10, 2.6, 5], [0, 2.4, 4], 0.9)] },
  ];
  return {
    id: "against-the-tide",
    seconds: 31,
    startFade: 1,
    skippableAfter: 1,
    holdAt: helmAt,
    shots,
    fades: [
      { at: 6.4, to: 0, seconds: 1.6 },
      { at: 27.7, to: 1, seconds: 0.45 },
    ],
    lines: [line("stormCry2", 2.2), line("stormCry1", 12.4), line("stormCry3", 15.2), line("helm", 17.4)],
    cues: [
      { at: 0, run: () => (h.music("storm"), h.setLevel(1), h.setProgress(0)) },
      { at: 0.4, run: () => h.sound("thunder-far") },
      { at: 0.8, run: () => h.title(GAME.title, GAME.subtitle, null) },
      { at: 3.6, run: () => h.clearTitle() },
      { at: 4.2, run: () => h.title("Prologue", "The Shipwreck", `${cap(WORLD.sea)}, a night from ${WORLD.veil}.`) },
      { at: 6.2, run: () => h.clearTitle() },
      { at: 5.6, run: () => h.sound("wave") },
      { at: 8.2, run: () => h.bolt(false) },
      { at: 10.5, run: () => h.sound("sail") },
      { at: 13.6, run: () => h.sound("creak") },
      { at: 18.6, run: () => h.bolt(true) },
      { at: helmAt - 0.2, run: () => h.startHelm() },
      { at: helmAt + 0.05, run: () => h.sayLine(h.helmVerdict() ? "heldWell" : "heldPoorly") },
      { at: 24.6, run: () => h.bolt(true) },
      { at: 25.2, run: () => h.sound("wave") },
      { at: 27.3, run: () => (h.sound("impact"), h.shake(0.9, 1.4), h.bolt(true)) },
      { at: 27.5, run: () => h.sayLine("impact") },
      { at: 29.5, run: () => h.music("silence") },
    ],
  };
}

/** The ship's run over the film (0 to the rocks at the impact). */
export function stormProgress(t: number) {
  return Math.min(1, Math.max(0, t / 27.3));
}

export type WakeHooks = {
  /** Where the hero lies (feet, world), and the way he will face when up. */
  feet: Vec3;
  facing: number;
  release: () => void;
  music: (state: "shipwreck") => void;
};

/**
 * The awakening: the sand, the wreck, and up onto his feet (E). Blends into play.
 * Framed from where he lies, wide enough to hold him whichever way the fall left him.
 */
export function wakeFilm(h: WakeHooks): FilmDef {
  const [x, y, z] = h.feet;
  const f = h.facing;
  const fx = Math.sin(f), fz = Math.cos(f);
  const rx = Math.cos(f), rz = -Math.sin(f);
  const at = (back: number, side: number, up: number): Vec3 => [x - fx * back + rx * side, y + up, z - fz * back + rz * side];
  return {
    id: "awakening",
    seconds: 10.5,
    startFade: 1,
    skippableAfter: 0.8,
    blendOut: 2.2,
    shots: [
      // Low beside him on the sand, the surf beyond; a slow push in.
      { from: 0, to: 4.6, keys: [k(0, at(-0.6, 2.7, 1.0), [x, y + 0.25, z], 0.78), k(4.6, at(-0.4, 2.1, 0.85), [x, y + 0.3, z], 0.74)] },
      // He rises; the camera rises behind him toward the wreck.
      { from: 4.6, to: 10.5, keys: [k(0, at(2.6, 1.3, 0.9), [x + fx * 4, y + 0.9, z + fz * 4], 0.82), k(5.9, at(3.6, 0.7, 1.9), [x + fx * 8, y + 1.3, z + fz * 8], 0.86)] },
    ],
    fades: [{ at: 0.3, to: 0, seconds: 2.6 }],
    lines: [line("wake1", 1.8), line("wake2", 6.6)],
    cues: [
      { at: 0, run: () => h.music("shipwreck") },
      { at: 3.6, run: () => h.release(), essential: true },
    ],
  };
}

export type WardenHooks = { warden: Vec3; wardenYaw: number; hero: Vec3; bound: Vec3; music: (state: "boss") => void; draw: () => void };

/** The Warden on the temple steps, Eurylochus bound beside him. */
export function wardenFilm(h: WardenHooks): FilmDef {
  const [wx, wy, wz] = h.warden;
  const [hx, hy, hz] = h.hero;
  const [bx, by, bz] = h.bound;
  const dx = wx - hx, dz = wz - hz;
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d, uz = dz / d;
  return {
    id: "warden-intro",
    seconds: 15.5,
    skippableAfter: 0.8,
    blendOut: 1.8,
    shots: [
      { from: 0, to: 5, keys: [k(0, [wx - ux * 6 + uz * 2.2, wy + 1.4, wz - uz * 6 - ux * 2.2], [wx, wy + 1.6, wz], 0.7), k(5, [wx - ux * 4.6 + uz * 1.6, wy + 1.5, wz - uz * 4.6 - ux * 1.6], [wx, wy + 1.7, wz], 0.66)] },
      { from: 5, to: 9.6, keys: [k(0, [bx + 2.2, by + 1.1, bz - 2.4], [bx, by + 0.7, bz], 0.72), k(4.6, [bx + 1.7, by + 1.0, bz - 2.0], [bx, by + 0.7, bz], 0.7)] },
      { from: 9.6, to: 15.5, keys: [k(0, [hx - ux * 3.2 + uz * 1.2, hy + 1.9, hz - uz * 3.2 - ux * 1.2], [wx, wy + 1.4, wz], 0.8), k(5.9, [hx - ux * 3.6 + uz * 0.8, hy + 2.1, hz - uz * 3.6 - ux * 0.8], [wx, wy + 1.2, wz], 0.82)] },
    ],
    lines: [line("warden1", 0.6), line("warden2", 5.2), line("warden3", 10.6)],
    cues: [
      { at: 0, run: () => h.music("boss") },
      { at: 13, run: () => h.draw(), essential: true },
    ],
  };
}

export type ClueHooks = { from: Vec3; west: Vec3 };

/** Eurylochus looks west over the water: the crew went to the Lotus island. */
export function clueFilm(h: ClueHooks): FilmDef {
  const [x, y, z] = h.from;
  const [tx, ty, tz] = h.west;
  return {
    id: "lotus-clue",
    seconds: 9.5,
    skippableAfter: 0.8,
    blendOut: 1.8,
    shots: [{ from: 0, to: 9.5, keys: [k(0, [x + 1.2, y + 1.8, z + 1.5], [tx, ty, tz], 0.9), k(9.5, [x + 0.4, y + 2.4, z + 0.2], [tx, ty + 6, tz], 0.95)] }],
    lines: [line("eurylochus2", 0.4), line("regroup", 5.2)],
    cues: [],
  };
}

export type DepartHooks = { shore: Vec3; music: (state: "victory") => void };

/** The boat leaves the beach (the controller rows it out while this plays). */
export function departFilm(h: DepartHooks): FilmDef {
  const [sx, sy, sz] = h.shore;
  return {
    id: "departure",
    seconds: 12,
    skippableAfter: 0.8,
    shots: [{ from: 0, to: 12, keys: [k(0, [sx + 2, sy + 2.4, sz + 4], [sx - 1.5, sy + 1, sz - 10], 0.8), k(12, [sx + 3, sy + 3.6, sz + 6], [sx - 3, sy + 1.4, sz - 28], 0.74)] }],
    fades: [{ at: 10.6, to: 1, seconds: 1.3 }],
    lines: [line("depart1", 1.2), line("depart2", 5.4)],
    cues: [{ at: 0, run: () => h.music("victory") }],
  };
}
