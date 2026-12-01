"use client";
/**
 * Difficulty: how each of the eight trials grows harder as it is played, and
 * how Easy, Medium and Hard shape that climb. Every number is read from the
 * tables the engines themselves play by (lib/encounters/progression.ts), so
 * the chart is the game. How players fared comes from recorded rounds.
 */
import { ArrowDown, ArrowUp, Flag } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";
import { difficultyNames, trials, type Difficulty, type TrialId } from "../../../lib/arcade/arcade";
import { DIFFICULTIES } from "../../../lib/ai/lab";
import { PROGRESSION, climb, type Tuning } from "../../../lib/encounters/progression";
import type { OracleMemory } from "../../../lib/delphi/memory";
import { TrialArtwork } from "../../farshore-art";
import { InfoTip } from "../../glass/glass";
import { LegendKey, LineChart, SERIES } from "./charts";

const fmt = (t: Tuning, v: number) => {
  if (t.unit === "ms") return `${v.toLocaleString()} ms`;
  if (t.key === "chordChance") return `${Math.round(v * 100)}%`;
  if (t.key === "pickups") return v ? "on" : "off";
  if (t.key === "runs") return ["none", "every other bar", "every bar"][v] ?? `${v}`;
  if (t.key === "chaseRange") return v ? `${v} steps` : "patrol only";
  return `${Math.round(v * 100) / 100}${t.unit && t.unit !== "%" ? ` ${t.unit}` : t.unit}`;
};
const STAGE_X: Record<number, string> = { 1: "Stage 1", 2: "Stage 2", 3: "Stage 3" };

/** Three stage values as a tiny line, rising when the trial gets harder. */
function Climb({ t, d }: { t: Tuning; d: Difficulty }) {
  const all = t.table.flat(), lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  const row = t.table[DIFFICULTIES.indexOf(d)];
  const y = (v: number) => { const hard = t.harder === "lower" ? (hi - v) / span : (v - lo) / span; return 18 - hard * 14; };
  const pts = row.map((v, i) => `${4 + i * 20},${y(v).toFixed(1)}`).join(" ");
  return <svg className="lab-climb" width="48" height="22" viewBox="0 0 48 22" aria-hidden="true"><polyline points={pts} fill="none" stroke={SERIES[d].color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />{row.map((v, i) => <circle key={i} cx={4 + i * 20} cy={y(v)} r="2.4" fill={SERIES[d].color} />)}</svg>;
}

export function LabDifficulty({ trial, onTrial, memory }: { trial: TrialId; onTrial: (t: TrialId) => void; memory: OracleMemory }) {
  const data = useSyncExternalStore(memory.subscribe, memory.snapshot, memory.snapshot);
  const p = PROGRESSION[trial], t = trials.find(x => x.id === trial)!;
  const fared = useMemo(() => DIFFICULTIES.map(d => {
    const rounds = data.attempts.filter(a => a.trial === trial && a.difficulty === d && (a.mode === "voyage" || a.mode === "lab") && a.outcome !== "abandoned" && a.seconds > 0);
    return { d, n: rounds.length, cleared: rounds.filter(r => r.outcome === "won").length, seconds: rounds.length ? rounds.reduce((x, r) => x + r.seconds, 0) / rounds.length : null };
  }), [data.attempts, trial]);

  return <div className="lab-diffview">
    <aside className="lab-trials" aria-label="The eight trials">
      <p className="lab-trials-head">How each trial climbs<InfoTip text="Each line runs from stage 1 to stage 3 of the trial's first tuning, higher meaning harder: teal Easy, gold Medium, rose Hard." /></p>
      <ul role="listbox" aria-label="Trial" aria-activedescendant={`lab-trial-${trial}`} tabIndex={0}
        onKeyDown={e => { const i = trials.findIndex(x => x.id === trial), step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (step) { e.preventDefault(); onTrial(trials[(i + step + trials.length) % trials.length].id); } }}>
        {trials.map(x => { const q = PROGRESSION[x.id], head = q.tunings[0]; return <li key={x.id} id={`lab-trial-${x.id}`} role="option" aria-selected={x.id === trial} onClick={() => onTrial(x.id)}>
          <TrialArtwork id={x.id} />
          <span className="lab-trial-text"><b>{x.title}</b><small>{head.label} · {q.driver.toLowerCase()}</small></span>
          <span className="lab-trial-climbs">{DIFFICULTIES.map(d => <Climb key={d} t={head} d={d} />)}</span>
        </li>; })}
      </ul>
    </aside>

    <section className="lab-curve" aria-label={`${t.title}: difficulty by stage`}>
      <header className="lab-curve-head">
        <div><h3>{t.title}</h3><p><Flag size={14} strokeWidth={1.6} /> Stages advance with {p.driver.toLowerCase()}</p></div>
        <span className="lab-legend-row">{DIFFICULTIES.map(d => <LegendKey key={d} shape={SERIES[d].shape} color={SERIES[d].color}>{SERIES[d].label}</LegendKey>)}</span>
      </header>
      <ol className="lab-stages">{p.stages.map((name, i) => <li key={name}><b>{i + 1}</b><span>{name}</span>{i > 0 && <small>“{p.announce[i - 1]}”</small>}</li>)}</ol>

      <div className="lab-tunings">
        {p.tunings.map(tn => <figure key={tn.key} className="lab-card gl-thin lab-tuning">
          <figcaption><h4>{tn.label}</h4><span className="lab-harder">{tn.harder === "lower" ? <ArrowDown size={13} /> : <ArrowUp size={13} />}{tn.harder === "lower" ? "lower is harder" : "higher is harder"}</span></figcaption>
          <LineChart height={150} fit yLabel={tn.unit || "level"} xLabel="Stage" xNames={STAGE_X} format={v => (tn.unit === "ms" ? `${Math.round(v)}` : `${Math.round(v * 100) / 100}`)}
            series={DIFFICULTIES.map((d, i) => ({ id: d, label: SERIES[d].label, color: SERIES[d].color, shape: SERIES[d].shape, points: tn.table[i].map((v, k) => ({ x: k + 1, y: v, note: fmt(tn, v) })) }))} />
          <table className="lab-mini">
            <thead><tr><th scope="col" /><th scope="col">Stage 1</th><th scope="col">Stage 3</th><th scope="col">Change</th></tr></thead>
            <tbody>{DIFFICULTIES.map((d, i) => { const c = climb(tn, d); return <tr key={d}><th scope="row"><LegendKey shape={SERIES[d].shape} color={SERIES[d].color}>{difficultyNames[d]}</LegendKey></th><td>{fmt(tn, tn.table[i][0])}</td><td>{fmt(tn, tn.table[i][2])}</td><td>{c === 0 ? "steady" : tn.table[i][0] === 0 ? "added" : `${Math.round(c * 100)}% harder`}</td></tr>; })}</tbody>
          </table>
          <p className="lab-tuning-note">{tn.note}</p>
        </figure>)}
      </div>

      <figure className="lab-card gl-thin lab-fared">
        <figcaption><h4>How the rounds went</h4><small>Your voyage and lab runs, as recorded</small></figcaption>
        {fared.some(f => f.n) ? <div className="lab-fared-row">{fared.map(f => <div key={f.d} className="lab-fared-cell">
          <LegendKey shape={SERIES[f.d].shape} color={SERIES[f.d].color}>{difficultyNames[f.d]}</LegendKey>
          <b>{f.n ? `${Math.round((f.cleared / f.n) * 100)}%` : "—"}</b><small>{f.n ? `cleared of ${f.n} round${f.n === 1 ? "" : "s"}` : "no rounds yet"}</small>
          {f.seconds !== null && <small>{Math.round(f.seconds)} s on average</small>}
        </div>)}</div> : <p className="lab-empty-line">No round of {t.title} is recorded yet. Play it on the voyage or run it in the live demo, and each difficulty fills in.</p>}
      </figure>
      <p className="lab-source-note">Every value above is read from <code>src/lib/encounters/progression.ts</code>, the same table the {t.title} engine plays by{trial === "scylla" ? " (Scylla's own phase tuning)" : ""}. Practice keeps each difficulty's first stage{trial === "lotus" ? "; the Rescue Race and the Lotus Hunt keep the garden the trained rival learned" : ""}.</p>
    </section>
  </div>;
}
