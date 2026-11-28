"use client";
import { ArrowRight, ChevronDown, RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from "react";
import { STAGE_WORDS, type OracleStage } from "../../lib/delphi/client";
import type { OracleTurn } from "../../lib/delphi/types";
import { FrameCorner, RitualDial } from "./ornaments";
import { MicButton, useSpokenQuestion } from "./oracle-voice-controls";

/** The answer being spoken now: its checked sentences so far. */
export type LiveAnswer = { kind: "greeting" | "answer"; sentences: string[] };
export type OracleState =
  | { status: "checking" }
  | { status: "silent"; message: string }
  | { status: "ready"; testMode: boolean };

const QUESTION_MAX = 300;
const STAGE_INDEX: Record<OracleStage, 1 | 2 | 3> = { consulting: 1, interpreting: 2, revealing: 3 };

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
  return <details className="dl-source">
    <summary><span>Vision source</span><em>{facts.slice(0, 2).join(", ") || scrolls.map(s => s.title).slice(0, 2).join("; ") || `${turn.withheld === 1 ? "A sentence" : `${turn.withheld} sentences`} set aside`}</em><ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" /></summary>
    {!!facts.length && <ul>{facts.map(f => <li key={f}>{f}</li>)}</ul>}
    {!!scrolls.length && <ul className="dl-scrolls" aria-label="Scrolls she read">{scrolls.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <small>{s.licence}</small></li>)}</ul>}
    {!!turn.withheld && <p>{turn.withheld === 1 ? "One sentence was" : `${turn.withheld} sentences were`} set aside: the record did not support {turn.withheld === 1 ? "it" : "them"}.</p>}
    {turn.model && !turn.mock && <p>Spoken by {turn.model}, from {scrolls.length ? (facts.length ? "your recorded rounds and the scrolls above" : "the scrolls above") : "your recorded rounds"}.</p>}
  </details>;
}

function Turn({ turn }: { turn: OracleTurn }) {
  if (turn.role === "player") return <li className="dl-turn dl-asked"><p>{turn.text}</p></li>;
  return <li className="dl-turn dl-told" data-kind={turn.kind}>
    <span className="sr-only">Pythia: </span>
    <p>{turn.text}</p>
    {turn.mock && <p className="dl-test">Test mode. No model wrote this.</p>}
    <VisionSource turn={turn} />
  </li>;
}

const dayOf = (at: number) => new Date(at).toDateString();
const dayLabel = (at: number) => (dayOf(at) === dayOf(Date.now()) ? "Today" : new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long" }));

export function OracleConversation({ turns, live, stage, greeting, error, state, suggestions, still, heading, voice, expanded, recorded, onExpand, onAsk, onProphecy, onJournal, onRetry, onCancel, onCheck, onSettings, onListening, inputRef }: {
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
  /** Facts already recorded, shown plainly (never as her speech) while she cannot speak. */
  recorded: string[];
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
    // Empty, it is one line whatever the placeholder does while the fonts load.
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

  const status = state.status === "checking" ? "Seeking the Oracle" : state.status === "silent" ? "The Oracle is silent" : listening ? "The Oracle hears you" : stage ? STAGE_WORDS[stage] : live ? "The Oracle speaks" : "The Oracle is listening";
  let day = "";
  return <section className="dl-panel" data-expanded={expanded || undefined} aria-label="Conversation with Pythia">
    <FrameCorner className="dl-corner" /><FrameCorner className="dl-corner" /><FrameCorner className="dl-corner" /><FrameCorner className="dl-corner" />
    <header className="dl-panel-head">
      <button type="button" className="dl-grip" aria-expanded={expanded} aria-label={expanded ? "Show the temple" : "Expand the conversation"} onClick={() => onExpand(!expanded)}><i /></button>
      <div>{heading}<p className="dl-status" role="status" data-busy={busy || undefined}>{status}</p></div>
      {voice}
    </header>

    <ol ref={log} className="dl-log" role="log" aria-live="polite" aria-relevant="additions" tabIndex={0} aria-label="What has been said" onScroll={e => { const el = e.currentTarget; stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
      {turns.map(t => {
        const label = dayOf(t.at) !== day ? dayLabel(t.at) : null;
        day = dayOf(t.at);
        return [label && turns.length > 1 ? <li key={`d-${t.id}`} className="dl-day"><span>{label}</span></li> : null, <Turn key={t.id} turn={t} />];
      })}
      {live && <li className="dl-turn dl-told" data-live data-kind={live.kind} aria-hidden="true"><LiveSpeech sentences={live.sentences} still={still} /></li>}
      {error && <li className="dl-notice" role="alert"><p>{error.text}</p>{error.retry && <button type="button" className="dl-link" onClick={onRetry}><RefreshCw size={13} strokeWidth={1.7} aria-hidden="true" />Ask again</button>}</li>}
      {state.status === "silent" && <li className="dl-notice">
        <p>{state.message}</p>
        <p className="dl-notice-sub">Pythia speaks only through a connected AI model. Your journal and your record are still here.</p>
        {recorded.length > 0 && <div className="dl-recorded"><b>Your record</b><ul>{recorded.map(r => <li key={r}>{r}</li>)}</ul></div>}
        <span className="dl-notice-actions"><button type="button" className="dl-link" onClick={onCheck}><RefreshCw size={13} strokeWidth={1.7} aria-hidden="true" />Check again</button><button type="button" className="dl-link" onClick={onSettings}>AI settings</button></span>
      </li>}
    </ol>

    <footer className="dl-foot">
      {/* On phones the ritual is shown here; on wide screens it is shown in the temple. */}
      {busy && <div className="dl-ritual dl-ritual-inline"><RitualDial stage={STAGE_INDEX[stage]} size={34} /><span>{STAGE_WORDS[stage]}</span></div>}
      {ready && !busy && !question && suggestions.length > 0 && <ul className="dl-suggest" aria-label="Questions you might ask">{suggestions.map(s => <li key={s}><button type="button" onClick={() => send(s)}>{s}</button></li>)}</ul>}
      {issue && <p className="dl-issue" role="status">{issue}</p>}
      <form className="dl-composer" data-off={!ready || undefined} onSubmit={e => { e.preventDefault(); send(question); }}>
        <label className="sr-only" htmlFor="dl-question">Your question for Pythia</label>
        <textarea id="dl-question" ref={inputRef} rows={1} value={question} maxLength={QUESTION_MAX} disabled={!ready} placeholder={ready ? (listening ? "Listening…" : "Ask about your voyage…") : "The Oracle cannot answer now"}
          onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(question); } }} />
        <MicButton state={spoken.state} method={spoken.method} disabled={!ready || held} onClick={() => { setIssue(""); spoken.toggle(); }} />
        <i className="dl-composer-rule" aria-hidden="true" />
        {busy && !(greeting && question.trim().length > 1) ? <button type="button" className="dl-send" aria-label="Withdraw the question" title="Withdraw the question" onClick={onCancel}><span className="dl-send-stop" /></button>
          : <button type="submit" className="dl-send" aria-label="Ask Pythia" disabled={!ready || question.trim().length < 2}><ArrowRight size={22} strokeWidth={1.6} /></button>}
      </form>
      <div className="dl-actions">
        <button type="button" className="dl-btn" disabled={!ready || held} onClick={onProphecy}>Ask for a prophecy</button>
        <button type="button" className="dl-btn" onClick={onJournal}>Consult journal</button>
      </div>
    </footer>
  </section>;
}
