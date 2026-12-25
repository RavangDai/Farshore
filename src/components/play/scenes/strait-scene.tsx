"use client";
import type { InputManager } from "../../../systems/input/manager";
import { pointerBinding, useControlLabels } from "../../../systems/input/use-input";
import { useEffect, useRef } from "react";
import type { Action, Attack, StraitState } from "../../../lib/encounters/mythic";
import { straitTuning } from "../../../lib/encounters/scylla-boss";
import { STRAIT, inDrive } from "../../../lib/encounters/strait-physics";
import { sprite, useTrialAssets } from "../../../lib/assets/preload";
import type { SpriteId } from "../../../lib/assets/manifest";
import {
  Particles,
  Rain,
  Shake,
  aura,
  boltPath,
  cachedLayer,
  clamp01,
  filtered,
  glowDot,
  hash,
  lerp,
  strokeBolt,
  useLogicalSize,
  useSceneLoop,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";
import { paintCompassRose } from "../../../lib/render/farshore-ornament";
import {
  EYE,
  HORIZON,
  HULL_ANCHOR,
  LANE_NAMES,
  WATERLINE,
  cragEdge,
  depthScale,
  flowAt,
  lanePoints,
  shipAnchor,
  shipPoint,
  shipScaleAt,
  swellAt,
  toStage,
  toWorld,
  type V,
} from "../../../lib/render/strait-world";
import { StraitSea, type SeaSplash } from "../../../lib/render/strait-sea";
import { DEBRIS_KINDS, NECK_STYLES, crestStrip, cragLayer, debrisSprite, neckSkin } from "../../../lib/render/strait-art";

/**
 * Scylla & Charybdis: a 2.5D naval boss scene from a fixed three-quarter camera.
 *
 * Two layers share one camera. Underneath, the WebGL water (`strait-sea`):
 * the whole sea plane in perspective, carried by Charybdis' current, with her
 * funnel lying on the same water as the ship. On top, this canvas: the storm
 * sky, Scylla's crag and her six heads on illustrated necks, the wreckage and
 * foam flecks the current drags into the vortex, the ship riding the swell,
 * its oars, sail and pennant, Kael at the rail and his ward, the strikes, and the near
 * waves breaking past the camera.
 *
 * Nothing here decides anything. The engine (`scylla-boss.ts`) moves the ship
 * (`strait-physics.ts`), runs the oar stroke and judges every strike; this view
 * draws the ship where the engine says it is, swings the oars through the
 * engine's stroke, and extrapolates both between engine steps.
 */

type Head = { id: SpriteId; box: [number, number, number, number]; mouth: V; socket: V; base: V; rise: V; back: V; eye: V; wBase: number; wSocket: number };
/** The six heads at their places on the crag, with the necks that carry them. Lanes: 0-1 high, 2-3 middle, 4-5 low. */
const HEADS: Head[] = [
  { id: "scylla-0", box: [1169, 73, 1259, 196], mouth: { x: 1212, y: 168 }, socket: { x: 1246, y: 150 }, base: { x: 1356, y: 300 }, rise: { x: 1372, y: 150 }, back: { x: 1306, y: 92 }, eye: { x: 1206, y: 132 }, wBase: 70, wSocket: 50 },
  { id: "scylla-1", box: [1406, 109, 1495, 244], mouth: { x: 1451, y: 214 }, socket: { x: 1484, y: 178 }, base: { x: 1596, y: 352 }, rise: { x: 1622, y: 196 }, back: { x: 1548, y: 118 }, eye: { x: 1443, y: 187 }, wBase: 72, wSocket: 52 },
  { id: "scylla-2", box: [1073, 190, 1181, 307], mouth: { x: 1103, y: 283 }, socket: { x: 1168, y: 262 }, base: { x: 1262, y: 388 }, rise: { x: 1282, y: 262 }, back: { x: 1224, y: 226 }, eye: { x: 1107, y: 270 }, wBase: 68, wSocket: 48 },
  { id: "scylla-3", box: [1200, 271, 1346, 432], mouth: { x: 1248, y: 398 }, socket: { x: 1326, y: 352 }, base: { x: 1470, y: 452 }, rise: { x: 1466, y: 296 }, back: { x: 1392, y: 290 }, eye: { x: 1253, y: 347 }, wBase: 84, wSocket: 64 },
  { id: "scylla-4", box: [1277, 395, 1378, 501], mouth: { x: 1314, y: 478 }, socket: { x: 1366, y: 446 }, base: { x: 1452, y: 560 }, rise: { x: 1474, y: 458 }, back: { x: 1414, y: 414 }, eye: { x: 1314, y: 453 }, wBase: 68, wSocket: 46 },
  { id: "scylla-5", box: [1449, 386, 1530, 507], mouth: { x: 1478, y: 487 }, socket: { x: 1518, y: 446 }, base: { x: 1618, y: 560 }, rise: { x: 1640, y: 462 }, back: { x: 1572, y: 414 }, eye: { x: 1488, y: 453 }, wBase: 70, wSocket: 48 },
];
/** Back to front. */
const HEAD_ORDER = [1, 0, 2, 5, 3, 4];

/** Oar ports along the hull, the masthead, Kael's buckler arm and where the ward rests while he rows (reference coordinates). */
const PORTS: V[] = [{ x: 353, y: 706 }, { x: 424, y: 691 }, { x: 472, y: 680 }, { x: 524, y: 669 }, { x: 568, y: 658 }];
const MASTHEAD: V = { x: 331, y: 266 };
const HAND: V = { x: 540, y: 528 };
const LOWERED: V = { x: 590, y: 606 };
/**
 * Kael on the deck, where the reference's hero stood (scripts/scylla_cutouts.py paints that hero
 * out of the hull): his M3 sprite, feet between the far rail and the near one, facing the heads.
 */
const KAEL = { x: 500, y: 652, height: 186, ax: 0.45 };
const FEET: V[] = [{ x: 476, y: 650 }, { x: 526, y: 648 }];
/** The panel on the bow where the reference painted an eye: Kael's ship carries the Wayglass rose there. */
const BOW_ROSE = { x: 205, y: 739, r: 64, tilt: -0.1, squash: 0.46 };
const OAR_LENGTH = 168;

type Pop = { text: string; sub: string; at: V; born: number; color: string; big: boolean };
type Reflect = { from: V; head: number; born: number };
type Debris = { kind: number; r: number; a: number; size: number; spin: number; angle: number; sink: number };
type Fleck = { x: number; z: number; age: number; life: number; size: number };
type Ring = { at: V; born: number; strength: number };
type Pose = { dx: number; dy: number; rot: number; scale: number; charge: number; rest: number; mouth: V; socket: V; eye: V };

/** What the view drew last frame, for the browser checks. */
export type StraitProbe = {
  frames: number;
  gl: boolean;
  pos: number;
  escape: number;
  anchor: V;
  scale: number;
  tilt: number;
  heave: number;
  stroke: number;
  sweep: number;
  lift: number;
  bladeIn: boolean;
  shield: V;
  seaTime: number;
  t: number;
  /** The ship's anchor in CSS pixels on the page, and splash rings alive on the water. */
  screen: V;
  rings: number;
};

type StraitFx = {
  particles: Particles;
  rain: Rain;
  shake: Shake;
  lastJudge: number;
  lastKick: number;
  lastStrokes: number;
  pops: Pop[];
  reflects: Reflect[];
  rings: Ring[];
  flinch: number[];
  shieldFlash: number;
  recoil: number;
  recoilV: number;
  hullFlash: number;
  hullAt: V;
  raise: number;
  guardY: number;
  flash: number;
  nextBolt: number;
  bolt: { born: number; seed: number; x: number } | null;
  oar: { sweep: number; lift: number };
  ship: { heave: number; heaveV: number; tilt: number; tiltV: number; ready: boolean };
  surge: number;
  real: number;
  sync: { clock: number; perf: number };
  launched: Map<number, V>;
  lastPhase: number;
  debris: Debris[];
  flecks: Fleck[];
  probe: StraitProbe;
  sail: HTMLCanvasElement | null;
};

/** The camera: the stage fitted to the screen, cropping the stern side first on narrow screens. */
export function straitCamera(w: number, h: number) {
  const k = Math.min(h / 941, Math.max(w / 1672, Math.min(w / 1180, h / 941)));
  const fits = 1672 * k <= w + 1;
  const cx = fits ? 836 : Math.min(980, Math.max(836, 1672 - w / (2 * k)));
  return { k, ox: w / 2 - cx * k, oy: (h - 941 * k) / 2 };
}

const GL_SCALE: Record<SceneQuality, number> = { cinematic: 0.85, balanced: 0.7, lite: 0.5 };

export function StraitScene({
  state,
  active,
  paused,
  still,
  effects,
  quality,
  shake,
  act,
  input,
  onReady,
}: {
  state: StraitState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (action: Action) => void;
  input: InputManager;
  onReady?: () => void;
}) {
  useTrialAssets("scylla");
  const canvas = useRef<HTMLCanvasElement>(null);
  const seaCanvas = useRef<HTMLCanvasElement>(null);
  const sea = useRef<StraitSea | null | undefined>(undefined);
  const host = useRef<HTMLDivElement>(null);
  const box = useLogicalSize(host);
  const latest = useRef(state);
  latest.current = state;
  const live = useRef({ active, paused });
  live.current = { active, paused };
  const fx = useRef<StraitFx>({
    particles: new Particles(700),
    rain: new Rain(240),
    shake: new Shake(),
    lastJudge: 0,
    lastKick: 0,
    lastStrokes: 0,
    pops: [],
    reflects: [],
    rings: [],
    flinch: HEADS.map(() => 0),
    shieldFlash: 0,
    recoil: 0,
    recoilV: 0,
    hullFlash: 0,
    hullAt: { x: 640, y: 600 },
    raise: 1,
    guardY: 0,
    flash: 0,
    nextBolt: 4000,
    bolt: null,
    oar: { sweep: -0.35, lift: 30 },
    ship: { heave: 0, heaveV: 0, tilt: 0, tiltV: 0, ready: false },
    surge: 0,
    real: 0,
    sync: { clock: -1, perf: 0 },
    launched: new Map(),
    lastPhase: 0,
    debris: Array.from({ length: 12 }, (_, i) => ({ kind: i % DEBRIS_KINDS, r: 120 + hash(i * 3.3) * 520, a: hash(i * 7.1) * Math.PI * 2, size: 1.05 + hash(i * 1.9) * 0.45, spin: (hash(i * 5.7) - 0.5) * 1.6, angle: hash(i * 2.2) * 6, sink: 0 })),
    flecks: Array.from({ length: 170 }, (_, i) => spawnFleck(i)),
    probe: { frames: 0, gl: false, pos: 0, escape: 0, anchor: { x: 0, y: 0 }, scale: 0, tilt: 0, heave: 0, stroke: -1, sweep: 0, lift: 0, bladeIn: false, shield: { x: 0, y: 0 }, seaTime: 0, t: 0, screen: { x: 0, y: 0 }, rings: 0 },
    sail: null,
  });

  /** The encounter clock now, extrapolated from the engine's last step. */
  const clockNow = () => {
    const s = latest.current, f = fx.current;
    const now = performance.now();
    if (s.clock !== f.sync.clock) f.sync = { clock: s.clock, perf: now };
    if (!live.current.active || live.current.paused || s.done) return s.clock;
    return s.clock + Math.min(50, now - f.sync.perf);
  };

  // Development only: the browser checks read the engine, the clock and what was drawn.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as { __strait?: unknown };
    w.__strait = { state: () => latest.current, now: () => clockNow(), view: () => ({ ...fx.current.probe }) };
    return () => {
      delete w.__strait;
    };
  }, []);

  useEffect(() => {
    return () => {
      sea.current?.dispose();
      sea.current = undefined;
    };
  }, []);

  useSceneLoop(
    canvas,
    { paused, still, effects, quality },
    frame => {
      if (sea.current === undefined && seaCanvas.current) sea.current = StraitSea.create(seaCanvas.current);
      drawStrait(frame, latest.current, fx.current, clockNow(), shake, sea.current ?? null, canvas.current);
    },
    onReady,
    true,
  );

  // Releasing a held Row button anywhere ends the stroke.

  const s = state;
  const cam = straitCamera(box.w, box.h);
  const pct = (x: number, total: number) => `${(x / total) * 100}%`;
  const anchor = shipAnchor(s.pos);
  const lanes = lanePoints(anchor, shipScaleAt(anchor));
  const laneGap = (lanes[1].y - lanes[0].y) * cam.k;
  const warned = warnedStrike(s);
  return (
    <div ref={host} className="sc-scene sc-strait2" data-phase={s.phase} data-rowing={s.rowing || undefined}>
      <canvas ref={seaCanvas} className="sc-canvas st3-sea" aria-hidden="true" />
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />

      {/* Tap a lane to raise the shield there; the lanes travel with the ship. */}
      <div className="st2-lanes" role="group" aria-label="Shield lanes">
        {lanes.map((p, lane) => {
          const left = cam.ox + (p.x - 70) * cam.k, right = cam.ox + (cragEdge(p.y) - 20) * cam.k;
          return (
            <button
              key={lane}
              type="button"
              tabIndex={-1}
              className="st2-lane"
              data-on={s.guard === lane || undefined}
              data-warned={warned?.lane === lane || undefined}
              disabled={!active}
              aria-label={`Raise the shield ${LANE_NAMES[lane].toLowerCase()}`}
              style={{ left: pct(left, box.w), width: pct(Math.max(40, right - left), box.w), top: pct(cam.oy + p.y * cam.k - laneGap / 2, box.h), height: pct(laneGap, box.h) }}
              onPointerDown={e => {
                e.preventDefault();
                act({ type: "guard", lane });
              }}
            />
          );
        })}
      </div>

      <StraitReadouts state={s} active={active} input={input} />
    </div>
  );
}

/** The strike the player must answer next. */
export const warnedStrike = (s: StraitState) => s.attacks.filter(a => !a.result && s.clock >= a.warnAt).sort((a, b) => a.hitAt - b.hitAt)[0];

/** What the strait says and the keys it is played with, over whichever scene draws it. */
export function StraitReadouts({ state: s, active, input }: { state: StraitState; active: boolean; input: InputManager }) {
  const label = useControlLabels("scylla");
  const warned = warnedStrike(s);
  const phaseStarted = s.phase >= 1 && s.strategy && s.clock - (s.ai.decisions.at(-1)?.at ?? -1e9) < 2600;
  const cue = s.done ? null : warned ? { mode: "defend", text: `${LANE_NAMES[warned.lane]} strike: shield ${LANE_NAMES[warned.lane].toLowerCase()}, stop rowing` } : s.lull > 0 || s.phase >= 1 ? { mode: "row", text: s.lull > 0 ? "Vhorrak gathers its tendrils: row!" : "Vhorrak recovering: row now" } : null;
  return (
    <>
      {s.phase === 0 && s.tutorial > 0 && (
        <div className="st2-tutorial" role="status" key={s.tutorial}>
          <span className="st2-step">Practice {s.tutorial} of 2</span>
          {s.tutorial === 1 ? (
            <>
              <b>Move the shield to block.</b>
              <span>
                Watch the glowing lane, then press <kbd>{label("up")}</kbd> <kbd>{label("down")}</kbd>
              </span>
            </>
          ) : (
            <>
              <b>Row between strikes.</b>
              <span>
                Hold <kbd>{label("row")}</kbd> to row away from the whirlpool · release it to block
              </span>
            </>
          )}
        </div>
      )}
      {s.lull > 0 && s.phase >= 1 && <div className="st2-banner" key={`lull-${s.nextPhase}`}>Vhorrak gathers its tendrils<small>Row while you can</small></div>}
      {phaseStarted && s.strategy && (
        <div className="st2-banner" key={`phase-${s.phase}`}>
          Phase {s.phase}
          <small>{s.strategy.label}</small>
        </div>
      )}

      {cue && (
        <div className="st3-cue" data-mode={cue.mode} role="status" aria-live="off">
          <i aria-hidden="true" />
          {cue.text}
        </div>
      )}

      <div className="st2-controls" aria-label="Controls">
        <button
          type="button"
          className="st2-key"
          disabled={!active}
          aria-label="Shield up"
          {...pointerBinding(input, "up")}
        >
          ↑
        </button>
        <button
          type="button"
          className="st2-key"
          disabled={!active}
          aria-label="Shield down"
          {...pointerBinding(input, "down")}
        >
          ↓
        </button>
        <span className="st2-label">Shield</span>
        <span className="st2-guard" aria-label={`Shield ${LANE_NAMES[s.guard].toLowerCase()}${s.rowing ? ", lowered while rowing" : ""}`}>
          {LANE_NAMES.map((_, lane) => (
            <i key={lane} data-on={s.guard === lane || undefined} data-down={(s.guard === lane && s.rowing) || undefined} />
          ))}
        </span>
        <span className="st2-sep" aria-hidden="true" />
        <button
          type="button"
          className="st2-key st2-space"
          data-on={s.rowing || undefined}
          data-safe={(!warned && s.phase >= 1) || undefined}
          disabled={!active}
          aria-label="Hold to row"
          {...pointerBinding(input, "row")}
        >
          Row
        </button>
        <span className="st2-label">Row</span>
      </div>
      <p className="sr-only" aria-live="polite">
        {warned ? `${LANE_NAMES[warned.lane]} strike coming` : s.judge ? (s.judge.grade === "hit" ? "The hull is struck" : s.judge.grade === "perfect" ? "Perfect parry" : "Blocked") : ""}
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// The view's own motion
// ---------------------------------------------------------------------------

const ease = (t: number) => 1 - (1 - t) * (1 - t);
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const eyeWorld = () => toWorld(EYE.x, EYE.y);

/** A fleck of foam somewhere on the visible sea, to be carried by the current. */
function spawnFleck(i: number, seed = Math.random()): Fleck {
  const eye = eyeWorld();
  // Most of them in the whirlpool's reach, the rest across the strait.
  const near = hash(i * 1.7 + seed * 13) < 0.65;
  const r = near ? 80 + hash(i * 3.1 + seed * 7) * 620 : 200 + hash(i * 2.9 + seed * 5) * 1500;
  const a = hash(i * 5.3 + seed * 11) * Math.PI * 2;
  return { x: eye.x + Math.cos(a) * r, z: Math.max(560, eye.z + Math.sin(a) * r * 0.9), age: 0, life: 4 + hash(i * 9.1 + seed) * 6, size: 0.6 + hash(i * 4.7 + seed * 3) * 1.1 };
}

/** The oars' pose through a stroke: sweep from the catch (1, forward) to the finish (-1) through the water, then back through the air. */
function oarTarget(stroke: number) {
  if (stroke < 0) return { sweep: -0.35, lift: 30 };
  const D = STRAIT.drive;
  if (stroke < D) {
    const u = stroke / D;
    return { sweep: Math.cos(Math.PI * u), lift: u < 0.08 ? (1 - u / 0.08) * 8 : u > 0.92 ? ((u - 0.92) / 0.08) * 8 : 0 };
  }
  const u = (stroke - D) / (1 - D);
  return { sweep: -Math.cos(Math.PI * u), lift: 8 + Math.sin(Math.PI * u) * 22 };
}

/** The stroke now: the engine's, carried on by the time since its last step. */
function strokeNow(s: StraitState, sinceMs: number) {
  if (s.stroke < 0 || s.done) return s.stroke < 0 ? -1 : s.stroke;
  let st = s.stroke + sinceMs / 1000 / STRAIT.strokeSeconds;
  if (st >= 1) st = s.rowing ? st - 1 : -1;
  return st;
}

/** One oar's geometry in reference coordinates: the port, the loom's end and the blade. */
function oarGeometry(port: V, sweep: number, lift: number, i: number) {
  const ang = 0.98 - 0.3 * sweep + (i - 2) * 0.012;
  const dir = { x: Math.cos(ang), y: Math.sin(ang) };
  const tip = { x: port.x + dir.x * OAR_LENGTH, y: port.y + dir.y * OAR_LENGTH - lift };
  const bdir = { x: tip.x - port.x, y: tip.y - port.y };
  const bl = Math.hypot(bdir.x, bdir.y) || 1;
  const u = { x: bdir.x / bl, y: bdir.y / bl };
  return { tip, dir: u, blade: { x: tip.x + u.x * 34, y: tip.y + u.y * 34 } };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function drawStrait(f: SceneFrame, s: StraitState, fx: StraitFx, now: number, shakeStrength: number, sea: StraitSea | null, main: HTMLCanvasElement | null) {
  const { c, w, h, t, dt } = f;
  const cam = straitCamera(w, h);
  const real = performance.now();
  // Interface motion (the shield, the oars settling) runs on real time so it still answers in still mode.
  const gap = fx.real ? (real - fx.real) / 1000 : 0;
  const step = gap > 0.25 ? 0 : Math.min(0.05, gap);
  fx.real = real;
  const T = t / 1000;
  const move = f.still ? 0 : 1;
  const tune = straitTuning(s.difficulty, s.practice);
  const intensity = clamp01((Math.max(1, s.phase) - 1) / 2 + (s.phase === 0 ? -0.3 : 0));

  // --- Where the ship is: the engine's position, carried on to this instant ---------
  const since = Math.max(0, now - s.clock);
  const pos = Math.max(0, Math.min(STRAIT.length, s.pos + (s.done ? 0 : (s.vel * since) / 1000)));
  const anchorFlat = shipAnchor(pos);
  const scale = shipScaleAt(anchorFlat);
  const danger = clamp01(1 - pos / 70);
  const maw = clamp01(1 - pos / 42) ** 2;

  // The swell under the stern and the bow; the hull follows it on a spring, so it rides the waves a moment behind them.
  const stern = shipPoint(WATERLINE[0], anchorFlat, scale, 0), bow = shipPoint(WATERLINE[WATERLINE.length - 1], anchorFlat, scale, 0);
  const sw = (p: V) => {
    const wp = toWorld(p.x, p.y);
    return swellAt(wp.x, wp.z, T) * depthScale(p.y);
  };
  const hs = sw(stern), hb = sw(bow);
  const length = Math.hypot(bow.x - stern.x, bow.y - stern.y);
  const heaveTarget = ((hs + hb) / 2) * move;
  // The bow lifts on a crest and as the oars drive; a kick jolts it.
  const tiltTarget = (-(hb - hs) / length) * 0.9 * move - s.accel * 0.005 * move + Math.sin(t / 1900) * 0.006 * move - 0.13 * maw;
  const ship = fx.ship;
  if (!ship.ready) {
    ship.heave = heaveTarget;
    ship.tilt = tiltTarget;
    ship.ready = true;
  }
  const spring = (x: number, v: number, target: number, w0: number) => {
    const a = w0 * w0 * (target - x) - 2 * w0 * v;
    const nv = v + a * step;
    return [x + nv * step, nv];
  };
  [ship.heave, ship.heaveV] = spring(ship.heave, ship.heaveV, heaveTarget, 5);
  [ship.tilt, ship.tiltV] = spring(ship.tilt, ship.tiltV, Math.max(-0.08 - 0.13 * maw, Math.min(0.08, tiltTarget)), 6);
  const anchor = { x: anchorFlat.x, y: anchorFlat.y - ship.heave + 22 * scale * maw };
  const tilt = ship.tilt;
  const toShip = (p: V) => shipPoint(p, anchor, scale, tilt);
  const lanes = lanePoints(anchor, scale);
  const shieldX = lanes[0].x;
  const impactX = shieldX + 34 * scale;
  if (!fx.guardY) fx.guardY = lanes[s.guard].y;

  // --- The stroke ----------------------------------------------------------------------
  const stroke = strokeNow(s, since);
  const target = f.still ? (s.rowing ? { sweep: 0, lift: 0 } : oarTarget(-1)) : oarTarget(stroke);
  // While rowing the oars follow the stroke exactly; a release eases them back to rest.
  const follow = s.rowing ? 1 - Math.exp(-step * 40) : 1 - Math.exp(-step * 9);
  fx.oar.sweep = lerp(fx.oar.sweep, target.sweep, follow);
  fx.oar.lift = lerp(fx.oar.lift, target.lift, follow);
  const bladeIn = s.rowing && inDrive(stroke) && stroke > 0.02;
  const oars = PORTS.map((p, i) => oarGeometry(p, fx.oar.sweep, fx.oar.lift, i));

  // --- Events from the engine become effects ---------------------------------------------
  // A catch: every blade bites at once, throwing spray and a ring on the water.
  if (s.strokes !== fx.lastStrokes) {
    if (s.strokes > fx.lastStrokes && !f.still) {
      for (const [i, o] of oars.entries()) {
        const at = toShip(o.blade);
        fx.rings.push({ at, born: T + i * 0.025, strength: 0.9 });
        fx.particles.burst(5, Math.max(0.4, f.fx), () => ({ kind: "drop", x: at.x + (Math.random() - 0.5) * 10, y: at.y - 2, vx: (Math.random() - 0.65) * 150 * scale, vy: (-150 - Math.random() * 170) * scale, life: 0.45 + Math.random() * 0.25, size: 2 + Math.random() * 1.5, color: "#e6fbff", gravity: 1100 * scale }));
        fx.particles.burst(2, Math.max(0.4, f.fx), () => ({ kind: "foam", x: at.x, y: at.y + 2, vx: -40 * scale, vy: 0, life: 0.9, size: 9 * scale + Math.random() * 6, grow: 10, color: "#dff7f5" }));
      }
    }
    fx.lastStrokes = s.strokes;
  }
  if (s.kick.seq !== fx.lastKick) {
    const k = s.kick.dv;
    fx.lastKick = s.kick.seq;
    // The ship lurches: forward from a parry, backward from a strike.
    ship.tiltV += (k > 0 ? -0.35 : 0.5) * Math.min(1, Math.abs(k) / 3);
    if (k > 0 && !f.still) {
      fx.surge = Math.min(1, k / STRAIT.perfectKick);
      const b = toShip(WATERLINE[WATERLINE.length - 1]);
      fx.particles.burst(14 * fx.surge + 4, Math.max(0.4, f.fx), () => ({ kind: "drop", x: b.x - Math.random() * 30, y: b.y, vx: (60 + Math.random() * 160) * scale, vy: (-120 - Math.random() * 220) * scale, life: 0.6, size: 2.4, color: "#e9fcff", gravity: 900 * scale }));
      fx.rings.push({ at: b, born: T, strength: 1.2 * fx.surge });
    }
  }
  if (s.judge && s.judge.seq !== fx.lastJudge) {
    fx.lastJudge = s.judge.seq;
    const j = s.judge;
    const at: V = { x: impactX, y: lanes[j.lane].y };
    if (j.grade === "perfect" || j.grade === "blocked") {
      const perfect = j.grade === "perfect";
      fx.shieldFlash = 1;
      fx.recoilV = perfect ? 7 : 5;
      fx.shake.add(perfect ? 0.08 : 0.05);
      const n = perfect ? 34 : 16;
      fx.particles.burst(n, f.still ? 0 : Math.max(0.4, f.fx), k => {
        const a = (k / n - 0.5) * Math.PI * 1.5;
        const v = 160 + Math.random() * 320;
        return { kind: "spark", x: at.x + 6, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - 60, life: 0.35 + Math.random() * 0.4, size: 3 + Math.random() * 5, color: k % 3 ? "#ffd36a" : "#fff3c8", drag: 2.8, gravity: 320 };
      });
      if (perfect) fx.particles.burst(10, f.still ? 0 : Math.max(0.4, f.fx), () => ({ kind: "glow", x: at.x + 4, y: at.y + (Math.random() - 0.5) * 60, vx: 40 + Math.random() * 80, vy: (Math.random() - 0.5) * 40, life: 0.7, size: 10, color: "#ffcf5a", drag: 1.5 }));
      fx.pops.push({ text: perfect ? "Perfect parry" : "Blocked", sub: perfect ? "+250 · surge" : "+100", at: { x: at.x + 40, y: at.y - 74 }, born: real, color: perfect ? "#ffe08a" : "#f4ead2", big: perfect });
      if (perfect) fx.reflects.push({ from: at, head: j.head, born: real });
    } else {
      fx.hullFlash = 1;
      fx.hullAt = { x: impactX - 60 * scale, y: Math.min(anchor.y - 30 * scale, lanes[j.lane].y + 30 * scale) };
      if (!f.still) fx.shake.add(0.2);
      const hit = fx.hullAt;
      fx.particles.burst(22, f.still ? 0 : Math.max(0.4, f.fx), k => ({ kind: k % 3 ? "spark" : "ember", x: hit.x, y: hit.y, vx: (Math.random() - 0.3) * 460, vy: -Math.random() * 380, life: 0.5 + Math.random() * 0.5, size: 3 + Math.random() * 5, color: k % 2 ? "#c46bff" : "#8a5a2b", drag: 1.6, gravity: 700 }));
      fx.particles.burst(7, f.still ? 0 : Math.max(0.4, f.fx), () => ({ kind: "smoke", x: hit.x, y: hit.y, vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 40, life: 1.3, size: 26, grow: 30, color: "#2a2433" }));
      fx.pops.push({ text: "Hull struck", sub: `${5 - s.hits} left`, at: { x: hit.x, y: hit.y - 80 }, born: real, color: "#ff8a7a", big: false });
    }
  }
  if (s.phase !== fx.lastPhase) {
    if (s.phase >= 1) fx.nextBolt = 0;
    fx.lastPhase = s.phase;
  }

  // --- Decay -------------------------------------------------------------------------------
  fx.shieldFlash = Math.max(0, fx.shieldFlash - step * 3);
  fx.hullFlash = Math.max(0, fx.hullFlash - step * 2.2);
  fx.flash = Math.max(0, fx.flash - step * 2.6);
  fx.surge = Math.max(0, fx.surge - step * 1.4);
  for (let i = 0; i < 6; i++) fx.flinch[i] = Math.max(0, fx.flinch[i] - step * 2.2);
  // The shield's recoil: knocked back toward the ship, then sprung home.
  fx.recoilV += (-180 * fx.recoil - 18 * fx.recoilV) * step;
  fx.recoil += fx.recoilV * step;
  fx.raise = lerp(fx.raise, s.rowing ? 0 : 1, Math.min(1, step * 14));
  fx.guardY = lerp(fx.guardY, lanes[s.guard].y, Math.min(1, step * 18));
  fx.pops = fx.pops.filter(p => real - p.born < 1000);
  fx.reflects = fx.reflects.filter(r => real - r.born < 520);
  fx.rings = fx.rings.filter(r => T - r.born < 2.4 && T >= r.born - 1);
  if (f.still) fx.particles.clear();
  else fx.particles.update(dt);

  // --- The water layer -----------------------------------------------------------------------
  const sh = fx.shake.offset(t, step || 0.016, move * shakeStrength, 10);
  const through = s.vel - s.flow;
  if (sea && main && !sea.lost) {
    const glScale = GL_SCALE[f.quality];
    sea.resize(Math.max(1, Math.round(main.width * glScale)), Math.max(1, Math.round(main.height * glScale)));
    const splashes: SeaSplash[] = fx.rings.filter(r => T >= r.born).map(r => ({ at: r.at, age: T - r.born, strength: r.strength }));
    sea.render({
      cam: { k: cam.k, ox: cam.ox + sh.x, oy: cam.oy + sh.y },
      pxPerLogical: sea.canvas.height / h,
      time: T,
      strength: s.strength,
      danger,
      stern,
      bow,
      through,
      rowing: s.rowing ? 1 : 0,
      splashes,
      flash: fx.flash,
      detail: f.quality === "lite" ? 0 : f.quality === "balanced" ? 1 : 2,
    });
  }

  c.clearRect(0, 0, w, h);
  c.save();
  c.translate(cam.ox + sh.x, cam.oy + sh.y);
  c.scale(cam.k, cam.k);
  const left = -cam.ox / cam.k - 20, right = (w - cam.ox) / cam.k + 20, top = -cam.oy / cam.k - 20, bottom = (h - cam.oy) / cam.k + 20;

  const painted = !!sea && !sea.lost;
  if (!painted) drawFallbackSea(f, s, left, right, bottom, T);
  drawSky(f, fx, left, right, top, bottom, intensity, step, painted);
  drawFlecks(f, fx, s, step, left, right, bottom);
  drawDebris(f, fx, s, step, anchor.y, false);
  if (!painted) drawCliff(c, right, bottom);

  // --- Scylla --------------------------------------------------------------------------------
  const pose = HEADS.map((_, i) => headPose(s, fx, i, now, t, move, lanes));
  for (const i of HEAD_ORDER) drawHead(f, s, fx, i, pose[i], T);
  const rocks = sprite("strait-rocks");
  if (rocks) c.drawImage(rocks, 1096, 516, 576, 425);

  // --- Lanes, warnings ------------------------------------------------------------------------
  drawLanes(f, s, now, impactX, lanes, pose, tune.perfectMs);

  // --- The ship ---------------------------------------------------------------------------------
  c.save();
  c.translate(anchor.x, anchor.y);
  c.rotate(tilt);
  c.scale(scale, scale);
  c.translate(-HULL_ANCHOR.x, -HULL_ANCHOR.y);
  drawShip(f, fx, s, T, move, through);
  c.restore();
  drawWaterline(f, anchorFlat, scale, tilt, ship.heave - 22 * scale * maw, hs, hb, T, through);
  if (maw > 0.02) drawMaw(f, toShip(WATERLINE[0]), maw, T, s.strength);
  drawOars(f, fx, oars, toShip, bladeIn, scale, T);
  drawShield(f, fx, lanes, toShip(HAND), toShip(LOWERED), scale);
  drawBolts(f, s, fx, now, impactX, lanes, pose);

  // Reflected bolts fly home as gold.
  for (const r of fx.reflects) {
    const k = clamp01((real - r.born) / 450);
    const to = pose[r.head].mouth;
    const p = { x: lerp(r.from.x, to.x, ease(k)), y: lerp(r.from.y, to.y, ease(k)) - Math.sin(k * Math.PI) * 60 };
    c.globalCompositeOperation = "lighter";
    glowDot(c, p.x, p.y, 42, "#ffcf5a", 0.85);
    glowDot(c, p.x, p.y, 14, "#fff6d0", 1);
    c.globalCompositeOperation = "source-over";
    if (k >= 1 || real - r.born > 440) {
      fx.flinch[r.head] = 1;
      fx.particles.burst(14, f.still ? 0 : Math.max(0.4, f.fx), q => ({ kind: "spark", x: to.x, y: to.y, vx: (Math.random() - 0.2) * 340, vy: (Math.random() - 0.6) * 280, life: 0.5, size: 4, color: q % 2 ? "#ffd36a" : "#ffffff", drag: 2 }));
      r.born = -1e9;
    }
  }

  fx.particles.draw(c);
  drawDebris(f, fx, s, 0, anchor.y, true);
  drawCrests(f, left, right, bottom, T);
  drawPops(c, fx, real, f.still);
  c.restore();

  // --- Screen-space weather and feedback ------------------------------------------------------------
  if (f.fx > 0 && !f.still) {
    fx.rain.update(w, h, dt, -0.35, 0.5 + 0.5 * intensity);
    fx.rain.draw(c, -0.35, "rgba(170,200,230,1)");
  }
  if (fx.flash > 0) {
    c.fillStyle = `rgba(190,170,255,${fx.flash * 0.16})`;
    c.fillRect(0, 0, w, h);
  }
  // Charybdis' grip and a struck hull tint the edges.
  const grip = clamp01((18 - s.escape) / 18);
  const tintAmount = Math.max(grip * 0.8, fx.hullFlash * 0.6, s.surging ? 0.2 : 0);
  if (tintAmount > 0.02) {
    const g = c.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, h * 1.05);
    const tint = fx.hullFlash > grip ? "200,40,40" : "20,150,160";
    g.addColorStop(0, `rgba(${tint},0)`);
    g.addColorStop(1, `rgba(${tint},${0.4 * tintAmount})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  const v = c.createRadialGradient(w / 2, h * 0.55, h * 0.5, w / 2, h * 0.55, h * 1.05);
  v.addColorStop(0, "rgba(2,6,14,0)");
  v.addColorStop(1, "rgba(2,6,14,0.42)");
  c.fillStyle = v;
  c.fillRect(0, 0, w, h);

  const lowered = toShip(LOWERED);
  fx.probe = {
    frames: fx.probe.frames + 1,
    gl: !!sea && !sea.lost,
    pos,
    escape: (pos / STRAIT.length) * 100,
    anchor: anchorFlat,
    scale,
    tilt,
    heave: ship.heave,
    stroke,
    sweep: fx.oar.sweep,
    lift: fx.oar.lift,
    bladeIn,
    shield: fx.raise > 0.5 ? { x: shieldX, y: fx.guardY } : lowered,
    seaTime: sea?.lastTime ?? T,
    t: T,
    screen: main ? { x: ((cam.ox + anchorFlat.x * cam.k) * main.clientHeight) / h, y: ((cam.oy + anchorFlat.y * cam.k) * main.clientHeight) / h } : { x: 0, y: 0 },
    rings: fx.rings.length,
  };
}

// --- The sea without WebGL --------------------------------------------------------------------------

function drawFallbackSea(f: SceneFrame, s: StraitState, left: number, right: number, bottom: number, T: number) {
  const { c } = f;
  const g = c.createLinearGradient(0, HORIZON, 0, bottom);
  g.addColorStop(0, "#2a3f4f");
  g.addColorStop(0.25, "#0d3140");
  g.addColorStop(1, "#06202c");
  c.fillStyle = g;
  c.fillRect(left, HORIZON, right - left, bottom - HORIZON);
  // Charybdis on the plane: rings of foam turning into her eye.
  c.save();
  c.translate(EYE.x, EYE.y);
  c.scale(1, 0.36);
  const spin = T * (0.6 + 0.4 * s.strength);
  for (let k = 0; k < 9; k++) {
    const r = 60 + k * 62;
    c.strokeStyle = `rgba(120,230,220,${0.35 - k * 0.03})`;
    c.lineWidth = 10 - k * 0.6;
    c.beginPath();
    c.arc(0, 0, r, spin * (1.6 - k * 0.12) + k, spin * (1.6 - k * 0.12) + k + Math.PI * 1.2);
    c.stroke();
  }
  const eye = c.createRadialGradient(0, 0, 0, 0, 0, 120);
  eye.addColorStop(0, "rgba(0,4,8,0.95)");
  eye.addColorStop(1, "rgba(0,4,8,0)");
  c.fillStyle = eye;
  c.beginPath();
  c.arc(0, 0, 120, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

// --- Sky -------------------------------------------------------------------------------------------

function drawSky(f: SceneFrame, fx: StraitFx, left: number, right: number, top: number, bottom: number, intensity: number, step: number, painted: boolean) {
  const { c, t } = f;
  c.save();
  // The water layer paints the crag: the sky stops at its edge.
  if (painted) {
    c.beginPath();
    c.moveTo(left, top);
    for (let y = top; y <= HORIZON + 60; y += 6) c.lineTo(cragEdge(y) + 0.5, y);
    c.lineTo(cragEdge(HORIZON + 60) + 0.5, bottom);
    c.lineTo(left, bottom);
    c.closePath();
    c.clip();
  }
  const g = c.createLinearGradient(0, top, 0, HORIZON);
  g.addColorStop(0, "#0a1224");
  g.addColorStop(0.55, "#17223a");
  g.addColorStop(1, "#2b3e52");
  c.fillStyle = g;
  c.fillRect(left, top, right - left, HORIZON + 1 - top);
  const clouds = cachedLayer("strait-clouds-tiled", 1100, 300, (g2, cw, ch) => {
    for (let i = 0; i < 46; i++) {
      const x = hash(i * 3.7) * cw, y = 30 + hash(i * 9.1) ** 1.4 * ch * 0.8, r = 50 + hash(i * 5.3) * 110;
      const grad = g2.createRadialGradient(x, y, r * 0.1, x, y, r);
      const dark = hash(i * 1.3) > 0.45;
      grad.addColorStop(0, dark ? "rgba(14,18,32,0.75)" : "rgba(70,82,110,0.45)");
      grad.addColorStop(1, "rgba(14,18,32,0)");
      g2.fillStyle = grad;
      for (const shift of [-cw, 0, cw]) {
        g2.save();
        g2.translate(shift, 0);
        g2.fillStyle = grad;
        g2.beginPath();
        g2.ellipse(x, y, r * 1.6, r * 0.55, 0, 0, Math.PI * 2);
        g2.fill();
        g2.restore();
      }
    }
  });
  const drift = (f.still ? 0 : t * 0.004) % 1100;
  c.save();
  c.beginPath();
  c.rect(left, top, right - left, HORIZON - top);
  c.clip();
  for (let x = left - drift; x < right; x += 1100) c.drawImage(clouds, x, top + 10, 1100, Math.max(260, HORIZON - top - 10));
  if (!f.still && f.fx > 0) {
    fx.nextBolt -= step * 1000;
    if (fx.nextBolt <= 0) {
      fx.bolt = { born: t, seed: Math.floor(Math.random() * 1e6), x: 760 + Math.random() * 320 };
      fx.flash = 0.7 + 0.4 * intensity;
      fx.nextBolt = (9000 - 4000 * intensity) * (0.6 + Math.random() * 0.8);
    }
    if (fx.bolt && t - fx.bolt.born < 380) {
      const a = 1 - (t - fx.bolt.born) / 380;
      const path = boltPath(fx.bolt.x, top + 20, fx.bolt.x + 60, HORIZON - 30, 46, fx.bolt.seed, 5);
      strokeBolt(c, path, a, 2.5, "#f2e6ff", "#a77bff");
    }
  }
  c.restore();
  // Distant headlands and sea stacks standing on the horizon.
  const far = cachedLayer("strait-far", 1000, 130, (g2, cw, ch) => {
    g2.fillStyle = "#1b2838";
    g2.beginPath();
    g2.moveTo(0, ch);
    const pts = [[0, 0.95], [60, 0.8], [120, 0.86], [180, 0.7], [260, 0.78], [300, 0.92], [560, 0.94], [600, 0.6], [640, 0.52], [700, 0.66], [760, 0.6], [800, 0.75], [860, 0.42], [920, 0.3], [1000, 0.2]];
    for (const [x, y] of pts) g2.lineTo(x, y * ch);
    g2.lineTo(cw, ch);
    g2.closePath();
    g2.fill();
    g2.fillStyle = "rgba(120,150,170,0.12)";
    g2.fillRect(0, ch - 6, cw, 6);
  });
  c.globalAlpha = 0.9;
  c.drawImage(far, 420, HORIZON - 124, 1000, 130);
  c.globalAlpha = 1;
  // Mist where sea meets sky, softening the join.
  const mist = c.createLinearGradient(0, HORIZON - 18, 0, HORIZON + 36);
  mist.addColorStop(0, "rgba(43,62,82,0)");
  mist.addColorStop(0.4, "rgba(43,62,82,0.55)");
  mist.addColorStop(1, "rgba(43,62,82,0)");
  c.fillStyle = mist;
  c.fillRect(left, HORIZON - 18, right - left, 54);
  c.restore();
}

// --- The current, made visible: foam flecks and wreckage -------------------------------------------------

function drawFlecks(f: SceneFrame, fx: StraitFx, s: StraitState, step: number, left: number, right: number, bottom: number) {
  if (f.fx <= 0) return;
  const { c } = f;
  const eye = eyeWorld();
  const dt = f.still ? 0 : step;
  c.save();
  c.fillStyle = "#dff6f2";
  for (let i = 0; i < fx.flecks.length; i++) {
    const p = fx.flecks[i];
    const flow = flowAt(p.x, p.z, Math.max(0.4, s.strength));
    p.x += flow.x * dt;
    p.z += flow.z * dt;
    p.age += dt;
    const d = Math.hypot(p.x - eye.x, p.z - eye.z);
    const st = toStage(p.x, p.z);
    if (d < 34 || p.age > p.life || p.z < 420 || st.x < left - 40 || st.x > right + 40 || st.y > bottom + 20) {
      fx.flecks[i] = spawnFleck(i);
      continue;
    }
    if (st.x > cragEdge(st.y) - 10) continue;
    const depth = depthScale(st.y);
    const life = Math.min(1, p.age / 0.6, (p.life - p.age) / 0.8);
    // Drawn out along the current: fast water near the eye streaks them.
    const speed = Math.hypot(flow.x, flow.z);
    const ahead = toStage(p.x + (flow.x / Math.max(1, speed)) * 8, p.z + (flow.z / Math.max(1, speed)) * 8);
    const angle = Math.atan2(ahead.y - st.y, ahead.x - st.x);
    const len = (2.5 + Math.min(14, speed * 0.05)) * depth * p.size;
    c.globalAlpha = life * Math.min(0.85, 0.25 + depth * 0.5) * (d < 120 ? d / 120 : 1);
    c.beginPath();
    c.ellipse(st.x, st.y, len, 1.2 * depth * p.size + 0.4, angle, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function drawDebris(f: SceneFrame, fx: StraitFx, s: StraitState, step: number, shipY: number, front: boolean) {
  const { c } = f;
  const eye = eyeWorld();
  const dt = f.still ? 0 : step;
  for (const d of fx.debris) {
    if (dt > 0 && !front) {
      // Round the eye with the swirl, in with the current; near the centre it is pulled under.
      const x = eye.x + Math.cos(d.a) * d.r, z = eye.z + Math.sin(d.a) * d.r * 0.9;
      const flow = flowAt(x, z, Math.max(0.5, s.strength));
      const radial = (flow.x * Math.cos(d.a) + flow.z * Math.sin(d.a)) * 0.55;
      const tangential = -flow.x * Math.sin(d.a) + flow.z * Math.cos(d.a);
      d.r += radial * dt;
      d.a += (tangential / Math.max(40, d.r)) * dt;
      d.angle += d.spin * dt + (tangential / Math.max(60, d.r)) * dt * 0.6;
      if (d.r < 70) d.sink = Math.min(1, d.sink + dt * 0.9);
      if (d.sink >= 1) {
        d.r = 420 + Math.random() * 300;
        d.a = Math.random() * Math.PI * 2;
        d.sink = 0;
        d.kind = Math.floor(Math.random() * DEBRIS_KINDS);
      }
    }
    const x = eye.x + Math.cos(d.a) * d.r, z = eye.z + Math.sin(d.a) * d.r * 0.9;
    if (z < 380) continue;
    const st = toStage(x, z);
    if (st.y > shipY !== front) continue;
    const img = debrisSprite(d.kind);
    const depth = depthScale(st.y) * d.size * (1 - 0.8 * d.sink);
    c.save();
    c.globalAlpha = 1 - d.sink * 0.9;
    // A dark wet patch on the water around it, then the piece, flattened by the view.
    c.fillStyle = "rgba(2,14,20,0.35)";
    c.beginPath();
    c.ellipse(st.x, st.y + 2 * depth, img.width * 0.6 * depth, img.height * 0.35 * depth, 0, 0, Math.PI * 2);
    c.fill();
    c.translate(st.x, st.y);
    c.scale(1, 0.42);
    c.rotate(d.angle);
    c.drawImage(img, (-img.width / 2) * depth, (-img.height / 2) * depth, img.width * depth, img.height * depth);
    c.restore();
    // Foam where the water breaks around it.
    c.strokeStyle = "rgba(220,250,248,0.5)";
    c.lineWidth = 1.5 * depth;
    c.beginPath();
    c.ellipse(st.x, st.y + 1, img.width * 0.55 * depth, img.height * 0.22 * depth, 0, 0.2, Math.PI - 0.2);
    c.stroke();
  }
}

// --- The crag ----------------------------------------------------------------------------------------

/** Without WebGL: the crag as painted blocks. */
function drawCliff(c: CanvasRenderingContext2D, right: number, bottom: number) {
  c.drawImage(cragLayer(), 1000, 0, 1700, 960);
  if (bottom > 958) {
    const foot = c.createLinearGradient(0, 958, 0, bottom);
    foot.addColorStop(0, "#151b24");
    foot.addColorStop(1, "#0b0f15");
    c.fillStyle = foot;
    c.fillRect(cragEdge(958) + 20, 956, Math.max(10, right - cragEdge(958)), bottom - 956);
  }
}

// --- Heads ------------------------------------------------------------------------------------------------

/** Where a head is now: breathing at rest, coiling back as it gathers a strike, lunging, recovering, or reeling from a parry. */
function headPose(s: StraitState, fx: StraitFx, i: number, now: number, t: number, move: number, lanes: V[]): Pose {
  const head = HEADS[i];
  const breath = Math.sin(t / 1300 + i * 1.7);
  let dx = move * Math.cos(t / 1700 + i * 1.1) * 4, dy = move * (breath * 4 + Math.sin(t / 830 + i) * 1.5), rot = move * Math.sin(t / 2100 + i) * 0.03, scale = 1, charge = 0, rest = 0;
  const mine = s.attacks.filter(a => a.head === i && now >= a.warnAt - 50 && now < a.hitAt + 1600).sort((a, b) => a.warnAt - b.warnAt)[0];
  if (mine) {
    const target = lanes[mine.lane];
    const toward = { x: target.x - head.mouth.x, y: target.y - head.mouth.y };
    const tl = Math.hypot(toward.x, toward.y) || 1;
    if (now < mine.launchAt) {
      // Anticipation: the head draws back and up, coiling the neck, its jaws lit.
      const k = clamp01((now - mine.warnAt) / (mine.launchAt - mine.warnAt));
      const e = easeInOut(k);
      charge = k;
      dx += 30 * e;
      dy -= 16 * e;
      rot -= 0.12 * e;
      scale = 1 + 0.04 * e;
      // A tremor as it holds at full draw.
      if (k > 0.75) dx += Math.sin(t / 22) * 2 * (k - 0.75) * 4 * move;
    } else if (now < mine.hitAt + 250) {
      const k = (now - mine.launchAt) / 200;
      const lunge = k < 1 ? ease(k) : Math.max(0, 1 - (k - 1) / 3);
      dx += (toward.x / tl) * 52 * lunge;
      dy += (toward.y / tl) * 52 * lunge;
      rot += 0.12 * lunge;
      scale = 1 + 0.08 * lunge;
      charge = Math.max(0, 1 - k * 1.5);
    } else {
      // Recovering: the head sinks and pants before it can strike again.
      const k = clamp01((now - mine.hitAt - 250) / 1350);
      rest = Math.sin(k * Math.PI);
      dy += 14 * rest;
      dx += 8 * rest;
      rot += 0.06 * rest;
    }
  }
  const fl = fx.flinch[i];
  if (fl > 0) {
    dx += 38 * fl;
    dy -= 18 * fl;
    rot -= 0.32 * fl * (0.5 + 0.5 * Math.sin(fl * 9));
  }
  const place = (p: V): V => {
    const x = p.x - head.socket.x, y = p.y - head.socket.y, ca = Math.cos(rot), sa = Math.sin(rot);
    return { x: head.socket.x + (x * ca - y * sa) * scale + dx, y: head.socket.y + (x * sa + y * ca) * scale + dy };
  };
  return { dx, dy, rot, scale, charge, rest, mouth: place(head.mouth), socket: { x: head.socket.x + dx, y: head.socket.y + dy }, eye: place(head.eye) };
}

type Pt = { x: number; y: number };
const bez = (p: Pt[], u: number): Pt => {
  const a = 1 - u;
  return {
    x: a * a * a * p[0].x + 3 * a * a * u * p[1].x + 3 * a * u * u * p[2].x + u * u * u * p[3].x,
    y: a * a * a * p[0].y + 3 * a * a * u * p[1].y + 3 * a * u * u * p[2].y + u * u * u * p[3].y,
  };
};

/**
 * A neck: the skin strip laid slice by slice along the curve from the rock to
 * the head, so its scales and belly plates follow the bend; then what runs
 * along its spine, and its shadow on the crag beneath.
 */
function drawNeck(c: CanvasRenderingContext2D, i: number, p: Pt[], w0: number, w1: number, breathe: number, glow: number, T: number) {
  const style = NECK_STYLES[i];
  const skin = neckSkin(i);
  const N = 48;
  const pts: { q: Pt; len: number }[] = [];
  let len = 0;
  for (let k = 0; k <= N; k++) {
    const q = bez(p, k / N);
    if (k) len += Math.hypot(q.x - pts[k - 1].q.x, q.y - pts[k - 1].q.y);
    pts.push({ q, len });
  }
  const width = (u: number) => lerp(w0, w1, u) * (1 + 0.035 * breathe * Math.sin(u * 3 + T * 2));
  // The neck's shadow falls down and right across the rock.
  c.save();
  c.strokeStyle = "rgba(3,5,10,0.4)";
  c.lineCap = "round";
  c.lineWidth = (w0 + w1) * 0.45;
  c.beginPath();
  pts.forEach(({ q }, k) => (k ? c.lineTo(q.x + 16, q.y + 20) : c.moveTo(q.x + 16, q.y + 20)));
  c.stroke();
  c.restore();
  const base = c.getTransform();
  for (let k = 0; k < N; k++) {
    const a = pts[k].q, b = pts[k + 1].q;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    const wd = width((k + 0.5) / N);
    // The skin is read as far along the strip as the slice runs along the neck, so it never steps.
    const tex = (pts[k].len * 0.9) % 250;
    const span = Math.max(0.5, Math.min(255.5 - tex, seg * 0.9));
    c.setTransform(base);
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
    c.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    c.drawImage(skin, tex, 0, span, 64, -seg / 2 - 0.7, -wd / 2, seg + 1.4, wd);
  }
  c.setTransform(base);
  // An inked edge on both sides, and the cold light catching the outer one.
  c.save();
  c.lineJoin = "round";
  c.lineCap = "round";
  for (const side of [-1, 1]) {
    c.beginPath();
    for (let k = 0; k <= N; k++) {
      const a = pts[Math.max(0, k - 1)].q, b = pts[Math.min(N, k + 1)].q;
      const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const half = (width(k / N) / 2) * side;
      const x = pts[k].q.x - ((b.y - a.y) / tl) * half, y = pts[k].q.y + ((b.x - a.x) / tl) * half;
      if (k) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.strokeStyle = "rgba(8,6,22,0.85)";
    c.lineWidth = 2.4;
    c.stroke();
    if (side === 1) {
      c.strokeStyle = `rgba(${style.lit.join(",")},0.5)`;
      c.lineWidth = 1.3;
      c.translate(-1.5, -1.5);
      c.stroke();
      c.translate(1.5, 1.5);
    }
  }
  c.restore();
  // The spine: the outer side of the curve.
  const spine = (k: number, out: number) => {
    const a = pts[Math.max(0, k - 1)].q, b = pts[Math.min(N, k + 1)].q;
    const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const n = { x: -(b.y - a.y) / tl, y: (b.x - a.x) / tl };
    const wd = width(k / N) / 2;
    return { x: pts[k].q.x + n.x * (wd + out), y: pts[k].q.y + n.y * (wd + out), n, tdir: { x: (b.x - a.x) / tl, y: (b.y - a.y) / tl } };
  };
  c.save();
  c.lineJoin = "round";
  for (let k = 8; k < N - 3; k += style.crest === "fins" ? 5 : style.crest === "frill" ? 3 : 4) {
    const u = k / N;
    const at = spine(k, -3);
    const size = style.crest === "fins" ? 20 + 10 * Math.sin(u * Math.PI) : style.crest === "frill" ? 11 + 5 * Math.sin(u * Math.PI) : 7;
    c.fillStyle = style.crestColor;
    c.strokeStyle = "rgba(10,8,26,0.7)";
    c.lineWidth = 1.2;
    if (style.crest === "scutes" || style.crest === "bones") {
      c.beginPath();
      c.ellipse(at.x + at.n.x * 2, at.y + at.n.y * 2, style.crest === "bones" ? 5 : 4, style.crest === "bones" ? 3.5 : 2.4, Math.atan2(at.tdir.y, at.tdir.x), 0, Math.PI * 2);
      c.fill();
      c.stroke();
      continue;
    }
    if (style.crest === "spots") continue;
    const tipX = at.x + at.n.x * size - at.tdir.x * size * 0.55, tipY = at.y + at.n.y * size - at.tdir.y * size * 0.55;
    c.beginPath();
    c.moveTo(at.x + at.tdir.x * size * 0.45, at.y + at.tdir.y * size * 0.45);
    c.quadraticCurveTo(tipX + at.tdir.x * size * 0.3, tipY + at.tdir.y * size * 0.3, tipX, tipY);
    c.lineTo(at.x - at.tdir.x * size * 0.5, at.y - at.tdir.y * size * 0.5);
    c.closePath();
    c.globalAlpha = style.crest === "frill" ? 0.8 : 0.95;
    c.fill();
    c.stroke();
    c.globalAlpha = 1;
  }
  c.restore();
  // Gathering a strike, the spine kindles violet from the rock to the jaws.
  if (glow > 0) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    for (const [lw, al] of [[10, 0.18], [3, 0.6]] as const) {
      c.strokeStyle = `rgba(185,110,255,${al * glow})`;
      c.lineWidth = lw;
      c.beginPath();
      for (let k = 3; k <= N; k++) {
        const sp = spine(k, -6);
        if (k === 2) c.moveTo(sp.x, sp.y);
        else c.lineTo(sp.x, sp.y);
      }
      c.stroke();
    }
    c.restore();
  }
}

function drawHead(f: SceneFrame, s: StraitState, fx: StraitFx, i: number, pose: Pose, T: number) {
  const { c } = f;
  const head = HEADS[i];
  const style = NECK_STYLES[i];
  // The cave mouth the neck leaves the crag by.
  const crevice = c.createRadialGradient(head.base.x, head.base.y + 10, 4, head.base.x, head.base.y + 10, head.wBase);
  crevice.addColorStop(0, "rgba(2,3,6,0.95)");
  crevice.addColorStop(1, "rgba(2,3,6,0)");
  c.fillStyle = crevice;
  c.beginPath();
  c.ellipse(head.base.x, head.base.y + 10, head.wBase * 1.05, head.wBase * 0.65, 0, 0, Math.PI * 2);
  c.fill();
  const breathe = f.still ? 0 : 1;
  const coil = pose.charge;
  // Coiling: the neck's curve tightens back toward the rock as the head draws back.
  const p: Pt[] = [
    { x: head.base.x, y: head.base.y + 34 },
    { x: head.rise.x + pose.dx * 0.25 + 10 * coil, y: head.rise.y + pose.dy * 0.4 + 6 * coil },
    { x: head.back.x + pose.dx * 0.75 + 14 * coil, y: head.back.y + pose.dy * 0.8 - 10 * coil },
    pose.socket,
  ];
  drawNeck(c, i, p, head.wBase, head.wSocket * pose.scale, breathe, pose.charge, T);
  // The neck comes out of the dark of its cave.
  const cave = c.createRadialGradient(head.base.x, head.base.y + 30, head.wBase * 0.2, head.base.x, head.base.y + 30, head.wBase * 1.2);
  cave.addColorStop(0, "rgba(2,3,6,0.92)");
  cave.addColorStop(0.55, "rgba(2,3,6,0.55)");
  cave.addColorStop(1, "rgba(2,3,6,0)");
  c.fillStyle = cave;
  c.beginPath();
  c.ellipse(head.base.x, head.base.y + 30, head.wBase * 1.2, head.wBase * 0.85, 0, 0, Math.PI * 2);
  c.fill();
  const img = sprite(head.id);
  const [x0, y0, x1, y1] = head.box;
  // A warned head is lit: a violet rim around it, so you know which one will strike.
  if (img && pose.charge > 0 && f.fx > 0) {
    const rim = aura(img, head.id, "#b46bff", 10);
    c.save();
    c.translate(head.socket.x + pose.dx, head.socket.y + pose.dy);
    c.rotate(pose.rot);
    c.scale(pose.scale, pose.scale);
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.35 + 0.55 * pose.charge;
    c.drawImage(rim, x0 - head.socket.x - 20, y0 - head.socket.y - 20, x1 - x0 + 40, y1 - y0 + 40);
    c.restore();
  }
  c.save();
  c.translate(head.socket.x + pose.dx, head.socket.y + pose.dy);
  c.rotate(pose.rot);
  c.scale(pose.scale, pose.scale);
  if (img) c.drawImage(img, x0 - head.socket.x, y0 - head.socket.y, x1 - x0, y1 - y0);
  c.restore();
  // The eye: a slow pulse at rest, dim while recovering, blazing as it gathers a strike.
  if (f.fx > 0) {
    const idle = f.still ? 0.5 : 0.5 + 0.5 * Math.sin(T * 1.7 + i * 1.3);
    const lit = Math.max(0.15 + 0.2 * idle - 0.15 * pose.rest, pose.charge);
    c.globalCompositeOperation = "lighter";
    glowDot(c, pose.eye.x, pose.eye.y, 10 + 14 * lit, style.eye, 0.35 + 0.6 * lit);
    c.globalCompositeOperation = "source-over";
  }
  // The jaws light before the strike, and violet motes are drawn into them.
  if (pose.charge > 0) {
    const k = pose.charge;
    c.globalCompositeOperation = "lighter";
    glowDot(c, pose.mouth.x - 8, pose.mouth.y, 60 + 40 * k, "#9b4dff", 0.3 * k);
    glowDot(c, pose.mouth.x, pose.mouth.y, 16 + 30 * k, "#c77dff", 0.5 + 0.5 * k);
    glowDot(c, pose.mouth.x, pose.mouth.y, 7 + 10 * k, "#ffffff", 0.55 * k);
    c.globalCompositeOperation = "source-over";
    if (!f.still && Math.random() < 0.5 * f.fx * k) {
      const a = Math.random() * Math.PI * 2, r = 50 + Math.random() * 40;
      fx.particles.emit({ kind: "glow", x: pose.mouth.x + Math.cos(a) * r, y: pose.mouth.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 2.4, vy: -Math.sin(a) * r * 2.4, life: 0.4, size: 5, color: "#c77dff" });
    }
  }
  // Recovering: breath steaming from the jaws.
  if (pose.rest > 0.2 && !f.still && Math.random() < 0.12 * f.fx) {
    fx.particles.emit({ kind: "smoke", x: pose.mouth.x, y: pose.mouth.y, vx: -20 - Math.random() * 20, vy: -18, life: 1.1, size: 8, grow: 18, color: "#6a5a8a" });
  }
  void s;
}

// --- Lanes, warnings, bolts -------------------------------------------------------------------------------

const joinX = (y: number) => cragEdge(y) + 22;

function boltAt(a: Attack, start: V, impactX: number, laneY: number, u: number): V {
  const join: V = { x: joinX(laneY), y: laneY };
  const ctrl: V = { x: start.x - 50, y: laneY };
  const l1 = Math.hypot(join.x - start.x, join.y - start.y) * 1.08, l2 = Math.max(1, join.x - impactX);
  const d = u * (l1 + l2);
  if (d <= l1) {
    const q = d / l1, m = 1 - q;
    return { x: m * m * start.x + 2 * m * q * ctrl.x + q * q * join.x, y: m * m * start.y + 2 * m * q * ctrl.y + q * q * join.y };
  }
  void a;
  return { x: join.x - (d - l1), y: laneY };
}

function drawLanes(f: SceneFrame, s: StraitState, now: number, impactX: number, lanes: V[], pose: Pose[], perfectMs: number) {
  const { c, t } = f;
  // The three lanes, faint, from the bow to the foot of the crag.
  c.save();
  c.lineWidth = 1.6;
  c.strokeStyle = "rgba(220,240,255,0.1)";
  c.beginPath();
  for (let lane = 0; lane < 3; lane++) {
    c.moveTo(impactX + 30, lanes[lane].y);
    c.lineTo(joinX(lanes[lane].y), lanes[lane].y);
  }
  c.stroke();
  c.setLineDash([16, 14]);
  // A warned lane burns violet, its dashes running toward the ship.
  const warned = s.attacks.filter(a => !a.result && now >= a.warnAt);
  for (const a of warned) {
    const k = clamp01((now - a.warnAt) / (a.hitAt - a.warnAt));
    const y = lanes[a.lane].y;
    c.lineDashOffset = f.still ? 0 : (t / 12) % 30;
    c.globalCompositeOperation = "lighter";
    for (const [width, alpha] of [[14, 0.16], [5, 0.45], [2.5, 1]] as const) {
      c.strokeStyle = `rgba(190,110,255,${alpha * (0.5 + 0.5 * k)})`;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(impactX + 30, y);
      c.lineTo(joinX(y), y);
      c.stroke();
    }
    // The path from the warned head's jaws down to its lane.
    const m = pose[a.head].mouth;
    c.setLineDash([6, 10]);
    c.strokeStyle = `rgba(200,140,255,${0.35 + 0.4 * k})`;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(m.x, m.y);
    c.quadraticCurveTo(m.x - 50, y, joinX(y), y);
    c.stroke();
    c.setLineDash([16, 14]);
    c.globalCompositeOperation = "source-over";
  }
  c.restore();
  // At the ship's end of each warned lane: where to block, and a ring closing on the moment of impact.
  for (const a of warned) {
    const k = clamp01((now - a.warnAt) / (a.hitAt - a.warnAt));
    const left = a.hitAt - now;
    const y = lanes[a.lane].y;
    const x = impactX - 18;
    const window = left <= perfectMs && left > 0;
    c.save();
    c.globalCompositeOperation = "lighter";
    glowDot(c, x, y, 56, "#a855f7", 0.18 + 0.25 * k);
    if (window) glowDot(c, x, y, 70, "#ffcf5a", 0.35);
    c.globalCompositeOperation = "source-over";
    c.setLineDash([6, 6]);
    c.strokeStyle = "rgba(230,200,255,0.4)";
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(x, y, 40, 72, 0, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = window ? "rgba(255,236,160,1)" : `rgba(255,214,120,${0.55 + 0.45 * k})`;
    c.lineWidth = window ? 5 : 3;
    c.beginPath();
    c.ellipse(x, y, 44, 78, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
    c.stroke();
    c.font = '700 17px "Cinzel Variable", "Cinzel", serif';
    c.textAlign = "center";
    c.lineWidth = 4;
    c.strokeStyle = "rgba(8,4,18,0.8)";
    const label = window ? "Now!" : LANE_NAMES[a.lane].toUpperCase();
    c.strokeText(label, x, y - 90);
    c.fillStyle = window ? "#ffe9a8" : "#e7d2ff";
    c.fillText(label, x, y - 90);
    c.restore();
  }
}

function drawBolts(f: SceneFrame, s: StraitState, fx: StraitFx, now: number, impactX: number, lanes: V[], pose: Pose[]) {
  const { c } = f;
  for (const a of s.attacks) {
    if (now < a.launchAt) continue;
    if (!fx.launched.has(a.id)) fx.launched.set(a.id, { ...pose[a.head].mouth });
    const start = fx.launched.get(a.id)!;
    const laneY = lanes[a.lane].y;
    const u = (now - a.launchAt) / (a.hitAt - a.launchAt);
    if (a.result && a.result !== "hit" && u > 1) continue;
    if (a.result === "hit" && u > 1.25) continue;
    if (!a.result && u > 1.05) continue;
    const head = boltAt(a, start, impactX, laneY, Math.min(1, u));
    const pos = u > 1 ? { x: impactX - (u - 1) * 300, y: laneY + (u - 1) * 120 } : head;
    c.save();
    c.globalCompositeOperation = "lighter";
    for (let j = 10; j >= 1; j--) {
      const q = boltAt(a, start, impactX, laneY, Math.max(0, Math.min(1, u) - j * 0.022));
      glowDot(c, q.x, q.y, 24 - j * 1.5, "#8b3dff", 0.3 * (1 - j / 11));
    }
    glowDot(c, pos.x, pos.y, 50, "#a855f7", 0.85);
    glowDot(c, pos.x, pos.y, 20, "#e9d5ff", 1);
    glowDot(c, pos.x, pos.y, 9, "#ffffff", 1);
    c.restore();
    if (!f.still && Math.random() < 0.6 * f.fx) fx.particles.emit({ kind: "spark", x: pos.x, y: pos.y, vx: 60 + Math.random() * 80, vy: (Math.random() - 0.5) * 80, life: 0.35, size: 4, color: "#c084fc", drag: 2 });
  }
  for (const id of fx.launched.keys()) if (!s.attacks.some(a => a.id === id)) fx.launched.delete(id);
}

// --- The ship -----------------------------------------------------------------------------------------------

/** The hull, rigging, sail and pennant, in the ship's own (reference) coordinates. */
function drawShip(f: SceneFrame, fx: StraitFx, s: StraitState, T: number, move: number, through: number) {
  const { c } = f;
  const hull = sprite("ship-hull"), sail = sprite("ship-sail"), pennant = sprite("ship-pennant");
  c.strokeStyle = "rgba(58,38,22,0.85)";
  c.lineWidth = 2.4;
  for (const end of [{ x: 120, y: 488 }, { x: 640, y: 548 }, { x: 214, y: 600 }]) {
    c.beginPath();
    c.moveTo(MASTHEAD.x, MASTHEAD.y + 12);
    c.quadraticCurveTo((MASTHEAD.x + end.x) / 2, (MASTHEAD.y + end.y) / 2 + 14, end.x, end.y);
    c.stroke();
  }
  if (hull) c.drawImage(hull, 22, 264, 661, 580);
  // The Wayglass rose on the bow: a brass roundel on dark oak, seen along the hull.
  c.save();
  c.translate(BOW_ROSE.x, BOW_ROSE.y);
  c.rotate(BOW_ROSE.tilt);
  c.scale(1, BOW_ROSE.squash);
  c.fillStyle = "#2c160c";
  c.beginPath();
  c.arc(0, 0, BOW_ROSE.r + 8, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#c9913e";
  c.lineWidth = 7;
  c.beginPath();
  c.arc(0, 0, BOW_ROSE.r + 3, 0, Math.PI * 2);
  c.stroke();
  paintCompassRose(c, 0, 0, BOW_ROSE.r - 6, "#e8bf62", true);
  c.restore();
  // Kael's feet press shadows into the deck; his body throws a soft one down and to the right.
  c.save();
  c.globalCompositeOperation = "multiply";
  const cast = c.createRadialGradient(512, 650, 4, 512, 650, 70);
  cast.addColorStop(0, "rgba(40,24,12,0.4)");
  cast.addColorStop(1, "rgba(40,24,12,0)");
  c.fillStyle = cast;
  c.beginPath();
  c.ellipse(512, 652, 74, 15, -0.2, 0, Math.PI * 2);
  c.fill();
  for (const foot of FEET) {
    const g = c.createRadialGradient(foot.x, foot.y + 2, 1, foot.x, foot.y + 2, 22);
    g.addColorStop(0, "rgba(30,16,6,0.55)");
    g.addColorStop(1, "rgba(30,16,6,0)");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(foot.x, foot.y + 2, 24, 7, -0.15, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  // The sail fills in the gale and with the ship's own speed; folds shade where the cloth turns away.
  if (sail) {
    if (!fx.sail) fx.sail = document.createElement("canvas");
    const off = fx.sail;
    if (off.width !== sail.width + 24) {
      off.width = sail.width + 24;
      off.height = sail.height;
    }
    const g = off.getContext("2d")!;
    g.clearRect(0, 0, off.width, off.height);
    const strips = f.quality === "lite" ? 12 : 24;
    const sw = sail.width / strips;
    const wind = 1 + 0.5 * clamp01(Math.abs(through) / 5) + fx.surge * 0.8;
    const belly = move * (Math.sin(T * 0.9) * 0.5 + 0.5);
    const offsets: number[] = [];
    for (let i = 0; i < strips; i++) {
      const u = i / (strips - 1);
      const free = u < 0.75 ? 1 : 1 - (u - 0.75) * 3.2;
      const wave = move * Math.sin(T * 3.1 * wind - u * 5) * 3.4 * wind * (0.25 + 0.75 * u) * free;
      const swell = (6 + 5 * belly) * Math.sin(u * Math.PI) * wind;
      offsets.push(wave + swell * 0.6);
      g.drawImage(sail, i * sw, 0, sw + 0.6, sail.height, 12 + i * sw + swell * 0.15, wave, sw + 0.8, sail.height);
    }
    g.globalCompositeOperation = "source-atop";
    for (let i = 0; i < strips; i++) {
      const slope = (offsets[Math.min(strips - 1, i + 1)] - offsets[Math.max(0, i - 1)]) / 2;
      g.fillStyle = slope > 0 ? `rgba(20,12,4,${Math.min(0.32, slope * 0.09)})` : `rgba(255,248,230,${Math.min(0.18, -slope * 0.05)})`;
      g.fillRect(12 + i * sw, 0, sw + 0.8, off.height);
    }
    g.globalCompositeOperation = "source-over";
    c.drawImage(off, 239 - 12, 317, off.width, sail.height);
  }
  // The pennant streams back in the wind the ship makes, rippling to its tip.
  if (pennant) {
    const strips = 14, pw = 138 / strips;
    const speed = 1 + clamp01(Math.abs(through) / 5);
    for (let i = 0; i < strips; i++) {
      const u = 1 - i / (strips - 1);
      const wave = move * (Math.sin(T * 8 * speed + u * 7) * 5 + Math.sin(T * 13 + u * 11) * 1.5) * u;
      c.drawImage(pennant, i * (pennant.width / strips), 0, pennant.width / strips + 0.6, pennant.height, 186 + i * pw, 294 + wave, pw + 0.8, 58 * (1 - 0.12 * u * Math.abs(Math.sin(T * 5 + u * 3)) * move));
    }
  }
  // Kael at the rail, in the storm's light.
  const kael = sprite("odysseus-stand");
  if (kael) {
    const lit = filtered(kael, "kael-strait", "brightness(0.8) saturate(0.88) contrast(1.05)");
    const kw = (kael.width / kael.height) * KAEL.height;
    c.drawImage(lit, KAEL.x - KAEL.ax * kw, KAEL.y - KAEL.height, kw, KAEL.height);
  }
  // A struck hull flashes.
  if (fx.hullFlash > 0) {
    c.globalCompositeOperation = "lighter";
    glowDot(c, 460, 700, 220, "#ff3b2f", 0.5 * fx.hullFlash);
    c.globalCompositeOperation = "source-over";
  }
  void s;
}

/**
 * Where the hull meets the sea: the near water rises over the hull's foot,
 * following the swell along the hull, so the ship sits in the water and its
 * freeboard changes as it heaves; foam breaks along the line and piles up at
 * the bow when the ship drives forward.
 */
function drawWaterline(f: SceneFrame, anchorFlat: V, scale: number, tilt: number, heave: number, hs: number, hb: number, T: number, through: number) {
  const { c } = f;
  const pts = WATERLINE.map((p, i) => {
    const u = i / (WATERLINE.length - 1);
    const flat = shipPoint(p, anchorFlat, scale, 0);
    // The water's own height along the hull, and how far the hull sits relative to it.
    const water = lerp(hs, hb, u);
    const hullAt = shipPoint(p, { x: anchorFlat.x, y: anchorFlat.y - heave }, scale, tilt);
    return { x: hullAt.x, y: Math.max(hullAt.y - 6 * scale, flat.y - water) };
  });
  const depth = (12 * scale) / 0.62;
  c.save();
  // A band of sea over the hull's foot, solid at the surface and gone a few pixels down.
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const g = c.createLinearGradient(0, Math.min(a.y, b.y), 0, Math.max(a.y, b.y) + depth);
    g.addColorStop(0, "rgba(7,36,48,0.9)");
    g.addColorStop(0.55, "rgba(7,36,48,0.55)");
    g.addColorStop(1, "rgba(7,36,48,0)");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(a.x - 0.5, a.y);
    c.lineTo(b.x + 0.5, b.y);
    c.lineTo(b.x + 0.5, b.y + depth);
    c.lineTo(a.x - 0.5, a.y + depth);
    c.closePath();
    c.fill();
  }
  // Foam along the line, churning harder with speed.
  const speed = clamp01(through / 5);
  c.lineCap = "round";
  // Foam breaking along the line in uneven clots that stream aft as the ship drives.
  const run = f.still ? 0 : T * (18 + 60 * speed);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let x = 0; x < len; x += 7) {
      const u = (x + ((run * 7) % 7)) / len;
      if (u > 1) continue;
      const k = i * 31 + Math.floor((x + run * 7) / 7);
      const sz = (1.5 + 2.6 * hash(k * 1.7)) * (0.8 + 0.6 * speed) * (scale / 0.62);
      c.fillStyle = `rgba(232,252,250,${0.35 + 0.5 * hash(k * 2.9)})`;
      c.beginPath();
      c.ellipse(lerp(a.x, b.x, u), lerp(a.y, b.y, u) + 1 + hash(k * 4.3) * 2, sz * 1.8, sz * 0.7, -0.24, 0, Math.PI * 2);
      c.fill();
    }
  }
  // The bow wave.
  const b = pts[pts.length - 1];
  if (speed > 0.05) {
    c.fillStyle = `rgba(230,250,250,${0.35 + 0.5 * speed})`;
    for (let k = 0; k < 5; k++) {
      const a = (f.still ? 0 : T * 9) + k * 1.3;
      c.beginPath();
      c.ellipse(b.x - 6 + Math.cos(a) * 6, b.y + 2 + Math.sin(a) * 2, (6 + 10 * speed) * scale / 0.62, 3 * scale / 0.62, -0.25, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

/** Charybdis closing on the stern: arcs of foam wheeling round her eye and over the hull's foot. */
function drawMaw(f: SceneFrame, stern: V, grip: number, T: number, strength: number) {
  const { c } = f;
  const r = Math.max(40, Math.hypot(stern.x - EYE.x, (stern.y - EYE.y) / 0.36));
  const spin = f.still ? 0 : T * (1.2 + strength);
  c.save();
  c.translate(EYE.x, EYE.y);
  c.scale(1, 0.36);
  c.lineCap = "round";
  for (let k = 0; k < 7; k++) {
    const rr = r * (0.55 + k * 0.12);
    const a0 = -spin * (1.4 - k * 0.1) + k * 1.7;
    c.strokeStyle = `rgba(220,250,248,${(0.55 - k * 0.05) * grip})`;
    c.lineWidth = (9 - k * 0.8) * (0.6 + 0.4 * grip);
    c.beginPath();
    c.arc(0, 0, rr, a0, a0 + 0.9 + 0.5 * grip);
    c.stroke();
  }
  c.restore();
}

/** The oars, swung through the engine's stroke. A blade in the water churns it white. */
function drawOars(f: SceneFrame, fx: StraitFx, oars: ReturnType<typeof oarGeometry>[], toShip: (p: V) => V, bladeIn: boolean, scale: number, T: number) {
  const { c } = f;
  const s = scale / 0.62;
  for (const [i, o] of oars.entries()) {
    const port = toShip(PORTS[i]), tip = toShip(o.tip), blade = toShip(o.blade);
    // The oar's shadow on the water while the blade is near it.
    if (fx.oar.lift < 14) {
      c.strokeStyle = "rgba(2,14,20,0.3)";
      c.lineWidth = 7 * s;
      c.beginPath();
      c.moveTo(lerp(port.x, tip.x, 0.6) + 10 * s, lerp(port.y, tip.y, 0.6) + 12 * s);
      c.lineTo(tip.x + 10 * s, tip.y + 12 * s);
      c.stroke();
    }
    c.lineCap = "round";
    c.strokeStyle = "#5e3b1d";
    c.lineWidth = 6.5 * s;
    c.beginPath();
    c.moveTo(port.x, port.y);
    c.lineTo(tip.x, tip.y);
    c.stroke();
    c.strokeStyle = "rgba(226,178,116,0.65)";
    c.lineWidth = 1.8 * s;
    c.beginPath();
    c.moveTo(port.x + 1.5 * s, port.y - 1.5 * s);
    c.lineTo(tip.x + 1.5 * s, tip.y - 1.5 * s);
    c.stroke();
    // The blade: a long flat paddle, half under the surface while it pulls.
    const d = { x: blade.x - tip.x, y: blade.y - tip.y };
    const dl = Math.hypot(d.x, d.y) || 1;
    const n = { x: -d.y / dl, y: d.x / dl };
    const bw = 6.5 * s;
    c.save();
    c.globalAlpha = bladeIn ? 0.5 : 1;
    c.fillStyle = "#7a4d27";
    c.strokeStyle = "#3d2511";
    c.lineWidth = 1.3 * s;
    c.beginPath();
    c.moveTo(tip.x + n.x * 2.5 * s, tip.y + n.y * 2.5 * s);
    c.lineTo(tip.x + d.x * 0.25 + n.x * bw, tip.y + d.y * 0.25 + n.y * bw);
    c.quadraticCurveTo(blade.x + n.x * bw, blade.y + n.y * bw, blade.x + d.x * 0.06, blade.y + d.y * 0.06);
    c.quadraticCurveTo(blade.x - n.x * bw, blade.y - n.y * bw, tip.x + d.x * 0.25 - n.x * bw, tip.y + d.y * 0.25 - n.y * bw);
    c.lineTo(tip.x - n.x * 2.5 * s, tip.y - n.y * 2.5 * s);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
    // Where the loom enters the water: a lip of foam, and white water churned aft as the blade pulls.
    if (bladeIn) {
      const e = { x: tip.x + d.x * 0.15, y: tip.y + d.y * 0.15 };
      c.save();
      c.strokeStyle = "rgba(232,252,250,0.9)";
      c.lineWidth = 2.2 * s;
      c.lineCap = "round";
      c.beginPath();
      c.ellipse(e.x, e.y, 11 * s, 3.6 * s, -0.24, 0.15 * Math.PI, 0.95 * Math.PI);
      c.stroke();
      c.fillStyle = "rgba(225,250,250,0.55)";
      for (let k = 0; k < 4; k++) {
        const a = (f.still ? 0 : T * 9) + k * 1.7 + i;
        c.beginPath();
        c.ellipse(e.x - (8 + k * 7) * s, e.y + (2 + Math.sin(a) * 1.5) * s, (5 - k * 0.8) * s, 1.8 * s, -0.24, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
    c.fillStyle = "#d8a441";
    c.beginPath();
    c.arc(port.x, port.y, 4.5 * s, 0, Math.PI * 2);
    c.fill();
  }
}

/**
 * Kael's ward: his ship's-wheel buckler thrown up into a lane as a brass wheel of light, tethered
 * to his arm. It fades in as he raises it; while he rows he carries only the buckler on his arm.
 */
function drawShield(f: SceneFrame, fx: StraitFx, lanes: V[], hand: V, lowered: V, scale: number) {
  const { c } = f;
  const k = fx.raise;
  const s = scale / 0.62;
  const raisedX = lanes[0].x - fx.recoil * 3 * s;
  const x = lerp(lowered.x, raisedX, k), y = lerp(lowered.y, fx.guardY, k);
  const size = lerp(0.42, 0.7, k) * s, rot = lerp(0.55, 0, k) - fx.recoil * 0.02;
  if (k > 0.2 && f.fx > 0) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.strokeStyle = `rgba(255,210,110,${0.22 * k})`;
    c.lineWidth = 7 * s;
    c.beginPath();
    c.moveTo(hand.x, hand.y);
    c.quadraticCurveTo((hand.x + x) / 2, Math.min(hand.y, y) - 30 * s, x - 22 * s, y);
    c.stroke();
    c.lineWidth = 2 * s;
    c.strokeStyle = `rgba(255,240,190,${0.45 * k})`;
    c.stroke();
    c.restore();
  }
  c.save();
  c.globalAlpha *= clamp01((k - 0.1) / 0.45);
  c.translate(x, y);
  c.rotate(rot);
  c.scale(size, size);
  if (k > 0.5 && f.fx > 0) {
    c.globalCompositeOperation = "lighter";
    glowDot(c, 10, 0, 140, "#ffcf6a", 0.15 + 0.5 * fx.shieldFlash);
    c.globalCompositeOperation = "source-over";
  }
  // The wheel is seen edge-on, as the round shield was: a circle squashed to 46 x 88.
  const wheel = (fn: () => void) => {
    c.save();
    c.scale(46 / 88, 1);
    fn();
    c.restore();
  };
  // Its eight turned handles, past the rim.
  wheel(() => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, ca = Math.cos(a), sa = Math.sin(a);
      c.strokeStyle = "#6e4018";
      c.lineWidth = 11;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(ca * 84, sa * 84);
      c.lineTo(ca * 108, sa * 108);
      c.stroke();
      c.fillStyle = "#c98a3c";
      c.beginPath();
      c.arc(ca * 110, sa * 110, 8, 0, Math.PI * 2);
      c.fill();
    }
  });
  c.fillStyle = "#5a3a12";
  c.beginPath();
  c.ellipse(-8, 0, 48, 90, 0, 0, Math.PI * 2);
  c.fill();
  const rim = c.createLinearGradient(0, -90, 0, 90);
  rim.addColorStop(0, "#ffe7a1");
  rim.addColorStop(0.45, "#d9a33d");
  rim.addColorStop(1, "#8a5a18");
  c.fillStyle = rim;
  c.beginPath();
  c.ellipse(0, 0, 46, 88, 0, 0, Math.PI * 2);
  c.fill();
  const face = c.createRadialGradient(-10, -24, 6, 0, 0, 80);
  face.addColorStop(0, "#a86a2c");
  face.addColorStop(0.6, "#6e4018");
  face.addColorStop(1, "#4a2a10");
  c.fillStyle = face;
  c.beginPath();
  c.ellipse(0, 0, 37, 72, 0, 0, Math.PI * 2);
  c.fill();
  // The spokes, from the boss to the rim, and the brass boss.
  wheel(() => {
    c.strokeStyle = "#3e220c";
    c.lineWidth = 9;
    c.lineCap = "round";
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      c.beginPath();
      c.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
      c.lineTo(Math.cos(a) * 70, Math.sin(a) * 70);
      c.stroke();
    }
    c.strokeStyle = "rgba(255,214,120,0.85)";
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, 0, 50, 0, Math.PI * 2);
    c.stroke();
    const boss = c.createRadialGradient(-6, -6, 2, 0, 0, 22);
    boss.addColorStop(0, "#fff0b8");
    boss.addColorStop(0.5, "#e2a944");
    boss.addColorStop(1, "#8a5a18");
    c.fillStyle = boss;
    c.beginPath();
    c.arc(0, 0, 20, 0, Math.PI * 2);
    c.fill();
  });
  c.strokeStyle = `rgba(255,248,220,${0.35 + 0.65 * fx.shieldFlash})`;
  c.lineWidth = 3;
  c.beginPath();
  c.ellipse(0, 0, 45, 87, 0, -Math.PI * 0.9, -Math.PI * 0.35);
  c.stroke();
  if (fx.shieldFlash > 0) {
    c.fillStyle = `rgba(255,240,200,${0.4 * fx.shieldFlash})`;
    c.beginPath();
    c.ellipse(0, 0, 46, 88, 0, 0, Math.PI * 2);
    c.fill();
    // A ring of gold light spreading from the blow.
    c.globalCompositeOperation = "lighter";
    c.strokeStyle = `rgba(255,214,120,${0.7 * fx.shieldFlash})`;
    c.lineWidth = 4;
    const r = 1 + (1 - fx.shieldFlash) * 0.9;
    c.beginPath();
    c.ellipse(16, 0, 50 * r, 92 * r, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
}

// --- The near sea -----------------------------------------------------------------------------------------

/** Waves breaking past the camera at the bottom of the frame, faster than the sea behind them, running toward Charybdis. */
function drawCrests(f: SceneFrame, left: number, right: number, bottom: number, T: number) {
  if (f.quality === "lite") return;
  const { c } = f;
  const layers = [
    { tile: crestStrip(0), speed: 34, y: bottom - 62, h: 92, alpha: 0.75 },
    { tile: crestStrip(1), speed: 62, y: bottom - 38, h: 70, alpha: 0.92 },
  ];
  for (const [k, l] of layers.entries()) {
    const offset = ((f.still ? 0 : T * l.speed) + k * 377) % l.tile.width;
    const bob = f.still ? 0 : Math.sin(T * 1.3 + k) * 4;
    c.globalAlpha = l.alpha;
    for (let x = left + offset - l.tile.width; x < right; x += l.tile.width) c.drawImage(l.tile, x, l.y + bob, l.tile.width, l.h);
  }
  c.globalAlpha = 1;
}

function drawPops(c: CanvasRenderingContext2D, fx: StraitFx, real: number, still: boolean) {
  for (const p of fx.pops) {
    const k = (real - p.born) / 1000;
    c.save();
    c.globalAlpha = k < 0.1 ? k / 0.1 : 1 - Math.max(0, k - 0.6) / 0.4;
    c.translate(p.at.x, p.at.y - (still ? 0 : k * 30));
    const pop = p.big && !still ? 1 + 0.2 * (1 - Math.min(1, k * 6)) : 1;
    c.scale(pop, pop);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `700 ${p.big ? 34 : 26}px "Cinzel Variable", "Cinzel", serif`;
    c.lineWidth = 6;
    c.strokeStyle = "rgba(10,6,0,0.75)";
    c.strokeText(p.text.toUpperCase(), 0, 0);
    c.shadowColor = p.color;
    c.shadowBlur = 14;
    c.fillStyle = p.color;
    c.fillText(p.text.toUpperCase(), 0, 0);
    c.shadowBlur = 0;
    c.font = `600 ${p.big ? 22 : 19}px "Inter Variable", system-ui, sans-serif`;
    c.strokeText(p.sub, 0, 32);
    c.fillStyle = "#fff4d6";
    c.fillText(p.sub, 0, 32);
    c.restore();
  }
}
