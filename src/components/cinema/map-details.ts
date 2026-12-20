// The voyage chart's detail layers, drawn in its effects canvas
// (ambient-fx.tsx) with the island lights, petals and glints of MAP_FX.
// Behind them: the Veil's storm light along the horizon and its violet breath
// at the edges, the sun's road on the water, light dancing in the lagoon and
// over the reef, foam spiralling into the whirlpool, the waterfalls, the
// bobbing buoy lights, and the route itself (its dashes flowing island to
// island, motes of light sailing it, the leg into the current island
// brighter). In front: the fog banks. The static chart, the route's glow and
// the turning vortex are DOM layers (chart-overlay.tsx, whirlpool.tsx).

import { MAP_DETAIL as D, routePoint, routeStops, sampleRoute } from "../../lib/cinema/detail-layers";
import { Caustics, FogBank, boltPaths, flashEnvelope, glintSprite, glowSprite, rand, rgba, streakSprite, type FxDetailFactory, type FxFrame } from "./fx-kit";
import type { Pt } from "../../lib/cinema/detail-layers";

const ASPECT = 1672 / 941;

type Spark = { x: number; y: number; age: number; life: number; size: number };
type Fleck = { r: number; a: number };
type Flash = { at: number; x: number; paths: Pt[][] };

/** The chart's detail layers. `leg` is the index (in voyage order) of the island the player sails for next; the leg into it is drawn brighter (none for the first island, or when all are cleared). */
export function mapDetails(leg: number): FxDetailFactory {
  return ({ density }) => {
    const n = (count: number, min = 0) => Math.max(min, Math.round(count * density));
    const route = sampleRoute(undefined, 40);
    const stops = routeStops(route);
    const legRange = leg > 0 ? ([stops[leg - 1], stops[leg]] as const) : null;
    const fogs = D.fogs.map(s => new FogBank(s, ASPECT));
    const caustics = D.caustics.map(c => new Caustics(c, ASPECT));

    let paths: { W: number; route: Path2D; leg: Path2D | null } | null = null;
    const pathsFor = (f: FxFrame) => {
      if (paths?.W === f.W) return paths;
      const k = f.k, all = new Path2D();
      let legPath: Path2D | null = null;
      for (let i = 0; i < route.x.length; i++) (i ? all.lineTo(route.x[i] * k, route.y[i] * k) : all.moveTo(route.x[i] * k, route.y[i] * k));
      if (legRange) {
        legPath = new Path2D();
        const [s0, s1] = legRange, [x0, y0] = routePoint(route, s0);
        legPath.moveTo(x0 * k, y0 * k);
        for (let i = 0; i < route.x.length; i++) if (route.s[i] > s0 && route.s[i] < s1) legPath.lineTo(route.x[i] * k, route.y[i] * k);
        const [x1, y1] = routePoint(route, s1);
        legPath.lineTo(x1 * k, y1 * k);
      }
      return (paths = { W: f.W, route: all, leg: legPath });
    };

    const [gx0, gy0, gx1, gy1] = D.glitter.area;
    const glitter: Spark[] = Array.from({ length: n(D.glitter.count, 10) }, () => ({ x: 0, y: 0, age: 0, life: 0, size: 0 }));
    const newGlint = (s: Spark, initial: boolean) => {
      const depth = Math.random() ** 1.7, mid = (gx0 + gx1) / 2, half = ((gx1 - gx0) / 2) * (0.5 + 0.5 * depth);
      s.y = gy0 + (gy1 - gy0) * depth; s.x = mid + (Math.random() * 2 - 1) * half;
      s.life = rand(0.25, 0.8); s.age = initial ? rand(0, s.life) : 0; s.size = rand(0.8, 2) * (0.7 + depth * 0.6);
    };
    glitter.forEach(s => newGlint(s, true));

    const wp = D.whirlpool;
    const flecks: Fleck[] = Array.from({ length: n(wp.flecks, 12) }, () => ({ r: rand(0.15, 0.7), a: rand(0, Math.PI * 2) }));

    let nextFlash = rand(1.5, 4), flash: Flash | null = null;
    // How much of the painting's top the screen crops away (in % of its height), checked now and then:
    // on a wide window the Veil itself is above the edge, and its light spills down from there.
    let cropTop = 0, cropAt = -Infinity;
    const cropOf = (f: FxFrame) => {
      if (f.t - cropAt < 1) return cropTop;
      cropAt = f.t;
      const r = f.el.getBoundingClientRect(), view = f.el.closest(".cn-map-viewport")?.getBoundingClientRect();
      cropTop = view && r.height > 0 ? Math.min(40, Math.max(0, ((view.top - r.top) / r.height) * 100)) : 0;
      return cropTop;
    };

    function veil(f: FxFrame) {
      const { ctx, t, sx, sy, W, k } = f, v = D.veil, h = D.horizon, top = cropOf(f);
      // The storm light rides the wall, or the top edge when the wall is cropped away.
      const poolY = Math.max(6.5, top + 1.2), bloomY = Math.max(6, top - 0.5);
      ctx.globalCompositeOperation = "lighter";
      if (t >= nextFlash) {
        const x = rand(v.x[0], v.x[1]);
        flash = { at: t, x, paths: boltPaths(x + rand(-1, 1), rand(0.5, 3), x + rand(-2, 2), h - 0.4) };
        nextFlash = t + rand(v.every[0], v.every[1]);
      }
      const e = flash ? flashEnvelope(t - flash.at) : 0;
      v.pools.forEach((p, i) => {
        const x = p.x + Math.sin(t * 0.04 + i * 1.9) * p.span, r = (p.r / 100) * W;
        const near = flash ? Math.max(0, 1 - Math.abs(flash.x - x) / 12) : 0;
        ctx.globalAlpha = 0.05 + 0.05 * (0.5 + 0.5 * Math.sin(t * 0.31 + i * 2.3)) + 0.14 * e * near;
        ctx.drawImage(glowSprite(p.color), x * sx - r, poolY * sy - r * 0.45, r * 2, r * 0.9);
      });
      for (const [x, y, r, tall, color] of v.edges) {
        const rr = (r / 100) * W;
        ctx.globalAlpha = 0.06 + 0.05 * (0.5 + 0.5 * Math.sin(t * 0.25 + x * 0.1));
        ctx.drawImage(glowSprite(color), x * sx - rr, y * sy - rr * tall, rr * 2, rr * 2 * tall);
      }
      if (flash && e > 0) {
        const fx = flash.x * sx, r = 0.09 * W;
        ctx.globalAlpha = 0.28 * e;
        ctx.drawImage(glowSprite("#cdb9ff"), fx - r, bloomY * sy - r * 0.6, r * 2, r * 1.2);
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        for (const [pass, width, alpha] of [[0, 3.5, 0.22], [1, 1.1, 0.9]] as const) {
          ctx.strokeStyle = pass ? rgba("#f7f2ff", alpha * e) : rgba(v.colors[0], alpha * e);
          flash.paths.forEach((path, j) => {
            ctx.lineWidth = Math.max(0.5, width * k * (j ? 0.6 : 1));
            ctx.beginPath();
            path.forEach(([x, y], i) => (i ? ctx.lineTo(x * sx, y * sy) : ctx.moveTo(x * sx, y * sy)));
            ctx.stroke();
          });
        }
        ctx.globalAlpha = 0.45 * e;
        ctx.drawImage(streakSprite("#e2d6ff"), fx - 7 * sx, h * sy - 2 * k, 14 * sx, 4 * k + 1);
        for (let j = 0; j < 4; j++) {
          const w = (2.4 - j * 0.4) * sx;
          ctx.globalAlpha = 0.16 * e * (1 - j / 4);
          ctx.drawImage(glintSprite("#e2d6ff"), fx - w / 2, (h + 0.8 + j * 1.2) * sy - 1.2 * k, w, 2.4 * k + 1);
        }
      }
    }

    function water(f: FxFrame) {
      const { ctx, t, dt, sx, sy, k } = f;
      ctx.globalCompositeOperation = "lighter";
      // The sun's road: quick glints, crowded under the sun and widening towards the viewer.
      for (const s of glitter) {
        s.age += dt;
        if (s.age > s.life) newGlint(s, false);
        const a = Math.sin((Math.PI * s.age) / s.life), w = s.size * k * 7, h = s.size * k * 1.6;
        ctx.globalAlpha = a * a * 0.85;
        ctx.drawImage(glintSprite(D.glitter.color), s.x * sx - w / 2, s.y * sy - h / 2, w, h);
      }
      for (const c of caustics) c.draw(f);
      ctx.globalCompositeOperation = "lighter";
      // Foam spiralling into the whirlpool, faster as it nears the eye.
      const cx = wp.x * sx, cy = wp.y * sy, rx = (wp.rx / 100) * f.W, ry = rx * wp.squash;
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(0.6, 1.1 * k);
      for (const [lo, hi, alpha] of [[0.12, 0.3, 0.22], [0.3, 0.75, 0.34]] as const) {
        ctx.strokeStyle = rgba("#e6fbff", alpha);
        ctx.beginPath();
        for (const p of flecks) {
          if (p.r < lo || p.r >= hi) continue;
          const tail = p.a - 0.2 / (p.r + 0.25);
          ctx.moveTo(cx + Math.cos(tail) * p.r * rx, cy + Math.sin(tail) * p.r * ry);
          ctx.lineTo(cx + Math.cos(p.a) * p.r * rx, cy + Math.sin(p.a) * p.r * ry);
        }
        ctx.stroke();
      }
      for (const p of flecks) {
        p.a += (0.9 / (p.r + 0.15)) * dt;
        p.r -= 0.03 * (1 + (0.7 - p.r)) * dt;
        if (p.r < 0.1) { p.r = rand(0.6, 0.72); p.a = rand(0, Math.PI * 2); }
      }
      const eye = 0.026 * f.W;
      ctx.globalAlpha = 0.12 + 0.08 * (0.5 + 0.5 * Math.sin(t * 0.8));
      ctx.drawImage(glowSprite("#5ff0e8"), cx - eye, cy - eye * 0.6, eye * 2, eye * 1.2);
      // The waterfalls: streaks of white water falling, a breath of spray at their feet.
      D.falls.forEach((fall, i) => {
        const [y0, y1] = fall.y, w = fall.w * sx;
        for (let j = 0; j < 5; j++) {
          const u = (t / 0.9 + j / 5 + i * 0.37) % 1, y = y0 + (y1 - y0) * u ** 1.3, x = fall.x + Math.sin(j * 2.3 + i) * fall.w * 0.25;
          ctx.globalAlpha = 0.3 * Math.sin(Math.PI * u);
          ctx.drawImage(glowSprite("#eafcff"), x * sx - w * 0.3, y * sy - 0.8 * sy, w * 0.6, 1.6 * sy);
        }
        const r = 1.3 * sx;
        ctx.globalAlpha = 0.1 + 0.05 * Math.sin(t * 1.3 + fall.x);
        ctx.drawImage(glowSprite("#dff6ff"), fall.x * sx - r, y1 * sy - r * 0.5, r * 2, r);
      });
      // The buoy lights bob on the swell; their reflections waver beneath them.
      D.buoys.forEach(([x, y], i) => {
        const bob = Math.sin(t * 1.7 + i * 1.3) * 0.12, r = 0.85 * sx;
        ctx.globalAlpha = 0.26 + 0.1 * Math.sin(t * 2.3 + i);
        ctx.drawImage(glowSprite("#ffb04a"), x * sx - r, (y + bob) * sy - r, r * 2, r * 2);
        const rw = 0.45 * sx, rh = 3.2 * sy;
        ctx.globalAlpha = 0.14 * (0.7 + 0.3 * Math.sin(t * 3.1 + i));
        ctx.drawImage(glowSprite("#ffb04a"), x * sx - rw / 2 + Math.sin(t * 2 + i) * 0.1 * sx, (y + 2.8 + bob) * sy - rh / 2, rw, rh);
      });
    }

    function sailRoute(f: FxFrame) {
      const { ctx, t, k } = f, p = pathsFor(f);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      // The same dashes as route.svg, flowing in voyage order.
      ctx.setLineDash([4 * k, 8 * k]);
      ctx.lineDashOffset = -t * 16 * k;
      ctx.strokeStyle = "rgba(249, 220, 161, 0.9)";
      ctx.lineWidth = 2.7 * k;
      ctx.stroke(p.route);
      if (p.leg) {
        ctx.setLineDash([]);
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = rgba("#ffcf7a", 0.14 + 0.06 * Math.sin(t * 1.6));
        ctx.lineWidth = 9 * k;
        ctx.stroke(p.leg);
        ctx.setLineDash([5 * k, 7 * k]);
        ctx.lineDashOffset = -t * 26 * k;
        ctx.strokeStyle = rgba("#fff1c9", 0.8);
        ctx.lineWidth = 2.4 * k;
        ctx.stroke(p.leg);
      }
      ctx.setLineDash([]);
      // Motes of light sailing the route, each with a short wake.
      ctx.globalCompositeOperation = "lighter";
      const motes = n(8, 3);
      for (let i = 0; i < motes; i++) {
        const s = (t * 55 + (i * route.total) / motes) % route.total;
        for (let j = 0; j < 6; j++) {
          const [x, y] = routePoint(route, s - j * 7), r = (3.4 - j * 0.45) * k;
          ctx.globalAlpha = 0.55 * (1 - j / 6);
          ctx.drawImage(glowSprite("#ffe0a0"), x * k - r, y * k - r, r * 2, r * 2);
        }
      }
    }

    return {
      back(f) {
        veil(f);
        water(f);
        sailRoute(f);
      },
      front(f) {
        for (const fog of fogs) fog.draw(f);
      },
    };
  };
}
