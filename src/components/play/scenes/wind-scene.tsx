"use client";
import { useRef } from "react";
import type { AdventureAction, WindGate, WindState } from "../../../lib/encounters/odyssey-games";
import { sprite, useTrialAssets } from "../../../lib/assets/preload";
import {
  EdgeWatch,
  Particles,
  Shake,
  boltPath,
  cachedLayer,
  clamp,
  clamp01,
  glowDot,
  hash,
  lerp,
  strokeBolt,
  useSceneLoop,
  type SceneFrame,
  type SceneQuality,
} from "../../../lib/render/scene-kit";

/**
 * Island of Aeolus, seen from above: the ship runs east through channels
 * between rocky islets while the winds push it north and the current drags
 * it south. Wind ribbons show the gust; the bronze compass points with it.
 *
 * The engine (`WindState`) keeps the ship at x 155 of an 800-wide field and
 * moves y between 24 and 376. Islands are drawn on the engine's own collision
 * edges (`|y - centre| > gap / 2 - 15` within 38 of the ship), so the open
 * water on screen is exactly the safe channel.
 */

const FIELD_TOP = 0, FIELD_H = 400;
const SHIP_X = 155, HIT_HALF = 38, EDGE = 15;

export function WindScene({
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
  state: WindState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (a: AdventureAction) => void;
  onReady?: () => void;
}) {
  useTrialAssets("aeolus");
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const shakeRef = useRef(shake);
  shakeRef.current = shake;
  const fx = useRef({ particles: new Particles(420), shake: new Shake(), edges: new EdgeWatch(), lift: 0, flash: 0, bolt: null as null | { points: [number, number][]; born: number }, nextBolt: 3000, scroll: 0 });
  useSceneLoop(canvas, { paused, still, effects, quality }, f => drawWind(f, latest.current, fx.current, shakeRef.current), onReady);
  const s = state;
  const gust = Math.round(Math.abs(s.gust));
  return (
    <div className="sc-scene sc-wind">
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
      <div className="sc-top sc-wind-top">
        <div className="sc-wind-gauge">
          <span className="sc-label">Wind</span>
          <b>{s.gust === 0 ? "Steady" : s.gust > 0 ? "South" : "North"} {gust} kn</b>
          <span className="sc-gauge" aria-hidden="true">
            <i style={{ width: `${clamp01(gust / 38) * 100}%` }} />
          </span>
        </div>
        <div className="sc-hull">
          <span className="sc-label">Hull</span>
          <span className="sc-hearts" aria-label={`${3 - s.hits} of 3 hull`}>
            {[0, 1, 2].map(i => (
              <i key={i} data-on={i < 3 - s.hits || undefined} />
            ))}
          </span>
        </div>
      </div>
      <button
        className="sc-row sc-lift"
        disabled={!active}
        onPointerDown={e => {
          e.preventDefault();
          act({ type: "lift" });
        }}
      >
        <span>Catch the wind</span>
        <kbd>Space</kbd>
      </button>
    </div>
  );
}

type WindFx = { particles: Particles; shake: Shake; edges: EdgeWatch; lift: number; flash: number; bolt: null | { points: [number, number][]; born: number }; nextBolt: number; scroll: number };

function drawWind(f: SceneFrame, s: WindState, fx: WindFx, shakeStrength: number) {
  const { c, w, h, t, dt } = f;
  const tier = ["easy", "normal", "hard"].indexOf(s.difficulty);
  const sx = (w * 0.78) / (800 - SHIP_X);
  const X = (x: number) => w * 0.18 + (x - SHIP_X) * sx;
  const Y = (y: number) => h * 0.16 + ((y - FIELD_TOP) / FIELD_H) * h * 0.8;
  const scroll = [135, 150, 165][Math.max(0, tier)] * sx;
  fx.scroll += scroll * dt;

  // --- Events --------------------------------------------------------------
  if (fx.edges.rise("lift", s.liftHistory.at(-1) ?? 0) > 0) fx.lift = 1;
  if (fx.edges.rise("hits", s.hits) > 0) {
    fx.shake.add(0.65);
    fx.particles.burst(30, f.fx || 0.4, () => ({ kind: "drop", x: X(SHIP_X) + 40, y: Y(s.y), vx: (Math.random() - 0.3) * 360, vy: (Math.random() - 0.5) * 360, life: 0.8, size: 2.5, color: "#e8f6fa", gravity: 0, drag: 2 }));
  }
  if (fx.edges.rise("blessings", s.blessings) > 0) {
    fx.particles.burst(26, f.fx || 0.4, () => ({ kind: "spark", x: X(SHIP_X), y: Y(s.y), vx: (Math.random() - 0.5) * 300, vy: (Math.random() - 0.5) * 300, life: 0.8, size: 7, color: "#7fe8ff", drag: 2 }));
  }
  fx.lift = Math.max(0, fx.lift - dt * 2.5);
  fx.flash = Math.max(0, fx.flash - dt * 2.5);
  fx.particles.update(dt);
  if (!f.still && f.fx > 0) {
    fx.nextBolt -= dt * 1000;
    if (fx.nextBolt <= 0) {
      const x = w * (0.05 + Math.random() * 0.3);
      fx.bolt = { points: boltPath(x, -10, x + 60, h * 0.28, 120, t), born: t };
      fx.flash = 0.35;
      fx.nextBolt = 4000 + Math.random() * 5000;
    }
  }

  const shake = fx.shake.offset(t, dt || 0.016, shakeStrength * (f.still ? 0 : 1), 12);
  c.save();
  c.translate(shake.x, shake.y);

  // --- The sea from above -------------------------------------------------
  const sea = c.createLinearGradient(0, 0, w, h);
  sea.addColorStop(0, "#0b3a52");
  sea.addColorStop(0.55, "#0f5e6e");
  sea.addColorStop(1, "#1a8a8a");
  c.fillStyle = sea;
  c.fillRect(-30, -30, w + 60, h + 60);
  // Shallows and depth: drifting texture.
  const swell = cachedLayer("aeolus-swell", 512, 512, paintSwell);
  const off = f.still ? 0 : fx.scroll * 0.9;
  c.globalAlpha = 0.55;
  for (let ox = -((off % 512) + 512) % 512 - 512; ox < w + 512; ox += 512) for (let oy = -40; oy < h + 512; oy += 512) c.drawImage(swell, ox, oy);
  c.globalAlpha = 1;
  // Wave crests moving west with the sea.
  if (f.fx > 0) {
    c.strokeStyle = "rgba(220,245,250,0.35)";
    c.lineCap = "round";
    for (let i = 0; i < 70 * f.fx; i++) {
      const x = ((hash(i * 3.1) * (w + 200) - (f.still ? 0 : fx.scroll * (1 + hash(i) * 0.3))) % (w + 200) + (w + 200)) % (w + 200) - 100;
      const y = hash(i * 7.7) * h;
      const len = 10 + hash(i * 5.5) * 26;
      c.globalAlpha = 0.2 + 0.25 * Math.sin(t / 500 + i);
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + len / 2, y - 4, x + len, y);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  // Storm clouds' shadow and light drifting over the sea (north-west).
  for (let i = 0; i < 6; i++) {
    const x = ((hash(i * 4.4) * (w + 800) - (f.still ? 0 : fx.scroll * 0.35)) % (w + 800) + (w + 800)) % (w + 800) - 400;
    const y = h * (hash(i * 2.2) * 0.5);
    const r = 240 + hash(i * 9) * 220;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(4,10,20,0.45)");
    g.addColorStop(1, "rgba(4,10,20,0)");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // --- Wind ribbons -----------------------------------------------------------
  const gustDir = clamp(s.gust / 38, -1, 1);
  if (f.fx > 0) {
    c.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const phase = ((t / 2600 + hash(i * 3.3)) % 1);
      const x0 = lerp(-w * 0.2, w * 1.1, phase);
      const y0 = h * (0.15 + hash(i * 5.1) * 0.75);
      const len = w * 0.22;
      c.strokeStyle = `rgba(160,235,255,${0.35 * Math.sin(phase * Math.PI)})`;
      c.lineWidth = 3;
      c.beginPath();
      for (let k = 0; k <= 16; k++) {
        const u = k / 16;
        const x = x0 + u * len;
        const y = y0 + Math.sin(u * 4 + t / 500 + i) * 8 + u * gustDir * 60;
        if (k) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
      // Arrowhead.
      const ex = x0 + len, ey = y0 + Math.sin(4 + t / 500 + i) * 8 + gustDir * 60;
      c.beginPath();
      c.moveTo(ex - 12, ey - 7);
      c.lineTo(ex, ey);
      c.lineTo(ex - 12, ey + 7);
      c.stroke();
    }
  }

  // --- Island gates ------------------------------------------------------------
  for (const gate of s.gates) drawGate(f, gate, X, Y, sx, t);

  // --- The ship ------------------------------------------------------------------
  const ship = sprite("ship");
  const shipX = X(SHIP_X), shipY = Y(s.y);
  const heading = clamp(s.vy / 260, -1, 1) * 0.35;
  // Wake: a fan of foam behind the hull.
  c.save();
  c.translate(shipX, shipY);
  c.rotate(heading);
  c.globalAlpha = 0.5;
  c.strokeStyle = "#e8f8fb";
  for (let k = 0; k < 5; k++) {
    const a = 0.12 + k * 0.04;
    c.lineWidth = 3 - k * 0.4;
    c.beginPath();
    c.moveTo(-30, 0);
    c.quadraticCurveTo(-140 - k * 20, -a * 120, -260 - k * 30, -a * 260);
    c.moveTo(-30, 0);
    c.quadraticCurveTo(-140 - k * 20, a * 120, -260 - k * 30, a * 260);
    c.stroke();
  }
  c.globalAlpha = 1;
  if (!s.invulnerable || Math.floor(t / 100) % 2 === 0) {
    if (ship) {
      const sh = h * 0.16;
      const sw = (ship.width / ship.height) * sh;
      // The sail fills with each lift.
      const fill = 1 + fx.lift * 0.06;
      c.fillStyle = "rgba(0,20,30,0.35)";
      c.beginPath();
      c.ellipse(6, 10, sw * 0.42, sh * 0.12, 0, 0, Math.PI * 2);
      c.fill();
      c.scale(fill, 1);
      c.drawImage(ship, -sw / 2, -sh * 0.78, sw, sh);
    }
  }
  c.restore();
  if (fx.lift > 0.05) {
    // A burst of wind under the sail.
    for (let k = 0; k < 3; k++) glowDot(c, shipX - 50 + k * 30, shipY + 40 - fx.lift * 40, 18, "#9fe9ff", fx.lift * 0.4);
  }

  // --- The bronze compass, pointing with the wind ------------------------------------
  const compass = sprite("wind-compass");
  const cs = Math.min(h * 0.2, w * 0.12);
  const cx = w - cs * 0.62, cy = h - cs * 0.62;
  if (compass) {
    c.drawImage(compass, cx - cs / 2, cy - cs / 2, cs, cs);
    c.save();
    c.translate(cx, cy);
    c.rotate(Math.PI / 2 + gustDir * 0.9 + (f.still ? 0 : Math.sin(t / 700) * 0.04));
    c.fillStyle = "#ffe2a0";
    c.shadowColor = "#ffcf6a";
    c.shadowBlur = 10;
    c.beginPath();
    c.moveTo(0, -cs * 0.36);
    c.lineTo(cs * 0.05, 0);
    c.lineTo(0, cs * 0.08);
    c.lineTo(-cs * 0.05, 0);
    c.closePath();
    c.fill();
    c.restore();
  }

  fx.particles.draw(c);
  if (fx.bolt && t - fx.bolt.born < 380) strokeBolt(c, fx.bolt.points, 1 - (t - fx.bolt.born) / 380, 2.4);
  if (fx.flash > 0) {
    c.fillStyle = `rgba(210,225,255,${fx.flash * 0.3})`;
    c.fillRect(-30, -30, w + 60, h + 60);
  }
  // Vignette to frame the voyage.
  const vg = c.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, h * 1.05);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,8,14,0.55)");
  c.fillStyle = vg;
  c.fillRect(-30, -30, w + 60, h + 60);
  c.restore();
}

/** One wind gate: a northern and a southern islet with the safe channel between them. */
function drawGate(f: SceneFrame, gate: WindGate, X: (x: number) => number, Y: (y: number) => number, sx: number, t: number) {
  const { c, h } = f;
  const x = X(gate.x);
  const half = HIT_HALF * sx;
  const safeTop = Y(gate.center - gate.gap / 2 + EDGE);
  const safeBottom = Y(gate.center + gate.gap / 2 - EDGE);
  const seed = Math.round(gate.center * 13 + gate.gap);
  drawIslet(c, x, -40, safeTop, half, seed, true, gate.hit, t);
  drawIslet(c, x, safeBottom, h + 40, half, seed + 7, false, gate.hit, t);
  // The channel's centre line, faint, for reading ahead.
  c.strokeStyle = "rgba(160,235,255,0.25)";
  c.setLineDash([4, 10]);
  c.beginPath();
  c.moveTo(x - half * 1.8, Y(gate.center));
  c.lineTo(x + half * 1.8, Y(gate.center));
  c.stroke();
  c.setLineDash([]);
  // Blessing waiting in the channel.
  if (!gate.collected) {
    const y = Y(gate.center), pulse = 0.5 + 0.5 * Math.sin(t / 260);
    const col = gate.pickup === "repair" ? "#7fffb0" : "#7fe8ff";
    glowDot(c, x, y, 42 + pulse * 10, col, 0.5);
    c.strokeStyle = col;
    c.lineWidth = 2;
    c.beginPath();
    for (let k = 0; k < 40; k++) {
      const a = k * 0.45 + t / 300, r = 4 + k * 0.6;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (k) c.lineTo(px, py);
      else c.moveTo(px, py);
    }
    c.stroke();
    if (gate.pickup === "repair") {
      const wood = sprite("wind-bag");
      if (wood) c.drawImage(wood, x - 20, y - 18, 40, 36);
    }
  }
}

/**
 * A chain of rocky islets filling the band [y0, y1] around x. The rock nearest
 * the channel ends exactly on the engine's collision edge; the rest of the
 * chain widens and wanders, with foam, scrub and a ruined column or two.
 */
function drawIslet(c: CanvasRenderingContext2D, x: number, y0: number, y1: number, half: number, seed: number, north: boolean, hit: boolean | undefined, t: number) {
  if (y1 - y0 < 4) return;
  const edge = north ? y1 : y0;
  const span = y1 - y0;
  const count = Math.max(2, Math.round(span / 110));
  const rocks: { cx: number; cy: number; rx: number; ry: number; seed: number }[] = [];
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const ry = (span / count) * 0.75 + 18;
    const nearest = i === (north ? count - 1 : 0);
    const cy = nearest ? (north ? edge - ry : edge + ry) : north ? y0 + u * span : y0 + u * span;
    const rx = half * (nearest ? 1.05 : 1.15 + hash(seed + i * 7) * 0.6);
    const cx = x + (nearest ? 0 : (hash(seed + i * 3) - 0.5) * half * 0.8);
    rocks.push({ cx, cy, rx, ry, seed: seed + i * 11 });
  }
  // Foam rings first, under every rock.
  for (const r of rocks) {
    c.strokeStyle = "rgba(235,250,252,0.55)";
    c.lineWidth = 5;
    blob(c, r.cx, r.cy, r.rx + 7 + Math.sin(t / 420 + r.seed) * 2, r.ry + 7, r.seed);
    c.stroke();
  }
  for (const r of rocks) {
    blob(c, r.cx, r.cy, r.rx, r.ry, r.seed);
    const g = c.createLinearGradient(r.cx - r.rx, r.cy - r.ry, r.cx + r.rx, r.cy + r.ry);
    g.addColorStop(0, "#d8cba8");
    g.addColorStop(0.45, "#a39274");
    g.addColorStop(1, "#4f463a");
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = hit ? "rgba(255,120,100,0.85)" : "rgba(50,42,34,0.7)";
    c.lineWidth = 2;
    c.stroke();
    c.save();
    c.clip();
    // Scrub and grass on top, cypresses on the bigger rocks.
    const grass = c.createRadialGradient(r.cx - r.rx * 0.2, r.cy - r.ry * 0.2, 2, r.cx, r.cy, Math.max(r.rx, r.ry) * 0.9);
    grass.addColorStop(0, "rgba(104,150,74,0.95)");
    grass.addColorStop(0.6, "rgba(84,124,60,0.6)");
    grass.addColorStop(1, "rgba(84,124,60,0)");
    c.fillStyle = grass;
    c.fillRect(r.cx - r.rx, r.cy - r.ry, r.rx * 2, r.ry * 2);
    for (let k = 0; k < 3; k++) {
      const tx = r.cx + (hash(r.seed + k * 5) - 0.5) * r.rx;
      const ty = r.cy + (hash(r.seed + k * 9) - 0.5) * r.ry;
      c.fillStyle = "rgba(0,0,0,0.25)";
      c.beginPath();
      c.ellipse(tx + 5, ty + 4, 9, 12, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#2f4c2a";
      c.beginPath();
      c.ellipse(tx, ty, 8, 13, 0, 0, Math.PI * 2);
      c.fill();
    }
    if (hash(r.seed) > 0.55) {
      c.fillStyle = "#ece4cf";
      c.fillRect(r.cx + r.rx * 0.25, r.cy - 10, 9, 20);
      c.fillStyle = "rgba(0,0,0,0.2)";
      c.fillRect(r.cx + r.rx * 0.25 + 9, r.cy - 6, 6, 18);
    }
    c.restore();
  }
}

function blob(c: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, seed: number) {
  c.beginPath();
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + (hash(seed + (i % n) * 2.3) - 0.5) * 0.18;
    const px = cx + Math.cos(a) * rx * k, py = cy + Math.sin(a) * ry * k;
    if (i) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.closePath();
}

function paintSwell(g: CanvasRenderingContext2D, w: number, h: number) {
  for (let i = 0; i < 60; i++) {
    const x = hash(i * 1.7) * w, y = hash(i * 2.9) * h, r = 40 + hash(i * 3.3) * 90;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const light = hash(i * 4.1) > 0.5;
    grad.addColorStop(0, light ? "rgba(90,200,200,0.18)" : "rgba(0,20,40,0.22)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) g.fillRect(x - r + dx, y - r + dy, r * 2, r * 2);
  }
}
