// The title screen's detail layers over the home painting, drawn in its
// effects canvas (ambient-fx.tsx) behind and in front of the existing motes and
// spray. Back to front: the Veil's storm light and lightning, the horizon fog,
// the lighthouse beam, lantern halos and their broken reflections; then the
// low sea fog, spray off the bow as it dips, embers off the lanterns,
// wind-blown spray, soft out-of-focus specks and the near fog. Each layer sits
// at its own depth, so the pointer (or, left alone, a slow idle sway) moves the
// near ones more than the far ones. The swell itself is drawn by sea-swell.tsx.

import { TITLE_DETAIL as D, polyAt, shipMotion, type Pt } from "../../lib/cinema/detail-layers";
import { FogBank, beamSprite, bokehSprite, boltPaths, flashEnvelope, glintSprite, glowSprite, rand, rgba, streakSprite, type FxDetailFactory, type FxFrame } from "./fx-kit";

const ASPECT = 1672 / 941;
const PIVOT_X = (D.pivot[0] / 100) * 1672, PIVOT_Y = (D.pivot[1] / 100) * 941;

/** Where a point painted on the ship is now, as the ship bobs and rolls on the swell (in %). */
function onShip(x: number, y: number, m: { bob: number; roll: number }): Pt {
  const px = (x / 100) * 1672 - PIVOT_X, py = (y / 100) * 941 - PIVOT_Y, c = Math.cos(m.roll), s = Math.sin(m.roll);
  return [((PIVOT_X + c * px - s * py) / 1672) * 100, ((PIVOT_Y + s * px + c * py + m.bob) / 941) * 100];
}

type Drop = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; phase: number; from: number };
type Flash = { at: number; x: number; top: number; paths: Pt[][]; color: string };

export const titleDetails: FxDetailFactory = ({ density }) => {
  // The pointer, smoothed by a critically damped spring; a slow figure-eight sway when it has been still a while.
  const target = { x: 0, y: 0 }, pos = { x: 0, y: 0 }, vel = { x: 0, y: 0 };
  let lastMove = -Infinity;
  const move = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    target.x = (e.clientX / window.innerWidth) * 2 - 1;
    target.y = (e.clientY / window.innerHeight) * 2 - 1;
    lastMove = performance.now();
  };
  window.addEventListener("pointermove", move, { passive: true });

  const [horizonFog, seaFog, nearFog] = D.fogs.map(s => new FogBank(s, ASPECT));
  const n = (count: number, min = 0) => Math.max(min, Math.round(count * density));

  let nextFlash = rand(2.5, 5), flash: Flash | null = null;
  const beamPhase = Math.PI * 0.62;
  /** The beam's clip: everything but the sail, rebuilt when the canvas changes size. */
  let sailClip: Path2D | null = null, sailFor = 0;

  const reflections = D.reflections.flatMap(r => Array.from({ length: n(r.count, 3) }, () => {
    const [x0, y0, x1, y1] = r.area, y = rand(y0, y1), depth = (y - y0) / (y1 - y0);
    return { x: rand(x0 + 0.6, x1 - 0.6), y, w: rand(1.1, 2.6) * (0.8 + depth * 0.6), ph: rand(0, 100), speed: rand(1.6, 3.2), color: r.color };
  }));

  const bursts: Drop[] = [];
  let lastCrest = Math.sin((performance.now() / 1000) * 0.9);

  const embers: Drop[] = Array.from({ length: n(D.embers.count, 4) }, () => ({ x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 0, size: 0, phase: 0, from: 0 }));
  const spawnEmber = (p: Drop, initial: boolean) => {
    p.from = Math.floor(Math.random() * D.lanterns.length);
    p.x = rand(-0.3, 0.3); p.y = rand(-0.4, 0.2); p.vx = rand(-1.2, -0.3); p.vy = rand(-2.4, -1.1);
    p.life = rand(1.8, 3.6); p.age = initial ? rand(0, p.life) : 0; p.size = rand(1, 2); p.phase = rand(0, 100);
  };
  embers.forEach(p => spawnEmber(p, true));

  const [, sy0, , sy1] = D.spray.area;
  const spray: Drop[] = Array.from({ length: n(D.spray.count, 6) }, () => ({
    x: rand(-4, 104), y: rand(sy0, sy1), vx: rand(-10, -4), vy: rand(-0.6, 0.6), age: 0, life: Infinity, size: rand(1.4, 3.4), phase: rand(0, 100), from: 0,
  }));

  const [bx0, by0, bx1, by1] = D.bokeh.area;
  const bokeh = Array.from({ length: n(D.bokeh.count, 2) }, (_, i) => ({
    x: rand(bx0, bx1), y: rand(by0, by1), vx: rand(-0.5, -0.15), vy: rand(-0.2, 0.05), size: rand(14, 34), ph: rand(0, 100), color: D.bokeh.colors[i % 2],
  }));

  /** Canvas offset for a layer at `depth`: the far ones move less than the painting, the near ones more. */
  const offset = (f: FxFrame, depth: number) => [-pos.x * depth * 0.012 * f.W, -pos.y * depth * 0.008 * f.H] as const;

  function parallax(f: FxFrame) {
    const idle = performance.now() - lastMove > 6000;
    const tx = idle ? Math.sin(f.t * 0.11) * 0.35 : target.x, ty = idle ? Math.sin(f.t * 0.17 + 1) * 0.25 : target.y;
    const w = 2.4, dt = f.dt;
    vel.x += (w * w * (tx - pos.x) - 2 * w * vel.x) * dt; pos.x += vel.x * dt;
    vel.y += (w * w * (ty - pos.y) - 2 * w * vel.y) * dt; pos.y += vel.y * dt;
  }

  function veil(f: FxFrame) {
    const { ctx, t, sx, sy, W, k } = f, v = D.veil, [ox, oy] = offset(f, -0.35);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.globalCompositeOperation = "lighter";
    if (t >= nextFlash) {
      const x = rand(v.x[0], v.x[1]), top = polyAt(v.top, x) + 2;
      flash = { at: t, x, top, paths: boltPaths(x + rand(-1, 1), top, x + rand(-3, 3), v.base), color: v.colors[Math.random() < 0.6 ? 0 : 1] };
      nextFlash = t + rand(v.every[0], v.every[1]);
    }
    const e = flash ? flashEnvelope(t - flash.at) : 0;
    // Storm light moving inside the wall; it swells under a flash.
    v.pools.forEach((p, i) => {
      const x = p.x + Math.sin(t * 0.05 + i * 2.1) * p.span, top = polyAt(v.top, x), y = top + (v.base - top) * 0.6;
      const near = flash ? Math.max(0, 1 - Math.abs(flash.x - x) / 14) : 0;
      const r = (p.r / 100) * W;
      ctx.globalAlpha = 0.05 + 0.05 * (0.5 + 0.5 * Math.sin(t * 0.37 + i * 1.7)) + 0.12 * e * near;
      ctx.drawImage(glowSprite(p.color), x * sx - r, y * sy - r * 0.7, r * 2, r * 1.4);
    });
    if (flash && e > 0) {
      const fx = flash.x * sx, mid = ((flash.top + v.base) / 2) * sy, r = 0.12 * W;
      ctx.globalAlpha = 0.36 * e;
      ctx.drawImage(glowSprite("#c9b8ff"), fx - r, mid - r * 0.8, r * 2, r * 1.6);
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (const [pass, width, alpha] of [[0, 4.5, 0.22], [1, 1.4, 0.95]] as const) {
        ctx.strokeStyle = pass ? rgba("#f6f1ff", alpha * e) : rgba(flash.color, alpha * e);
        flash.paths.forEach((path, j) => {
          ctx.lineWidth = Math.max(0.6, width * k * (j ? 0.6 : 1));
          ctx.beginPath();
          path.forEach(([x, y], i) => (i ? ctx.lineTo(x * sx, y * sy) : ctx.moveTo(x * sx, y * sy)));
          ctx.stroke();
        });
      }
      // The horizon lights up under the strike, and the sea gives back a broken column of it.
      ctx.globalAlpha = 0.6 * e;
      ctx.drawImage(streakSprite("#d9ccff"), fx - 9 * sx, v.base * sy - 2 * k, 18 * sx, 4 * k + 1);
      for (let j = 0; j < 7; j++) {
        const y = (v.base + 0.9 + j * 1.7) * sy, w = (3.2 - j * 0.3) * sx, jx = Math.sin(j * 1.7 + t * 3) * 0.4 * sx;
        ctx.globalAlpha = 0.18 * e * (1 - j / 7);
        ctx.drawImage(glintSprite("#d9ccff"), fx - w / 2 + jx, y - 1.5 * k, w, 3 * k + 1);
      }
    }
    ctx.restore();
  }

  function beam(f: FxFrame) {
    const { ctx, t, sx, sy, W, H } = f, L = D.lighthouse;
    const a = (t / L.period) * Math.PI * 2 + beamPhase, s = -Math.cos(a), facing = Math.max(0, Math.sin(a)) ** 16;
    const lx = L.lamp[0] * sx, ly = L.lamp[1] * sy;
    ctx.globalCompositeOperation = "lighter";
    // The lamp breathes, and flares as the beam swings past the camera.
    const r = (2.4 + 3.2 * facing) * sx;
    ctx.globalAlpha = 0.1 + 0.04 * Math.sin(t * 1.3) + 0.42 * facing;
    ctx.drawImage(glowSprite(L.color), lx - r, ly - r, r * 2, r * 2);
    if (s <= 0.02) return;
    if (!sailClip || sailFor !== W) {
      sailFor = W;
      sailClip = new Path2D();
      sailClip.rect(-W, -H, W * 3, H * 3);
      D.sail.forEach(([x, y], i) => (i ? sailClip!.lineTo(x * sx, y * sy) : sailClip!.moveTo(x * sx, y * sy)));
      sailClip.closePath();
    }
    const len = (L.reach / 100) * W * (0.35 + 0.65 * s), h = len * 0.14;
    ctx.save();
    ctx.clip(sailClip, "evenodd");
    ctx.translate(lx, ly);
    ctx.rotate(Math.PI + 0.02 * s);
    ctx.globalAlpha = 0.3 * s ** 1.2;
    ctx.drawImage(beamSprite(L.color), 0, -h / 2, len, h);
    ctx.restore();
  }

  function lanterns(f: FxFrame, m: { bob: number; roll: number }) {
    const { ctx, t, sx, sy } = f;
    ctx.globalCompositeOperation = "lighter";
    D.lanterns.forEach(([x, y, r], i) => {
      const [px, py] = onShip(x, y, m), breath = 0.5 + 0.5 * Math.sin(t * ((Math.PI * 2) / (3.5 + i * 0.4)) + i * 1.3);
      const rr = r * (1 + 0.08 * breath) * sx;
      ctx.globalAlpha = 0.07 + 0.07 * breath;
      ctx.drawImage(glowSprite("#ffb347"), px * sx - rr, py * sy - rr, rr * 2, rr * 2);
    });
    for (const g of reflections) {
      const flicker = 0.5 + 0.5 * Math.sin(t * g.speed + g.ph), x = g.x + Math.sin(t * 1.1 + g.y * 0.9) * 0.5;
      const w = g.w * sx, h = (1.6 + flicker) * f.k;
      ctx.globalAlpha = 0.34 * flicker * flicker;
      ctx.drawImage(glintSprite(g.color), x * sx - w / 2, g.y * sy - h / 2, w, h);
    }
  }

  function drops(f: FxFrame, m: { bob: number; roll: number }) {
    const { ctx, t, dt, sx, sy, k } = f;
    ctx.globalCompositeOperation = "lighter";
    // Spray off the bow each time it dips into the swell.
    const crest = Math.sin((performance.now() / 1000) * 0.9);
    if (lastCrest < 0 && crest >= 0) {
      for (let i = 0; i < n(14, 5); i++) {
        bursts.push({ x: D.bow[0] + rand(-0.8, 1.6), y: D.bow[1] + rand(-0.8, 0.4), vx: rand(-5, 1.5), vy: rand(-8, -3), age: 0, life: rand(0.7, 1.3), size: rand(1.4, 2.8), phase: 0, from: 0 });
      }
    }
    lastCrest = crest;
    for (let i = bursts.length - 1; i >= 0; i--) {
      const p = bursts[i];
      p.age += dt; p.vy += 14 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.age > p.life) { bursts.splice(i, 1); continue; }
      const s = p.size * k * 2;
      ctx.globalAlpha = 0.75 * Math.sin(Math.PI * (p.age / p.life));
      ctx.drawImage(glowSprite("#e9f3ff"), p.x * sx - s, p.y * sy - s, s * 2, s * 2);
    }
    // Embers lifting off the lanterns on the wind.
    for (const p of embers) {
      p.age += dt;
      if (p.age > p.life) spawnEmber(p, false);
      p.x += p.vx * dt; p.y += p.vy * dt;
      const [lx, ly] = onShip(D.lanterns[p.from][0], D.lanterns[p.from][1], m);
      const s = p.size * k * 2, flicker = 0.6 + 0.4 * Math.sin(t * 11 + p.phase);
      ctx.globalAlpha = 0.7 * Math.sin(Math.PI * (p.age / p.life)) * flicker;
      ctx.drawImage(glowSprite(D.embers.color), (lx + p.x) * sx - s, (ly + p.y) * sy - s, s * 2, s * 2);
    }
  }

  function near(f: FxFrame) {
    const { ctx, t, dt, sx, sy, k } = f;
    ctx.globalCompositeOperation = "lighter";
    let [ox, oy] = offset(f, 0.7);
    for (const p of spray) {
      p.x += p.vx * dt; p.y += (p.vy + Math.sin(t * 1.4 + p.phase) * 0.6) * dt;
      if (p.x < -4) { p.x = 104; p.y = rand(sy0, sy1); }
      const s = p.size * k * 2;
      ctx.globalAlpha = 0.2 + 0.18 * (0.5 + 0.5 * Math.sin(t * 2.3 + p.phase));
      ctx.drawImage(glowSprite(D.spray.color), p.x * sx - s + ox, p.y * sy - s + oy, s * 2, s * 2);
    }
    [ox, oy] = offset(f, 1.1);
    for (const b of bokeh) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < bx0 - 4) b.x = bx1 + 4;
      if (b.y < by0 - 4) b.y = by1 + 4; else if (b.y > by1 + 4) b.y = by0 - 4;
      const s = b.size * k;
      ctx.globalAlpha = 0.05 + 0.05 * (0.5 + 0.5 * Math.sin(t * 0.5 + b.ph));
      ctx.drawImage(bokehSprite(b.color), b.x * sx - s + ox, b.y * sy - s + oy, s * 2, s * 2);
    }
  }

  return {
    back(f) {
      parallax(f);
      const m = shipMotion(performance.now() / 1000);
      veil(f);
      const [hx, hy] = offset(f, -0.2);
      horizonFog.draw(f, hx, hy);
      beam(f);
      lanterns(f, m);
    },
    front(f) {
      const m = shipMotion(performance.now() / 1000);
      const [sx, sy] = offset(f, 0.15);
      seaFog.draw(f, sx, sy);
      drops(f, m);
      near(f);
      const [nx, ny] = offset(f, 1);
      nearFog.draw(f, nx, ny);
    },
    dispose() {
      window.removeEventListener("pointermove", move);
    },
  };
};
