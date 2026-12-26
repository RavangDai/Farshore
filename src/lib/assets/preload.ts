// Image preloading and caching for the trials.
//
// One decoded HTMLImageElement per URL, shared by every renderer. A trial's
// bundle is fetched while the player is still on the voyage map or reading
// the briefing (`preloadTrial`), so a round normally opens on decoded pixels;
// the loading film reports the real progress when it has not finished.
//
// Trials with rigged characters (the cave, the garden) also fetch and parse
// their character and motion GLBs ahead, through the motion engine's own
// cache, so the scene's first frame finds them ready.

import { useEffect, useState, useSyncExternalStore } from "react";
import type { TrialId } from "../arcade/arcade";
import { spriteUrl, trialUrls, type SpriteId } from "./manifest";
import { MOTION_ASSETS, MOTION_URL } from "../../engine/animation/assets.ts";

const pending = new Map<string, Promise<HTMLImageElement | null>>();
const decoded = new Map<string, HTMLImageElement>();
const failed = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version++;
  for (const listener of listeners) listener();
}

/**
 * Fetch and decode one image. Resolves to null on failure rather than
 * rejecting: a missing sprite must never stop a round, the renderer simply
 * draws what it has.
 */
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  const known = pending.get(url);
  if (known) return known;
  if (typeof Image === "undefined") return Promise.resolve(null);
  const promise = new Promise<HTMLImageElement | null>(resolve => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      // decode() keeps the first draw from stalling the frame that uses it.
      const done = () => {
        decoded.set(url, image);
        notify();
        resolve(image);
      };
      if (typeof image.decode === "function") image.decode().then(done, done);
      else done();
    };
    image.onerror = () => {
      failed.add(url);
      notify();
      resolve(null);
    };
    image.src = url;
  });
  pending.set(url, promise);
  return promise;
}

/** The decoded image for a URL, or null while it is still on its way. */
export const imageFor = (url: string) => decoded.get(url) ?? null;
/** The decoded sprite, or null while it is still on its way. */
export const sprite = (id: SpriteId) => decoded.get(spriteUrl(id)) ?? null;

/** Settled share (0-1) of a list of URLs: decoded or given up on. */
export function settledShare(urls: string[]) {
  if (urls.length === 0) return 1;
  let settled = 0;
  for (const url of urls) if (decoded.has(url) || failed.has(url)) settled++;
  return settled / urls.length;
}

export const trialProgress = (trial: TrialId) => settledShare(trialUrls(trial));
export const trialReady = (trial: TrialId) => trialProgress(trial) >= 1;

/** Fetch every image a trial draws. Safe to call repeatedly. */
export function preloadTrial(trial: TrialId): Promise<void> {
  return Promise.all([...trialUrls(trial).map(loadImage), preloadMotion(trial)]).then(() => undefined);
}

/**
 * A trial's rigged characters and motion clips, loaded into the motion
 * engine's cache. three.js arrives with them in its own chunk, so the voyage
 * map's bundle does not grow. A failure is left for the scene, which falls
 * back to its painted figures.
 */
function preloadMotion(trial: TrialId): Promise<void> {
  const urls = MOTION_ASSETS[trial];
  if (!urls?.length || typeof window === "undefined") return Promise.resolve();
  return import("../../engine/animation/three/character-library.ts")
    .then(lib => Promise.all([lib.loadMotionLibrary(), ...urls.filter(url => url !== MOTION_URL).map(url => lib.loadGltf(url)), trial === "circe" ? import("../../engine/animation/three/cast-dress.ts").then(dress => dress.loadWardrobe()) : null]))
    .then(
      () => undefined,
      () => undefined,
    );
}

/**
 * Preload during idle time, so the map's own animation is not disturbed. The
 * returned function cancels a preload that has not started yet.
 */
export function preloadWhenIdle(trials: TrialId[]): () => void {
  if (typeof window === "undefined") return () => {};
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void });
  if (idle.requestIdleCallback) {
    const handle = idle.requestIdleCallback(() => trials.forEach(t => void preloadTrial(t)), { timeout: 1500 });
    return () => idle.cancelIdleCallback?.(handle);
  }
  const handle = window.setTimeout(() => trials.forEach(t => void preloadTrial(t)), 300);
  return () => clearTimeout(handle);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders whenever any image settles. */
export function useAssetVersion() {
  return useSyncExternalStore(subscribe, () => version, () => 0);
}

/** A trial's real loading state: starts the preload and reports its progress. */
export function useTrialAssets(trial: TrialId) {
  useAssetVersion();
  const [started, setStarted] = useState(false);
  useEffect(() => {
    void preloadTrial(trial);
    setStarted(true);
  }, [trial]);
  const progress = started ? trialProgress(trial) : 0;
  return { progress, ready: started && progress >= 1 };
}
