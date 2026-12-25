// Keeps a trial's stage alive while React takes its scene down and puts it back.
//
// A round's arena is mounted twice, once for the "how to play" film and again
// for the round itself, and a restart may do the same. Building a stage takes
// seconds, so when the scene that showed one goes, the stage waits a moment for
// the next to claim it, and is only closed if none does.

import type { SeaStage } from "./sea-stage.ts";

type Stage = SeaStage & { ready: Promise<void> };
let kept: { key: string; stage: Stage; timer: number } | null = null;
const WAIT_MS = 6000;

/** The stage for `key`, on `host`: the one kept from the last scene, or a new one from `build`. */
export function claimStage<T extends Stage>(key: string, host: HTMLElement, build: (host: HTMLElement) => T): T {
  if (kept) {
    clearTimeout(kept.timer);
    if (kept.key === key) {
      const stage = kept.stage as T;
      kept = null;
      host.appendChild(stage.canvas);
      stage.resize();
      return stage;
    }
    kept.stage.dispose();
    kept = null;
  }
  return build(host);
}

/** The scene showing `stage` is going: hold the stage for the next one. */
export function releaseStage(key: string, stage: Stage) {
  if (kept) {
    clearTimeout(kept.timer);
    kept.stage.dispose();
  }
  stage.canvas.remove();
  kept = { key, stage, timer: window.setTimeout(() => { kept?.stage.dispose(); kept = null; }, WAIT_MS) };
}
