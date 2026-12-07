"use client";
/**
 * Models & metrics: what the game's models are, whether they are connected,
 * how fast they really answered, and how the rivals fared, drawn only from
 * recorded rounds (the Oracle's memory of every round, AI Lab runs
 * included) and the lab's own decision logs.
 */
import { Check, Gauge, Loader2, Timer, Trophy, Waypoints, X, ShieldHalf } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { difficultyNames, trials, type Difficulty, type TrialId } from "../../../lib/arcade/arcade";
import { standardPlan } from "../../../lib/arcade/arcade";
import { DOCTRINE_ALGORITHMS, DOCTRINE_LABELS } from "../../../lib/ai/cyclops";
import { PLAN_EFFECTS } from "../../../lib/ai/feeds";
import { DIFFICULTIES } from "../../../lib/ai/lab";
import { percentiles, type LabStore } from "../../../lib/ai/lab-store";
import { actionDistribution, forecastTotals } from "../../../lib/ai/lab-trace";
import { agentStep, observe } from "../../../lib/ai/lotus-agent";
import { LOTUS_MODEL_META_URL, loadLotusPolicy } from "../../../lib/ai/lotus-onnx";
import type { OracleMemory } from "../../../lib/delphi/memory";
import type { TrialAttempt } from "../../../lib/delphi/types";
import { RACE_LAYOUTS } from "../../../lib/encounters/lotus-layouts";
import { newRace } from "../../../lib/encounters/lotus-race";
import { InfoTip, Segmented } from "../../glass/glass";
import { BarChart, HBars, LegendKey, LineChart, SERIES, outcomeTone } from "./charts";
import { GlassButton } from "../../glass/liquid";

export type ModelInfo = { status: "checking" | "online" | "offline"; message?: string; model: string | null; commentary: string | null; oracle?: string | null; embedder?: string | null; reranker?: string | null; offline?: { on: boolean } };

type Meta = {
  label: string; run: string; steps: number; seed: number; obsVersion: number; obsSize: number; exportedAt: string; sha256: string;
  validation?: { runs: number; full_rescue_rate: number; avg_rescued: number; median_finish_s: number | null; avg_hits: number };
  parity?: { observations: number; mismatches: number; maxLogitDifference: number };
};
type Bench = { runs: number; median: number; p95: number; min: number; loadMs: number | null; device: string };

/**
 * Held-out evaluation of the shipped policy and its baselines. Copied from
 * docs/ai-eval/lotus-race.md (training/evaluate_lotus.py --run ppo-v3,
 * 2026-11-12): 120 unseen gardens x three difficulties = 360 runs each.
 */
const HELD_OUT = [
  { policy: "PPO v3, the shipped rival", rate: 0.944 },
  { policy: "Guardian-aware A*", rate: 0.936 },
  { policy: "Plain A* (shortest path)", rate: 0.667 },
];

/** Times the trained policy on real garden states, on this device. Nothing is estimated. */
async function benchmark(runs = 150): Promise<Bench> {
  const t0 = performance.now();
  const policy = await loadLotusPolicy();
  const loadMs = performance.now() - t0;
  const fresh = () => newRace(RACE_LAYOUTS[0], "normal", standardPlan("lotus")).ai;
  let s = fresh();
  await policy.act(observe(s, policy.meta.obsVersion));
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const obs = observe(s, policy.meta.obsVersion);
    const a = performance.now();
    const { action } = await policy.act(obs);
    times.push(performance.now() - a);
    agentStep(s, action);
    if (s.done) s = fresh();
  }
  times.sort((x, y) => x - y);
  return { runs, median: times[Math.floor(runs / 2)], p95: times[Math.floor(runs * 0.95)], min: times[0], loadMs, device: `${navigator.hardwareConcurrency ?? "?"} logical cores, WebAssembly, one thread` };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const s1 = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)} s`;
const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);
const OUTCOME_WORDS: Record<string, string> = { hit: "Landed", dodged: "Dodged", blocked: "Blocked", correct: "Forecast right", wrong: "Forecast wrong", expired: "Expired", scored: "Scored" };

function Tile({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return <div className="lab-tile gl-thin"><span className="lab-tile-icon" aria-hidden="true">{icon}</span><span><small>{label}</small><b>{value}</b>{sub && <em>{sub}</em>}</span></div>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="lab-empty"><p>{children}</p></div>;
}

export function LabMetrics({ trial, onTrial, store, memory, model, modelFree, hosted = false, onMeasure }: { trial: TrialId; onTrial: (t: TrialId) => void; store: LabStore; memory: OracleMemory; model: ModelInfo; modelFree: boolean; /** The online edition: no language model card. */ hosted?: boolean; onMeasure: () => Promise<string | null> }) {
  const data = useSyncExternalStore(memory.subscribe, memory.snapshot, memory.snapshot);
  const [source, setSource] = useState<"lab" | "voyage">("lab"), [range, setRange] = useState<"10" | "25" | "all">("10");
  const t = trials.find(x => x.id === trial)!;

  const rounds: TrialAttempt[] = useMemo(() => {
    const all = data.attempts.filter(a => a.trial === trial && a.mode === source && a.outcome !== "abandoned" && a.seconds > 0).sort((a, b) => a.at - b.at);
    return range === "all" ? all : all.slice(-Number(range));
  }, [data.attempts, trial, source, range]);
  const traces = store.traces.filter(x => x.trial === trial);
  const decisions = traces.flatMap(x => x.decisions.map(d => ({ ...d, wall: x.startedAt + d.at, difficulty: x.difficulty })));
  const hits = forecastTotals(traces);
  const wins = rounds.filter(r => r.outcome === "won").length;
  const avg = rounds.length ? rounds.reduce((a, r) => a + r.seconds, 0) / rounds.length : null;

  const line = DIFFICULTIES.map(d => ({ id: d, label: SERIES[d].label, color: SERIES[d].color, shape: SERIES[d].shape, points: rounds.map((r, i) => ({ r, x: i + 1 })).filter(p => p.r.difficulty === d).map(p => ({ x: p.x, y: p.r.seconds, note: p.r.outcome === "won" ? "cleared" : p.r.outcome })) })).filter(s => s.points.length);
  const bars = DIFFICULTIES.map(d => {
    const of = rounds.filter(r => r.difficulty === d), mean = of.length ? of.reduce((a, r) => a + r.seconds, 0) / of.length : null;
    return { id: d, label: difficultyNames[d], value: mean, color: SERIES[d].color, shape: SERIES[d].shape, valueLabel: mean === null ? "" : s1(mean), note: of.length ? `${of.length} run${of.length === 1 ? "" : "s"}, ${pct(of.filter(r => r.outcome === "won").length / of.length)} cleared` : undefined };
  });
  const tactics = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rounds) if (r.rival?.tactic) m.set(r.rival.tactic, (m.get(r.rival.tactic) ?? 0) + 1);
    return [...m].map(([label, value]) => ({ id: label, label, value })).sort((a, b) => b.value - a.value);
  }, [rounds]);
  const actions = actionDistribution(decisions).slice(0, 6);

  return <div className="lab-metrics">
    <div className="lab-filters">
      <label className="lab-select gl-input"><span className="sr-only">Encounter</span><select value={trial} onChange={e => onTrial(e.target.value as TrialId)}>{trials.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select><svg className="gl-chev" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg></label>
      <Segmented label="Rounds to show" value={source} onChange={setSource} options={[{ id: "lab", label: "Lab runs" }, { id: "voyage", label: "Your voyage" }]} className="lab-source" />
      <label className="lab-select gl-input lab-range"><span className="sr-only">How many rounds</span><select value={range} onChange={e => setRange(e.target.value as typeof range)}><option value="10">Last 10 rounds</option><option value="25">Last 25 rounds</option><option value="all">Every round</option></select><svg className="gl-chev" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg></label>
    </div>

    <div className="lab-tiles">
      <Tile icon={<Trophy size={26} strokeWidth={1.3} />} label="Rounds" value={String(rounds.length)} sub={rounds.length ? `${wins} cleared` : source === "lab" ? "none in the lab yet" : "none on the voyage yet"} />
      <Tile icon={<Timer size={26} strokeWidth={1.3} />} label="Avg. survival" value={avg === null ? "—" : s1(avg)} sub={rounds.length ? `over ${rounds.length} round${rounds.length === 1 ? "" : "s"}` : undefined} />
      <Tile icon={<Waypoints size={26} strokeWidth={1.3} />} label="Decisions recorded" value={String(decisions.length)} sub={traces.length ? `in ${traces.length} lab run${traces.length === 1 ? "" : "s"}` : "run the live demo"} />
      <Tile icon={<ShieldHalf size={26} strokeWidth={1.3} />} label="Forecasts right" value={hits ? pct(hits.right / hits.total) : "—"} sub={hits ? `${hits.right} of ${hits.total}` : traces.length ? "this rival made no forecasts" : "run the live demo"} />
    </div>

    <div className="lab-grid-2">
      <figure className="lab-card gl-thin">
        <figcaption><h3>Survival by round</h3>{line.length > 1 && <span className="lab-legend-row">{line.map(s => <LegendKey key={s.id} shape={s.shape} color={s.color}>{s.label}</LegendKey>)}</span>}</figcaption>
        {rounds.length ? <LineChart series={line} yLabel="Seconds" xLabel="Round" format={v => `${Math.round(v)}`} /> : <Empty>{source === "lab" ? `No lab run of ${t.title} yet. Run the live demo to draw this chart.` : `No voyage round of ${t.title} recorded yet.`}</Empty>}
      </figure>
      <figure className="lab-card gl-thin">
        <figcaption><h3>Difficulty comparison</h3><InfoTip align="end" text="Average survival per difficulty over the rounds shown. Hover a bar for how many rounds it covers and how many were cleared." /></figcaption>
        {rounds.length ? <BarChart bars={bars} yLabel="Avg. seconds" format={v => `${Math.round(v)}`} /> : <Empty>Each bar fills in once a round on that difficulty is recorded.</Empty>}
      </figure>
    </div>

    <div className="lab-grid-2 lab-grid-wide">
      <figure className="lab-card gl-thin">
        <figcaption><h3>Recent decisions</h3><small>From the lab’s decision logs</small></figcaption>
        {decisions.length ? <div className="lab-table-wrap"><table className="lab-table">
          <thead><tr><th scope="col">Time</th><th scope="col">Action</th><th scope="col">Difficulty</th><th scope="col">Outcome</th></tr></thead>
          <tbody>{[...decisions].reverse().slice(0, 8).map(d => <tr key={`${d.wall}-${d.id}`}>
            <td>{new Date(d.wall).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</td>
            <td>{d.action}</td>
            <td>{difficultyNames[d.difficulty as Difficulty]}</td>
            <td><span className="lab-outcome" data-tone={outcomeTone(d.outcome)}>{d.outcome === "dodged" || d.outcome === "blocked" || d.outcome === "correct" ? <Check size={14} /> : d.outcome === "hit" || d.outcome === "scored" ? <X size={14} /> : <i />}{d.outcome ? OUTCOME_WORDS[d.outcome] ?? d.outcome : "Unresolved"}</span></td>
          </tr>)}</tbody>
        </table></div> : <Empty>{["lotus", "aeolus", "circe", "calypso"].includes(trial) ? `${t.character} plays by its engine’s rules and keeps no decision log. Pick Cyclops' Cave, the Sirens, Scylla or Ithaca to see one.` : `No decisions recorded for ${t.title} yet. Run the live demo.`}</Empty>}
      </figure>
      <figure className="lab-card gl-thin">
        <figcaption><h3>Strategy distribution</h3><InfoTip align="end" text="Rival tactics: which of its two tactics the game chose before each round shown. Actions: what the rival did, from the lab's decision logs." /></figcaption>
        {tactics.length ? <><h4 className="lab-sub">Rival tactics</h4><HBars label="Rival tactics" rows={tactics} format={v => `${v}`} /></> : null}
        {actions.length ? <><h4 className="lab-sub">Actions played</h4><HBars label="Actions played" rows={actions.map(a => ({ id: a.action, label: a.action, value: a.count }))} format={v => `${v}`} /></> : null}
        {!tactics.length && !actions.length && <Empty>Recorded rounds fill this in: the tactic the game chose each time, and every action the rival played.</Empty>}
      </figure>
    </div>

    <h3 className="lab-section">Models</h3>
    <div className="lab-models">
      {!hosted && <LanguageModelCard model={model} modelFree={modelFree} store={store} onMeasure={onMeasure} />}
      <TrainedModelCard />
    </div>
    <details className="gl-disclosure lab-tech">
      <summary><Gauge size={16} strokeWidth={1.5} />The rule-based rivals, and every lab run</summary>
      <dl className="lab-facts">
        <div><dt>Polyphemus</dt><dd>{(["rotation", "hunt", "cutoff", "press"] as const).map(d => `${DOCTRINE_LABELS[d]} (${DOCTRINE_ALGORITHMS[d]})`).join("; ")}</dd></div>
        <div><dt>The Sirens</dt><dd>Score the patterns they could sing next against your measured misses per lane, novelty and complexity, and write the song one verse ahead.</dd></div>
        <div><dt>Antinous</dt><dd>Flies each option 40 times with the hall’s own physics and plays the best-scored one.</dd></div>
        <div><dt>Circe</dt><dd>{PLAN_EFFECTS.circe?.chain}</dd></div>
        <div><dt>Scylla</dt><dd>{PLAN_EFFECTS.scylla?.pincer} {PLAN_EFFECTS.scylla?.undertow}</dd></div>
        <div><dt>Winds and storm</dt><dd>{PLAN_EFFECTS.aeolus?.undertow} {PLAN_EFFECTS.calypso?.undertow}</dd></div>
        <div><dt>Lotus guardians</dt><dd>{PLAN_EFFECTS.lotus?.undertow}</dd></div>
        <div><dt>Adaptive tactic</dt><dd>Before each round the game reads your last two attempts and plays the gentler tactic after two losses, the sharper one otherwise.</dd></div>
      </dl>
      {store.runs.length > 0 && <div className="lab-table-wrap"><table className="lab-table">
        <thead><tr><th scope="col">Encounter</th><th scope="col">Difficulty</th><th scope="col">Algorithm</th><th scope="col">Decisions</th><th scope="col">Forecast</th><th scope="col">Attacks landed</th><th scope="col">Seed</th></tr></thead>
        <tbody>{[...store.runs].reverse().map(r => <tr key={r.id}><td>{trials.find(x => x.id === r.trial)?.title}</td><td>{difficultyNames[r.difficulty]}</td><td>{r.algorithm}</td><td>{r.decisions}{r.intervalMs ? `, ${r.intervalMs} ms apart` : ""}</td><td>{r.accuracy === null ? "no forecast" : pct(r.accuracy)}</td><td>{r.attackRate === null ? "—" : `${pct(r.attackRate)} of ${r.attacks}`}</td><td>{r.seed}</td></tr>)}</tbody>
      </table></div>}
    </details>
  </div>;
}

function LanguageModelCard({ model, modelFree, store, onMeasure }: { model: ModelInfo; modelFree: boolean; store: LabStore; onMeasure: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false), [note, setNote] = useState("");
  const live = model.status === "online";
  const commentary = percentiles(store.latency.commentary.map(s => s.ms)), oracle = percentiles(store.latency.oracle.map(s => s.ms));
  const tone = modelFree ? "warn" : live ? "ok" : model.status === "checking" ? "ai" : "err";
  return <article className="lab-model gl-thin">
    <header><span className="lab-badge">Language model</span><span className="lab-conn" data-tone={tone}><i className="gl-dot" aria-hidden="true" />{modelFree ? "Playing without AI" : live ? "Connected" : model.status === "checking" ? "Checking" : "Not connected"}</span></header>
    <h4>The Oracle and the voices</h4>
    <p className="lab-model-note">Writes the Oracle’s questions, the commentary and Pythia’s words. Never moves a rival.</p>
    <dl className="lab-facts lab-facts-2">
      <div><dt>Commentary</dt><dd>{model.commentary ?? "—"}</dd></div>
      <div><dt>Oracle</dt><dd>{model.oracle ?? model.model ?? "—"}</dd></div>
      <div><dt>Library search</dt><dd>{model.embedder ? `${model.embedder} + BM25` : live ? "BM25 keywords" : "—"}</dd></div>
      <div><dt>Rerank</dt><dd>{model.reranker ?? "—"}</dd></div>
    </dl>
    <div className="lab-latency">
      <div><small>Commentary line</small><b>{commentary ? ms(commentary.median) : "—"}</b><em>{commentary ? `median of ${commentary.n}, p95 ${ms(commentary.p95)}` : "not measured yet"}</em></div>
      <div><small>Oracle question</small><b>{oracle ? ms(oracle.median) : "—"}</b><em>{oracle ? `median of ${oracle.n}, p95 ${ms(oracle.p95)}` : "not measured yet"}</em></div>
    </div>
    <div className="lab-model-actions">
      <GlassButton disabled={!live || busy} onClick={async () => { setBusy(true); setNote(""); const err = await onMeasure(); setNote(err ?? "Measured three commentary lines just now."); setBusy(false); }}>{busy ? <Loader2 size={16} className="gl-spin" /> : <Timer size={16} strokeWidth={1.6} />}{busy ? "Measuring…" : "Measure now"}</GlassButton>
      <InfoTip text="Times taken from real calls: every commentary line spoken in your rounds, every Oracle question answered, and the three lines Measure now asks for." />
      {note && <span className="lab-model-msg" role="status">{note}</span>}
    </div>
  </article>;
}

function TrainedModelCard() {
  const [meta, setMeta] = useState<Meta | null>(null), [metaError, setMetaError] = useState("");
  const [bench, setBench] = useState<Bench | "running" | null>(null), [benchError, setBenchError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    fetch(LOTUS_MODEL_META_URL, { signal: c.signal }).then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then(setMeta).catch(e => { if (!c.signal.aborted) setMetaError(e instanceof Error ? e.message : "unavailable"); });
    return () => c.abort();
  }, []);
  async function run() {
    setBench("running"); setBenchError("");
    try { setBench(await benchmark()); } catch (e) { setBench(null); setBenchError(e instanceof Error ? e.message : "The model could not be run."); }
  }
  return <article className="lab-model gl-thin">
    <header><span className="lab-badge" data-kind="trained">Trained</span><span className="lab-conn" data-tone={meta ? "ok" : metaError ? "err" : "ai"}><i className="gl-dot" aria-hidden="true" />{meta ? "Loaded in this browser" : metaError ? "Unavailable" : "Reading…"}</span></header>
    <h4>Lotus-Eaters rival</h4>
    <p className="lab-model-note">Reinforcement learning (PPO), exported to ONNX, run in this browser. It plays the Rescue Race and the Lotus Hunt.</p>
    {meta ? <dl className="lab-facts lab-facts-2">
      <div><dt>Checkpoint</dt><dd>{meta.label}</dd></div>
      <div><dt>Training</dt><dd>{meta.steps.toLocaleString()} steps</dd></div>
      <div><dt>Input → output</dt><dd>{meta.obsSize} values → 5 moves</dd></div>
      {meta.parity && <div><dt>Browser parity</dt><dd>{meta.parity.mismatches} of {meta.parity.observations} moves differ</dd></div>}
    </dl> : metaError ? <p className="lab-model-note">Model description unavailable ({metaError}).</p> : null}
    <div className="lab-latency">
      <div><small>Per move, this device</small><b>{bench && bench !== "running" ? ms(bench.median) : "—"}</b><em>{bench && bench !== "running" ? `median of ${bench.runs}, p95 ${ms(bench.p95)}` : "press Measure"}</em></div>
      <div><small>Load</small><b>{bench && bench !== "running" && bench.loadMs !== null ? ms(bench.loadMs) : "—"}</b><em>{bench && bench !== "running" ? bench.device : "cached after the first time"}</em></div>
    </div>
    <div className="lab-model-actions"><GlassButton onClick={run} disabled={bench === "running"}>{bench === "running" ? <Loader2 size={16} className="gl-spin" /> : <Gauge size={16} strokeWidth={1.6} />}{bench === "running" ? "Measuring…" : "Measure inference"}</GlassButton>{benchError && <span className="lab-model-msg" role="alert">{benchError}</span>}</div>
    <h5 className="lab-sub">Full rescues on 120 unseen gardens × 3 difficulties<InfoTip align="end" text="docs/ai-eval/lotus-race.md, generated by training/evaluate_lotus.py: 360 runs per policy, none seen in training." /></h5>
    <HBars label="Held-out full rescue rate" rows={HELD_OUT.map((r, i) => ({ id: r.policy, label: r.policy, value: r.rate * 100, chosen: i === 0 }))} format={v => `${v.toFixed(1)}%`} />
  </article>;
}
