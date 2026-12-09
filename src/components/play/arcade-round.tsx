"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, LogOut, Play, RotateCcw, Settings as SettingsIcon } from "lucide-react";
import { difficultyNames, planLabel, planNames, trialFor, trials, type Difficulty, type OpponentPlan, type TrialId } from "../../lib/arcade/arcade";
import { statusLabel } from "../../lib/encounters/mythic";
import { createGame, gameAction, tickGame, isAdventure, isBow, isCave, isSong, pendingMenu, roundStage, type GameAction, type GameState, isStrait } from "../../lib/arcade/arcade-runtime";
import { PROGRESSION, type Stage } from "../../lib/encounters/progression";
import { HOW_TO } from "../../lib/arcade/how-to";
import { demoDone, demoStep, demoWant, newDemoMemory, type DemoMemory } from "../../lib/arcade/demo-bots";
import { TutorialFilm, shotStyle, type Press, type Tutor } from "./tutorial-film";
import { TUTORIAL, keyLabel, shotFor } from "../../lib/arcade/tutorial";
import { DecisionDirector, type ChoiceAction } from "../../lib/arcade/decisions";
import { AthenaCounsel } from "./athena-counsel";
import { adventureStatus } from "../../lib/encounters/odyssey-games";
import { caveStatus } from "../../lib/encounters/cave-runner";
import { audioFrame, type AudioFrame, type Cue } from "../../lib/audio/cues";
import { CommentaryDirector, detectMoment, moment, type CommentaryLine } from "../../lib/arcade/commentary";
import type { VoiceId } from "../../lib/arcade/rivals";
import { AdventureGame } from "./adventure-game";
import { MythicGame } from "./mythic-games";
import { SirensScene } from "./scenes/sirens-scene";
import { StraitScene } from "./scenes/strait-scene";
import { RaftScene } from "./scenes/raft-scene";
import { WindScene } from "./scenes/wind-scene";
import { LotusScene } from "./scenes/lotus-scene";
import { CirceScene } from "./scenes/circe-scene";
import type { PotionState, StraitState } from "../../lib/encounters/mythic";
import type { SceneQuality } from "../../lib/render/scene-kit";
import { CaveGame } from "./cave-game";
import { HallGame } from "./hall-game";
import { SIGHT_PER_PX } from "../../lib/render/hall-view";
import { GameStage } from "./game-stage";
import { DEMO_DURATION_MS, DemoGuide, demoControl } from "./demo-guide";
import { ArcadeHUD } from "./arcade-hud";
import { AIInspector, nextMode, type InspectorMode } from "../ai/ai-inspector";
import { InsightsDrawer } from "../ai/insights-drawer";
import { TrialCinematic } from "./trial-cinematic";
import { useTrialAssets } from "../../lib/assets/preload";
import { PLAN_EFFECTS, bowFeed, caveFeed, planFeed, planRuntime, songFeed, straitFeed } from "../../lib/ai/feeds";
import { CommentarySubtitle, EncounterCodex } from "./encounter-codex";
import { emptyLog, logEvent, logLine, type RoundLog } from "../../lib/arcade/report";
import { TrialRecorder, type AttemptDraft } from "../../lib/delphi/telemetry";
import { GlassLayers, MENU_GLASS } from "../glass/liquid";


const statusOf = (s: GameState) => (isCave(s) ? caveStatus(s) : isAdventure(s) ? adventureStatus(s) : statusLabel(s));

type Props = {
  id: TrialId;
  difficulty: Difficulty;
  plan: OpponentPlan;
  practice: boolean;
  seed: number;
  /** Adaptive pressure from the player's last five rounds of this trial, 0-1 (arcade/adaptive.ts). */
  adapt?: number;
  still: boolean;
  /** 0 disables screen shake, 1 is full. */
  shake?: number;
  /** 0 disables decorative particles, 1 is full. */
  effects?: number;
  /** The device's graphics tier: caps pixel ratio and particle budgets. */
  quality?: SceneQuality;
  modelPrepared?: boolean;
  originalCave?: boolean;
  demo?: { onReplay: () => void };
  /**
   * Forces the world-space prediction and history overlays on, regardless of
   * the player's own inspector mode choice — the AI Lab's presenter toggles.
   */
  labOverlay?: { showPrediction: boolean; showHistory: boolean };
  onSettings?: () => void;
  /** The finished round, with what happened in it and what was said, for the results screen. */
  onFinish?: (round: GameState, log: RoundLog) => void;
  onLeave: () => void;
  /** What was measured in the round, finished or left, for the Oracle of Delphi. Not called for the demonstration. */
  onTrace?: (draft: AttemptDraft) => void;
  /** What the round sounds like: cues, continuous loops and the scene, from the engine's own state. */
  onAudio?: (frame: AudioFrame) => void;
  /** The rival's opening line from the model, spoken over the title card. */
  taunt?: string;
  /** The bard's opening line, written while the player read the briefing. */
  opening?: Promise<string>;
  /** Live model commentary during play. */
  commentary?: boolean;
  /** A connected model makes the rival's in-game decisions from the game's checked menus. */
  decisions?: boolean;
  onSpeak?: (text: string, voice: VoiceId) => void;
  onSilence?: () => void;
  /** The AI Lab's recorder: shown every engine step of a lab run. */
  onLabFrame?: (s: GameState) => void;
  /** The bard's voice for the narrated "How to play". Without it the film is read from its subtitles. */
  tutor?: Tutor;
  /** The player's subtitle setting. */
  subtitles?: boolean;
  /** Told when the narrated "How to play" starts and ends, so the rival's lines wait for it. */
  onTutorial?: (on: boolean) => void;
};

export function ArcadeRound({
  id,
  difficulty,
  plan,
  practice,
  seed,
  adapt = 0,
  still,
  shake = 1,
  effects = 1,
  quality = "cinematic",
  modelPrepared,
  originalCave,
  demo,
  labOverlay,
  onSettings,
  onFinish,
  onLeave,
  onTrace,
  onAudio,
  taunt,
  opening: openingLine,
  commentary = false,
  decisions = false,
  onSpeak,
  onSilence,
  onLabFrame,
  tutor,
  subtitles = true,
  onTutorial,
}: Props) {
  const [round, setRound] = useState(() => createGame(id, difficulty, plan, practice, seed, originalCave, decisions, { adapt }));
  const current = useRef(round), finished = useRef(false), held = useRef(new Set<string>());
  /** Lotus: with two directions held, the axis the next step takes (they alternate, so Odysseus walks the diagonal). */
  const diagonalX = useRef(true);
  /** Footfalls the scene's characters sounded since the last commit: they go out with its audio frame. */
  const footfalls = useRef<Cue[]>([]);
  /** Set by the first footfall: from then on the characters' feet, not a clock, sound the steps. */
  const stepsDriven = useRef(false);
  const lastHelm = useRef<-1 | 1>(-1);
  // Development only: browser checks read the live round (the wardens' catches, the Cyclops' lock).
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as { __round?: unknown };
    w.__round = { state: () => current.current };
    return () => { delete w.__round; };
  }, []);
  // Voyage rounds open with the narrated film. Gallery demos and Lab runs go straight to the encounter.
  const filmed = !demo && !labOverlay && !originalCave && !!HOW_TO[id] && !!TUTORIAL[id];
  const [phase, setPhase] = useState<"howto" | "countdown" | "active" | "paused" | "demo-complete">(() => (filmed ? "howto" : "countdown"));
  const practiced = useRef(new Set<string>());
  const [count, setCount] = useState(3);
  const countdown = useRef(demo ? 0 : 3000);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [inspector, setInspector] = useState<InspectorMode>("immersive");
  // The opening countdown doubles as the encounter's title card; a resume
  // countdown after a pause is just a countdown.
  const [opening, setOpening] = useState(true);
  const openingRef = useRef(true);
  openingRef.current = opening;
  /** A won Lotus-Eaters round plays its golden reveal before the results. */
  const finishTimer = useRef(0);
  useEffect(() => () => clearTimeout(finishTimer.current), []);
  const [log, setLog] = useState<CommentaryLine[]>([]);
  const arena = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onFinish, onAudio, onSpeak, onSilence, onTrace }), shownCount = useRef(0);
  callbacks.current = { onFinish, onAudio, onSpeak, onSilence, onTrace };
  const labFrame = useRef(onLabFrame);
  labFrame.current = onLabFrame;
  // The demonstration behind "How to play": the real engine, played by a steady hand, heard but never recorded.
  const demoRun = useRef<{ state: GameState; mem: DemoMemory; since: number; hold: number } | null>(null);
  const [demoView, setDemoView] = useState<GameState | null>(null);
  const [demoPress, setDemoPress] = useState<Press | null>(null);
  const [tried, setTried] = useState<{ label: string; at: number } | null>(null);
  const howtoFromPause = useRef(false);
  // The film's line, which places its camera on the demonstration, and its skip (the bars close to black first).
  const [filmBeat, setFilmBeat] = useState(-1);
  const filmSkip = useRef<(() => void) | null>(null);
  // A demonstrated move slows the game for a moment while the camera moves in.
  const slowAt = useRef(-1e9);
  const [focusAt, setFocusAt] = useState(0);
  function emphasize() {
    const at = performance.now();
    slowAt.current = at;
    setFocusAt(at);
    window.setTimeout(() => setFocusAt(f => (f === at ? 0 : f)), 1200);
  }
  // The director holds the rival's lines while the bard teaches.
  const tutorialCallback = useRef(onTutorial);
  tutorialCallback.current = onTutorial;
  // The control the bard is describing: the demonstration shows it soon, waiting first for a natural chance.
  const wanted = useRef<string | null>(null);
  function wantLine(control: string | null) {
    wanted.current = control;
    if (demoRun.current) demoWant(demoRun.current.mem, control);
  }
  function newDemo() {
    let state = createGame(id, difficulty, plan, false, 9000 + Math.floor(Math.random() * 1000), originalCave, false);
    const mem = newDemoMemory();
    if (wanted.current) demoWant(mem, wanted.current);
    // The cave's first hazard is five seconds down the tunnel: start the demonstration closer to it.
    for (let t = 0; t < (id === "cyclops" ? 3200 : 0); t += 32) state = demoStep(state, mem, 32).state;
    demoRun.current = { state, mem, since: 0, hold: 0 };
    setDemoView(state);
  }
  // A new stage of the trial's climb is announced across the stage for a few seconds, like a new wave.
  const [stageBanner, setStageBanner] = useState<{ stage: Stage; key: number } | null>(null);
  const seenStage = useRef<Stage>(1);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => { tutorialCallback.current?.(phase === "howto"); }, [phase]);
  useEffect(() => () => tutorialCallback.current?.(false), []);
  const director = useRef<CommentaryDirector | null>(null);
  const decider = useRef<DecisionDirector | null>(null);
  const spoken = useRef(-100);
  // The round's story for the results screen: every event, and every line said about one.
  const report = useRef<RoundLog>(emptyLog());
  const say = (line: CommentaryLine) => {
    report.current = logLine(report.current, line);
    setLog(old => [...old, line].slice(-8));
  };

  // The opening film waits for real readiness: the trial's images, and the
  // scene's first drawn frame for the trials that build one.
  const assets = useTrialAssets(id);
  const [sceneReady, setSceneReady] = useState(() => !(id === "cyclops" && !originalCave) && !["sirens", "scylla", "aeolus", "calypso", "lotus", "circe"].includes(id));
  const ready = assets.ready && sceneReady;
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const heldSince = useRef(0);
  const markReady = useRef(() => setSceneReady(true)).current;
  function skipFilm() {
    if (readyRef.current && countdown.current > 900) countdown.current = 900;
  }
  const perspective = isCave(round) || isBow(round);
  // The painted 2D scenes fill the frame like the 3D ones; their details live in the AI drawer.
  const scene = isSong(round) || round.id === "scylla" || round.id === "aeolus" || round.id === "calypso" || round.id === "lotus" || round.id === "circe";
  const immersive = perspective || scene;
  const trial = originalCave
    ? {
        ...trialFor(id),
        title: "Cyclops’ Cave: Original Tactics",
        kind: "Grid stealth",
        controls:
          "Arrows / WASD or tap an adjacent tile. Sneak one tile, dash two, or hide beneath a sheep with Space. Evade each marked smash before it lands.",
      }
    : trialFor(id);
  const strategy = originalCave ? planNames[plan.planId] : planLabel(id, plan);
  // The Oracle's telemetry watches every step from outside; the demonstration is not the player's play.
  const recorder = useRef<TrialRecorder | null>(null);
  const record = (s: GameState) => (demo ? null : new TrialRecorder(s, { mode: labOverlay ? "lab" : practice ? "practice" : "voyage", tactic: strategy }));
  if (recorder.current === null && !demo) recorder.current = record(round);
  function trace(outcome: "won" | "lost" | "abandoned") {
    const draft = recorder.current?.finish(current.current, outcome, report.current.events);
    if (draft) callbacks.current.onTrace?.(draft);
  }
  const chapter = trials.findIndex(t => t.id === id) + 1;
  const planned = useMemo(() => planRuntime(id, trial.character, plan.planId, strategy), [id, plan.planId, strategy, trial.character]);

  // The rival's reasoning (the AI Insights drawer, its HUD button, F3, the
  // intent line and the cave's forecast marks) belongs to the AI Lab. A lab
  // run opens straight into the expanded panel; every other round is played
  // with the AI out of sight.
  const labRun = !!labOverlay;
  useEffect(() => setInspector(labRun ? "lab" : "immersive"), [labRun]);
  function chooseInspector(mode: InspectorMode) {
    if (labRun) setInspector(mode);
  }

  useEffect(() => {
    if (!commentary) return;
    const d = new CommentaryDirector({
      trialId: id,
      difficulty,
      onLine: line => {
        say(line);
        callbacks.current.onSpeak?.(line.text, line.speaker === "bard" ? "bard" : id);
      },
    });
    director.current = d;
    return () => {
      d.dispose();
      director.current = null;
    };
  }, [commentary, id, difficulty]);

  // In-game decisions: each time an engine opens a menu, the model is asked to
  // pick from it. The answer comes back as an engine action, which the engine
  // re-validates; the rival's line is spoken and shown as a subtitle.
  useEffect(() => {
    if (!decisions) return;
    const d = new DecisionDirector({
      trialId: id,
      difficulty,
      lab: !!labOverlay,
      onAction: (action: ChoiceAction) => {
        if (finished.current) return;
        if (action.type === "choose" && action.choice.line) {
          const text = action.choice.line;
          director.current?.remember(text);
          say({ id: --spoken.current, speaker: "rival", text, moment: "rival", at: Math.round(current.current.elapsed) });
          // The Sirens' verse is shown, never spoken: the ear belongs to the melody.
          if (id !== "sirens") callbacks.current.onSpeak?.(text, id);
        }
        commit(gameAction(current.current, action));
      },
    });
    decider.current = d;
    d.offer(pendingMenu(current.current));
    return () => {
      d.dispose();
      decider.current = null;
    };
  }, [decisions, id, difficulty]);

  // The rival's taunt opens the encounter, once, over the title card.
  useEffect(() => {
    // Development mounts twice; the taunt is still one line of the round.
    if (taunt && !report.current.lines.some(l => l.id === -2)) {
      report.current = logLine(report.current, { id: -2, speaker: "rival", text: taunt, moment: "start", at: 0 });
      callbacks.current.onSpeak?.(taunt, id);
    }
    return () => callbacks.current.onSilence?.();
  }, []);

  // The prefetched opening line is used when it is ready in time; otherwise the
  // director asks for one live.
  function beginCommentary() {
    // The Sirens' passage is a song: no narration is laid over it.
    if (!commentary || id === "sirens") return;
    const begun = performance.now();
    if (!openingLine) { director.current?.offer(moment("start"), current.current, statusOf(current.current)); return; }
    void openingLine.then(text => {
      if (!text) { director.current?.offer(moment("start"), current.current, statusOf(current.current)); return; }
      if (finished.current || performance.now() - begun > 12000) return;
      director.current?.remember(text);
      say({ id: -1, speaker: "bard", text, moment: "start", at: 0 });
      callbacks.current.onSpeak?.(text, "bard");
    });
  }

  function commit(next: GameState) {
    if (next === current.current) return;
    const old = current.current;
    current.current = next;
    setRound(next);
    recorder.current?.observe(old, next);
    labFrame.current?.(next);
    decider.current?.offer(pendingMenu(next));
    // Sound and commentary are both derived from what just changed in the
    // engine. The final word on a round belongs to the results screen.
    const sound = audioFrame(old, next, { stepsDriven: stepsDriven.current });
    if (footfalls.current.length) {
      sound.cues.push(...footfalls.current);
      footfalls.current.length = 0;
    }
    if (demo) {
      if (next.done || next.elapsed >= DEMO_DURATION_MS) {
        finished.current = true;
        held.current.clear();
        setPhase("demo-complete");
        callbacks.current.onAudio?.({ ...sound, loops: {}, cues: [] });
      } else {
        callbacks.current.onAudio?.(sound);
      }
      return;
    }
    callbacks.current.onAudio?.(sound);
    const m = detectMoment(old, next);
    if (m) report.current = logEvent(report.current, { at: Math.round(next.elapsed), kind: m.kind, detail: m.detail ?? "" });
    if (m && m.priority < 3 && phaseRef.current === "active" && next.id !== "sirens") director.current?.offer(m, next, statusOf(next));
    if (next.done && !finished.current) {
      finished.current = true;
      trace(next.won ? "won" : "lost");
      // A won Lotus garden or Aeolus voyage plays its arrival (the ship away, the ship into harbour) before the results.
      if ((next.id === "lotus" || next.id === "aeolus") && next.won) finishTimer.current = window.setTimeout(() => callbacks.current.onFinish?.(next, report.current), still ? 500 : 2400);
      // The cave holds on Odysseus' last moment, his fall or his arms raised in the daylight, before the results.
      else if (isCave(next)) finishTimer.current = window.setTimeout(() => callbacks.current.onFinish?.(next, report.current), still ? 600 : 1800);
      else callbacks.current.onFinish?.(next, report.current);
    }
  }

  function playerAction(state: GameState, action: GameAction) {
    const next = gameAction(state, action);
    if (demo && next !== state) {
      const control = demoControl(id, action);
      if (control) practiced.current.add(control);
    }
    return next;
  }

  /** A character's foot came down in the scene: queue its sound for the next audio frame. */
  function footstep(surface: "stone" | "sand" | "wood", intensity: number, pan: number) {
    stepsDriven.current = true;
    if (footfalls.current.length >= 4 || intensity < 0.03) return;
    const sound = surface === "wood" ? "step-wood" : surface === "sand" ? "step-sand" : "step-stone";
    footfalls.current.push({ sound, gain: 0.3 + 0.6 * Math.min(1, intensity), pan: Math.max(-1, Math.min(1, pan)), rate: 0.94 + Math.random() * 0.12 });
  }

  function act(action: GameAction) {
    if (phase !== "active" || finished.current) return;
    commit(playerAction(current.current, action));
  }

  /** Aeolus: the helm from the steering keys held now (both held: the last pressed). */
  function helm() {
    const k = held.current, north = k.has("arrowup") || k.has("w"), south = k.has("arrowdown") || k.has("s");
    act({ type: "steer", dir: north && south ? lastHelm.current : north ? -1 : south ? 1 : 0 });
  }
  function release() {
    held.current.clear();
    if (current.current.id === "aeolus") {
      commit(gameAction(current.current, { type: "steer", dir: 0 }));
      commit(gameAction(current.current, { type: "sail", held: false }));
    }
    if (current.current.id === "scylla") commit(gameAction(current.current, { type: "row", held: false }));
    // Pausing mid-draw lets the string down rather than loosing an arrow nobody aimed.
    if (current.current.id === "bow") commit(gameAction(current.current, { type: "letdown" }));
  }
  function pause() {
    // The demonstration is not the round: nothing to pause.
    if (phaseRef.current === "howto" || finished.current) return;
    release();
    director.current?.hold();
    callbacks.current.onSilence?.();
    callbacks.current.onAudio?.({ ...audioFrame(null, current.current), loops: {} });
    setPhase("paused");
  }
  function restartRound() {
    if (!finished.current) trace("abandoned");
    const next = createGame(id, difficulty, plan, practice, seed, originalCave, decisions, { adapt });
    recorder.current = record(next);
    decider.current?.reset();
    current.current = next;
    finished.current = false;
    held.current.clear();
    setRound(next);
    setLog([]);
    report.current = emptyLog();
    // A new attempt opens with the film, as every round does.
    if (filmed) beginFilm(false);
    else resume();
  }
  /** From "How to play" into the round: its first countdown (with the title film), or back to where a pause left it. */
  function startTrial() {
    if (phaseRef.current !== "howto") return;
    tutor?.hush();
    demoRun.current = null;
    wanted.current = null;
    setDemoView(null);
    setDemoPress(null);
    setTried(null);
    setFocusAt(0);
    // The demonstration's sounds stop with it; the round's own begin with its countdown.
    callbacks.current.onAudio?.({ ...audioFrame(null, current.current), loops: {} });
    if (howtoFromPause.current) { howtoFromPause.current = false; resume(); return; }
    countdown.current = 3000;
    setPhase("countdown");
  }
  /** Into the film over a fresh demonstration: before a restarted round, or from the pause menu (fromPause: it returns to the round where it was). */
  function beginFilm(fromPause: boolean) {
    howtoFromPause.current = fromPause;
    setConfirmLeave(false);
    setFilmBeat(-1);
    newDemo();
    setPhase("howto");
  }
  const openHowTo = () => beginFilm(true);
  function resume() {
    countdown.current = demo ? 0 : 3000;
    setCount(3);
    setConfirmLeave(false);
    setPhase(demo && !openingRef.current ? "active" : "countdown");
  }

  useEffect(() => {
    if (phase === "active") arena.current?.focus();
    else if (demo && phase === "demo-complete") document.getElementById("fs-demo-replay")?.focus({ preventScroll: true });
    else if (phase === "paused") overlay.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [phase, confirmLeave]);

  useEffect(() => {
    if (phase === "paused" || phase === "demo-complete") return;
    let previous = 0, handle = 0, pending = 0;
    function frame(now: number) {
      const gap = previous ? now - previous : 0;
      previous = now;
      // A visible tab can stall briefly while fonts or tooling load. The
      // bounded delta preserves reaction time; only backgrounding pauses it.
      if (gap > 500 && document.hidden) {
        pause();
        return;
      }
      const delta = Math.min(100, gap);
      if (phase === "howto") {
        // Slow motion: a third of the speed for 0.65 s, easing back over half a second.
        const since = now - slowAt.current;
        const speed = since < 650 ? 0.3 : since < 1150 ? 0.3 + 0.7 * ((since - 650) / 500) : 1;
        pending += delta * speed;
        // Slowed, the demonstration steps every frame so the motion stays smooth.
        if (pending >= (speed < 1 ? 6 : 32)) {
          if (!demoRun.current) newDemo();
          const d = demoRun.current!, before = d.state;
          // A demonstration that has shown what it is for holds still while it rests, like a finished round.
          const resting = demoDone(d.state) || d.since > 26000;
          const step = resting ? { state: d.state, control: null, key: null } : demoStep(d.state, d.mem, pending);
          d.state = step.state;
          d.since += pending;
          if (step.control) setDemoPress({ id: step.control, key: step.key, at: now });
          // Heard as a round is heard, but its ending is not a victory or a defeat.
          const sound = audioFrame(before, d.state);
          sound.cues = sound.cues.filter(c => c.sound !== "victory" && c.sound !== "defeat");
          callbacks.current.onAudio?.(sound);
          // A finished (or, in the garden, two sailors home) or long demonstration rests a moment, then begins again.
          if (resting || demoDone(d.state)) { d.hold += pending; if (d.hold > 1600) newDemo(); }
          setDemoView(demoRun.current!.state);
          pending = 0;
        }
        handle = requestAnimationFrame(frame);
        return;
      }
      if (phase === "countdown") {
        // The opening film holds on its first beat until the trial is really
        // ready (at most 12 s, so a failed image can never strand the round).
        if (opening && !readyRef.current) {
          heldSince.current += delta;
          if (heldSince.current < 12000) {
            countdown.current = demo ? 0 : 3000;
            handle = requestAnimationFrame(frame);
            return;
          }
        }
        countdown.current -= delta;
        const shown = Math.max(1, Math.ceil(countdown.current / 1000));
        setCount(shown);
        if (shown !== shownCount.current && countdown.current > 0) {
          shownCount.current = shown;
          callbacks.current.onAudio?.({ ...audioFrame(null, current.current), loops: {}, cues: [{ sound: "countdown", rate: shown === 1 ? 1.12 : 1 }] });
        }
        if (countdown.current <= 0) {
          shownCount.current = 0;
          callbacks.current.onAudio?.({ ...audioFrame(null, current.current), cues: [{ sound: "go" }] });
          // The bard sets the scene as play begins. On a local model this first
          // line also warms the prompt cache for the rest of the encounter.
          if (opening) beginCommentary();
          setPhase("active");
          setOpening(false);
          return;
        }
      } else {
        pending += delta;
        if (pending >= 32) {
          let next = current.current;
          if (isAdventure(next) && next.id === "lotus") {
            const dx = Number(held.current.has("arrowright") || held.current.has("d")) - Number(held.current.has("arrowleft") || held.current.has("a"));
            const dy = Number(held.current.has("arrowdown") || held.current.has("s")) - Number(held.current.has("arrowup") || held.current.has("w"));
            if (dx && dy) {
              // Both axes held: alternate them step by step, a staircase along the diagonal;
              // if the turn's axis is walled off, slide along the wall on the other.
              const ready = next.moveClock <= 0;
              const first = diagonalX.current ? { type: "move" as const, dx, dy: 0 } : { type: "move" as const, dx: 0, dy };
              const other = diagonalX.current ? { type: "move" as const, dx: 0, dy } : { type: "move" as const, dx, dy: 0 };
              const from = next;
              next = playerAction(from, first);
              if (ready && next === from) next = playerAction(from, other);
              else if (ready) diagonalX.current = !diagonalX.current;
            } else if (dx || dy) next = playerAction(next, { type: "move", dx, dy });
          }
          if (isBow(next) && next.phase === "player") {
            // Held arrows or WASD steer the sight about 90 stage pixels a second; Shift slows it to 22 for fine adjustment.
            const dx = Number(held.current.has("arrowright") || held.current.has("d")) - Number(held.current.has("arrowleft") || held.current.has("a"));
            const dy = Number(held.current.has("arrowup") || held.current.has("w")) - Number(held.current.has("arrowdown") || held.current.has("s"));
            const step = (held.current.has("shift") ? 22 : 90) * SIGHT_PER_PX * pending / 1000;
            if (dx || dy) next = playerAction(next, { type: "sight", aim: next.aim.aim + dx * step, elevation: next.aim.elevation + dy * step });
          }
          commit(tickGame(next, pending));
          pending = 0;
        }
      }
      if (!finished.current) handle = requestAnimationFrame(frame);
    }
    handle = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(handle);
  }, [phase]);

  useEffect(() => {
    function visibility() {
      if (document.hidden) pause();
    }
    function blur() {
      pause();
    }
    function key(e: KeyboardEvent) {
      if (document.querySelector(".a-modal")) return;
      // In the AI Lab, F3 cycles the AI inspector without interrupting play, in every phase.
      if (labRun && e.key === "F3") {
        e.preventDefault();
        chooseInspector(nextMode(inspector));
        return;
      }
      if (phase === "howto") {
        // Enter or Escape leaves the film; a key it is teaching goes down on screen when the player tries it.
        const onButton = !!(e.target as HTMLElement).closest("button");
        if (e.key === "Escape" || (e.key === "Enter" && !onButton)) {
          e.preventDefault();
          if (!e.repeat) (filmSkip.current ?? startTrial)();
          return;
        }
        const label = keyLabel(e.key);
        if (label && !onButton) {
          // Tab still moves focus to Skip; the other keys would scroll or click.
          if (e.key !== "Tab") e.preventDefault();
          if (!e.repeat) setTried({ label, at: performance.now() });
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (demo) {
          if (!e.repeat) onLeave();
          return;
        }
        // A finished round (the Lotus-Eaters' victory reveal) runs to its results.
        if (finished.current) return;
        if (phase === "paused") resume();
        else pause();
        return;
      }
      if (phase === "paused" && e.key === "Tab") {
        const nodes = [...(overlay.current?.querySelectorAll<HTMLElement>("button, summary") || [])];
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0]?.focus();
        }
        return;
      }
      if (phase !== "active" || (e.target as HTMLElement).closest("input,select,a,summary")) return;
      const k = e.key.toLowerCase(), state = current.current;
      if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k) && !(e.target as HTMLElement).closest("button"))
        e.preventDefault();
      if (k === " " && (e.target as HTMLElement).closest("button")) return;
      if (state.id === "scylla" && ["arrowup", "arrowdown", "w", "s", " "].includes(k)) {
        // The shield steps one lane per press; Space holds the oars.
        e.preventDefault();
        if (e.repeat) return;
        if (k === " ") act({ type: "row", held: true });
        else act({ type: "guard-step", dir: k === "arrowup" || k === "w" ? -1 : 1 });
        return;
      }
      if (isAdventure(state) && state.id === "lotus" && ["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d"].includes(k)) {
        e.preventDefault();
        held.current.add(k);
      }
      if (isBow(state) && ["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d", "shift"].includes(k)) {
        e.preventDefault();
        held.current.add(k);
      }
      if (isAdventure(state) && state.id === "aeolus" && ["arrowup", "arrowdown", "w", "s"].includes(k)) {
        // The helm stays over while the key is held; the last key pressed wins.
        e.preventDefault();
        held.current.add(k);
        lastHelm.current = k === "arrowup" || k === "w" ? -1 : 1;
        helm();
        return;
      }
      if (e.repeat) return;
      if (isCave(state)) {
        // A / D or arrows change lane, W / Up / Space jump, S / Down slide.
        if (["arrowleft", "a"].includes(k)) {
          e.preventDefault();
          act({ type: "move", dx: -1 });
        } else if (["arrowright", "d"].includes(k)) {
          e.preventDefault();
          act({ type: "move", dx: 1 });
        } else if (["arrowup", "w", " "].includes(k)) {
          e.preventDefault();
          act({ type: "jump" });
        } else if (["arrowdown", "s"].includes(k)) {
          e.preventDefault();
          act({ type: "slide" });
        }
      } else if (isAdventure(state)) {
        const moves: Record<string, [number, number]> = {
          arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0],
          arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
        };
        if (state.id === "aeolus" && k === " ") {
          e.preventDefault();
          act({ type: "sail", held: true });
        } else if (k === " " && state.id === "calypso") {
          e.preventDefault();
          act({ type: "move", dx: 0, dy: -1 });
        } else if (moves[k]) {
          e.preventDefault();
          act({ type: "move", dx: moves[k][0], dy: moves[k][1] });
        }
      } else if (state.id === "cyclops") {
        const moves: Record<string, [number, number]> = {
          arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0],
          arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
        };
        if (moves[k]) {
          e.preventDefault();
          act({ type: "move", dx: moves[k][0], dy: moves[k][1] });
        } else if (k === " ") {
          e.preventDefault();
          act({ type: "hide" });
        }
      } else if (state.id === "circe") {
        if (["arrowleft", "arrowright", "arrowup", "a", "d", "w", " "].includes(k)) {
          e.preventDefault();
          if (["arrowleft", "a"].includes(k)) act({ type: "column", direction: -1 });
          else if (["arrowright", "d"].includes(k)) act({ type: "column", direction: 1 });
          else act({ type: k === " " ? "drop" : "rotate" });
        }
      } else if (state.id === "sirens" && ["a", "s", "d", "f", "1", "2", "3", "4"].includes(k)) {
        // The Sirens' scene strikes the string itself, stamped with the song time of the press.
        e.preventDefault();
      } else if (state.id === "bow" && k === " ") {
        e.preventDefault();
        act({ type: "draw", held: true });
      }
    }
    function keyUp(e: KeyboardEvent) {
      held.current.delete(e.key.toLowerCase());
      if (current.current.id === "aeolus") {
        if (["arrowup", "arrowdown", "w", "s"].includes(e.key.toLowerCase())) helm();
        if (e.key === " ") act({ type: "sail", held: false });
      }
      if (e.key === " " && current.current.id === "scylla") act({ type: "row", held: false });
      // Letting go of Space looses the arrow.
      if (e.key === " " && current.current.id === "bow") act({ type: "draw", held: false });
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("farshore:account-open", pause);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("farshore:account-open", pause);
    };
  }, [phase, inspector]);

  const feed = isCave(round) ? caveFeed(round) : isBow(round) ? bowFeed(round) : isSong(round) ? songFeed(round) : isStrait(round) ? straitFeed(round) : planFeed(planned, difficulty, round.elapsed, [{ key: "now", label: "Right now", value: round.rivalLine || "Watching" }]);
  const status = statusOf(round);
  // The HUD's one-line rival indicator: the live feed's headline for the rivals that decide
  // in play, otherwise the engine's own current line, shortened to its first sentence.
  const firstSentence = (text: string) => { const cut = text.split(/(?<=[.!?])\s/)[0] ?? text; return cut.length > 74 ? `${cut.slice(0, 72).trimEnd()}…` : cut; };
  const intentText = isCave(round) || isBow(round) || isSong(round) ? feed.headline ?? "" : round.rivalLine ? firstSentence(round.rivalLine) : feed.headline ?? "";
  const latest = log.at(-1) ?? null;
  // The 2D encounter the model steers live keeps its compact panel in the sidebar.
  const live = isSong(round);
  const effect = !live && !perspective ? PLAN_EFFECTS[id]?.[plan.planId] : undefined;
  const note = demo
    ? "Demonstration · not saved"
    : practice
      ? "Practice · not saved"
      : modelPrepared
        ? decisions && (id === "bow" || id === "sirens" || id === "cyclops" || id === "scylla")
          ? "Your rival picks each move live, from options the game has checked. F3 shows its reasoning."
          : `The game chose this tactic from your last attempts.${effect ? ` ${effect}` : ""}`
        : "The rival reacts as you play.";

  const veil =
    !demo && phase !== "active" && phase !== "howto" ? (
      <div
        ref={overlay}
        className={`fs-stage-veil${phase === "countdown" && opening ? ` fs-title-veil${id === "lotus" ? " fs-title-veil-clear" : ""}` : ""}`}
        role={phase === "paused" ? "dialog" : "status"}
        aria-modal={phase === "paused" ? true : undefined}
        aria-label={phase === "paused" ? "Encounter paused" : `${trial.title}. Get ready`}
      >
        {phase === "countdown" && opening ? (
          <TrialCinematic
            id={id}
            clock={() => 3000 - countdown.current}
            ready={ready || heldSince.current >= 12000}
            progress={assets.progress * (sceneReady ? 1 : 0.9)}
            still={still}
            effects={effects}
            quality={quality}
            chapter={`${demo ? "Demonstration" : practice ? "Practice" : `Trial ${chapter} of ${trials.length}`} · ${trial.kind}`}
            title={trial.title}
            rival={trial.character}
            detail={`${strategy} · ${difficultyNames[difficulty]}`}
            taunt={taunt}
            controls={trial.controls}
            count={count}
            onSkip={skipFilm}
            seeThrough={id === "lotus"}
          />
        ) : (
          <div className="fs-veil-panel" data-lg="frosted">
            <GlassLayers preset="frosted" />
            {phase === "countdown" ? (
              <>
                <strong className="fs-veil-count" key={count}>{count}</strong>
              </>
            ) : (
              <>
                <h2>Paused</h2>
                <p>{trial.title} · {difficultyNames[difficulty]} · Score {round.score.toLocaleString()}</p>
                {confirmLeave ? (
                  <>
                    <p>Leave this attempt? It won&apos;t be saved.</p>
                    <button className="a-btn a-primary fs-rich" data-lg="crystal" data-tint="champagne" onClick={() => { trace("abandoned"); onLeave(); }}><GlassLayers preset="crystal" tune={MENU_GLASS} />
                      <LogOut size={17} />
                      <span><b>Leave</b><small>Voyage map</small></span>
                    </button>
                    <button className="a-btn fs-rich" data-lg="crystal" data-tint="smoked" onClick={() => setConfirmLeave(false)}><GlassLayers preset="crystal" tune={MENU_GLASS} />
                      <Play size={17} />
                      <span><b>Back</b></span>
                    </button>
                  </>
                ) : (
                  <>
                    <button className="a-btn a-primary fs-rich" data-lg="crystal" data-tint="champagne" onClick={resume}><GlassLayers preset="crystal" tune={MENU_GLASS} />
                      <Play size={17} />
                      <span><b>Resume</b></span>
                      <kbd>Esc</kbd>
                    </button>
                    <button className="a-btn fs-rich" data-lg="crystal" data-tint="smoked" onClick={restartRound}><GlassLayers preset="crystal" tune={MENU_GLASS} />
                      <RotateCcw size={17} />
                      <span><b>Restart</b></span>
                    </button>
                    {HOW_TO[id] && !originalCave ? <button className="a-btn fs-rich" data-lg="crystal" data-tint="smoked" onClick={openHowTo}><GlassLayers preset="crystal" tune={MENU_GLASS} />
                      <Keyboard size={17} />
                      <span><b>How to play</b><small>Watch a demonstration</small></span>
                    </button> : <details className="od-pause-controls">
                      <summary><Keyboard size={15} /> Controls</summary>
                      <p>{trial.controls}</p>
                    </details>}
                    <button className="a-btn fs-rich" data-lg="crystal" data-tint="smoked" onClick={onSettings}><GlassLayers preset="crystal" tune={MENU_GLASS} />
                      <SettingsIcon size={17} />
                      <span><b>Settings</b></span>
                    </button>
                    <button className="a-btn fs-rich" data-lg="crystal" data-tint="smoked" onClick={() => setConfirmLeave(true)}><GlassLayers preset="crystal" tune={MENU_GLASS} />
                      <LogOut size={17} />
                      <span><b>Leave</b><small>Not saved</small></span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    ) : null;

  const stageNow = roundStage(round);
  useEffect(() => {
    if (stageNow <= seenStage.current) { seenStage.current = stageNow; return; }
    seenStage.current = stageNow;
    if (round.done) return;
    setStageBanner({ stage: stageNow, key: Date.now() });
    const t = window.setTimeout(() => setStageBanner(null), 3600);
    return () => clearTimeout(t);
    // Only a change of stage shows the banner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageNow]);
  const climb = PROGRESSION[id];

  const view = phase === "howto" && demoView ? demoView : round;
  const playing = phase === "active" || phase === "howto";
  const paused = phase === "paused" || phase === "demo-complete";

  return (
    <GameStage
      label={`${trial.title} ${demo ? "demo" : practice ? "practice" : "challenge"}`}
      fullscreenKey={id !== "sirens"}
      labMode={labRun && !immersive && inspector === "lab" && !!feed}
      hud={demo || phase === "howto" ? null : (
        <ArcadeHUD
          state={view}
          difficulty={difficulty}
          practice={practice}
          mode={inspector}
          onMode={labRun ? chooseInspector : undefined}
          onPause={pause}
          intent={labRun && phase === "active" && !demo && id !== "sirens" && id !== "scylla" ? { who: trial.character, text: intentText } : null}
          scene={scene || isBow(round)}
        />
      )}
      overlay={
        <>
          {veil}
          {demo && <DemoGuide title={trial.title} round={round} practiced={practiced.current}
            status={phase === "demo-complete" ? "complete" : phase === "active" ? "playing" : phase === "paused" ? "paused" : "loading"}
            onReplay={demo.onReplay} onExit={onLeave} onResume={resume} />}
          {phase === "howto" && HOW_TO[id] && TUTORIAL[id] && (
            <TutorialFilm
              title={trial.title}
              beats={TUTORIAL[id]}
              controls={HOW_TO[id].controls}
              press={demoPress}
              tried={tried}
              tutor={tutor}
              subtitles={subtitles}
              still={still}
              resuming={howtoFromPause.current}
              onEmphasis={emphasize}
              onLine={wantLine}
              onBeat={setFilmBeat}
              skipRef={filmSkip}
              onDone={startTrial}
            />
          )}
          {stageBanner && climb && phase === "active" && <div className="fs-stage-banner" key={stageBanner.key} role="status" data-stage={stageBanner.stage} data-trial={id} data-still={still || undefined}>
            <span className="fs-stage-banner-count">Stage {stageBanner.stage} of 3</span>
            <b>{climb.stages[stageBanner.stage - 1]}</b>
            <small>{climb.announce[stageBanner.stage - 2]}</small>
          </div>}
          {phase === "active" && id !== "sirens" && id !== "scylla" && <CommentarySubtitle line={latest} id={id} still={still} />}
          {phase === "active" && isBow(round) && decisions && (
            <AthenaCounsel
              state={round}
              active={phase === "active"}
              onCounsel={() => act({ type: "counsel" })}
              onSpeak={text => callbacks.current.onSpeak?.(text, "athena")}
            />
          )}
          {immersive && labRun && (
            <InsightsDrawer id={id} mode={inspector} onMode={chooseInspector} feed={feed} plan={plan} strategy={strategy} intent={intentText} log={log} note={note} />
          )}
        </>
      }
      inspector={labRun && !immersive && inspector === "lab" && feed ? <AIInspector mode="lab" feed={feed} onMode={chooseInspector} /> : null}
    >
      <div
        key={phase === "howto" ? "demo" : "play"}
        ref={arena}
        tabIndex={phase === "howto" ? -1 : 0}
        data-film={phase === "howto" ? "" : undefined}
        data-film-still={phase === "howto" && still ? "" : undefined}
        data-focus={phase === "howto" && focusAt ? "" : undefined}
        style={phase === "howto" ? shotStyle(shotFor(filmBeat, TUTORIAL[id] ?? [])) : undefined}
        className={`fs-arena${perspective ? " fs-arena-perspective" : scene ? " fs-arena-scene" : " fs-legacy-scene"}`}
        aria-label={demo ? trial.title : `${trial.kind}. ${trial.controls}`}
        data-trial={id}
      >
        {isBow(view) ? (
          <HallGame
            state={view}
            active={playing}
            still={still}
            shakeStrength={shake}
            effectStrength={effects}
            onAction={act}
          />
        ) : perspective && isCave(view) ? (
          <CaveGame
            state={view}
            active={playing}
            paused={paused}
            quality={quality}
            onReady={markReady}
            onFootstep={footstep}
            still={still}
            shakeStrength={shake}
            effectStrength={effects}
            overlay={{
              showTarget: true,
              showPrediction: labOverlay ? labOverlay.showPrediction : false,
              showHistory: labOverlay ? labOverlay.showHistory : false,
            }}
            onAction={act}
          />
        ) : isSong(view) ? (
          <SirensScene state={view} active={playing} paused={paused} still={still} effects={effects} quality={quality} act={act} onReady={markReady} temporaryTiming={!!demo} />
        ) : isAdventure(view) && view.id === "lotus" ? (
          <LotusScene state={view} active={playing} paused={paused} still={still} effects={effects} quality={quality} shake={shake} act={act} onReady={markReady} onFootstep={footstep} introClock={() => (phaseRef.current === "countdown" && openingRef.current ? 3000 - countdown.current : 3000)} />
        ) : isAdventure(view) && view.id === "aeolus" ? (
          <WindScene state={view} active={playing} paused={paused} still={still} effects={effects} quality={quality} shake={shake} act={act} onReady={markReady} />
        ) : isAdventure(view) && view.id === "calypso" ? (
          <RaftScene state={view} active={playing} paused={paused} still={still} effects={effects} quality={quality} shake={shake} act={act} onReady={markReady} />
        ) : view.id === "circe" ? (
          <CirceScene state={view as PotionState} active={playing} paused={paused} still={still} effects={effects} quality={quality} shake={shake} act={act} onReady={markReady} />
        ) : view.id === "scylla" ? (
          <StraitScene state={view as StraitState} active={playing} paused={paused} still={still} effects={effects} quality={quality} shake={shake} act={act} onReady={markReady} />
        ) : (
          <div className="fs-legacy-inner" inert={phase !== "active"}>
            {isAdventure(view) ? (
              <AdventureGame state={view} active={playing} act={act} still={still} />
            ) : (
              <MythicGame state={view as Parameters<typeof MythicGame>[0]["state"]} active={playing} act={act} still={still} />
            )}
          </div>
        )}
      </div>
      <p className={`fs-arena-status${immersive ? " sr-only" : ""}`} role="status" aria-live="polite">
        <span>{status}</span>
        <span>{round.feedback}</span>
      </p>
      {!immersive && (
        <aside className="fs-legacy-support fs-codex" aria-label="Encounter details">
          {labRun && inspector === "insights" && feed && live && <AIInspector mode="insights" feed={feed} onMode={chooseInspector} />}
          <EncounterCodex
            state={round}
            character={trial.character}
            portrait={trial.portrait}
            strategy={strategy}
            objective={trial.objective}
            log={log}
            note={note}
            feedback={round.feedback}
          />
        </aside>
      )}
      <span className="sr-only">
        {difficultyNames[difficulty]} difficulty. {round.rivalLine}
      </span>
    </GameStage>
  );
}
