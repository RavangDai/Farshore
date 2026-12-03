"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Check, Loader2, RefreshCw, Search, ShieldCheck, Shuffle, Sparkles, X, ScrollText } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { OracleQuestion, OracleState } from "../../lib/ai/oracle";
import { trials, type TrialId } from "../../lib/arcade/arcade";
import { uiSound } from "../../lib/audio/ui-bus";
import { FADED, GLASS_SPRING, SHOWN } from "../glass/glass";
import { GlassButton, GlassLayers } from "../glass/liquid";
import type { CSSProperties } from "react";

/**
 * The Oracle's Key: the question that opens an encounter.
 *
 * A golden key, the question, and four answers. Once the player answers,
 * the key turns (or does not), with the explanation and the quoted evidence.
 * "Sources" holds every passage the question was written from, with its
 * citation, licence and link; "Why this question?" lays out the
 * retrieval-augmented generation behind it: the facet, the search, what was
 * left out as recently asked, the rerank, the passages chosen, the model that
 * wrote the question, every check the server made, and the shuffle.
 */

type Props = {
  trialTitle: string;
  /** The trial the key opens, for its chapter line. */
  trialId?: TrialId;
  state: OracleState;
  onSolved: () => void;
  /** Every answer, right or wrong, for the round report. */
  onAnswer?: (item: OracleQuestion, picked: number) => void;
  onEnter: () => void;
  onAgain: () => void;
  onClose: (answeredWrong: boolean) => void;
};

const LETTERS = ["A", "B", "C", "D"];
const pct = (v: number | null) => (v === null ? "—" : v.toFixed(2));

/** The passage with the quoted evidence marked, when it can be found as written. */
function Passage({ item }: { item: OracleQuestion }) {
  const text = item.source.text, at = text.toLowerCase().indexOf(item.evidence.toLowerCase().replace(/^[“"]|[”"]$/g, ""));
  if (at < 0) return <p className="gk-passage">{text}</p>;
  const end = at + item.evidence.replace(/^[“"]|[”"]$/g, "").length;
  return <p className="gk-passage">{text.slice(0, at)}<mark>{text.slice(at, end)}</mark>{text.slice(end)}</p>;
}

/** Where a passage comes from, as a reader would cite it. */
export function citation(source: Pick<OracleQuestion["source"], "kind" | "ref" | "work" | "section">) {
  if (source.kind === "odyssey") return `Homer, Odyssey, ${source.ref} (Butler)`;
  if (source.kind === "reference") return `${source.work}${source.section && source.section !== "Introduction" ? `, ${source.section}` : ""}`;
  return source.ref;
}

/** The golden key: a meander bow, a fluted shaft, a toothed bit. It glints, and turns when the answer is right. */
export function GoldenKey({ state }: { state: "idle" | "waiting" | "turned" | "refused" }) {
  return <div className="gk-key" data-state={state} aria-hidden="true">
    <span className="gk-key-halo" />
    <span className="gk-key-burst" />
    <svg viewBox="0 0 120 300" className="gk-key-art">
      <defs>
        <linearGradient id="gk-metal" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8a5f28" /><stop offset=".28" stopColor="#e9c57c" /><stop offset=".5" stopColor="#fff1c6" /><stop offset=".7" stopColor="#d6a858" /><stop offset="1" stopColor="#7a5223" />
        </linearGradient>
        <linearGradient id="gk-metal-v" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbe6b0" /><stop offset=".5" stopColor="#d9ad5e" /><stop offset="1" stopColor="#94672c" />
        </linearGradient>
        <linearGradient id="gk-glint" x1="0" y1="0" x2="1" y2="1">
          <stop offset=".38" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".85" /><stop offset=".62" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="gk-mask"><g fill="#fff">
          <path d="M60 8a42 42 0 1 1 0 84a42 42 0 1 1 0-84Zm0 16a26 26 0 1 0 0 52a26 26 0 1 0 0-52Z" fillRule="evenodd" />
          <rect x="52" y="88" width="16" height="190" rx="5" />
          <path d="M68 214h30v12H82v10h16v12H82v10h-14Z" />
        </g></mask>
      </defs>
      {/* Bow: a ring with an inner meander. */}
      <path d="M60 8a42 42 0 1 1 0 84a42 42 0 1 1 0-84Zm0 16a26 26 0 1 0 0 52a26 26 0 1 0 0-52Z" fillRule="evenodd" fill="url(#gk-metal-v)" />
      <circle cx="60" cy="50" r="34" fill="none" stroke="#6e4a1e" strokeOpacity=".55" strokeWidth="1" />
      <path d="M44 50h6v-6h8v12h-8M76 50h-6v6h-8V44h8" fill="none" stroke="url(#gk-metal)" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="60" cy="50" r="5" fill="#fff3cf" opacity=".9" />
      {/* Collar and shaft. */}
      <rect x="46" y="88" width="28" height="10" rx="3" fill="url(#gk-metal)" />
      <rect x="52" y="96" width="16" height="182" rx="5" fill="url(#gk-metal)" />
      <path d="M57 104v166" stroke="#fff6d8" strokeOpacity=".55" strokeWidth="1.4" />
      <rect x="47" y="150" width="26" height="6" rx="2" fill="url(#gk-metal)" />
      {/* Bit. */}
      <path d="M68 214h30v12H82v10h16v12H82v10h-14Z" fill="url(#gk-metal-v)" />
      <circle cx="60" cy="282" r="9" fill="url(#gk-metal)" />
      {/* The glint that sweeps along the metal. */}
      <rect className="gk-key-glint" x="-120" y="0" width="120" height="300" fill="url(#gk-glint)" mask="url(#gk-mask)" />
    </svg>
  </div>;
}

function WhyThisQuestion({ item }: { item: OracleQuestion }) {
  const r = item.retrieval, used = new Map(r.chosen.map(c => [c.id, c.label])), lib = item.corpus;
  const labels = r.chosen.map(c => c.label);
  return (
    <details className="gl-disclosure gk-why">
      <summary><Sparkles size={16} strokeWidth={1.6} />Why this question?</summary>
      <ol className="gk-steps">
        <li>
          <h3><Search size={14} /> Retrieve</h3>
          <p>Facet: <q>{r.facet?.label ?? r.query}</q></p>
          <p className="gk-small">
            {r.facets ? `One of ${r.facets} facets of this trial, the ones you met lately skipped. ` : ""}
            {r.mode === "hybrid"
              ? `Ranked by meaning (${r.embedder} embeddings, ${Math.round(r.weights.semantic * 100)}%) and by words (BM25, ${Math.round(r.weights.keyword * 100)}%)`
              : `Ranked by words only (BM25)${r.note ? "" : ": no embedding service is connected,"}`}
            {` across ${r.pool} passages on this trial in ${r.ms} ms. `}
            {!!r.skipped && `${r.skipped} passage${r.skipped === 1 ? " was" : "s were"} left out: a recent question came from ${r.skipped === 1 ? "it" : "them"}, or from one saying the same. `}
            {r.reranker ? `The shortlist was reranked by ${r.reranker}, a cross-encoder that reads the facet and each passage together. ` : ""}
            {r.index.builtMs !== null && `Index of ${r.index.passages} passages ${r.index.cached ? "loaded from cache" : `built in ${(r.index.builtMs / 1000).toFixed(1)} s`}.`}
          </p>
          {r.note && <p className="gk-small">{r.note}</p>}
          <div className="gk-table-wrap"><table className="gk-table">
            <thead><tr><th scope="col">Passage</th><th scope="col">Meaning</th><th scope="col">Words</th><th scope="col">Score</th>{r.reranker && <th scope="col">Rerank</th>}<th scope="col">Used</th></tr></thead>
            <tbody>
              {r.candidates.map(c => (
                <tr key={c.id} data-used={used.has(c.id) || undefined} data-source={c.id === item.source.id || undefined}>
                  <th scope="row">{c.kind === "odyssey" ? `Odyssey, ${c.ref}` : c.ref}</th><td>{pct(c.semantic)}</td><td>{pct(c.keyword)}</td><td>{pct(c.score)}</td>{r.reranker && <td>{pct(c.rerank ?? null)}</td>}
                  <td>{used.get(c.id) ?? ""}{c.id === item.source.id ? " ★" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="gk-small">The best eight are kept. P1 is drawn from the top four by score; {labels.slice(1).join(" and ")} {labels.length > 2 ? "are" : "is"} chosen to be relevant but unlike it, from other works where possible (maximal marginal relevance). ★ is the passage the question came from.</p>
        </li>
        <li>
          <h3><Sparkles size={14} /> Generate</h3>
          <p className="gk-small">{item.mock
            ? "Test mode: no model was asked. The question was made by blanking one word of a line from P1, then checked like any other."
            : `${item.generation.model} wrote the question from ${labels.join(", ")} only, as JSON in a fixed schema, in ${(item.generation.ms / 1000).toFixed(1)} s (temperature ${item.generation.temperature}). It was shown your recent questions and their answers, and asked: “${item.generation.style}”`}</p>
          {item.generation.rejected?.map(x => <p key={x.attempt} className="gk-small gk-rejected"><X size={12} /> Attempt {x.attempt} set aside: {x.failed.join("; ")}.</p>)}
        </li>
        <li>
          <h3><ShieldCheck size={14} /> Verify</h3>
          <ul className="gk-checks">
            {item.checks.map(c => <li key={c.id} data-ok={c.ok}>{c.ok ? <Check size={13} /> : <X size={13} />} <b>{c.label}</b> <span>{c.detail}</span></li>)}
          </ul>
        </li>
        <li>
          <h3><Shuffle size={14} /> Shuffle</h3>
          <p className="gk-small">The server shuffled the four options. The order the model wrote them in is never shown.</p>
        </li>
      </ol>
      <p className="gk-small gk-corpus">Library: {lib.odyssey.work}, all {lib.odyssey.books} books, translated by {lib.odyssey.translator} (Project Gutenberg eBook {lib.odyssey.gutenberg}); Bulfinch&apos;s Mythology; and {lib.references.works - 1} Wikipedia articles saved at fixed revisions on {lib.references.built} (CC BY-SA 4.0); with the game&apos;s own episode notes: {lib.passages} passages in all.</p>
    </details>
  );
}

function Sources({ item, answered }: { item: OracleQuestion; answered: boolean }) {
  return <details className="gl-disclosure gk-sources">
    <summary><ScrollText size={16} strokeWidth={1.6} />Sources<span className="gk-count">{item.retrieval.chosen.length}</span></summary>
    <ol className="gk-scrolls">
      {item.retrieval.chosen.map(c => <li key={c.id} data-source={c.id === item.source.id || undefined}><b>{c.label}</b><span>{c.work} · {c.ref}</span></li>)}
    </ol>
    {answered && <>
      <p className="gk-small"><BookOpen size={13} /> The answer comes from {citation(item.source)}{item.source.kind === "reference" ? ` · ${item.source.licence}` : ""} · <a href={item.source.url} target="_blank" rel="noreferrer">{item.source.kind === "odyssey" ? "Read the book" : "Read the source"}</a></p>
      <Passage item={item} />
    </>}
  </details>;
}

export function OracleKey({ trialTitle, trialId, state, onSolved, onAnswer, onEnter, onAgain, onClose }: Props) {
  const [picked, setPicked] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const root = useRef<HTMLElement>(null), reduce = useReducedMotion();
  const item = state.status === "ready" ? state.item : null;
  const correct = item !== null && picked === item.answer;
  const index = trialId ? trials.findIndex(t => t.id === trialId) : -1;
  const book = index >= 0 ? trials[index].book : null;

  useEffect(() => { setPicked(null); }, [item?.id]);
  useEffect(() => {
    if (state.status !== "loading") return;
    const tick = () => setElapsed(Math.floor((Date.now() - state.started) / 1000));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [state]);
  // Focus follows the state: the first option, then the way forward.
  useEffect(() => { root.current?.querySelector<HTMLButtonElement>(picked === null ? ".gk-option, .gk-actions button" : ".gk-actions button")?.focus({ preventScroll: true }); }, [state.status, item?.id, picked]);

  function pick(i: number) {
    if (!item || picked !== null) return;
    setPicked(i);
    onAnswer?.(item, i);
    // The verdict is heard: a harmonic resolution, or a restrained dissonance.
    uiSound(i === item.answer ? "correct" : "wrong");
    if (i === item.answer) onSolved();
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!item || picked !== null || (e.target as HTMLElement).closest("summary, input")) return;
      const i = "1234".indexOf(e.key) >= 0 ? "1234".indexOf(e.key) : "abcd".indexOf(e.key.toLowerCase());
      if (i >= 0 && e.key.length === 1) { e.preventDefault(); pick(i); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const close = () => onClose(item !== null && picked !== null && !correct);
  const keyState = state.status === "loading" ? "waiting" : picked === null ? "idle" : correct ? "turned" : "refused";
  return (
    <div className="gl-scrim gk-scrim" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <motion.section ref={root} className="gl gk" data-lg="frosted" data-lg-fade="" role="dialog" aria-modal="true" aria-labelledby="gk-title" data-state={state.status} data-verdict={picked === null ? undefined : correct ? "correct" : "wrong"}
        initial={reduce ? FADED : { ...FADED, y: 24, scale: 0.96 }} animate={{ ...SHOWN, y: 0, scale: 1 }} transition={reduce ? { duration: 0.01 } : { ...GLASS_SPRING, "--lg-fade": { duration: 0.24, ease: "easeOut" } }}>
        {/* A pane of frosted glass: it fades through its layers, never its own opacity, which would cut its lens off from the scene. */}
        <GlassLayers preset="frosted" />
        <aside className="gk-side">
          <GoldenKey state={keyState} />
          <div className="gk-chapter">
            <span className="gk-name">The Oracle’s Key</span>
            <span className="gk-trial">{trialTitle}</span>
            {(index >= 0 || book) && <span className="gk-meta">{index >= 0 && <span>Trial {index + 1} of {trials.length}</span>}{book && <span>Odyssey, Book {book}</span>}</span>}
          </div>
        </aside>

        <div className="gk-main">
          <div className="gk-top">
            {state.status === "ready" && state.origin === "cached" && <span className="gk-origin" title="Written and checked by the model while you sailed">Written while you sailed</span>}
            {state.status === "ready" && state.origin === "repeat" && <span className="gk-origin" data-fallback title="The model is slow to answer; this question was written and checked for an earlier visit">Asked before · the model is slow</span>}
            <GlassButton className="gk-back" onClick={close}>Briefing</GlassButton>
          </div>

          {state.status === "loading" && (
            <div className="gk-wait" role="status" aria-live="polite">
              <h2 id="gk-title" className="gk-question">The Oracle consults the scrolls…</h2>
              <p className="gk-small"><Loader2 size={14} className="gl-spin" /> A question from Homer and the scholars, unlike your last · {elapsed} s{elapsed > 20 ? " · this can take a minute" : ""}</p>
              <div className="gk-options gk-ghosts" aria-hidden="true">{LETTERS.map(l => <span key={l} className="gk-ghost" />)}</div>
            </div>
          )}
          {state.status === "error" && (
            <div className="gk-wait">
              <h2 id="gk-title" className="gk-question">The Oracle is silent</h2>
              <div className="gl-banner" data-tone="err" role="alert"><i className="gl-dot" aria-hidden="true" /><p>{state.error}</p></div>
              <div className="gk-actions"><GlassButton variant="primary" onClick={onAgain}><RefreshCw size={17} />Ask again</GlassButton></div>
            </div>
          )}
          {item && (
            <>
              <div className="gk-qwrap"><h2 id="gk-title" className="gk-question" key={`q-${item.id}`} data-length={item.question.length > 170 ? "long" : item.question.length > 110 ? "mid" : undefined}>{item.question}</h2></div>
              <div className="gk-options" role="group" aria-label="Choose an answer" key={`o-${item.id}`}>
                {item.options.map((o, i) => {
                  const verdict = picked === null ? undefined : i === item.answer ? "answer" : i === picked ? "wrong" : "other";
                  // Four lenses of clear glass. The right answer, once chosen or shown, turns champagne and bends harder (success).
                  return <GlassButton
                    key={i}
                    className="gk-option"
                    data-option={i}
                    data-sfx="none"
                    data-lg-fade=""
                    data-state={verdict}
                    state={verdict === "answer" ? "success" : undefined}
                    aria-pressed={picked === i}
                    disabled={picked !== null}
                    onClick={() => pick(i)}
                    style={{ animationDelay: `${0.08 + i * 0.06}s` } as CSSProperties}
                  >
                    <kbd>{LETTERS[i]}</kbd><span className="gk-option-text">{o}</span>{verdict === "answer" && <Check className="gk-mark" size={18} />}{verdict === "wrong" && <X className="gk-mark" size={18} />}
                  </GlassButton>;
                })}
              </div>
              {picked !== null && (
                <div className="gk-verdict" aria-live="assertive" data-correct={correct}>
                  <strong>{correct ? "The gate opens." : `Not so. The answer was ${LETTERS[item.answer]}: ${item.options[item.answer]}.`}</strong>
                  <p>{item.explanation}</p>
                  <blockquote>{item.evidence}<cite>{citation(item.source)}</cite></blockquote>
                </div>
              )}
              <div className="gk-foot">
                <div className="gk-disclosures"><Sources item={item} answered={picked !== null} /><WhyThisQuestion item={item} /></div>
                <div className="gk-actions">
                  {picked === null ? <span className="gk-hint">Press A–D or 1–4</span> : correct
                    ? <GlassButton variant="primary" className="gk-enter" onClick={onEnter}>Enter the trial<ArrowRight size={18} /></GlassButton>
                    : <GlassButton variant="primary" onClick={onAgain}><RefreshCw size={17} />New question</GlassButton>}
                </div>
              </div>
            </>
          )}
        </div>
      </motion.section>
    </div>
  );
}
