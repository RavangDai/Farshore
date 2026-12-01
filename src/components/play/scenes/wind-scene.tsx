"use client";
import { useRef } from "react";
import { GOLD_HALF, GOLD_LANE, crosswindAt, goldenGustAt, type AdventureAction, type Crosswind, type WindGate, type WindState } from "../../../lib/encounters/odyssey-games";
import { FIELD_H, FORESHORTEN, HULL, SHIP_X, SHORE_WIDTH, gateHeadlands, gateTips, headlandRect, type Headland } from "../../../lib/encounters/aeolus-course";
import type { ShoreId } from "../../../lib/encounters/aeolus-shores";
import { aeolusUrl, type AeolusArt } from "../../../lib/assets/manifest";
import { imageFor, useTrialAssets } from "../../../lib/assets/preload";
import { EdgeWatch, Particles, Shake, cachedLayer, clamp, clamp01, filtered, glowSprite, hash, lerp, useSceneLoop, type SceneFrame, type SceneQuality } from "../../../lib/render/scene-kit";

/**
 * Island of Aeolus: a 2.5D sailing run down a channel between painted coasts.
 *
 * The camera looks along the channel from the south, about 34 degrees above
 * the water. The ship holds the left of the frame while the sea (a scrolling
 * texture), the coasts and the gates stream past. Each gate is a narrows: a
 * far headland reaching down from the northern shore, a near one rising from
 * the southern, golden buoys on their tips. The headlands are the supplied
 * coast pieces, laid out by aeolus-course.ts exactly where the engine collides
 * against their traced outlines.
 *
 * The winds are drawn here, procedurally: blue ribbons for the steady current,
 * a golden gust leading into each gate, and Aeolus's purple crosswinds, which
 * he draws breath for (their warning) and then blows from his cloud.
 */

const art = (id: AeolusArt) => imageFor(aeolusUrl(id));
/** The ship's drawn width in field units: its hull (89% of the picture) a little longer than the hull the engine tests. */
const SHIP_UNITS = (2 * HULL + 12) / 0.89;
/** Where the hull meets the water in the ship picture, as shares of its size. */
const SHIP_ANCHOR = { x: 0.47, y: 0.885 };
const FAR_STRIP = 232, NEAR_STRIP = 214;

type Layout = { sx: number; sy: number; y0: number; shipX: number; horizon: number; X: (x: number) => number; Y: (y: number) => number };

/** Field to screen. The field keeps its foreshortening at any aspect; a narrow or very wide frame shows less or more of the channel ahead. */
function layoutOf(w: number, h: number): Layout {
  let sx = ((h * 0.47) / FIELD_H) * FORESHORTEN;
  const ahead = (w * 0.8) / sx;
  if (ahead < 560) sx = (w * 0.8) / 560;
  else if (ahead > 880) sx = (w * 0.8) / 880;
  const sy = sx / FORESHORTEN;
  const y0 = h * 0.85 - FIELD_H * sy;
  const shipX = w * 0.17;
  return { sx, sy, y0, shipX, horizon: y0 - 150 * sy, X: x => shipX + (x - SHIP_X) * sx, Y: y => y0 + y * sy };
}

type Pop = { text: string; x: number; y: number; born: number; color: string; size: number; life: number };
type WindFx = {
  particles: Particles;
  shake: Shake;
  edges: EdgeWatch;
  wake: { wx: number; y: number; t: number }[];
  pops: Pop[];
  /** When the engine last moved, so the frame can carry the motion on between its ticks. */
  seen: number;
  stamp: number;
  flash: number;
  hurt: number;
  sail: number;
  doneAt: number;
  nextWake: number;
  gateFlash: Map<number, number>;
};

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
  const fx = useRef<WindFx>({ particles: new Particles(520), shake: new Shake(), edges: new EdgeWatch(), wake: [], pops: [], seen: -1, stamp: 0, flash: 0, hurt: 0, sail: 0, doneAt: 0, nextWake: 0, gateFlash: new Map() });
  useSceneLoop(canvas, { paused, still, effects, quality }, f => drawWind(f, latest.current, fx.current, shakeRef.current), onReady);
  const s = state;
  const lives = Math.max(0, 3 - s.hits);
  const gate = Math.min(s.gatesTotal, s.gatesPassed + (s.done ? 0 : 1));
  const knots = windKnots(s);
  const blowing = !!crosswindAt(s);
  const steer = (dir: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    act({ type: "steer", dir });
  };
  const sail = (held: boolean) => (e: React.PointerEvent) => {
    e.preventDefault();
    act({ type: "sail", held });
  };
  return (
    <div className="sc-scene sc-wind aeo" data-mood={s.mood}>
      <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
      <div className="aeo-bar">
        <span className="aeo-ships" aria-label={`Hull: ${lives} of 3`}>
          {[0, 1, 2].map(i => (
            <ShipIcon key={i} on={i < lives} />
          ))}
        </span>
        <i className="aeo-sep" aria-hidden="true" />
        <span className="aeo-gate" aria-label={`Gate ${gate} of ${s.gatesTotal}`}>
          Gate {gate}/{s.gatesTotal}
        </span>
        <i className="aeo-sep" aria-hidden="true" />
        <span className="aeo-wind" data-cross={blowing || undefined} aria-label={`Wind ${knots} knots`}>
          <WindIcon /> Wind {knots} kn
        </span>
      </div>
      <div className="aeo-keys" aria-hidden="true">
        <kbd data-on={s.steer < 0 || undefined}>↑</kbd>
        <kbd data-on={s.steer > 0 || undefined}>↓</kbd>
        <span>Steer</span>
        <i />
        <kbd className="aeo-space" data-on={s.sail || undefined}>Space</kbd>
        <span>Sail</span>
      </div>
      <div className="aeo-touch">
        <div className="aeo-helm">
          <button aria-label="Steer north" disabled={!active} data-on={s.steer < 0 || undefined} onPointerDown={steer(-1)} onPointerUp={steer(0)} onPointerCancel={steer(0)} onPointerLeave={e => s.steer < 0 && steer(0)(e)}>
            ▲
          </button>
          <button aria-label="Steer south" disabled={!active} data-on={s.steer > 0 || undefined} onPointerDown={steer(1)} onPointerUp={steer(0)} onPointerCancel={steer(0)} onPointerLeave={e => s.steer > 0 && steer(0)(e)}>
            ▼
          </button>
        </div>
        <button className="aeo-sail" aria-label="Hold for full sail" disabled={!active} data-on={s.sail || undefined} onPointerDown={sail(true)} onPointerUp={sail(false)} onPointerCancel={sail(false)} onPointerLeave={e => s.sail && sail(false)(e)}>
          Sail
        </button>
      </div>
    </div>
  );
}

/** The wind's strength on the gauge: the steady wind, plus a crosswind or golden gust over the ship. */
export function windKnots(s: WindState) {
  const cross = crosswindAt(s);
  return Math.round(6 + Math.abs(s.gust) * 0.55 + (cross ? cross.push / 14 : 0) + (s.boost > 0 ? 6 : 0));
}

function ShipIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 32 24" width="30" height="22" data-on={on || undefined} aria-hidden="true">
      <path d="M15 2v15" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 4.5q7-1.8 14 0l-1 9q-6-1.4-12 0z" fill="currentColor" opacity="0.92" />
      <path d="M2 16.5h28l-4 5H6z" fill="currentColor" />
      <path d="M27 16.5q3-3 3-6" stroke="currentColor" strokeWidth="1.6" fill="none" />
    </svg>
  );
}

function WindIcon() {
  return (
    <svg viewBox="0 0 28 20" width="26" height="18" aria-hidden="true">
      <path d="M2 7h15a4 4 0 1 0-4-4M2 12h20a4 4 0 1 1-4 4M2 16.5h9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------

function drawWind(f: SceneFrame, s: WindState, fx: WindFx, shakeStrength: number) {
  const { c, w, h, t, dt } = f;
  const L = layoutOf(w, h);
  const { X, Y, sx } = L;

  // The engine ticks at about 30 Hz; between its ticks the frame carries the motion on.
  if (s.distance !== fx.seen) {
    fx.seen = s.distance;
    fx.stamp = t;
  }
  const lead = s.done ? 0 : Math.min(0.05, (t - fx.stamp) / 1000);
  let view = s.distance + s.speed * lead;
  let shipY = clamp(s.y + s.vy * lead, 0, FIELD_H);
  // The harbour: after a won voyage the ship glides on into it.
  let glide = 0;
  if (s.done) {
    if (!fx.doneAt) fx.doneAt = t || 1;
    glide = clamp01((t - fx.doneAt) / 2400);
    if (s.won) {
      const secs = (t - fx.doneAt) / 1000;
      view += s.speed * Math.min(secs, 2.4) * (1 - Math.min(secs, 2.4) / 4.8);
      shipY = lerp(shipY, 150, easeOutCubic(glide) * 0.6);
    }
  } else fx.doneAt = 0;
  const shift = view - s.distance;
  const gx = (x: number) => x - shift;
  const worldX = (wx: number) => SHIP_X + wx - view;
  const progress = clamp01(s.distance / s.course);
  const storm = s.ramp && !s.practice ? clamp01((progress - 0.55) / 0.45) : 0;

  // --- Events -----------------------------------------------------------------
  // With reduced motion the clock stands still: no pops, sparks or flashes that would never fade.
  const moving = !f.still;
  const shipSX = X(SHIP_X), shipSY = Y(shipY);
  if (fx.edges.rise("hits", s.hits) > 0 && moving) {
    fx.shake.add(0.7);
    fx.hurt = 1;
    fx.particles.burst(40, f.fx || 0.4, () => ({ kind: "drop", x: shipSX + (Math.random() - 0.3) * 60, y: shipSY - 10, vx: (Math.random() - 0.5) * 420, vy: -120 - Math.random() * 300, life: 0.9, size: 2.6, color: "#eefaff", gravity: 700, drag: 1 }));
    pop(fx, "HULL STRUCK", shipSX, shipSY - 150, "#ff9a7a", 30, t);
  }
  if (fx.edges.rise("blessings", s.blessings) > 0 && moving) {
    const repair = /shipwright/i.test(s.feedback);
    pop(fx, repair ? "HULL MENDED" : "GUST!", shipSX + 110, shipSY - 150, repair ? "#9ff2b0" : "#ffd76a", repair ? 30 : 44, t);
    fx.particles.burst(34, f.fx || 0.4, () => ({ kind: "spark", x: shipSX + (Math.random() - 0.5) * 120, y: shipSY - 60 - Math.random() * 80, vx: 120 + Math.random() * 260, vy: (Math.random() - 0.5) * 120, life: 0.9, size: 9, color: repair ? "#7dffb0" : "#ffcf55", drag: 2 }));
  }
  const passedNow = fx.edges.rise("gates", s.gatesPassed);
  const perfectNow = fx.edges.rise("perfect", s.perfectPasses);
  if (passedNow > 0 && moving) {
    const g = s.gates.filter(q => q.passed).sort((a, b) => b.x - a.x)[0];
    if (g) fx.gateFlash.set(Math.round(g.center * 1000 + g.gap), t);
    pop(fx, perfectNow > 0 ? "PERFECT +125" : "+50", shipSX + 40, shipSY - 210, perfectNow > 0 ? "#ffe6a0" : "#e8f6ff", perfectNow > 0 ? 30 : 24, t);
  }
  if (fx.edges.rise("winds", s.windCount) > 0 && moving) pop(fx, "CROSSWIND!", w * 0.72, h * 0.36, "#d9b4ff", 34, t);
  if (fx.edges.rise("helm", s.liftHistory.length ? s.liftHistory[s.liftHistory.length - 1] : 0) > 0 && moving) {
    fx.particles.burst(8, f.fx || 0.4, () => ({ kind: "foam", x: shipSX + HULL * sx * 0.9, y: shipSY + (Math.random() - 0.5) * 8, vx: 40 + Math.random() * 60, vy: (s.steer || 1) * 30 + (Math.random() - 0.5) * 40, life: 0.7, size: 7, color: "#ffffff", drag: 2 }));
  }
  fx.hurt = moving ? Math.max(0, fx.hurt - dt * 1.6) : 0;
  fx.sail = moving ? lerp(fx.sail, s.sail ? 1 : 0, Math.min(1, dt * 6)) : s.sail ? 1 : 0;
  fx.particles.update(dt);
  for (const [k, at] of fx.gateFlash) if (t - at > 2000) fx.gateFlash.delete(k);

  const shakeAt = fx.shake.offset(t, dt || 0.016, shakeStrength * (f.still ? 0 : 1), 14);
  c.save();
  c.translate(shakeAt.x, shakeAt.y);

  const gates = [...s.gates].sort((a, b) => a.x - b.x);
  drawSky(f, L, view, storm);
  drawOcean(f, L, view, storm);
  // The winds on the water lie under the coasts.
  drawCurrents(f, s, L, view, worldX);
  for (const g of gates) if (!g.passed) drawGoldLane(f, s, L, g, gx);
  drawFarStrip(c, L, view);
  // The harbour on the far shore beyond the last gate: its quay reaches the bow as the voyage ends.
  drawHarbor(c, L, worldX(s.course));
  for (const g of gates) drawHeadland(c, L, g, gx, "far");
  drawShallowsFoam(c, L, gates, gx, t, f.fx);
  // Aeolus hangs in the sky in front of the far coast, as in the reference; only the
  // upper land passes behind him, never a gate's tip or buoy.
  drawAeolus(f, s, L, view, t);
  for (const wind of s.winds) drawCrosswind(f, s, L, wind, gx);

  // The ship's wake: foam left on the water, moving off with it.
  if (dt > 0 && t >= fx.nextWake && !(s.done && !s.won)) {
    fx.wake.push({ wx: view - HULL * 0.85, y: shipY, t });
    fx.nextWake = t + 34;
  }
  fx.wake = fx.wake.filter(p => t - p.t < 1700);
  drawWake(c, L, fx.wake, worldX, t, s.speed, f.fx);

  // Buoys and the ship, nearest last.
  type Thing = { y: number; draw: () => void };
  const things: Thing[] = [];
  for (const g of gates) {
    const tips = gateTips(g), x = gx(g.x);
    if (x < SHIP_X - 400 || x > SHIP_X + 1000) continue;
    const flashAt = fx.gateFlash.get(Math.round(g.center * 1000 + g.gap));
    const glow = flashAt ? clamp01(1 - (t - flashAt) / 900) : 0;
    things.push({ y: tips.far, draw: () => drawBuoy(c, L, x, tips.far, t, g, glow) });
    things.push({ y: tips.near, draw: () => drawBuoy(c, L, x, tips.near, t + 700, g, glow) });
  }
  things.push({ y: shipY, draw: () => drawShip(f, s, L, shipY, fx, glide) });
  things.sort((a, b) => a.y - b.y).forEach(thing => thing.draw());

  for (const g of gates) drawHeadland(c, L, g, gx, "near");
  drawNearStrip(c, L, view);

  // Spray off the bow under full sail or a golden gust.
  if (!s.done && f.fx > 0 && dt > 0) {
    const fast = (s.sail ? 0.35 : 0) + (s.boost > 0 ? 0.5 : 0);
    if (Math.random() < fast * f.fx) fx.particles.emit({ kind: "foam", x: shipSX + HULL * sx * 0.95, y: shipSY - 4, vx: 60 + Math.random() * 120, vy: -40 - Math.random() * 60, life: 0.6, size: 5 + Math.random() * 4, color: "#ffffff", gravity: 260, drag: 1.5 });
  }
  fx.particles.draw(c);
  drawPops(c, fx, t);

  // Storm light, hurt flash and the frame's vignette.
  if (storm > 0) {
    c.fillStyle = `rgba(40,30,80,${storm * 0.16})`;
    c.fillRect(-30, -30, w + 60, h + 60);
  }
  if (fx.hurt > 0) {
    c.fillStyle = `rgba(255,60,40,${fx.hurt * 0.14})`;
    c.fillRect(-30, -30, w + 60, h + 60);
  }
  const vg = c.createRadialGradient(w / 2, h * 0.55, h * 0.45, w / 2, h * 0.55, h * 1.1);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(6,14,24,0.42)");
  c.fillStyle = vg;
  c.fillRect(-30, -30, w + 60, h + 60);
  c.restore();
}

const easeOutCubic = (k: number) => 1 - (1 - k) ** 3;

function pop(fx: WindFx, text: string, x: number, y: number, color: string, size: number, t: number) {
  fx.pops.push({ text, x, y, born: t, color, size, life: 1300 });
  if (fx.pops.length > 6) fx.pops.shift();
}

function drawPops(c: CanvasRenderingContext2D, fx: WindFx, t: number) {
  fx.pops = fx.pops.filter(p => t - p.born < p.life);
  c.save();
  c.textAlign = "center";
  c.textBaseline = "middle";
  for (const p of fx.pops) {
    const k = (t - p.born) / p.life;
    const rise = easeOutCubic(Math.min(1, k * 1.6)) * 40;
    const scale = k < 0.12 ? 0.6 + (k / 0.12) * 0.5 : k < 0.22 ? 1.1 - ((k - 0.12) / 0.1) * 0.1 : 1;
    c.globalAlpha = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
    c.font = `italic 700 ${Math.round(p.size * scale)}px "Cinzel Variable", "Cinzel", serif`;
    c.lineWidth = p.size * 0.16;
    c.strokeStyle = "rgba(40,22,6,0.85)";
    c.lineJoin = "round";
    c.strokeText(p.text, p.x, p.y - rise);
    c.fillStyle = p.color;
    c.shadowColor = p.color;
    c.shadowBlur = 16;
    c.fillText(p.text, p.x, p.y - rise);
    c.shadowBlur = 0;
  }
  c.restore();
}

// ---------------------------------------------------------------------------
// Sky, sea and Aeolus
// ---------------------------------------------------------------------------

function drawSky(f: SceneFrame, L: Layout, view: number, storm: number) {
  const { c, w, t } = f;
  const top = L.horizon + 30;
  const g = c.createLinearGradient(0, 0, 0, top);
  g.addColorStop(0, mix("#3f86d8", "#2c3560", storm));
  g.addColorStop(0.6, mix("#86c3f0", "#6a6f99", storm));
  g.addColorStop(1, mix("#d9eefa", "#9da2bd", storm));
  c.fillStyle = g;
  c.fillRect(-30, -30, w + 60, top + 30);
  // The sun, high in the west.
  const sun = c.createRadialGradient(w * 0.08, -20, 0, w * 0.08, -20, top * 1.4);
  sun.addColorStop(0, `rgba(255,246,214,${0.75 - storm * 0.5})`);
  sun.addColorStop(1, "rgba(255,246,214,0)");
  c.fillStyle = sun;
  c.fillRect(-30, -30, w + 60, top + 30);
  // Clouds drifting with the wind, slower than the sea.
  const cloud = cachedLayer("aeo-cloud", 360, 170, paintCloud);
  for (let i = 0; i < 7; i++) {
    const span = w + 900;
    const x = (((hash(i * 5.3) * span - view * 0.12 * L.sx - t * 0.006 * (1 + hash(i))) % span) + span) % span - 450;
    const y = top * (0.08 + hash(i * 2.7) * 0.55);
    const k = 0.55 + hash(i * 8.1) * 0.75;
    c.globalAlpha = 0.8 - storm * 0.2;
    c.drawImage(cloud, x, y, 360 * k, 170 * k);
  }
  c.globalAlpha = 1;
  // Distant islands on the horizon, hazy, drifting slowly.
  const far = art("coastline-02"), far2 = art("coastline-01");
  for (let i = -1; i < 5; i++) {
    const img = i % 2 ? far : far2;
    if (!img) continue;
    const span = 760;
    const x = (((i * span - view * 0.3 * L.sx) % (span * 5)) + span * 5) % (span * 5) - span;
    const k = 0.42 + hash(i * 3.3) * 0.12;
    const iw = img.width * k, ih = img.height * k;
    c.globalAlpha = 0.55;
    c.drawImage(img, x, L.horizon + 26 - ih, iw, ih);
  }
  c.globalAlpha = 1;
  const haze = c.createLinearGradient(0, L.horizon - 120, 0, L.horizon + 30);
  haze.addColorStop(0, "rgba(214,236,250,0)");
  haze.addColorStop(1, mix("rgba(214,236,250,0.75)", "rgba(150,155,190,0.7)", storm));
  c.fillStyle = haze;
  c.fillRect(-30, L.horizon - 120, w + 60, 150);
}

function paintCloud(g: CanvasRenderingContext2D, w: number, h: number) {
  const puffs = [[0.22, 0.62, 0.2], [0.38, 0.45, 0.26], [0.58, 0.42, 0.24], [0.74, 0.58, 0.19], [0.5, 0.66, 0.22], [0.3, 0.72, 0.15], [0.68, 0.72, 0.15]];
  for (const [x, y, r] of puffs) {
    const rad = g.createRadialGradient(x * w - r * w * 0.2, y * h - r * w * 0.25, 0, x * w, y * h, r * w);
    rad.addColorStop(0, "rgba(255,255,255,0.98)");
    rad.addColorStop(0.55, "rgba(240,246,252,0.9)");
    rad.addColorStop(0.85, "rgba(196,216,236,0.55)");
    rad.addColorStop(1, "rgba(190,210,232,0)");
    g.fillStyle = rad;
    g.beginPath();
    g.arc(x * w, y * h, r * w, 0, Math.PI * 2);
    g.fill();
  }
}

function drawOcean(f: SceneFrame, L: Layout, view: number, storm: number) {
  const { c, w, h, t } = f;
  const top = L.horizon;
  const sea = art("ocean");
  c.fillStyle = mix("#0f7c8c", "#26506a", storm);
  c.fillRect(-30, top, w + 60, h - top + 30);
  if (sea) {
    // The texture rides with the field: it moves exactly as the gates do.
    const tw = 720, th = (tw * sea.height) / sea.width / FORESHORTEN * 1.25;
    const ox = -((((view * L.sx) % tw) + tw) % tw);
    for (let x = ox - tw; x < w + 30; x += tw) for (let y = top - 2; y < h + 30; y += th) c.drawImage(sea, x, y, tw + 1, th + 1);
    // A second, larger layer drifting on its own: the swell under the surface.
    c.globalAlpha = 0.3;
    c.globalCompositeOperation = "overlay";
    const tw2 = 1100, th2 = (tw2 * sea.height) / sea.width / FORESHORTEN * 1.25;
    const ox2 = -((((view * L.sx * 0.92 + t * 0.02) % tw2) + tw2) % tw2);
    const oy2 = -(((t * 0.006) % th2) + th2) % th2;
    for (let x = ox2 - tw2; x < w + 30; x += tw2) for (let y = top + oy2 - th2; y < h + 30; y += th2) c.drawImage(sea, x, y, tw2 + 1, th2 + 1);
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
  }
  // The horizon: sky haze laid over the sea's far edge, so the two meet without a seam.
  const seam = c.createLinearGradient(0, top - 10, 0, top + 70);
  seam.addColorStop(0, mix("rgba(220,238,250,0.95)", "rgba(160,165,195,0.95)", storm));
  seam.addColorStop(1, "rgba(220,238,250,0)");
  c.fillStyle = seam;
  c.fillRect(-30, top - 10, w + 60, 80);
  // The Aegean's turquoise in the shallows near the viewer, haze toward the horizon.
  const tint = c.createLinearGradient(0, top, 0, h);
  tint.addColorStop(0, mix("rgba(180,226,236,0.55)", "rgba(120,130,170,0.55)", storm));
  tint.addColorStop(0.22, "rgba(40,170,190,0.12)");
  tint.addColorStop(0.7, "rgba(30,200,210,0.2)");
  tint.addColorStop(1, "rgba(60,220,220,0.3)");
  c.fillStyle = tint;
  c.fillRect(-30, top, w + 60, h - top + 30);
  // Sun glints, fixed to the water.
  if (f.fx > 0) {
    c.save();
    c.globalCompositeOperation = "lighter";
    const span = 2200;
    for (let i = 0; i < 46 * f.fx; i++) {
      const wx = hash(i * 3.7) * span;
      const fxp = ((((wx - view) % span) + span) % span) - 200;
      const x = L.X(SHIP_X + fxp), y = L.Y(hash(i * 9.1) * FIELD_H);
      const tw = Math.max(0, Math.sin(t / (380 + hash(i) * 300) + i * 2.1));
      if (tw < 0.3) continue;
      const r = 2 + tw * 5;
      c.globalAlpha = tw * 0.7;
      c.drawImage(glowSprite("#ffffff"), x - r, y - r * 0.5, r * 2, r);
    }
    c.restore();
  }
}

/** Aeolus in his cloud, high in the east, facing the ship. He draws breath before each crosswind and blows it down onto the water. */
function drawAeolus(f: SceneFrame, s: WindState, L: Layout, view: number, t: number) {
  const { c, w, h } = f;
  const god = art("aeolus");
  const since = s.elapsed - s.moodAt;
  const inhale = s.mood === "inhale" ? clamp01(since / 1300) : 0;
  const blow = s.mood === "blow" ? clamp01(1 - since / 900) : 0;
  const breathe = 1 + Math.sin(t / 1300) * 0.012 + inhale * 0.08 - blow * 0.05;
  const gh = h * 0.25 * breathe, gw = god ? (gh * god.width) / god.height : gh * 1.45;
  const cx = w * 0.79 + Math.sin(t / 2100) * 8 + (blow > 0 ? Math.sin(t / 30) * 3 * blow : 0);
  const cy = h * 0.235 + Math.sin(t / 1700) * 5;
  // His aura: blue at rest, purple as he draws breath.
  const aura = c.createRadialGradient(cx, cy, 0, cx, cy, gh * 0.95);
  const tint = inhale > 0 || blow > 0 ? `rgba(184,120,255,${0.18 + inhale * 0.4 + blow * 0.3})` : "rgba(170,215,255,0.2)";
  aura.addColorStop(0, tint);
  aura.addColorStop(1, "rgba(170,215,255,0)");
  c.fillStyle = aura;
  c.fillRect(cx - gh, cy - gh, gh * 2, gh * 2);
  if (god) {
    c.save();
    c.translate(cx, cy);
    // Mirrored, so he faces west, down the channel toward the ship.
    c.scale(-1, 1);
    c.rotate(-0.04 + inhale * 0.05 - blow * 0.06);
    c.drawImage(god, -gw / 2, -gh / 2, gw, gh);
    if (inhale > 0) {
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = inhale * 0.25 * (0.7 + 0.3 * Math.sin(t / 70));
      c.drawImage(god, -gw / 2, -gh / 2, gw, gh);
    }
    c.restore();
  }
  // The mouth, after mirroring: a little left of centre.
  const mouth = { x: cx - gw * 0.02, y: cy - gh * 0.02 };
  // Each crosswind: breath drawn in from the water, then blown down onto it.
  for (const wind of s.winds) {
    const top = bandTop(L, wind, view, s);
    if (top.x < -200 || top.x > w + 400) continue;
    const warn = wind.warn > 0;
    drawBreath(c, mouth, top, t, warn ? inhale : 1, warn, f.fx);
  }
}

/** Where a crosswind band meets the far shore, in screen space. */
function bandTop(L: Layout, wind: Crosswind, view: number, s: WindState) {
  const shift = view - s.distance;
  const lean = wind.dir > 0 ? 70 : 0;
  return { x: L.X(wind.x - shift + lean + wind.len / 2), y: L.Y(-10) };
}

function drawBreath(c: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }, t: number, strength: number, drawing: boolean, fxAmount: number) {
  if (strength <= 0) return;
  const cp = { x: (from.x + to.x) / 2 + 40, y: from.y + (to.y - from.y) * 0.15 };
  const at = (u: number) => ({ x: (1 - u) ** 2 * from.x + 2 * (1 - u) * u * cp.x + u * u * to.x, y: (1 - u) ** 2 * from.y + 2 * (1 - u) * u * cp.y + u * u * to.y });
  c.save();
  c.globalCompositeOperation = "lighter";
  c.lineCap = "round";
  // The stream itself: soft strands, wider as they fall.
  for (let k = 0; k < 4; k++) {
    c.beginPath();
    for (let i = 0; i <= 24; i++) {
      const u = i / 24, p = at(u);
      const wob = Math.sin(u * 9 + t / 160 + k * 1.7) * (6 + u * 26);
      if (i) c.lineTo(p.x + wob, p.y + wob * 0.3);
      else c.moveTo(p.x, p.y);
    }
    c.strokeStyle = drawing ? `rgba(200,160,255,${0.16 * strength})` : `rgba(214,176,255,${0.26 * strength})`;
    c.lineWidth = 3 + k * 5;
    c.stroke();
  }
  // Swirls travelling along it: toward the mouth while he draws breath, away when he blows.
  if (fxAmount > 0) {
    for (let i = 0; i < 10; i++) {
      let u = (i / 10 + t / (drawing ? -1400 : 900)) % 1;
      if (u < 0) u += 1;
      const p = at(u), r = 6 + u * 16;
      c.globalAlpha = Math.sin(u * Math.PI) * strength * 0.8;
      c.drawImage(glowSprite("#d8b8ff"), p.x - r, p.y - r, r * 2, r * 2);
    }
  }
  c.restore();
}

// ---------------------------------------------------------------------------
// The coasts
// ---------------------------------------------------------------------------

function drawPiece(c: CanvasRenderingContext2D, L: Layout, shore: ShoreId, flip: boolean, rect: { x: number; y: number; w: number; h: number }, alpha = 1, shade = 0) {
  const img = art(shore);
  if (!img) return;
  const x = L.X(rect.x), y = L.Y(rect.y), pw = rect.w * L.sx, ph = rect.h * L.sy;
  if (x > L.X(SHIP_X) + 4000 || x + pw < -200) return;
  c.save();
  c.globalAlpha = alpha;
  // Backing land sits a little in shadow (a cached darker copy: no per-frame filter).
  const src = shade > 0 ? filtered(img, `aeo-shade-${shore}`, `brightness(${1 - shade}) saturate(0.9)`) : img;
  if (flip) {
    c.translate(x + pw, y);
    c.scale(-1, 1);
    c.drawImage(src, 0, 0, pw, ph);
  } else c.drawImage(src, x, y, pw, ph);
  c.restore();
}

const piece = (shore: ShoreId, side: "far" | "near", flip: boolean): Headland => ({ shore, side, width: SHORE_WIDTH[shore], flip });

/** The northern shore: coast pieces end to end along the far edge of the channel. */
function drawFarStrip(c: CanvasRenderingContext2D, L: Layout, view: number) {
  for (let k = Math.floor((view - 600) / FAR_STRIP); k <= Math.ceil((view + 1400) / FAR_STRIP); k++) {
    const shore: ShoreId = ((k % 2) + 2) % 2 ? "coastline-02" : "coastline-01";
    const h = piece(shore, "far", hash(k * 7.3) > 0.5);
    // Its rocks meet the water where the hull would strike the open shore.
    const rect = headlandRect(h, SHIP_X + k * FAR_STRIP + hash(k * 1.9) * 30 - view, 4 - hash(k * 4.1) * 8);
    drawPiece(c, L, shore, h.flip, rect);
  }
}

/** The southern shore: rock and olive in the foreground, the channel's near edge. */
function drawNearStrip(c: CanvasRenderingContext2D, L: Layout, view: number) {
  for (let k = Math.floor((view - 600) / NEAR_STRIP); k <= Math.ceil((view + 1400) / NEAR_STRIP); k++) {
    const shore: ShoreId = hash(k * 3.1) > 0.62 ? "island" : "coastline-02";
    const h = piece(shore, "near", hash(k * 5.7) > 0.5);
    const rect = headlandRect(h, SHIP_X + k * NEAR_STRIP + 90 + hash(k * 2.3) * 30 - view, 396 + hash(k * 6.2) * 6);
    drawPiece(c, L, shore, h.flip, rect);
  }
}

/**
 * One side of a gate's narrows: the coast piece whose traced outline the hull
 * collides with, and behind it (north) or in front of it (south) more coast,
 * so the land reads as solid all the way to the shore, as the engine treats it.
 */
function drawHeadland(c: CanvasRenderingContext2D, L: Layout, g: WindGate, gx: (x: number) => number, side: "far" | "near") {
  const x = gx(g.x);
  if (x < SHIP_X - 600 || x > SHIP_X + 1500) return;
  const pair = gateHeadlands(g.look ?? 0), tips = gateTips(g);
  const h = side === "far" ? pair.far : pair.near;
  const rect = headlandRect(h, x, side === "far" ? tips.far : tips.near);
  if (side === "far") {
    // Backing land up to the northern shore.
    let top = rect.y, k = 0;
    while (top > -40 && k < 3) {
      const shore: ShoreId = (g.look ?? 0) % 2 ? "coastline-01" : "coastline-02";
      const back = piece(shore, "far", k % 2 === 0);
      const r = headlandRect(back, x + (k % 2 ? -40 : 50), top + rect.h * 0.35);
      drawPiece(c, L, shore, back.flip, r, 1, 0.12);
      top = r.y;
      k++;
    }
    drawPiece(c, L, h.shore, h.flip, rect);
  } else {
    drawPiece(c, L, h.shore, h.flip, rect);
    let bottom = rect.y + rect.h, k = 0;
    while (bottom < FIELD_H + 30 && k < 3) {
      const shore: ShoreId = k % 2 ? "island" : "coastline-02";
      const front = piece(shore, "near", (g.look ?? 0) % 2 === 0);
      const r = headlandRect(front, x + (k % 2 ? 30 : -20), bottom - rect.h * 0.45);
      drawPiece(c, L, shore, front.flip, r);
      bottom = r.y + r.h;
      k++;
    }
  }
}

/** Surf breaking along the tips of each narrows. */
function drawShallowsFoam(c: CanvasRenderingContext2D, L: Layout, gates: WindGate[], gx: (x: number) => number, t: number, fxAmount: number) {
  if (fxAmount <= 0) return;
  c.save();
  c.globalCompositeOperation = "lighter";
  for (const g of gates) {
    const x = gx(g.x);
    if (x < SHIP_X - 400 || x > SHIP_X + 1000) continue;
    const tips = gateTips(g);
    for (const [y, dir] of [[tips.far, 1], [tips.near, -1]] as const) {
      for (let k = 0; k < 3; k++) {
        const phase = (t / 1400 + k / 3) % 1;
        c.strokeStyle = `rgba(235,250,255,${(1 - phase) * 0.35})`;
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(L.X(x), L.Y(y + dir * (2 + phase * 6)), (30 + phase * 40) * L.sx * 0.5, (4 + phase * 5) * L.sy, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }
  }
  c.restore();
}

/** The harbour, its left edge at `fieldX`: past the last gate, it reaches the bow as the voyage ends. */
function drawHarbor(c: CanvasRenderingContext2D, L: Layout, fieldX: number) {
  if (!art("harbor") || fieldX > SHIP_X + 1400) return;
  const h = piece("harbor", "far", false);
  const at = headlandRect(h, 0, 150);
  drawPiece(c, L, "harbor", false, { ...at, x: fieldX + HULL + 10 });
}

// ---------------------------------------------------------------------------
// The winds
// ---------------------------------------------------------------------------

/** A glowing ribbon through screen points: a wide faint glow, a body and a bright core. */
function ribbon(c: CanvasRenderingContext2D, pts: { x: number; y: number }[], width: number, rgb: string, alpha: number, x0: number, x1: number) {
  if (pts.length < 2 || alpha <= 0) return;
  const grad = (a: number) => {
    const g = c.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, `rgba(${rgb},0)`);
    g.addColorStop(0.18, `rgba(${rgb},${a})`);
    g.addColorStop(0.82, `rgba(${rgb},${a})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    return g;
  };
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
  c.lineJoin = "round";
  c.lineCap = "round";
  // The body is painted over the water so its colour holds; the core is added light.
  const mode = c.globalCompositeOperation;
  c.globalCompositeOperation = "source-over";
  for (const [wk, ak] of [[3.4, 0.16], [1.7, 0.42]] as const) {
    c.strokeStyle = grad(alpha * ak);
    c.lineWidth = width * wk;
    c.stroke();
  }
  c.globalCompositeOperation = "lighter";
  c.strokeStyle = grad(alpha * 0.9);
  c.lineWidth = width * 0.5;
  c.stroke();
  c.globalCompositeOperation = mode;
}

/** A ribbon running down the screen (a crosswind band): its alpha fades in and out along its length. */
function ribbonV(c: CanvasRenderingContext2D, pts: { x: number; y: number }[], width: number, rgb: string, alpha: number) {
  const g = (a: number) => {
    const grad = c.createLinearGradient(0, pts[0].y, 0, pts[pts.length - 1].y);
    grad.addColorStop(0, `rgba(${rgb},${a * 0.3})`);
    grad.addColorStop(0.2, `rgba(${rgb},${a})`);
    grad.addColorStop(0.85, `rgba(${rgb},${a})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    return grad;
  };
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = g(alpha * 0.25);
  c.lineWidth = width * 3;
  c.stroke();
  c.strokeStyle = g(alpha * 0.6);
  c.lineWidth = width * 1.5;
  c.stroke();
  c.globalCompositeOperation = "lighter";
  c.strokeStyle = g(alpha * 0.8);
  c.lineWidth = width * 0.45;
  c.stroke();
  c.globalCompositeOperation = "source-over";
}

/** ">>" marks along a wind, pointing the way it blows. */
function chevrons(c: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number, rgb: string, alpha: number, count = 2) {
  if (alpha <= 0) return;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.lineCap = "round";
  c.lineJoin = "round";
  for (let i = 0; i < count; i++) {
    const ox = i * size * 0.75 - ((count - 1) * size * 0.75) / 2;
    c.beginPath();
    c.moveTo(ox - size * 0.35, -size * 0.42);
    c.lineTo(ox + size * 0.2, 0);
    c.lineTo(ox - size * 0.35, size * 0.42);
    c.strokeStyle = `rgba(${rgb},${alpha * 0.35})`;
    c.lineWidth = size * 0.42;
    c.stroke();
    c.strokeStyle = `rgba(255,255,255,${alpha * 0.95})`;
    c.lineWidth = size * 0.16;
    c.stroke();
  }
  c.restore();
}

/** The steady wind: blue ribbons over the water, leaning with its push across the channel. */
function drawCurrents(f: SceneFrame, s: WindState, L: Layout, view: number, worldX: (wx: number) => number) {
  const { c, t } = f;
  const lean = clamp(s.gust / 40, -1, 1) * 0.16;
  const strength = 0.45 + clamp01(Math.abs(s.gust) / 34) * 0.4;
  c.save();
  c.globalCompositeOperation = "lighter";
  const span = 1500, count = 5;
  for (let i = 0; i < count; i++) {
    const base = Math.floor((view - 300) / span) * span;
    for (const cycle of [base, base + span]) {
      const wx0 = cycle + i * (span / count) + hash(i * 2.2) * 120;
      const len = 380 + hash(i * 4.4) * 200;
      const yb = 50 + hash(i * 6.6 + Math.floor(cycle / span)) * 300;
      const pts: { x: number; y: number }[] = [];
      for (let k = 0; k <= 28; k++) {
        const u = k / 28;
        const fxp = worldX(wx0 + u * len);
        const fy = clamp(yb + Math.sin(u * 5 + t / 900 + i) * 8 + (u - 0.5) * len * lean, 30, FIELD_H - 30);
        pts.push({ x: L.X(fxp), y: L.Y(fy) });
      }
      if (pts[pts.length - 1].x < -100 || pts[0].x > f.w + 100) continue;
      ribbon(c, pts, 9, "60,190,255", 0.75 * strength, pts[0].x, pts[pts.length - 1].x);
      // A second, thinner strand.
      ribbon(c, pts.map(p => ({ x: p.x, y: p.y + 11 + Math.sin(p.x / 60 + t / 500) * 3 })), 4, "120,225,255", 0.6 * strength, pts[0].x, pts[pts.length - 1].x);
      for (let m = 0; m < 2; m++) {
        const u = ((t / 2600 + m / 2 + hash(i)) % 1);
        const k = Math.min(27, Math.floor(u * 28)), a = pts[k], b = pts[k + 1];
        chevrons(c, a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), 24, "70,200,255", Math.sin(u * Math.PI) * strength);
      }
    }
  }
  c.restore();
}

/** A golden gust: the lane of fair wind leading into a gate. */
function drawGoldLane(f: SceneFrame, s: WindState, L: Layout, g: WindGate, gx: (x: number) => number) {
  const { c, t } = f;
  const x1 = gx(g.x), x0 = x1 - GOLD_LANE;
  if (L.X(x0) > f.w + 50 || L.X(x1) < -50) return;
  const inside = goldenGustAt(s) === g;
  const strength = g.collected ? (inside ? 0.8 : 0.22) : 1;
  const rgb = g.pickup === "repair" ? "120,240,150" : "255,190,40";
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let strand = -1; strand <= 1; strand++) {
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k <= 26; k++) {
      const u = k / 26;
      const y = g.center + strand * GOLD_HALF * 0.45 + Math.sin(u * 7 + t / 300 + strand * 2) * 4 * (1 - u * 0.5);
      pts.push({ x: L.X(x0 + u * GOLD_LANE), y: L.Y(y) });
    }
    ribbon(c, pts, strand === 0 ? 11 : 5, rgb, 0.85 * strength, L.X(x0), L.X(x1 + 20));
  }
  // Chevrons racing toward the gate, faster than the sea.
  for (let m = 0; m < 3; m++) {
    const u = (t / 1100 + m / 3) % 1;
    chevrons(c, L.X(x0 + u * GOLD_LANE), L.Y(g.center), 0, 26, rgb, Math.sin(u * Math.PI) * strength, 2);
  }
  // Motes of light in the gust.
  if (f.fx > 0) {
    for (let i = 0; i < 12; i++) {
      const u = (hash(i * 3.1) + t / 1800) % 1;
      const y = g.center + (hash(i * 7.7) - 0.5) * GOLD_HALF * 1.6;
      const r = 3 + hash(i) * 4;
      c.globalAlpha = Math.sin(u * Math.PI) * strength * 0.9;
      c.drawImage(glowSprite(g.pickup === "repair" ? "#b6ffc8" : "#ffe08a"), L.X(x0 + u * GOLD_LANE) - r, L.Y(y) - r, r * 2, r * 2);
    }
  }
  c.restore();
}

/** One of Aeolus's crosswinds: a purple band across the channel. Shimmering while he draws breath, blowing once he does. */
function drawCrosswind(f: SceneFrame, s: WindState, L: Layout, wind: Crosswind, gx: (x: number) => number) {
  const { c, t } = f;
  const x = gx(wind.x);
  const topLean = wind.dir > 0 ? 70 : 0, bottomLean = wind.dir > 0 ? 0 : 70;
  const corners = [
    { x: L.X(x + topLean), y: L.Y(-10) },
    { x: L.X(x + topLean + wind.len), y: L.Y(-10) },
    { x: L.X(x + bottomLean + wind.len), y: L.Y(FIELD_H + 10) },
    { x: L.X(x + bottomLean), y: L.Y(FIELD_H + 10) },
  ];
  if (corners[1].x < -100 || corners[0].x > f.w + 200) return;
  const warn = wind.warn > 0;
  const live = warn ? 0.35 + 0.35 * Math.abs(Math.sin(t / (90 + wind.warn * 0.12))) : 1;
  const over = !!crosswindAt(s) && crosswindAt(s)?.id === wind.id;
  c.save();
  // The band's body, painted violet over the sea so it keeps its colour on turquoise.
  const grad = c.createLinearGradient(corners[0].x, 0, corners[1].x, 0);
  grad.addColorStop(0, "rgba(110,50,200,0)");
  grad.addColorStop(0.5, `rgba(120,60,215,${(warn ? 0.2 : 0.34) * live})`);
  grad.addColorStop(1, "rgba(110,50,200,0)");
  c.beginPath();
  corners.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
  c.closePath();
  c.fillStyle = grad;
  c.fill();
  // Ribbons of wind down the band, like the reference's violet gust.
  for (const [u, width] of [[0.3, warn ? 3 : 7], [0.55, warn ? 4 : 10], [0.78, warn ? 3 : 6]] as const) {
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k <= 20; k++) {
      const v = k / 20, wob = Math.sin(v * 6 + t / 260 + u * 9) * 6;
      pts.push({ x: lerp(lerp(corners[0].x, corners[1].x, u), lerp(corners[3].x, corners[2].x, u), v) + wob, y: lerp(corners[0].y, corners[3].y, v) });
    }
    c.globalCompositeOperation = "source-over";
    ribbonV(c, pts, width, "176,110,255", (warn ? 0.55 : 0.9) * live);
  }
  if (warn) {
    c.setLineDash([10, 12]);
    c.lineDashOffset = -t / 20;
    c.strokeStyle = `rgba(224,184,255,${0.85 * live})`;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(corners[0].x, corners[0].y);
    c.lineTo(corners[3].x, corners[3].y);
    c.moveTo(corners[1].x, corners[1].y);
    c.lineTo(corners[2].x, corners[2].y);
    c.stroke();
    c.setLineDash([]);
  }
  // Streaks blowing along the band, and chevrons that show the shove.
  c.globalCompositeOperation = "lighter";
  const along = (u: number, v: number) => ({
    x: lerp(lerp(corners[0].x, corners[1].x, u), lerp(corners[3].x, corners[2].x, u), v),
    y: lerp(corners[0].y, corners[3].y, v),
  });
  const streaks = warn ? 6 : 16;
  for (let i = 0; i < streaks; i++) {
    const u = 0.12 + hash(i * 3.3) * 0.76;
    let v = (hash(i * 5.1) + (t / (warn ? 2600 : 700)) * (wind.dir > 0 ? 1 : -1)) % 1;
    if (v < 0) v += 1;
    const a = along(u, v), b = along(u, clamp01(v + (wind.dir > 0 ? 0.12 : -0.12)));
    c.strokeStyle = `rgba(236,214,255,${(warn ? 0.3 : 0.65) * live * Math.sin(v * Math.PI)})`;
    c.lineWidth = warn ? 2 : 3;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.stroke();
  }
  const angle = Math.atan2(corners[3].y - corners[0].y, corners[3].x - corners[0].x) + (wind.dir > 0 ? 0 : Math.PI);
  for (let m = 0; m < 3; m++) {
    const v = warn ? 0.2 + m * 0.3 : (((t / 1200) * (wind.dir > 0 ? 1 : -1) + m / 3) % 1 + 1) % 1;
    const p = along(0.5, v);
    chevrons(c, p.x, p.y, angle, over ? 36 : 30, "160,90,255", (warn ? 0.55 : 1) * live * Math.sin(Math.max(0.15, v) * Math.PI), 2);
  }
  c.restore();
}

// ---------------------------------------------------------------------------
// The ship, its wake, the buoys
// ---------------------------------------------------------------------------

function drawWake(c: CanvasRenderingContext2D, L: Layout, wake: { wx: number; y: number; t: number }[], worldX: (wx: number) => number, t: number, speed: number, fxAmount: number) {
  if (wake.length < 2) return;
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  // Two arms of the wake spreading from the stern, and the churned water between them.
  for (const side of [-1, 1]) {
    c.beginPath();
    wake.forEach((p, i) => {
      const age = (t - p.t) / 1000;
      const x = L.X(worldX(p.wx)), y = L.Y(p.y + side * (6 + age * 26));
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    const g = c.createLinearGradient(L.X(worldX(wake[0].wx)), 0, L.X(worldX(wake[wake.length - 1].wx)), 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(1, `rgba(255,255,255,${0.55 + clamp01(speed / 260) * 0.3})`);
    c.strokeStyle = g;
    c.lineWidth = 3;
    c.stroke();
  }
  if (fxAmount > 0) {
    for (let i = 0; i < wake.length; i += 2) {
      const p = wake[i], age = (t - p.t) / 1700;
      const r = (8 + age * 22) * (0.7 + hash(i + Math.floor(p.t)) * 0.6);
      c.globalAlpha = (1 - age) * 0.4;
      c.drawImage(glowSprite("#f4ffff"), L.X(worldX(p.wx)) - r, L.Y(p.y) - r * 0.45, r * 2, r * 0.9);
    }
  }
  c.restore();
}

function drawShip(f: SceneFrame, s: WindState, L: Layout, shipY: number, fx: WindFx, glide: number) {
  const { c, t } = f;
  const ship = art("ship");
  const depth = lerp(0.9, 1.08, shipY / FIELD_H);
  const sw = SHIP_UNITS * L.sx * depth, sh = ship ? (sw * ship.height) / ship.width : sw * 0.86;
  const x = L.X(SHIP_X), y = L.Y(shipY);
  const cross = crosswindAt(s);
  // Rocking on the swell, heeling to the wind, pitching as the helm turns her.
  const swell = Math.sin(t / 620) * 0.022 + Math.sin(t / 1730 + 1.3) * 0.014;
  const windHeel = clamp((s.gust * 5 + (cross ? cross.dir * cross.push : 0)) / 2600, -0.12, 0.12) * (s.sail ? 1 : 0.6);
  const helm = clamp(s.vy / 300, -1, 1) * 0.07;
  const sinking = s.done && !s.won ? glide : 0;
  const roll = swell + windHeel + helm + sinking * 0.5;
  const bob = Math.sin(t / 540) * 3 + Math.sin(t / 1300) * 2 + sinking * sh * 0.5;
  // Full sail leans the mast forward and fills the canvas.
  const lean = -0.05 * fx.sail - (s.boost > 0 ? 0.03 : 0);
  // Shadow and reflection on the water.
  c.save();
  c.globalAlpha = 0.28 * (1 - sinking);
  c.fillStyle = "#04303a";
  c.beginPath();
  c.ellipse(x - sw * 0.02, y + 4, sw * 0.42, sh * 0.06, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
  if (ship) {
    c.save();
    c.globalAlpha = 0.16 * (1 - sinking);
    c.translate(x, y + 6);
    c.scale(1, -0.45);
    c.rotate(-roll);
    c.drawImage(ship, -sw * SHIP_ANCHOR.x, -sh * SHIP_ANCHOR.y, sw, sh);
    c.restore();
  }
  // Foam where she meets the water.
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let k = 0; k < 2; k++) {
    const ph = (t / 900 + k / 2) % 1;
    c.strokeStyle = `rgba(240,255,255,${(1 - ph) * 0.4})`;
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(x, y + 2, sw * (0.38 + ph * 0.12), sh * (0.045 + ph * 0.03), 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
  const blink = s.invulnerable > 0 && !s.done && Math.floor(t / 110) % 2 === 0;
  if (ship) {
    c.save();
    c.translate(x, y + bob);
    c.rotate(roll);
    c.transform(1, 0, lean, 1, 0, 0);
    c.globalAlpha = blink ? 0.45 : 1 - sinking * 0.6;
    if (s.boost > 0 || glide > 0) {
      // A golden rim while a gust carries her.
      c.shadowColor = s.won ? "rgba(255,226,140,0.9)" : "rgba(255,210,100,0.85)";
      c.shadowBlur = 22;
    }
    c.drawImage(ship, -sw * SHIP_ANCHOR.x, -sh * SHIP_ANCHOR.y, sw, sh);
    c.restore();
  }
  // Bow wave.
  c.save();
  c.globalCompositeOperation = "lighter";
  const bx = x + sw * 0.43, by = y - 2;
  for (let k = 0; k < 3; k++) {
    const a = 0.35 + k * 0.08;
    c.strokeStyle = `rgba(255,255,255,${0.5 - k * 0.12})`;
    c.lineWidth = 3 - k * 0.6;
    c.beginPath();
    c.ellipse(bx - k * 10, by, 18 + k * 10 + Math.sin(t / 120 + k) * 2, 6 + k * 2, 0, Math.PI * (0.5 - a), Math.PI * (1.5 + a), true);
    c.stroke();
  }
  c.restore();
}

function drawBuoy(c: CanvasRenderingContext2D, L: Layout, x: number, y: number, t: number, g: WindGate, glow: number) {
  const img = art("buoy");
  const depth = lerp(0.9, 1.08, y / FIELD_H);
  const bh = L.sy * 122 * depth, bw = img ? (bh * img.width) / img.height : bh * 0.6;
  const sx = L.X(x), sy = L.Y(y) + Math.sin(t / 480) * 2.5;
  const lit = g.passed ? (g.hit ? 0.15 : 0.5) : 0.75;
  c.save();
  c.globalCompositeOperation = "lighter";
  const r = bh * (0.55 + glow * 0.5);
  c.globalAlpha = 0.35 * lit + glow * 0.6;
  c.drawImage(glowSprite(g.pickup === "repair" && !g.collected ? "#9dffb8" : "#ffd36a"), sx - r, sy - bh * 0.45 - r, r * 2, r * 2);
  c.restore();
  if (img) {
    c.save();
    c.translate(sx, sy);
    c.rotate(Math.sin(t / 700) * 0.05);
    c.drawImage(img, -bw / 2, -bh * 0.94, bw, bh);
    c.restore();
  }
  c.save();
  c.strokeStyle = "rgba(240,255,255,0.45)";
  c.lineWidth = 1.5;
  c.beginPath();
  c.ellipse(sx, sy, bw * 0.55, bw * 0.14, 0, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

/** Blends two colours (hex or rgba strings of the same kind) by k. */
function mix(a: string, b: string, k: number) {
  if (k <= 0) return a;
  const pa = parse(a), pb = parse(b);
  const m = pa.map((v, i) => (i < 3 ? Math.round(lerp(v, pb[i], k)) : lerp(v, pb[i], k)));
  return `rgba(${m[0]},${m[1]},${m[2]},${m[3]})`;
}
function parse(col: string): number[] {
  if (col.startsWith("#")) {
    const n = parseInt(col.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = col.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1];
  return [m[0], m[1], m[2], m[3] ?? 1];
}
