"use client";
import { Brain, ChevronsLeft, ChevronsRight, X } from "lucide-react";
import { planLabel, trialFor, type OpponentPlan, type TrialId } from "../../lib/arcade/arcade";
import type { CommentaryLine } from "../../lib/arcade/commentary";
import type { AIDecision, DecisionOutcome } from "../../lib/ai/types";
import { AIInsights, AILab, type InspectorFeed, type InspectorMode } from "./ai-inspector";
import { SigilGlyph } from "../cinema/icons";

const OUTCOME_LABEL: Record<DecisionOutcome, string> = { hit: "Landed", dodged: "Dodged", expired: "Expired", correct: "Forecast held", wrong: "Forecast missed", blocked: "Blocked", scored: "Scored" };

/**
 * The AI Insights drawer: an overlay on the right of the frame, closed by
 * default, that never resizes the playfield. Closed, the HUD shows only the
 * rival's immediate action. Open, it shows the tactic in play among the ones
 * the trial allows, what the rival intends now, its recent decisions with
 * their observed results, and (expanded) the full decision record.
 *
 * Every value is read from the engine's own records. A forecast percentage
 * appears only when the decision carries one; nothing is estimated here.
 */
export function InsightsDrawer({
  id,
  mode,
  onMode,
  feed,
  plan,
  strategy,
  intent,
  log,
  note,
}: {
  id: TrialId;
  mode: InspectorMode;
  onMode: (mode: InspectorMode) => void;
  feed: InspectorFeed;
  plan: OpponentPlan;
  strategy: string;
  intent: string;
  log: CommentaryLine[];
  note: string;
}) {
  const open = mode !== "immersive";
  const expanded = mode === "lab";
  const trial = trialFor(id);
  const recent = feed.runtime.decisions.slice(-4).reverse();
  return (
    <aside className="ins-drawer" data-open={open || undefined} data-expanded={expanded || undefined} aria-label="AI insights" aria-hidden={!open} inert={!open}>
      <header className="ins-head">
        <span className="ins-eyebrow">
          <Brain size={13} aria-hidden="true" /> AI insights
        </span>
        <div className="ins-head-actions">
          <button onClick={() => onMode(expanded ? "insights" : "lab")} aria-label={expanded ? "Show less detail" : "Show the full decision record"} title={expanded ? "Less detail" : "Full decision record"}>
            {expanded ? <ChevronsRight size={15} /> : <ChevronsLeft size={15} />}
            <span>{expanded ? "Less" : "Detail"}</span>
          </button>
          <button onClick={() => onMode("immersive")} aria-label="Close AI insights (F3)" title="Close (F3)">
            <X size={15} />
          </button>
        </div>
        <h3>{trial.character}</h3>
      </header>

      <section className="ins-strategy" aria-label="Tactic in play">
        <span className="ins-label">Current strategy</span>
        <ol>
          {trial.plans.map(p => (
            <li key={p} data-on={p === plan.planId || undefined}>
              <SigilGlyph size={13} />
              <span>{planLabel(id, { ...plan, planId: p })}</span>
            </li>
          ))}
        </ol>
        <p className="ins-note">{note}</p>
      </section>

      <section className="ins-intent" aria-live="polite">
        <span className="ins-label">Intent now</span>
        <p>{intent || "Watching for an opening."}</p>
        {feed.runtime.commitRemaining > 0 && (
          <span className="ins-commit">
            <i style={{ width: `${Math.min(100, (1 - feed.runtime.commitRemaining / Math.max(1, feed.runtime.committed?.commitMs || 1)) * 100)}%` }} />
            <b>{(feed.runtime.commitRemaining / 1000).toFixed(1)}s</b>
          </span>
        )}
      </section>

      {expanded ? (
        <AILab feed={feed} onCollapse={() => onMode("insights")} />
      ) : (
        <>
          {recent.length > 0 && (
            <section className="ins-recent">
              <span className="ins-label">Recent decisions</span>
              <ol>
                {recent.map(d => (
                  <RecentDecision key={d.id} decision={d} />
                ))}
              </ol>
            </section>
          )}
          <AIInsights feed={feed} onExpand={() => onMode("lab")} />
          {log.length > 0 && (
            <section className="ins-log">
              <span className="ins-label">Said in this round</span>
              <ol>
                {log.slice(-3).reverse().map(line => (
                  <li key={line.id} data-speaker={line.speaker}>
                    <b>{line.speaker === "bard" ? "Bard" : trial.character}</b>
                    <p>{line.text}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
    </aside>
  );
}

function RecentDecision({ decision: d }: { decision: AIDecision }) {
  return (
    <li data-outcome={d.outcome ?? "pending"}>
      <i aria-hidden="true" />
      <div>
        <strong>{d.selectedAction}</strong>
        <small>
          {d.outcome ? OUTCOME_LABEL[d.outcome] : "In play"}
          {d.confidence !== undefined && ` · forecast ${Math.round(d.confidence * 100)}%`}
          {d.chooser ? ` · ${d.chooser.by === "model" ? "model's pick" : "game's pick"}` : ""}
        </small>
      </div>
    </li>
  );
}
