"use client";
import { ArrowLeft, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { STATUS_LABELS, STATUS_NOTES, verdictFor } from "../../lib/delphi/prophecy";
import type { Prophecy, ProphecyStatus, ProphecyVerdict, TrialAttempt } from "../../lib/delphi/types";
import type { SyncState } from "../../lib/delphi/memory";
import { LaurelBranch } from "../cinema/icons";
import { ProphecyCard, thumbFor, trialOf } from "./prophecy-card";
import { SprigRule } from "./ornaments";

type Filter = "all" | ProphecyStatus;
const FILTERS: Filter[] = ["all", "awaiting", "fulfilled", "unfulfilled", "unproven"];
const date = (at: number, long = false) => new Date(at).toLocaleDateString(undefined, long ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "short" });
const SYNC: Record<SyncState, string> = { device: "Kept on this device", syncing: "Saving to your account", saved: "Saved to your account", pending: "Kept on this device until your account can be reached" };

function Status({ status }: { status: ProphecyStatus }) {
  return <span className="dl-state" data-status={status}>{status === "fulfilled" && <LaurelBranch size={16} />}<b>{STATUS_LABELS[status]}</b>{status === "fulfilled" && <LaurelBranch size={16} flip />}</span>;
}

/** One prophecy opened: the card, what it foretold, the sign the game watches for, and what came of it. */
function Leaf({ prophecy: p, verdict, onBack }: { prophecy: Prophecy; verdict: ProphecyVerdict; onBack: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, [p.id]);
  return <div className="dl-leaf">
    <button ref={back} type="button" className="dl-link dl-leaf-back" onClick={onBack}><ArrowLeft size={15} strokeWidth={1.6} aria-hidden="true" />All prophecies</button>
    <div className="dl-leaf-card"><ProphecyCard prophecy={p} verdict={verdict} tilt /></div>
    <dl className="dl-leaf-facts">
      <div><dt>Received</dt><dd>{date(p.at, true)}</dd></div>
      <div><dt>Trial</dt><dd>{trialOf(p)}</dd></div>
      <div><dt>Status</dt><dd><Status status={verdict.status} /><small>{verdict.result ? "" : STATUS_NOTES[verdict.status]}</small></dd></div>
      <div><dt>Foretold</dt><dd>{p.text}</dd></div>
      <div><dt>Counsel</dt><dd>{p.advice}</dd></div>
      <div><dt>The sign</dt><dd>{p.condition ? p.condition.text : "None the game can measure."}{p.condition && <small>{p.condition.premise ? `The game judges it from the first of your next ${p.condition.horizon} rounds where this happens.` : "The game judges it from your next round."}</small>}</dd></div>
      <div><dt>What came of it</dt><dd>{verdict.result || "No round has tested it yet."}</dd></div>
      {p.evidence.length > 0 && <div><dt>Vision source</dt><dd><ul>{p.evidence.map(e => <li key={e}>{e}</li>)}</ul></dd></div>}
    </dl>
  </div>;
}

/**
 * The archive of every saved prophecy, bound like a book. Statuses are worked
 * out here from the player's own rounds each time it opens; nothing in it can
 * be marked by hand or by a model.
 */
export function ProphecyJournal({ prophecies, attempts, verdicts, record = [], sync, onClose, onForget }: {
  prophecies: Prophecy[]; attempts: TrialAttempt[]; verdicts: Record<string, ProphecyVerdict>;
  /** The player's recorded figures, trial by trial, as the game measured them. */
  record?: { trial: string; name: string; facts: string[] }[];
  sync: SyncState; onClose: () => void; onForget: (what: "conversation" | "everything") => Promise<boolean>;
}) {
  const [filter, setFilter] = useState<Filter>("all"), [open, setOpen] = useState<string | null>(null), [forget, setForget] = useState<"ask" | "failed" | null>(null), [page, setPage] = useState<"prophecies" | "record">("prophecies");
  const root = useRef<HTMLElement>(null), lastRow = useRef<string | null>(null), state = useRef({ open, onClose });
  state.current = { open, onClose };
  const rows = useMemo(() => [...prophecies].sort((a, b) => b.at - a.at).map(p => ({ p, v: verdictFor(p, attempts, verdicts) })), [prophecies, attempts, verdicts]);
  const shown = rows.filter(r => filter === "all" || r.v.status === filter), count = (f: Filter) => (f === "all" ? rows.length : rows.filter(r => r.v.status === f).length);
  const selected = rows.find(r => r.p.id === open) ?? null;

  useEffect(() => {
    root.current?.querySelector<HTMLElement>(".dl-book-close")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (state.current.open) setOpen(null); else state.current.onClose(); return; }
      if (e.key !== "Tab") return;
      const items = [...(root.current?.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']") ?? [])].filter(el => el.getClientRects().length), first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // Closing a leaf returns to the row it came from.
  useEffect(() => { if (!open && lastRow.current) root.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(lastRow.current)}"]`)?.focus({ preventScroll: true }); else if (open) lastRow.current = open; }, [open]);

  return <div className="dl-book-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section ref={root} className="dl-book" role="dialog" aria-modal="true" aria-label="Prophecy journal">
      <div className="dl-spine" aria-hidden="true"><i /><i /><i /><i /><LaurelBranch size={58} /></div>
      <div className="dl-page">
        <button type="button" className="dl-icon dl-book-close" aria-label="Close the journal" onClick={onClose}><X size={20} strokeWidth={1.4} /></button>
        {selected ? <Leaf prophecy={selected.p} verdict={selected.v} onBack={() => setOpen(null)} /> : <>
          <header className="dl-book-head"><LaurelBranch size={48} /><h2>{page === "record" ? "Your record" : "Prophecy Journal"}</h2><LaurelBranch size={48} flip /></header>
          <div className="dl-filters dl-pages" role="tablist" aria-label="Journal">
            <button type="button" role="tab" aria-selected={page === "prophecies"} aria-pressed={page === "prophecies"} onClick={() => setPage("prophecies")}>Prophecies<small>{rows.length}</small></button>
            <button type="button" role="tab" aria-selected={page === "record"} aria-pressed={page === "record"} onClick={() => setPage("record")}>Your record<small>{record.length}</small></button>
          </div>
          {page === "record" ? (record.length ? <ul className="dl-record">{record.map(r => <li key={r.trial}><img src={thumbFor(r.trial as Prophecy["trial"])} alt="" draggable={false} /><div><b>{r.name}</b><ul>{r.facts.map(f => <li key={f}>{f}</li>)}</ul></div></li>)}</ul>
            : <div className="dl-empty"><p>No round has been recorded yet.</p><p>Play a trial of the voyage and the game writes down what it measured here, the same facts Pythia may speak of.</p><SprigRule className="dl-empty-rule" /></div>) : <>
          <div className="dl-filters" role="group" aria-label="Show prophecies">{FILTERS.map(f => <button type="button" key={f} aria-pressed={filter === f} disabled={f !== "all" && count(f) === 0} onClick={() => setFilter(f)}>{f === "all" ? "All" : STATUS_LABELS[f]}<small>{count(f)}</small></button>)}</div>
          {shown.length > 0 ? <ul className="dl-rows">{shown.map(({ p, v }) => <li key={p.id}><button type="button" data-row={p.id} onClick={() => setOpen(p.id)}>
            <img src={thumbFor(p.trial)} alt="" draggable={false} />
            <span className="dl-row-text"><time dateTime={new Date(p.at).toISOString()}>{date(p.at)}</time><b>{p.title}</b><small>{trialOf(p)}{v.result ? `. ${v.result}` : ""}</small></span>
            <Status status={v.status} />
          </button></li>)}</ul>
            : <div className="dl-empty"><p>{rows.length ? `No prophecy is ${STATUS_LABELS[filter as ProphecyStatus].toLowerCase()}.` : "No prophecy has been written here yet."}</p>{!rows.length && <p>Ask Pythia for one, and save the card she gives you. It will wait here until a trial proves it or breaks it.</p>}<SprigRule className="dl-empty-rule" /></div>}
          </>}
          <footer className="dl-book-foot">
            <span>{SYNC[sync]}</span>
            {forget === null ? <button type="button" className="dl-link" onClick={() => setForget("ask")}>What the Oracle remembers</button>
              : <span className="dl-forget" role="group" aria-label="Ask the Oracle to forget">
                <em>{forget === "failed" ? "Your account could not be reached, so nothing was forgotten." : "This cannot be undone."}</em>
                <button type="button" className="dl-link" onClick={() => void onForget("conversation").then(ok => setForget(ok ? null : "failed"))}>Forget our conversations</button>
                <button type="button" className="dl-link" onClick={() => void onForget("everything").then(ok => setForget(ok ? null : "failed"))}>Forget everything</button>
                <button type="button" className="dl-link" onClick={() => setForget(null)}>Keep it all</button>
              </span>}
          </footer>
        </>}
      </div>
      <img className="dl-lamp" src="/art/oracle/candle.webp" alt="" draggable={false} /><i className="dl-lamp-glow" aria-hidden="true" />
    </section>
  </div>;
}
