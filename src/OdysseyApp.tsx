"use client";
// The Odyssey: FARSHORE, THE JOURNEY HOME, the story campaign.
//
// React owns the page around the canvas (the lobby screens, loading, the
// HUD, the pause menu). The Babylon runtime owns the canvas and runs the
// chapter's region with the chapter's controller (the Prologue on the
// Forgotten Shore). The story itself is the CampaignDirector's: React only
// shows it and writes its checkpoint save.
//
// The URL says what to open:
//   /odyssey                     the journey (Continue), or New Journey if there is none
//   /odyssey?new=1               New Journey (asks before replacing one)
//   /odyssey?view=chapters       Chapter Select (replays keep their own slot)
//   /odyssey?replay=prologue     replay a finished chapter
//   /odyssey?encounter=<token>   back from an arcade trial played as a story encounter
//   /odyssey?stage=<id>          development only: reach a stage through the real rules (never saved)

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import "./styles/liquid-glass.css";
import "./styles/open-world.css";
import "./styles/odyssey.css";
import { WorldStore, initialSnapshot } from "./engine/world/core/world-store";
import type { WorldRuntime } from "./engine/world/core/world-runtime";
import type { EngineRequest } from "./engine/world/core/engine-manager";
import { LoadingScreen, ErrorScreen } from "./components/open-world/loading-screen";
import type { ProfileSession } from "./engine/world/progress/profile-session";
import { applyGlassAppearance, setGlassScene, setGlassTier } from "./components/glass/liquid";
import { readGlassAppearance } from "./lib/glass/appearance";
import { glassTier } from "./lib/glass/presets";
import { CampaignStore, initialCampaign } from "./campaign/campaign-store";
import { CampaignDirector, freshCampaign } from "./campaign/director";
import { isChapterId, type ChapterId } from "./campaign/chapters";
import { toSave, journeySummary, canReplay, type CampaignSave, type SaveSlot } from "./campaign/save";
import { clearCampaign, loadCampaign, storeCampaign } from "./campaign/store";
import { browserEncounterAdapter } from "./campaign/encounter-adapter";
import type { Difficulty } from "./systems/combat/enemy-brain";
import { CampaignHud } from "./components/odyssey/campaign-hud";
import { CampaignPauseMenu, ChapterSelect, JourneyTimeline, JourneyWaits, NewJourney } from "./components/odyssey/journey";
import type { PrologueController } from "./campaign/prologue/controller";

const serverWorld = initialSnapshot();
const serverCampaign = initialCampaign();

type Lobby = "new" | "chapters" | "waits";
/** What to boot: the journey (main) or a replay, from this state. */
type Run = { slot: SaveSlot; replayOf: ChapterId | null; save: CampaignSave | null; resumed: boolean; difficulty: Difficulty; dev: string | null };

function params() {
  return new URLSearchParams(window.location.search);
}

function requestedBackend(): EngineRequest {
  const b = params().get("backend");
  return b === "webgl2" || b === "webgpu" ? b : "auto";
}

const difficultyOf = (flags: readonly string[]): Difficulty => (flags.includes("difficulty.hard") ? "hard" : flags.includes("difficulty.easy") ? "easy" : "normal");

export default function OdysseyApp() {
  const host = useRef<HTMLDivElement>(null);
  const [world] = useState(() => new WorldStore());
  const [campaign] = useState(() => new CampaignStore());
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  /** The main journey as last stored (the lobby screens and Journey Progress read it). */
  const [journey, setJourney] = useState<CampaignSave | null>(null);
  const [ready, setReady] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const runtime = useRef<WorldRuntime | null>(null);
  const director = useRef<CampaignDirector | null>(null);
  const session = useRef<ProfileSession | null>(null);
  const w = useSyncExternalStore(world.subscribe, world.get, () => serverWorld);
  const c = useSyncExternalStore(campaign.subscribe, campaign.get, () => serverCampaign);
  const dev = process.env.NODE_ENV !== "production";

  useEffect(() => {
    applyGlassAppearance(readGlassAppearance());
    setGlassScene(true, true);
  }, []);
  useEffect(() => {
    const contrast = window.matchMedia?.("(prefers-contrast: more)").matches;
    const less = window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches;
    setGlassTier(glassTier(w.preset === "low" ? "lite" : w.preset === "medium" ? "balanced" : "cinematic", { contrast, lessTransparency: less }));
  }, [w.preset]);

  // What the URL asks for, once the journey has been read.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const main = await loadCampaign("main");
      if (cancelled) return;
      setJourney(main);
      setReady(true);
      const q = params();
      const forced = dev ? q.get("stage") : null;
      if (forced) {
        setRun({ slot: "main", replayOf: null, save: null, resumed: false, difficulty: (q.get("difficulty") as Difficulty) || "normal", dev: forced });
        return;
      }
      const replay = q.get("replay");
      if (replay && isChapterId(replay)) {
        if (canReplay(main, replay)) setRun({ slot: "replay", replayOf: replay, save: null, resumed: false, difficulty: main ? difficultyOf(main.flags) : "normal", dev: null });
        else setLobby("chapters");
        return;
      }
      if (q.get("view") === "chapters") return setLobby("chapters");
      if (q.get("new") === "1" || !main) return setLobby("new");
      const j = journeySummary(main);
      if (!j.resumable) return setLobby("waits");
      setRun({ slot: "main", replayOf: null, save: main, resumed: true, difficulty: difficultyOf(main.flags), dev: null });
    })();
    return () => {
      cancelled = true;
    };
  }, [dev]);

  const beginJourney = useCallback(async (difficulty: Difficulty) => {
    // A new journey replaces only the main slot (replays, the arcade and the open world are untouched).
    await clearCampaign("main");
    setJourney(null);
    window.history.replaceState(null, "", "/odyssey");
    setLobby(null);
    setRun({ slot: "main", replayOf: null, save: null, resumed: false, difficulty, dev: null });
  }, []);

  const replayChapter = useCallback((id: ChapterId) => {
    window.history.replaceState(null, "", `/odyssey?replay=${id}`);
    setLobby(null);
    setRun({ slot: "replay", replayOf: id, save: null, resumed: false, difficulty: journey ? difficultyOf(journey.flags) : "normal", dev: null });
  }, [journey]);

  // Boot the chapter.
  useEffect(() => {
    const el = host.current;
    if (!run || !el) return;
    let cancelled = false;
    let rt: WorldRuntime | null = null;
    void (async () => {
      try {
        const [{ WorldRuntime }, { REGIONS }, { ProfileSession }, { prologueRegion }, { PROLOGUE }, devRun] = await Promise.all([
          import("./engine/world/core/world-runtime"),
          import("./world/regions/index"),
          import("./engine/world/progress/profile-session"),
          import("./campaign/prologue/region"),
          import("./campaign/prologue/layout"),
          import("./campaign/prologue/dev-run"),
        ]);
        if (cancelled) return;
        if (!session.current) {
          const unlocks = Object.fromEntries(Object.entries(REGIONS).flatMap(([id, m]) => (m.unlockedBy ? [[id, m.unlockedBy]] : [])));
          session.current = await ProfileSession.open(Object.keys(REGIONS), unlocks);
          if (cancelled) return;
        }
        // The story's state: the save, or a fresh journey (or replay) from its first stage.
        const state = run.save ? JSON.parse(JSON.stringify(run.save)) : freshCampaign(run.replayOf ?? "prologue");
        delete (state as Partial<CampaignSave>).version;
        if (!run.save && run.difficulty !== "normal") state.flags.push(`difficulty.${run.difficulty}`);
        const d = new CampaignDirector(state);
        if (run.dev && !devRun.runToStage(d, run.dev)) console.warn(`[odyssey] the prologue never reaches stage "${run.dev}"`);
        // Back from an arcade trial played as this chapter's encounter: its honest result, once.
        const token = params().get("encounter");
        if (token) {
          const adapter = browserEncounterAdapter();
          const ticket = adapter.ticket(token);
          const event = ticket && ticket.chapter === d.chapter.id ? adapter.collect(token) : null;
          if (event) d.dispatch(event);
          window.history.replaceState(null, "", "/odyssey");
        }
        director.current = d;
        const chapter = d.chapter;
        if (chapter.region !== "forgotten-shore") throw new Error(`${chapter.numeral} is not built yet`);
        const write = async () => {
          if (run.dev) return false; // a development jump is never saved
          const save = toSave(d.state, run.slot, run.replayOf);
          await storeCampaign(save);
          if (run.slot === "main") setJourney(save);
          return true;
        };
        const module = prologueRegion({ director: d, store: campaign, save: write, resumed: run.resumed || !!run.dev, difficulty: run.difficulty, dev });
        // Where the hero stands at boot: the saved spot, the checkpoint, or the beach he wakes on.
        const cp = d.state.checkpoint ? PROLOGUE.checkpoints[d.state.checkpoint.id as keyof typeof PROLOGUE.checkpoints] : null;
        const pos = d.state.position;
        const start = pos ? { at: [pos[0], pos[1], pos[2]] as const, yaw: d.state.yaw } : cp ? { at: [cp.at[0], 30, cp.at[1]] as const, yaw: cp.yaw } : { at: [PROLOGUE.wake.at[0], 30, PROLOGUE.wake.at[1]] as const, yaw: PROLOGUE.wake.yaw };
        world.set({ regionName: `${chapter.numeral}: ${chapter.title}`, regionId: "forgotten-shore" });
        campaign.set({ chapter: d.chapter.id, stage: d.state.stage });
        rt = new WorldRuntime(el, world, module, {
          backend: requestedBackend(),
          dev,
          session: session.current,
          campaign: { inputProfile: "odyssey", start },
        });
        runtime.current = rt;
        await rt.start();
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        console.error("[odyssey] failed to start", error);
        rt?.dispose();
        runtime.current = null;
        world.set({ phase: "error", error: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => {
      cancelled = true;
      rt?.dispose();
      if (runtime.current === rt) runtime.current = null;
      rt = null;
    };
  }, [run, attempt, world, campaign, dev]);

  const controller = () => runtime.current?.controller as PrologueController | null | undefined;

  // Pausing writes the journey (where the hero stands, his health).
  useEffect(() => {
    if (w.phase === "paused") void controller()?.save(true);
  }, [w.phase]);

  const toMenu = useCallback(() => window.location.assign("/"), []);
  const saveAndExit = useCallback(async () => {
    try {
      await controller()?.save(true);
    } finally {
      window.location.assign("/");
    }
  }, []);
  const restartCheckpoint = useCallback(() => {
    runtime.current?.resume();
    controller()?.restartCheckpoint();
  }, []);
  const retry = useCallback(() => {
    world.set({ ...initialSnapshot() });
    setAttempt(a => a + 1);
  }, [world]);
  const toChapters = useCallback(() => window.location.assign("/odyssey?view=chapters"), []);

  const rt = runtime.current;
  const input = rt?.input?.manager;
  const live = w.phase === "playing" || w.phase === "paused";
  const still = !!rt?.reducedMotion;
  // Journey Progress reads the live story while playing, the stored journey otherwise.
  const liveSave = director.current && run ? toSave(director.current.state, run.slot, run.replayOf) : journey;
  return (
    <main className="ow-root od-root" data-phase={run ? w.phase : "lobby"} data-locked={w.pointerLocked || undefined} data-still={still || undefined}>
      <div ref={host} className="ow-stage" />
      {!run && ready && (
        <div className="od-lobby">
          {lobby === "new" && <NewJourney save={journey} onBegin={d => void beginJourney(d)} onBack={toMenu} />}
          {lobby === "chapters" && <ChapterSelect save={journey} onReplay={replayChapter} onBack={toMenu} />}
          {lobby === "waits" && journey && <JourneyWaits save={journey} onChapters={() => setLobby("chapters")} onMenu={toMenu} />}
        </div>
      )}
      {run && live && <CampaignHud c={c} w={w} input={input} still={still} onMenu={toMenu} onChapters={toChapters} onProgress={() => setProgressOpen(true)} />}
      {run && w.phase === "paused" && !c.chapterEnd && (
        <CampaignPauseMenu c={c} w={w} save={liveSave} replay={run.slot === "replay"} input={input} dev={dev} onResume={() => rt?.resume()} onRestart={restartCheckpoint} onExit={() => void saveAndExit()} />
      )}
      {progressOpen && (
        <div className="od-end-wrap">
          <section className="od-screen ow-glass" aria-labelledby="od-progress-title" role="dialog" aria-modal="true">
            <header className="od-screen-head">
              <h1 id="od-progress-title">Journey Progress</h1>
            </header>
            <JourneyTimeline save={liveSave} stage={c.stage} />
            <nav className="od-end-actions">
              <button type="button" className="ow-button" onClick={() => setProgressOpen(false)} autoFocus>Close</button>
            </nav>
          </section>
        </div>
      )}
      {run && (w.phase === "booting" || w.phase === "loading") && <LoadingScreen snapshot={w} onExit={toMenu} still={still} />}
      {w.phase === "error" && <ErrorScreen message={w.error ?? "Unknown error"} onRetry={retry} onExit={toMenu} />}
      {!ready && <div className="od-lobby" role="status"><p className="od-kicker">Reading the journey…</p></div>}
      {run?.dev && live && <p className="od-dev-run">Development run from “{run.dev}”: not saved</p>}
    </main>
  );
}
