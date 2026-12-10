"use client";
// The open world (Farshore 2.0): The Forgotten Shore and the Harbor of Ithaca.
//
// React owns the page around the canvas: loading, errors, the HUD and the
// menus. The Babylon runtime owns the canvas and the simulation, and talks to
// React only through WorldStore snapshots (never per frame).
//
// The traveller's profile is read once, before the first region boots: it
// says where the player is. Travel disposes the running region and boots the
// next with the same profile session (one engine at a time).

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import "./styles/liquid-glass.css";
import "./styles/cinematic-controls.css";
import "./styles/open-world.css";
import { WorldStore, initialSnapshot } from "./engine/world/core/world-store";
import type { WorldRuntime } from "./engine/world/core/world-runtime";
import type { EngineRequest } from "./engine/world/core/engine-manager";
import { LoadingScreen, ErrorScreen } from "./components/open-world/loading-screen";
import { WorldHud, ReadingPanel, OpeningOverlay, DevOverlay } from "./components/open-world/world-hud";
import { IslandMap } from "./components/open-world/island-map";
import { PauseMenu } from "./components/open-world/pause-menu";
import { CinematicControlsHUD } from "./components/hud/cinematic-controls";
import { PanelLayer } from "./components/open-world/panels";
import type { ProfileSession } from "./engine/world/progress/profile-session";
import { applyGlassAppearance, setGlassScene, setGlassTier } from "./components/glass/liquid";
import { readGlassAppearance } from "./lib/glass/appearance";
import { glassTier } from "./lib/glass/presets";

const serverSnapshot = initialSnapshot();

function requestedBackend(): EngineRequest {
  const b = new URLSearchParams(window.location.search).get("backend");
  return b === "webgl2" || b === "webgpu" ? b : "auto";
}

/** Development and tests: `?region=ithaca` boots a region directly (unlocking it). */
function requestedRegion(dev: boolean) {
  if (!dev) return null;
  return new URLSearchParams(window.location.search).get("region");
}

export default function OpenWorldApp() {
  const host = useRef<HTMLDivElement>(null);
  const [store] = useState(() => new WorldStore());
  const [attempt, setAttempt] = useState(0);
  /** The region to boot (null until the profile has been read). */
  const [region, setRegion] = useState<string | null>(null);
  const session = useRef<ProfileSession | null>(null);
  const runtime = useRef<WorldRuntime | null>(null);
  const snap = useSyncExternalStore(store.subscribe, store.get, () => serverSnapshot);
  const dev = process.env.NODE_ENV !== "production";

  // The liquid glass: the same material and frost the rest of Farshore uses (Settings, and the
  // pause menu's Glass section). The world moves behind every pane, so panes are GPU frost with
  // their lit rim and the controls on them are lenses; the tier follows the world's graphics preset.
  useEffect(() => {
    applyGlassAppearance(readGlassAppearance());
    setGlassScene(true, true);
  }, []);
  useEffect(() => {
    const contrast = window.matchMedia?.("(prefers-contrast: more)").matches;
    const less = window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches;
    setGlassTier(glassTier(snap.preset === "low" ? "lite" : snap.preset === "medium" ? "balanced" : "cinematic", { contrast, lessTransparency: less }));
  }, [snap.preset]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    let rt: WorldRuntime | null = null;
    void (async () => {
      try {
        const [{ WorldRuntime }, { regionModule, REGIONS, DEFAULT_REGION }, { ProfileSession }] = await Promise.all([import("./engine/world/core/world-runtime"), import("./world/regions/index"), import("./engine/world/progress/profile-session")]);
        if (cancelled) return;
        if (!session.current) {
          const unlocks = Object.fromEntries(Object.entries(REGIONS).flatMap(([id, m]) => (m.unlockedBy ? [[id, m.unlockedBy]] : [])));
          session.current = await ProfileSession.open(Object.keys(REGIONS), unlocks);
          if (cancelled) return;
          const forced = requestedRegion(dev);
          if (forced && REGIONS[forced]) {
            session.current.unlock(forced);
            if (session.current.live.region !== forced) session.current.setRegion(forced);
          }
        }
        const wanted = region ?? session.current.live.region;
        const id = REGIONS[wanted] && session.current.live.unlocked.includes(wanted) ? wanted : DEFAULT_REGION;
        if (region !== id) {
          setRegion(id);
          return;
        }
        const module = regionModule(id);
        store.set({ regionName: module.definition.name, regionId: id });
        rt = new WorldRuntime(el, store, module, {
          backend: requestedBackend(),
          dev,
          session: session.current,
          onTravel: next => {
            // Keep the travel screen up while this region goes and the next one loads.
            const travel = store.get().travel;
            store.set({ ...initialSnapshot(), travel, profile: store.get().profile, regionName: regionModule(next).definition.name, regionId: next });
            setRegion(next);
          },
        });
        runtime.current = rt;
        await rt.start();
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        console.error("[world] failed to start", error);
        rt?.dispose();
        runtime.current = null;
        store.set({ phase: "error", error: error instanceof Error ? error.message : String(error), travel: null });
      }
    })();
    return () => {
      cancelled = true;
      rt?.dispose();
      if (runtime.current === rt) runtime.current = null;
      rt = null;
    };
  }, [store, attempt, region, dev]);

  const retry = useCallback(() => {
    store.set({ ...initialSnapshot() });
    setAttempt(a => a + 1);
  }, [store]);
  const exit = useCallback(() => window.location.assign("/"), []);
  // Leaving from play: write the save first (it is quick; a failure still leaves).
  const saveAndExit = useCallback(async () => {
    try {
      await runtime.current?.saveAndWait();
      await session.current?.flush();
    } finally {
      window.location.assign("/");
    }
  }, []);
  const restart = useCallback(async () => {
    try {
      await runtime.current?.restartIsland();
    } finally {
      window.location.reload();
    }
  }, []);

  const rt = runtime.current;
  const input = rt?.input?.manager;
  const live = snap.phase === "opening" || snap.phase === "playing" || snap.phase === "paused";
  return (
    <main className="ow-root" data-phase={snap.phase} data-locked={snap.pointerLocked || undefined} data-still={rt?.reducedMotion || undefined}>
      <div ref={host} className="ow-stage" />
      {live && snap.phase !== "opening" && <WorldHud snap={snap} input={input} />}
      {live && snap.phase !== "opening" && input && <CinematicControlsHUD input={input} active={snap.phase === "playing" && !snap.reading && !snap.mapOpen && !snap.panel} still={!!rt?.reducedMotion} />}
      {snap.phase === "playing" && snap.panel && rt && <PanelLayer snap={snap} runtime={rt} />}
      {snap.phase === "playing" && snap.reading && <ReadingPanel reading={snap.reading} input={input} onClose={() => rt?.closePanel()} />}
      {snap.phase === "playing" && snap.mapOpen && <IslandMap snap={snap} input={input} onClose={() => rt?.closePanel()} />}
      {snap.phase === "opening" && snap.film && <OpeningOverlay film={snap.film} title={rt?.region.opening?.title ?? snap.regionName} onSkip={() => rt?.skipOpening()} />}
      {snap.phase === "paused" && (
        <PauseMenu snap={snap} input={input} dev={dev} onResume={() => rt?.resume()} onReplay={() => rt?.playOpening()} onRestart={restart} onExit={saveAndExit} onColliders={on => void rt?.showColliders(on)} onSpawn={() => { rt?.returnToSpawn(); rt?.resume(); }} />
      )}
      {live && snap.devOverlay && <DevOverlay snap={snap} />}
      {(snap.phase === "booting" || snap.phase === "loading") && <LoadingScreen snapshot={snap} onExit={exit} still={!!rt?.reducedMotion} />}
      {snap.phase === "error" && <ErrorScreen message={snap.error ?? "Unknown error"} onRetry={retry} onExit={exit} />}
    </main>
  );
}
