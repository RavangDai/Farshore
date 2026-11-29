"use client";
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { tierOf, type Action, type StraitState } from "../../../lib/encounters/mythic";
import { environmentUrl } from "../../../lib/assets/manifest";
import { imageFor, sprite, useTrialAssets } from "../../../lib/assets/preload";
import {
  EdgeWatch,
  Particles,
  Rain,
  Shake,
  aura,
  boltPath,
  cachedLayer,
  clamp,
  clamp01,
  drawSprite,
  glowDot,
  hash,
  lerp,
  strokeBolt,
  useSceneLoop,
  withAlpha,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";

/**
 * Scylla & Charybdis as a boss encounter: six serpent heads on the cliff, the
 * whirlpool dragging at the stern, a rocking ship with a bronze shield on a
 * swinging arm, rain, lightning and spray.
 *
 * The engine (`StraitState`) is the only source of truth. It works in an
 * 800 x 400 field; this view maps that field onto the painted strait, so the
 * shield's on-screen height is exactly its parry window and its bronze boss
 * is the perfect-parry zone.
 */

const FIELD = { w: 800, h: 400 };
const TOP = 150, SPAN = 1.6;
/** The field's x on screen: the strait runs from the vortex (left) to the crag, leaving the right fifth to the hydra. */
const fieldX = (x: number, w: number) => w * (0.04 + (0.78 * x) / FIELD.w);
/**
 * Each head's place on the crag: a sideways offset (logical units, deeper
 * into the rock) and a size. Deeper heads are smaller and darker, so the six
 * read as a cluster with depth rather than a column.
 */
const HEADS = [
  { dx: 70, k: 0.84 },
  { dx: 0, k: 1 },
  { dx: 130, k: 0.76 },
  { dx: 24, k: 1.06 },
  { dx: 110, k: 0.8 },
  { dx: 6, k: 1.1 },
];
const HEAD_ORDER = [2, 4, 0, 1, 3, 5];
const sy = (y: number) => TOP + y * SPAN;
const fieldY = (screenY: number) => (screenY - TOP) / SPAN;
const PARRY_WINDOW = [58, 47, 37];
const WARNING = [950, 800, 650];
const HEAD_TINTS = ["none", "hue-rotate(-14deg) saturate(1.2)", "hue-rotate(18deg) brightness(0.9)", "none", "hue-rotate(-24deg) brightness(0.95)", "hue-rotate(10deg) saturate(1.15)"];

type Float = { text: string; x: number; y: number; born: number; color: string; big: boolean };
type HeadFx = { lunge: number; flinch: number; charge: number };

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
  const latest = useRef(state);
  latest.current = state;
  const shakeRef = useRef(shake);
  shakeRef.current = shake;
  const fx = useRef({
    particles: new Particles(520),
    rain: new Rain(quality === "cinematic" ? 420 : 220),
    shake: new Shake(),
    edges: new EdgeWatch(),
    heads: Array.from({ length: 6 }, (): HeadFx => ({ lunge: 0, flinch: 0, charge: 0 })),
    floats: [] as Float[],
    flash: 0,
    bolt: null as null | { points: [number, number][]; born: number },
    nextBolt: 2500,
    hullFlash: 0,
    reflected: new Map<number, number>(),
    strikeCount: 0,
  });

  useSceneLoop(canvas, { paused, still, effects, quality }, frame => drawStrait(frame, latest.current, fx.current, shakeRef.current), onReady);

  const s = state;
  const hull = 5 - s.hits;

  function aimAt(e: ReactPointerEvent<HTMLDivElement>) {
    if (!active) return;
    const r = e.currentTarget.getBoundingClientRect();
    const y = ((e.clientY - r.top) / r.height) * 900;
    act({ type: "paddle", y: clamp(fieldY(y), 38, 362) });
  }

  return (
    <div className="sc-scene sc-strait">
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
      <div
        className="sc-aim-zone"
        role="slider"
        aria-label="Shield height. Drag, or use Up and Down."
        aria-valuemin={38}
        aria-valuemax={362}
        aria-valuenow={Math.round(s.paddle)}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          aimAt(e);
        }}
        onPointerMove={e => {
          if (e.buttons) aimAt(e);
        }}
      />

      <div className="sc-top sc-strait-top">
        <div className="sc-hull" data-low={hull <= 2 || undefined}>
          <span className="sc-label">Hull</span>
          <span className="sc-hull-pips" role="meter" aria-label="Hull" aria-valuemin={0} aria-valuemax={5} aria-valuenow={hull}>
            {Array.from({ length: 5 }, (_, i) => (
              <i key={i} data-on={i < hull || undefined} />
            ))}
          </span>
          <b>{hull}/5</b>
        </div>
        <div className="sc-vortex" data-danger={s.boat < 22 || undefined}>
          <span className="sc-label">Distance from Charybdis</span>
          <span className="sc-gauge" role="meter" aria-label="Distance from the vortex" aria-valuemin={0} aria-valuemax={85} aria-valuenow={Math.round(s.boat)}>
            <i style={{ width: `${(s.boat / 85) * 100}%` }} />
          </span>
          <b>{Math.round(s.boat * 4)} m</b>
        </div>
      </div>

      <button
        className="sc-row"
        data-held={s.rowing || undefined}
        disabled={!active}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          act({ type: "row", held: true });
        }}
        onPointerUp={() => act({ type: "row", held: false })}
        onPointerCancel={() => act({ type: "row", held: false })}
        onLostPointerCapture={() => act({ type: "row", held: false })}
        onKeyDown={e => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            act({ type: "row", held: true });
          }
        }}
        onKeyUp={e => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            act({ type: "row", held: false });
          }
        }}
        onBlur={() => act({ type: "row", held: false })}
      >
        <span>{s.rowing ? "Rowing" : "Hold to row"}</span>
        <kbd>Space</kbd>
      </button>
      <div className="sc-shield-nudge" aria-hidden="true">
        <button tabIndex={-1} disabled={!active} onClick={() => act({ type: "paddle", y: s.paddle - 40 })}>▲</button>
        <button tabIndex={-1} disabled={!active} onClick={() => act({ type: "paddle", y: s.paddle + 40 })}>▼</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

type StraitFx = {
  particles: Particles;
  rain: Rain;
  shake: Shake;
  edges: EdgeWatch;
  heads: HeadFx[];
  floats: Float[];
  flash: number;
  bolt: null | { points: [number, number][]; born: number };
  nextBolt: number;
  hullFlash: number;
  reflected: Map<number, number>;
  strikeCount: number;
};

function headMouth(i: number, w: number) {
  return { x: fieldX(752, w) + HEADS[i].dx, y: sy(50 + i * 60) };
}
/** Where a strike is drawn: from its head's real mouth, converging on the engine's path by the shield. */
function strikeX(a: { x: number; head: number; reflected: boolean }, w: number) {
  const travel = a.reflected ? clamp01((a.x - 300) / 455) : clamp01((752 - a.x) / 452);
  return fieldX(a.x, w) + HEADS[a.head].dx * (a.reflected ? travel : 1 - travel);
}

function drawStrait(f: SceneFrame, s: StraitState, fx: StraitFx, shakeStrength: number) {
  const { c, w, h, t, dt } = f;
  const sx = (x: number) => fieldX(x, w);
  const tier = tierOf(s.difficulty);
  const progress = clamp01(s.elapsed / s.duration);
  const storm = 0.45 + progress * 0.55;
  const shieldX = sx(300);
  const shieldY = sy(s.paddle);

  // --- Events --------------------------------------------------------------
  const parried = fx.edges.rise("successes", s.successes);
  const gained = fx.edges.rise("score", s.score);
  if (parried > 0) {
    const perfect = gained >= 200;
    fx.particles.burst(perfect ? 46 : 26, f.fx || 0.4, () => ({ kind: "spark", x: shieldX + 20, y: shieldY + (Math.random() - 0.5) * 40, vx: 60 + Math.random() * 380, vy: (Math.random() - 0.5) * 420, life: 0.4 + Math.random() * 0.5, size: 5 + Math.random() * 7, color: perfect ? "#fff2b0" : "#ffcf6a", drag: 2.2, gravity: 300 }));
    fx.floats.push({ text: perfect ? "Perfect parry!" : "Parry!", x: shieldX + 60, y: shieldY - 70, born: t, color: perfect ? "#fff0b5" : "#ffd27a", big: perfect });
    fx.shake.add(perfect ? 0.35 : 0.2);
    fx.flash = Math.max(fx.flash, perfect ? 0.35 : 0.15);
  }
  if (fx.edges.rise("hits", s.hits) > 0) {
    const ship = shipPose(s, w, h, t, f.still);
    fx.particles.burst(34, f.fx || 0.4, () => ({ kind: "spark", x: ship.x + (Math.random() - 0.2) * ship.size * 0.6, y: ship.water - ship.size * 0.2, vx: (Math.random() - 0.3) * 300, vy: -100 - Math.random() * 260, life: 0.6 + Math.random() * 0.5, size: 4 + Math.random() * 5, color: "#ff8a5a", gravity: 520, drag: 0.8 }));
    fx.particles.burst(22, f.fx || 0.4, () => ({ kind: "foam", x: ship.x + (Math.random() - 0.5) * ship.size * 0.7, y: ship.water, vx: (Math.random() - 0.5) * 120, vy: -80 - Math.random() * 160, life: 0.9, size: 14 + Math.random() * 18, color: "#d8ecf2", gravity: 320 }));
    fx.floats.push({ text: "Hull struck", x: ship.x, y: ship.water - ship.size * 0.95, born: t, color: "#ff9b85", big: false });
    fx.shake.add(0.7);
    fx.hullFlash = 1;
  }
  // A new strike leaves a head: it lunges.
  if (s.strikes.length > fx.strikeCount) {
    const newest = s.strikes[s.strikes.length - 1];
    if (newest && !newest.reflected) fx.heads[newest.head].lunge = 1;
  }
  fx.strikeCount = s.strikes.length;
  // A reflected strike that has left the field struck its head: it flinches.
  const reflectedNow = new Map<number, number>();
  for (const a of s.strikes) if (a.reflected) reflectedNow.set(a.head, (reflectedNow.get(a.head) ?? 0) + 1);
  for (const [head, n] of fx.reflected) {
    if ((reflectedNow.get(head) ?? 0) < n) {
      fx.heads[head].flinch = 1;
      const m = headMouth(head, w);
      fx.particles.burst(18, f.fx || 0.4, () => ({ kind: "spark", x: m.x + 30, y: m.y, vx: Math.random() * 260, vy: (Math.random() - 0.5) * 300, life: 0.5, size: 6, color: "#ffe08a", drag: 2 }));
    }
  }
  fx.reflected = reflectedNow;

  // --- Decay ---------------------------------------------------------------
  for (const hd of fx.heads) {
    hd.lunge = Math.max(0, hd.lunge - dt * 2.4);
    hd.flinch = Math.max(0, hd.flinch - dt * 1.8);
  }
  fx.flash = Math.max(0, fx.flash - dt * 2.5);
  fx.hullFlash = Math.max(0, fx.hullFlash - dt * 1.5);
  fx.floats = fx.floats.filter(fl => t - fl.born < 1300);
  fx.particles.update(dt);
  const wind = -0.55 - progress * 0.3;
  fx.rain.update(w, h, dt, wind, f.fx * storm);
  // Lightning: more often as the strait closes in.
  if (!f.still && f.fx > 0) {
    fx.nextBolt -= dt * 1000;
    if (fx.nextBolt <= 0) {
      const x = w * (0.12 + Math.random() * 0.55);
      fx.bolt = { points: boltPath(x, -10, x + (Math.random() - 0.5) * 220, h * (0.3 + Math.random() * 0.15), 160, t), born: t };
      fx.flash = Math.max(fx.flash, 0.5);
      fx.nextBolt = lerp(6500, 2200, progress) * (0.6 + Math.random() * 0.8);
    }
  }

  const shake = fx.shake.offset(t, dt || 0.016, shakeStrength * (f.still ? 0 : 1), 16);
  c.save();
  c.translate(shake.x, shake.y);
  c.rotate(shake.r);

  // --- Sky -----------------------------------------------------------------
  const horizon = h * 0.5;
  drawSky(f, horizon, storm);
  if (fx.bolt && t - fx.bolt.born < 380) strokeBolt(c, fx.bolt.points, 1 - (t - fx.bolt.born) / 380, 2.6);

  // Far sea.
  const amp = 1 + storm * 0.6;
  seaBand(f, horizon + 4, 5 * amp, 150, 0.0006, "#1b3a4c", "#0a1a24", 0.1);
  seaBand(f, horizon + 34, 8 * amp, 210, -0.0008, "#163848", "#08161f", 0.16);

  // Scylla's crag on the right, rim-lit by lightning.
  drawCrag(f, horizon, fx.flash);

  seaBand(f, h * 0.6, 10 * amp, 250, 0.0011, "#1a4656", "#071720", 0.22);
  seaChop(f, h * 0.52, h * 0.98, storm);

  // --- The six heads ---------------------------------------------------------
  // The deepest heads first, so nearer heads and their necks overlap them.
  for (const i of HEAD_ORDER) drawHead(f, s, fx, i, tier);

  // --- Charybdis -------------------------------------------------------------
  const vortex = vortexAt(w, h);
  const pull = clamp01((s.pull - 2) / 14);
  drawWhirlpool(f, vortex.x, vortex.y, h * (0.3 + progress * 0.05 + pull * 0.03), pull, s.rowing);

  // --- The ship, its arm and the shield ----------------------------------------
  const ship = shipPose(s, w, h, t, f.still);
  drawShip(f, s, ship, shieldX, shieldY, fx.hullFlash);

  // Telegraph: the aimed head's line of fire and where it will cross the shield's plane.
  if (s.telegraph > 0) {
    const total = WARNING[tier];
    const k = clamp01(1 - s.telegraph / total);
    const m = headMouth(s.head, w);
    const ty = sy(s.targetY);
    c.save();
    c.setLineDash([14, 12]);
    c.lineDashOffset = -t * 0.12;
    c.strokeStyle = withAlpha("#ffcf6a", 0.45 + k * 0.4);
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(m.x - 10, m.y);
    c.quadraticCurveTo(lerp(m.x, shieldX, 0.5), lerp(m.y, ty, 0.5) - 40, shieldX + 16, ty);
    c.stroke();
    c.setLineDash([]);
    // Target sigil on the shield's plane.
    c.translate(shieldX + 16, ty);
    c.rotate(t * 0.004);
    c.strokeStyle = withAlpha("#ffcf6a", 0.8);
    c.lineWidth = 3;
    for (let q = 0; q < 4; q++) {
      c.beginPath();
      c.arc(0, 0, 30 - k * 8, q * (Math.PI / 2) + 0.2, q * (Math.PI / 2) + 1.2);
      c.stroke();
    }
    c.restore();
    glowDot(c, shieldX + 16, ty, 34, "#ffb347", 0.35 + k * 0.45);
  }

  // Strikes in flight: breath of violet fire, or gold once turned back.
  for (const a of s.strikes) {
    const x = strikeX(a, w), y = sy(a.y);
    const col = a.reflected ? "#ffd36b" : "#c45bff";
    const speed = Math.hypot(a.vx, a.vy) || 1;
    const dx = (-a.vx / speed), dy = (-a.vy * SPAN / speed);
    c.globalCompositeOperation = "lighter";
    for (let k = 0; k < 9; k++) {
      const d = k * 16;
      glowDot(c, x + dx * d * 2, y + dy * d, (26 - k * 2.2) * (a.reflected ? 0.9 : 1), col, 0.55 - k * 0.05);
    }
    glowDot(c, x, y, 44, col, 0.5);
    glowDot(c, x, y, 16, "#ffffff", 0.9);
    c.globalCompositeOperation = "source-over";
    if (f.fx > 0 && Math.random() < 0.5 * f.fx) fx.particles.emit({ kind: "glow", x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 16, vx: -a.vx * 0.2, vy: (Math.random() - 0.5) * 40, life: 0.45, size: 9, color: col });
  }

  // Front waves over the hull and the vortex's lip.
  seaBand(f, h * 0.875, 14 * amp, 300, 0.0014, "#1d5466", "#061218", 0.32);

  // Spray off the bow and the crag.
  if (f.fx > 0 && !f.still) {
    if (Math.random() < 0.3 * f.fx * storm) fx.particles.emit({ kind: "drop", x: ship.x + ship.size * 0.55, y: ship.water - 6, vx: 80 + Math.random() * 160, vy: -160 - Math.random() * 180, life: 0.8, size: 2 + Math.random() * 2, color: "#e2f0f4", gravity: 520 });
    if (Math.random() < 0.3 * f.fx) fx.particles.emit({ kind: "drop", x: w * (0.82 + Math.random() * 0.16), y: h * (0.62 + Math.random() * 0.2), vx: -60 - Math.random() * 140, vy: -220 - Math.random() * 220, life: 1.1, size: 2 + Math.random() * 2, color: "#d8eaf0", gravity: 420 });
    if (s.rowing && Math.random() < 0.6 * f.fx) fx.particles.emit({ kind: "drop", x: ship.x - ship.size * (0.2 + Math.random() * 0.5), y: ship.water + 2, vx: -120 - Math.random() * 90, vy: -90 - Math.random() * 80, life: 0.6, size: 2 + Math.random() * 1.5, color: "#e8f6f8", gravity: 420 });
  }
  fx.particles.draw(c);

  // Rain over everything.
  if (f.fx > 0) fx.rain.draw(c, wind);

  // Floating words: parries and hull strikes.
  for (const fl of fx.floats) {
    const k = (t - fl.born) / 1300;
    c.save();
    c.globalAlpha = k < 0.1 ? k / 0.1 : 1 - Math.max(0, k - 0.6) / 0.4;
    c.translate(fl.x, fl.y - k * 40);
    const scale = 1 + (fl.big ? 0.25 : 0) * (1 - Math.min(1, k * 5));
    c.scale(scale, scale);
    c.font = `700 ${fl.big ? 46 : 36}px "Cinzel Variable", "Cinzel", serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.shadowColor = fl.color;
    c.shadowBlur = 18;
    c.lineWidth = 5;
    c.strokeStyle = "rgba(20,10,0,0.75)";
    c.strokeText(fl.text, 0, 0);
    c.fillStyle = fl.color;
    c.fillText(fl.text, 0, 0);
    c.restore();
  }

  // Lightning flash and hull-hit red.
  if (fx.flash > 0) {
    c.fillStyle = `rgba(200,220,255,${fx.flash * 0.35})`;
    c.fillRect(-40, -40, w + 80, h + 80);
  }
  if (fx.hullFlash > 0) {
    const g = c.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, h);
    g.addColorStop(0, "rgba(200,30,20,0)");
    g.addColorStop(1, `rgba(200,30,20,${fx.hullFlash * 0.45})`);
    c.fillStyle = g;
    c.fillRect(-40, -40, w + 80, h + 80);
  }
  c.restore();
}

function drawSky(f: SceneFrame, horizon: number, storm: number) {
  const { c, w, h, t } = f;
  const g = c.createLinearGradient(0, 0, 0, horizon + 40);
  g.addColorStop(0, "#070b16");
  g.addColorStop(0.55, "#16233a");
  g.addColorStop(1, "#2a3a52");
  c.fillStyle = g;
  c.fillRect(-40, -40, w + 80, horizon + 80);
  // The painted strait's storm sky and its temple cliffs, far and hazed.
  const plate = imageFor(environmentUrl("scylla"));
  if (plate) {
    c.save();
    c.globalAlpha = 0.85;
    const drift = f.still ? 0 : Math.sin(t / 14000) * 0.02;
    // Only the left half of the painting: its right half holds painted
    // serpents, and the six here are the living ones.
    c.beginPath();
    c.rect(-40, -40, w * 0.86 + 40, horizon + 70);
    c.clip();
    const crop = { sx: plate.width * (0.02 + drift), sy: 0, sw: plate.width * 0.46, sh: plate.height * 0.56 };
    c.drawImage(plate, crop.sx, crop.sy, crop.sw, crop.sh, -30, -40, w * 0.9 + 30, horizon + 80);
    c.restore();
    const veil = c.createLinearGradient(0, 0, 0, horizon + 40);
    veil.addColorStop(0, `rgba(5,9,18,${0.25 + storm * 0.2})`);
    veil.addColorStop(1, "rgba(18,30,46,0.35)");
    c.fillStyle = veil;
    c.fillRect(-40, -40, w + 80, horizon + 80);
  }
  // Rolling cloud shadow.
  c.globalAlpha = 0.35 * storm;
  for (let i = 0; i < 7; i++) {
    const x = ((hash(i * 3.3) * w + (f.still ? 0 : t * (0.006 + hash(i) * 0.01))) % (w + 600)) - 300;
    const y = horizon * (0.1 + hash(i * 1.7) * 0.6);
    const r = 180 + hash(i * 8.1) * 220;
    const cg = c.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, "rgba(4,6,12,0.9)");
    cg.addColorStop(1, "rgba(4,6,12,0)");
    c.fillStyle = cg;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  c.globalAlpha = 1;
}

function drawCrag(f: SceneFrame, horizon: number, flash: number) {
  const { c, w, h } = f;
  const pts: [number, number][] = [[w * 0.84, h], [w * 0.82, h * 0.74], [w * 0.85, h * 0.58], [w * 0.83, h * 0.44], [w * 0.87, h * 0.3], [w * 0.86, h * 0.2], [w * 0.9, h * 0.1], [w * 0.93, -20], [w + 40, -20], [w + 40, h]];
  const rock = cachedLayer("scylla-rock", 512, 1024, paintRock);
  c.save();
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.clip();
  c.drawImage(rock, w * 0.8, -20, w * 0.22, h + 40);
  // Light from the open strait on the seaward face, darker inland.
  const g = c.createLinearGradient(w * 0.82, 0, w, 0);
  g.addColorStop(0, "rgba(120,150,180," + (0.08 + flash * 0.3) + ")");
  g.addColorStop(0.35, "rgba(5,8,12,0.1)");
  g.addColorStop(1, "rgba(3,5,8,0.75)");
  c.fillStyle = g;
  c.fillRect(w * 0.8, -20, w * 0.22, h + 40);
  c.restore();
  // Rim light down the seaward edge.
  c.strokeStyle = "rgba(150,185,220," + (0.2 + flash * 0.6) + ")";
  c.lineWidth = 2;
  c.beginPath();
  pts.slice(0, 8).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.stroke();
  // Haze between the crag and the sea.
  const haze = c.createLinearGradient(0, horizon - 40, 0, horizon + 120);
  haze.addColorStop(0, "rgba(40,60,80,0)");
  haze.addColorStop(0.5, "rgba(60,85,105,0.22)");
  haze.addColorStop(1, "rgba(40,60,80,0)");
  c.fillStyle = haze;
  c.fillRect(-40, horizon - 40, w + 80, 160);
}

/** A faceted, wet basalt texture, painted once. */
function paintRock(g: CanvasRenderingContext2D, lw: number, lh: number) {
  const base = g.createLinearGradient(0, 0, 0, lh);
  base.addColorStop(0, "#232c36");
  base.addColorStop(1, "#11171d");
  g.fillStyle = base;
  g.fillRect(0, 0, lw, lh);
  for (let i = 0; i < 520; i++) {
    const x = hash(i * 1.31) * lw, y = hash(i * 2.77) * lh, r = 14 + hash(i * 4.13) * 70;
    const sides = 4 + Math.floor(hash(i * 5.9) * 3);
    const tone = 24 + Math.floor(hash(i * 7.1) * 46);
    g.fillStyle = "rgba(" + tone + "," + (tone + 8) + "," + (tone + 18) + "," + (0.25 + hash(i * 8.3) * 0.35) + ")";
    g.beginPath();
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + hash(i + k) * 0.8;
      const rr = r * (0.6 + hash(i * 3 + k) * 0.5);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.7;
      if (k) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(150,175,200," + (0.05 + hash(i * 9.1) * 0.08) + ")";
    g.lineWidth = 1.5;
    g.stroke();
  }
  g.strokeStyle = "rgba(0,0,0,0.45)";
  for (let i = 0; i < 160; i++) {
    const x = hash(i * 11.3) * lw, y = hash(i * 13.7) * lh;
    g.lineWidth = 1 + hash(i) * 2.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (hash(i * 3.3) - 0.5) * 60, y + 20 + hash(i * 5.5) * 60);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    const x = hash(i * 17.1) * lw;
    const grad = g.createLinearGradient(x, 0, x + 6, 0);
    grad.addColorStop(0, "rgba(160,190,210,0)");
    grad.addColorStop(0.5, "rgba(160,190,210,0.07)");
    grad.addColorStop(1, "rgba(160,190,210,0)");
    g.fillStyle = grad;
    g.fillRect(x, hash(i * 3.1) * lh * 0.5, 6, lh * (0.3 + hash(i) * 0.5));
  }
}

function seaBand(f: SceneFrame, y0: number, amp: number, len: number, speed: number, top: string, bottom: string, foam: number) {
  const { c, w, h, t } = f;
  const phase = f.still ? 0 : t * speed;
  const at = (x: number) => y0 + amp * Math.sin((x / len) * Math.PI * 2 + phase * 6) + amp * 0.45 * Math.sin((x / (len * 0.43)) * Math.PI * 2 - phase * 9 + 1.3);
  const g = c.createLinearGradient(0, y0 - amp, 0, y0 + 220);
  g.addColorStop(0, top);
  g.addColorStop(0.18, bottom);
  g.addColorStop(1, "#03090d");
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(-40, h + 40);
  for (let x = -40; x <= w + 40; x += 16) c.lineTo(x, at(x));
  c.lineTo(w + 40, h + 40);
  c.closePath();
  c.fill();
  // Foam on the crests.
  if (foam > 0) {
    c.strokeStyle = `rgba(215,235,240,${foam})`;
    c.lineWidth = 2;
    c.beginPath();
    let drawing = false;
    for (let x = -40; x <= w + 40; x += 8) {
      const y = at(x);
      const crest = at(x - 8) > y && at(x + 8) >= y - 0.5;
      if (crest || (drawing && Math.abs(at(x) - at(x - 8)) < amp * 0.12)) {
        if (!drawing) c.moveTo(x, y);
        else c.lineTo(x, y);
        drawing = true;
      } else drawing = false;
    }
    c.stroke();
  }
}

/** Choppy wavelets over the open water: short glinting arcs, larger toward the viewer. */
function seaChop(f: SceneFrame, top: number, bottom: number, storm: number) {
  const { c, w, t } = f;
  if (f.fx <= 0) return;
  c.save();
  c.lineCap = "round";
  const n = Math.round(150 * f.fx);
  for (let i = 0; i < n; i++) {
    const k = hash(i * 3.7);
    const y = lerp(top, bottom, k * k);
    const size = lerp(6, 34, k);
    const drift = f.still ? 0 : t * (0.01 + k * 0.03);
    const x = ((hash(i * 9.1) * (w + 200) - drift) % (w + 200) + (w + 200)) % (w + 200) - 100;
    const life = f.still ? 0.6 : 0.5 + 0.5 * Math.sin(t / (500 + hash(i) * 700) + i);
    c.globalAlpha = life * (0.12 + storm * 0.12) * (0.4 + k * 0.6);
    c.strokeStyle = k > 0.6 ? "#bfe2ea" : "#7fb3c2";
    c.lineWidth = lerp(1, 2.6, k);
    c.beginPath();
    c.moveTo(x - size, y);
    c.quadraticCurveTo(x, y - size * 0.28, x + size, y);
    c.stroke();
  }
  c.restore();
}

function drawWhirlpool(f: SceneFrame, x: number, y: number, size: number, pull: number, rowing: boolean) {
  const { c, t } = f;
  const pool = sprite("whirlpool");
  const spin = f.still ? 0 : (t / 1000) * (0.9 + pull * 1.8);
  c.save();
  c.translate(x, y);
  c.scale(1, 0.36);
  // The throat: a dark well.
  const throat = c.createRadialGradient(0, 0, 0, 0, 0, size * 0.9);
  throat.addColorStop(0, "rgba(0,4,8,0.95)");
  throat.addColorStop(0.35, "rgba(4,30,40,0.6)");
  throat.addColorStop(1, "rgba(10,50,60,0)");
  c.fillStyle = throat;
  c.beginPath();
  c.arc(0, 0, size * 0.95, 0, Math.PI * 2);
  c.fill();
  if (pool) {
    for (const [k, alpha, dir] of [[1.12, 0.5, 1], [0.92, 0.95, 1], [0.6, 0.8, 1.6]] as const) {
      c.save();
      c.rotate(-spin * dir);
      c.globalAlpha = alpha;
      c.drawImage(pool, -size * k, -size * k, size * 2 * k, size * 2 * k);
      c.restore();
    }
  }
  // Spiral foam streaks.
  c.strokeStyle = "rgba(220,240,245,0.35)";
  c.lineWidth = 3;
  for (let arm = 0; arm < 4; arm++) {
    c.beginPath();
    for (let k = 0; k <= 30; k++) {
      const u = k / 30;
      const a = -spin * 1.3 + arm * (Math.PI / 2) + u * 4.2;
      const r = size * (1.1 - u * 0.95);
      if (k) c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.stroke();
  }
  c.restore();
  // Charybdis' pull shown as a cold glow that swells with the undertow.
  glowDot(c, x, y, size * (0.5 + pull * 0.3), "#2fd7e0", (0.12 + pull * 0.3) * (rowing ? 0.8 : 1));
}

/** Charybdis sits at the far left of the strait. */
function vortexAt(w: number, h: number) {
  return { x: w * 0.0, y: h * 0.8 };
}

function shipPose(s: StraitState, w: number, h: number, t: number, still: boolean) {
  const size = h * 0.32;
  // The engine's distance from the vortex (0-85) spans the open water between
  // the whirlpool's throat and the shield's reach, so being pulled in shows.
  const x = lerp(vortexAt(w, h).x + w * 0.09, fieldX(300, w) - size * 0.62, clamp01(s.boat / 85));
  const near = clamp01(1 - s.boat / 30);
  const bob = still ? 0 : Math.sin(t / 820) * 7 + Math.sin(t / 1900) * 4;
  const roll = still ? 0 : Math.sin(t / 1100) * 0.045 + Math.sin(t / 2600) * 0.02 - near * 0.12;
  return { x, water: h * 0.81 + bob, size, roll, near };
}

function drawShip(f: SceneFrame, s: StraitState, ship: ReturnType<typeof shipPose>, shieldX: number, shieldY: number, hullFlash: number) {
  const { c, t, h } = f;
  const img = sprite("ship");
  const shield = sprite("shield");
  const tier = tierOf(s.difficulty);
  const shipW = img ? (img.width / img.height) * ship.size : ship.size * 1.1;

  // Pulled toward the vortex, the hull trails a streak of foam into it.
  if (ship.near > 0.05) {
    const v = vortexAt(f.w, f.h);
    c.save();
    c.globalAlpha = ship.near * 0.5;
    c.strokeStyle = "#cfe6ee";
    c.lineWidth = 3;
    c.setLineDash([16, 10]);
    c.lineDashOffset = f.still ? 0 : t * 0.1;
    c.beginPath();
    c.moveTo(ship.x - shipW * 0.4, ship.water + 4);
    c.quadraticCurveTo((ship.x + v.x) / 2, ship.water + 26, v.x + 30, v.y);
    c.stroke();
    c.restore();
  }
  // Wake.
  c.globalAlpha = 0.4;
  c.fillStyle = "#dceef3";
  c.beginPath();
  c.ellipse(ship.x - shipW * 0.1, ship.water + 6, shipW * 0.55, 8, 0, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = 1;

  // Ship, rocking about its waterline.
  c.save();
  c.translate(ship.x, ship.water);
  c.rotate(ship.roll);
  if (img) {
    c.drawImage(img, -shipW / 2, -ship.size * 0.86, shipW, ship.size);
    if (hullFlash > 0) {
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = hullFlash * 0.6;
      const glow = aura(img, "ship", "#ff4a2a", 6);
      const scale = ship.size / img.height;
      c.drawImage(glow, -shipW / 2 - 12 * scale, -ship.size * 0.86 - 12 * scale, glow.width * scale, glow.height * scale);
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
    }
  }
  // Odysseus at the arm's winch.
  const hero = sprite("odysseus-stand");
  if (hero) drawSprite(c, hero, shipW * 0.12, -ship.size * 0.3, ship.size * 0.3, { flip: false });
  // Stern torch.
  glowDot(c, -shipW * 0.34, -ship.size * 0.36, 26 + (f.still ? 0 : Math.sin(t / 90) * 3), "#ffae4a", 0.75);
  c.restore();

  // The arm: two bronze beams from the prow mount to the shield.
  const base = { x: ship.x + shipW * 0.28, y: ship.water - ship.size * 0.3 };
  const hand = { x: shieldX - 22, y: shieldY };
  const dist = Math.hypot(hand.x - base.x, hand.y - base.y);
  const L = Math.max(dist * 0.58, 120);
  const mid = { x: (base.x + hand.x) / 2, y: (base.y + hand.y) / 2 };
  const bend = Math.sqrt(Math.max(0, L * L - (dist / 2) ** 2));
  const nx = -(hand.y - base.y) / (dist || 1), ny = (hand.x - base.x) / (dist || 1);
  const elbow = { x: mid.x + nx * bend * -1, y: mid.y + ny * bend * -1 };
  if (elbow.y > base.y + 40) { elbow.x = mid.x - nx * bend * -1; elbow.y = mid.y - ny * bend * -1; }
  c.lineCap = "round";
  for (const [width, color] of [[16, "#3a2410"], [10, "#b07a34"], [3, "#f0cf8a"]] as const) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(base.x, base.y);
    c.lineTo(elbow.x, elbow.y);
    c.lineTo(hand.x, hand.y);
    c.stroke();
  }
  for (const p of [base, elbow]) {
    c.fillStyle = "#d9a956";
    c.beginPath();
    c.arc(p.x, p.y, 9, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#5a3812";
    c.beginPath();
    c.arc(p.x, p.y, 4, 0, Math.PI * 2);
    c.fill();
  }

  // The shield: its height is the parry window, its boss the perfect zone.
  const window = PARRY_WINDOW[tier] * SPAN;
  const sh = window * 2 * 1.04;
  const sw = shield ? (shield.width / shield.height) * sh : sh * 0.6;
  if (shield) {
    if (f.fx > 0) {
      const a = aura(shield, "shield", "#ffcf6a", 8);
      const scale = sh / shield.height;
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = 0.35;
      c.drawImage(a, shieldX - sw / 2 - 16 * scale, shieldY - sh / 2 - 16 * scale, a.width * scale, a.height * scale);
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
    }
    c.drawImage(shield, shieldX - sw / 2, shieldY - sh / 2, sw, sh);
  } else {
    c.fillStyle = "#b8873c";
    c.fillRect(shieldX - sw / 2, shieldY - sh / 2, sw, sh);
  }
  // Perfect zone: the boss, ringed.
  const perfect = 12 * SPAN;
  c.strokeStyle = "rgba(255,240,190,0.7)";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(shieldX, shieldY, perfect, 0, Math.PI * 2);
  c.stroke();
  glowDot(c, shieldX, shieldY, perfect * 1.6, "#ffe9a8", 0.35);
  void h;
}

function drawHead(f: SceneFrame, s: StraitState, fx: StraitFx, i: number, tier: number) {
  const { c, w, h, t } = f;
  const img = sprite("scylla-head");
  const hd = fx.heads[i];
  const m = headMouth(i, w);
  const aiming = s.telegraph > 0 && s.head === i;
  const total = WARNING[tier];
  const wind = aiming ? clamp01(1 - s.telegraph / total) : 0;
  hd.charge = wind;
  // Idle: each head breathes and weaves on its own rhythm.
  const idleX = f.still ? 0 : Math.sin(t / (1100 + i * 173) + i * 1.9) * 9;
  const idleY = f.still ? 0 : Math.sin(t / (870 + i * 131) + i * 0.7) * 11;
  // Rear back while aiming, lunge on release, recoil when struck by its own fire.
  const rear = wind * 44;
  const lunge = Math.sin(hd.lunge * Math.PI) * 60;
  const flinch = Math.sin(hd.flinch * Math.PI) * 50;
  const ox = idleX + rear - lunge + flinch;
  const oy = idleY - wind * 22 + flinch * 0.3;
  const size = h * 0.235 * HEADS[i].k;
  const sw = img ? (img.width / img.height) * size : size;
  const mouth = { x: m.x + ox, y: m.y + oy };
  const origin = { x: mouth.x - 0.12 * sw, y: mouth.y - 0.46 * size };
  const joint = { x: origin.x + 0.44 * sw, y: origin.y + 0.96 * size };

  // Neck: a tapering S-curve from the sea at the foot of the crag up to the head.
  const sway = f.still ? 0 : Math.sin(t / (1500 + i * 120) + i) * 16;
  drawNeck(c, [
    { x: joint.x + w * 0.05 + HEADS[i].dx * 0.5, y: h + 60 },
    { x: joint.x + w * 0.09 + sway, y: lerp(h, joint.y, 0.38) },
    { x: joint.x + w * 0.015 - sway * 0.6, y: lerp(h, joint.y, 0.78) + 20 },
    { x: joint.x, y: joint.y - 8 },
  ], size * 0.36, size * 0.2, HEADS[i].k);

  if (!img) return;
  // A slightly different hide on each head, so they read as six creatures.
  const hide = HEAD_TINTS[i] === "none" ? img : tintedHead(img, i);
  if (aiming && f.fx > 0) {
    const a = aura(img, "scylla", "#c45bff", 10);
    const scale = size / img.height;
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.25 + wind * 0.6;
    c.drawImage(a, origin.x - 20 * scale, origin.y - 20 * scale, a.width * scale, a.height * scale);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }
  const tilt = f.still ? 0 : wind * 0.12 - Math.sin(hd.lunge * Math.PI) * 0.1 + Math.sin(t / (1300 + i * 90)) * 0.03;
  // Deeper heads sit back in the storm's gloom; the aiming head always steps out of it.
  const depth = clamp01((1.08 - HEADS[i].k) / 0.35) * (aiming ? 0.15 : 1);
  c.save();
  c.translate(joint.x, joint.y);
  c.rotate(tilt);
  c.drawImage(hide, origin.x - joint.x, origin.y - joint.y, sw, size);
  if (depth > 0.02) {
    c.globalAlpha = depth * 0.45;
    c.drawImage(shadowOf(img), origin.x - joint.x, origin.y - joint.y, sw, size);
    c.globalAlpha = 1;
  }
  c.restore();
  // Eyes: always alive, blazing while aiming.
  const eye = { x: origin.x + 0.356 * sw, y: origin.y + 0.255 * size };
  glowDot(c, eye.x, eye.y, 10 + wind * 22, aiming ? "#ffdf6b" : "#f3c35a", 0.45 + wind * 0.55);
  // Charging breath in the jaws.
  if (wind > 0) {
    glowDot(c, mouth.x, mouth.y, 16 + wind * 46, "#c45bff", 0.35 + wind * 0.6);
    glowDot(c, mouth.x, mouth.y, 8 + wind * 14, "#ffffff", wind);
  }
}

type Pt = { x: number; y: number };
const bez = (p: Pt[], u: number): Pt => {
  const a = 1 - u;
  return {
    x: a * a * a * p[0].x + 3 * a * a * u * p[1].x + 3 * a * u * u * p[2].x + u * u * u * p[3].x,
    y: a * a * a * p[0].y + 3 * a * a * u * p[1].y + 3 * a * u * u * p[2].y + u * u * u * p[3].y,
  };
};

/** A serpent's neck: tapered outline, shaded body, cream belly plates on the lit side. */
function drawNeck(c: CanvasRenderingContext2D, p: Pt[], w0: number, w1: number, depthK: number) {
  const N = 26;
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
  const shade = clamp01((1.08 - depthK) / 0.35);
  c.save();
  c.beginPath();
  left.forEach((q, k) => (k ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  for (let k = right.length - 1; k >= 0; k--) c.lineTo(right[k].x, right[k].y);
  c.closePath();
  const g = c.createLinearGradient(p[3].x - w0, 0, p[3].x + w0, 0);
  g.addColorStop(0, "#3e7a74");
  g.addColorStop(0.45, "#1d4a52");
  g.addColorStop(1, "#0a1d26");
  c.fillStyle = g;
  c.fill();
  c.clip();
  // Scale rows across the body.
  c.strokeStyle = "rgba(4,16,22,0.55)";
  c.lineWidth = 1.6;
  for (let k = 1; k < N; k++) {
    const q = centre[k], n = normals[k], half = lerp(w0, w1, k / N) / 2;
    c.beginPath();
    c.moveTo(q.x + n.x * half, q.y + n.y * half);
    c.quadraticCurveTo(q.x + n.x * 0 + (n.y * half) * 0.35, q.y - (n.x * half) * 0.35, q.x - n.x * half, q.y - n.y * half);
    c.stroke();
  }
  // Belly plates down the lit side.
  for (let k = 2; k < N; k += 1) {
    const q = centre[k], n = normals[k], half = lerp(w0, w1, k / N) / 2;
    c.fillStyle = k % 2 ? "rgba(190,196,150,0.55)" : "rgba(160,170,128,0.5)";
    c.beginPath();
    c.ellipse(q.x + n.x * half * 0.62, q.y + n.y * half * 0.62, half * 0.42, half * 0.22, Math.atan2(n.y, n.x), 0, Math.PI * 2);
    c.fill();
  }
  if (shade > 0.02) {
    c.fillStyle = "rgba(8,16,26," + shade * 0.5 + ")";
    c.fillRect(p[3].x - w0 * 4, p[3].y - 40, w0 * 10, 2000);
  }
  c.restore();
  // Spine ridge.
  c.strokeStyle = "rgba(150,210,190,0.25)";
  c.lineWidth = 2;
  c.beginPath();
  left.forEach((q, k) => (k ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  c.stroke();
}

let headShadow: HTMLCanvasElement | null = null;
/** The head's silhouette in storm-blue, laid over deeper heads to push them back. */
function shadowOf(img: HTMLImageElement) {
  if (!headShadow) {
    headShadow = document.createElement("canvas");
    headShadow.width = img.width;
    headShadow.height = img.height;
    const g = headShadow.getContext("2d")!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#0a1420";
    g.fillRect(0, 0, img.width, img.height);
  }
  return headShadow;
}

const tintCache = new Map<number, HTMLCanvasElement>();
function tintedHead(img: HTMLImageElement, i: number) {
  let canvas = tintCache.get(i);
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const g = canvas.getContext("2d")!;
    g.filter = HEAD_TINTS[i];
    g.drawImage(img, 0, 0);
    tintCache.set(i, canvas);
  }
  return canvas;
}
