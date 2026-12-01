"use client";
import { Send, BookOpen, ChevronDown, Compass, History, Mountain, RefreshCw, Settings2, Swords, TrendingDown, User, Sparkles, Feather } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from "react";
import { STAGE_WORDS, type OracleStage } from "../../lib/delphi/client";
import type { OracleTurn } from "../../lib/delphi/types";
import { LaurelBranch } from "../cinema/icons";
import { MicButton, useSpokenQuestion } from "./oracle-voice-controls";

/** The answer being spoken now: its checked sentences so far. */
export type LiveAnswer = { kind: "greeting" | "answer"; sentences: string[] };
export type OracleState =
  | { status: "checking" }
  | { status: "silent"; message: string }
  | { status: "ready"; testMode: boolean };

const QUESTION_MAX = 300;

/** Words surface one after another, as they would be spoken; each sentence waits for the one before it. */
function Spoken({ text, start, still }: { text: string; start: number; still: boolean }) {
  if (still) return <>{text} </>;
  return <>{text.split(/\s+/).map((w, i) => <span key={i} className="dl-word" style={{ "--at": `${Math.round(start + i * 62)}ms` } as CSSProperties}>{w} </span>)}</>;
}

/** Gives each new sentence its start, so a burst of sentences still reads as one unhurried voice. */
function LiveSpeech({ sentences, still }: { sentences: string[]; still: boolean }) {
  const starts = useRef<number[]>([]), free = useRef(0);
  for (let i = starts.current.length; i < sentences.length; i++) {
    const now = typeof performance === "undefined" ? 0 : performance.now(), at = Math.max(now, free.current);
    starts.current.push(at - now);
    free.current = at + sentences[i].split(/\s+/).length * 62 + 180;
  }
  return <p>{sentences.map((s, i) => <Spoken key={i} text={s} start={starts.current[i] ?? 0} still={still} />)}</p>;
}

/**
 * VISION SOURCE: the recorded facts an answer drew on, word for word as the
 * game wrote them, and how many of her sentences the record did not support.
 */
function VisionSource({ turn }: { turn: OracleTurn }) {
  const facts = turn.evidence ?? [], scrolls = turn.sources ?? [];
  if (!facts.length && !scrolls.length && !turn.withheld) return null;
  return <details className="do-source">
    <summary><span>Vision source</span><em>{facts.slice(0, 2).join(", ") || scrolls.map(s => s.title).slice(0, 2).join("; ") || `${turn.withheld === 1 ? "A sentence" : `${turn.withheld} sentences`} set aside`}</em><ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" /></summary>
    {!!facts.length && <ul>{facts.map(f => <li key={f}>{f}</li>)}</ul>}
    {!!scrolls.length && <ul className="do-scrolls" aria-label="Scrolls she read">{scrolls.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <small>{s.licence}</small></li>)}</ul>}
    {!!turn.withheld && <p>{turn.withheld === 1 ? "One sentence was" : `${turn.withheld} sentences were`} set aside: the record did not support {turn.withheld === 1 ? "it" : "them"}.</p>}
    {turn.model && !turn.mock && <p>Spoken by {turn.model}, from {scrolls.length ? (facts.length ? "your recorded rounds and the scrolls above" : "the scrolls above") : "your recorded rounds"}.</p>}
  </details>;
}

/** Pythia's mark beside her words: a laurel in a gold ring. */
function Medallion() {
  return <span className="do-medallion" aria-hidden="true"><LaurelBranch size={22} /><LaurelBranch size={22} flip /></span>;
}

function Turn({ turn }: { turn: OracleTurn }) {
  if (turn.role === "player") return <li className="do-msg do-me"><div className="do-bubble"><span className="do-avatar" aria-hidden="true"><User size={17} strokeWidth={1.6} /></span><p>{turn.text}</p></div></li>;
  return <li className="do-msg do-her" data-kind={turn.kind}>
    <Medallion />
    <div className="do-bubble">
      <span className="sr-only">Pythia: </span>
      <p>{turn.text}</p>
      {turn.mock && <p className="do-test">Test mode. No model wrote this.</p>}
      <VisionSource turn={turn} />
    </div>
  </li>;
}

const dayOf = (at: number) => new Date(at).toDateString();
const dayLabel = (at: number) => (dayOf(at) === dayOf(Date.now()) ? "Today" : new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long" }));

/** A short chip for one of the game's suggested questions; the full question is its accessible name. */
function chipFor(question: string): { label: string; icon: ReactNode } {
  const s = 16, w = 1.6;
  if (/^What has changed/.test(question)) return { label: "Since I last came", icon: <History size={s} strokeWidth={w} /> };
  if (/^Why did I lose/.test(question)) return { label: "Why I lost", icon: <Swords size={s} strokeWidth={w} /> };
  if (/weaknesses/.test(question)) return { label: "My progress", icon: <TrendingDown size={s} strokeWidth={w} /> };
  if (/^How can I (overcome|prepare for)/.test(question)) return { label: "Next trial", icon: <Mountain size={s} strokeWidth={w} /> };
  if (/challenge me most/.test(question)) return { label: "Hardest trial", icon: <Compass size={s} strokeWidth={w} /> };
  return { label: question.replace(/\?$/, ""), icon: <Feather size={s} strokeWidth={w} /> };
}

type Mode = "checking" | "silent" | "listening" | "thinking" | "speaking" | "ready";

/** Listening, thinking, speaking: a small living mark and a few words. */
function Presence({ mode, text }: { mode: Mode; text: string }) {
  return <p className="do-presence" data-mode={mode} role="status">
    <span className="do-presence-mark" aria-hidden="true">{mode === "speaking" ? <><i /><i /><i /><i /></> : mode === "thinking" ? <><i /><i /><i /></> : <i />}</span>
    <span>{text}</span>
  </p>;
}

export function OracleConversation({ turns, live, stage, greeting, error, state, suggestions, still, heading, voice, expanded, speaking, onExpand, onAsk, onProphecy, onJournal, onRetry, onCancel, onCheck, onSettings, onListening, inputRef }: {
  turns: OracleTurn[];
  live: LiveAnswer | null;
  stage: OracleStage | null;
  /** What is under way is her own greeting, which a question may interrupt. */
  greeting: boolean;
  error: { text: string; retry: boolean } | null;
  state: OracleState;
  suggestions: string[];
  still: boolean;
  heading: ReactNode;
  voice: ReactNode;
  /** Phones: the conversation fills the screen. */
  expanded: boolean;
  /** Pythia's voice is sounding. */
  speaking: boolean;
  onExpand: (on: boolean) => void;
  onAsk: (question: string) => void;
  onProphecy: () => void;
  onJournal: () => void;
  onRetry: () => void;
  onCancel: () => void;
  onCheck: () => void;
  onSettings: () => void;
  onListening: (on: boolean) => void;
  inputRef: MutableRefObject<HTMLTextAreaElement | null>;
}) {
  const [question, setQuestion] = useState(""), [issue, setIssue] = useState("");
  const log = useRef<HTMLOListElement>(null), stuck = useRef(true);
  const ready = state.status === "ready", busy = stage !== null, held = busy && !greeting;
  const spoken = useSpokenQuestion(text => setQuestion(q => `${q} ${text}`.trim().slice(0, QUESTION_MAX)), setIssue);
  const listening = spoken.state === "starting" || spoken.state === "listening";
  useEffect(() => { onListening(listening); }, [listening]);

  // The newest line stays in view, unless the player has scrolled up to read.
  useLayoutEffect(() => {
    const el = log.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [turns.length, live?.sentences.length, busy, error, expanded]);
  // The box grows with the question, up to three lines.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = question ? "auto" : "";
    if (question) el.style.height = `${Math.min(el.scrollHeight, 92)}px`;
  }, [question, inputRef]);

  function send(text: string) {
    const q = text.trim();
    if (q.length < 2 || held || !ready) return;
    spoken.cancel();
    setQuestion(""); setIssue(""); stuck.current = true;
    onAsk(q.slice(0, QUESTION_MAX));
  }

  const mode: Mode = state.status === "checking" ? "checking" : state.status === "silent" ? "silent" : listening ? "listening" : stage ? "thinking" : live || speaking ? "speaking" : "ready";
  const words: Record<Mode, string> = { checking: "Seeking the Oracle", silent: "Silent", listening: "Hearing you", thinking: stage ? STAGE_WORDS[stage] : "Thinking", speaking: "Speaking", ready: "Listening" };
  let day = "";
  return <section className="gl do-panel" data-expanded={expanded || undefined} aria-label="Conversation with Pythia">
    <header className="do-head">
      <button type="button" className="dl-grip do-grip" aria-expanded={expanded} aria-label={expanded ? "Show the temple" : "Expand the conversation"} onClick={() => onExpand(!expanded)}><i /></button>
      <div className="do-title">{heading}<i className="do-rule" aria-hidden="true" /><Presence mode={mode} text={words[mode]} /></div>
      <div className="do-tools">{voice}<button type="button" className="gl-icon" onClick={onJournal} aria-label="Consult journal" title="Consult journal"><BookOpen size={19} strokeWidth={1.5} /></button></div>
    </header>

    {state.status === "silent" && <div className="gl-banner do-banner" data-tone="err" role="status"><i className="gl-dot" aria-hidden="true" />
      <p><b>The Oracle is silent.</b> {state.message}</p>
      <button type="button" className="gl-icon" onClick={onCheck} aria-label="Check the connection again" title="Check again"><RefreshCw size={16} strokeWidth={1.7} /></button>
      <button type="button" className="gl-icon" onClick={onSettings} aria-label="AI settings" title="AI settings"><Settings2 size={16} strokeWidth={1.7} /></button>
    </div>}
    {state.status === "checking" && <div className="gl-banner do-banner" role="status"><i className="gl-dot" data-tone="ai" aria-hidden="true" /><p>Seeking the Oracle…</p></div>}

    <ol ref={log} className="do-log" role="log" aria-live="polite" aria-relevant="additions" tabIndex={0} aria-label="What has been said" onScroll={e => { const el = e.currentTarget; stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
      {turns.map(t => {
        const label = dayOf(t.at) !== day ? dayLabel(t.at) : null;
        day = dayOf(t.at);
        return [label && turns.length > 1 ? <li key={`d-${t.id}`} className="do-day"><span>{label}</span></li> : null, <Turn key={t.id} turn={t} />];
      })}
      {live && <li className="do-msg do-her" data-live data-kind={live.kind} aria-hidden="true"><Medallion /><div className="do-bubble"><LiveSpeech sentences={live.sentences} still={still} /></div></li>}
      {busy && !live && <li className="do-msg do-her do-thinking" aria-hidden="true"><Medallion /><div className="do-bubble"><span className="do-dots"><i /><i /><i /></span><em>{STAGE_WORDS[stage]}</em></div></li>}
      {error && <li className="do-msg"><div className="gl-banner" data-tone="err" role="alert"><i className="gl-dot" aria-hidden="true" /><p>{error.text}</p>{error.retry && <button type="button" className="gl-btn" onClick={onRetry}><RefreshCw size={14} strokeWidth={1.7} aria-hidden="true" />Ask again</button>}</div></li>}
      {state.status === "silent" && turns.length === 0 && <li className="do-empty"><p>Pythia speaks only through a connected AI model. Your journal and your record are still here.</p><button type="button" className="gl-btn" onClick={onJournal}><BookOpen size={16} strokeWidth={1.5} />Open your record</button></li>}
    </ol>

    <footer className="do-foot">
      {ready && !busy && !question && <ul className="do-chips" aria-label="Questions you might ask">
        {suggestions.slice(0, 2).map(s => { const c = chipFor(s); return <li key={s}><button type="button" className="gl-chip" onClick={() => send(s)} aria-label={s} title={s}>{c.icon}{c.label}</button></li>; })}
        <li><button type="button" className="gl-chip" disabled={held} onClick={onProphecy}><Sparkles size={16} strokeWidth={1.6} />Prophecy</button></li>
      </ul>}
      {issue && <p className="do-issue" role="status">{issue}</p>}
      <form className="do-composer" data-off={!ready || undefined} data-listening={listening || undefined} onSubmit={e => { e.preventDefault(); send(question); }}>
        <label className="sr-only" htmlFor="dl-question">Your question for Pythia</label>
        <textarea id="dl-question" ref={inputRef} rows={1} value={question} maxLength={QUESTION_MAX} disabled={!ready} placeholder={ready ? (listening ? "Listening…" : "Speak to Pythia…") : "The Oracle cannot answer now"}
          onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(question); } }} />
        <MicButton state={spoken.state} method={spoken.method} disabled={!ready || held} onClick={() => { setIssue(""); spoken.toggle(); }} />
        {busy && !(greeting && question.trim().length > 1) ? <button type="button" className="do-send" data-stop aria-label="Withdraw the question" title="Withdraw the question" onClick={onCancel}><span className="do-send-stop" /></button>
          : <button type="submit" className="do-send" aria-label="Ask Pythia" disabled={!ready || question.trim().length < 2}><Send size={19} strokeWidth={1.8} /></button>}
      </form>
      <button type="button" className="do-journal" onClick={onJournal}><BookOpen size={17} strokeWidth={1.5} /><span>Consult journal</span></button>
    </footer>
  </section>;
}
