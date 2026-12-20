import type { TrialId } from "../arcade/arcade.ts";
import type { SoundName } from "../audio/sounds.ts";
import { smooth } from "./cinema.ts";

export type DeckAction = "farewell" | "brace" | "survey" | "listen" | "signal" | "medallion" | "homeward";
export type CrossingPoint = readonly [number, number, number];
type Track = readonly [CrossingPoint, CrossingPoint, CrossingPoint];

type Direction = {
  action: DeckAction;
  approach: Track;
  reveal: Track;
  sound: SoundName;
  soundAt: number;
  key: number;
  rim: number;
};

const DIRECTIONS: Record<TrialId, Direction> = {
  lotus: { action: "farewell", approach: [[-10, 3.8, 15], [-12, 4.6, 5], [-10, 4, -3]], reveal: [[-2, 4.4, 3], [-4, 6.1, 6], [-6, 8, 9]], sound: "bird", soundAt: 14.2, key: 0.62, rim: 0.28 },
  cyclops: { action: "farewell", approach: [[-11, 3.4, 16], [-11.8, 3.8, 9], [-12.5, 4.3, 0]], reveal: [[0.2, 3.5, 2], [-1.5, 5.2, 6], [-3.2, 6.1, 10]], sound: "cave-air", soundAt: 14.4, key: 0.70, rim: 0.34 },
  aeolus: { action: "brace", approach: [[-9, 2.6, 10], [-10.8, 2.05, 4], [-10, 2.5, -4]], reveal: [[-8, 4.5, -5], [-11, 6.1, 0], [-15, 10, 5]], sound: "gust", soundAt: 9.1, key: 0.78, rim: 0.66 },
  circe: { action: "survey", approach: [[9, 3.1, -10], [11, 4.2, -2], [9, 5.2, 7]], reveal: [[-5, 4, 3], [-8.5, 7.3, 7], [-10, 10, 10]], sound: "glass-tick", soundAt: 14.15, key: 0.65, rim: 0.48 },
  sirens: { action: "listen", approach: [[-12, 3.7, -6], [-13, 3.6, 0], [-11, 4.1, 8]], reveal: [[1.3, 3.7, 1.5], [2.2, 4.6, 4.5], [2.6, 5.4, 7]], sound: "temple-bowl", soundAt: 10.25, key: 0.87, rim: 0.53 },
  scylla: { action: "signal", approach: [[9.5, 2.2, 12], [10, 2.4, 4], [11, 3.3, -3]], reveal: [[7, 4.5, -4], [7.6, 7.8, 4], [8, 11, 7]], sound: "whirlpool", soundAt: 14.05, key: 0.91, rim: 0.51 },
  calypso: { action: "medallion", approach: [[-10.3, 2.7, -7], [-11.3, 2.8, 0], [-11.4, 3.2, 8]], reveal: [[-4, 3.9, 2], [-6.8, 4.5, 6], [-9.2, 5.7, 10]], sound: "creak", soundAt: 12.8, key: 1.22, rim: 0.72 },
  bow: { action: "homeward", approach: [[11, 3.8, -8], [12.5, 4.3, 2], [14, 5.4, 10]], reveal: [[-3.5, 4.6, 3.8], [-5.1, 7.7, 5.8], [-7.4, 10.8, 8]], sound: "bird", soundAt: 15, key: 0.55, rim: 0.59 },
};

export const crossingDirection = (to: TrialId) => DIRECTIONS[to];

/** Three-point Catmull-Rom track with a zero velocity ease at the cut boundaries. */
export function crossingTrack(points: Track, progress: number): [number, number, number] {
  const phase = smooth(progress) * 2;
  const section = Math.min(1, Math.floor(phase));
  const a = points[Math.max(0, section - 1)], b = points[section];
  const c = points[section + 1], d = points[Math.min(2, section + 2)];
  const u = phase - section, u2 = u * u, u3 = u2 * u;
  const at = (i: number) => 0.5 * (2 * b[i] + (c[i] - a[i]) * u
    + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * u2
    + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * u3);
  return [at(0), at(1), at(2)];
}

