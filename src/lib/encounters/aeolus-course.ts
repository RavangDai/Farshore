// The Island of Aeolus channel: its field, its shores and what the hull hits.
//
// The engine and the scene share this file so the rock on screen is the rock
// the hull strikes. The field is 400 units across the channel (y: 0 is the far,
// northern shore, 400 the near, southern one) and runs along it in x, with the
// ship held at x 155 while the sea and everything on it streams past.
//
// The scene draws the field foreshortened: one unit across the channel is
// drawn 1/FORESHORTEN as tall as one unit along it, the look of a camera
// about 34 degrees above the water. Coast pieces are painted at that angle, so
// each is drawn at one uniform scale, and its outline (aeolus-shores.ts,
// traced from its pixels) converts to field units with the same factor.

import { SHORE_SHAPES, type ShoreId } from "./aeolus-shores.ts";

export const FIELD_H = 400;
/** Where the ship sits along the channel. */
export const SHIP_X = 155;
/** Where a gate's narrows appear: past the right edge of the widest view the scene draws. */
export const SPAWN_X = 1120;
/** A gate counts as passed once it is this far behind the ship. */
export const PASS_X = 110;
/** The open shores' rocks: the hull strikes north of this or south of FIELD_H minus it. */
export const SHORE_MARGIN = 24;
/** Half the hull's beam across the channel (the ship needs 2 x REACH of clear water). */
export const REACH = 15;
/** Half the hull's length along the channel: its bow and stern are tested as well as its middle. */
export const HULL = 48;
/** How much shorter a unit across the channel is drawn than one along it. */
export const FORESHORTEN = 1.8;

export type Side = "far" | "near";
/** One coast piece jutting into the channel at a gate. */
export type Headland = { shore: ShoreId; side: Side; width: number; flip: boolean };

/** Each piece's drawn width along the channel, in field units. */
export const SHORE_WIDTH: Record<ShoreId, number> = { "coastline-01": 260, "coastline-02": 260, island: 210, harbor: 330 };

/** The pairs a gate can be built from: far piece and whether it is mirrored, near piece and whether it is. */
const LOOKS: [ShoreId, boolean, ShoreId, boolean][] = [
  // Every piece is placed so most of it lies downstream of its tip: two gates'
  // pieces then meet only at their thin ends, never narrowing the water
  // between the gates below either gate's own opening.
  ["coastline-01", false, "island", false],
  ["coastline-02", false, "coastline-02", true],
  ["coastline-01", false, "coastline-01", true],
  ["coastline-02", false, "island", false],
  ["coastline-01", false, "coastline-02", true],
  ["coastline-02", false, "island", true],
];
export const LOOK_COUNT = LOOKS.length;

export function gateHeadlands(look = 0): { far: Headland; near: Headland } {
  const [far, farFlip, near, nearFlip] = LOOKS[((look % LOOKS.length) + LOOKS.length) % LOOKS.length];
  return {
    far: { shore: far, side: "far", width: SHORE_WIDTH[far], flip: farFlip },
    near: { shore: near, side: "near", width: SHORE_WIDTH[near], flip: nearFlip },
  };
}

/** A profile's value at u (0-1 across the unmirrored piece), interpolated; -1 where there is no land. */
function sampleAt(arr: readonly number[], u: number): number {
  if (u < 0 || u > 1) return -1;
  const f = u * (arr.length - 1), i = Math.floor(f), t = f - i;
  const a = arr[i], b = arr[Math.min(arr.length - 1, i + 1)];
  if (a < 0 || b < 0) return t < 0.5 ? (a < 0 ? -1 : a) : b < 0 ? -1 : b;
  return a + (b - a) * t;
}

/**
 * The tip of a piece: where it reaches furthest into the channel, found on a
 * profile smoothed over nine samples so one stray rock does not decide it. A
 * far piece's tip is its lowest land, a near piece's its highest rock.
 */
const TIPS = new Map<string, { u: number; px: number }>();
export function tipOf(shore: ShoreId, side: Side): { u: number; px: number } {
  const key = `${shore}:${side}`;
  const known = TIPS.get(key);
  if (known) return known;
  const arr = side === "far" ? SHORE_SHAPES[shore].bottom : SHORE_SHAPES[shore].top;
  let best = -1, bestV = side === "far" ? -Infinity : Infinity;
  for (let i = 0; i < arr.length; i++) {
    let sum = 0, n = 0;
    for (let k = Math.max(0, i - 4); k <= Math.min(arr.length - 1, i + 4); k++) if (arr[k] >= 0) { sum += arr[k]; n++; }
    if (n < 5 || arr[i] < 0) continue;
    const v = sum / n;
    if (side === "far" ? v > bestV : v < bestV) { bestV = v; best = i; }
  }
  const tip = { u: best / (arr.length - 1), px: arr[best] };
  TIPS.set(key, tip);
  return tip;
}

/** Field units along the channel per pixel of the piece. */
export const unitsPerPx = (h: Headland) => h.width / SHORE_SHAPES[h.shore].w;

/**
 * Where a headland's land meets the channel `dx` field units downstream of its
 * tip (negative: upstream), as a field y. A far piece gives the southernmost
 * land (the hull must stay south of it), -Infinity where it holds no land; a
 * near piece gives its northernmost rock, +Infinity where it holds none.
 */
export function landEdge(h: Headland, tipY: number, dx: number): number {
  const tip = tipOf(h.shore, h.side), shape = SHORE_SHAPES[h.shore];
  const along = dx / h.width;
  const u = h.flip ? 1 - ((1 - tip.u) + along) : tip.u + along;
  const v = sampleAt(h.side === "far" ? shape.bottom : shape.top, u);
  if (v < 0) return h.side === "far" ? -Infinity : Infinity;
  const k = unitsPerPx(h) * FORESHORTEN;
  return h.side === "far" ? tipY - (tip.px - v) * k : tipY + (v - tip.px) * k;
}

/** The field rectangle a headland's sprite covers, with its tip at (gateX, tipY). */
export function headlandRect(h: Headland, gateX: number, tipY: number): { x: number; y: number; w: number; h: number } {
  const tip = tipOf(h.shore, h.side), shape = SHORE_SHAPES[h.shore];
  const tipU = h.flip ? 1 - tip.u : tip.u;
  const k = unitsPerPx(h) * FORESHORTEN;
  return { x: gateX - tipU * h.width, y: tipY - tip.px * k, w: h.width, h: shape.h * k };
}

/** The far tip (north edge of the gate's clear water) and the near tip (its south edge). */
export const gateTips = (g: { center: number; gap: number }) => ({ far: g.center - g.gap / 2, near: g.center + g.gap / 2 });

export type ChannelGate = { x: number; center: number; gap: number; look?: number };

/**
 * The clear water at the ship: the southernmost land to its north and the
 * northernmost to its south, over the hull's length, and which gate owns
 * each. The open shores bound it where no headland reaches.
 */
export function channelAtShip(gates: readonly ChannelGate[]): { north: number; south: number; northGate: number; southGate: number } {
  // The open shores: the hull's middle may come within SHORE_MARGIN of either.
  let north = SHORE_MARGIN - REACH, south = FIELD_H - SHORE_MARGIN + REACH, northGate = -1, southGate = -1;
  gates.forEach((g, i) => {
    const dx0 = SHIP_X - g.x;
    // A headland is never wider than 340 field units, so only nearby gates can reach the hull.
    if (Math.abs(dx0) > 420) return;
    const { far, near } = gateHeadlands(g.look ?? 0), tips = gateTips(g);
    for (const o of [-HULL, -HULL / 2, 0, HULL / 2, HULL]) {
      const n = landEdge(far, tips.far, dx0 + o);
      if (n > north) { north = n; northGate = i; }
      const s = landEdge(near, tips.near, dx0 + o);
      if (s < south) { south = s; southGate = i; }
    }
  });
  return { north, south, northGate, southGate };
}

/** Whether the hull, its middle at `y`, touches land: north of it, south of it, or neither. */
export function struck(y: number, channel: { north: number; south: number }): "north" | "south" | null {
  if (y - REACH < channel.north) return "north";
  if (y + REACH > channel.south) return "south";
  return null;
}
