"use client";
/**
 * The AI Lab: the rivals' minds, shown from what they actually recorded.
 *
 * Live demo: pick an encounter and a difficulty, run it, and the lab keeps
 * every decision the rival made, the scores it gave each option, what
 * happened, and where you spent the run. Your last 5: every trial's five
 * most recent rounds (kept in MongoDB) and the adaptive pressure they set for
 * the next round. Models & metrics: the models the
 * game uses, their connection and measured speed, and charts drawn from
 * recorded rounds. Nothing on either page is estimated or invented: where
 * nothing has been measured yet, it says so.
 */
import { ArrowLeft, ChevronLeft, ChevronRight, Crosshair, FlaskConical, History, ListOrdered, Play, Shield, Sparkles, Trash2, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { adaptivePlan, difficultyNames, trials, type Difficulty, type TrialId } from "../../../lib/arcade/arcade";
import { aiRuntimeOf, createGame } from "../../../lib/arcade/arcade-runtime";
import { PLAN_EFFECTS } from "../../../lib/ai/feeds";
import { DIFFICULTIES, type LabSettings } from "../../../lib/ai/lab";
import type { LabStore } from "../../../lib/ai/lab-store";
import type { RunTrace } from "../../../lib/ai/lab-trace";
import { envSrc } from "../../../lib/cinema/art";
import type { OracleMemory } from "../../../lib/delphi/memory";
import { TrialArtwork } from "../../farshore-art";
import { InfoTip, Segmented, Switch } from "../../glass/glass";
import { HBars, Heatmap, Timeline, outcomeTone } from "./charts";
import { LabMetrics, type ModelInfo } from "./lab-metrics";
import { LabDifficulty } from "./lab-difficulty";
import { LabHistory } from "./lab-history";
import type { AttemptStore } from "../../../lib/arcade/attempt-store";
import { GlassButton, GlassLayers } from "../../glass/liquid";

export type LabTab = "live" | "curve" | "history" | "models";

const SHORT: Record<TrialId, string> = { lotus: "Lotus-Eaters", cyclops: "Cyclops' Cave", aeolus: "Aeolus", circe: "Circe", sirens: "Sirens", scylla: "Scylla", calypso: "Calypso", bow: "Ithaca" };
const OUTCOME_WORDS: Record<string, string> = { hit: "Landed", dodged: "Dodged", blocked: "Blocked", correct: "Forecast right", wrong: "Forecast wrong", expired: "Expired", scored: "Scored" };
const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`;
const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** The algorithm each difficulty runs, read from a freshly made engine; null for rivals without a decision recorder. */
function algorithms(trial: TrialId, seed: number): Record<Difficulty, string> | null {
  try {
    const out = {} as Record<Difficulty, string>;
    for (const d of DIFFICULTIES) {
      const rt = aiRuntimeOf(createGame(trial, d, adaptivePlan(trial), false, seed));
      if (!rt) return null;
      out[d] = rt.algorithm;
    }
    return out;
  } catch { return null; }
}

function DecisionInspector({ trace, index, onIndex, trial, rival, algo, difficulty }: { trace: RunTrace | null; index: number; onIndex: (i: number) => void; trial: TrialId; rival: string; algo: Record<Difficulty, string> | null; difficulty: Difficulty }) {
  const d = trace?.decisions[index];
  if (!trace || !d) {
    const effects = PLAN_EFFECTS[trial];
    return <div className="lab-inspector lab-inspector-empty">
      <h3>{trace ? `${rival} made no recorded decisions` : "No decision recorded yet"}</h3>
      {trace?.heat && <p>The run’s heatmap is available.</p>}
      {(algo || effects) && <details className="lab-rules"><summary>Rival rules</summary>
        {algo && <ul className="lab-algos" aria-label="Algorithm by difficulty">{DIFFICULTIES.map(d => <li key={d} data-on={d === difficulty || undefined}><b>{difficultyNames[d]}</b>{algo[d]}</li>)}</ul>}
        {effects && Object.entries(effects).map(([k, v]) => <p key={k}><em>{k}</em> {v}</p>)}
      </details>}
    </div>;
  }
  // A rival leaves an option it cannot prove fair on the list with a sentinel score: shown as withheld, never as a bar.
  const unfair = (c: { action: string; score: number }) => c.score <= -999 || (c.action.startsWith("plan:") && c.score < 0);
  const nice = (a: string) => a.replace(/^([a-z]+):/i, "$1 ").replace(/^./, ch => ch.toUpperCase());
  const withheld = d.candidates.filter(unfair).length;
  return <div className="lab-inspector">
    <header className="lab-inspector-head">
      <span>Decision {index + 1} of {trace.decisions.length}<small>{clock(d.at)} into the run</small></span>
      <span className="lab-steppers">
        <button type="button" className="gl-icon" aria-label="Previous decision" disabled={index === 0} onClick={() => onIndex(index - 1)}><ChevronLeft size={18} /></button>
        <button type="button" className="gl-icon" aria-label="Next decision" disabled={index >= trace.decisions.length - 1} onClick={() => onIndex(index + 1)}><ChevronRight size={18} /></button>
      </span>
    </header>
    <ol className="lab-decision-path" aria-label="Decision path">
      <li><span>Readings</span><b>{d.readings.length}</b></li>
      <li><span>Options</span><b>{d.candidates.length}</b></li>
      <li><span>Chosen action</span><b>{d.action}</b></li>
    </ol>
    <div className="lab-tags">
      {d.outcome ? <span className="lab-tag" data-tone={outcomeTone(d.outcome)}><i />{OUTCOME_WORDS[d.outcome] ?? d.outcome}{d.outcomeNote ? `: ${d.outcomeNote}` : ""}</span> : <span className="lab-tag" data-tone="pending"><i />No outcome recorded</span>}
      {typeof d.confidence === "number" && <span className="lab-tag" data-tone="ai"><i />Forecast {Math.round(d.confidence * 100)}%</span>}
      {d.chooser && <span className="lab-tag">{d.chooser === "game" ? "Game’s rules chose" : "Model chose"}</span>}
    </div>
    <h4>Options it scored{withheld ? <small> · {withheld} withheld as unfair</small> : null}</h4>
    <HBars label="Candidate scores" rows={d.candidates.map((c, i) => ({ id: `${i}-${c.action}`, label: nice(c.action), value: c.score, chosen: c.chosen, muted: unfair(c), note: c.note }))} format={v => v.toFixed(1)} />
    {d.readings.length > 0 && <dl className="lab-readings">{d.readings.map(r => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>}
    <details className="lab-rules"><summary>Decision details</summary><p className="lab-reason">{d.reason}</p><p className="lab-algo">{d.algorithm}</p></details>
  </div>;
}

function LiveDemo({ settings, onSettings, store, locked, onLaunch, onClear }: { settings: LabSettings; onSettings: (s: LabSettings) => void; store: LabStore; locked?: string; onLaunch: (d: Difficulty) => void; onClear: (trial: TrialId) => void }) {
  const trial = trials.find(t => t.id === settings.trial)!;
  const algo = useMemo(() => algorithms(settings.trial, settings.seed), [settings.trial, settings.seed]);
  const forTrial = store.traces.filter(t => t.trial === settings.trial);
  const trace = [...forTrial].reverse().find(t => t.difficulty === settings.difficulty) ?? forTrial.at(-1) ?? null;
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex(Math.max(0, (trace?.decisions.length ?? 1) - 1)); }, [trace?.id]);
  const runs = store.runs.filter(r => r.trial === settings.trial);
  const picker = useRef<HTMLDivElement>(null);
  const move = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = trials[(i + step + trials.length) % trials.length];
    onSettings({ ...settings, trial: next.id });
    requestAnimationFrame(() => picker.current?.querySelector<HTMLElement>(`[data-trial="${next.id}"]`)?.focus());
  };

  return <div className="lab-live">
    <div ref={picker} className="lab-picker" role="radiogroup" aria-label="Encounter">
      {trials.map((t, i) => <button key={t.id} type="button" role="radio" data-trial={t.id} aria-checked={settings.trial === t.id} tabIndex={settings.trial === t.id ? 0 : -1} className="lab-thumb" onKeyDown={e => move(e, i)} onClick={() => onSettings({ ...settings, trial: t.id })}>
        <TrialArtwork id={t.id} /><span>{SHORT[t.id]}</span>
      </button>)}
    </div>

    <div className="lab-main">
      <div className="lab-stage gl-thin">
        <img className="lab-stage-art" src={envSrc(settings.trial)} alt="" draggable={false} />
        <div className="lab-stage-head">
          <h2>{trial.title}</h2>
          <p>{trial.character}{algo ? <> plays <b>{algo[settings.difficulty]}</b> on {difficultyNames[settings.difficulty]}</> : " follows its engine’s rules and the game’s chosen tactic"}</p>
        </div>
        {trace ? <div className="lab-stage-foot">
          <div className="lab-run-facts">
            <span><b>{trace.decisions.length}</b> decisions</span>
            <span><b>{secs(trace.elapsed)}</b> survived</span>
            <span><b>{trace.won === null ? "Unfinished" : trace.won ? "Cleared" : "Stopped"}</b> on {difficultyNames[trace.difficulty]}</span>
            <span><b>{trace.score.toLocaleString()}</b> score</span>
          </div>
          {trace.decisions.length > 0 && <Timeline label="Decisions in this run" items={trace.decisions.map(d => ({ id: d.id, at: d.at, outcome: d.outcome, title: `${clock(d.at)} ${d.action}` }))} duration={trace.elapsed} selected={Math.min(index, trace.decisions.length - 1)} onSelect={setIndex} />}
          {trace.decisions.length > 0 && <p className="lab-legend"><span data-tone="good"><i />Avoided</span><span data-tone="bad"><i />Landed</span><span data-tone="ai"><i />Forecast right</span><span data-tone="muted"><i />No effect</span><span data-tone="pending"><i />Unresolved</span></p>}
        </div> : <div className="lab-stage-empty"><p>No run of {trial.title} recorded yet.</p></div>}
        {trace?.heat && <figure className="lab-heat gl-thin"><figcaption>{trace.heat.title}<InfoTip align="end" text={trace.heat.kind === "lanes" ? (trace.heat.unit === "ms" ? "Share of the run you spent in each lane, measured every engine step." : "Notes you missed in each lane, as the engine counted them.") : "How often you stepped onto each cell of the garden."} /></figcaption><Heatmap heat={trace.heat} /></figure>}
      </div>
      <DecisionInspector trace={trace} index={Math.min(index, Math.max(0, (trace?.decisions.length ?? 1) - 1))} onIndex={setIndex} trial={settings.trial} rival={trial.character} algo={algo} difficulty={settings.difficulty} />
    </div>

    <div className="lab-controls">
      <Segmented label="Difficulty" value={settings.difficulty} onChange={d => onSettings({ ...settings, difficulty: d })} options={DIFFICULTIES.map(d => ({ id: d, label: difficultyNames[d] }))} className="lab-diff" />
      <label className="lab-switch"><Switch on={settings.seeded} onChange={() => onSettings({ ...settings, seeded: !settings.seeded })} label="Seeded comparison" /><span>Same layout<InfoTip text="Hold one seeded layout across all three difficulties, so any difference you see comes from the rival." /></span></label>
      <label className="lab-switch"><Switch on={settings.showPrediction} onChange={() => onSettings({ ...settings, showPrediction: !settings.showPrediction })} label="Show predictions" /><span><Crosshair size={15} strokeWidth={1.6} />Predictions<InfoTip text="Draws the rival's forecast on the playfield. It never changes how the rival plays." /></span></label>
      <label className="lab-switch"><Switch on={settings.showHistory} onChange={() => onSettings({ ...settings, showHistory: !settings.showHistory })} label="Show player history" /><span><History size={15} strokeWidth={1.6} />History<InfoTip text="Shows the trail the rival has been recording about you." /></span></label>
      {runs.length > 0 && <button type="button" className="gl-link lab-clear" onClick={() => onClear(settings.trial)}><Trash2 size={15} strokeWidth={1.6} />Clear runs</button>}
      <span className="lab-run">
        {locked && <span className="lab-locked" role="status">{locked}</span>}
        <GlassButton variant="primary" className="lab-run-btn" disabled={!!locked} onClick={() => onLaunch(settings.difficulty)}><Play size={18} fill="currentColor" />Run demo</GlassButton>
      </span>
    </div>
  </div>;
}

export function AILab({ tab, onTab, settings, onSettings, store, memory, attempts, difficulty, model, modelFree, hosted = false, locked, onLaunch, onClear, onMeasure, corner, headingRef, onBack }: {
  tab: LabTab;
  onTab: (t: LabTab) => void;
  settings: LabSettings;
  onSettings: (s: LabSettings) => void;
  store: LabStore;
  memory: OracleMemory;
  /** The player's last five rounds of every trial. */
  attempts: AttemptStore;
  /** The player's chosen difficulty: the pressure shown first. */
  difficulty: Difficulty;
  model: ModelInfo;
  modelFree: boolean;
  /** The online edition: no language model, so no model status and no model card; the game's own AI is all here. */
  hosted?: boolean;
  locked?: string;
  onLaunch: (d: Difficulty) => void;
  onClear: (trial: TrialId) => void;
  onMeasure: () => Promise<string | null>;
  corner: ReactNode;
  headingRef: RefObject<HTMLElement | null>;
  onBack: () => void;
}) {
  const [historyDifficulty, setHistoryDifficulty] = useState<Difficulty>(difficulty);
  const tone = modelFree ? "warn" : model.status === "online" ? "ok" : model.status === "checking" ? "ai" : "err";
  const word = modelFree ? "Playing without AI" : model.status === "online" ? "Model online" : model.status === "checking" ? "Checking the model" : "Model offline";
  return <main className="cn-screen lab-screen">
    <header className="cn-topbar lab-top">
      <button type="button" className="cn-wordmark" onClick={onBack} aria-label="Back"><ArrowLeft size={20} strokeWidth={1.4} /><i aria-hidden="true" /><span>Farshore</span></button>
      {corner}
    </header>
    <div className="lab-title">
      <h1 ref={headingRef as RefObject<HTMLHeadingElement>} tabIndex={-1}><FlaskConical size={26} strokeWidth={1.3} aria-hidden="true" />AI Lab</h1>
      {!hosted && <span className="lab-status" data-tone={tone}><i className="gl-dot" aria-hidden="true" />{word}{model.status === "online" && model.commentary ? <small>{model.commentary}</small> : null}</span>}
      <Segmented label="AI Lab sections" value={tab} onChange={onTab} options={[{ id: "live", label: <><Sparkles size={15} strokeWidth={1.6} />Live demo</> }, { id: "curve", label: <><TrendingUp size={15} strokeWidth={1.6} />Difficulty</> }, { id: "history", label: <><ListOrdered size={15} strokeWidth={1.6} />Your last 5</> }, { id: "models", label: <><Shield size={15} strokeWidth={1.6} />Models & metrics</> }]} className="lab-tabs" />
    </div>
    <section className="gl lab-panel" data-glass="readable" data-lg="readable" aria-label={tab === "live" ? "Live demonstration" : tab === "curve" ? "Difficulty by stage" : tab === "history" ? "Your last five rounds" : "Models and metrics"}>
      {/* READABLE glass: charts and recorded data sit on the calmest field. */}
      <GlassLayers preset="readable" />
      {tab === "live"
        ? <LiveDemo settings={settings} onSettings={onSettings} store={store} locked={locked} onLaunch={onLaunch} onClear={onClear} />
        : tab === "curve" ? <LabDifficulty trial={settings.trial} onTrial={t => onSettings({ ...settings, trial: t })} memory={memory} />
        : tab === "history" ? <LabHistory trial={settings.trial} onTrial={t => onSettings({ ...settings, trial: t })} attempts={attempts} difficulty={historyDifficulty} onDifficulty={setHistoryDifficulty} />
        : <LabMetrics trial={settings.trial} onTrial={t => onSettings({ ...settings, trial: t })} store={store} memory={memory} model={model} modelFree={modelFree} hosted={hosted} onMeasure={onMeasure} />}
    </section>
  </main>;
}
