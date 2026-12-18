"use client";
/**
 * Metrics: how the rivals fared, drawn only from recorded rounds (the round
 * history, AI Lab runs included) and the lab's own decision logs. Every rival
 * plays by the game's own rules; no model of any kind is involved.
 */
import { Check, Gauge, Timer, Trophy, Waypoints, X, ShieldHalf } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { difficultyNames, trials, type Difficulty, type TrialId } from "../../../lib/arcade/arcade";
import { DOCTRINE_ALGORITHMS, DOCTRINE_LABELS } from "../../../lib/ai/cyclops";
import { PLAN_EFFECTS } from "../../../lib/ai/feeds";
import { DIFFICULTIES } from "../../../lib/ai/lab";
import type { LabStore } from "../../../lib/ai/lab-store";
import { actionDistribution, forecastTotals } from "../../../lib/ai/lab-trace";
import type { RoundMemory } from "../../../lib/telemetry/memory";
import type { TrialAttempt } from "../../../lib/telemetry/types";
import { FIGURES, RIVAL, TRIAL_LORE } from "../../../lib/lore/names";
import { InfoTip, Segmented } from "../../glass/glass";
import { BarChart, HBars, LegendKey, LineChart, SERIES, outcomeTone } from "./charts";

const pct = (n: number) => `${Math.round(n * 100)}%`;
const s1 = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)} s`;
const OUTCOME_WORDS: Record<string, string> = { hit: "Landed", dodged: "Dodged", blocked: "Blocked", correct: "Forecast right", wrong: "Forecast wrong", expired: "Expired", scored: "Scored" };

function Tile({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return <div className="lab-tile gl-thin"><span className="lab-tile-icon" aria-hidden="true">{icon}</span><span><small>{label}</small><b>{value}</b>{sub && <em>{sub}</em>}</span></div>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="lab-empty"><p>{children}</p></div>;
}

export function LabMetrics({ trial, onTrial, store, memory }: { trial: TrialId; onTrial: (t: TrialId) => void; store: LabStore; memory: RoundMemory }) {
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
        </table></div> : <Empty>{["lotus", "aeolus", "circe", "calypso"].includes(trial) ? `${t.character} plays by its engine’s rules and keeps no decision log. Pick ${TRIAL_LORE.cyclops.short}, ${TRIAL_LORE.sirens.short}, ${TRIAL_LORE.scylla.short} or ${TRIAL_LORE.bow.short} to see one.` : `No decisions recorded for ${t.title} yet. Run the live demo.`}</Empty>}
      </figure>
      <figure className="lab-card gl-thin">
        <figcaption><h3>Strategy distribution</h3><InfoTip align="end" text="Rival tactics: which of its two tactics the game chose before each round shown. Actions: what the rival did, from the lab's decision logs." /></figcaption>
        {tactics.length ? <><h4 className="lab-sub">Rival tactics</h4><HBars label="Rival tactics" rows={tactics} format={v => `${v}`} /></> : null}
        {actions.length ? <><h4 className="lab-sub">Actions played</h4><HBars label="Actions played" rows={actions.map(a => ({ id: a.action, label: a.action, value: a.count }))} format={v => `${v}`} /></> : null}
        {!tactics.length && !actions.length && <Empty>Recorded rounds fill this in: the tactic the game chose each time, and every action the rival played.</Empty>}
      </figure>
    </div>

    <details className="gl-disclosure lab-tech">
      <summary><Gauge size={16} strokeWidth={1.5} />How every rival decides, and every lab run</summary>
      <dl className="lab-facts">
        <div><dt>{FIGURES.giant}</dt><dd>{(["rotation", "hunt", "cutoff", "press"] as const).map(d => `${DOCTRINE_LABELS[d]} (${DOCTRINE_ALGORITHMS[d]})`).join("; ")}</dd></div>
        <div><dt>{TRIAL_LORE.sirens.threat}</dt><dd>Score the patterns they could sing next against your measured misses per lane, novelty and complexity, and write the song one verse ahead.</dd></div>
        <div><dt>{RIVAL.name}, at the rings</dt><dd>Flies each option 40 times with the hall’s own physics and plays the best-scored one.</dd></div>
        <div><dt>{FIGURES.alchemist}</dt><dd>{PLAN_EFFECTS.circe?.chain}</dd></div>
        <div><dt>{FIGURES.leviathan}</dt><dd>{PLAN_EFFECTS.scylla?.pincer} {PLAN_EFFECTS.scylla?.undertow}</dd></div>
        <div><dt>Winds and storm</dt><dd>{PLAN_EFFECTS.aeolus?.undertow} {PLAN_EFFECTS.calypso?.undertow}</dd></div>
        <div><dt>{TRIAL_LORE.lotus.threat}</dt><dd>{PLAN_EFFECTS.lotus?.undertow}</dd></div>
        <div><dt>{RIVAL.name}, in the garden</dt><dd>The Rescue Race and Warden Hunt rival: A* over the garden with every square a guardian can reach next treated as a wall, so it walks the safest shortest route; equally safe steps are broken at random in the hunt.</dd></div>
        <div><dt>Adaptive tactic</dt><dd>Before each round the game reads your last two attempts and plays the gentler tactic after two losses, the sharper one otherwise.</dd></div>
      </dl>
      {store.runs.length > 0 && <div className="lab-table-wrap"><table className="lab-table">
        <thead><tr><th scope="col">Encounter</th><th scope="col">Difficulty</th><th scope="col">Algorithm</th><th scope="col">Decisions</th><th scope="col">Forecast</th><th scope="col">Attacks landed</th><th scope="col">Seed</th></tr></thead>
        <tbody>{[...store.runs].reverse().map(r => <tr key={r.id}><td>{trials.find(x => x.id === r.trial)?.title}</td><td>{difficultyNames[r.difficulty]}</td><td>{r.algorithm}</td><td>{r.decisions}{r.intervalMs ? `, ${r.intervalMs} ms apart` : ""}</td><td>{r.accuracy === null ? "no forecast" : pct(r.accuracy)}</td><td>{r.attackRate === null ? "—" : `${pct(r.attackRate)} of ${r.attacks}`}</td><td>{r.seed}</td></tr>)}</tbody>
      </table></div>}
    </details>
  </div>;
}
