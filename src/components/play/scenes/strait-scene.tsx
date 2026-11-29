"use client";
import { useEffect, useRef } from "react";
import type { Action, Attack, StraitState } from "../../../lib/encounters/mythic";
import { straitTuning } from "../../../lib/encounters/scylla-boss";
import { sprite, useTrialAssets } from "../../../lib/assets/preload";
import type { SpriteId } from "../../../lib/assets/manifest";
import {
  Particles,
  Rain,
  Shake,
  boltPath,
  cachedLayer,
  clamp01,
  glowDot,
  hash,
  lerp,
  strokeBolt,
  useLogicalSize,
  useSceneLoop,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";

/**
 * Scylla & Charybdis: a 2.5D naval boss scene from a fixed three-quarter camera.
 *
 * The world is laid out in the coordinates of the encounter's target reference
 * (1672 x 941), and one camera transform fits it to the screen. Every part is
 * its own layer, animated on its own: a storm sky with lightning; a sea of
 * perspective wave rows that scroll faster as the oars pull; Charybdis, a
 * rotating whirlpool whose foam spirals inward and whose size and speed grow
 * with each phase; a faceted cliff; Scylla's six heads (cut from the
 * reference, each a different beast) on necks grown from the cliff, rearing
 * with a glowing mouth before each strike, lunging, and reeling from a
 * perfect parry; the angled ship rocking on the swell with its sail and
 * pennant rippling and five oars that row; and Odysseus' round shield, raised
 * into the lane he guards and lowered while he rows.
 *
 * The engine (`scylla-boss.ts`) owns every strike and judgement. This view
 * reads its state and extrapolates the clock between engine steps.
 */

type V = { x: number; y: number };

const HORIZON = 228;
const LANE_Y = [392, 522, 648];
const LANE_NAMES = ["High", "Middle", "Low"];
const SHIP_PIVOT: V = { x: 360, y: 690 };
const SHIELD_X = 702;
const HAND: V = { x: 553, y: 557 };
const LOWERED: V = { x: 590, y: 606 };
const LANE_JOIN_X = 1080;
const WHIRL = { x: 238, y: 222, rx: 300, ry: 108 };
const PORTS: V[] = [{ x: 353, y: 706 }, { x: 424, y: 691 }, { x: 472, y: 680 }, { x: 524, y: 669 }, { x: 568, y: 658 }];
const MASTHEAD: V = { x: 331, y: 266 };

type Head = { id: SpriteId; box: [number, number, number, number]; mouth: V; socket: V; base: V; rise: V; back: V; wBase: number; wSocket: number };
/** The six heads at their places on the cliff, with the necks that carry them. Lanes: 0-1 high, 2-3 middle, 4-5 low. */
const HEADS: Head[] = [
  { id: "scylla-0", box: [1169, 73, 1259, 196], mouth: { x: 1212, y: 168 }, socket: { x: 1246, y: 150 }, base: { x: 1356, y: 300 }, rise: { x: 1362, y: 140 }, back: { x: 1306, y: 96 }, wBase: 82, wSocket: 56 },
  { id: "scylla-1", box: [1406, 109, 1495, 244], mouth: { x: 1451, y: 214 }, socket: { x: 1484, y: 178 }, base: { x: 1596, y: 352 }, rise: { x: 1612, y: 190 }, back: { x: 1546, y: 122 }, wBase: 84, wSocket: 58 },
  { id: "scylla-2", box: [1073, 190, 1181, 307], mouth: { x: 1103, y: 283 }, socket: { x: 1168, y: 262 }, base: { x: 1262, y: 388 }, rise: { x: 1272, y: 262 }, back: { x: 1222, y: 230 }, wBase: 80, wSocket: 54 },
  { id: "scylla-3", box: [1200, 271, 1346, 432], mouth: { x: 1248, y: 398 }, socket: { x: 1326, y: 352 }, base: { x: 1470, y: 452 }, rise: { x: 1452, y: 300 }, back: { x: 1390, y: 300 }, wBase: 96, wSocket: 74 },
  { id: "scylla-4", box: [1277, 395, 1378, 501], mouth: { x: 1314, y: 478 }, socket: { x: 1366, y: 446 }, base: { x: 1452, y: 560 }, rise: { x: 1464, y: 462 }, back: { x: 1412, y: 420 }, wBase: 80, wSocket: 52 },
  { id: "scylla-5", box: [1449, 386, 1530, 507], mouth: { x: 1478, y: 487 }, socket: { x: 1518, y: 446 }, base: { x: 1618, y: 560 }, rise: { x: 1630, y: 466 }, back: { x: 1570, y: 420 }, wBase: 82, wSocket: 54 },
];
/** Back to front. */
const HEAD_ORDER = [1, 0, 2, 5, 3, 4];

type Pop = { text: string; sub: string; at: V; born: number; color: string; big: boolean };
type Reflect = { from: V; head: number; born: number };
type Foam = { r: number; a: number; s: number };
type StraitFx = {
  particles: Particles;
  rain: Rain;
  shake: Shake;
  lastJudge: number;
  pops: Pop[];
  reflects: Reflect[];
  flinch: number[];
  lunge: number[];
  shieldFlash: number;
  hullFlash: number;
  hullAt: V;
  jolt: number;
  raise: number;
  guardY: number;
  flash: number;
  nextBolt: number;
  bolt: { born: number; seed: number; x: number } | null;
  foam: Foam[];
  oar: number;
  real: number;
  sync: { clock: number; perf: number };
  launched: Map<number, V>;
  lastPhase: number;
  phaseBanner: number;
};

/** The camera: the reference frame fitted to the screen, cropping the stern side first on narrow screens. */
export function straitCamera(w: number, h: number) {
  const k = Math.min(h / 941, Math.max(w / 1672, Math.min(w / 1180, h / 941)));
  const fits = 1672 * k <= w + 1;
  const cx = fits ? 836 : Math.min(980, Math.max(836, 1672 - w / (2 * k)));
  return { k, ox: w / 2 - cx * k, oy: (h - 941 * k) / 2 };
}

export function StraitScene({
  state,
  active,
  paused,
  still,
  effects,
  quality,
  shake,
  act,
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
  onReady?: () => void;
}) {
  useTrialAssets("scylla");
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const box = useLogicalSize(host);
  const latest = useRef(state);
  latest.current = state;
  const live = useRef({ active, paused });
  live.current = { active, paused };
  const fx = useRef<StraitFx>({
    particles: new Particles(700),
    rain: new Rain(260),
    shake: new Shake(),
    lastJudge: 0,
    pops: [],
    reflects: [],
    flinch: HEADS.map(() => 0),
    lunge: HEADS.map(() => 0),
    shieldFlash: 0,
    hullFlash: 0,
    hullAt: { x: 640, y: 600 },
    jolt: 0,
    raise: 1,
    guardY: LANE_Y[1],
    flash: 0,
    nextBolt: 4000,
    bolt: null,
    foam: Array.from({ length: 70 }, (_, i) => ({ r: 0.15 + hash(i * 3.1) * 0.95, a: hash(i * 7.7) * Math.PI * 2, s: 0.6 + hash(i * 1.9) * 0.8 })),
    oar: 0,
    real: 0,
    sync: { clock: -1, perf: 0 },
    launched: new Map(),
    lastPhase: 0,
    phaseBanner: 0,
  });

  /** The encounter clock now, extrapolated from the engine's last step. */
  const clockNow = () => {
    const s = latest.current, f = fx.current;
    const now = performance.now();
    if (s.clock !== f.sync.clock) f.sync = { clock: s.clock, perf: now };
    if (!live.current.active || live.current.paused || s.done) return s.clock;
    return s.clock + Math.min(50, now - f.sync.perf);
  };

  // Development only: the browser checks read the strikes and the clock to play the strait through the real keys.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as { __strait?: unknown };
    w.__strait = { state: () => latest.current, now: () => clockNow() };
    return () => {
      delete w.__strait;
    };
  }, []);

  useSceneLoop(canvas, { paused, still, effects, quality }, frame => drawStrait(frame, latest.current, fx.current, clockNow(), shake), onReady);

  // Releasing a held Row button anywhere ends the stroke.
  const rowing = useRef(false);
  useEffect(() => {
    const up = () => {
      if (!rowing.current) return;
      rowing.current = false;
      act({ type: "row", held: false });
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [act]);

  const s = state;
  const cam = straitCamera(box.w, box.h);
  const pct = (x: number, total: number) => `${(x / total) * 100}%`;
  const laneLeft = cam.ox + (SHIELD_X - 60) * cam.k, laneRight = cam.ox + (LANE_JOIN_X - 40) * cam.k;
  const warned = s.attacks.filter(a => !a.result && s.clock >= a.warnAt).sort((a, b) => a.hitAt - b.hitAt)[0];
  const phaseStarted = s.phase >= 1 && s.strategy && s.clock - (s.ai.decisions.at(-1)?.at ?? -1e9) < 2600;
  return (
    <div ref={host} className="sc-scene sc-strait2" data-phase={s.phase} data-rowing={s.rowing || undefined}>
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />

      {/* Tap a lane to raise the shield there. */}
      <div className="st2-lanes" role="group" aria-label="Shield lanes">
        {LANE_Y.map((y, lane) => (
          <button
            key={lane}
            type="button"
            tabIndex={-1}
            className="st2-lane"
            data-on={s.guard === lane || undefined}
            data-warned={warned?.lane === lane || undefined}
            disabled={!active}
            aria-label={`Raise the shield ${LANE_NAMES[lane].toLowerCase()}`}
            style={{ left: pct(laneLeft, box.w), width: pct(laneRight - laneLeft, box.w), top: pct(cam.oy + (y - 62) * cam.k, box.h), height: pct(124 * cam.k, box.h) }}
            onPointerDown={e => {
              e.preventDefault();
              act({ type: "guard", lane });
            }}
          />
        ))}
      </div>

      {s.phase === 0 && s.tutorial > 0 && (
        <div className="st2-tutorial" role="status" key={s.tutorial}>
          <span className="st2-step">Practice {s.tutorial} of 2</span>
          {s.tutorial === 1 ? (
            <>
              <b>Move the shield to block.</b>
              <span>
                Watch the glowing lane, then press <kbd>↑</kbd> <kbd>↓</kbd>
              </span>
            </>
          ) : (
            <>
              <b>Row between strikes.</b>
              <span>
                Hold <kbd>Space</kbd> to row · release it to block
              </span>
            </>
          )}
        </div>
      )}
      {s.lull > 0 && s.phase >= 1 && <div className="st2-banner" key={`lull-${s.nextPhase}`}>Scylla gathers her heads<small>Row while you can</small></div>}
      {phaseStarted && s.strategy && (
        <div className="st2-banner" key={`phase-${s.phase}`}>
          Phase {s.phase}
          <small>{s.strategy.label}</small>
        </div>
      )}

      <div className="st2-controls" aria-label="Controls">
        <button
          type="button"
          className="st2-key"
          disabled={!active}
          aria-label="Shield up (W or Up)"
          onPointerDown={e => {
            e.preventDefault();
            act({ type: "guard-step", dir: -1 });
          }}
        >
          ↑
        </button>
        <button
          type="button"
          className="st2-key"
          disabled={!active}
          aria-label="Shield down (S or Down)"
          onPointerDown={e => {
            e.preventDefault();
            act({ type: "guard-step", dir: 1 });
          }}
        >
          ↓
        </button>
        <span className="st2-label">Shield</span>
        <span className="st2-guard" aria-label={`Shield ${LANE_NAMES[s.guard].toLowerCase()}${s.rowing ? ", lowered while rowing" : ""}`}>
          {LANE_Y.map((_, lane) => (
            <i key={lane} data-on={s.guard === lane || undefined} data-down={(s.guard === lane && s.rowing) || undefined} />
          ))}
        </span>
        <span className="st2-sep" aria-hidden="true" />
        <button
          type="button"
          className="st2-key st2-space"
          data-on={s.rowing || undefined}
          disabled={!active}
          aria-label="Row (hold Space)"
          onPointerDown={e => {
            e.preventDefault();
            rowing.current = true;
            act({ type: "row", held: true });
          }}
          onKeyDown={e => e.preventDefault()}
        >
          Space
        </button>
        <span className="st2-label">Row</span>
      </div>
      <p className="sr-only" aria-live="polite">
        {warned ? `${LANE_NAMES[warned.lane]} strike coming` : s.judge ? (s.judge.grade === "hit" ? "The hull is struck" : s.judge.grade === "perfect" ? "Perfect parry" : "Blocked") : ""}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const ease = (t: number) => 1 - (1 - t) * (1 - t);
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function drawStrait(f: SceneFrame, s: StraitState, fx: StraitFx, now: number, shakeStrength: number) {
  const { c, w, h, t, dt } = f;
  const cam = straitCamera(w, h);
  const real = performance.now();
  const step = fx.real ? Math.min(0.1, (real - fx.real) / 1000) : 0;
  fx.real = real;
  const move = f.still ? 0 : 1;
  const tune = straitTuning(s.difficulty, s.practice);
  const intensity = clamp01((Math.max(1, s.phase) - 1) / 2 + (s.phase === 0 ? -0.3 : 0));
  const escape = s.escape / 100;

  // The ship's place: Charybdis drags it back toward her as escape falls.
  const ship = {
    dx: (escape - 0.4) * 70,
    dy: (0.4 - escape) * 16,
    rock: move * (Math.sin(t / 1500) * 0.013 + Math.sin(t / 2300) * 0.007) - (s.rowing ? 0 : 0.006 * intensity) + fx.jolt * 0.03,
    bob: move * Math.sin(t / 1100) * 4,
  };
  const shipPoint = (p: V): V => {
    const x = p.x - SHIP_PIVOT.x, y = p.y - SHIP_PIVOT.y, ca = Math.cos(ship.rock), sa = Math.sin(ship.rock);
    return { x: SHIP_PIVOT.x + x * ca - y * sa + ship.dx, y: SHIP_PIVOT.y + x * sa + y * ca + ship.dy + ship.bob };
  };
  const shieldX = SHIELD_X + ship.dx;
  const impactX = shieldX + 34;

  // --- Judgements become effects ------------------------------------------------
  if (s.judge && s.judge.seq !== fx.lastJudge) {
    fx.lastJudge = s.judge.seq;
    const j = s.judge;
    const at: V = { x: impactX, y: LANE_Y[j.lane] };
    if (j.grade === "perfect" || j.grade === "blocked") {
      fx.shieldFlash = 1;
      fx.jolt = j.grade === "perfect" ? 0.6 : 0.4;
      fx.shake.add(j.grade === "perfect" ? 0.22 : 0.14);
      const n = j.grade === "perfect" ? 40 : 18;
      fx.particles.burst(n, f.still ? 0 : Math.max(0.4, f.fx), k => {
        const a = Math.PI * 0.5 + ((k / n) - 0.5) * Math.PI * 1.6;
        const v = 180 + Math.random() * 380;
        return { kind: "spark", x: at.x + 6, y: at.y, vx: Math.cos(a) * -v * 0.2 + v * 0.8, vy: Math.sin(a) * v * 0.7 - 80, life: 0.35 + Math.random() * 0.45, size: 4 + Math.random() * 6, color: k % 3 ? "#ffd36a" : "#fff6d6", drag: 2.6, gravity: 380 };
      });
      fx.pops.push({ text: j.grade === "perfect" ? "Perfect parry" : "Blocked", sub: j.grade === "perfect" ? "+250" : "+100", at: { x: at.x + 70, y: at.y - 70 }, born: real, color: j.grade === "perfect" ? "#ffe08a" : "#f4ead2", big: j.grade === "perfect" });
      if (j.grade === "perfect") fx.reflects.push({ from: at, head: j.head, born: real });
    } else {
      fx.hullFlash = 1;
      fx.jolt = -1;
      fx.hullAt = { x: impactX - 70, y: Math.min(690, LANE_Y[j.lane] + 30) };
      if (!f.still) fx.shake.add(0.5);
      const hit = fx.hullAt;
      fx.particles.burst(26, f.still ? 0 : Math.max(0.4, f.fx), k => ({ kind: k % 3 ? "spark" : "ember", x: hit.x, y: hit.y, vx: (Math.random() - 0.3) * 520, vy: -Math.random() * 420, life: 0.5 + Math.random() * 0.6, size: 4 + Math.random() * 6, color: k % 2 ? "#c46bff" : "#8a5a2b", drag: 1.6, gravity: 700 }));
      fx.particles.burst(8, f.still ? 0 : Math.max(0.4, f.fx), () => ({ kind: "smoke", x: hit.x, y: hit.y, vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 40, life: 1.4, size: 30, grow: 30, color: "#2a2433" }));
      fx.pops.push({ text: "Hull struck", sub: `${5 - s.hits} left`, at: { x: hit.x, y: hit.y - 90 }, born: real, color: "#ff8a7a", big: false });
    }
  }
  // Phase changes bring lightning.
  if (s.phase !== fx.lastPhase) {
    if (s.phase >= 1) fx.nextBolt = 0;
    fx.lastPhase = s.phase;
  }

  // --- Decay -----------------------------------------------------------------------
  fx.shieldFlash = Math.max(0, fx.shieldFlash - step * 3);
  fx.hullFlash = Math.max(0, fx.hullFlash - step * 2.2);
  fx.jolt *= Math.exp(-step * 7);
  fx.flash = Math.max(0, fx.flash - step * 2.6);
  for (let i = 0; i < 6; i++) {
    fx.flinch[i] = Math.max(0, fx.flinch[i] - step * 2.2);
  }
  fx.raise = lerp(fx.raise, s.rowing ? 0 : 1, Math.min(1, step * 14));
  fx.guardY = lerp(fx.guardY, LANE_Y[s.guard], Math.min(1, step * 18));
  fx.oar += step * (0.6 + 2.6 * s.speed) * move;
  fx.pops = fx.pops.filter(p => real - p.born < 1000);
  fx.reflects = fx.reflects.filter(r => real - r.born < 520);
  if (f.still) fx.particles.clear();
  else fx.particles.update(dt);

  const sh = fx.shake.offset(t, step || 0.016, move * shakeStrength, 14);
  c.save();
  c.translate(cam.ox + sh.x, cam.oy + sh.y);
  c.scale(cam.k, cam.k);
  const left = -cam.ox / cam.k - 20, right = (w - cam.ox) / cam.k + 20, top = -cam.oy / cam.k - 20, bottom = (h - cam.oy) / cam.k + 20;

  drawSky(f, fx, left, right, top, intensity, step);
  drawSea(f, s, left, right, bottom, intensity);
  drawWhirlpool(f, fx, s, intensity, step);
  drawUndertow(f, s, intensity);
  drawCliff(c, right, bottom);

  // --- Scylla --------------------------------------------------------------------------
  const pose = HEADS.map((_, i) => headPose(s, fx, i, now, t, move));
  for (const i of HEAD_ORDER) drawHead(f, s, fx, i, pose[i], now);
  const rocks = sprite("strait-rocks");
  if (rocks) c.drawImage(rocks, 1096, 516, 576, 425);
  drawRockFoam(f, t);

  // --- Lanes, warnings and bolts ------------------------------------------------------
  drawLanes(f, s, fx, now, impactX, pose);

  // --- The ship ------------------------------------------------------------------------
  drawWake(f, s, ship, t);
  c.save();
  c.translate(SHIP_PIVOT.x + ship.dx, SHIP_PIVOT.y + ship.dy + ship.bob);
  c.rotate(ship.rock);
  c.translate(-SHIP_PIVOT.x, -SHIP_PIVOT.y);
  drawShip(f, s, fx, t, move);
  c.restore();
  drawShield(f, s, fx, shieldX, shipPoint(HAND), shipPoint(LOWERED), t);
  drawBolts(f, s, fx, now, impactX, pose);

  // Reflected bolts fly home as gold.
  for (const r of fx.reflects) {
    const k = clamp01((real - r.born) / 450);
    const to = pose[r.head].mouth;
    const p = { x: lerp(r.from.x, to.x, ease(k)), y: lerp(r.from.y, to.y, ease(k)) - Math.sin(k * Math.PI) * 60 };
    c.globalCompositeOperation = "lighter";
    glowDot(c, p.x, p.y, 46, "#ffcf5a", 0.9);
    glowDot(c, p.x, p.y, 16, "#fff6d0", 1);
    c.globalCompositeOperation = "source-over";
    if (k >= 1 || real - r.born > 440) {
      fx.flinch[r.head] = 1;
      fx.particles.burst(16, f.still ? 0 : Math.max(0.4, f.fx), q => ({ kind: "spark", x: to.x, y: to.y, vx: (Math.random() - 0.2) * 360, vy: (Math.random() - 0.6) * 300, life: 0.5, size: 5, color: q % 2 ? "#ffd36a" : "#ffffff", drag: 2 }));
      r.born = -1e9;
    }
  }

  fx.particles.draw(c);
  drawPops(c, fx, real, f.still);
  c.restore();

  // --- Screen-space weather and feedback -------------------------------------------------
  if (f.fx > 0 && !f.still) {
    fx.rain.update(w, h, dt, -0.35, 0.5 + 0.5 * intensity);
    fx.rain.draw(c, -0.35, "rgba(170,200,230,1)");
  }
  if (fx.flash > 0) {
    c.fillStyle = `rgba(190,170,255,${fx.flash * 0.22})`;
    c.fillRect(0, 0, w, h);
  }
  // Charybdis' grip and a struck hull tint the edges.
  const danger = Math.max(clamp01((18 - s.escape) / 18) * 0.8, fx.hullFlash * 0.7, s.surging ? 0.25 : 0);
  if (danger > 0.02) {
    const g = c.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, h * 1.05);
    const tint = fx.hullFlash > clamp01((18 - s.escape) / 18) ? "200,40,40" : "20,160,170";
    g.addColorStop(0, `rgba(${tint},0)`);
    g.addColorStop(1, `rgba(${tint},${0.45 * danger})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  const v = c.createRadialGradient(w / 2, h * 0.55, h * 0.5, w / 2, h * 0.55, h * 1.05);
  v.addColorStop(0, "rgba(2,6,14,0)");
  v.addColorStop(1, "rgba(2,6,14,0.45)");
  c.fillStyle = v;
  c.fillRect(0, 0, w, h);
  void tune;
}

// --- Sky ------------------------------------------------------------------------------

function drawSky(f: SceneFrame, fx: StraitFx, left: number, right: number, top: number, intensity: number, step: number) {
  const { c, t } = f;
  const g = c.createLinearGradient(0, top, 0, HORIZON + 20);
  g.addColorStop(0, "#0a1224");
  g.addColorStop(0.55, "#17223a");
  g.addColorStop(1, "#2b3e52");
  c.fillStyle = g;
  c.fillRect(left, top, right - left, HORIZON + 30 - top);
  const clouds = cachedLayer("strait-clouds", 1100, 300, (g2, cw, ch) => {
    for (let i = 0; i < 46; i++) {
      const x = hash(i * 3.7) * cw, y = 30 + hash(i * 9.1) ** 1.4 * ch * 0.8, r = 50 + hash(i * 5.3) * 110;
      const grad = g2.createRadialGradient(x, y, r * 0.1, x, y, r);
      const dark = hash(i * 1.3) > 0.45;
      grad.addColorStop(0, dark ? "rgba(14,18,32,0.75)" : "rgba(70,82,110,0.45)");
      grad.addColorStop(1, "rgba(14,18,32,0)");
      g2.fillStyle = grad;
      g2.beginPath();
      g2.ellipse(x, y, r * 1.6, r * 0.55, 0, 0, Math.PI * 2);
      g2.fill();
    }
  });
  const drift = (f.still ? 0 : t * 0.004) % 1100;
  for (let x = left - drift; x < right; x += 1100) c.drawImage(clouds, x, top + 10, 1100, Math.max(260, HORIZON - top - 10));
  // Lightning, now and then, over the far horizon by the cliffs.
  if (!f.still && f.fx > 0) {
    fx.nextBolt -= step * 1000;
    if (fx.nextBolt <= 0) {
      fx.bolt = { born: t, seed: Math.floor(Math.random() * 1e6), x: 820 + Math.random() * 280 };
      fx.flash = 0.8 + 0.4 * intensity;
      fx.nextBolt = (9000 - 4000 * intensity) * (0.6 + Math.random() * 0.8);
    }
    if (fx.bolt && t - fx.bolt.born < 380) {
      const a = 1 - (t - fx.bolt.born) / 380;
      const path = boltPath(fx.bolt.x, top + 20, fx.bolt.x + 60, HORIZON - 30, 46, fx.bolt.seed, 5);
      strokeBolt(c, path, a, 2.5, "#f2e6ff", "#a77bff");
    }
  }
  // Distant headlands and sea stacks at the horizon.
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
  c.drawImage(far, 420, HORIZON - 120, 1000, 130);
  c.globalAlpha = 1;
}

// --- Sea --------------------------------------------------------------------------------

/** A seamless strip of stylised crests: light teal caps, white foam, dark troughs. */
function waveTile() {
  return cachedLayer("strait-wave", 640, 180, (g, w, h) => {
    const crest = (x: number, y: number, len: number, rise: number, i: number) => {
      g.lineCap = "round";
      g.strokeStyle = `rgba(6,40,50,${0.35 + hash(i * 2.2) * 0.2})`;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x, y + 5);
      g.quadraticCurveTo(x + len / 2, y + 5 - rise * 0.6, x + len, y + 5);
      g.stroke();
      g.strokeStyle = `rgba(80,190,190,${0.45 + hash(i * 4.4) * 0.35})`;
      g.lineWidth = 3.5;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + len / 2, y - rise, x + len, y);
      g.stroke();
      if (hash(i * 6.1) > 0.35) {
        g.strokeStyle = `rgba(230,255,250,${0.5 + hash(i * 8.8) * 0.4})`;
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(x + len * 0.25, y - rise * 0.45);
        g.quadraticCurveTo(x + len * 0.5, y - rise * 1.05, x + len * 0.78, y - rise * 0.4);
        g.stroke();
      }
    };
    for (let i = 0; i < 90; i++) {
      const x = hash(i * 1.37) * w, y = 12 + hash(i * 2.91) * (h - 24), len = 40 + hash(i * 5.17) * 90, rise = 6 + hash(i * 3.3) * 10;
      crest(x, y, len, rise, i);
      if (x + len > w) crest(x - w, y, len, rise, i);
    }
  });
}

function drawSea(f: SceneFrame, s: StraitState, left: number, right: number, bottom: number, intensity: number) {
  const { c, t } = f;
  const g = c.createLinearGradient(0, HORIZON, 0, bottom);
  g.addColorStop(0, "#1d5f69");
  g.addColorStop(0.3, "#155563");
  g.addColorStop(1, "#0b3743");
  c.fillStyle = g;
  c.fillRect(left, HORIZON, right - left, bottom - HORIZON);
  // A brighter band toward the light, and the cold glow near Charybdis.
  const glow = c.createRadialGradient(WHIRL.x, WHIRL.y + 30, 40, WHIRL.x, WHIRL.y + 30, 560);
  glow.addColorStop(0, `rgba(40,200,190,${0.32 + 0.15 * intensity})`);
  glow.addColorStop(1, "rgba(40,200,190,0)");
  c.fillStyle = glow;
  c.fillRect(left, HORIZON, right - left, bottom - HORIZON);
  const tile = waveTile();
  const rows = f.quality === "lite" ? 9 : 14;
  const flow = f.still ? 0 : t / 1000;
  for (let r = 0; r < rows; r++) {
    const d = r / (rows - 1);
    const y = HORIZON + (bottom - HORIZON) * d ** 1.55 - 10;
    const k = 0.22 + 1.5 * d;
    const tw = 640 * k, th = 180 * k * 0.42;
    // Waves roll toward the viewer and slide past the ship faster as it rows.
    const speed = (14 + 50 * d) * (1 + 2.2 * s.speed) * (1 + 0.4 * intensity);
    const off = ((flow * speed + r * 211) % tw + tw) % tw;
    const bobY = f.still ? 0 : Math.sin(flow * 1.3 + r * 0.9) * 3 * k;
    c.globalAlpha = 0.25 + 0.55 * d;
    for (let x = left - off; x < right; x += tw) c.drawImage(tile, x, y + bobY - th / 2, tw, th);
  }
  c.globalAlpha = 1;
}

// --- Charybdis -------------------------------------------------------------------------------

function drawWhirlpool(f: SceneFrame, fx: StraitFx, s: StraitState, intensity: number, step: number) {
  const { c, t } = f;
  const grow = 1 + 0.16 * intensity + (s.surging ? 0.05 : 0);
  const rx = WHIRL.rx * grow, ry = WHIRL.ry * grow;
  const spin = (0.32 + 0.5 * intensity + (s.surging ? 0.55 : 0)) * (s.phase === 0 ? 0.6 : 1);
  const angle = f.still ? 0 : -(t / 1000) * spin;
  const img = sprite("whirlpool");
  c.save();
  c.translate(WHIRL.x, WHIRL.y);
  c.scale(1, ry / rx);
  // The bowl of the vortex.
  const bowl = c.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx * 1.05);
  bowl.addColorStop(0, "rgba(1,10,16,0.95)");
  bowl.addColorStop(0.25, "rgba(6,44,54,0.85)");
  bowl.addColorStop(0.7, "rgba(20,110,118,0.45)");
  bowl.addColorStop(1, "rgba(20,110,118,0)");
  c.fillStyle = bowl;
  c.beginPath();
  c.arc(0, 0, rx * 1.05, 0, Math.PI * 2);
  c.fill();
  if (img) {
    c.rotate(angle);
    c.globalAlpha = 0.95;
    c.drawImage(img, -rx, -rx, rx * 2, rx * 2);
    c.rotate(-angle * 1.7 + 1.1);
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.2 + 0.15 * intensity;
    c.drawImage(img, -rx * 0.72, -rx * 0.72, rx * 1.44, rx * 1.44);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
  }
  const eye = c.createRadialGradient(0, 0, 0, 0, 0, rx * 0.26);
  eye.addColorStop(0, "rgba(0,4,8,0.95)");
  eye.addColorStop(1, "rgba(0,4,8,0)");
  c.fillStyle = eye;
  c.beginPath();
  c.arc(0, 0, rx * 0.26, 0, Math.PI * 2);
  c.fill();
  c.restore();
  // Foam spiralling inward.
  if (f.fx > 0) {
    const pull = (0.06 + 0.08 * intensity + (s.surging ? 0.1 : 0)) * (f.still ? 0 : 1);
    c.strokeStyle = "rgba(225,255,250,0.75)";
    c.lineCap = "round";
    for (const p of fx.foam) {
      p.a -= step * spin * (1.1 / Math.max(0.2, p.r)) * p.s;
      p.r -= step * pull * p.s;
      if (p.r < 0.12) {
        p.r = 0.95 + Math.random() * 0.15;
        p.a = Math.random() * Math.PI * 2;
      }
      const x = WHIRL.x + Math.cos(p.a) * p.r * rx, y = WHIRL.y + Math.sin(p.a) * p.r * ry;
      const tx = -Math.sin(p.a) * rx, ty = Math.cos(p.a) * ry, tl = Math.hypot(tx, ty) || 1;
      const len = 10 + 16 * p.r;
      c.globalAlpha = clamp01(p.r * 1.4) * 0.8;
      c.lineWidth = 1.5 + 2 * p.r;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (tx / tl) * len, y + (ty / tl) * len);
      c.stroke();
    }
    c.globalAlpha = 1;
  }
}

// --- The cliff --------------------------------------------------------------------------------

/** Where the crag's sea-facing edge runs, by height. */
const cliffEdge = (y: number) => 1050 + Math.max(0, (560 - y)) * 0.42 + (y < 230 ? (230 - y) * 0.9 : 0);

/**
 * One boulder, low-poly: a jittered polygon split into facets around a ridge
 * point, each lit by how it faces the light from the upper left.
 */
function rockChunk(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, seed: number, light = 1) {
  const n = 6 + Math.floor(hash(seed * 1.3) * 3);
  const pts: V[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (hash(seed + k * 2.1) - 0.5) * 0.5;
    const rr = r * (0.72 + hash(seed * 3.3 + k) * 0.45);
    pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr * 0.78 });
  }
  const ridge = { x: cx - r * 0.22 + (hash(seed * 5.1) - 0.5) * r * 0.2, y: cy - r * 0.28 };
  const tone = 40 + hash(seed * 7.7) * 22;
  for (let k = 0; k < n; k++) {
    const a = pts[k], b = pts[(k + 1) % n];
    // The facet's outward direction against the light (from the upper left).
    const mx = (a.x + b.x) / 2 - ridge.x, my = (a.y + b.y) / 2 - ridge.y, ml = Math.hypot(mx, my) || 1;
    const lit = Math.max(0, (-mx / ml) * 0.55 + (-my / ml) * 0.83);
    const v = (tone + lit * 52) * light;
    g.fillStyle = `rgb(${Math.round(v * 0.86)},${Math.round(v * 0.94)},${Math.round(v * 1.06)})`;
    g.beginPath();
    g.moveTo(ridge.x, ridge.y);
    g.lineTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.closePath();
    g.fill();
    g.strokeStyle = `rgba(8,12,20,${0.12 + 0.12 * (1 - lit)})`;
    g.lineWidth = 1;
    g.stroke();
  }
  g.strokeStyle = "rgba(6,9,15,0.5)";
  g.lineWidth = 1.6;
  g.beginPath();
  pts.forEach((q, k) => (k ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
  g.closePath();
  g.stroke();
  // Moss on the upper ledges now and then.
  if (hash(seed * 9.9) > 0.72) {
    g.fillStyle = "rgba(112,146,60,0.8)";
    for (let m = 0; m < 6; m++) {
      g.beginPath();
      g.arc(ridge.x - r * 0.3 + m * r * 0.12, ridge.y - r * 0.08 + hash(seed + m) * r * 0.12, r * (0.05 + hash(seed * m + 1) * 0.05), 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** Scylla's crag: boulders stacked from the storm down to the sea, lit from the upper left. */
function drawCliff(c: CanvasRenderingContext2D, right: number, bottom: number) {
  const layer = cachedLayer("strait-crag", 1600, 960, g => {
    const ox = 1000;
    g.translate(-ox, 0);
    // A dark mass behind, so no sky shows between the boulders.
    g.fillStyle = "#121821";
    g.beginPath();
    g.moveTo(cliffEdge(960) + 30, 960);
    for (let y = 940; y >= 0; y -= 20) g.lineTo(cliffEdge(y) + 34, y);
    g.lineTo(2600, 0);
    g.lineTo(2600, 960);
    g.closePath();
    g.fill();
    const chunks: { x: number; y: number; r: number; seed: number }[] = [];
    let seed = 1;
    for (let y = 20; y < 980; y += 58) {
      for (let x = cliffEdge(y) + 16; x < 2620; x += 96 + hash(seed * 1.9) * 70) {
        const r = 62 + hash(seed * 2.7) * 64;
        chunks.push({ x: x + (hash(seed * 3.1) - 0.5) * 30, y: y + (hash(seed * 4.3) - 0.5) * 24, r, seed: seed * 1.37 });
        seed++;
      }
    }
    chunks.sort((a, b) => a.y - b.y);
    for (const k of chunks) rockChunk(g, k.x, k.y, k.r, k.seed);
    // The crag fades into the storm toward the top: on the rock only, never over the sky or sea beside it.
    g.globalCompositeOperation = "source-atop";
    const haze = g.createLinearGradient(0, 0, 0, 520);
    haze.addColorStop(0, "rgba(14,22,38,0.75)");
    haze.addColorStop(1, "rgba(14,22,38,0)");
    g.fillStyle = haze;
    g.fillRect(ox, 0, 1700, 520);
    // And darkens toward its foot, where the painted rocks stand in front.
    const foot = g.createLinearGradient(0, 520, 0, 960);
    foot.addColorStop(0, "rgba(8,12,20,0)");
    foot.addColorStop(1, "rgba(8,12,20,0.45)");
    g.fillStyle = foot;
    g.fillRect(ox, 520, 1700, 440);
    g.globalCompositeOperation = "source-over";
  });
  c.drawImage(layer, 1000, 0, 1600, 960);
  // On tall screens the crag's foot continues, in shadow, to the bottom of the view.
  if (bottom > 958) {
    const foot = c.createLinearGradient(0, 958, 0, bottom);
    foot.addColorStop(0, "#151b24");
    foot.addColorStop(1, "#0b0f15");
    c.fillStyle = foot;
    c.fillRect(cliffEdge(958) + 20, 956, Math.max(10, right - cliffEdge(958)), bottom - 956);
  }
}

function drawRockFoam(f: SceneFrame, t: number) {
  if (f.fx <= 0) return;
  const { c } = f;
  // Foam lying on the water where it breaks against the foot of the crag.
  c.strokeStyle = "rgba(225,250,250,0.7)";
  c.lineCap = "round";
  for (let i = 0; i < 9; i++) {
    const y = 600 + i * 40 + hash(i * 2.2) * 14;
    const x = cliffEdge(y) + 6;
    const k = f.still ? 0.5 : 0.5 + 0.5 * Math.sin(t / 520 + i * 1.7);
    const len = 70 + 50 * k + hash(i * 3.1) * 40;
    c.globalAlpha = 0.18 + 0.32 * k;
    c.lineWidth = 3 + 2 * k;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x - len * 0.5, y - 5, x - len, y + 2);
    c.stroke();
  }
  c.globalAlpha = 1;
}

/** Current lines running back toward Charybdis: thicker and faster as her undertow grows, faint while the oars pull. */
function drawUndertow(f: SceneFrame, s: StraitState, intensity: number) {
  if (f.fx <= 0) return;
  const { c, t } = f;
  const strength = clamp01(s.pull / 2.2) * (s.rowing ? 0.45 : 1);
  if (strength < 0.04) return;
  c.save();
  c.strokeStyle = "rgba(200,245,240,1)";
  c.lineCap = "round";
  const count = f.quality === "lite" ? 10 : 18;
  for (let i = 0; i < count; i++) {
    const life = 2600 - 900 * intensity;
    const u = f.still ? hash(i * 2.3) : ((t + hash(i * 5.7) * life) % life) / life;
    const start = { x: 380 + hash(i * 1.1) * 520, y: 620 + hash(i * 3.9) * 260 };
    const end = { x: WHIRL.x + 140 + hash(i * 6.2) * 60, y: WHIRL.y + 70 };
    const ctrl = { x: (start.x + end.x) / 2 + 160, y: (start.y + end.y) / 2 - 40 };
    const at = (q: number) => ({ x: (1 - q) * (1 - q) * start.x + 2 * (1 - q) * q * ctrl.x + q * q * end.x, y: (1 - q) * (1 - q) * start.y + 2 * (1 - q) * q * ctrl.y + q * q * end.y });
    const a = at(u), b = at(Math.min(1, u + 0.06));
    c.globalAlpha = Math.sin(u * Math.PI) * 0.32 * strength;
    c.lineWidth = 2 + 2 * (1 - u);
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.stroke();
  }
  c.restore();
}

// --- Heads ------------------------------------------------------------------------------------

type Pose = { dx: number; dy: number; rot: number; scale: number; charge: number; mouth: V; socket: V };

/** Where a head is now: idling, rearing to strike (with its mouth lit), lunging, or reeling from a parry. */
function headPose(s: StraitState, fx: StraitFx, i: number, now: number, t: number, move: number): Pose {
  const head = HEADS[i];
  let dx = move * Math.cos(t / 1300 + i * 1.1) * 4, dy = move * Math.sin(t / 900 + i * 1.3) * 5, rot = move * Math.sin(t / 1700 + i) * 0.035, scale = 1, charge = 0;
  // The strike this head is part of now: warning, or the moments after its launch.
  const mine = s.attacks.filter(a => a.head === i && now >= a.warnAt - 50 && now < a.hitAt + 700).sort((a, b) => a.warnAt - b.warnAt)[0];
  if (mine) {
    if (now < mine.launchAt) {
      const k = clamp01((now - mine.warnAt) / (mine.launchAt - mine.warnAt));
      const e = easeInOut(k);
      charge = k;
      dx += 26 * e;
      dy -= 12 * e;
      rot -= 0.1 * e;
      scale = 1 + 0.03 * e;
    } else {
      const k = (now - mine.launchAt) / 220;
      const lunge = k < 1 ? ease(k) : Math.max(0, 1 - (k - 1) / 3);
      dx -= 46 * lunge;
      dy += 10 * lunge;
      rot += 0.12 * lunge;
      scale = 1 + 0.08 * lunge;
      charge = Math.max(0, 1 - k * 1.5);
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
  return { dx, dy, rot, scale, charge, mouth: place(head.mouth), socket: { x: head.socket.x + dx, y: head.socket.y + dy } };
}

type Pt = { x: number; y: number };
const bez = (p: Pt[], u: number): Pt => {
  const a = 1 - u;
  return {
    x: a * a * a * p[0].x + 3 * a * a * u * p[1].x + 3 * a * u * u * p[2].x + u * u * u * p[3].x,
    y: a * a * a * p[0].y + 3 * a * a * u * p[1].y + 3 * a * u * u * p[2].y + u * u * u * p[3].y,
  };
};

/** A serpent's neck from the cliff to the head: scaled violet back, pale belly plates, lit spine. */
function drawNeck(c: CanvasRenderingContext2D, p: Pt[], w0: number, w1: number, glow: number) {
  const N = 28;
  const centre: Pt[] = [], left: Pt[] = [], right: Pt[] = [], normals: Pt[] = [];
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    const a = bez(p, u), b = bez(p, Math.min(1, u + 0.01)), z = bez(p, Math.max(0, u - 0.01));
    const dx = b.x - z.x, dy = b.y - z.y, len = Math.hypot(dx, dy) || 1;
    const n = { x: -dy / len, y: dx / len };
    const half = lerp(w0, w1, u) / 2;
    centre.push(a);
    normals.push(n);
    left.push({ x: a.x + n.x * half, y: a.y + n.y * half });
    right.push({ x: a.x - n.x * half, y: a.y - n.y * half });
  }
  c.save();
  c.beginPath();
  left.forEach((q, k) => (k ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  for (let k = right.length - 1; k >= 0; k--) c.lineTo(right[k].x, right[k].y);
  c.closePath();
  const g = c.createLinearGradient(p[0].x, p[0].y, p[3].x, p[3].y);
  g.addColorStop(0, "#1c1a4a");
  g.addColorStop(0.5, "#3b3a92");
  g.addColorStop(1, "#4a48a8");
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = "rgba(10,8,30,0.85)";
  c.lineWidth = 3;
  c.stroke();
  c.clip();
  // Scale rows.
  c.strokeStyle = "rgba(14,12,44,0.5)";
  c.lineWidth = 1.6;
  for (let k = 1; k < N; k++) {
    const q = centre[k], n = normals[k], half = lerp(w0, w1, k / N) / 2;
    c.beginPath();
    c.moveTo(q.x + n.x * half, q.y + n.y * half);
    c.quadraticCurveTo(q.x - n.y * half * 0.4, q.y + n.x * half * 0.4, q.x - n.x * half, q.y - n.y * half);
    c.stroke();
  }
  // A pale belly down one side, in overlapping plates.
  c.beginPath();
  for (let k = 0; k <= N; k++) {
    const q = centre[k], n = normals[k], half = lerp(w0, w1, k / N) / 2;
    const x = q.x - n.x * half * 0.55, y = q.y - n.y * half * 0.55;
    if (k) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  for (let k = N; k >= 0; k--) {
    const q = centre[k], n = normals[k], half = lerp(w0, w1, k / N) / 2;
    c.lineTo(q.x - n.x * half * 1.05, q.y - n.y * half * 1.05);
  }
  c.closePath();
  c.fillStyle = "rgba(186,170,152,0.82)";
  c.fill();
  c.strokeStyle = "rgba(90,74,60,0.55)";
  c.lineWidth = 1.4;
  for (let k = 1; k < N; k++) {
    const q = centre[k], n = normals[k], half = lerp(w0, w1, k / N) / 2;
    c.beginPath();
    c.moveTo(q.x - n.x * half * 0.55, q.y - n.y * half * 0.55);
    c.lineTo(q.x - n.x * half * 1.0, q.y - n.y * half * 1.0);
    c.stroke();
  }
  // Blue sheen along the back.
  c.strokeStyle = `rgba(120,140,255,${0.28 + glow * 0.4})`;
  c.lineWidth = 5;
  c.beginPath();
  for (let k = 0; k <= N; k++) {
    const q = centre[k], n = normals[k], half = lerp(w0, w1, k / N) / 2;
    const x = q.x + n.x * half * 0.62, y = q.y + n.y * half * 0.62;
    if (k) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  c.stroke();
  c.restore();
}

function drawHead(f: SceneFrame, s: StraitState, fx: StraitFx, i: number, pose: Pose, now: number) {
  const { c } = f;
  const head = HEADS[i];
  // The neck: from a crevice in the crag, rising, then arching back into the head.
  const crevice = c.createRadialGradient(head.base.x, head.base.y + 10, 4, head.base.x, head.base.y + 10, head.wBase * 0.9);
  crevice.addColorStop(0, "rgba(2,4,8,0.95)");
  crevice.addColorStop(1, "rgba(2,4,8,0)");
  c.fillStyle = crevice;
  c.beginPath();
  c.ellipse(head.base.x, head.base.y + 10, head.wBase * 0.95, head.wBase * 0.6, 0, 0, Math.PI * 2);
  c.fill();
  const p: Pt[] = [{ x: head.base.x, y: head.base.y + 30 }, { x: head.rise.x + pose.dx * 0.3, y: head.rise.y + pose.dy * 0.4 }, { x: head.back.x + pose.dx * 0.8, y: head.back.y + pose.dy * 0.8 }, pose.socket];
  drawNeck(c, p, head.wBase, head.wSocket * pose.scale, pose.charge);
  // The lip of rock the neck rises from.
  rockChunk(c, head.base.x - 6, head.base.y + 34, head.wBase * 0.78, i * 13.7 + 5, 0.7);
  const img = sprite(head.id);
  const [x0, y0, x1, y1] = head.box;
  if (pose.charge > 0 && f.fx > 0) {
    c.globalCompositeOperation = "lighter";
    glowDot(c, pose.mouth.x - 10, pose.mouth.y, 70 + 50 * pose.charge, "#9b4dff", 0.35 * pose.charge);
    c.globalCompositeOperation = "source-over";
  }
  c.save();
  c.translate(head.socket.x + pose.dx, head.socket.y + pose.dy);
  c.rotate(pose.rot);
  c.scale(pose.scale, pose.scale);
  if (img) c.drawImage(img, x0 - head.socket.x, y0 - head.socket.y, x1 - x0, y1 - y0);
  c.restore();
  // The mouth lights before the strike.
  if (pose.charge > 0) {
    const k = pose.charge;
    c.globalCompositeOperation = "lighter";
    glowDot(c, pose.mouth.x, pose.mouth.y, 18 + 34 * k, "#c77dff", 0.5 + 0.5 * k);
    glowDot(c, pose.mouth.x, pose.mouth.y, 8 + 12 * k, "#ffffff", 0.6 * k);
    c.globalCompositeOperation = "source-over";
    if (!f.still && Math.random() < 0.5 * f.fx * k) {
      const a = Math.random() * Math.PI * 2, r = 50 + Math.random() * 40;
      fx.particles.emit({ kind: "glow", x: pose.mouth.x + Math.cos(a) * r, y: pose.mouth.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 2.4, vy: -Math.sin(a) * r * 2.4, life: 0.4, size: 5, color: "#c77dff" });
    }
  }
  void s;
  void now;
}

// --- Lanes, warnings, bolts -----------------------------------------------------------------------

function boltAt(a: Attack, start: V, impactX: number, u: number): V {
  const lane = LANE_Y[a.lane];
  const join: V = { x: LANE_JOIN_X, y: lane };
  const ctrl: V = { x: start.x - 50, y: lane };
  const l1 = Math.hypot(join.x - start.x, join.y - start.y) * 1.08, l2 = Math.max(1, join.x - impactX);
  const d = u * (l1 + l2);
  if (d <= l1) {
    const q = d / l1, m = 1 - q;
    return { x: m * m * start.x + 2 * m * q * ctrl.x + q * q * join.x, y: m * m * start.y + 2 * m * q * ctrl.y + q * q * join.y };
  }
  return { x: join.x - (d - l1), y: lane };
}

function drawLanes(f: SceneFrame, s: StraitState, fx: StraitFx, now: number, impactX: number, pose: Pose[]) {
  const { c, t } = f;
  // The three lanes, faint, from the bow to the foot of the cliff.
  c.save();
  c.setLineDash([16, 14]);
  c.lineWidth = 2.5;
  for (let lane = 0; lane < 3; lane++) {
    c.strokeStyle = "rgba(220,240,255,0.22)";
    c.beginPath();
    c.moveTo(impactX + 30, LANE_Y[lane]);
    c.lineTo(LANE_JOIN_X, LANE_Y[lane]);
    c.stroke();
  }
  // A warned lane burns violet, its dashes running toward the ship.
  const warned = s.attacks.filter(a => !a.result && now >= a.warnAt);
  for (const a of warned) {
    const k = clamp01((now - a.warnAt) / (a.hitAt - a.warnAt));
    const y = LANE_Y[a.lane];
    c.lineDashOffset = f.still ? 0 : (t / 12) % 30;
    c.globalCompositeOperation = "lighter";
    for (const [width, alpha] of [[14, 0.18], [5, 0.5], [2.5, 1]] as const) {
      c.strokeStyle = `rgba(190,110,255,${alpha * (0.5 + 0.5 * k)})`;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(impactX + 30, y);
      c.lineTo(LANE_JOIN_X, y);
      c.stroke();
    }
    // The path from the mouth down to the lane.
    const m = pose[a.head].mouth;
    c.setLineDash([6, 10]);
    c.strokeStyle = `rgba(200,140,255,${0.35 + 0.4 * k})`;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(m.x, m.y);
    c.quadraticCurveTo(m.x - 50, y, LANE_JOIN_X, y);
    c.stroke();
    c.setLineDash([16, 14]);
    c.globalCompositeOperation = "source-over";
  }
  c.restore();
  // At the ship's end of each warned lane: where to block, and a ring closing as the strike nears.
  for (const a of warned) {
    const k = clamp01((now - a.warnAt) / (a.hitAt - a.warnAt));
    const y = LANE_Y[a.lane];
    const x = impactX - 20;
    c.save();
    c.globalCompositeOperation = "lighter";
    glowDot(c, x, y, 60, "#a855f7", 0.18 + 0.25 * k);
    c.globalCompositeOperation = "source-over";
    c.strokeStyle = `rgba(255,214,120,${0.55 + 0.45 * k})`;
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(x, y, 50, 92, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
    c.stroke();
    c.setLineDash([6, 6]);
    c.strokeStyle = "rgba(255,230,170,0.35)";
    c.beginPath();
    c.ellipse(x, y, 46, 86, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
  void fx;
}

function drawBolts(f: SceneFrame, s: StraitState, fx: StraitFx, now: number, impactX: number, pose: Pose[]) {
  const { c } = f;
  for (const a of s.attacks) {
    if (now < a.launchAt) continue;
    if (!fx.launched.has(a.id)) fx.launched.set(a.id, { ...pose[a.head].mouth });
    const start = fx.launched.get(a.id)!;
    const u = (now - a.launchAt) / (a.hitAt - a.launchAt);
    if (a.result && a.result !== "hit" && u > 1) continue;
    if (a.result === "hit" && u > 1.25) continue;
    if (!a.result && u > 1.05) continue;
    const head = boltAt(a, start, impactX, Math.min(1, u));
    const pos = u > 1 ? { x: impactX - (u - 1) * 300, y: LANE_Y[a.lane] + (u - 1) * 120 } : head;
    c.save();
    c.globalCompositeOperation = "lighter";
    // A trail of violet behind the bolt.
    for (let j = 10; j >= 1; j--) {
      const q = boltAt(a, start, impactX, Math.max(0, Math.min(1, u) - j * 0.022));
      glowDot(c, q.x, q.y, 26 - j * 1.6, "#8b3dff", 0.32 * (1 - j / 11));
    }
    glowDot(c, pos.x, pos.y, 54, "#a855f7", 0.85);
    glowDot(c, pos.x, pos.y, 22, "#e9d5ff", 1);
    glowDot(c, pos.x, pos.y, 10, "#ffffff", 1);
    c.restore();
    if (!f.still && Math.random() < 0.7 * f.fx) fx.particles.emit({ kind: "spark", x: pos.x, y: pos.y, vx: 60 + Math.random() * 80, vy: (Math.random() - 0.5) * 80, life: 0.35, size: 4, color: "#c084fc", drag: 2 });
  }
  for (const id of fx.launched.keys()) if (!s.attacks.some(a => a.id === id)) fx.launched.delete(id);
}

// --- The ship -----------------------------------------------------------------------------------

function drawWake(f: SceneFrame, s: StraitState, ship: { dx: number; dy: number; bob: number }, t: number) {
  if (f.fx <= 0) return;
  const { c } = f;
  const k = 0.25 + 0.75 * s.speed;
  c.save();
  c.translate(ship.dx, ship.dy + ship.bob * 0.5);
  c.strokeStyle = "rgba(230,255,252,0.55)";
  c.lineCap = "round";
  for (let i = 0; i < 14; i++) {
    const u = i / 13;
    const x = 40 + u * 640, y = 836 - u * 190;
    const wob = f.still ? 0 : Math.sin(t / 260 + i * 1.3) * 6;
    c.globalAlpha = (0.3 + 0.5 * k) * (0.5 + 0.5 * Math.sin(i * 2.1 + t / 400));
    c.lineWidth = 3 + 4 * k;
    c.beginPath();
    c.moveTo(x - 30 * k, y + 10 + wob);
    c.quadraticCurveTo(x, y + 2 + wob, x + 34 * k, y + 12 + wob);
    c.stroke();
  }
  // Speed: streaks slipping back past the hull as the oars pull.
  if (s.speed > 0.15) {
    c.strokeStyle = "rgba(220,250,250,0.9)";
    for (let i = 0; i < 9; i++) {
      const u = f.still ? hash(i) : ((t * (0.5 + s.speed) / 900 + hash(i * 3.3)) % 1);
      const y = 700 + hash(i * 7.1) * 150 - u * 40;
      const x = 720 - u * 640;
      c.globalAlpha = Math.sin(u * Math.PI) * 0.4 * s.speed;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 50 + 60 * s.speed, y - 10);
      c.stroke();
    }
  }
  c.restore();
}

function drawShip(f: SceneFrame, s: StraitState, fx: StraitFx, t: number, move: number) {
  const { c } = f;
  const hull = sprite("ship-hull"), sail = sprite("ship-sail"), pennant = sprite("ship-pennant");
  // Rigging from the masthead to stern and bow.
  c.strokeStyle = "rgba(58,38,22,0.85)";
  c.lineWidth = 2;
  for (const end of [{ x: 120, y: 488 }, { x: 640, y: 548 }, { x: 214, y: 600 }]) {
    c.beginPath();
    c.moveTo(MASTHEAD.x, MASTHEAD.y + 12);
    c.quadraticCurveTo((MASTHEAD.x + end.x) / 2, (MASTHEAD.y + end.y) / 2 + 14, end.x, end.y);
    c.stroke();
  }
  if (hull) c.drawImage(hull, 22, 264, 661, 580);
  // The sail swells and ripples, strongest at its free lower edge.
  if (sail) {
    const strips = f.quality === "lite" ? 10 : 22;
    const sw = 233 / strips;
    const gust = 1 + 0.6 * s.speed;
    for (let i = 0; i < strips; i++) {
      const u = i / (strips - 1);
      const wave = move * Math.sin(t / 340 - u * 4.5) * 3.2 * gust * (0.3 + 0.7 * u) * (u < 0.7 ? 1 : 1 - (u - 0.7) * 2.4);
      c.drawImage(sail, i * (sail.width / strips), 0, sail.width / strips + 0.6, sail.height, 239 + i * sw, 317 + wave, sw + 0.8, 267);
    }
  }
  if (pennant) {
    const strips = 12, pw = 138 / strips;
    for (let i = 0; i < strips; i++) {
      const u = 1 - i / (strips - 1);
      const wave = move * Math.sin(t / 150 + u * 6) * 5 * u;
      c.drawImage(pennant, i * (pennant.width / strips), 0, pennant.width / strips + 0.6, pennant.height, 186 + i * pw, 294 + wave, pw + 0.8, 58);
    }
  }
  // The five oars: they sweep and dip while Odysseus' crew rows, and rest feathered otherwise.
  for (let i = 0; i < PORTS.length; i++) {
    const p = PORTS[i];
    const phase = fx.oar * Math.PI * 2 + i * 0.25;
    const rowing = s.speed;
    const sweep = Math.sin(phase) * 0.36 * rowing;
    const lift = Math.max(0, Math.cos(phase)) * 22 * rowing;
    const ang = 1.08 + sweep - 0.25 * (1 - rowing);
    const len = 150;
    const tip = { x: p.x + Math.cos(ang) * len, y: p.y + Math.sin(ang) * len - lift - 16 * (1 - rowing) };
    c.strokeStyle = "#6b4423";
    c.lineCap = "round";
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(tip.x, tip.y);
    c.stroke();
    c.strokeStyle = "rgba(220,170,110,0.6)";
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(p.x + 2, p.y - 2);
    c.lineTo(tip.x + 2, tip.y - 2);
    c.stroke();
    // The blade.
    const bx = Math.cos(ang), by = Math.sin(ang);
    c.fillStyle = "#7a4d27";
    c.strokeStyle = "#3d2511";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(tip.x - by * 4, tip.y + bx * 4);
    c.lineTo(tip.x + bx * 34 - by * 12, tip.y + by * 34 + bx * 12);
    c.lineTo(tip.x + bx * 42, tip.y + by * 42);
    c.lineTo(tip.x + bx * 34 + by * 12, tip.y + by * 34 - bx * 12);
    c.lineTo(tip.x + by * 4, tip.y - bx * 4);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = "#d8a441";
    c.beginPath();
    c.arc(p.x, p.y, 7, 0, Math.PI * 2);
    c.fill();
    // Splash as a blade bites.
    if (rowing > 0.3 && !f.still && f.fx > 0 && Math.cos(phase) < -0.9 && Math.random() < 0.5) {
      fx.particles.burst(4, f.fx, () => ({ kind: "drop", x: tip.x + bx * 40, y: tip.y + by * 40, vx: (Math.random() - 0.7) * 160, vy: -120 - Math.random() * 160, life: 0.5, size: 2.5, color: "#dff8ff", gravity: 900 }));
    }
  }
  // A struck hull flashes.
  if (fx.hullFlash > 0) {
    c.globalCompositeOperation = "lighter";
    glowDot(c, fx.hullAt.x, fx.hullAt.y, 140, "#ff3b2f", 0.55 * fx.hullFlash);
    c.globalCompositeOperation = "source-over";
  }
}

/** Odysseus' round shield in three-quarter view: raised into a lane, or lowered while he rows. */
function drawShield(f: SceneFrame, s: StraitState, fx: StraitFx, shieldX: number, hand: V, lowered: V, t: number) {
  const { c } = f;
  const k = fx.raise;
  const x = lerp(lowered.x, shieldX, k), y = lerp(lowered.y, fx.guardY, k);
  const scale = lerp(0.62, 1, k), rot = lerp(0.55, 0, k);
  // The bond to Odysseus' hand: a thread of Athena's gold while the shield is raised.
  if (k > 0.2 && f.fx > 0) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.strokeStyle = `rgba(255,210,110,${0.25 * k})`;
    c.lineWidth = 8;
    c.beginPath();
    c.moveTo(hand.x, hand.y);
    c.quadraticCurveTo((hand.x + x) / 2, Math.min(hand.y, y) - 30, x - 30, y);
    c.stroke();
    c.lineWidth = 2;
    c.strokeStyle = `rgba(255,240,190,${0.5 * k})`;
    c.stroke();
    c.restore();
  }
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(scale, scale);
  if (k > 0.5 && f.fx > 0) {
    c.globalCompositeOperation = "lighter";
    glowDot(c, 10, 0, 140, "#ffcf6a", 0.18 + 0.5 * fx.shieldFlash);
    c.globalCompositeOperation = "source-over";
  }
  // Thickness: the rim's edge seen at an angle.
  c.fillStyle = "#5a3a12";
  c.beginPath();
  c.ellipse(-8, 0, 48, 90, 0, 0, Math.PI * 2);
  c.fill();
  // The rim.
  const rim = c.createLinearGradient(0, -90, 0, 90);
  rim.addColorStop(0, "#ffe7a1");
  rim.addColorStop(0.45, "#d9a33d");
  rim.addColorStop(1, "#8a5a18");
  c.fillStyle = rim;
  c.beginPath();
  c.ellipse(0, 0, 46, 88, 0, 0, Math.PI * 2);
  c.fill();
  // The bronze face.
  const face = c.createRadialGradient(-10, -24, 6, 0, 0, 80);
  face.addColorStop(0, "#a86a2c");
  face.addColorStop(0.6, "#6e4018");
  face.addColorStop(1, "#4a2a10");
  c.fillStyle = face;
  c.beginPath();
  c.ellipse(0, 0, 37, 72, 0, 0, Math.PI * 2);
  c.fill();
  // A key-pattern ring.
  c.strokeStyle = "rgba(255,214,120,0.85)";
  c.lineWidth = 3;
  c.setLineDash([5, 4]);
  c.beginPath();
  c.ellipse(0, 0, 31, 61, 0, 0, Math.PI * 2);
  c.stroke();
  c.setLineDash([]);
  // Poseidon's trident.
  c.strokeStyle = "#f6cf6a";
  c.lineWidth = 4.5;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(0, 34);
  c.lineTo(0, -30);
  c.moveTo(-12, -24);
  c.quadraticCurveTo(-12, -6, 0, -4);
  c.quadraticCurveTo(12, -6, 12, -24);
  c.stroke();
  c.fillStyle = "#f6cf6a";
  for (const px of [-12, 0, 12]) {
    c.beginPath();
    c.moveTo(px - 4, px === 0 ? -30 : -24);
    c.lineTo(px, px === 0 ? -40 : -34);
    c.lineTo(px + 4, px === 0 ? -30 : -24);
    c.fill();
  }
  // Light across the rim, and a flash on a block.
  c.strokeStyle = `rgba(255,248,220,${0.35 + 0.65 * fx.shieldFlash})`;
  c.lineWidth = 3;
  c.beginPath();
  c.ellipse(0, 0, 45, 87, 0, -Math.PI * 0.9, -Math.PI * 0.35);
  c.stroke();
  if (fx.shieldFlash > 0) {
    c.fillStyle = `rgba(255,240,200,${0.45 * fx.shieldFlash})`;
    c.beginPath();
    c.ellipse(0, 0, 46, 88, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  void s;
  void t;
}

function drawPops(c: CanvasRenderingContext2D, fx: StraitFx, real: number, still: boolean) {
  for (const p of fx.pops) {
    const k = (real - p.born) / 1000;
    c.save();
    c.globalAlpha = k < 0.1 ? k / 0.1 : 1 - Math.max(0, k - 0.6) / 0.4;
    c.translate(p.at.x, p.at.y - (still ? 0 : k * 30));
    const pop = p.big && !still ? 1 + 0.25 * (1 - Math.min(1, k * 6)) : 1;
    c.scale(pop, pop);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `700 ${p.big ? 40 : 30}px "Cinzel Variable", "Cinzel", serif`;
    c.lineWidth = 6;
    c.strokeStyle = "rgba(10,6,0,0.75)";
    c.strokeText(p.text.toUpperCase(), 0, 0);
    c.shadowColor = p.color;
    c.shadowBlur = 16;
    c.fillStyle = p.color;
    c.fillText(p.text.toUpperCase(), 0, 0);
    c.shadowBlur = 0;
    c.font = `600 ${p.big ? 26 : 22}px "Inter Variable", system-ui, sans-serif`;
    c.strokeText(p.sub, 0, 36);
    c.fillStyle = "#fff4d6";
    c.fillText(p.sub, 0, 36);
    c.restore();
  }
}
