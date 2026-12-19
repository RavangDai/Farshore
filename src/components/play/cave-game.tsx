"use client";
import { useEffect, useRef } from "react";
import { CaveScene, type CaveOverlay } from "../../lib/render/cave-scene";
import type { CaveWorld } from "../../lib/render/cave-world";
import { VIEW_H, VIEW_W, prepareCanvas } from "../../lib/render/stage";
import { caveStatus, type CaveState } from "../../lib/encounters/cave-runner";
import { useFarshoreItems, useFarshoreSprites } from "../../lib/render/farshore-rendering";
import { CyclopsLoom } from "./scenes/cyclops-loom";
import type { SceneQuality } from "../../lib/render/scene-kit";

/**
 * The Cyclops' Cave view.
 *
 * The renderer runs its own animation frame loop and reads the newest state out
 * of a ref, which decouples the 60 fps cave from the simulation's fixed tick.
 * Torchlight, dust and the Cyclops' stride stay smooth while the authoritative
 * simulation advances in bounded steps, and React is not asked to re-render on
 * every frame.
 *
 * The cave is drawn in 3D with three.js, loaded only when this encounter
 * mounts. The canvas below is the arcade overlay on top of it. Where WebGL is
 * unavailable, the same canvas falls back to the flat 2D renderer.
 */
export function CaveGame({
  state,
  active,
  paused = false,
  quality = "cinematic",
  still,
  shakeStrength,
  effectStrength,
  overlay,
  onAction,
  onReady,
  onFootstep,
}: {
  state: CaveState;
  active: boolean;
  paused?: boolean;
  quality?: SceneQuality;
  still: boolean;
  shakeStrength: number;
  effectStrength: number;
  overlay: CaveOverlay;
  onAction: (action: { type: "move"; dx: number } | { type: "jump" } | { type: "slide" }) => void;
  /** Called once the cave has drawn its first real frame (the world is built and its shaders compiled). */
  onReady?: () => void;
  /** Odysseus' footfall: what is underfoot, its weight and pan (the footstep sound follows his feet). */
  onFootstep?: (surface: "stone" | "sand", intensity: number, pan: number) => void;
}) {
  const ready = useRef(onReady);
  ready.current = onReady;
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  const options = useRef({ still, shakeStrength, effectStrength, overlay, paused, onFootstep });
  const hero = useFarshoreSprites();
  const items = useFarshoreItems();
  const sprites = useRef({ hero, items });

  latest.current = state;
  options.current = { still, shakeStrength, effectStrength, overlay, paused, onFootstep };
  const tier = useRef(quality);
  tier.current = quality;
  sprites.current = { hero, items };

  useEffect(() => {
    const node = canvas.current;
    const host = stage.current;
    if (!node || !host) return;
    let disposed = false;
    let world: CaveWorld | null = null;
    let flat: CaveScene | null = null;
    let handle = 0;
    let previous = 0;
    let decorative = 0;
    let announced = false;
    // The cave opens once Odysseus himself has loaded, or after 12 s with the painted runner standing in.
    const opened = performance.now();
    // The world module carries three.js, so it is fetched only for this encounter.
    import("../../lib/render/cave-world")
      .then(({ CaveWorld }) => {
        if (disposed) return;
        try {
          world = new CaveWorld(host, node, { quality: tier.current });
        } catch {
          host.querySelector(".fs-cave-gl")?.remove();
          flat = new CaveScene();
        }
      })
      .catch(() => {
        if (!disposed) flat = new CaveScene();
      });

    const frame = (now: number) => {
      const raw = previous ? now - previous : 16;
      previous = now;
      // Bounded so a stalled tab cannot fling particles across the screen.
      const dt = Math.min(0.05, Math.max(0, raw / 1000));
      if (!options.current.still) decorative += raw;
      const settings = {
        still: options.current.still,
        shakeStrength: options.current.shakeStrength,
        effectStrength: options.current.effectStrength,
        overlay: options.current.overlay,
        sprites: sprites.current,
        paused: options.current.paused,
        onFootstep: options.current.onFootstep,
      };
      if (world) {
        world.render(latest.current, { now: decorative, dt }, settings);
        if (!announced && (world.ready || now - opened > 12000)) {
          announced = true;
          ready.current?.();
        }
      } else if (flat) {
        const context = prepareCanvas(node);
        if (context) flat.draw(context, latest.current, { now: decorative, dt }, settings);
      }
      handle = requestAnimationFrame(frame);
    };
    handle = requestAnimationFrame(frame);
    // Development only: the browser checks read the runner's motion state here, and can swing the camera round him.
    const hook = window as unknown as { __motion?: () => unknown; __cavePhoto?: (p: { yaw: number; distance: number; height: number } | null) => void };
    if (process.env.NODE_ENV !== "production") {
      hook.__motion = () => world?.motionSnapshot() ?? null;
      hook.__cavePhoto = p => world?.setPhotoCamera(p);
    }
    return () => {
      if (process.env.NODE_ENV !== "production") {
        delete hook.__motion;
        delete hook.__cavePhoto;
      }
      disposed = true;
      cancelAnimationFrame(handle);
      world?.dispose();
      flat?.reset();
    };
  }, []);

  // Touch controls: large zones rather than small buttons, so a phone player
  // can swipe the way the keyboard player presses.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  function onPointerDown(e: React.PointerEvent) {
    if (!active) return;
    touch.current = { x: e.clientX, y: e.clientY, t: performance.now() };
  }
  function onPointerUp(e: React.PointerEvent) {
    if (!active || !touch.current) return;
    const dx = e.clientX - touch.current.x;
    const dy = e.clientY - touch.current.y;
    const elapsed = performance.now() - touch.current.t;
    touch.current = null;
    if (elapsed > 700) return;
    const threshold = 34;
    if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) {
      onAction({ type: "jump" });
      return;
    }
    if (Math.abs(dx) > Math.abs(dy)) onAction({ type: "move", dx: Math.sign(dx) });
    else onAction(dy < 0 ? { type: "jump" } : { type: "slide" });
  }

  return (
    <div className="fs-cave-view">
      <div className="fs-cave-stage" ref={stage}>
        <CyclopsLoom state={state} paused={paused} still={still} effects={effectStrength} quality={quality} />
        <canvas
          ref={canvas}
          width={VIEW_W}
          height={VIEW_H}
          className="fs-cave-canvas fs-cave-overlay"
          role="img"
          aria-label={`Deepshepherd’s Hollow escape. ${caveStatus(state)}. ${state.feedback}`}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            touch.current = null;
          }}
        />
      </div>
      <div className="fs-touch-pad" aria-hidden="true">
        <button disabled={!active} onClick={() => onAction({ type: "move", dx: -1 })} tabIndex={-1}>
          ◀
        </button>
        <button disabled={!active} onClick={() => onAction({ type: "jump" })} tabIndex={-1}>
          JUMP
        </button>
        <button disabled={!active} onClick={() => onAction({ type: "slide" })} tabIndex={-1}>
          SLIDE
        </button>
        <button disabled={!active} onClick={() => onAction({ type: "move", dx: 1 })} tabIndex={-1}>
          ▶
        </button>
      </div>
    </div>
  );
}
