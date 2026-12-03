"use client";
import { Captions, CaptionsOff, Mic, RotateCcw, Square, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GlassButton } from "../glass/liquid";
import { DictationSession, dictationIssue, dictationMethod, type DictationMethod, type DictationState, type SpeechRecognition as Recognition } from "../../lib/speech/dictation";

type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
type BraveNavigator = Navigator & { brave?: { isBrave?: () => Promise<boolean> } };

/** How a device without browser dictation can still speak its question. */
const ELSEWHERE: Record<Exclude<DictationMethod, "browser">, string> = {
  windows: "Press Windows + H to dictate into the question box in this browser",
  unavailable: "This browser has no speech recognition. Type your question instead",
};

/**
 * One utterance at a time through the game's own dictation session. The
 * microphone is only asked for when the player presses the button, and every
 * failure leaves the typed question as it was.
 */
export function useSpokenQuestion(onText: (text: string) => void, onIssue: (message: string) => void) {
  const [state, setState] = useState<DictationState>("idle"), [method, setMethod] = useState<DictationMethod>("unavailable");
  const session = useRef<DictationSession | null>(null), callbacks = useRef({ onText, onIssue });
  callbacks.current = { onText, onIssue };
  useEffect(() => {
    const w = window as SpeechWindow, available = !!(w.SpeechRecognition || w.webkitSpeechRecognition), platform = navigator.platform || navigator.userAgent;
    let alive = true;
    setMethod(dictationMethod(available, false, platform));
    void (navigator as BraveNavigator).brave?.isBrave?.().then(brave => { if (alive && brave) setMethod(dictationMethod(available, true, platform)); }).catch(() => {});
    return () => { alive = false; session.current?.cancel(); };
  }, []);
  function toggle() {
    if (session.current) { if (state === "starting") session.current.cancel(); else session.current.stop(); return; }
    const w = window as SpeechWindow, C = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (method !== "browser" || !C) { callbacks.current.onIssue(`${ELSEWHERE[method === "browser" ? "unavailable" : method]}.`); return; }
    try {
      const s = new DictationSession(new C(), {
        onState: next => { setState(next); if (next === "idle" && session.current === s) session.current = null; },
        onTranscript: text => callbacks.current.onText(text),
        onError: code => callbacks.current.onIssue(`${dictationIssue(code).title}. You can still type your question.`),
      });
      session.current = s;
      s.start();
    } catch { session.current?.cancel(); callbacks.current.onIssue(`${dictationIssue("start-failed").title}. You can still type your question.`); }
  }
  return { state, method, toggle, cancel: () => session.current?.cancel() };
}

export function MicButton({ state, method, disabled, onClick }: { state: DictationState; method: DictationMethod; disabled?: boolean; onClick: () => void }) {
  const on = state !== "idle";
  const label = on ? (state === "starting" ? "Opening the microphone. Press to cancel" : "Listening. Press to finish") : method === "browser" ? "Speak your question" : ELSEWHERE[method];
  return <GlassButton variant="smoked" size="icon" className="dl-mic" data-on={on || undefined} aria-pressed={on} aria-label={label} title={label} disabled={disabled} onClick={onClick}>
    {on ? <Square size={14} fill="currentColor" strokeWidth={0} /> : <Mic size={19} strokeWidth={1.5} />}
  </GlassButton>;
}

/** Pythia's voice: heard or not, the last answer again, and subtitles. */
export function OracleVoiceControls({ speak, speaking, subtitles, canReplay, onSpeak, onReplay, onStop, onSubtitles }: {
  speak: boolean; speaking: boolean; subtitles: boolean; canReplay: boolean; onSpeak: (on: boolean) => void; onReplay: () => void; onStop: () => void; onSubtitles: (on: boolean) => void;
}) {
  return <div className="dl-voice" role="group" aria-label="Pythia's voice">
    <button type="button" className="dl-icon" aria-pressed={speak} aria-label={speak ? "Mute Pythia" : "Let Pythia speak aloud"} title={speak ? "Mute Pythia" : "Let Pythia speak aloud"} onClick={() => onSpeak(!speak)}>{speak ? <Volume2 size={17} strokeWidth={1.5} /> : <VolumeX size={17} strokeWidth={1.5} />}</button>
    <button type="button" className="dl-icon" disabled={!speaking && !canReplay} aria-label={speaking ? "Stop speaking" : "Hear the last answer again"} title={speaking ? "Stop speaking" : "Hear the last answer again"} onClick={speaking ? onStop : onReplay}>{speaking ? <Square size={13} fill="currentColor" strokeWidth={0} /> : <RotateCcw size={16} strokeWidth={1.5} />}</button>
    <button type="button" className="dl-icon" aria-pressed={subtitles} aria-label={subtitles ? "Hide subtitles" : "Show subtitles"} title={subtitles ? "Hide subtitles" : "Show subtitles"} onClick={() => onSubtitles(!subtitles)}>{subtitles ? <Captions size={17} strokeWidth={1.5} /> : <CaptionsOff size={17} strokeWidth={1.5} />}</button>
  </div>;
}
