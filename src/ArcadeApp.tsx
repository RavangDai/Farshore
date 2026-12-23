import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { ArcadeRound } from "./components/play/arcade-round";
import { RoundReport } from "./components/play/round-report";
import { ARCADE_PREFS, ARCADE_SAVE, adaptivePlan, assistTrial, gamePlan, planDescription, clearedCount, medalFor, finishAttempt, newArcade, nextPendingTrial, planLabel, readArcade, trialFor, trials, unlocked, standardPlan, type ArcadeSave, type Difficulty, type OpponentPlan, type TrialId } from "./lib/arcade/arcade";
import { createGame, gameSummary, isAdventure, isCave, isStrait, type GameState } from "./lib/arcade/arcade-runtime";
import { VoyageAudio, type UiSound } from "./lib/audio/voyage-audio";
import type { StingerId } from "./lib/audio/score";
import { readMixer, writeMixer, type MixerPrefs } from "./lib/audio/mixer";
import { useAudioDirector } from "./components/audio/use-audio-director";
import { NarrationCaption } from "./components/audio/narration-caption";
import { encounterSounds } from "./lib/audio/cues";
import "./styles/arcade.css";
import "./styles/mythic.css";
import "./styles/odyssey.css";
import "./styles/farshore.css";
import { PerformanceSeals, ResultFrieze } from "./components/ai/encounter-intel";
import "./styles/farshore-detail.css";
import "./styles/farshore-stage.css";
import "./styles/cinematic-controls.css";
import "./styles/farshore-cinema.css";
import "./styles/farshore-viewport.css";
import "./styles/farshore-crossing.css";
import "./styles/farshore-race.css";
import "./styles/farshore-hunt.css";
import "./styles/farshore-mythic.css";
import "./styles/farshore-report.css";
import "./styles/cinema.css";
import "./styles/cinema-skin.css";
import "./styles/farshore-scenes.css";
import "./styles/aeolus-scene.css";
import "./styles/stage-banner.css";
import "./styles/tutorial-film.css";
import { VoyageCrossing } from "./components/menu/voyage-crossing";
import { MythicCinema } from "./components/menu/mythic-cinema";
import { VoyageFilm } from "./components/menu/voyage-film";
import { LotusRaceRound } from "./components/play/lotus-race";
import { LotusHuntRound } from "./components/play/lotus-hunt";
import { RACE_LAYOUTS, freshLayout } from "./lib/encounters/lotus-layouts";
import type { LotusLayout } from "./lib/encounters/odyssey-games";
import { labRunFrom, type LabSettings } from "./lib/ai/lab";
import { AILab, type LabTab } from "./components/ai/lab/ai-lab";
import { addLabRun, clearLabRuns, readLabStore, writeLabStore, type LabStore } from "./lib/ai/lab-store";
import { LabRecorder } from "./lib/ai/lab-trace";
import "./styles/glass-lab.css";
// Last: the optical glass material overrides the older glass sheets.
import "./styles/liquid-glass.css";
import "./styles/demo.css";
import { applyGlassAppearance, glassReport, setGlassScene, setGlassTier } from "./components/glass/liquid";
import { readGlassAppearance } from "./lib/glass/appearance";
import { glassTier } from "./lib/glass/presets";
import { aiRuntimeOf, roundStage } from "./lib/arcade/arcade-runtime";
import { historyKeyFor, recentAttempt, tacticHistory } from "./lib/arcade/attempt-history";
import { AttemptStore } from "./lib/arcade/attempt-store";
import { pressureFor, pressureLine } from "./lib/arcade/adaptive";
import { defaultPreferences, preferencesSchema, type AccountChip, type OnlineGame, type OnlinePreferences } from "./lib/online/online";
import { emptyLog, type RoundLog } from "./lib/arcade/report";
import { voices } from "./lib/arcade/rivals";
import { PLAN_EFFECTS } from "./lib/ai/feeds";
import { TRIAL_COPY, TRIAL_LOOKS, AEGEAN_LOOK, type WorldSpec } from "./lib/cinema/scenes";
import { QUALITY_BUDGET, holdsStill, readFullMotionChoice, readQualityChoice, readTransparencyChoice, reducesTransparency, resolveQuality, writeFullMotionChoice, writeQualityChoice, writeTransparencyChoice, type QualityChoice, type TransparencyChoice } from "./lib/cinema/quality";
import { preloadWhenIdle } from "./lib/assets/preload";
import { CinemaBackdrop } from "./components/cinema/backdrop";
import { CornerIcons } from "./components/cinema/chrome";
import { MainMenu } from "./components/cinema/main-menu";
import { TrialCarousel } from "./components/cinema/trial-carousel";
import { VoyageMap } from "./components/cinema/voyage-map";
import { Briefing, type BriefMode } from "./components/cinema/briefing";
import { ResultScreen } from "./components/cinema/result";
import { Credits, Ending, HowToPlay, Prologue } from "./components/cinema/pages";
import { SettingsPanel, type SettingsTab } from "./components/cinema/settings-panel";
import { RoundMemory, memoryKeyFor } from "./lib/telemetry/memory";
import type { AttemptDraft } from "./lib/telemetry/telemetry";
import { GAME, HERO } from "./lib/lore/names";
import { GlassButton } from "./components/glass/liquid";
import { GlassDialog } from "./components/glass/glass";
import { browserEncounterAdapter, type EncounterTicket } from "./campaign/encounter-adapter";
import { preloadVoyageAssets } from "./lib/story/voyage-assets";
import { TIER_KEY, voyageTier } from "./lib/story/voyage-quality";
import { voyageSounds } from "./lib/story/voyage";

type Screen = "splash" | "howto" | "credits" | "title" | "intro" | "trials" | "map" | "crossing" | "brief" | "play" | "result" | "ending" | "lab";
/** The voyage crossing between encounters. A preview returns to `back` instead of opening the briefing. */
type Crossing = { from: TrialId; to: TrialId; preview?: boolean; back?: Screen; /** Development checks only: the islands to show as cleared. */ cleared?: TrialId[] };
type Prefs = OnlinePreferences;
type Run = { plan: OpponentPlan; practice: boolean; key: number; taunt?: string; tacticReason?: string; /** Adaptive pressure for this round, from the last five (adaptive.ts). */ adapt?: number; originalCave?: boolean; lab?: boolean; seed?: number; race?: { layout: LotusLayout }; hunt?: { layout: LotusLayout } };
function loadPrefs(): Prefs {
  // The device's reduced-motion setting is read live (holdsStill), not copied into the saved preference.
  const defaults: Prefs = defaultPreferences();
  try { const v = JSON.parse(localStorage.getItem(ARCADE_PREFS) || "null"); if (v) { const parsed = preferencesSchema.safeParse({ ...defaults, ...v, revision: 2, difficulty: v.revision === 2 ? v.difficulty : "normal" }); if (parsed.success) return parsed.data; } } catch { /* Storage is optional. */ }
  return defaults;
}

/** Screens drawn over a cinematic backdrop. Play and the films bring their own renderers. */
const MENU_SCREENS: Screen[] = ["title", "splash", "intro", "trials", "map", "brief", "result", "ending", "howto", "credits", "lab"];

/**
 * The arcade: the eight trials, the voyage map and the menus. No AI model is used anywhere: every trial
 * starts straight away, the rivals play by the game's rules, and every voice is a recorded line.
 * `arcadeOnly`: FARSHORE ARCADE (FARSHORE_DEPLOYMENT_MODE=arcade): the trials alone, with no way into the
 * campaign or the open world, and the last five rounds kept on this device only.
 */
export default function ArcadeApp({ online, account, arcadeOnly = false }: { online?: OnlineGame; account?: AccountChip; hosted?: boolean; arcadeOnly?: boolean } = {}) {
  const saveKey = online ? `${online.storageKey}:voyage` : ARCADE_SAVE;
  const preferencesKey = online ? `${online.storageKey}:preferences` : ARCADE_PREFS;
  const [save, setSave] = useState<ArcadeSave>(() => { if (online) return online.initialSave; try { return readArcade(localStorage.getItem(saveKey)) || newArcade(); } catch { return newArcade(); } });
  const [prefs, setPrefs] = useState(() => online?.initialPreferences || loadPrefs()), [screen, setScreen] = useState<Screen>("title");
  const previousPreferences = useRef(prefs);
  const [systemStill, setSystemStill] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  // The device's reduced-motion setting is respected (scenes hold still, the crossings play
  // as stills), unless the player turns the Reduced motion switch off on this device. The
  // switch holds them still on any device; data-motion tells the stylesheets the same.
  const [fullMotion, setFullMotion] = useState(readFullMotionChoice);
  const sceneStill = holdsStill(prefs.still, systemStill, fullMotion);
  useEffect(() => { const media = window.matchMedia("(prefers-reduced-motion: reduce)"); const update = () => setSystemStill(media.matches); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, []);
  function chooseStill(still: boolean) {
    // Turning motion on while the device asks for less is a deliberate choice, remembered here only.
    const full = !still && systemStill;
    writeFullMotionChoice(full); setFullMotion(full);
    setPrefs(old => ({ ...old, still }));
  }
  const [selected, setSelected] = useState<TrialId>("lotus"), [intro, setIntro] = useState(0);
  const [settings, setSettings] = useState(false), [settingsTab, setSettingsTab] = useState<SettingsTab>("sound"), [restart, setRestart] = useState(false), [assistance, setAssistance] = useState(false);
  const confirmTrigger = useRef<HTMLButtonElement>(null);
  const [storageError, setStorageError] = useState(""), [audioError, setAudioError] = useState("");
  /** The device's mix (master, ambience, interface, narration, subtitles), and whether sound is reaching the speakers. */
  const [mixer, setMixer] = useState<MixerPrefs>(readMixer), [audioLive, setAudioLive] = useState(false);
  /** A trial's narrated "How to play" is on the stage (the narrator teaches; the rival waits). */
  const [tutorialOn, setTutorialOn] = useState(false);
  /** The round just won cleared its trial for the first time. */
  const [achievement, setAchievement] = useState(false);
  const [run, setRun] = useState<Run | null>(null), [result, setResult] = useState<GameState | null>(null);
  const [demo, setDemo] = useState<{ id: TrialId; key: number } | null>(null);
  const demoReturn = useRef<TrialId | null>(null);
  /** What happened in the finished round, for the round report. */
  const [roundLog, setRoundLog] = useState<RoundLog>(emptyLog);
  const [crossing, setCrossing] = useState<Crossing | null>(null);
  /** The garden for the Lotus-Eaters rescue race: a named one, or a fresh validated one. */
  const [raceGarden, setRaceGarden] = useState<string>("classic");
  /** How the briefing will start the trial: the voyage attempt, practice, or (the garden) the race and hunt exhibitions. */
  const [briefMode, setBriefMode] = useState<BriefMode>("story");
  /** Where the briefing's back arrow returns to. */
  const [briefFrom, setBriefFrom] = useState<Screen>("trials");
  /**
   * The campaign sent this trial as a story encounter (`/?campaign=<token>`, CampaignEncounterAdapter).
   * Its round reports won or lost against the ticket and goes back to the journey; the arcade's own
   * save, medals, unlocks, online record and last-five history are not touched.
   */
  const [campaignTicket, setCampaignTicket] = useState<EncounterTicket | null>(null);
  /** The gate cinematic: the showcase preview from Settings. */
  const [gate, setGate] = useState<{ trial: TrialId; preview?: boolean } | null>(null);
  /** Set once WebGL fails: the films then fall back to the 2D crossing, and the gate opens without one. */
  const [cinemaFailed, setCinemaFailed] = useState(false);
  /** Set once the real-time voyage cannot run (no WebGL 2): the crossings fall back to the painted film. */
  const [voyageFailed, setVoyageFailed] = useState(false);
  /** How much atmosphere the menus draw over the painted environments (Lite: the still paintings). */
  const [qualityChoice, setQualityChoice] = useState<QualityChoice>(readQualityChoice);
  const quality = useMemo(() => resolveQuality(qualityChoice), [qualityChoice]);
  /** Whether a crossing can play as stills (the 3D voyage can be built). */
  const stillCrossing = quality !== "lite" && !voyageFailed;
  // The glass follows the graphics tier: real refraction on Cinematic, a lighter lens on Balanced,
  // CSS frost on Lite; solid panels in high contrast or when the device asks for less transparency.
  // The device's transparency setting is where it starts; the in-game switch overrides it (Settings > Display).
  const [systemSolid, setSystemSolid] = useState(() => window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches ?? false);
  const [transparency, setTransparency] = useState<TransparencyChoice>(readTransparencyChoice);
  useEffect(() => { const media = window.matchMedia?.("(prefers-reduced-transparency: reduce)"); if (!media) return; const update = () => setSystemSolid(media.matches); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, []);
  const solidGlass = reducesTransparency(transparency, systemSolid);
  const chooseTransparency = (solid: boolean) => { const next: TransparencyChoice = solid === systemSolid ? "auto" : solid ? "solid" : "glass"; writeTransparencyChoice(next); setTransparency(next); };
  useLayoutEffect(() => setGlassTier(glassTier(quality, { contrast: prefs.contrast, lessTransparency: solidGlass })), [quality, prefs.contrast, solidGlass]);
  // Panes refract only over a still painting (liquid.tsx setGlassScene); a moving one would redraw their lens every frame.
  useLayoutEffect(() => setGlassScene(!sceneStill && QUALITY_BUDGET[quality].drift, screen === "play" || screen === "crossing"), [sceneStill, quality, screen]);
  useLayoutEffect(() => applyGlassAppearance(readGlassAppearance()), []);
  // The campaign: a story encounter opens its trial's briefing (in story mode, whatever the arcade's unlocks).
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("campaign");
    if (!token) return;
    window.history.replaceState(null, "", window.location.pathname);
    // FARSHORE ARCADE has no journey to report back to.
    if (arcadeOnly) return;
    const ticket = browserEncounterAdapter().ticket(token);
    if (!ticket) return;
    setCampaignTicket(ticket);
    setSelected(ticket.trial); setBriefMode("story"); setResult(null); setBriefFrom("title"); setScreen("brief");
  }, []);
  // The open world sends travellers to the trials (`/?screen=trials`).
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("screen");
    if (wanted !== "trials") return;
    window.history.replaceState(null, "", window.location.pathname);
    setScreen(wanted);
  }, []);
  const [labTab, setLabTab] = useState<LabTab>("live");
  /** This player's round history (the AI Lab's charts read it), and no one else's. */
  const [rounds] = useState(() => new RoundMemory({ key: memoryKeyFor(online?.storageKey), remote: !!online }));
  /** The player's last five rounds of every trial: kept here, saved to MongoDB, read by the adaptive pressure and the AI Lab. FARSHORE ARCADE has no database, so it asks none. */
  const [attempts] = useState(() => new AttemptStore(historyKeyFor(online?.storageKey), online?.playerId, undefined, arcadeOnly ? null : undefined));
  const lastFive = useSyncExternalStore(attempts.subscribe, attempts.snapshot, attempts.snapshot);
  useEffect(() => {
    const sync = () => { void attempts.connect(); };
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [attempts]);
  /** The finished round's telemetry, until the round's end is handled. */
  const lastDraft = useRef<AttemptDraft | null>(null);
  // Lab rounds use the selected difficulty's baseline for repeatable comparisons.
  const [lab, setLab] = useState<LabSettings>({ trial: "cyclops", difficulty: "hard", seeded: true, seed: 20250, showPrediction: true, showHistory: true });
  // The AI Lab's record: finished demonstration runs with every decision. Kept between visits.
  const [labStore, setLabStore] = useState<LabStore>(() => readLabStore());
  useEffect(() => { writeLabStore(labStore); }, [labStore]);
  const labRecorder = useRef<LabRecorder | null>(null);
  const runKey = useRef(0), audio = useRef<VoyageAudio | null>(null), heading = useRef<HTMLElement>(null);
  const trial = trialFor(selected), completed = clearedCount(save);
  const nextId = nextPendingTrial(save.records);
  const nextTrial = trials.find(t => t.id === nextId);
  // The rival's tactic is the game's own choice from the last five attempts: instant, and the same for the same history.
  const tactic = gamePlan(selected, tacticHistory(lastFive.history, selected, save.records[selected].recent));
  // How much harder the trial plays for this player, from the same five rounds (never easier than the chosen difficulty).
  const pressure = pressureFor(selected, prefs.difficulty, lastFive.history[selected]);
  const pressureNote = pressureLine(selected, prefs.difficulty, pressure);
  const exhibition = selected === "lotus" && (briefMode === "race" || briefMode === "hunt");

  useEffect(() => { const service = new VoyageAudio(); audio.current = service; service.onState(setAudioLive); return () => { service.onState(null); service.dispose(); audio.current = null; }; }, []);
  useEffect(() => { writeMixer(mixer); }, [mixer]);
  useEffect(() => {
    // An older save's last rounds are carried over once; for an account, only after its own memory has been read.
    if (online) void rounds.connect().then(ok => { if (ok) rounds.importSave(online.initialSave); });
    else rounds.importSave(save);
    return () => { rounds.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rounds]);
  // Browsers only let sound start from a gesture: the first press or key anywhere unlocks it, not just a navigation.
  useEffect(() => {
    if (!prefs.sound) return;
    const wake = () => { void audio.current?.unlock().catch(() => setAudioError("Audio could not start. Every cue is also visible.")); remove(); };
    const remove = () => { window.removeEventListener("pointerdown", wake, true); window.removeEventListener("keydown", wake, true); };
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", wake, true);
    return remove;
  }, [prefs.sound]);
  useEffect(() => { try { localStorage.setItem(saveKey, JSON.stringify(save)); localStorage.setItem(preferencesKey, JSON.stringify(prefs)); setStorageError(""); } catch { setStorageError("Browser saving is unavailable. Keep this tab open to preserve your voyage."); } }, [save, prefs, saveKey, preferencesKey]);
  useEffect(() => { if (previousPreferences.current !== prefs) { previousPreferences.current = prefs; online?.command({ type: "preferences", preferences: prefs }); } }, [prefs, online]);
  useEffect(() => {
    if (screen === "howto" && demoReturn.current) {
      const button = document.getElementById(`cn-demo-${demoReturn.current}`);
      demoReturn.current = null;
      if (button) {
        button.focus({ preventScroll: true });
        button.scrollIntoView({ block: "nearest", behavior: "instant" });
        return;
      }
    }
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [screen]);
  // The race and hunt modes exist only on the garden's briefing.
  useEffect(() => { if (selected !== "lotus" && (briefMode === "race" || briefMode === "hunt")) setBriefMode("story"); }, [selected, briefMode]);
  // Development only: lets the screenshot checks reach any screen without playing through.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    (window as unknown as { __farshore?: unknown }).__farshore = {
      go: (next: Screen, trial?: TrialId) => { if (trial) setSelected(trial); setScreen(next === "splash" ? "title" : next); },
      result: (trial: TrialId, won: boolean, practice = false) => {
        const round = createGame(trial, prefs.difficulty, standardPlan(trial), practice, 7);
        setSelected(trial); setResult({ ...round, done: true, won, score: won ? 1240 : 310 } as GameState); setScreen("result");
      },
      settings: (open: boolean, tab: SettingsTab = "sound") => { setSettingsTab(tab); setSettings(open); },
      mode: (m: BriefMode) => setBriefMode(m),
      quality: (q: QualityChoice) => setQualityChoice(q),
      // The glass: its tier, how many surfaces refract, and each surface's lens (development only).
      glass: () => glassReport(),
      // Forces a glass tier until the settings next change it, for the performance checks.
      glassTier: (t: Parameters<typeof setGlassTier>[0]) => setGlassTier(t),
      transparency: (choice: TransparencyChoice) => { writeTransparencyChoice(choice); setTransparency(choice); },
      // Starts a practice round directly, for the browser checks of the in-play sound (development only).
      play: (trial: TrialId, practice = true) => { setSelected(trial); setResult(null); setRun({ plan: standardPlan(trial), practice, key: ++runKey.current }); setScreen("play"); },
      // Opens the voyage between two islands (a preview: it returns to the title), for the browser checks.
      voyage: (from: TrialId, to: TrialId, cleared?: TrialId[]) => { setCrossing({ from, to, preview: true, back: "title", cleared }); setScreen("crossing"); },
      // Starts the Rescue Race or the Warden Hunt directly (its film first), for the browser checks.
      exhibition: (mode: "race" | "hunt") => { setSelected("lotus"); launchExhibition(mode); },
      // The live mix (duck depth, stem levels, the peril muffle), for the sound checks.
      audio: () => audio.current?.debug() ?? null,
      difficulty: (d: Difficulty) => setPrefs(p => ({ ...p, difficulty: d })),
      sound: (name: UiSound) => audio.current?.uiSound(name),
      stinger: (id: StingerId) => audio.current?.stinger(id),
      volumes: (p: { music?: number; effects?: number }, m: Partial<MixerPrefs> = {}) => { setPrefs(o => ({ ...o, ...p })); setMixer(o => ({ ...o, ...m })); },
    };
  }, [prefs.difficulty]);
  // The mixer: the master and each channel. Settings stay audible, so a slider can be judged by ear.
  const audioTrial = demo?.id ?? selected;
  useEffect(() => { audio.current?.update({ enabled: prefs.sound, music: prefs.music, effects: prefs.effects, quiet: false, mood: screen === "ending" ? "home" : screen === "play" ? audioTrial === "bow" ? "home" : "danger" : "voyage", master: mixer.master, ambience: mixer.ambience, narration: mixer.narrationVolume, ui: mixer.ui }); }, [prefs.sound, prefs.music, prefs.effects, screen, audioTrial, mixer]);
  // A trial's sprites and painted plate are fetched while the player explores the map or reads the briefing, so its opening film plays on decoded pixels.
  useEffect(() => {
    if (!["map", "brief", "crossing", "trials", "title"].includes(screen)) return;
    const next = nextPendingTrial(save.records);
    return preloadWhenIdle(next && next !== selected ? [selected, next] : [selected]);
  }, [screen, selected, save.records]);
  // While a trial is played, the next crossing's ship, island and crew files are fetched into the cache.
  useEffect(() => {
    if (screen !== "play" || quality === "lite") return;
    let stored: string | null = null;
    try { stored = localStorage.getItem(TIER_KEY); } catch { /* Storage is optional. */ }
    preloadVoyageAssets(selected, voyageTier(quality, stored));
  }, [screen, selected, quality]);
  // Each place's music and ambience are directed by useAudioDirector; the encounter's own effects render while its briefing is read.
  useEffect(() => { if (screen === "brief") audio.current?.prepare(encounterSounds[selected]); }, [screen, selected]);
  // The next crossing's sounds render while the result is read, so the voyage film neither waits for them nor stalls on them.
  useEffect(() => {
    if (screen === "result" && nextId && quality !== "lite") void audio.current?.prepare(voyageSounds(nextId));
  }, [screen, nextId, quality]);
  const director = useAudioDirector({
    audio, screen, selected: audioTrial, live: audioLive, mixer,
    outcome: screen === "result" && result ? (result.practice ? "practice" : result.won ? "victory" : "defeat") : null,
    runKey: screen === "play" && !demo ? run?.key ?? null : null,
    dialog: restart || assistance,
    // The Sleeper's Wrath: the hardest difficulty, in a real round (not a practice, a demo or the lab).
    wrath: prefs.difficulty === "hard" && !demo && !run?.practice && !run?.lab, achievement,
    tutorial: screen === "play" && (tutorialOn || !!demo),
  });
  // The round's narrated "How to play": the narrator's lines, and whether it is running.
  const tutor = useMemo(() => ({ tell: director.tell, hush: director.hush, preload: director.preloadTutorial }), [director.tell, director.hush, director.preloadTutorial]);
  /** A round's telemetry goes to the round history. */
  const recordRound = useCallback((draft: AttemptDraft) => { rounds.recordAttempt(draft); lastDraft.current = draft; }, [rounds]);
  /** A finished campaign or AI Lab round joins the last five (and MongoDB). Practice, demos, the race and the hunt do not. */
  function rememberRound(round: GameState, mode: "voyage" | "lab", adapt: number) {
    const draft = lastDraft.current?.trial === round.id && lastDraft.current.outcome !== "abandoned" ? lastDraft.current : null;
    lastDraft.current = null;
    attempts.record(recentAttempt({
      id: crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-"), trial: round.id as TrialId, at: Date.now(), mode, difficulty: round.difficulty, won: round.won,
      seconds: (draft?.seconds ?? round.elapsed / 1000), score: round.score, stage: roundStage(round), adapt, summary: gameSummary(round),
      metrics: draft?.metrics, setbacks: draft?.setbacks, reason: draft?.reason ?? round.feedback,
    }));
  }
  function wakeAudio() { if (prefs.sound) void audio.current?.unlock().catch(() => setAudioError("Audio could not start. Every cue is also visible.")); }
  function navigate(next: Screen) { wakeAudio(); if (screen === "play") audio.current?.setLoops({}); setAssistance(false); setRestart(false); setScreen(next); }
  function openTrial(id: TrialId, from: Screen = screen) { if (!unlocked(save, id)) return; setSelected(id); setAssistance(false); setResult(null); setBriefFrom(from === "brief" || from === "result" ? "trials" : from); setScreen("brief"); }
  /** Opens a trial's briefing from the chapter views; a first visit starts the voyage on the way. */
  function enterTrial(id: TrialId) {
    wakeAudio();
    if (!save.started) { online?.command({ type: "start" }); setSave({ ...newArcade(), started: true }); }
    setSelected(id); setAssistance(false); setResult(null); setBriefFrom(screen === "map" ? "map" : "trials"); setScreen("brief");
  }
  function openSettings(tab: SettingsTab = "sound") { setSettingsTab(tab); setSettings(true); }
  function gateOpened() { setGate(null); }
  /** Showcase: watch the selected trial's gate open, without answering or starting anything. */
  function previewGate() { setSettings(false); wakeAudio(); setGate({ trial: selected, preview: true }); }
  /** Starts an attempt against the rival, at once: the rival opens with its written line. */
  function launch(practice = false, originalCave = false, reuse?: Pick<Run, "plan" | "taunt" | "tacticReason">) {
    const plan = reuse?.plan ?? tactic.plan;
    const taunt = reuse ? reuse.taunt : trial.quote;
    wakeAudio();
    setRun({ plan, practice, originalCave, taunt, tacticReason: reuse ? reuse.tacticReason : tactic.reason, adapt: practice || originalCave ? 0 : pressure.adapt, key: ++runKey.current }); setScreen("play"); audio.current?.cue("sail");
  }
  /** The briefing's Begin button, for whichever mode is chosen. */
  function begin() {
    if (briefMode === "race" && selected === "lotus") launchRace();
    else if (briefMode === "hunt" && selected === "lotus") launchHunt();
    else launch(briefMode === "practice");
  }
  /** Back to the journey from a story encounter: the outcome (or a quit) written against its ticket. */
  function returnToJourney(outcome: "won" | "lost" | "quit", score: number | null) {
    if (!campaignTicket) return;
    browserEncounterAdapter().report(campaignTicket.token, outcome, score);
    window.location.assign(`/journey?encounter=${encodeURIComponent(campaignTicket.token)}`);
  }
  function finish(round: GameState, log: RoundLog = emptyLog()) {
    if (!round.done || round.id !== selected) return;
    setRoundLog(log);
    // A story encounter's round belongs to the journey: report it and go back (a practice round reports nothing).
    if (campaignTicket && !round.practice && round.id === campaignTicket.trial) {
      audio.current?.setLoops({});
      returnToJourney(round.won ? "won" : "lost", Math.round(round.score));
      return;
    }
    // The round's own final frame already sounded the victory or defeat.
    audio.current?.setLoops({});
    if (run?.lab) {
      // A lab run records a comparison row and returns to the lab, leaving the
      // campaign save, medals and unlocks untouched.
      const runtime = aiRuntimeOf(round), id = Date.now();
      const misses = round.id === "sirens" ? gameSummary(round).laneMisses : undefined;
      const trace = labRecorder.current?.finish({ won: round.won, elapsed: Math.round(round.elapsed), score: Math.round(round.score), ...(misses ? { misses: { labels: ["Red", "Blue", "Green", "Gold"], values: [...misses], title: "Missed notes by lane" } } : {}), ...(runtime ? { forecast: { right: runtime.stats.predictionsCorrect, total: runtime.stats.predictions } } : {}) }) ?? null;
      labRecorder.current = null;
      setLabStore(old => addLabRun(old, runtime ? labRunFrom(round, runtime, run.seed ?? 0, id) : null, trace));
      if (!round.practice) rememberRound(round, "lab", run.adapt ?? 0);
      setResult(round);
      setScreen("lab");
      return;
    }
    // A first clear opens the next island: that is the voyage's achievement, and it sounds like one.
    setAchievement(false);
    if (!round.practice) {
      const summary = gameSummary(round);
      setAchievement(round.won && clearedCount(finishAttempt(save, selected, summary)) > clearedCount(save));
      setSave(old => finishAttempt(old, selected, summary));
      online?.command({ type: "complete", trialId: selected, summary });
      rememberRound(round, "voyage", run?.adapt ?? 0);
    }
    setResult(round); setScreen("result");
  }
  async function toggleSound() {
    const enabled = !prefs.sound;
    if (enabled) { try { await audio.current?.unlock(); setAudioError(""); } catch { setAudioError("Audio could not start. Every game cue is also visible."); return; } }
    setPrefs(old => ({ ...old, sound: enabled }));
  }
  function setDifficulty(value: Difficulty) { setPrefs(old => ({ ...old, difficulty: value })); }
  function newVoyage() { rounds.startVoyage(); director.resetVoyage(); audio.current?.sample("sail-flap"); online?.command({ type: save.started ? "restart" : "start" }); setSave({ ...newArcade(), started: true }); setSelected("lotus"); setIntro(0); setRestart(false); setScreen("intro"); }
  function confirmRestart(event: MouseEvent<HTMLButtonElement>) {
    confirmTrigger.current = event.currentTarget;
    setRestart(true);
  }
  function continueVoyage() { if (nextTrial) openTrial(nextTrial.id, "title"); else navigate("ending"); }
  /**
   * After an encounter, the Farshore crosses the chart to the next island before
   * its briefing. With reduced motion the crossing is a few composed stills; if
   * it cannot be built then (or Lite graphics), the briefing opens directly (the
   * painted films move).
   */
  function sailTo(from: TrialId, to: TrialId) {
    setSelected(to); setAssistance(false); setResult(null); setBriefFrom("map");
    if (from === to || (sceneStill && !stillCrossing)) { setScreen("brief"); return; }
    wakeAudio(); setCrossing({ from, to }); setScreen("crossing");
  }
  /** The crossing has ended or was skipped. */
  function landed() {
    const done = crossing; setCrossing(null);
    setScreen(done?.preview ? done.back ?? "map" : "brief");
  }
  /** Showcase: watch a crossing from the last island cleared, without touching the voyage. */
  function previewCrossing() {
    const cleared = trials.map((t, i) => save.records[t.id].cleared !== "pending" ? i : -1).filter(i => i >= 0);
    const fromIndex = Math.min(trials.length - 2, cleared.length ? cleared[cleared.length - 1] : 0);
    setSettings(false); wakeAudio();
    setCrossing({ from: trials[fromIndex].id, to: trials[fromIndex + 1].id, preview: true, back: screen });
    setScreen("crossing");
  }
  function useAssistance() {
    const updated = assistTrial(save, selected);
    if (updated !== save) online?.command({ type: "assist", trialId: selected });
    setSave(updated); setAssistance(false); setResult(null);
    const index = trials.findIndex(t => t.id === selected);
    // React commits the save asynchronously. Navigate from the new state,
    // rather than asking openTrial to check the previous render's locked route.
    if (index === trials.length - 1) setScreen("ending");
    else if (unlocked(updated, trials[index + 1].id)) sailTo(selected, trials[index + 1].id);
  }
  /** Every engine step of a lab run, for the recorder: the rival's decisions, the score, and where the player is. */
  const onLabFrame = useCallback((s: GameState) => {
    const rec = labRecorder.current;
    if (!rec) return;
    rec.observe({
      elapsed: s.elapsed, score: s.score, runtime: aiRuntimeOf(s),
      ...(isCave(s) ? { lane: { index: s.lane, labels: ["Left", "Centre", "Right"], title: "Where you ran" } }
        : isStrait(s) ? { lane: { index: s.guard, labels: ["High", "Middle", "Low"], title: "Where your shield was" } }
        : isAdventure(s) && s.id === "lotus" ? { cell: { x: s.player.x, y: s.player.y, w: s.layout.maze[0]?.length ?? 0, h: s.layout.maze.length, title: "Where you walked" } } : {}),
    });
  }, []);
  function launchLab(difficulty: Difficulty) {
    wakeAudio();
    // A seeded comparison holds one layout across the three difficulties, so a
    // presenter can show that only the opponent changed.
    const seed = lab.seeded ? lab.seed : 4200 + ++runKey.current * 19;
    labRecorder.current = new LabRecorder({ id: Date.now(), trial: lab.trial, difficulty, seed });
    setSelected(lab.trial);
    setPrefs(old => ({ ...old, difficulty }));
    setResult(null);
    setRun({ plan: adaptivePlan(lab.trial), practice: false, lab: true, seed, key: ++runKey.current });
    setScreen("play");
    audio.current?.cue("sail");
  }
  /**
   * The garden's rescue race against the rival captain. The guardians on both
   * boards use the game's chosen tactic. A race is an exhibition: it never
   * changes the voyage, medals or records.
   */
  function launchRace() { launchExhibition("race"); }
  /** The Warden Hunt: the same garden and tactic, but you drive the guardians against the rival captain. */
  function launchHunt() { launchExhibition("hunt"); }
  function launchExhibition(mode: "race" | "hunt") {
    wakeAudio();
    const layout = raceGarden === "fresh" ? freshLayout() : RACE_LAYOUTS.find(l => l.id === raceGarden) ?? RACE_LAYOUTS[0];
    const plan = selected === "lotus" ? tactic.plan : standardPlan("lotus");
    setRun({ plan, practice: true, key: ++runKey.current, ...(mode === "race" ? { race: { layout } } : { hunt: { layout } }) });
    setScreen("play");
  }
  function leaveRace() { audio.current?.setLoops({}); setScreen("brief"); }
  function launchDemo(id: TrialId) {
    wakeAudio();
    audio.current?.setLoops({});
    setDemo({ id, key: ++runKey.current });
    setScreen("play");
  }

  function leaveDemo() {
    if (!demo) return;
    demoReturn.current = demo.id;
    setDemo(null);
    navigate("howto");
  }
  function chooseQuality(choice: QualityChoice) { writeQualityChoice(choice); setQualityChoice(choice); }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (settings || restart || assistance || gate || (e.target as HTMLElement).closest("input,select,textarea,summary,[role=dialog]")) return;
      if (screen === "brief" && e.key === "Enter" && !(e.target as HTMLElement).closest("button,a")) { e.preventDefault(); begin(); }
      else if (screen === "title" && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        const items = [...document.querySelectorAll<HTMLButtonElement>(".cn-menu-nav button:not(:disabled)")];
        const index = items.indexOf(document.activeElement as HTMLButtonElement), back = e.key === "ArrowUp";
        const next = index < 0 ? back || e.key === "End" ? items.length - 1 : 0 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (index + (back ? -1 : 1) + items.length) % items.length;
        e.preventDefault(); items[next]?.focus();
      } else if (e.key === "Escape" && screen !== "play" && screen !== "title" && screen !== "crossing") navigate(screen === "brief" ? briefFrom : screen === "lab" || screen === "howto" || screen === "credits" || screen === "intro" ? "title" : screen === "result" ? "map" : "title");
    }
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [screen, settings, restart, assistance, gate, save, selected, briefMode, briefFrom, raceGarden]);
  const blocked = settings || restart || assistance || !!gate;

  const corner = <CornerIcons sound={prefs.sound} onSound={() => void toggleSound()} onLab={() => navigate("lab")} account={account ? { name: account.name ?? null, label: account.label, open: account.open } : undefined} onSettings={() => openSettings("sound")} />;

  /* ---------------------------------------------------------------- the worlds */
  const world: WorldSpec | null = !MENU_SCREENS.includes(screen) ? null
    : screen === "trials" ? { kind: "trial", id: selected, framing: "wide" }
      : screen === "brief" ? { kind: "trial", id: selected, framing: "close" }
        : screen === "result" && result ? { kind: "trial", id: selected, framing: "result", mood: result.practice ? undefined : result.won ? "victory" : "defeat" }
          : screen === "ending" ? { kind: "trial", id: "bow", framing: "result", mood: "victory" }
            : screen === "map" ? { kind: "map" }
              : { kind: "aegean", dim: screen === "lab" || screen === "howto" || screen === "credits" };
  const accent = world?.kind === "trial" ? TRIAL_LOOKS[world.id].accent : AEGEAN_LOOK.accent;
  const doneFlags = trials.map(t => save.records[t.id].cleared !== "pending");

  let view: ReactNode = null;
  if (screen === "title" || screen === "splash") view = <MainMenu started={save.started} next={nextTrial?.id ?? null} done={doneFlags} still={sceneStill} corner={corner} headingRef={heading}
    onContinue={continueVoyage} onNewVoyage={save.started ? confirmRestart : newVoyage} onMap={() => navigate("map")} onHowTo={() => navigate("howto")} journeys={!arcadeOnly} onOpenWorld={arcadeOnly ? undefined : () => window.location.assign("/open-world")} />;
  else if (screen === "intro") view = <Prologue slide={intro} still={sceneStill} corner={corner} headingRef={heading} onNext={() => (intro === 0 ? setIntro(1) : openTrial("lotus", "title"))} onSkip={() => navigate("map")} onMenu={() => navigate("title")} />;
  else if (screen === "trials") view = <TrialCarousel save={save} selected={selected} difficulty={prefs.difficulty} still={sceneStill} corner={corner} headingRef={heading} onSelect={setSelected} onEnter={enterTrial} onDifficulty={setDifficulty} onMap={() => navigate("map")} onMenu={() => navigate("title")} />;
  else if (screen === "map") view = <VoyageMap save={save} selected={selected} quality={quality} still={sceneStill} corner={corner} headingRef={heading} onSelect={setSelected} onEnter={enterTrial} onTrials={() => navigate("trials")} onMenu={() => navigate("title")} />;
  else if (screen === "brief") view = <Briefing id={selected} save={save} difficulty={prefs.difficulty} mode={selected === "lotus" ? briefMode : briefMode === "practice" ? "practice" : "story"} still={sceneStill} corner={corner} headingRef={heading}
    garden={raceGarden}
    rival={{ character: trial.character, tactic: planLabel(selected, tactic.plan), reason: pressureNote ? `${tactic.reason} ${pressureNote}` : tactic.reason, effect: PLAN_EFFECTS[selected]?.[tactic.plan.planId] ?? trial.adaptive, quote: trial.quote }}
    onMode={setBriefMode} onGarden={setRaceGarden} onDifficulty={setDifficulty} onBegin={begin}
    onBack={() => navigate(briefFrom)} />;
  else if (screen === "result" && result) {
    const medal = result.practice || !result.won ? null : medalFor(gameSummary(result));
    const finale = completed === trials.length || !nextTrial;
    view = <ResultScreen id={selected} state={result} medal={medal} still={sceneStill} corner={corner} headingRef={heading}
      next={nextTrial ? { title: TRIAL_COPY[nextTrial.id].short } : null} finale={finale} canRetry={!!run}
      best={save.records[selected].bests[result.difficulty]?.score ?? null}
      narration={mixer.subtitles && <NarrationCaption caption={director.caption} />}
      scoreLabel={selected === "bow" ? "Rings" : selected === "circe" ? "Brew points" : "Score"} rivalScore={selected === "bow" || selected === "circe" ? `${result.rivalScore}` : undefined}
      details={<div className="cn-details-stack"><ResultFrieze state={result} /><PerformanceSeals state={result} /><RoundReport state={result} log={roundLog} bardName={voices.bard.name} rivalName={trial.character} tactic={run && !run.lab ? { label: planLabel(selected, run.plan), reason: run.tacticReason ?? "" } : null} /></div>}
      onContinue={() => (finale ? navigate("ending") : sailTo(selected, nextTrial!.id))}
      onRetry={() => (save.started ? run && launch(result.practice, run.originalCave, run) : newVoyage())}
      onBrief={() => navigate("brief")} onMap={() => navigate("map")} onMenu={() => navigate("title")}
      onAssist={!result.practice && !result.won ? event => { confirmTrigger.current = event.currentTarget; setAssistance(true); } : undefined} />;
  }
  else if (screen === "ending") view = <Ending save={save} corner={corner} headingRef={heading} onMap={() => navigate("map")} onNewVoyage={confirmRestart} onMenu={() => navigate("title")} />;
  else if (screen === "howto") view = <HowToPlay corner={corner} headingRef={heading} onDemo={launchDemo} onMenu={() => navigate("title")} />;
  else if (screen === "credits") view = <Credits corner={corner} headingRef={heading} onMenu={() => navigate("title")} />;
  else if (screen === "lab") view = <AILab tab={labTab} onTab={setLabTab} settings={lab} onSettings={setLab} store={labStore} memory={rounds} attempts={attempts} difficulty={prefs.difficulty}
    onLaunch={launchLab} onClear={id => setLabStore(old => clearLabRuns(old, id))} corner={corner} headingRef={heading} onBack={() => navigate("title")} />;

  return <div className={"a-app od-app fs-app cn-app" + (sceneStill ? " a-still" : "") + (prefs.contrast ? " od-contrast" : "")} data-screen={screen} data-skin="cinema" data-motion={sceneStill ? "reduced" : "full"} data-quality={quality} style={{ "--cn-accent": accent, "--cn-fx": String(prefs.visuals) } as CSSProperties} onPointerOver={director.onPointerOver} onClickCapture={director.onClickCapture}>
    {campaignTicket && screen !== "play" && <div className="cn-campaign-banner" role="status">
      <span>Story encounter · {GAME.subtitle}</span>
      <GlassButton size="sm" variant="smoked" onClick={() => returnToJourney("quit", null)}>Return to the journey</GlassButton>
    </div>}
    <MotionConfig reducedMotion="never" skipAnimations={sceneStill}>
      {world && <CinemaBackdrop world={world} quality={quality} still={sceneStill} paused={!!gate} />}
      {world && <div className="cn-grade" aria-hidden="true" />}
      {view && <div className="cn-view" key={screen} inert={blocked}>{view}</div>}
      {screen === "crossing" && crossing && quality !== "lite" && !voyageFailed ? <VoyageFilm
        key={`voyage:${crossing.from}>${crossing.to}:${sceneStill ? "still" : "film"}`}
        still={sceneStill}
        from={crossing.from} to={crossing.to} preview={crossing.preview}
        cleared={crossing.cleared ?? trials.filter(t => save.records[t.id].cleared !== "pending").map(t => t.id)}
        quality={quality}
        headingRef={heading}
        onSound={(name, gain, pan, distance) => audio.current?.play([{ sound: name, gain, pan, distance }])}
        onPrepare={names => audio.current?.prepare(names)}
        onDone={landed}
        onFail={() => { setVoyageFailed(true); if (sceneStill) landed(); }}
      /> : screen === "crossing" && crossing && !sceneStill && !cinemaFailed ? <MythicCinema
        kind="journey"
        key={`3d:${crossing.from}>${crossing.to}`}
        from={crossing.from} to={crossing.to} preview={crossing.preview}
        headingRef={heading}
        onSound={(name, gain, pan) => audio.current?.play([{ sound: name, gain, pan }])}
        onDone={landed}
        onFail={() => setCinemaFailed(true)}
      /> : screen === "crossing" && crossing && !sceneStill ? <VoyageCrossing
        key={`${crossing.from}>${crossing.to}`}
        save={save} from={crossing.from} to={crossing.to} preview={crossing.preview}
        headingRef={heading}
        onSound={(name, gain, pan) => audio.current?.play([{ sound: name, gain, pan }])}
        onDone={landed}
      /> : null}
      {screen === "play" && demo && <ArcadeRound key={demo.key} id={demo.id} difficulty="easy" plan={standardPlan(demo.id)}
        practice seed={4200} still={sceneStill} shake={prefs.shake && !sceneStill ? 1 : 0} effects={sceneStill ? 0 : prefs.visuals} quality={quality}
        demo={{ onReplay: () => launchDemo(demo.id) }} onLeave={leaveDemo} onAudio={frame => audio.current?.frame(frame)} />}
      {screen === "play" && !demo && run?.race && <LotusRaceRound key={run.key} difficulty={prefs.difficulty} plan={run.plan} layout={run.race.layout} onLeave={leaveRace} onSettings={() => openSettings("controls")} onTrace={recordRound} onAudio={frame => { audio.current?.frame(frame); director.onFrame(frame); }} tutor={tutor} subtitles={mixer.subtitles} still={sceneStill} onTutorial={setTutorialOn} />}
      {screen === "play" && !demo && run?.hunt && <LotusHuntRound key={run.key} difficulty={prefs.difficulty} plan={run.plan} layout={run.hunt.layout} onLeave={leaveRace} onSettings={() => openSettings("controls")} onTrace={recordRound} onAudio={frame => { audio.current?.frame(frame); director.onFrame(frame); }} tutor={tutor} subtitles={mixer.subtitles} still={sceneStill} onTutorial={setTutorialOn} />}
      {screen === "play" && !demo && run && !run.race && !run.hunt && <ArcadeRound key={run.key} id={selected} difficulty={prefs.difficulty} plan={run.plan} practice={run.practice} adapt={run.adapt ?? 0} seed={run.seed ?? 4200 + run.key * 19 + save.records[selected].attempts} still={sceneStill} shake={prefs.shake && !sceneStill ? 1 : 0} effects={sceneStill ? 0 : prefs.visuals} quality={quality} originalCave={run.originalCave} taunt={run.taunt} onSettings={() => openSettings("controls")} onAudio={frame => { audio.current?.frame(frame); director.onFrame(frame); }} onFinish={finish} onTrace={recordRound} onLeave={() => navigate(run.lab ? "lab" : "brief")} onLabFrame={run.lab ? onLabFrame : undefined} tutor={tutor} subtitles={mixer.subtitles} onTutorial={setTutorialOn} labOverlay={run.lab ? { showPrediction: lab.showPrediction, showHistory: lab.showHistory } : undefined} />}
      {mixer.subtitles && screen !== "result" && <NarrationCaption caption={director.caption} />}
      {(storageError || audioError) && <div className="a-notice cn-notice" role="status">{storageError || audioError}</div>}
      <SettingsPanel openWorld={!arcadeOnly} open={settings} initialTab={settingsTab} controlProfile={run?.hunt ? "lotus-hunt" : run?.race ? "lotus-race" : run?.originalCave ? "blind-cave" : demo?.id ?? selected} onClose={() => setSettings(false)} prefs={prefs} setPrefs={setPrefs} onToggleSound={() => void toggleSound()}
        mixer={mixer} setMixer={setMixer}
        quality={qualityChoice} resolved={quality} onQuality={chooseQuality} systemStill={systemStill} still={sceneStill} onStill={chooseStill} solidGlass={solidGlass} systemSolid={systemSolid} onSolidGlass={chooseTransparency} onCredits={() => { setSettings(false); navigate("credits"); }}
        showcase={screen !== "play" ? <span className="gs-showcase" title={sceneStill ? "Turn off Reduced motion to watch the films." : undefined}><GlassButton disabled={sceneStill && !stillCrossing} onClick={previewCrossing}>Crossing</GlassButton><GlassButton disabled={sceneStill || cinemaFailed} onClick={previewGate}>Gate</GlassButton></span> : null} />
      {gate && <MythicCinema kind="unlock" key={`gate:${gate.trial}`} to={gate.trial} preview={gate.preview}
        onSound={(name, gain, pan) => audio.current?.play([{ sound: name, gain, pan }])}
        onDone={gateOpened}
        onFail={() => { setCinemaFailed(true); gateOpened(); }} />}
      <GlassDialog open={restart} onClose={() => setRestart(false)} title="Begin a new voyage?" width={460} className="gl-confirm" initialFocus=".gl-confirm-keep" returnFocus={confirmTrigger}
        description="This clears your voyage, best scores and medals."
        footer={<><GlassButton className="gl-confirm-keep" onClick={() => setRestart(false)}>Keep this voyage</GlassButton><GlassButton variant="primary" onClick={newVoyage}>New voyage</GlassButton></>} />
      <GlassDialog open={assistance} onClose={() => setAssistance(false)} title="A little help from the Wayglass." width={480} className="gl-confirm" initialFocus=".gl-confirm-keep" returnFocus={confirmTrigger}
        description={<>Your voyage marks this trial <strong>Assisted</strong>, with no medal or score. <span className="gl-confirm-note">You can replay it later.</span></>}
        footer={<><GlassButton className="gl-confirm-keep" onClick={() => setAssistance(false)}>Keep trying</GlassButton><GlassButton variant="primary" onClick={useAssistance}>Accept the Wayglass’s help</GlassButton></>} />
    </MotionConfig>
  </div>;
}
