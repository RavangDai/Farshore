"use client";
import { useRef } from "react";
import { onTimber, type AdventureAction, type RaftState } from "../../../lib/encounters/odyssey-games";
import { environmentUrl, kaelPoseScale } from "../../../lib/assets/manifest";
import { imageFor, sprite, useTrialAssets } from "../../../lib/assets/preload";
import {
  EdgeWatch,
  Particles,
  Rain,
  Shake,
  boltPath,
  clamp01,
  drawCover,
  drawSprite,
  glowDot,
  hash,
  lerp,
  strokeBolt,
  useSceneLoop,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";

/**
 * Calypso's Raft Escape: a storm-tossed crossing seen from the beach, rows of
 * lashed timbers bobbing on the currents toward a lit shore.
 *
 * The engine (`RaftState`) works in a 7-unit-wide band of 9 rows (0 is this
 * beach, 8 the far shore). This view lays those rows out in perspective;
 * every timber is drawn exactly where `onTimber` says there is wood, so what
 * looks safe to land on is what is safe to land on.
 */

const ROWS = 8;
const PERIOD = 5.5;

function rowY(row: number, h: number) {
  const k = row / ROWS;
  return lerp(h * 0.905, h * 0.235, Math.pow(k, 0.92));
}
function rowScale(row: number) {
  return lerp(1, 0.58, row / ROWS);
}
function unitAt(row: number, w: number) {
  return ((w * 0.84) / 7) * rowScale(row);
}
const screenX = (x: number, row: number, w: number) => w / 2 + (x - 3.5) * unitAt(row, w);

export function RaftScene({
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
  state: RaftState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (a: AdventureAction) => void;
  onReady?: () => void;
}) {
  useTrialAssets("calypso");
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const shakeRef = useRef(shake);
  shakeRef.current = shake;
  const fx = useRef({
    particles: new Particles(420),
    rain: new Rain(quality === "cinematic" ? 380 : 200),
    shake: new Shake(),
    edges: new EdgeWatch(),
    from: { x: 3.5, row: 0 },
    prev: { x: 3.5, row: 0 },
    lastClock: 0,
    hop: 0,
    flash: 0,
    landing: 0,
    bolt: null as null | { points: [number, number][]; born: number },
  });
  useSceneLoop(canvas, { paused, still, effects, quality }, f => drawRaft(f, latest.current, fx.current, shakeRef.current), onReady);

  return (
    <div className="sc-scene sc-raft">
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
      <RaftReadouts state={state} active={active} act={act} />
    </div>
  );
}

/** Lives, driftwood and shores, and the hop buttons for touch: over the painted crossing and the one at sea alike. */
export function RaftReadouts({ state: s, active, act }: { state: RaftState; active: boolean; act: (a: AdventureAction) => void }) {
  const target = s.practice ? 1 : 5;
  const move = (dx: number, dy: number) => active && act({ type: "move", dx, dy });
  return (
    <>
      <div className="sc-top sc-raft-top">
        <div className="sc-hull">
          <span className="sc-label">Lives</span>
          <span className="sc-hearts" aria-label={`${3 - s.hits} of 3 lives`}>
            {[0, 1, 2].map(i => (
              <i key={i} data-on={i < 3 - s.hits || undefined} />
            ))}
          </span>
        </div>
        <div className="sc-raft-wood">
          <span className="sc-label">Driftwood</span>
          <b>{Math.min(3, s.wood)} / 3</b>
        </div>
        <div className="sc-raft-shores">
          <span className="sc-label">Safe shores</span>
          <b>
            {s.progress} / {target}
          </b>
        </div>
      </div>
      <div className="sc-dpad" aria-label="Hop controls">
        <button disabled={!active} onClick={() => move(0, -1)} aria-label="Hop forward">▲</button>
        <button disabled={!active} onClick={() => move(-1, 0)} aria-label="Hop left">◀</button>
        <button disabled={!active} onClick={() => move(1, 0)} aria-label="Hop right">▶</button>
        <button disabled={!active} onClick={() => move(0, 1)} aria-label="Hop back">▼</button>
      </div>
    </>
  );
}

type RaftFx = {
  particles: Particles;
  rain: Rain;
  shake: Shake;
  edges: EdgeWatch;
  from: { x: number; row: number };
  prev: { x: number; row: number };
  lastClock: number;
  hop: number;
  flash: number;
  landing: number;
  bolt: null | { points: [number, number][]; born: number };
};

function drawRaft(f: SceneFrame, s: RaftState, fx: RaftFx, shakeStrength: number) {
  const { c, w, h, t, dt } = f;
  const progress = clamp01(s.elapsed / Math.max(1, s.duration));
  const storm = 0.5 + progress * 0.5;

  // --- Events --------------------------------------------------------------
  // A hop starts when the engine's move clock is reset.
  if (s.moveClock > fx.lastClock + 1) {
    fx.from = { ...fx.prev };
    fx.hop = 1;
  }
  fx.lastClock = s.moveClock;
  const hit = fx.edges.rise("hits", s.hits);
  if (hit > 0) {
    fx.hop = 0;
    fx.shake.add(0.7);
    fx.particles.burst(40, f.fx || 0.4, () => ({ kind: "drop", x: screenX(fx.from.x, fx.from.row, w), y: rowY(fx.from.row, h), vx: (Math.random() - 0.5) * 360, vy: -200 - Math.random() * 300, life: 0.9, size: 2.5, color: "#e6f6fb", gravity: 700 }));
  }
  if (fx.edges.rise("wood", s.wood) > 0) {
    const x = screenX(s.x, s.row, w), y = rowY(s.row, h);
    fx.particles.burst(24, f.fx || 0.4, () => ({ kind: "spark", x, y: y - 20, vx: (Math.random() - 0.5) * 240, vy: -80 - Math.random() * 200, life: 0.8, size: 6, color: "#ffd98a", drag: 1.5 }));
  }
  if (fx.edges.rise("progress", s.progress) > 0) fx.landing = 1;
  if (s.lightning && s.lightning.warning <= 0 && (!fx.bolt || t - fx.bolt.born > 400)) {
    const x = screenX(s.lightning.x, s.lightning.row, w), y = rowY(s.lightning.row, h);
    fx.bolt = { points: boltPath(x + 60, -10, x, y - 10, 140, Math.round(t)), born: t };
    fx.flash = 0.8;
    fx.shake.add(0.4);
  }
  fx.hop = Math.max(0, fx.hop - dt * 4.5);
  fx.flash = Math.max(0, fx.flash - dt * 2.2);
  fx.landing = Math.max(0, fx.landing - dt * 0.8);
  fx.particles.update(dt);
  fx.rain.update(w, h, dt, -0.35, f.fx * storm);

  const shake = fx.shake.offset(t, dt || 0.016, shakeStrength * (f.still ? 0 : 1), 14);
  c.save();
  c.translate(shake.x, shake.y);

  // --- Far shore: the painted coast, storm light breaking over it ------------
  const plate = imageFor(environmentUrl("calypso"));
  const horizon = h * 0.26;
  if (plate) {
    c.save();
    c.beginPath();
    c.rect(-30, -30, w + 60, horizon + 40);
    c.clip();
    drawCover(c, plate, -30, -30, w + 60, h * 0.62, 0.62, 0.32, 1.05);
    c.restore();
  } else {
    c.fillStyle = "#2a3a4c";
    c.fillRect(0, 0, w, horizon);
  }
  // Sea, darkening toward the viewer.
  const sea = c.createLinearGradient(0, horizon, 0, h);
  sea.addColorStop(0, "#1f5f6d");
  sea.addColorStop(0.35, "#13495a");
  sea.addColorStop(1, "#07202c");
  c.fillStyle = sea;
  c.fillRect(-30, horizon, w + 60, h - horizon + 30);
  // Storm shade.
  c.fillStyle = `rgba(6,12,20,${0.15 + storm * 0.2})`;
  c.fillRect(-30, -30, w + 60, h + 60);

  // Swell between the rows, with foam crests and current arrows.
  for (let row = ROWS; row >= 0; row--) {
    const y = rowY(row, h) + 24 * rowScale(row);
    const sc = rowScale(row);
    const speed = row > 0 && row < ROWS ? s.rows[row - 1].speed : 0;
    c.strokeStyle = `rgba(200,235,240,${0.16 + sc * 0.18})`;
    c.lineWidth = 1.5 + sc * 1.5;
    c.beginPath();
    for (let x = -20; x <= w + 20; x += 14) {
      const yy = y + Math.sin(x / (60 * sc) + (f.still ? 0 : t / 600) * (speed >= 0 ? -1 : 1) + row) * 5 * sc * (1 + storm * 0.5);
      if (x === -20) c.moveTo(x, yy);
      else c.lineTo(x, yy);
    }
    c.stroke();
  }
  // Choppy glints.
  if (f.fx > 0) {
    for (let i = 0; i < 90 * f.fx; i++) {
      const k = hash(i * 3.3);
      const y = lerp(horizon + 10, h, k * k);
      const x = ((hash(i * 7.1) * (w + 100) + (f.still ? 0 : t * 0.02 * (k + 0.2))) % (w + 100)) - 50;
      const size = lerp(4, 24, k);
      c.globalAlpha = (0.12 + 0.1 * Math.sin(t / 400 + i)) * (0.4 + k);
      c.strokeStyle = "#cdeef2";
      c.lineWidth = lerp(1, 2.2, k);
      c.beginPath();
      c.moveTo(x - size, y);
      c.quadraticCurveTo(x, y - size * 0.3, x + size, y);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  // --- Near beach -----------------------------------------------------------
  const beach = c.createLinearGradient(0, h * 0.86, 0, h);
  beach.addColorStop(0, "rgba(196,160,110,0)");
  beach.addColorStop(0.3, "#b8925e");
  beach.addColorStop(1, "#7a5a34");
  c.fillStyle = beach;
  c.beginPath();
  c.moveTo(-30, h * 0.87);
  for (let x = -30; x <= w + 30; x += 20) c.lineTo(x, h * 0.87 + Math.sin(x / 70 + (f.still ? 0 : t / 900)) * 4);
  c.lineTo(w + 30, h + 30);
  c.lineTo(-30, h + 30);
  c.fill();
  // Foam line on the sand.
  c.strokeStyle = "rgba(240,250,250,0.6)";
  c.lineWidth = 3;
  c.beginPath();
  for (let x = -30; x <= w + 30; x += 20) {
    const y = h * 0.87 + Math.sin(x / 70 + (f.still ? 0 : t / 900)) * 4;
    if (x === -30) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.stroke();

  // --- Timbers, far rows first ---------------------------------------------
  for (let row = ROWS - 1; row >= 1; row--) {
    const r = s.rows[row - 1];
    const y = rowY(row, h), unit = unitAt(row, w), sc = rowScale(row);
    // Current arrow on the left, like a pilot's chart.
    c.fillStyle = "rgba(230,240,245,0.55)";
    c.font = `600 ${Math.round(18 * sc + 6)}px "Cinzel Variable", serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(r.speed > 0 ? "→" : "←", w * 0.035, y);
    for (let n = -3; n <= 3; n++) {
      const x0 = n * PERIOD + (((r.offset % PERIOD) + PERIOD) % PERIOD);
      const left = screenX(x0, row, w), right = screenX(x0 + r.width, row, w);
      if (right < -80 || left > w + 80) continue;
      const bob = f.still ? 0 : Math.sin(t / 700 + n * 1.7 + row) * 4 * sc;
      const tilt = f.still ? 0 : Math.sin(t / 900 + n + row * 0.7) * 0.025;
      drawTimber(c, left, right, y + bob, unit, tilt, row * 31 + n, sc);
      // Driftwood waiting on the timber's middle.
      if (!s.gatheredRows.includes(row)) {
        const cx = (left + right) / 2, wood = sprite("driftwood");
        glowDot(c, cx, y - 10 * sc + bob, 34 * sc, "#ffd98a", 0.45 + 0.2 * Math.sin(t / 300));
        if (wood) drawSprite(c, wood, cx, y + bob - 4 * sc, 48 * sc, { rot: -0.3, ay: 0.85 });
      }
    }
  }

  // --- Lightning warning on its timber ---------------------------------------
  if (s.lightning) {
    const x = screenX(s.lightning.x, s.lightning.row, w), y = rowY(s.lightning.row, h), sc = rowScale(s.lightning.row);
    if (s.lightning.warning > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(t / 90);
      c.strokeStyle = `rgba(255,90,70,${0.6 + pulse * 0.4})`;
      c.lineWidth = 3;
      c.setLineDash([10, 8]);
      c.beginPath();
      c.ellipse(x, y, 62 * sc, 18 * sc, 0, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      glowDot(c, x, y, 70 * sc, "#ff5a46", 0.25 + pulse * 0.2);
      // The cloud gathering above it.
      glowDot(c, x + 40, h * 0.08, 160, "#0a0e18", 0.8);
    }
  }

  // --- Odysseus ---------------------------------------------------------------
  const hopK = fx.hop;
  const px = screenX(s.x, s.row, w), py = rowY(s.row, h);
  const fromX = screenX(fx.from.x, fx.from.row, w), fromY = rowY(fx.from.row, h);
  const k = 1 - hopK;
  const hx = hopK > 0 ? lerp(fromX, px, k) : px;
  const hy = hopK > 0 ? lerp(fromY, py, k) - Math.sin(k * Math.PI) * 60 * rowScale(s.row) : py;
  const sc = rowScale(s.row);
  const visible = !s.invulnerable || Math.floor(t / 100) % 2 === 0;
  if (visible) {
    c.fillStyle = "rgba(0,0,0,0.35)";
    c.beginPath();
    c.ellipse(px, py + 6 * sc, 30 * sc, 8 * sc, 0, 0, Math.PI * 2);
    c.fill();
    // Both poses are drawn at one scale, so Kael keeps his size through the hop.
    const pose = hopK > 0.05 ? "odysseus-leap" : "odysseus-stand";
    const img = sprite(pose);
    if (img) drawSprite(c, img, hx, hy + 6 * sc, 140 * sc * kaelPoseScale(pose), { flip: hopK > 0.05 && px < fromX });
  }
  // Landing target preview: where the next forward hop would land, and whether there is wood there.
  if (s.row < ROWS && !s.done) {
    const nx = s.x, nr = s.row + 1;
    const ok = nr === ROWS || onTimber(s, nx, nr, 0);
    const tx = screenX(nx, nr, w), ty = rowY(nr, h), tsc = rowScale(nr);
    c.strokeStyle = ok ? "rgba(255,217,138,0.85)" : "rgba(255,120,100,0.6)";
    c.lineWidth = 2;
    c.setLineDash([4, 6]);
    c.beginPath();
    c.moveTo(px, py - 40 * sc);
    c.quadraticCurveTo((px + tx) / 2, (py + ty) / 2 - 70 * sc, tx, ty);
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    c.ellipse(tx, ty, 22 * tsc, 7 * tsc, 0, 0, Math.PI * 2);
    c.stroke();
  }

  // A shore reached: warm light washes up the beach.
  if (fx.landing > 0) {
    c.fillStyle = `rgba(255,210,140,${fx.landing * 0.3})`;
    c.fillRect(-30, -30, w + 60, h + 60);
  }

  fx.prev = { x: s.x, row: s.row };
  fx.particles.draw(c);
  if (f.fx > 0) fx.rain.draw(c, -0.35);
  if (fx.bolt && t - fx.bolt.born < 380) strokeBolt(c, fx.bolt.points, 1 - (t - fx.bolt.born) / 380, 3.2);
  if (fx.flash > 0) {
    c.fillStyle = `rgba(220,230,255,${fx.flash * 0.35})`;
    c.fillRect(-30, -30, w + 60, h + 60);
  }
  c.restore();
}

/** A raft of lashed logs between two screen x positions, bobbing and tilting. */
function drawTimber(c: CanvasRenderingContext2D, left: number, right: number, y: number, unit: number, tilt: number, seed: number, sc: number) {
  const width = right - left;
  const depth = unit * 0.3;
  const logs = 4;
  c.save();
  c.translate((left + right) / 2, y);
  c.rotate(tilt);
  // Water darkening and foam where the timber sits.
  c.fillStyle = "rgba(2,14,20,0.45)";
  c.beginPath();
  c.ellipse(0, depth * 0.35, width * 0.56, depth * 0.55, 0, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < logs; i++) {
    const ly = -depth / 2 + (i / (logs - 1)) * depth - 6 * sc;
    const lh = depth / logs + 5 * sc;
    const jitter = (hash(seed + i) - 0.5) * 10 * sc;
    const g = c.createLinearGradient(0, ly - lh / 2, 0, ly + lh / 2);
    g.addColorStop(0, "#a07548");
    g.addColorStop(0.5, "#6e4a2a");
    g.addColorStop(1, "#3a2414");
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(-width / 2 + jitter, ly - lh / 2, width - jitter * 0.5, lh, lh / 2);
    c.fill();
    // Grain.
    c.strokeStyle = "rgba(40,24,12,0.45)";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-width / 2 + 8, ly);
    c.bezierCurveTo(-width / 6, ly - 2, width / 6, ly + 2, width / 2 - 8, ly);
    c.stroke();
    // Cut log ends.
    c.fillStyle = "#c79a62";
    c.beginPath();
    c.ellipse(-width / 2 + jitter + lh * 0.3, ly, lh * 0.32, lh * 0.45, 0, 0, Math.PI * 2);
    c.fill();
  }
  // Rope lashings.
  c.strokeStyle = "#d9b77a";
  c.lineWidth = 3 * sc + 1;
  for (let x = -width / 2 + width * 0.2; x < width / 2; x += Math.max(40, width * 0.3)) {
    c.beginPath();
    c.moveTo(x, -depth / 2 - 10 * sc);
    c.lineTo(x + 6, depth / 2 + 2 * sc);
    c.stroke();
  }
  // Foam lapping at both ends.
  c.fillStyle = "rgba(230,245,248,0.55)";
  for (const side of [-1, 1]) {
    c.beginPath();
    c.ellipse(side * width / 2, depth * 0.25, 14 * sc + 6, 5 * sc + 2, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
