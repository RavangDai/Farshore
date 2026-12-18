"use client";
import { useState } from "react";
import { ListOrdered, Sparkles, Swords } from "lucide-react";
import type { GameState } from "../../lib/arcade/arcade-runtime";
import type { MomentKind } from "../../lib/arcade/commentary";
import { clock, medalRule, rivalChoices, roundStats, timeline, type RoundLog } from "../../lib/arcade/report";

type Tab = "moments" | "stats" | "rival";

const KIND_LABEL: Record<MomentKind, string> = {
  start: "Opening", score: "Good play", streak: "Streak", hit: "Hit", miss: "Miss", danger: "Danger",
  progress: "Milestone", rival: "Rival", win: "Victory", loss: "Defeat",
};

/**
 * The results screen's account of the round: the moments that decided it, the
 * numbers behind the medal, and how the rival chose its tactic. Everything
 * here is measured by the game's own rules.
 */
export function RoundReport({
  state,
  log,
  bardName,
  rivalName,
  tactic,
}: {
  state: GameState;
  log: RoundLog;
  bardName: string;
  rivalName: string;
  tactic: { label: string; reason: string } | null;
}) {
  const [tab, setTab] = useState<Tab>("moments");
  const story = timeline(log), choices = rivalChoices(state);
  const name = (speaker: "bard" | "rival") => (speaker === "bard" ? bardName : rivalName);
  const tabs: [Tab, string, typeof ListOrdered][] = [["moments", "Moments", ListOrdered], ["stats", "How it was scored", Sparkles], ["rival", "The rival", Swords]];

  return (
    <section className="fs-report" aria-label="Round report">
      <div className="fs-report-tabs" role="tablist" aria-label="Round report">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} role="tab" id={`fs-report-${id}`} aria-selected={tab === id} aria-controls="fs-report-panel" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
            onKeyDown={e => {
              const order = tabs.map(t => t[0]), i = order.indexOf(tab);
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const next = order[(i + (e.key === "ArrowRight" ? 1 : order.length - 1)) % order.length];
              setTab(next);
              (e.currentTarget.parentElement?.querySelector(`#fs-report-${next}`) as HTMLButtonElement | null)?.focus();
            }}>
            <Icon size={14} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      <div className="fs-report-panel" id="fs-report-panel" role="tabpanel" aria-labelledby={`fs-report-${tab}`} tabIndex={0}>
        {tab === "moments" && (story.length ? (
          <ol className="fs-report-timeline">
            {story.map((entry, i) => (
              <li key={i} data-kind={entry.kind}>
                <time>{clock(entry.at)}</time>
                <div>
                  <b>{KIND_LABEL[entry.kind]}</b>
                  {entry.detail && <span>{entry.detail}</span>}
                  {entry.line && <q data-speaker={entry.line.speaker}><i>{name(entry.line.speaker)}:</i> {entry.line.text}</q>}
                </div>
              </li>
            ))}
          </ol>
        ) : <p className="fs-report-empty">This round ended before anything notable happened.</p>)}

        {tab === "stats" && (
          <>
            <dl className="fs-report-stats">
              {roundStats(state).map(r => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}
            </dl>
            <p className="fs-report-rule"><b>Medal.</b> {medalRule(state)}</p>
            <p className="fs-report-note">Every number here was measured by the game&apos;s own rules.</p>
          </>
        )}

        {tab === "rival" && (
          <div className="fs-report-ai">
            <article>
              <h3><Swords size={15} /> The rival</h3>
              {tactic && <p><b>{tactic.label}.</b> {tactic.reason}</p>}
              <p className="fs-report-note">The tactic is chosen by the game from your last attempts.{choices ? ` In play, ${rivalName} weighed ${choices} move${choices === 1 ? "" : "s"} by its own rules and played the best-scored each time.` : ""}</p>
            </article>
          </div>
        )}
      </div>
    </section>
  );
}
