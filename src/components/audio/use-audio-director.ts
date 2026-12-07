"use client";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type MutableRefObject, type PointerEvent } from "react";
import type { TrialId } from "../../lib/arcade/arcade";
import type { AudioFrame } from "../../lib/audio/cues";
import { LeadTracker, VoiceRules, hasHeard, markHeard, newVoyage, onceScope, readHeard, writeHeard, type Heard } from "../../lib/audio/director";
import { LINES, PLACES, TRIAL_PLACE, type LineId, type LineKind } from "../../lib/audio/library";
import type { MixerPrefs } from "../../lib/audio/mixer";
import { TRIAL_CUE } from "../../lib/audio/score";
import { soundscape } from "../../lib/audio/soundscape";
import { setUiSink } from "../../lib/audio/ui-bus";
import { clickSound } from "../../lib/audio/ui-route";
import type { NarrationResult, VoyageAudio } from "../../lib/audio/voyage-audio";

export type Caption = { id: LineId; role: string; text: string; kind: LineKind };

type Input = {
  audio: MutableRefObject<VoyageAudio | null>;
  screen: string;
  selected: TrialId;
  /** How the shown result ended, or null away from the result screen. */
  outcome: "victory" | "defeat" | "practice" | null;
  /** Sound is actually reaching the speakers. */
  live: boolean;
  voiceOn: boolean;
  mixer: MixerPrefs;
  /** A live line (the bard, a rival, the prologue) is being spoken. */
  speaking: boolean;
  rivalOnline: boolean;
  /** No-internet mode with no model on this computer: the trials play without AI. */
  modelFree: boolean;
  rivalChecking: boolean;
  /** The rival has prepared for this briefing (its line is written). */
  aiReady: boolean;
  oracleLoading: boolean;
  /** The Lotus race or hunt is chosen: the trained rival, which needs no language model. */
  exhibition: boolean;
  /** The rival's tactic for this briefing, as the game chose it. */
  planId: string;
  /** The round being played, or null. */
  runKey: number | null;
  /** The round's recap: being written, written (it will be spoken), or none coming. */
  recap: "pending" | "text" | "none";
  /** A small dialog (restart, Athena's help, the Oracle's question) is open. */
  dialog: boolean;
  /** Divine Wrath: the hardest difficulty gives play its own dread. */
  wrath: boolean;
  /** The Oracle of Delphi is consulting the model. */
  oracleThinking: boolean;
  /** The round just won cleared its trial for the first time (the next island opens). */
  achievement: boolean;
  /** A trial's narrated "How to play" is running: the bard is teaching over a demonstration, not the round. */
  tutorial?: boolean;
  /** The online edition (server/lib/deployment.ts): no Oracle to be silent, so it does not say so. */
  hosted?: boolean;
};

const seconds = () => performance.now() / 1000;
const SELECTABLE = "button, a[href], select, [role=option], [role=tab], [role=switch], summary";


/**
 * Directs FARSHORE's sound from the real game state: which music and ambience
 * play on each screen, when the recorded narration is heard (once, never on a
 * revisit), when the Oracle speaks (only for something that really happened:
 * a model coming online, a rival that has prepared or changed its tactic, a
 * lead that changed hands), the characters' lines in play, the tension drums,
 * and the interface sounds. Live lines from the language model always have the
 * floor: a recorded line never talks over one, and a live line asked for while
 * a recorded one plays waits for it to finish.
 */
export function useAudioDirector(input: Input) {
  const { audio, screen, selected, outcome, live } = input;
  const [caption, setCaption] = useState<Caption | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const heard = useRef<Heard>({ device: [], voyage: [] });
  const rules = useRef(new VoiceRules());
  const pendingLine = useRef<{ id: LineId; valid: () => boolean } | null>(null);
  const pendingSpeech = useRef<(() => void) | null>(null);
  const round = useRef<{ key: number; lead: LeadTracker; giantSaid: boolean; rescues: number; tension: number; peril: number; over: boolean } | null>(null);
  const lastPlans = useRef(new Map<TrialId, string>());
  const unavailableSaid = useRef(false);
  /** The round whose rival has spoken its opening line (it waits for the end of a "How to play"). */
  const greeted = useRef<number | null>(null);
  const hovered = useRef<Element | null>(null);

  useEffect(() => { heard.current = readHeard(); }, []);

  /** Speaks a recorded line if the rules allow it now; resolves true if it played to the end. */
  const say = useCallback(async (id: LineId, valid: () => boolean = () => true): Promise<boolean> => {
    const a = latest.current.audio.current, now = seconds(), line = LINES[id];
    if (!a || !latest.current.voiceOn || !valid()) return false;
    if (line.kind === "narration" && !latest.current.mixer.narration) return false;
    if (onceScope(id) && hasHeard(heard.current, id)) return false;
    if (!rules.current.allow(id, now)) return false;
    // A live line has the floor; a recorded one never talks over it.
    if (latest.current.speaking) return false;
    if (a.narrating && line.kind !== "narration") { pendingLine.current = { id, valid }; return false; }
    const result = await a.narrate(id, {
      onStart: () => {
        rules.current.record(id, seconds());
        if (onceScope(id)) { heard.current = markHeard(heard.current, id); writeHeard(heard.current); }
        setCaption({ id, role: line.role, text: line.subtitle, kind: line.kind });
      },
    });
    // Refused because another recorded line won the race to start: wait for it rather than be lost.
    if (result === "refused") {
      if (a.narrating && a.narrating !== id && line.kind !== "narration") pendingLine.current = { id, valid };
      return false;
    }
    setCaption(c => (c?.id === id ? null : c));
    // Whatever waited for this line now has its turn: a live line first, then a queued Oracle line.
    const speech = pendingSpeech.current;
    pendingSpeech.current = null;
    if (speech) speech();
    else {
      const next = pendingLine.current;
      pendingLine.current = null;
      if (next && next.valid()) void say(next.id, next.valid);
    }
    return result === "done";
  }, []);

  /** Runs a live line now, or as soon as a recorded line has finished (only the latest waits). */
  const speakLive = useCallback((speak: () => void) => {
    if (latest.current.audio.current?.narrating) pendingSpeech.current = speak;
    else speak();
  }, []);

  /** A new voyage hears its chapter narration again. */
  const resetVoyage = useCallback(() => { heard.current = newVoyage(heard.current); writeHeard(heard.current); }, []);

  // Interface sounds requested by components (the glass drawers).
  useEffect(() => {
    setUiSink(name => latest.current.audio.current?.uiSound(name));
    return () => setUiSink(null);
  }, []);

  // ---------------------------------------------------------- the soundscape
  const outcomeKey = outcome ?? "";
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    // The score follows the screen (score.ts); in play its layers follow the round.
    a.setScore({ screen, trial: selected, outcome, wrath: input.wrath && screen === "play", thinking: input.oracleThinking });
    if (screen === "play") {
      const s = soundscape("play", selected);
      a.setAmbience(s.ambience, { level: s.ambienceLevel, identity: false });
      return;
    }
    a.setTension(0);
    a.setPeril(0);
    a.setLoops({});
    const s = soundscape(screen, selected, outcome);
    const apply = () => { a.setAmbience(s.ambience, { level: s.ambienceLevel, identity: s.identity }); a.setScene(s.scene); };
    // The carousel lets the ambience settle on an island rather than flicker through each card.
    if (screen !== "trials") { apply(); return; }
    const t = window.setTimeout(apply, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, selected, outcomeKey, live, input.wrath, input.oracleThinking]);

  // Opening the chart: the parchment unfolds.
  const lastScreen = useRef(screen);
  useEffect(() => {
    if (screen === "map" && lastScreen.current !== "map" && lastScreen.current !== "crossing") audio.current?.uiSound("map");
    lastScreen.current = screen;
  }, [audio, screen]);

  // Fetch what a trial will need while its briefing is read.
  useEffect(() => {
    if (!live || (screen !== "brief" && screen !== "trials")) return;
    const place = TRIAL_PLACE[selected], chapter = PLACES[place].narration;
    const character: LineId | null = selected === "circe" ? "circe-challenge" : selected === "sirens" ? "sirens-warning" : selected === "cyclops" ? "cyclops-approach" : selected === "lotus" ? "sailor-rescued" : null;
    audio.current?.preload(place, screen === "brief" ? [chapter, "oracle-ready", "oracle-path", character].filter((l): l is LineId => !!l) : []);
    audio.current?.preloadScore(TRIAL_CUE[selected]);
    if (screen === "brief" && input.wrath) audio.current?.preloadScore("wrath");
  }, [audio, screen, selected, live, input.wrath]);

  // A recorded line belongs to its screen: leaving the screen ends it.
  useEffect(() => () => {
    audio.current?.stopNarration();
    pendingLine.current = null;
    setCaption(null);
  }, [audio, screen]);

  // -------------------------------------------------------------- narration
  // The opening: once per device, on the main menu, once a gesture has let sound play.
  useEffect(() => {
    if (screen !== "title" || !live || hasHeard(heard.current, "intro")) return;
    const t = window.setTimeout(() => void say("intro", () => latest.current.screen === "title"), 1500);
    return () => clearTimeout(t);
  }, [screen, live, say]);

  // Arrival at a trial: its chapter, once per voyage, as the title settles.
  useEffect(() => {
    if (screen !== "brief" || !live) return;
    const chapter = PLACES[TRIAL_PLACE[selected]].narration;
    if (!chapter || hasHeard(heard.current, chapter)) return;
    const t = window.setTimeout(() => void say(chapter, () => latest.current.screen === "brief" && latest.current.selected === selected), 900);
    return () => clearTimeout(t);
  }, [screen, selected, live, say]);

  // The homecoming, once per voyage.
  useEffect(() => {
    if (screen !== "ending" || !live) return;
    const t = window.setTimeout(() => void say("homecoming", () => latest.current.screen === "ending"), 1400);
    return () => clearTimeout(t);
  }, [screen, live, say]);

  // Victory and defeat: the stinger has already played; the narration follows
  // only when no recap is being written (the model's own words come first).
  const resultSaid = useRef<string | null>(null);
  useEffect(() => {
    if (screen !== "result" || !live || (outcome !== "victory" && outcome !== "defeat")) return;
    const key = `${input.runKey}:${outcome}`;
    if (outcome === "victory" && resultSaid.current !== key + ":chime") {
      resultSaid.current = key + ":chime";
      // The trial is complete: a bronze chime seals its checkpoint, after the stinger has spoken; a first clear earns a rising flourish.
      window.setTimeout(() => { if (latest.current.screen === "result") latest.current.audio.current?.uiSound(latest.current.achievement ? "unlock" : "chime"); }, 4200);
    }
    if (input.recap !== "none" || resultSaid.current === key) return;
    const t = window.setTimeout(() => {
      resultSaid.current = key;
      void say(outcome === "victory" ? "victory" : "defeat", () => latest.current.screen === "result" && latest.current.recap === "none");
    }, 3600);
    return () => clearTimeout(t);
  }, [screen, outcome, live, input.recap, input.runKey, say]);

  // ------------------------------------------------------- AI made audible
  // A model has come online: the Oracle stirs.
  const wasOnline = useRef(false);
  useEffect(() => {
    if (input.rivalOnline && !wasOnline.current) audio.current?.uiSound("oracle");
    wasOnline.current = input.rivalOnline;
  }, [audio, input.rivalOnline]);

  // The Oracle has started writing a question.
  useEffect(() => { if (input.oracleLoading) audio.current?.uiSound("thinking"); }, [audio, input.oracleLoading]);

  // The rival has prepared for this briefing: ready, or (if its tactic changed since the last round here) a new path.
  useEffect(() => {
    if (screen !== "brief" || !input.aiReady || !input.rivalOnline || input.exhibition || !live) return;
    const before = lastPlans.current.get(selected);
    const line: LineId = before !== undefined && before !== input.planId ? "oracle-path" : "oracle-ready";
    void say(line, () => latest.current.screen === "brief" && latest.current.selected === selected && latest.current.aiReady);
  }, [screen, selected, input.aiReady, input.rivalOnline, input.exhibition, input.planId, live, say]);

  // The Lotus race and hunt need no language model, and no-internet mode plays without one;
  // when none is connected there the Oracle says so, once.
  useEffect(() => {
    const playable = input.exhibition || input.modelFree;
    if (input.hosted || screen !== "brief" || !playable || input.rivalOnline || input.rivalChecking || !live || unavailableSaid.current) return;
    // After the chapter has begun, so the Oracle's line follows it instead of being cut short by it.
    const t = window.setTimeout(() => {
      unavailableSaid.current = true;
      void say("oracle-unavailable", () => latest.current.screen === "brief" && (latest.current.exhibition || latest.current.modelFree) && !latest.current.rivalOnline);
    }, 1800);
    return () => clearTimeout(t);
  }, [screen, input.exhibition, input.modelFree, input.rivalOnline, input.rivalChecking, input.hosted, live, say]);

  // A round begins: the rival takes up the challenge.
  useEffect(() => {
    if (screen !== "play" || input.runKey === null) return;
    const key = input.runKey;
    if (round.current?.key !== key) {
      round.current = { key, lead: new LeadTracker(seconds()), giantSaid: false, rescues: 0, tension: 0, peril: 0, over: false };
      lastPlans.current.set(selected, input.planId);
      // The lines this round may earn, fetched now (a retry skips the briefing that would have fetched them).
      const lines: LineId[] = selected === "cyclops" ? ["cyclops-approach"] : selected === "lotus" ? ["sailor-rescued", "oracle-player-lead", "oracle-rival-lead"] : selected === "circe" || selected === "bow" ? ["oracle-player-lead", "oracle-rival-lead"] : [];
      audio.current?.preload(TRIAL_PLACE[selected], lines);
    }
    // While the bard teaches, the rival waits; it takes up the challenge as the round itself opens, once.
    if (input.tutorial || greeted.current === key) return;
    greeted.current = key;
    const character: LineId | null = selected === "circe" ? "circe-challenge" : selected === "sirens" ? "sirens-warning" : null;
    if (!character) return;
    const t = window.setTimeout(() => void say(character, () => latest.current.screen === "play" && latest.current.runKey === key), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, input.runKey, input.tutorial]);

  // Dialogs open and close like the panels.
  const dialogWas = useRef(input.dialog);
  useEffect(() => {
    if (dialogWas.current !== input.dialog) audio.current?.uiSound(input.dialog ? "open" : "close");
    dialogWas.current = input.dialog;
  }, [audio, input.dialog]);

  /** Each simulation step: tension and peril from the real round, and the lines its events earn. */
  const onFrame = useCallback((frame: AudioFrame) => {
    const r = round.current, a = latest.current.audio.current;
    if (!r || !a || latest.current.screen !== "play") return;
    const tension = frame.tension ?? Math.max(frame.loops.giant ?? 0, (frame.loops.whirlpool ?? 0) * 0.8);
    if (Math.abs(tension - r.tension) > 0.03) { r.tension = tension; a.setTension(tension); }
    const peril = frame.peril ?? 0;
    if (Math.abs(peril - r.peril) > 0.05) { r.peril = peril; a.setPeril(peril); }
    // A demonstration's events are the bard's to describe: no character lines, and its ending is not the round's.
    if (latest.current.tutorial) return;
    // Once the round is decided, its characters have nothing more to say.
    if (frame.cues.some(c => c.sound === "victory" || c.sound === "defeat")) { r.over = true; a.setTension(0); a.setPeril(0); }
    if (r.over) return;
    const sel = latest.current.selected, valid = () => latest.current.screen === "play" && round.current === r && !r.over;
    if (sel === "cyclops" && !r.giantSaid && (frame.loops.giant ?? 0) >= 0.7) { r.giantSaid = true; void say("cyclops-approach", valid); }
    if (sel === "lotus" && frame.cues.some(c => c.sound === "rescue")) {
      r.rescues++;
      // The third sailor ends the rescue; the first two earn a word from Odysseus.
      if (r.rescues <= 2) void say("sailor-rescued", valid);
    }
    if (frame.lead) {
      const line = r.lead.update(frame.lead, seconds());
      if (line) void say(line, valid);
    }
  }, [say]);

  // ------------------------------------------------------- interface sounds
  const onPointerOver = useCallback((e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const el = (e.target as HTMLElement).closest?.(SELECTABLE) ?? null;
    if (el === hovered.current) return;
    hovered.current = el;
    if (el && !(el as HTMLButtonElement).disabled && !el.closest('[data-sfx="none"]')) latest.current.audio.current?.uiSound("hover");
  }, []);

  const onClickCapture = useCallback((e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest?.(SELECTABLE);
    if (!el || (el as HTMLButtonElement).disabled || el.matches("select")) return;
    const sound = clickSound(el);
    if (sound) latest.current.audio.current?.uiSound(sound);
  }, []);

  /**
   * One line of a trial's narrated "How to play", in the bard's recorded voice.
   * "refused" when it cannot be heard (voice or narration off, audio locked),
   * so the film shows the subtitle for a reading pace instead. The film shows
   * its own subtitles, so no caption is set.
   */
  const tell = useCallback(async (id: string, onStart?: () => void): Promise<NarrationResult> => {
    const a = latest.current.audio.current;
    if (!a || !latest.current.voiceOn || !latest.current.mixer.narration) return "refused";
    // A live line already speaking has the floor; the film reads this one instead of talking over it.
    if (latest.current.speaking) return "refused";
    return a.tutorial(id, { onStart });
  }, []);
  /** Ends a "How to play" line at once (the film skipped or left). */
  const hush = useCallback(() => {
    const a = latest.current.audio.current;
    if (a?.narrating?.startsWith("tutorial:")) a.stopNarration();
  }, []);
  const preloadTutorial = useCallback((ids: string[]) => latest.current.audio.current?.preloadTutorial(ids), []);

  return { caption, onFrame, speakLive, resetVoyage, onPointerOver, onClickCapture, tell, hush, preloadTutorial };
}
