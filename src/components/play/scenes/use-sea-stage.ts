"use client";
import { useEffect, useRef, useState } from "react";
import type { SeaStage } from "../../../engine/trials/sea-stage";
import type { VoyageTier } from "../../../lib/story/voyage-quality";
import type { SceneQuality } from "../../../lib/render/scene-kit";

/** What every stage takes each frame, beside its own state. */
export type StageLook = { still: boolean; effects: number; shake: number };
type Playable<S> = SeaStage & { ready: Promise<void>; frame(f: { state: S; dt: number } & StageLook): void };

export const STAGE_TIER: Record<Exclude<SceneQuality, "lite">, VoyageTier> = { cinematic: "high", balanced: "medium" };

/** Trials this device could not draw at sea: they are not tried again until the page is reloaded. */
const refused = new Set<string>();

/** Whether the painted scene should stand in: on Lite, without WebGL 2, or once the stage has failed. */
export function usePainted(trial: string, quality: SceneQuality): [boolean, () => void] {
  const [painted, setPainted] = useState(() => refused.has(trial) || typeof WebGL2RenderingContext === "undefined");
  return [painted || quality === "lite", () => { refused.add(trial); setPainted(true); }];
}

/**
 * Runs a trial's sea stage in `host` for as long as the scene is up: loads it (or takes back the one the last scene
 * kept, see stage-host.ts), draws a frame per display frame while the round runs, and holds the last one while it is
 * paused. `onDraw` follows each frame, for whatever the page shows of it.
 */
export function useSeaStage<S, T extends Playable<S>>(
  key: string,
  load: () => Promise<(host: HTMLElement) => T>,
  round: { state: S; paused: boolean; onReady?: () => void; onFail: () => void; onDraw?: (stage: T) => void } & StageLook,
) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(round), loader = useRef(load);
  live.current = round;
  loader.current = load;
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let gone = false, handle = 0, previous = 0, drawn = false;
    let stage: T | null = null, release: (() => void) | null = null, observer: ResizeObserver | null = null, wake = 0;
    const frame = (now: number) => {
      handle = 0;
      if (gone || !stage) return;
      const o = live.current, raw = previous ? now - previous : 16;
      previous = now;
      stage.frame({ state: o.state, dt: o.paused ? 0 : Math.min(0.1, raw / 1000), still: o.still, effects: o.effects, shake: o.shake });
      o.onDraw?.(stage);
      if (!o.paused) stage.pace(raw);
      if (!drawn) {
        drawn = true;
        setShown(true);
        o.onReady?.();
      }
      // Paused: the last frame stays up and no more are asked for.
      if (o.paused) previous = 0;
      else handle = requestAnimationFrame(frame);
    };
    void (async () => {
      try {
        const [build, { claimStage, releaseStage }] = await Promise.all([loader.current(), import("../../../engine/trials/stage-host")]);
        if (gone) return;
        const mine = (stage = claimStage(key, node, build));
        release = () => releaseStage(key, mine);
        observer = new ResizeObserver(() => {
          mine.resize();
          if (live.current.paused && drawn && !handle) handle = requestAnimationFrame(frame);
        });
        observer.observe(node);
        // Too slow to be worth the wait: the painted scene takes over before the round's veil gives up.
        await Promise.race([mine.ready, new Promise((_, late) => setTimeout(() => late(new Error("timed out")), 26000))]);
        if (gone) return;
        (window as unknown as { __stage?: T }).__stage = mine;
        handle = requestAnimationFrame(frame);
        wake = window.setInterval(() => {
          if (!handle && !live.current.paused) handle = requestAnimationFrame(frame);
        }, 120);
      } catch (error) {
        if (gone) return;
        console.warn("This trial could not be drawn in three dimensions; showing the painted scene.", error);
        release = null;
        stage?.dispose();
        live.current.onFail();
      }
    })();
    return () => {
      gone = true;
      cancelAnimationFrame(handle);
      clearInterval(wake);
      observer?.disconnect();
      release?.();
    };
  }, [key]);

  return { host, shown };
}
