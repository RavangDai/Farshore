import { Compass, Sparkles, Star, Trophy } from "lucide-react";
import type { GameState } from "../../lib/arcade/arcade-runtime";
import { gameSummary, isAdventure, isCave } from "../../lib/arcade/arcade-runtime";
import { medalFor } from "../../lib/arcade/arcade";
import { fieldNotes } from "../../lib/story/field-notes";
import { TrialArtwork } from "../farshore-art";

export function FieldNotes({ id }: { id: GameState["id"] }) {
  const note = fieldNotes[id];
  return <div className="fs-field-notes"><span><Star size={13}/> Bonus</span><strong>{note.bonus}</strong><p>{note.lesson}</p></div>;
}

export function PerformanceSeals({ state: s }: { state: GameState }) {
  const bonus: [number, string] = isCave(s)
    ? [s.precision, "precise escapes"]
    : isAdventure(s)
      ? s.id === "lotus" ? [s.relicsFound, "relics found"] : s.id === "cyclops" ? [s.precision, "precise escapes"] : s.id === "aeolus" ? [s.perfectPasses, "perfect gates"] : [s.progress, "safe shores"]
      : s.id === "circe" ? [s.freed, "crew freed"] : s.id === "sirens" ? [s.perfects, "perfect strikes"] : s.id === "bow" ? [s.shots.filter(n => n === 12).length, "perfect shots"] : [s.successes, "deflections"];
  const damage = isCave(s) || isAdventure(s) || s.id === "scylla" || s.id === "cyclops" || s.id === "circe";
  return <div className="fs-performance-seals" aria-label="Encounter performance"><span><Star size={15}/><strong>{s.bestCombo}</strong> best streak</span><span><Compass size={15}/><strong>{bonus[0]}</strong> {bonus[1]}</span><span><Sparkles size={15}/><strong>{damage ? gameSummary(s).hits : s.misses}</strong> {damage ? "damage taken" : "misses"}</span></div>;
}

export function ResultFrieze({ state }: { state: GameState }) {
  const medal = medalFor(gameSummary(state)), stars = medal === "gold" ? 3 : medal === "silver" ? 2 : 1;
  return <div className={`fs-result-frieze ${state.won ? "victory" : "defeat"}`}><TrialArtwork id={state.id}/><div><span>{state.practice ? "Practice" : state.won ? "Trial complete" : "The sea was not kind"}</span>{state.won && !state.practice ? <div className="fs-result-stars" aria-label={`${medal} medal`}>{[0, 1, 2].map(i => <Star key={i} size={39} className={i < stars ? "earned" : ""} fill="currentColor"/>)}</div> : <Trophy size={34}/>}</div></div>;
}
