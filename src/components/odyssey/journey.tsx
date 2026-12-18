"use client";
// The Odyssey's screens around play: Journey Progress (the whole voyage as a
// timeline, honest about what is built), Chapter Select (replay a finished
// chapter in its own slot, never touching the journey), New Journey (asks
// before replacing a journey; the difficulty), and the pause menu.

import { useState } from "react";
import { ArrowLeft, Check, Gem, Keyboard, Lock, Map as MapIcon, Play, RotateCcw, Ship, SlidersHorizontal, Swords } from "lucide-react";
import { CHAPTERS, type ChapterDef, type ChapterId } from "../../campaign/chapters";
import { canReplay, journeySummary, type CampaignSave } from "../../campaign/save";
import type { CampaignSnapshot } from "../../campaign/campaign-store";
import type { WorldSnapshot } from "../../engine/world/core/world-store";
import type { InputManager } from "../../systems/input/manager";
import { profiles } from "../../systems/input/profiles";
import type { Difficulty } from "../../systems/combat/enemy-brain";
import { GlassMaterialFields, WorldSettingsFields } from "../open-world/pause-menu";
import { OdysseyKey } from "./campaign-hud";
import { WORLD } from "../../lib/lore/names";

/** The prologue's stages as the player sees them (objective labels, in order, without repeats). */
function milestones(c: ChapterDef) {
  const seen = new Set<string>();
  const out: { stage: string; label: string }[] = [];
  for (const s of c.stages) {
    const label = s.objective?.label;
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ stage: s.id, label });
  }
  return out;
}

export function JourneyTimeline({ save, stage }: { save: CampaignSave | null; stage?: string | null }) {
  const j = journeySummary(save);
  const current = j.chapter?.id ?? null;
  const now = stage ?? save?.stage ?? null;
  return (
    <ol className="od-timeline" aria-label="Journey Progress">
      {CHAPTERS.map(c => {
        const done = j.completed.has(c.id);
        const here = c.id === current && !done;
        const status = done ? "done" : here ? "current" : c.status === "planned" ? "planned" : "ahead";
        const marks = here && c.status === "playable" ? milestones(c) : [];
        const at = now ? c.stages.findIndex(s => s.id === now) : -1;
        // The milestone the player is on: the current stage's objective (a film stage: the first).
        const label = at >= 0 ? c.stages[at].objective?.label ?? null : null;
        const activeIdx = label ? marks.findIndex(m => m.label === label) : at >= 0 ? 0 : -1;
        return (
          <li key={c.id} data-status={status}>
            <i className="od-timeline-dot" aria-hidden="true">{done ? <Check size={11} strokeWidth={3} /> : here ? <Ship size={11} /> : null}</i>
            <div>
              <p className="od-title-numeral">{c.numeral}</p>
              <h3>{c.title}</h3>
              <p className="od-timeline-line">{c.line}</p>
              <p className="od-timeline-status">
                {done ? "Completed" : here ? (c.status === "playable" ? "You are here" : "Your journey waits here: this chapter is still being charted") : c.status === "planned" ? "Still being charted" : "Ahead"}
              </p>
              {marks.length > 0 && (
                <ul className="od-timeline-steps">
                  {marks.map((m, i) => <li key={m.stage} data-done={i < activeIdx || undefined} data-active={i === activeIdx || undefined}>{m.label}</li>)}
                </ul>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ChapterSelect({ save, onReplay, onBack }: { save: CampaignSave | null; onReplay: (id: ChapterId) => void; onBack: () => void }) {
  const j = journeySummary(save);
  return (
    <section className="od-screen ow-glass" aria-labelledby="od-chapters-title">
      <header className="od-screen-head">
        <button type="button" className="ow-text-button" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" /> Back</button>
        <h1 id="od-chapters-title">Chapter Select</h1>
        <p>Replay a chapter you have finished. A replay keeps its own save: your journey is not changed.</p>
      </header>
      <ul className="od-chapters">
        {CHAPTERS.map(c => {
          const replay = canReplay(save, c.id);
          const done = j.completed.has(c.id);
          return (
            <li key={c.id} data-status={replay ? "open" : c.status === "planned" ? "planned" : "locked"}>
              <p className="od-title-numeral">{c.numeral}</p>
              <h3>{c.title}</h3>
              <p className="od-timeline-line">{c.line}</p>
              {replay ? (
                <button type="button" className="ow-button" onClick={() => onReplay(c.id)}><Play size={14} aria-hidden="true" /> Replay</button>
              ) : (
                <p className="od-chapter-lock"><Lock size={12} aria-hidden="true" /> {c.status === "planned" ? "Still being charted" : done ? "Not available" : `Finish ${c.numeral} on your journey to replay it`}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const DIFFICULTIES: { id: Difficulty; label: string; line: string }[] = [
  { id: "easy", label: "Story", line: "Slower, clearer attacks. For the tale more than the fight." },
  { id: "normal", label: "Hero", line: "The fights as they are meant to be: read the wind-up, answer it." },
  { id: "hard", label: "Legend", line: "Quicker reads, tighter openings, foes that press together. Never unfair damage." },
];

export function NewJourney({ save, onBegin, onBack }: { save: CampaignSave | null; onBegin: (difficulty: Difficulty) => void; onBack: () => void }) {
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [confirm, setConfirm] = useState(false);
  const j = journeySummary(save);
  return (
    <section className="od-screen od-new ow-glass" aria-labelledby="od-new-title">
      <header className="od-screen-head">
        <button type="button" className="ow-text-button" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" /> Back</button>
        <h1 id="od-new-title">The Journey</h1>
        <p>A storm, a wreck, and {WORLD.sea} between you and {WORLD.veil}. Choose how hard the way is.</p>
      </header>
      <div className="od-difficulty" role="radiogroup" aria-label="Difficulty">
        {DIFFICULTIES.map(d => (
          <button key={d.id} type="button" role="radio" aria-checked={difficulty === d.id} className="od-difficulty-option" onClick={() => setDifficulty(d.id)}>
            <b>{d.label}</b>
            <span>{d.line}</span>
          </button>
        ))}
      </div>
      {j.hasJourney && confirm ? (
        <div className="ow-confirm" role="group" aria-label="Replace your journey?">
          <p>Begin again from the storm? Your journey ({j.chapter?.numeral}: {j.chapter?.title}) will be replaced. Arcade trials, the open world and chapter replays are not touched.</p>
          <div>
            <button type="button" className="ow-button" onClick={() => onBegin(difficulty)}>Begin a new journey</button>
            <button type="button" className="ow-text-button" onClick={() => setConfirm(false)}>Keep my journey</button>
          </div>
        </div>
      ) : (
        <button type="button" className="ow-button od-begin" onClick={() => (j.hasJourney ? setConfirm(true) : onBegin(difficulty))} autoFocus>
          <Swords size={15} aria-hidden="true" /> {j.hasJourney ? "New Journey" : "Begin the journey home"}
        </button>
      )}
    </section>
  );
}

/** A journey that has reached a chapter still being charted: where it waits, and what can be done meanwhile. */
export function JourneyWaits({ save, onChapters, onMenu }: { save: CampaignSave; onChapters: () => void; onMenu: () => void }) {
  const j = journeySummary(save);
  return (
    <section className="od-screen ow-glass" aria-labelledby="od-waits-title">
      <header className="od-screen-head">
        <h1 id="od-waits-title">{j.chapter ? `${j.chapter.numeral}: ${j.chapter.title}` : "The journey"}</h1>
        <p>Your crew is aboard and the course is set, but this chapter is still being charted. Your journey is saved here and will continue from this point.</p>
      </header>
      <JourneyTimeline save={save} />
      <nav className="od-end-actions">
        <button type="button" className="ow-button" onClick={onChapters}><RotateCcw size={14} aria-hidden="true" /> Chapter Select</button>
        <button type="button" className="ow-button ow-button-quiet" onClick={onMenu}><ArrowLeft size={14} aria-hidden="true" /> Main menu</button>
      </nav>
    </section>
  );
}

function OdysseyControls({ input }: { input?: InputManager }) {
  return (
    <ul className="ow-controls-list">
      <li>
        <span className="ow-controls-keys"><kbd className="ow-mouse">Mouse</kbd></span>
        <span>Look around; left button strikes, right button raises the shield</span>
      </li>
      {profiles.odyssey.controls.map(c => (
        <li key={c.action}>
          <span className="ow-controls-keys"><OdysseyKey input={input} action={c.action} small /></span>
          <span>{c.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function CampaignPauseMenu({ c, w, save, replay, input, dev, onResume, onRestart, onExit }: {
  c: CampaignSnapshot;
  w: WorldSnapshot;
  save: CampaignSave | null;
  replay: boolean;
  input?: InputManager;
  dev: boolean;
  onResume: () => void;
  onRestart: () => void;
  onExit: () => void;
}) {
  const [tab, setTab] = useState<"journey" | "settings" | "glass" | "controls">("journey");
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const chapter = CHAPTERS.find(x => x.id === c.chapter);
  const canRestart = !c.cinematic && !c.chapterEnd && !!c.stage && c.stage !== "storm";
  return (
    <div className="ow-pause-wrap">
      <section className="ow-pause ow-glass od-pause" role="dialog" aria-modal="true" data-input-pause aria-labelledby="od-pause-title">
        <div className="ow-pause-main">
          <p className="ow-pause-kicker">{replay ? "Paused · Chapter replay" : "Paused"}</p>
          <h2 id="od-pause-title">{chapter ? `${chapter.numeral}: ${chapter.title}` : "The Journey"}</h2>
          {c.objective && <p className="ow-pause-progress">{c.objective.label} · Crew {c.crew.rescued} / {c.crew.total}</p>}
          <nav className="ow-pause-actions" aria-label="Pause menu">
            <button type="button" className="ow-button" onClick={onResume} autoFocus>
              <Play size={15} aria-hidden="true" /> Resume Journey <kbd>Esc</kbd>
            </button>
            {!confirm ? (
              <button type="button" className="ow-button ow-button-quiet" disabled={!canRestart} onClick={() => setConfirm(true)}>
                <RotateCcw size={15} aria-hidden="true" /> Restart Checkpoint
              </button>
            ) : (
              <div className="ow-confirm" role="group" aria-label="Restart from the checkpoint?">
                <p>Go back to the last checkpoint? Anything since then is lost; the journey before it is kept.</p>
                <div>
                  <button type="button" className="ow-button" onClick={onRestart}>Restart</button>
                  <button type="button" className="ow-text-button" onClick={() => setConfirm(false)}>Keep going</button>
                </div>
              </div>
            )}
            <button type="button" className="ow-button ow-button-quiet" disabled={leaving} onClick={() => { setLeaving(true); onExit(); }}>
              <ArrowLeft size={15} aria-hidden="true" /> {leaving ? "Saving…" : "Return to Main Menu"}
            </button>
          </nav>
          <p className="ow-note">{replay ? "A replay saves to its own slot; your journey is unchanged." : "The journey saves at each checkpoint, after each rescue, and when you leave."}</p>
        </div>
        <div className="ow-pause-side">
          <div className="ow-tabs" role="tablist" aria-label="Pause menu sections">
            <button type="button" role="tab" aria-selected={tab === "journey"} onClick={() => setTab("journey")}><MapIcon size={14} aria-hidden="true" /> Journey</button>
            <button type="button" role="tab" aria-selected={tab === "settings"} onClick={() => setTab("settings")}><SlidersHorizontal size={14} aria-hidden="true" /> Settings</button>
            <button type="button" role="tab" aria-selected={tab === "glass"} onClick={() => setTab("glass")}><Gem size={14} aria-hidden="true" /> Glass</button>
            <button type="button" role="tab" aria-selected={tab === "controls"} onClick={() => setTab("controls")}><Keyboard size={14} aria-hidden="true" /> Controls</button>
          </div>
          <div className="ow-tab-body" role="tabpanel">
            {tab === "journey" ? <JourneyTimeline save={save} stage={c.stage} />
              : tab === "settings" ? (
                <>
                  <WorldSettingsFields detected={w.detectedPreset} dev={dev} />
                  <p className="ow-note">Volume, subtitles and reduced motion follow the game's main Settings.</p>
                </>
              )
              : tab === "glass" ? <GlassMaterialFields />
              : <OdysseyControls input={input} />}
          </div>
        </div>
      </section>
    </div>
  );
}
