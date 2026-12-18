import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { ArcadeRound } from "./components/play/arcade-round";
import { RoundReport } from "./components/play/round-report";
import { ARCADE_PREFS, ARCADE_SAVE, adaptivePlan, assistTrial, gamePlan, planDescription, clearedCount, medalFor, finishAttempt, newArcade, planLabel, readArcade, trialFor, trials, unlocked, standardPlan, type ArcadeSave, type Difficulty, type OpponentPlan, type TrialId } from "./lib/arcade/arcade";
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
import "./styles/farshore-oracle.css";
import "./styles/farshore-report.css";
import "./styles/cinema.css";
import "./styles/cinema-skin.css";
import "./styles/delphi.css";
import "./styles/glass-oracle.css";
import "./styles/farshore-scenes.css";
import "./styles/aeolus-scene.css";
import "./styles/stage-banner.css";
import "./styles/tutorial-film.css";
import { VoyageCrossing } from "./components/menu/voyage-crossing";
import { MythicCinema } from "./components/menu/mythic-cinema";
import { OracleKey } from "./components/menu/oracle-key";
import { askOracle, readOracleEnabled, rememberQuestion, writeOracleEnabled, type OracleState } from "./lib/ai/oracle";
import { freshCount, markSeen, repeatQuestion, stashQuestion, takeFresh } from "./lib/ai/oracle-cache";
import { playsWithoutModel, readOfflineSwitch, type OfflineSwitch } from "./lib/ai/offline";
import { LotusRaceRound } from "./components/play/lotus-race";
import { LotusHuntRound } from "./components/play/lotus-hunt";
import { RACE_LAYOUTS, freshLayout } from "./lib/encounters/lotus-layouts";
import type { LotusLayout } from "./lib/encounters/odyssey-games";
import { labRunFrom, type LabSettings } from "./lib/ai/lab";
import { AILab, type LabTab } from "./components/ai/lab/ai-lab";
import { addLabRun, addLatency, clearLabRuns, readLabStore, writeLabStore, type LabStore } from "./lib/ai/lab-store";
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
import { CommentaryError, factsFor, fetchLine, requestLine } from "./lib/arcade/commentary";
import { failureMessage, SERVER_DOWN } from "./lib/ai/call-errors";
import { emptyLog, roundHighlights, type OracleAttempt, type RoundLog } from "./lib/arcade/report";
import { voices, type Speaker, type VoiceId } from "./lib/arcade/rivals";
import { VOICE_PREFS, VoiceBox, readVoicePrefs, type VoiceLoad, type VoicePrefs, type VoiceStatus } from "./lib/speech/voice";
import { prologue, prologueSpeech } from "./lib/story/prologue";
import { TEST_LINE } from "./lib/story/spoken-lines";
import { crossingLines } from "./lib/story/crossing";
import { PLAN_EFFECTS } from "./lib/ai/feeds";
import type { LotusModelMeta } from "./lib/ai/lotus-onnx";
import { LOTUS_MODEL_META_URL } from "./lib/ai/lotus-onnx";
import { TRIAL_COPY, TRIAL_LOOKS, AEGEAN_LOOK, type WorldSpec } from "./lib/cinema/scenes";
import { QUALITY_BUDGET, readQualityChoice, readTransparencyChoice, reducesTransparency, resolveQuality, writeQualityChoice, writeTransparencyChoice, type QualityChoice, type TransparencyChoice } from "./lib/cinema/quality";
import { preloadWhenIdle } from "./lib/assets/preload";
import { CinemaBackdrop } from "./components/cinema/backdrop";
import { CornerIcons, OracleSigil, type SigilState } from "./components/cinema/chrome";
import { MainMenu } from "./components/cinema/main-menu";
import { TrialCarousel } from "./components/cinema/trial-carousel";
import { VoyageMap } from "./components/cinema/voyage-map";
import { Briefing, type BriefMode } from "./components/cinema/briefing";
import { ResultScreen } from "./components/cinema/result";
import { Credits, Ending, HowToPlay, Prologue } from "./components/cinema/pages";
import { SettingsPanel, type SettingsTab } from "./components/cinema/settings-panel";
import { OracleOfDelphi } from "./components/delphi/oracle-of-delphi";
import { OracleMemory, memoryKeyFor } from "./lib/delphi/memory";
import { verdictFor } from "./lib/delphi/prophecy";
import type { AttemptDraft } from "./lib/delphi/telemetry";
import type { SayOptions } from "./lib/speech/voice";
import { GlassButton } from "./components/glass/liquid";
import { GlassDialog } from "./components/glass/glass";
import { browserEncounterAdapter, type EncounterTicket } from "./campaign/encounter-adapter";

type Screen = "splash" | "howto" | "credits" | "title" | "intro" | "trials" | "map" | "crossing" | "brief" | "play" | "result" | "ending" | "lab" | "oracle";
/** The voyage crossing between encounters. A preview returns to `back` instead of opening the briefing. */
type Crossing = { from: TrialId; to: TrialId; preview?: boolean; back?: Screen };
type Prefs = OnlinePreferences;
/** The rival's opening taunt, the one line written before the round. Its tactic is the game's own choice. */
type AiState = "idle" | "loading" | "ready";
/** Every encounter is played against a model-planned rival; this is the gate. */
type Rival = { status: "checking" | "online" | "offline"; message: string; model: string | null; commentary: string | null; oracle?: string | null; embedder?: string | null; reranker?: string | null; offline?: OfflineSwitch };
type Run = { plan: OpponentPlan; practice: boolean; key: number; modelPrepared: boolean; withoutModel?: boolean; taunt?: string; tacticReason?: string; /** Adaptive pressure for this round, from the last five (adaptive.ts). */ adapt?: number; opening?: Promise<string>; originalCave?: boolean; lab?: boolean; seed?: number; race?: { layout: LotusLayout }; hunt?: { layout: LotusLayout } };
function loadPrefs(): Prefs {
  const defaults: Prefs = { ...defaultPreferences(), still: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false };
  try { const v = JSON.parse(localStorage.getItem(ARCADE_PREFS) || "null"); if (v) { const parsed = preferencesSchema.safeParse({ ...defaults, ...v, revision: 2, difficulty: v.revision === 2 ? v.difficulty : "normal" }); if (parsed.success) return parsed.data; } } catch { /* Storage is optional. */ }
  return defaults;
}

/** The facts of a round that has not started, for the lines written before it. */
const openingFacts = (objective: string) => ({ score: 0, hits: 0, misses: 0, streak: 0, livesLeft: null, secondsLeft: null, progress: 0, status: objective.slice(0, 160) });
/** Screens drawn over a cinematic backdrop. Play and the films bring their own renderers. */
const MENU_SCREENS: Screen[] = ["title", "splash", "intro", "trials", "map", "brief", "result", "ending", "howto", "credits", "lab"];

/**
 * `hosted`: the online edition (FARSHORE_DEPLOYMENT_MODE=online, server/lib/deployment.ts). No model is
 * asked for or waited on: every trial starts straight away, the game's recorded voices speak, and the AI
 * features (the Oracle's question, commentary, Pythia's temple, the built-in voice) are not shown.
 * `arcadeOnly`: FARSHORE ARCADE (FARSHORE_DEPLOYMENT_MODE=arcade), hosted as well: the trials alone, with no
 * way into the Odyssey or the open world, and the last five rounds kept on this device only.
 */
export default function ArcadeApp({ online, account, hosted = false, arcadeOnly = false }: { online?: OnlineGame; account?: AccountChip; hosted?: boolean; arcadeOnly?: boolean } = {}) {
  const saveKey = online ? `${online.storageKey}:voyage` : ARCADE_SAVE;
  const preferencesKey = online ? `${online.storageKey}:preferences` : ARCADE_PREFS;
  const [save, setSave] = useState<ArcadeSave>(() => { if (online) return online.initialSave; try { return readArcade(localStorage.getItem(saveKey)) || newArcade(); } catch { return newArcade(); } });
  const [prefs, setPrefs] = useState(() => online?.initialPreferences || loadPrefs()), [screen, setScreen] = useState<Screen>("title");
  const previousPreferences = useRef(prefs);
  const [systemStill, setSystemStill] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  // The in-game setting decides. It starts from the device's reduced-motion preference
  // (see loadPrefs), but a player who turns it off gets the cinematics even when the
  // device asks for less motion; data-motion tells the stylesheets the same.
  const sceneStill = prefs.still;
  useEffect(() => { const media = window.matchMedia("(prefers-reduced-motion: reduce)"); const update = () => setSystemStill(media.matches); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, []);
  const [selected, setSelected] = useState<TrialId>("lotus"), [intro, setIntro] = useState(0);
  const [settings, setSettings] = useState(false), [settingsTab, setSettingsTab] = useState<SettingsTab>("sound"), [restart, setRestart] = useState(false), [assistance, setAssistance] = useState(false);
  const confirmTrigger = useRef<HTMLButtonElement>(null);
  const [storageError, setStorageError] = useState(""), [audioError, setAudioError] = useState("");
  const [aiState, setAiState] = useState<AiState>("idle"), [aiTaunt, setAiTaunt] = useState("");
  const [rival, setRival] = useState<Rival>(() => hosted ? { status: "offline", message: "", model: null, commentary: null, offline: { on: false, forced: true, available: false, ai: false } } : { status: "checking", message: "Looking for your AI rival...", model: null, commentary: null });
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(readVoicePrefs), [speaking, setSpeaking] = useState(false), [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("checking"), [voiceLoad, setVoiceLoad] = useState<VoiceLoad>({ progress: 0, sizeMb: null });
  const [recap, setRecap] = useState<{ speaker: Speaker; text: string } | "pending" | null>(null);
  /** Why the rival's opening line or the closing recap did not come, shown with a way to ask again. */
  const [tauntError, setTauntError] = useState(""), [recapError, setRecapError] = useState("");
  /** The device's mix (master, ambience, interface, narration, subtitles), and whether sound is reaching the speakers. */
  const [mixer, setMixer] = useState<MixerPrefs>(readMixer), [audioLive, setAudioLive] = useState(false);
  /** The Oracle of Delphi is consulting the model: the temple's music gathers. */
  const [oracleThinking, setOracleThinking] = useState(false);
  /** A trial's narrated "How to play" is on the stage (the bard teaches; the rival waits). */
  const [tutorialOn, setTutorialOn] = useState(false);
  /** The round just won cleared its trial for the first time. */
  const [achievement, setAchievement] = useState(false);
  const [run, setRun] = useState<Run | null>(null), [result, setResult] = useState<GameState | null>(null);
  const [demo, setDemo] = useState<{ id: TrialId; key: number } | null>(null);
  const demoReturn = useRef<TrialId | null>(null);
  /** What happened in the finished round and what was said about it, for the round report. */
  const [roundLog, setRoundLog] = useState<RoundLog>(emptyLog);
  /** The Oracle's questions answered in this briefing, by trial, for the round report. */
  const [oracleLog, setOracleLog] = useState<Partial<Record<TrialId, OracleAttempt[]>>>({});
  const [crossing, setCrossing] = useState<Crossing | null>(null);
  /** The garden for the Lotus-Eaters rescue race: a named one, or a fresh validated one. */
  const [raceGarden, setRaceGarden] = useState<string>("classic");
  /** How the briefing will start the trial: the voyage attempt, practice, or (Lotus) the trained-AI exhibitions. */
  const [briefMode, setBriefMode] = useState<BriefMode>("story");
  /** Where the briefing's back arrow returns to. */
  const [briefFrom, setBriefFrom] = useState<Screen>("trials");
  /**
   * The Odyssey sent this trial as a story encounter (`/?campaign=<token>`, CampaignEncounterAdapter).
   * Its round reports won or lost against the ticket and goes back to the journey; the arcade's own
   * save, medals, unlocks, online record and last-five history are not touched.
   */
  const [campaignTicket, setCampaignTicket] = useState<EncounterTicket | null>(null);
  // The Oracle's Key: a retrieval-augmented question that opens each encounter.
  const [oracleOn, setOracleOn] = useState(readOracleEnabled);
  const [oracle, setOracle] = useState<OracleState>({ status: "idle", trial: null });
  const oracleSoft = useRef(0), oracleRefill = useRef(new Set<TrialId>());
  const [oracleOpen, setOracleOpen] = useState(false);
  /** The gate cinematic that plays when the Oracle's key turns (or its showcase preview). */
  const [gate, setGate] = useState<{ trial: TrialId; preview?: boolean } | null>(null);
  /** Set once WebGL fails: the films then fall back to the 2D crossing, and the gate opens without one. */
  const [cinemaFailed, setCinemaFailed] = useState(false);
  /** How much atmosphere the menus draw over the painted environments (Lite: the still paintings). */
  const [qualityChoice, setQualityChoice] = useState<QualityChoice>(readQualityChoice);
  const quality = useMemo(() => resolveQuality(qualityChoice), [qualityChoice]);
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
  // The Odyssey: a story encounter opens its trial's briefing (in story mode, whatever the arcade's unlocks).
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
  // The open world sends travellers here: Leon to the trials, Kallista to Delphi (`/?screen=trials|oracle`).
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("screen");
    if (wanted !== "oracle" && wanted !== "trials") return;
    window.history.replaceState(null, "", window.location.pathname);
    if (wanted === "oracle") setOracleFrom("title");
    setScreen(wanted);
  }, []);
  /** The trained rival's own description, for the briefing's honest label. */
  const [trainedMeta, setTrainedMeta] = useState<LotusModelMeta | null>(null);
  const [labTab, setLabTab] = useState<LabTab>("live");
  /** What the Oracle of Delphi remembers: this player's rounds, conversations and prophecies, and no one else's. */
  const [delphi] = useState(() => new OracleMemory({ key: memoryKeyFor(online?.storageKey), remote: !!online }));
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
  /** Where leaving the temple returns to, and the moment of darkness on the way in. */
  const [oracleFrom, setOracleFrom] = useState<Screen>("map"), [passage, setPassage] = useState(false);
  const passageTimer = useRef<number | null>(null);
  /** Trials whose key the player has earned since opening their briefing. */
  const [oracleKeys, setOracleKeys] = useState<TrialId[]>([]);
  const oracleKeysRef = useRef(oracleKeys), oracleRequest = useRef<AbortController | null>(null);
  oracleKeysRef.current = oracleKeys;
  // Lab rounds use the selected difficulty's baseline for repeatable comparisons.
  const [lab, setLab] = useState<LabSettings>({ trial: "cyclops", difficulty: "hard", seeded: true, seed: 20250, showPrediction: true, showHistory: true });
  // The AI Lab's record: finished demonstration runs with every decision, and the latency of real model calls. Kept between visits.
  const [labStore, setLabStore] = useState<LabStore>(() => readLabStore());
  useEffect(() => { writeLabStore(labStore); }, [labStore]);
  const labRecorder = useRef<LabRecorder | null>(null);
  const request = useRef<AbortController | null>(null), generation = useRef(0), runKey = useRef(0), audio = useRef<VoyageAudio | null>(null), heading = useRef<HTMLElement>(null);
  const voice = useRef<VoiceBox | null>(null), voicePrefsRef = useRef(voicePrefs), recapToken = useRef(0), opening = useRef<Promise<string> | null>(null);
  voicePrefsRef.current = voicePrefs;
  const trial = trialFor(selected), completed = clearedCount(save);
  const nextTrial = trials.find(t => save.records[t.id].cleared === "pending");
  const rivalOnline = rival.status === "online";
  // The rival's tactic is the game's own choice from the last five attempts: instant, and the same for the same history.
  const tactic = gamePlan(selected, tacticHistory(lastFive.history, selected, save.records[selected].recent));
  // How much harder the trial plays for this player, from the same five rounds (never easier than the chosen difficulty).
  const pressure = pressureFor(selected, prefs.difficulty, lastFive.history[selected]);
  const pressureNote = pressureLine(selected, prefs.difficulty, pressure);
  // The model asks the Oracle's question and voices the commentary, so online a round needs it to start.
  // In no-internet mode with no model on this computer, the trials play without AI instead.
  const modelFree = playsWithoutModel(rival.status, rival.offline);
  const canStart = rivalOnline || modelFree;
  const exhibition = selected === "lotus" && (briefMode === "race" || briefMode === "hunt");
  const briefReady = exhibition || canStart;

  useEffect(() => { const service = new VoyageAudio(); audio.current = service; service.onState(setAudioLive); return () => { service.onState(null); service.dispose(); audio.current = null; request.current?.abort(); }; }, []);
  useEffect(() => { writeMixer(mixer); }, [mixer]);
  useEffect(() => {
    // An older save's last rounds are carried over once; for an account, only after its own memory has been read.
    if (online) void delphi.connect().then(ok => { if (ok) delphi.importSave(online.initialSave); });
    else delphi.importSave(save);
    return () => { delphi.dispose(); if (passageTimer.current) clearTimeout(passageTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delphi]);
  // Browsers only let sound start from a gesture: the first press or key anywhere unlocks it, not just a navigation.
  useEffect(() => {
    if (!prefs.sound) return;
    const wake = () => { void audio.current?.unlock().catch(() => setAudioError("Audio could not start. Every cue is also visible.")); remove(); };
    const remove = () => { window.removeEventListener("pointerdown", wake, true); window.removeEventListener("keydown", wake, true); };
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", wake, true);
    return remove;
  }, [prefs.sound]);
  // The online edition speaks with the recorded voices only: no built-in voice is asked for.
  useEffect(() => {
    if (hosted) { setVoiceStatus("unavailable"); return; }
    const box = new VoiceBox(); voice.current = box; box.onSpeaking(setSpeaking); box.onStatus(setVoiceStatus); box.onLoad(setVoiceLoad);
    // The AI voices play on the game's own audio graph while it is live: mixed, ducked under and limited with everything else.
    box.setOutput(() => audio.current?.voiceOutput() ?? null);
    return () => { box.dispose(); voice.current = null; };
  }, []);
  // "Music & sounds" off silences every sound, the voices included.
  useEffect(() => { voice.current?.setVolume(prefs.sound ? voicePrefs.volume * mixer.master : 0); if (!voicePrefs.voice || !prefs.sound) voice.current?.stop(); try { localStorage.setItem(VOICE_PREFS, JSON.stringify(voicePrefs)); } catch { /* Storage is optional. */ } }, [voicePrefs, mixer.master, prefs.sound]);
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
  // The race and hunt modes exist only on the Lotus-Eaters briefing.
  useEffect(() => { if (selected !== "lotus" && (briefMode === "race" || briefMode === "hunt")) setBriefMode("story"); }, [selected, briefMode]);
  useEffect(() => {
    if (selected !== "lotus" || trainedMeta) return;
    const c = new AbortController();
    fetch(LOTUS_MODEL_META_URL, { signal: c.signal }).then(r => (r.ok ? r.json() : null)).then(m => m && setTrainedMeta(m)).catch(() => {});
    return () => c.abort();
  }, [selected, trainedMeta]);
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
      // Starts a practice round directly, so browser checks of the in-play sound need no model (development only).
      play: (trial: TrialId, practice = true) => { setSelected(trial); setResult(null); setRun({ plan: standardPlan(trial), practice, modelPrepared: false, key: ++runKey.current }); setScreen("play"); },
      // Starts the Rescue Race or the Lotus Hunt directly (its film first), for the browser checks.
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
  // A natural voice ducks the score from inside the engine; the browser's own speech can only tell it that someone is speaking.
  const audioTrial = demo?.id ?? selected;
  useEffect(() => { audio.current?.update({ enabled: prefs.sound, music: prefs.music, effects: prefs.effects, ducked: speaking && voiceStatus !== "neural", quiet: false, mood: screen === "ending" ? "home" : screen === "play" ? audioTrial === "bow" ? "home" : "danger" : "voyage", master: mixer.master, ambience: mixer.ambience, voice: voicePrefs.voice ? voicePrefs.volume : 0, narration: mixer.narrationVolume, ui: mixer.ui }); }, [prefs.sound, prefs.music, prefs.effects, screen, audioTrial, speaking, voiceStatus, mixer, voicePrefs.voice, voicePrefs.volume]);
  useEffect(() => { if (!hosted) void checkModel(); }, []);
  // Starting a model service is noticed without a reload. The online edition has none to wait for.
  useEffect(() => {
    if (hosted || rival.status !== "offline" || screen === "play") return;
    const poll = window.setInterval(() => void checkModel(true), 15000);
    return () => clearInterval(poll);
  }, [rival.status, screen]);
  // A briefing always opens with the rival already studying you. On the way
  // there, the rival starts studying while the ship is still at sea.
  const sailingToBrief = screen === "crossing" && !!crossing && !crossing.preview;
  useEffect(() => { if ((screen === "brief" || sailingToBrief) && rivalOnline && aiState === "idle") void prepare(); }, [screen, sailingToBrief, rivalOnline, aiState, selected, prefs.difficulty]);
  useEffect(() => { setOracleKeys([]); setOracleLog({}); }, [selected]);
  useEffect(() => { if (screen === "map" || screen === "title" || screen === "trials") setOracleKeys([]); }, [screen]);
  // The Oracle starts writing while the ship is still at sea, like the rival's line, so its question is usually ready by the briefing.
  useEffect(() => {
    if ((screen !== "brief" && !sailingToBrief) || !oracleOn || !rivalOnline || oracleKeys.includes(selected) || exhibition) return;
    if (oracle.trial !== selected) consultOracle(selected);
  }, [screen, sailingToBrief, selected, oracleOn, rivalOnline, exhibition]);
  useEffect(() => () => oracleRequest.current?.abort(), []);
  // Asking the Oracle's status starts its passage index building on the server, ahead of the first briefing.
  useEffect(() => { if (oracleOn && rivalOnline) void fetch("/api/oracle", { cache: "no-store" }).catch(() => {}); }, [oracleOn, rivalOnline]);
  // A trial's sprites and painted plate are fetched while the player explores the map or reads the briefing, so its opening film plays on decoded pixels.
  useEffect(() => {
    if (!["map", "brief", "crossing", "trials", "title"].includes(screen)) return;
    const next = trials.find(t => save.records[t.id].cleared === "pending")?.id;
    return preloadWhenIdle(next && next !== selected ? [selected, next] : [selected]);
  }, [screen, selected, save.records]);
  // Each place's music and ambience are directed by useAudioDirector; the encounter's own effects render while its briefing is read.
  useEffect(() => { if (screen === "brief") audio.current?.prepare(encounterSounds[selected]); }, [screen, selected]);
  useEffect(() => { if (screen === "map" || screen === "title" || screen === "result") audio.current?.prepare(["temple-bowl", "vapour"]); }, [screen]);
  // The bard reads the prologue aloud.
  useEffect(() => { if (screen === "intro") speak(prologueSpeech(prologue[intro]), "bard"); return () => voice.current?.stop(); }, [screen, intro]);
  // Lines the game knows ahead of time are fetched while the player reads, so they play at once.
  useEffect(() => { if (voiceStatus === "neural" && voicePrefs.voice && !save.started) prologue.forEach(slide => voice.current?.prime(prologueSpeech(slide), "bard")); }, [voiceStatus, voicePrefs.voice, save.started]);
  useEffect(() => { if (aiState === "ready" && aiTaunt && voicePrefs.voice) voice.current?.prime(aiTaunt, selected); }, [aiState, aiTaunt, selected, voicePrefs.voice]);
  useEffect(() => { if (settings && voicePrefs.voice) voice.current?.prime(TEST_LINE, "bard"); }, [settings, voicePrefs.voice]);
  // GlassDialog manages confirmation focus. The Oracle's key has its own scene.
  useEffect(() => {
    if (!oracleOpen) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOracleOpen(false); }
      if (e.key !== "Tab") return;
      const items = Array.from(document.querySelectorAll<HTMLElement>(".gk button, .gk a[href], .gk summary")).filter(el => !el.hasAttribute("disabled") && el.getClientRects().length > 0);
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", key); return () => { document.removeEventListener("keydown", key); if (screen === "play") document.querySelector<HTMLButtonElement>(".a-round-overlay button")?.focus(); else heading.current?.focus({ preventScroll: true }); };
  }, [oracleOpen]);
  const director = useAudioDirector({
    audio, screen, selected: audioTrial, live: audioLive, voiceOn: voicePrefs.voice, mixer, speaking,
    outcome: screen === "result" && result ? (result.practice ? "practice" : result.won ? "victory" : "defeat") : null,
    // "The Oracle is ready" is not said after the rival's line failed; the briefing is showing why instead.
    rivalOnline, modelFree, rivalChecking: rival.status === "checking", aiReady: aiState === "ready" && !tauntError, oracleLoading: oracle.status === "loading",
    exhibition: !demo && exhibition, planId: tactic.plan.planId, runKey: screen === "play" && !demo ? run?.key ?? null : null,
    recap: recap === "pending" ? "pending" : recap ? "text" : "none", dialog: restart || assistance || oracleOpen,
    // Divine Wrath: the hardest difficulty, in a real round (not a practice, a demo or the lab).
    wrath: prefs.difficulty === "hard" && !demo && !run?.practice && !run?.lab, oracleThinking, achievement,
    tutorial: screen === "play" && (tutorialOn || !!demo), hosted,
  });
  // The round's narrated "How to play": the bard's lines, and whether it is running.
  const tutor = useMemo(() => ({ tell: director.tell, hush: director.hush, preload: director.preloadTutorial }), [director.tell, director.hush, director.preloadTutorial]);
  const speakLive = director.speakLive;
  // A live line waits for a recorded one to finish rather than talking over it.
  const speak = useCallback((text: string, id: VoiceId) => { if (!hosted && voicePrefsRef.current.voice) speakLive(() => voice.current?.say(text, id)); }, [speakLive, hosted]);
  const silence = useCallback(() => voice.current?.stop(), []);
  /** Pythia's lines queue in order and are all heard, unlike commentary. */
  const speakAsPythia = useCallback((text: string, options?: SayOptions) => { if (voicePrefsRef.current.voice) speakLive(() => voice.current?.say(text, "oracle", options)); }, [speakLive]);
  /** A round's telemetry goes to the Oracle's memory, which settles any prophecy it decides. */
  const recordRound = useCallback((draft: AttemptDraft) => { delphi.recordAttempt(draft); lastDraft.current = draft; }, [delphi]);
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
  /** Drops the taunt being written; "idle" lets the next briefing ask again. */
  function cancelAi() { generation.current++; request.current?.abort(); request.current = null; setAiState("idle"); setAiTaunt(""); setTauntError(""); }
  async function checkModel(quiet = false) {
    if (!quiet) setRival(old => ({ ...old, status: "checking", message: "Looking for your AI rival…" }));
    try {
      const r = await fetch("/api/arcade", { signal: AbortSignal.timeout(6000) }); const v = await r.json();
      setRival({ status: v.aiAvailable ? "online" : "offline", message: typeof v.message === "string" ? v.message : "The AI rival could not be checked.", model: typeof v.model === "string" ? v.model : null, commentary: typeof v.commentary === "string" ? v.commentary : null, oracle: typeof v.oracle === "string" ? v.oracle : null, embedder: typeof v.embedder === "string" ? v.embedder : null, reranker: typeof v.reranker === "string" ? v.reranker : null, offline: readOfflineSwitch(v.offline) });
    } catch (error) { setRival(old => ({ status: "offline", message: failureMessage(error, "The model check took too long. Check again in a moment."), model: null, commentary: null, offline: old.offline })); }
  }
  /**
   * No-internet mode ({on}): every AI job on this computer's Ollama. No-AI mode ({ai: false}): no model
   * at all and no internet, every trial straight away (server/lib/offline.ts). The server keeps the choice.
   */
  async function switchOffline(change: { on: boolean } | { ai: boolean }) {
    const message = "ai" in change ? (change.ai ? "Turning the AI back on…" : "Turning the AI off…") : change.on ? "Switching to Ollama on this computer…" : "Switching back to your usual model service…";
    setRival(old => ({ ...old, status: "checking", message }));
    try {
      const r = await fetch("/api/offline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change), signal: AbortSignal.timeout(6000) });
      const v = await r.json().catch(() => ({}));
      if (!r.ok) { setRival(old => ({ ...old, status: "offline", message: typeof v.error === "string" ? v.error : "The mode could not be switched." })); return; }
    } catch (error) { setRival(old => ({ ...old, status: "offline", message: failureMessage(error, "The mode could not be switched. Try again.") })); return; }
    await checkModel(true);
  }
  /**
   * The rival's opening taunt. The game has already chosen its tactic; the
   * model is handed that tactic and writes the line the rival opens with.
   * Without live commentary the rival speaks its own written quote. When the
   * model does not answer, the briefing says why and offers to ask again; the
   * written quote stands in only if the player starts anyway.
   */
  async function prepare() {
    cancelAi(); const controller = new AbortController(), token = generation.current; request.current = controller;
    const id = selected, difficulty = prefs.difficulty, t = trialFor(id), { plan } = gamePlan(id, tacticHistory(lastFive.history, id, save.records[id].recent));
    setAiState("loading");
    let line = "", failed = "";
    if (voicePrefsRef.current.commentary) {
      try { line = await fetchLine({ trialId: id, difficulty, moment: "start", speaker: "rival", facts: { ...openingFacts(t.objective), event: `${t.character} prepares the ${planDescription(id, plan)}`.slice(0, 200) }, recent: [] }, controller.signal); }
      catch (error) { if (error instanceof CommentaryError) failed = error.message; }
    }
    if (token !== generation.current || controller.signal.aborted) return;
    request.current = null;
    setTauntError(failed); setAiTaunt(line || t.quote); setAiState("ready"); audio.current?.cue("reply");
    prefetchOpening(id, difficulty);
  }
  /**
   * The bard's opening line is written while the player reads the briefing. On
   * a local model this also warms the commentary prompt cache, so live lines
   * during play come back in seconds rather than after a cold read.
   */
  function prefetchOpening(id: TrialId, difficulty: Difficulty) {
    opening.current = null;
    if (!voicePrefsRef.current.commentary) return;
    const t = trialFor(id);
    opening.current = requestLine({ trialId: id, difficulty, moment: "start", speaker: "bard", facts: { ...openingFacts(t.objective), event: `Odysseus steps up to face ${t.character}.` }, recent: [] })
      .then(line => { if (line && voicePrefsRef.current.voice) voice.current?.prime(line, "bard"); return line; })
      .catch(() => "");
  }
  function wakeAudio() { if (prefs.sound) void audio.current?.unlock().catch(() => setAudioError("Audio could not start. Every cue is also visible.")); }
  function navigate(next: Screen) { wakeAudio(); cancelAi(); if (screen === "play") audio.current?.setLoops({}); setAssistance(false); setRestart(false); setScreen(next); }
  function openTrial(id: TrialId, from: Screen = screen) { if (!unlocked(save, id)) return; cancelAi(); setSelected(id); setAssistance(false); setResult(null); setBriefFrom(from === "brief" || from === "result" ? "trials" : from); setScreen("brief"); }
  /** Opens a trial's briefing from the chapter views; a first visit starts the voyage on the way. */
  function enterTrial(id: TrialId) {
    wakeAudio();
    if (!save.started) { online?.command({ type: "start" }); setSave({ ...newArcade(), started: true }); }
    cancelAi(); setSelected(id); setAssistance(false); setResult(null); setBriefFrom(screen === "map" ? "map" : "trials"); setScreen("brief");
  }
  /** To Delphi: the scene falls dark, and the temple opens out of it. */
  function enterOracle() {
    if (passage || hosted) return;
    wakeAudio(); cancelAi(); setOracleFrom(screen === "title" || screen === "result" ? screen : "map");
    if (sceneStill) { setScreen("oracle"); return; }
    setPassage(true);
    passageTimer.current = window.setTimeout(() => { setScreen("oracle"); passageTimer.current = window.setTimeout(() => setPassage(false), 120); }, 700);
  }
  function openSettings(tab: SettingsTab = "sound") { setSettingsTab(tab); setSettings(true); }
  /**
   * Asks the Oracle for a question about a trial; any earlier request is dropped.
   * A question written ahead of time is used at once when one is waiting. A
   * live request that runs past 30 s falls back, with a label, to a question
   * shown before; the live one is then kept for next time rather than
   * swapped in under the player.
   */
  function consultOracle(trial: TrialId) {
    oracleRequest.current?.abort();
    if (oracleSoft.current) clearTimeout(oracleSoft.current);
    const ready = takeFresh(trial);
    if (ready) {
      setOracle({ status: "ready", trial, item: ready, origin: "cached" });
      refillOracle(trial);
      return;
    }
    const controller = new AbortController();
    oracleRequest.current = controller;
    let fellBack = false;
    setOracle({ status: "loading", trial, started: Date.now() });
    oracleSoft.current = window.setTimeout(() => {
      const repeat = repeatQuestion(trial);
      if (!repeat || controller.signal.aborted) return;
      fellBack = true;
      setOracle(old => (old.status === "loading" && old.trial === trial ? { status: "ready", trial, item: repeat, origin: "repeat" } : old));
    }, 30_000);
    askOracle(trial, controller.signal).then(item => {
      if (controller.signal.aborted) return;
      if (oracleSoft.current) clearTimeout(oracleSoft.current);
      rememberQuestion(trial, item);
      if (fellBack) { stashQuestion(trial, item); return; }
      markSeen(trial, item);
      setOracle({ status: "ready", trial, item, origin: "live" });
      refillOracle(trial);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (oracleSoft.current) clearTimeout(oracleSoft.current);
      if (fellBack) return;
      // A model that failed outright still leaves the labelled fallback when one exists.
      const repeat = repeatQuestion(trial);
      if (repeat) { setOracle({ status: "ready", trial, item: repeat, origin: "repeat" }); return; }
      setOracle({ status: "error", trial, error: error instanceof Error ? error.message : "The Oracle could not be reached." });
    });
  }
  /** Writes the trial's next question in the background, so a retry or the next visit opens at once. */
  function refillOracle(trial: TrialId) {
    if (oracleRefill.current.has(trial) || freshCount(trial) > 0) return;
    oracleRefill.current.add(trial);
    const controller = new AbortController();
    askOracle(trial, controller.signal)
      .then(item => { rememberQuestion(trial, item); stashQuestion(trial, item); })
      .catch(() => { /* A background refill that fails costs nothing; the next visit asks live. */ })
      .finally(() => oracleRefill.current.delete(trial));
  }
  /** After a wrong answer, the next visit to the Oracle brings a new question. */
  function closeOracle(answeredWrong: boolean) { setOracleOpen(false); if (answeredWrong) consultOracle(selected); }
  /** The Oracle's key turns: Odysseus walks up and unlocks the trial's gate, then the trial begins. */
  function enterGate() {
    if (sceneStill || cinemaFailed) { launch(); return; }
    setOracleOpen(false); wakeAudio(); setGate({ trial: selected });
  }
  function gateOpened() { const done = gate; setGate(null); if (!done?.preview) launch(); }
  /** Showcase: watch the selected trial's gate open, without answering or starting anything. */
  function previewGate() { setSettings(false); wakeAudio(); setGate({ trial: selected, preview: true }); }
  /** Starts an attempt against the rival. Online without a connected model, nothing starts. */
  function launch(practice = false, originalCave = false, reuse?: Pick<Run, "plan" | "taunt" | "tacticReason">) {
    const plan = reuse?.plan ?? tactic.plan;
    if (!canStart) return;
    // A campaign start from the briefing needs the Oracle's key first. Practice, retries and the cave tactics do not,
    // and nor does a round played without AI, since no model is here to ask the question.
    if (rivalOnline && !practice && !originalCave && !reuse && oracleOn && !oracleKeysRef.current.includes(selected)) {
      if (oracle.trial !== selected || oracle.status === "error") consultOracle(selected);
      setOracleOpen(true);
      return;
    }
    setOracleOpen(false);
    const taunt = reuse ? reuse.taunt : aiState === "ready" ? aiTaunt : trial.quote;
    wakeAudio(); cancelAi(); setRecap(null); setRecapError("");
    const openingLine = opening.current ?? undefined; opening.current = null;
    setRun({ plan, practice, modelPrepared: true, withoutModel: !rivalOnline, originalCave, taunt, tacticReason: reuse ? reuse.tacticReason : tactic.reason, adapt: practice || originalCave ? 0 : pressure.adapt, opening: openingLine, key: ++runKey.current }); setScreen("play"); audio.current?.cue("sail");
  }
  /** The briefing's Begin button, for whichever mode is chosen. */
  function begin() {
    if (briefMode === "race" && selected === "lotus") launchRace();
    else if (briefMode === "hunt" && selected === "lotus") launchHunt();
    else launch(briefMode === "practice");
  }
  function requestRecap(round: GameState) {
    const token = ++recapToken.current;
    setRecapError("");
    if (!rivalOnline || !voicePrefsRef.current.commentary) { setRecap(null); return; }
    const speaker: Speaker = round.won ? "bard" : "rival";
    setRecap("pending");
    void fetchLine({ trialId: round.id as TrialId, difficulty: round.difficulty, moment: round.won ? "win" : "loss", speaker, facts: factsFor(round, "", roundHighlights(round)), recent: [] })
      .then(text => { if (token !== recapToken.current) return; setRecap({ speaker, text }); speak(text, speaker === "bard" ? "bard" : round.id as TrialId); })
      .catch(error => { if (token !== recapToken.current) return; setRecap(null); setRecapError(error instanceof CommentaryError ? error.message : SERVER_DOWN); });
  }
  /** Back to the journey from a story encounter: the outcome (or a quit) written against its ticket. */
  function returnToJourney(outcome: "won" | "lost" | "quit", score: number | null) {
    if (!campaignTicket) return;
    browserEncounterAdapter().report(campaignTicket.token, outcome, score);
    window.location.assign(`/odyssey?encounter=${encodeURIComponent(campaignTicket.token)}`);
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
    // How fast the model really answered during play, for the AI Lab. The test service's lines are not a model's.
    const timed = log.lines.filter(l => typeof l.latencyMs === "number");
    if (timed.length && !/mock-ai/.test(rival.commentary ?? "")) setLabStore(old => addLatency(old, "commentary", timed.map(l => ({ at: Date.now(), ms: l.latencyMs as number, ...(rival.commentary ? { model: rival.commentary } : {}) }))));
    // The round's own final frame already sounded the victory or defeat.
    audio.current?.setLoops({});
    requestRecap(round);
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
  function setDifficulty(value: Difficulty) { cancelAi(); setPrefs(old => ({ ...old, difficulty: value })); }
  function newVoyage() { delphi.startVoyage(); director.resetVoyage(); audio.current?.sample("sail-flap"); online?.command({ type: save.started ? "restart" : "start" }); cancelAi(); setSave({ ...newArcade(), started: true }); setSelected("lotus"); setIntro(0); setRestart(false); setScreen("intro"); }
  function confirmRestart(event: MouseEvent<HTMLButtonElement>) {
    confirmTrigger.current = event.currentTarget;
    setRestart(true);
  }
  function continueVoyage() { if (nextTrial) openTrial(nextTrial.id, "title"); else navigate("ending"); }
  /**
   * After an encounter, Odysseus crosses the chart to the next island before
   * its briefing. With reduced motion the briefing opens directly.
   */
  function sailTo(from: TrialId, to: TrialId) {
    cancelAi(); setSelected(to); setAssistance(false); setResult(null); setBriefFrom("map");
    if (sceneStill || from === to) { setScreen("brief"); return; }
    if (voicePrefsRef.current.voice) voice.current?.prime(crossingLines[to], "bard");
    wakeAudio(); setCrossing({ from, to }); setScreen("crossing");
  }
  /** The crossing has ended or was skipped. The rival's preparation carries on into the briefing. */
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
    setSave(updated); cancelAi(); setAssistance(false); setResult(null);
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
  /** Three real commentary requests, timed, for the AI Lab. The test service is not a model, so it records nothing. */
  async function measureModel(): Promise<string | null> {
    if (!rivalOnline) return "Connect a model first.";
    const t = trialFor(lab.trial), samples: { at: number; ms: number; model?: string }[] = [];
    try {
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        await fetchLine({ trialId: lab.trial, difficulty: prefs.difficulty, moment: "start", speaker: "bard", facts: { ...openingFacts(t.objective), event: `Odysseus steps up to face ${t.character}.` }, recent: [] });
        samples.push({ at: Date.now(), ms: Math.round(performance.now() - t0), ...(rival.commentary ? { model: rival.commentary } : {}) });
      }
    } catch (e) { if (!samples.length) return e instanceof CommentaryError ? e.message : SERVER_DOWN; }
    if (/mock-ai/.test(rival.commentary ?? "")) return "Test mode answered, so nothing was recorded.";
    setLabStore(old => addLatency(old, "commentary", samples));
    return samples.length < 3 ? `Measured ${samples.length} of 3 before the model stopped answering.` : null;
  }
  function launchLab(difficulty: Difficulty) {
    if (!canStart) return;
    wakeAudio();
    cancelAi();
    // A seeded comparison holds one layout across the three difficulties, so a
    // presenter can show that only the opponent changed.
    const seed = lab.seeded ? lab.seed : 4200 + ++runKey.current * 19;
    labRecorder.current = new LabRecorder({ id: Date.now(), trial: lab.trial, difficulty, seed });
    setSelected(lab.trial);
    setPrefs(old => ({ ...old, difficulty }));
    setResult(null);
    setRun({ plan: adaptivePlan(lab.trial), practice: false, modelPrepared: false, lab: true, seed, key: ++runKey.current });
    setScreen("play");
    audio.current?.cue("sail");
  }
  /**
   * The Lotus-Eaters rescue race against the trained (PPO) rival. It needs no
   * language model: the guardians on both boards use the game's chosen
   * tactic. A race is an exhibition: it never changes the voyage, medals or records.
   */
  function launchRace() { launchExhibition("race"); }
  /** The Lotus Hunt: the same garden and tactic, but you drive the guardians against the trained Odysseus. */
  function launchHunt() { launchExhibition("hunt"); }
  function launchExhibition(mode: "race" | "hunt") {
    wakeAudio();
    const layout = raceGarden === "fresh" ? freshLayout() : RACE_LAYOUTS.find(l => l.id === raceGarden) ?? RACE_LAYOUTS[0];
    const plan = selected === "lotus" ? tactic.plan : standardPlan("lotus");
    setRun({ plan, practice: true, modelPrepared: false, key: ++runKey.current, ...(mode === "race" ? { race: { layout } } : { hunt: { layout } }) });
    setScreen("play");
  }
  function leaveRace() { audio.current?.setLoops({}); setScreen("brief"); }
  function launchDemo(id: TrialId) {
    wakeAudio();
    cancelAi();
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
      if (settings || restart || assistance || oracleOpen || gate || (e.target as HTMLElement).closest("input,select,textarea,summary,[role=dialog]")) return;
      if (screen === "brief" && e.key === "Enter" && briefReady && !(e.target as HTMLElement).closest("button,a")) { e.preventDefault(); begin(); }
      else if (screen === "title" && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        const items = [...document.querySelectorAll<HTMLButtonElement>(".cn-menu-nav button:not(:disabled)")];
        const index = items.indexOf(document.activeElement as HTMLButtonElement), back = e.key === "ArrowUp";
        const next = index < 0 ? back || e.key === "End" ? items.length - 1 : 0 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (index + (back ? -1 : 1) + items.length) % items.length;
        e.preventDefault(); items[next]?.focus();
      } else if (e.key === "Escape" && screen !== "play" && screen !== "title" && screen !== "crossing") navigate(screen === "brief" ? briefFrom : screen === "lab" || screen === "howto" || screen === "credits" || screen === "intro" ? "title" : screen === "result" ? "map" : screen === "oracle" ? oracleFrom : "title");
    }
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [screen, settings, restart, assistance, oracleOpen, gate, canStart, save, selected, aiState, aiTaunt, rivalOnline, briefMode, briefReady, briefFrom, raceGarden, oracleFrom]);
  const blocked = settings || restart || assistance || oracleOpen || !!gate;

  /* ------------------------------------------------------------ the Oracle sigil */
  const thinking = oracle.status === "loading" || aiState === "loading" || recap === "pending";
  const sigilState: SigilState = rival.status === "checking" ? "thinking" : !rivalOnline ? "offline" : thinking ? "thinking" : "online";
  const sigilLabel = rival.status === "checking" ? "Seeking the Oracle" : modelFree ? "Playing without AI" : !rivalOnline ? "Oracle unavailable" : oracle.status === "loading" ? "The Oracle is writing" : aiState === "loading" ? `${trial.character} chooses words` : recap === "pending" ? "The bard is writing" : "Oracle connected";
  const sigilDetail = !rivalOnline ? (rival.status === "checking" ? "One moment" : modelFree ? rival.offline?.ai === false ? "No AI, no internet" : "No-internet mode · no model on this computer" : "Connect a model in Settings") : rival.commentary ?? rival.model ?? undefined;
  const cornerSigil = <OracleSigil state={sigilState} label={sigilLabel} detail={sigilDetail} compact onClick={() => openSettings("ai")} />;
  const corner = <CornerIcons sound={prefs.sound} onSound={() => void toggleSound()} onLab={() => navigate("lab")} account={account ? { name: account.name ?? null, label: account.label, open: account.open } : undefined} onSettings={() => openSettings("sound")} sigil={hosted ? null : cornerSigil} />;
  // The online edition's trials need no model, so only the trained Lotus rival has a status to show.
  const oracleEntry = hosted ? undefined : enterOracle;
  const briefStatus = hosted && !exhibition ? null : exhibition
    ? <OracleSigil state="trained" label="Trained rival ready" detail={trainedMeta ? `${trainedMeta.label} · runs in your browser` : "PPO policy · runs in your browser"} />
    : <OracleSigil state={sigilState} label={!rivalOnline ? sigilLabel : thinking ? sigilLabel : "AI ready"} detail={!rivalOnline ? sigilDetail : `${planLabel(selected, tactic.plan)} · ${rival.commentary ?? rival.model ?? "model connected"}`} onClick={() => openSettings("ai")} />;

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
    onContinue={continueVoyage} onNewVoyage={save.started ? confirmRestart : newVoyage} onMap={() => navigate("map")} onOracle={oracleEntry} onHowTo={() => navigate("howto")} journeys={!arcadeOnly} onOpenWorld={arcadeOnly ? undefined : () => window.location.assign("/open-world")} />;
  else if (screen === "intro") view = <Prologue slide={intro} still={sceneStill} corner={corner} headingRef={heading} onNext={() => (intro === 0 ? setIntro(1) : openTrial("lotus", "title"))} onSkip={() => navigate("map")} onMenu={() => navigate("title")} />;
  else if (screen === "trials") view = <TrialCarousel save={save} selected={selected} difficulty={prefs.difficulty} still={sceneStill} corner={corner} headingRef={heading} onSelect={setSelected} onEnter={enterTrial} onDifficulty={setDifficulty} onMap={() => navigate("map")} onMenu={() => navigate("title")} />;
  else if (screen === "map") view = <VoyageMap save={save} selected={selected} quality={quality} still={sceneStill} corner={corner} headingRef={heading} onSelect={setSelected} onEnter={enterTrial} onTrials={() => navigate("trials")} onMenu={() => navigate("title")} onOracle={oracleEntry} awaiting={delphi.snapshot().prophecies.filter(x => verdictFor(x, delphi.snapshot().attempts, delphi.snapshot().verdicts).status === "awaiting").length} />;
  else if (screen === "brief") view = <Briefing id={selected} save={save} difficulty={prefs.difficulty} mode={selected === "lotus" ? briefMode : briefMode === "practice" ? "practice" : "story"} still={sceneStill} corner={corner} status={briefStatus} headingRef={heading}
    ready={briefReady} holdLabel={rival.status === "checking" ? "Seeking the Oracle" : "Connect the Oracle"} oracleFirst={rivalOnline && oracleOn && !oracleKeys.includes(selected)} garden={raceGarden}
    taunt={aiState === "ready" && aiTaunt && !tauntError ? { speaker: trial.character, text: aiTaunt } : null}
    tauntError={aiState === "ready" ? tauntError : ""} onRetryTaunt={() => void prepare()}
    rival={{ character: trial.character, tactic: planLabel(selected, tactic.plan), reason: pressureNote ? `${tactic.reason} ${pressureNote}` : tactic.reason, effect: PLAN_EFFECTS[selected]?.[tactic.plan.planId] ?? trial.adaptive, models: hosted ? null : { commentary: rival.commentary, oracle: rival.oracle ?? rival.model } }}
    trainedMeta={trainedMeta ? { label: trainedMeta.label, steps: trainedMeta.steps } : null}
    onMode={setBriefMode} onGarden={setRaceGarden} onDifficulty={setDifficulty} onBegin={begin} onBlocked={() => (rival.status === "checking" ? void checkModel() : openSettings("ai"))}
    onBack={() => navigate(briefFrom)} onHear={() => aiTaunt && speak(aiTaunt, selected)} />;
  else if (screen === "result" && result) {
    const medal = result.practice || !result.won ? null : medalFor(gameSummary(result));
    const finale = completed === trials.length || !nextTrial;
    view = <ResultScreen id={selected} state={result} medal={medal} still={sceneStill} corner={corner} headingRef={heading}
      next={nextTrial ? { title: TRIAL_COPY[nextTrial.id].short } : null} finale={finale} canRetry={canStart && !!run} retryNote={!canStart ? "Connect a model first" : undefined}
      best={save.records[selected].bests[result.difficulty]?.score ?? null}
      recap={recap === "pending" ? "pending" : recap ? { speaker: recap.speaker === "bard" ? voices.bard.name : trial.character, text: recap.text } : null}
      recapError={recapError} onRetryRecap={() => requestRecap(result)}
      narration={mixer.subtitles && <NarrationCaption caption={director.caption} />}
      scoreLabel={selected === "bow" ? "Axes" : selected === "circe" ? "Brew points" : "Score"} rivalScore={selected === "bow" || selected === "circe" ? `${result.rivalScore}` : undefined}
      details={<div className="cn-details-stack"><ResultFrieze state={result} /><PerformanceSeals state={result} /><RoundReport state={result} log={roundLog} recap={recap} bardName={voices.bard.name} rivalName={trial.character} tactic={run && !run.lab ? { label: planLabel(selected, run.plan), reason: run.tacticReason ?? "" } : null} oracle={oracleLog[selected] ?? []} oracleOn={oracleOn} withoutModel={!!run?.withoutModel} hosted={hosted} models={{ commentary: rival.commentary, oracle: rival.oracle ?? rival.model }} onSpeak={(text, speaker) => speak(text, speaker === "bard" ? "bard" : selected)} /></div>}
      onContinue={() => (finale ? navigate("ending") : sailTo(selected, nextTrial!.id))}
      onRetry={() => (save.started ? run && launch(result.practice, run.originalCave, run) : newVoyage())}
      onBrief={() => navigate("brief")} onMap={() => navigate("map")} onMenu={() => navigate("title")} onOracle={oracleEntry}
      onAssist={!result.practice && !result.won ? event => { confirmTrigger.current = event.currentTarget; setAssistance(true); } : undefined}
      onHear={() => recap && recap !== "pending" && speak(recap.text, recap.speaker === "bard" ? "bard" : selected)} />;
  }
  else if (screen === "oracle" && !hosted) view = <OracleOfDelphi save={save} memory={delphi} player={{ name: account?.name ?? null, signedIn: !!online }} quality={quality} still={sceneStill}
    model={{ status: rival.status, message: rival.message, name: rival.model }} voiceOn={voicePrefs.voice} speaking={speaking} subtitles={mixer.subtitles} corner={corner} headingRef={heading}
    onSpeak={speakAsPythia} onSilence={silence} onVoice={on => setVoicePrefs(old => ({ ...old, voice: on }))} onSubtitles={on => setMixer(old => ({ ...old, subtitles: on }))}
    onSound={cues => audio.current?.play(cues)} onStage={stage => setOracleThinking(stage !== null)} onMusic={moment => moment === "prophecy" ? audio.current?.stinger("prophecy") : audio.current?.uiSound("oracle")}
    onLeave={() => navigate(oracleFrom === "result" && !result ? "map" : oracleFrom)} onMenu={() => navigate("title")} onCheck={() => void checkModel()} onSettings={() => openSettings("ai")} />;
  else if (screen === "ending") view = <Ending save={save} corner={corner} headingRef={heading} onMap={() => navigate("map")} onNewVoyage={confirmRestart} onMenu={() => navigate("title")} />;
  else if (screen === "howto") view = <HowToPlay corner={corner} headingRef={heading} onDemo={launchDemo} onMenu={() => navigate("title")} />;
  else if (screen === "credits") view = <Credits hosted={hosted} corner={corner} headingRef={heading} onMenu={() => navigate("title")} />;
  else if (screen === "lab") view = <AILab tab={labTab} onTab={setLabTab} settings={lab} onSettings={setLab} store={labStore} memory={delphi} attempts={attempts} difficulty={prefs.difficulty} model={rival} modelFree={modelFree} hosted={hosted}
    locked={canStart ? undefined : rival.status === "checking" ? "Looking for the AI model…" : "Connect a model in Settings to run a demo."} onLaunch={launchLab}
    onClear={id => setLabStore(old => clearLabRuns(old, id))} onMeasure={measureModel} corner={corner} headingRef={heading} onBack={() => navigate("title")} />;

  return <div className={"a-app od-app fs-app cn-app" + (sceneStill ? " a-still" : "") + (prefs.contrast ? " od-contrast" : "")} data-screen={screen} data-skin="cinema" data-motion={sceneStill ? "reduced" : "full"} data-quality={quality} style={{ "--cn-accent": accent, "--cn-fx": String(prefs.visuals) } as CSSProperties} onPointerOver={director.onPointerOver} onClickCapture={director.onClickCapture}>
    {campaignTicket && screen !== "play" && <div className="cn-campaign-banner" role="status">
      <span>Story encounter · The Odyssey</span>
      <GlassButton size="sm" variant="smoked" onClick={() => returnToJourney("quit", null)}>Return to the journey</GlassButton>
    </div>}
    <MotionConfig reducedMotion={sceneStill ? "always" : "never"}>
      {world && <CinemaBackdrop world={world} quality={quality} still={sceneStill} paused={!!gate} />}
      {world && <div className="cn-grade" aria-hidden="true" />}
      {view && <div className="cn-view" key={screen} inert={blocked}>{view}</div>}
      {screen === "crossing" && crossing && !cinemaFailed ? <MythicCinema
        kind="journey"
        key={`3d:${crossing.from}>${crossing.to}`}
        from={crossing.from} to={crossing.to} preview={crossing.preview}
        rival={modelFree ? "ready" : !rivalOnline ? "waiting" : aiState === "ready" ? "ready" : "studying"}
        headingRef={heading}
        onSound={(name, gain, pan) => audio.current?.play([{ sound: name, gain, pan }])}
        onSpeak={text => speak(text, "bard")}
        onSilence={silence}
        onDone={landed}
        onFail={() => setCinemaFailed(true)}
      /> : screen === "crossing" && crossing ? <VoyageCrossing
        key={`${crossing.from}>${crossing.to}`}
        save={save} from={crossing.from} to={crossing.to} preview={crossing.preview}
        rival={modelFree ? "ready" : !rivalOnline ? "waiting" : aiState === "ready" ? "ready" : "studying"}
        headingRef={heading}
        onSound={(name, gain, pan) => audio.current?.play([{ sound: name, gain, pan }])}
        onSpeak={text => speak(text, "bard")}
        onSilence={silence}
        onDone={landed}
      /> : null}
      {screen === "play" && demo && <ArcadeRound key={demo.key} id={demo.id} difficulty="easy" plan={standardPlan(demo.id)}
        practice seed={4200} still={sceneStill} shake={prefs.shake && !sceneStill ? 1 : 0} effects={sceneStill ? 0 : prefs.visuals} quality={quality}
        demo={{ onReplay: () => launchDemo(demo.id) }} onLeave={leaveDemo} onAudio={frame => audio.current?.frame(frame)} />}
      {screen === "play" && !demo && run?.race && <LotusRaceRound key={run.key} difficulty={prefs.difficulty} plan={run.plan} layout={run.race.layout} onLeave={leaveRace} onSettings={() => openSettings("controls")} onTrace={recordRound} onAudio={frame => { audio.current?.frame(frame); director.onFrame(frame); }} tutor={tutor} subtitles={mixer.subtitles} still={sceneStill} onTutorial={setTutorialOn} />}
      {screen === "play" && !demo && run?.hunt && <LotusHuntRound key={run.key} difficulty={prefs.difficulty} plan={run.plan} layout={run.hunt.layout} onLeave={leaveRace} onSettings={() => openSettings("controls")} onTrace={recordRound} onAudio={frame => { audio.current?.frame(frame); director.onFrame(frame); }} tutor={tutor} subtitles={mixer.subtitles} still={sceneStill} onTutorial={setTutorialOn} />}
      {screen === "play" && !demo && run && !run.race && !run.hunt && <ArcadeRound key={run.key} id={selected} difficulty={prefs.difficulty} plan={run.plan} practice={run.practice} adapt={run.adapt ?? 0} seed={run.seed ?? 4200 + run.key * 19 + save.records[selected].attempts} still={sceneStill} shake={prefs.shake && !sceneStill ? 1 : 0} effects={sceneStill ? 0 : prefs.visuals} quality={quality} originalCave={run.originalCave} modelPrepared={run.modelPrepared} taunt={run.taunt} opening={run.opening} commentary={rivalOnline && voicePrefs.commentary} onSpeak={speak} onSilence={silence} onSettings={() => openSettings("controls")} onAudio={frame => { audio.current?.frame(frame); director.onFrame(frame); }} onFinish={finish} onTrace={recordRound} onLeave={() => navigate(run.lab ? "lab" : "brief")} onLabFrame={run.lab ? onLabFrame : undefined} tutor={tutor} subtitles={mixer.subtitles} onTutorial={setTutorialOn} labOverlay={run.lab ? { showPrediction: lab.showPrediction, showHistory: lab.showHistory } : undefined} />}
      {passage && <div className="dl-passage" aria-hidden="true" />}
      {mixer.subtitles && screen !== "result" && <NarrationCaption caption={director.caption} />}
      {(storageError || audioError) && <div className="a-notice cn-notice" role="status">{storageError || audioError}</div>}
      <SettingsPanel hosted={hosted} openWorld={!arcadeOnly} open={settings} initialTab={settingsTab} controlProfile={run?.hunt ? "lotus-hunt" : run?.race ? "lotus-race" : run?.originalCave ? "blind-cave" : demo?.id ?? selected} onClose={() => setSettings(false)} prefs={prefs} setPrefs={setPrefs} onToggleSound={() => void toggleSound()}
        mixer={mixer} setMixer={setMixer}
        voicePrefs={voicePrefs} setVoicePrefs={setVoicePrefs} voiceStatus={voiceStatus} voiceLoad={voiceLoad} onTestVoice={() => speak(TEST_LINE, "bard")}
        rival={rival} onCheck={() => void checkModel()} onOffline={on => void switchOffline({ on })} onAi={ai => void switchOffline({ ai })} oracleOn={oracleOn} onOracle={() => setOracleOn(v => { writeOracleEnabled(!v); return !v; })}
        quality={qualityChoice} resolved={quality} onQuality={chooseQuality} systemStill={systemStill} solidGlass={solidGlass} systemSolid={systemSolid} onSolidGlass={chooseTransparency} onCredits={() => { setSettings(false); navigate("credits"); }}
        showcase={screen !== "play" ? <span className="gs-showcase" title={sceneStill ? "Turn off Reduced motion to watch." : undefined}><GlassButton disabled={sceneStill} onClick={previewCrossing}>Crossing</GlassButton><GlassButton disabled={sceneStill || cinemaFailed} onClick={previewGate}>Gate</GlassButton></span> : null} />
      {gate && <MythicCinema kind="unlock" key={`gate:${gate.trial}`} to={gate.trial} preview={gate.preview}
        onSound={(name, gain, pan) => audio.current?.play([{ sound: name, gain, pan }])}
        onDone={gateOpened}
        onFail={() => { setCinemaFailed(true); gateOpened(); }} />}
      {oracleOpen && <OracleKey trialTitle={trial.title} trialId={selected} state={oracle} onAnswer={(item, picked) => { if (!item.mock && oracle.status === "ready" && oracle.origin === "live") setLabStore(old => addLatency(old, "oracle", [{ at: Date.now(), ms: item.generation.ms, model: item.generation.model }])); setOracleLog(log => ({ ...log, [item.trialId]: [...(log[item.trialId] ?? []), {
        trial: item.trialId, question: item.question, picked: item.options[picked], answer: item.options[item.answer], correct: picked === item.answer,
        evidence: item.evidence, ref: item.source.kind === "odyssey" ? `Homer, Odyssey, ${item.source.ref}` : item.source.kind === "reference" ? `${item.source.work}${item.source.section && item.source.section !== "Introduction" ? `, ${item.source.section}` : ""}` : item.source.ref,
        model: item.generation.model, ms: item.generation.ms, retrieval: `${item.retrieval.mode === "hybrid" ? `${item.retrieval.embedder} meaning search with BM25 keywords` : "BM25 keyword search"}${item.retrieval.reranker ? `, reranked by ${item.retrieval.reranker}` : ""}`, mock: !!item.mock,
      }].slice(-3) })); }} onSolved={() => { setOracleKeys(keys => keys.includes(selected) ? keys : [...keys, selected]); }} onEnter={enterGate} onAgain={() => consultOracle(selected)} onClose={closeOracle} />}
      <GlassDialog open={restart} onClose={() => setRestart(false)} title="Begin a new voyage?" width={460} className="gl-confirm" initialFocus=".gl-confirm-keep" returnFocus={confirmTrigger}
        description="This clears your voyage, best scores and medals."
        footer={<><GlassButton className="gl-confirm-keep" onClick={() => setRestart(false)}>Keep this voyage</GlassButton><GlassButton variant="primary" onClick={newVoyage}>New voyage</GlassButton></>} />
      <GlassDialog open={assistance} onClose={() => setAssistance(false)} title="A little help from Athena." width={480} className="gl-confirm" initialFocus=".gl-confirm-keep" returnFocus={confirmTrigger}
        description={<>Your voyage marks this trial <strong>Assisted</strong>, with no medal or score. <span className="gl-confirm-note">You can replay it later.</span></>}
        footer={<><GlassButton className="gl-confirm-keep" onClick={() => setAssistance(false)}>Keep trying</GlassButton><GlassButton variant="primary" onClick={useAssistance}>Accept Athena’s help</GlassButton></>} />
    </MotionConfig>
  </div>;
}
