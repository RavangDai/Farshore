// What makes a recorded round stand out against the rounds before it. Pure
// arithmetic over TrialAttempt records, written by the game from its own
// measurements.

import type { TrialId } from "../arcade/arcade.ts";
import { TRIAL_COPY } from "../cinema/scenes.ts";
import type { TrialAttempt } from "./types.ts";

export const trialName = (id: TrialId) => TRIAL_COPY[id].short.replace(/’/g, "'");

/** Finished voyage rounds at one trial, oldest first. */
export const voyageRounds = (attempts: TrialAttempt[], trial: TrialId) =>
  attempts.filter(a => a.trial === trial && a.mode === "voyage" && (a.outcome === "won" || a.outcome === "lost")).sort((a, b) => a.at - b.at);

/** What made a round stand out against everything recorded before it. */
export function notablesOf(attempt: Omit<TrialAttempt, "notables">, earlier: TrialAttempt[]): string[] {
  if (attempt.outcome === "abandoned") return [];
  const name = trialName(attempt.trial), out: string[] = [];
  if (attempt.mode === "race" || attempt.mode === "hunt") {
    if (attempt.outcome === "won" && !earlier.some(a => a.mode === attempt.mode && a.outcome === "won")) out.push(attempt.mode === "race" ? "First win in the rescue race" : "First hunt won");
    return out;
  }
  if (attempt.mode !== "voyage") return out;
  const rounds = voyageRounds(earlier, attempt.trial);
  let run = 0;
  for (let i = rounds.length - 1; i >= 0 && rounds[i].outcome === "lost"; i--) run++;
  if (attempt.outcome === "won") {
    if (!rounds.some(a => a.outcome === "won")) out.push(`First victory at ${name}`);
    if (run >= 2) out.push(`Ended a run of ${run} defeats at ${name}`);
    if ((attempt.metrics.hitsTaken ?? 1) === 0 && attempt.metrics.hitsTaken !== undefined) out.push(`Cleared ${name} untouched`);
  } else if (run + 1 >= 3) out.push(`${run + 1} defeats in a row at ${name}`);
  if (rounds.length && attempt.score > Math.max(...rounds.map(a => a.score))) out.push(`Best score yet at ${name}: ${attempt.score}`);
  return out;
}
