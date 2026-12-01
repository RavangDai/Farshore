"use client";
/**
 * Your last five: the five most recent rounds of every trial, as the game
 * recorded them (attempt-history.ts), where they are kept (MongoDB or this
 * device), and how hard each trial will play for you next. The adaptive
 * pressure is computed from those rounds by the same function the engines use
 * (arcade/adaptive.ts), and every changed number comes from the same stage
 * tables (progression.ts), so this page is the game.
 */
import { Cloud, Gauge, HardDrive, Trash2 } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";
import { difficultyNames, trials, type Difficulty, type TrialId } from "../../../lib/arcade/arcade";
import { DIFFICULTIES } from "../../../lib/ai/lab";
import { LEVEL_LABEL, performance, pressureChanges, pressureFor, type PressureChange } from "../../../lib/arcade/adaptive";
import type { AttemptStore } from "../../../lib/arcade/attempt-store";
import type { RecentAttempt } from "../../../lib/arcade/attempt-history";
import { TrialArtwork } from "../../farshore-art";
import { InfoTip, Segmented } from "../../glass/glass";
import { LegendKey, LineChart, SERIES } from "./charts";

const when = (at: number, now: number) => {
  const m = Math.round((now - at) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const value = (c: PressureChange, v: number) => {
  if (c.unit === "ms") return `${Math.round(v).toLocaleString()} ms`;
  if (c.key === "chordChance") return `${Math.round(v * 100)}%`;
  if (c.key === "pickups") return v ? "on" : "off";
  if (c.key === "runs") return ["none", "every other bar", "every bar"][v] ?? `${v}`;
  const n = Math.abs(v) >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
  return `${n}${c.unit && c.unit !== "%" ? ` ${c.unit}` : c.unit}`;
};
/** A metric's camelCase name, as words. */
const words = (k: string) => k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_:]/g, " ").toLowerCase();
const metricValue = (k: string, v: number) => (/share|rate|accuracy|pct|percent/i.test(k) && v <= 1 ? `${Math.round(v * 100)}%` : /ms$/i.test(k) ? `${Math.round(v)} ms` : `${Math.round(v * 100) / 100}`);

/** Five pips, oldest first: won, lost, or not yet played. */
function Pips({ rounds }: { rounds: RecentAttempt[] }) {
  const slots = [...rounds.slice(-5), ...Array(Math.max(0, 5 - rounds.length)).fill(null)] as (RecentAttempt | null)[];
  return <span className="lab-pips" aria-label={rounds.length ? `${rounds.filter(r => r.outcome === "won").length} won of the last ${rounds.length}` : "No rounds yet"}>
    {slots.map((r, i) => <i key={i} data-result={r ? r.outcome : "none"} title={r ? `${difficultyNames[r.difficulty]} · ${r.outcome === "won" ? "won" : "lost"}` : "not played"} />)}
  </span>;
}

export function LabHistory({ trial, onTrial, attempts, difficulty, onDifficulty }: { trial: TrialId; onTrial: (t: TrialId) => void; attempts: AttemptStore; difficulty: Difficulty; onDifficulty: (d: Difficulty) => void }) {
  const snap = useSyncExternalStore(attempts.subscribe, attempts.snapshot, attempts.snapshot);
  const t = trials.find(x => x.id === trial)!;
  const rounds = snap.history[trial] ?? [];
  const pressure = useMemo(() => pressureFor(trial, difficulty, rounds), [trial, difficulty, rounds]);
  const changes = useMemo(() => pressureChanges(trial, difficulty, pressure.adapt), [trial, difficulty, pressure.adapt]);
  const now = Date.now();
  const newestFirst = [...rounds].reverse();
  // One series per difficulty played, on one shared axis: how well each round went, oldest to newest.
  const series = DIFFICULTIES.filter(d => rounds.some(r => r.difficulty === d)).map(d => ({
    id: d, label: SERIES[d].label, color: SERIES[d].color, shape: SERIES[d].shape,
    points: rounds.map((r, i) => ({ r, i })).filter(({ r }) => r.difficulty === d).map(({ r, i }) => ({ x: i + 1, y: Math.round(performance(r) * 100), note: `${r.outcome === "won" ? "Won" : "Lost"} · ${r.hits} hit${r.hits === 1 ? "" : "s"} · stage ${r.stage}` })),
  }));
  const names = Object.fromEntries(rounds.map((r, i) => [i + 1, `Round ${i + 1}`]));

  return <div className="lab-diffview lab-history">
    <aside className="lab-trials" aria-label="The eight trials">
      <p className="lab-trials-head">Last five rounds of each trial<InfoTip text="Filled pips are your most recent rounds, oldest first: teal won, rose lost. The percentage is how much harder the trial plays for you next, on the difficulty chosen above." /></p>
      <ul role="listbox" aria-label="Trial" aria-activedescendant={`lab-hist-${trial}`} tabIndex={0}
        onKeyDown={e => { const i = trials.findIndex(x => x.id === trial), step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (step) { e.preventDefault(); onTrial(trials[(i + step + trials.length) % trials.length].id); } }}>
        {trials.map(x => { const list = snap.history[x.id] ?? [], p = pressureFor(x.id, difficulty, list); return <li key={x.id} id={`lab-hist-${x.id}`} role="option" aria-selected={x.id === trial} onClick={() => onTrial(x.id)}>
          <TrialArtwork id={x.id} />
          <span className="lab-trial-text"><b>{x.title}</b><small>{list.length ? `${LEVEL_LABEL[p.level]} · ${Math.round(p.adapt * 100)}%` : "No rounds yet"}</small></span>
          <Pips rounds={list} />
        </li>; })}
      </ul>
    </aside>

    <section className="lab-curve" aria-label={`${t.title}: your last five rounds`}>
      <header className="lab-curve-head">
        <div><h3>{t.title}</h3><p><Gauge size={14} strokeWidth={1.6} /> The trial reads your last five rounds and plays harder as you master it</p></div>
        <span className="lab-store" data-on={snap.storage} role="status">
          {snap.storage === "mongodb" ? <Cloud size={15} strokeWidth={1.6} /> : <HardDrive size={15} strokeWidth={1.6} />}
          {snap.storage === "mongodb" ? `Saved to MongoDB${snap.player === "guest" ? " (guest)" : snap.player === "account" ? " (your account)" : ""}` : "Saved on this device"}
          {snap.pending > 0 && <small>{snap.pending} waiting to save</small>}
          {snap.storage !== "mongodb" && snap.note && <InfoTip align="end" text={snap.note} />}
        </span>
      </header>

      <div className="lab-hist-top">
        <figure className="lab-card gl-thin lab-pressure">
          <figcaption><h4>Your next round</h4><Segmented label="Difficulty" value={difficulty} onChange={onDifficulty} options={DIFFICULTIES.map(d => ({ id: d, label: difficultyNames[d] }))} className="lab-diff" /></figcaption>
          <div className="lab-pressure-figure">
            <b>{Math.round(pressure.adapt * 100)}%</b>
            <span><em>{LEVEL_LABEL[pressure.level]}</em><small>adaptive pressure</small></span>
          </div>
          <div className="lab-meter" role="meter" aria-label="Adaptive pressure" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pressure.adapt * 100)}><i style={{ width: `${pressure.adapt * 100}%` }} /></div>
          <ul className="lab-reasons">{pressure.reasons.map(r => <li key={r}>{r}</li>)}</ul>
        </figure>
        <figure className="lab-card gl-thin lab-perf">
          <figcaption><h4>How each round went</h4><small>100 is a clean win; a loss scores low</small></figcaption>
          {series.length ? <>
            <LineChart height={150} yLabel="score" xLabel="Oldest to newest" xNames={names} format={v => `${Math.round(v)}`} series={series} />
            {series.length > 1 && <span className="lab-legend-row">{series.map(s => <LegendKey key={s.id} shape={s.shape} color={s.color}>{s.label}</LegendKey>)}</span>}
          </> : <p className="lab-empty-line">No round of {t.title} yet. Play it on the voyage or in the live demo and it appears here.</p>}
        </figure>
      </div>

      <figure className="lab-card gl-thin">
        <figcaption><h4>What changes next round on {difficultyNames[difficulty]}</h4><small>{pressure.adapt > 0 ? "As written → under your pressure" : "Playing as written"}</small></figcaption>
        <table className="lab-mini lab-changes">
          <thead><tr><th scope="col">Tuning</th><th scope="col">Stage 1</th><th scope="col">Stage 2</th><th scope="col">Stage 3</th></tr></thead>
          <tbody>{changes.map(c => <tr key={c.key}><th scope="row">{c.label}</th>{c.table.map((v, i) => <td key={i} data-changed={c.adapted[i] !== v || undefined}>{c.adapted[i] !== v ? <>{value(c, v)} <span aria-hidden="true">→</span> <b>{value(c, c.adapted[i])}</b></> : value(c, v)}</td>)}</tr>)}</tbody>
        </table>
      </figure>

      <figure className="lab-card gl-thin">
        <figcaption><h4>The rounds, newest first</h4>{rounds.length > 0 && <button type="button" className="gl-link lab-clear" onClick={() => void attempts.forget(trial)}><Trash2 size={14} strokeWidth={1.6} />Forget these</button>}</figcaption>
        {rounds.length ? <div className="lab-table-wrap"><table className="lab-mini lab-rounds">
          <thead><tr><th scope="col">When</th><th scope="col">Where</th><th scope="col">Difficulty</th><th scope="col">Result</th><th scope="col">Time</th><th scope="col">Score</th><th scope="col">Hits</th><th scope="col">Stage</th><th scope="col">Pressure</th><th scope="col">What happened</th></tr></thead>
          <tbody>{newestFirst.map(r => { const top = r.setbacks.at(-1); const facts = Object.entries(r.metrics).slice(0, 3); return <tr key={r.id}>
            <td>{when(r.at, now)}</td>
            <td>{r.mode === "lab" ? "AI Lab" : "Voyage"}</td>
            <td><LegendKey shape={SERIES[r.difficulty].shape} color={SERIES[r.difficulty].color}>{difficultyNames[r.difficulty]}</LegendKey></td>
            <td data-result={r.outcome}>{r.outcome === "won" ? "Won" : "Lost"}</td>
            <td>{Math.round(r.seconds)} s</td>
            <td>{r.score.toLocaleString()}</td>
            <td>{r.hits}</td>
            <td>{r.stage} of 3</td>
            <td>{Math.round(r.adapt * 100)}%</td>
            <td className="lab-what">{top ? `${top.cause}${top.where ? `, ${top.where}` : ""}` : r.reason || "—"}{facts.length > 0 && <small>{facts.map(([k, v]) => `${words(k)} ${metricValue(k, v)}`).join(" · ")}</small>}</td>
          </tr>; })}</tbody>
        </table></div> : <p className="lab-empty-line">Nothing recorded yet for {t.title}.</p>}
      </figure>
      <p className="lab-source-note">Pressure comes from <code>src/lib/arcade/adaptive.ts</code>: only rounds on this difficulty or a harder one count, it needs two of them, two losses in a row halve it, and it never makes a trial easier than its table. Each tuning stops at its fairness limit in <code>progression.ts</code>.</p>
    </section>
  </div>;
}
