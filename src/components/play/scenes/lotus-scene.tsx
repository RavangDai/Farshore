"use client";
import { useEffect, useRef, useState } from "react";
import { lotusGlideMs, lotusGuardStepMs, mazePath, type AdventureAction, type LotusState, type Point } from "../../../lib/encounters/odyssey-games";
import { loadImage, sprite, useTrialAssets } from "../../../lib/assets/preload";
import { spriteUrl } from "../../../lib/assets/manifest";
import { LotusIsoRenderer, type IsoActor } from "../../../lib/render/lotus-iso";
import { farshoreRowboat } from "../../../lib/render/farshore-ornament";
import { useSceneLoop, type SceneQuality } from "../../../lib/render/scene-kit";
import type { LotusWorld, LotusWorldView } from "../../../lib/render/lotus-world";

/**
 * The Land of the Lotus-Eaters: a moonlit coastal ruin in real-time 3D
 * (`lotus-world.ts`), with the 2.5D canvas renderer kept as the fallback
 * where WebGL is unavailable.
 *
 * The engine (`LotusState`) owns the maze, every step, the Lotus Wardens'
 * patrol and pursuit, and every rescue. This component only keeps what the
 * eye needs between engine steps (each figure gliding to its tile, its stride,
 * its facing) and hands the world a read-only view each frame.
 */

type Glide = { x: number; y: number; facing: number; phase: number; moving: boolean; trail: { x: number; y: number }[] };
const glide = (p: Point): Glide => ({ x: p.x, y: p.y, facing: 1, phase: 0, moving: false, trail: [] });

function approach(g: Glide, target: Point, dt: number, speed: number) {
  const dx = target.x - g.x, dy = target.y - g.y, d = Math.hypot(dx, dy);
  if (d > 2.5) {
    g.x = target.x;
    g.y = target.y;
    g.trail = [];
    g.moving = false;
    return;
  }
  if (d > 0.001) {
    const step = Math.min(d, speed * dt);
    g.x += (dx / d) * step;
    g.y += (dy / d) * step;
    if (Math.abs(dx) > 0.01) g.facing = dx > 0 ? 1 : -1;
    g.phase += dt * 11;
    g.moving = true;
  } else g.moving = false;
}

function nearest(from: Point, list: Point[]) {
  let best: Point | null = null, d = Infinity;
  for (const p of list) {
    const dd = Math.abs(p.x - from.x) + Math.abs(p.y - from.y);
    if (dd < d) {
      d = dd;
      best = p;
    }
  }
  return best;
}

const VICTORY_MS = 2400;

export function LotusScene({
  state,
  active,
  paused,
  still,
  effects,
  quality,
  shake,
  act,
  onReady,
  introClock,
  onFootstep,
}: {
  state: LotusState;
  active: boolean;
  paused: boolean;
  still: boolean;
  effects: number;
  quality: SceneQuality;
  shake: number;
  act: (a: AdventureAction) => void;
  onReady?: () => void;
  /** Milliseconds into the opening film (3000 or more once play has begun). */
  introClock?: () => number;
  /** A cast footfall: what is underfoot, its weight and pan (the footstep sound follows the feet). */
  onFootstep?: (surface: "stone" | "wood", intensity: number, pan: number) => void;
}) {
  useTrialAssets("lotus");
  const host = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const latest = useRef(state);
  latest.current = state;
  const opts = useRef({ paused, still, effects, quality, shake, introClock, onReady, onFootstep });
  opts.current = { paused, still, effects, quality, shake, introClock, onReady, onFootstep };

  useEffect(() => {
    if (mode !== "3d") return;
    const node = host.current;
    if (!node) return;
    let world: LotusWorld | null = null, disposed = false, handle = 0, previous = 0, clock = 0, announced = false;
    const opened = performance.now();
    const hero = glide(latest.current.player);
    const wardens = latest.current.guardians.map(glide);
    // A catch holds Odysseus where the warden reached him for a moment before he is back at the ship.
    let hurt = 0, lastHits = latest.current.hits, doneAt = -1, holdUntil = -1;
    import("../../../lib/render/lotus-world")
      .then(({ LotusWorld }) => {
        if (disposed) return;
        try {
          world = new LotusWorld(node);
        } catch {
          setMode("2d");
        }
      })
      .catch(() => !disposed && setMode("2d"));

    const frame = (now: number) => {
      const o = opts.current;
      const raw = previous ? now - previous : 16;
      previous = now;
      if (world && !o.paused) {
        const moving = !o.still;
        const dt = moving ? Math.min(0.05, raw / 1000) : 0;
        if (moving) clock += raw;
        const s = latest.current;
        if (s.hits > lastHits) { hurt = 1; holdUntil = clock + (o.still ? 0 : 320); }
        lastHits = s.hits;
        if (clock >= holdUntil) approach(hero, s.player, dt || 0.016, 1000 / 170);
        while (wardens.length < s.guardians.length) wardens.push(glide(s.guardians[wardens.length]));
        // Wardens glide over exactly the engine's stride, so where one is drawn is where it can catch you.
        const wardenSpeed = 1000 / lotusGlideMs(s);
        s.guardians.forEach((g, i) => approach(wardens[i], g, dt || 0.016, wardenSpeed));
        hurt = Math.max(0, hurt - (dt || 0.016) * 2.2);
        if (s.done && s.won && doneAt < 0) doneAt = clock;
        const view: LotusWorldView = {
          maze: s.layout.maze,
          ship: s.layout.ship,
          sailors: s.sailors,
          pickups: s.pickups,
          relics: s.relics,
          hero: { ...hero, blink: s.invulnerable > 0 && Math.floor(clock / 100) % 2 === 1, carrying: s.carrying, ward: s.protection / (s.molyMs ?? 14000), hurt },
          wardens,
          pursuit: s.wardenModes ? s.wardenModes.some(m => m !== "patrol") : s.debug?.state === "Pursuit" || s.debug?.state === "Intercept",
          ...(s.wardenModes ? { hunting: s.wardenModes.map(m => m !== "patrol") } : {}),
          rescued: s.rescued,
          done: s.done,
          won: s.won,
          hits: s.hits,
          wardenStepMs: lotusGuardStepMs(s),
          ...(s.wardenModes ? { wardenModes: s.wardenModes } : { wardenLabel: s.debug?.state }),
        };
        const rowboat = sprite("rowboat");
        const sprites = {
          // Kael's M3 stride, shown only until his 3D cast is ready (or if it cannot load).
          hero: sprite("odysseus-run"),
          warden: sprite("lotus-warden"),
          sailorA: sprite("sailor-bound-a"),
          sailorB: sprite("sailor-bound-b"),
          olive: sprite("olive-tree"),
          boat: rowboat ? farshoreRowboat(rowboat) : null,
          lotus: sprite("lotus-bloom"),
          torch: sprite("torch-stand"),
        };
        const intro = o.introClock ? Math.min(1, o.introClock() / 3000) : 1;
        const drawn = world.render(view, sprites, {
          t: clock,
          dt,
          still: o.still,
          fx: o.quality === "lite" ? 0.3 : Math.max(0, Math.min(1, o.effects)),
          quality: o.quality,
          intro,
          victory: doneAt >= 0 ? Math.min(1, (clock - doneAt) / VICTORY_MS) : 0,
          shake: o.shake * hurt * 0.6,
          // "The storm closes in" when the clock runs out: it is on its way from the start.
          storm: Math.min(1, 0.12 + (s.elapsed / Math.max(1, s.duration)) * 1.5),
          // The cast's limbs keep real time in reduced motion: a still screen, not frozen legs.
          motionDt: Math.min(0.05, raw / 1000),
          onFootstep: o.onFootstep,
        });
        world.setSprites(sprites, s.guardians.length);
        // The garden opens once its cast has loaded (or the painted figures stand in), or after 12 s regardless.
        if (drawn && !announced && (world.ready || performance.now() - opened > 12000)) {
          announced = true;
          o.onReady?.();
        }
      }
      handle = requestAnimationFrame(frame);
    };
    handle = requestAnimationFrame(frame);
    // Development only: the browser checks read the cast's motion state here.
    const hook = window as unknown as { __motion?: () => unknown };
    if (process.env.NODE_ENV !== "production") hook.__motion = () => world?.motionSnapshot() ?? null;
    return () => {
      if (process.env.NODE_ENV !== "production") delete hook.__motion;
      disposed = true;
      cancelAnimationFrame(handle);
      world?.dispose();
    };
  }, [mode]);

  const s = state;
  const move = (dx: number, dy: number) => active && act({ type: "move", dx, dy });
  return (
    <div className="sc-scene sc-lotus" data-mode={mode}>
      {mode === "3d" ? <div ref={host} className="sc-lotus-host" /> : <LotusFallback state={state} paused={paused} still={still} effects={effects} quality={quality} onReady={onReady} />}
      {s.protection > 0 && (
        <div className="sc-ward" role="status">
          <span className="sc-label">Wakeroot ward</span>
          <b>{Math.ceil(s.protection / 1000)}s</b>
          <i style={{ width: `${Math.min(100, (s.protection / (s.molyMs ?? 14000)) * 100)}%` }} />
        </div>
      )}
      <div className="sc-dpad" aria-label="Walk">
        <button disabled={!active} onClick={() => move(0, -1)} aria-label="Walk north">▲</button>
        <button disabled={!active} onClick={() => move(-1, 0)} aria-label="Walk west">◀</button>
        <button disabled={!active} onClick={() => move(1, 0)} aria-label="Walk east">▶</button>
        <button disabled={!active} onClick={() => move(0, 1)} aria-label="Walk south">▼</button>
      </div>
    </div>
  );
}

/** Without WebGL: the 2.5D canvas island. */
function LotusFallback({ state, paused, still, effects, quality, onReady }: { state: LotusState; paused: boolean; still: boolean; effects: number; quality: SceneQuality; onReady?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  latest.current = state;
  const fx = useRef({ renderer: new LotusIsoRenderer(), hero: glide(state.player), guards: state.guardians.map(glide), clock: 0 });
  useEffect(() => {
    (["odysseus-run", "odysseus-stand", "sailor", "lotus", "ship", "brazier"] as const).forEach(id => void loadImage(spriteUrl(id)));
  }, []);
  useSceneLoop(canvas, { paused, still, effects, quality }, f => {
    const s = latest.current, g = fx.current;
    approach(g.hero, s.player, f.dt || 0.016, 1000 / 170);
    s.guardians.forEach((p, i) => approach(g.guards[i] ?? (g.guards[i] = glide(p)), p, f.dt || 0.016, 1000 / lotusGlideMs(s)));
    let route: Point[] = [];
    if (s.difficulty === "easy" || s.practice) {
      const goal = s.carrying ? s.layout.ship : nearest(s.player, s.sailors);
      if (goal) route = mazePath(s.player, goal, s.layout.maze);
    }
    const actors: IsoActor[] = [
      ...g.guards.map((a): IsoActor => ({ x: a.x, y: a.y, kind: "guard", facing: a.facing, moving: a.moving, phase: a.phase, trail: [] })),
      { x: g.hero.x, y: g.hero.y, kind: "hero", facing: g.hero.facing, moving: g.hero.moving, phase: g.hero.phase, carrying: s.carrying, warded: s.protection > 0, blink: s.invulnerable > 0 && Math.floor(f.t / 100) % 2 === 1, trail: [] },
    ];
    g.renderer.render(f.c, f.w, f.h, f.t, f.still, f.fx, { maze: s.layout.maze, ship: s.layout.ship, sailors: s.sailors, pickups: s.pickups, relics: s.relics, actors, route, carrying: s.carrying }, { run: sprite("odysseus-run"), stand: sprite("odysseus-stand"), sailor: sprite("sailor"), lotus: sprite("lotus"), ship: sprite("ship"), brazier: sprite("brazier") }, f.scale);
  }, onReady);
  return <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />;
}
