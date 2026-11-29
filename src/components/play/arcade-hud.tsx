"use client";
import { AlertTriangle, Brain, Compass, Footprints, Heart, Hourglass, Pause, Sparkles } from "lucide-react";
import { difficultyNames, trialFor, type Difficulty, type TrialId } from "../../lib/arcade/arcade";
import { isAdventure, isBow, isCave, type GameState } from "../../lib/arcade/arcade-runtime";
import { caveProgress, START_GAP } from "../../lib/encounters/cave-runner";
import { BOW, bowScoreShown } from "../../lib/encounters/mythic";
import { encounterCue, fieldNotes } from "../../lib/story/field-notes";
import { ART } from "../../lib/art";
import type { InspectorMode } from "../ai/ai-inspector";
import { SigilGlyph } from "../cinema/icons";

function Hearts({ lives, max }: { lives: number; max: number }) {
  return (
    <div className="fs-hud-hearts" aria-label={`${Math.max(0, lives)} of ${max} lives remaining`}>
      {Array.from({ length: max }, (_, i) => (
        <Heart key={i} size={15} className={i < lives ? "full" : "empty"} fill="currentColor" strokeWidth={1.4} />
      ))}
    </div>
  );
}

function Laurel({ flip = false }: { flip?: boolean }) {
  return (
    <svg className="hud-laurel" viewBox="0 0 40 40" width="26" height="26" aria-hidden="true" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M30 36C16 32 9 22 10 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      {[0, 1, 2, 3, 4].map(i => {
        const y = 30 - i * 5.4, x = 26 - i * 3.2 - (i > 2 ? (i - 2) * 1.4 : 0);
        return <path key={i} d={`M${x} ${y}c-5-1-8-5-8-9 4 0 8 3 8 9z`} fill="currentColor" opacity={0.9 - i * 0.08} />;
      })}
    </svg>
  );
}

/**
 * The in-frame HUD: minimal and cinematic. Top-left, the captain and score;
 * top-centre, the trial's laurelled title and objective; top-right, the
 * clock, the AI Insights toggle and pause. Along the bottom, only what the
 * rival is doing right now. Detailed reasoning lives in the AI Insights
 * drawer, never on the playfield.
 */
export function ArcadeHUD({
  state,
  difficulty,
  practice,
  mode,
  onMode,
  onPause,
  intent,
  scene = false,
}: {
  state: GameState;
  difficulty: Difficulty;
  practice: boolean;
  mode: InspectorMode;
  onMode: (mode: InspectorMode) => void;
  onPause: () => void;
  /** What the rival is doing right now, read from the engine's own state (never invented). */
  intent?: { who: string; text: string } | null;
  /** Painted scenes carry their own in-world prompts; the cue box is kept for screen readers only. */
  scene?: boolean;
}) {
  const trial = trialFor(state.id as TrialId);
  const cue = encounterCue(state);
  const notes = fieldNotes[state.id as TrialId];
  const cave = isCave(state);
  const lotus = isAdventure(state) && state.id === "lotus" ? state : null;
  const lives = cave ? 3 - state.hits : lotus ? 3 - lotus.hits : null;
  const progress = cave ? caveProgress(state) : isBow(state) ? (state.shots.length + state.rivalShots.length) / ((state.practice ? 1 : BOW.turns) * 2) : 0;
  const timed = "duration" in state ? state.duration : null;
  const seconds = timed === null ? null : Math.ceil(Math.max(0, timed - state.elapsed) / 1000);
  const open = mode !== "immersive";
  const score = (isBow(state) ? bowScoreShown(state).score : state.score).toLocaleString();

  return (
    <>
      <header className="fs-arcade-hud hud2">
        <div className="hud2-left">
          <span
            className="hud2-portrait"
            role="img"
            aria-label="Odysseus"
            style={{ backgroundImage: `url('${ART.hd.trials}')`, backgroundSize: "400% 300%", backgroundPosition: "0% 100%" }}
          />
          <div className="hud2-captain">
            <span className="hud2-label">Score</span>
            <strong className="hud2-score">{score}</strong>
            {lotus && (
              <span className="hud2-crew" aria-label={`${lotus.rescued} of ${lotus.practice ? 1 : 3} crew aboard`}>
                Crew <b>{lotus.rescued}/{lotus.practice ? 1 : 3}</b>
              </span>
            )}
            {lives !== null && <Hearts lives={lives} max={3} />}
            {cave && (
              <span className="hud2-sub">
                <Sparkles size={10} /> Sheep {state.sheepSaved}
              </span>
            )}
          </div>
        </div>

        <div className="hud2-centre">
          <h2 className="hud2-title">
            <Laurel />
            <span>{trial.title}</span>
            <Laurel flip />
          </h2>
          <span className="hud2-objective">
            {practice ? "Practice · " : ""}
            {cave ? (state.zone === "cave" ? "The narrow passage" : state.zone === "collapse" ? "The collapsing hall" : "Daylight ahead") : trial.kind} · {difficultyNames[difficulty]}
          </span>
          {(cave || isBow(state)) && (
            <div className="hud2-track" role="progressbar" aria-label={cave ? "Escape progress" : "Encounter progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <i style={{ width: `${Math.min(100, progress * 100)}%` }} />
              {cave && <b style={{ left: "40%" }} />}
              {cave && <b style={{ left: "78%" }} />}
            </div>
          )}
        </div>

        <div className="hud2-right">
          {cave && (
            <div className="hud2-chase" data-close={state.cyclops.gap < 26} aria-label={`Polyphemus is ${Math.round(state.cyclops.gap)} metres behind`}>
              <span className="hud2-label">
                <Footprints size={10} /> Polyphemus <b>{Math.round(state.cyclops.gap)} m</b>
              </span>
              <span className="hud2-chase-bar">
                <i style={{ width: `${Math.max(2, 100 - (state.cyclops.gap / START_GAP) * 100)}%` }} />
              </span>
            </div>
          )}
          {seconds !== null && (
            <div className="hud2-clock" aria-label={`${seconds} seconds left`}>
              <Hourglass size={16} />
              <strong>{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</strong>
            </div>
          )}
          <button
            className="hud2-btn hud2-ai"
            aria-pressed={open}
            onClick={() => onMode(open ? "immersive" : "insights")}
            aria-label={open ? "Close AI insights (F3)" : "Open AI insights (F3)"}
            title="AI insights (F3)"
          >
            <Brain size={17} />
          </button>
          <button className="hud2-btn" onClick={onPause} aria-label="Pause (Esc)" title="Pause (Esc)">
            <Pause size={17} fill="currentColor" strokeWidth={1} />
          </button>
        </div>
      </header>

      <div />

      <footer className="fs-hud-foot hud2-foot" data-scene={scene || undefined}>
        {intent?.text ? (
          <span className="hud2-intent" aria-live="off" title={intent.text}>
            <SigilGlyph size={16} />
            <b>{intent.who}</b>
            <span>{intent.text}</span>
          </span>
        ) : (
          <span />
        )}
        <div className={`fs-hud-cue${scene ? " sr-only" : ""}`} data-danger={!!cue.danger} role="status" aria-live="polite">
          <span aria-hidden="true">{cue.danger ? <AlertTriangle size={17} /> : <Compass size={17} />}</span>
          <div>
            <strong>{cue.title}</strong>
            <p>{cue.detail}</p>
          </div>
        </div>
        <div className="fs-hud-keys" aria-hidden="true">
          {notes.keys.map(key => (
            <kbd key={key}>{key}</kbd>
          ))}
        </div>
      </footer>
    </>
  );
}
