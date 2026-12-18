// The campaign registry: FARSHORE, THE JOURNEY HOME, as data.
//
// Ten chapters, from the storm that wrecks the ship to the return to Ithaca.
// Only chapters marked "playable" can be started; the rest are registered so
// later phases add stages, not structure, and so the Journey Progress can show
// the whole voyage honestly ("still being charted"), never an unfinished
// island dressed up as an adventure.
//
// A playable chapter is an ordered list of stages. Each stage has one
// objective (or, for a film, the film it waits for), what happens on entering
// it (films, encounters, music, a tutorial hint, a checkpoint) and the stage
// that follows. The CampaignDirector walks this list and nothing else.

import type { TrialId } from "../lib/arcade/arcade.ts";
import type { CrewId } from "./events.ts";
import type { ObjectiveDef } from "./objectives.ts";
import { GAME } from "../lib/lore/names.ts";

export type ChapterId = "prologue" | "chapter-1" | "chapter-2" | "chapter-3" | "chapter-4" | "chapter-5" | "chapter-6" | "chapter-7" | "chapter-8" | "epilogue";

export type MusicState = "silence" | "storm" | "shipwreck" | "exploration" | "mystery" | "combat" | "discovery" | "boss" | "escape" | "victory" | "home";

export type TutorialId = "move" | "look" | "jump" | "interact" | "sprint" | "attack" | "block" | "dodge";

export type DirectorEffect =
  /** Play a film. `once`: not again when the stage is re-entered from a checkpoint. */
  | { kind: "cinematic"; id: string; once?: boolean }
  | { kind: "encounter"; id: string; action: "activate" | "end" }
  | { kind: "checkpoint"; id: string }
  | { kind: "save" }
  | { kind: "music"; state: MusicState }
  | { kind: "tutorial"; id: TutorialId }
  /** A crewman calls out (his line, by id). */
  | { kind: "call"; crew: CrewId; line: string }
  | { kind: "title"; numeral: string; title: string }
  | { kind: "chapter.complete"; chapter: ChapterId; next: ChapterId | null }
  /** Launch an arcade trial as this encounter (CampaignEncounterAdapter). */
  | { kind: "trial"; trial: TrialId; encounter: string }
  | { kind: "restart" };

export type StageDef = {
  id: string;
  /** The objective the player works on; null for a film stage. */
  objective: ObjectiveDef | null;
  /** For a film stage: the film whose end moves the story on (played or skipped). */
  film?: string;
  enter?: readonly DirectorEffect[];
  /** Entering this stage saves a checkpoint here (a safe spawn the region names). */
  checkpoint?: string;
  /** The protected crewman of a `protect` objective. */
  protects?: CrewId;
  /** The next stage, or "complete" (allowed only after a gameplay objective). */
  next: string | "complete";
};

export type ChapterDef = {
  id: ChapterId;
  order: number;
  numeral: string;
  title: string;
  /** One line for the Journey Progress and Chapter Select. */
  line: string;
  /** The world region the chapter is played in (null while it is unbuilt). */
  region: string | null;
  status: "playable" | "planned";
  /** The kind of play it leans on (the variety the chapter is built for). */
  focus: readonly string[];
  /** The existing arcade game that becomes its signature encounter. */
  trial?: TrialId;
  stages: readonly StageDef[];
  next: ChapterId | null;
};

const PROLOGUE_STAGES: readonly StageDef[] = [
  {
    id: "storm",
    objective: null,
    film: "against-the-tide",
    enter: [{ kind: "music", state: "storm" }, { kind: "cinematic", id: "against-the-tide" }],
    next: "awaken",
  },
  {
    id: "awaken",
    objective: null,
    film: "awakening",
    checkpoint: "beach",
    enter: [{ kind: "music", state: "shipwreck" }, { kind: "cinematic", id: "awakening", once: true }],
    next: "wreckage",
  },
  {
    id: "wreckage",
    objective: { id: "wreckage", type: "reach", target: "wreckage", label: "Find the surviving crew", hint: "Walk to the wreckage" },
    checkpoint: "beach",
    enter: [{ kind: "tutorial", id: "move" }],
    next: "voice",
  },
  {
    id: "voice",
    objective: { id: "voice", type: "find-crew", target: "polites", label: "Find the surviving crew", hint: "Someone is calling behind you" },
    enter: [{ kind: "call", crew: "polites", line: "polites-call" }, { kind: "tutorial", id: "look" }],
    next: "beam",
  },
  {
    id: "beam",
    objective: { id: "beam", type: "reach", target: "past-the-mast", label: "Head inland", hint: "Climb over the fallen mast" },
    // Polites is with the hero now: saved (a closed tab does not lose him), the checkpoint stays on the beach.
    enter: [{ kind: "tutorial", id: "jump" }, { kind: "save" }],
    next: "crate",
  },
  {
    id: "crate",
    objective: { id: "crate", type: "examine", target: "prologue.crate", label: "Search the wreckage", hint: "A supply crate has washed up by the dunes" },
    enter: [{ kind: "tutorial", id: "interact" }],
    next: "footprints",
  },
  {
    id: "footprints",
    objective: { id: "footprints", type: "reach", target: "grove-edge", label: "Follow the footprints inland", hint: "Someone was dragged toward the olive grove" },
    // Armed: saved with the sword and shield.
    enter: [{ kind: "call", crew: "elpenor", line: "elpenor-call" }, { kind: "tutorial", id: "sprint" }, { kind: "music", state: "exploration" }, { kind: "save" }],
    next: "defend",
  },
  {
    id: "defend",
    objective: { id: "defend", type: "protect", target: "grove-ambush", label: "Defend Pell", hint: "Strangers in violet hoods have him cornered" },
    checkpoint: "grove",
    protects: "elpenor",
    enter: [{ kind: "music", state: "combat" }, { kind: "encounter", id: "grove-ambush", action: "activate" }, { kind: "tutorial", id: "attack" }],
    next: "elpenor",
  },
  {
    id: "elpenor",
    objective: { id: "elpenor", type: "find-crew", target: "elpenor", label: "See to Pell" },
    enter: [{ kind: "music", state: "discovery" }, { kind: "save" }],
    next: "ruins",
  },
  {
    id: "ruins",
    objective: { id: "ruins", type: "reach", target: "temple-steps", label: "Find Harrow", hint: "Follow the trail of crushed dreambloom petals to the ruins" },
    // Pell's rescue is saved, as Tobin's is (the next checkpoint is the temple).
    enter: [{ kind: "music", state: "mystery" }, { kind: "save" }],
    next: "warden",
  },
  {
    id: "warden",
    objective: { id: "warden", type: "defeat", target: "warden-of-the-shore", label: "Defeat the Thornwarden of the Shore" },
    checkpoint: "temple",
    enter: [{ kind: "cinematic", id: "warden-intro", once: true }, { kind: "music", state: "boss" }, { kind: "encounter", id: "warden-of-the-shore", action: "activate" }],
    next: "eurylochus",
  },
  {
    id: "eurylochus",
    objective: { id: "eurylochus", type: "find-crew", target: "eurylochus", label: "Free Harrow" },
    enter: [{ kind: "music", state: "victory" }, { kind: "save" }],
    next: "regroup",
  },
  {
    id: "regroup",
    objective: { id: "regroup", type: "board", target: "ships-boat", count: 3, label: "Return to the beach with your crew", hint: "Launch the ship's boat" },
    checkpoint: "temple-after",
    enter: [{ kind: "cinematic", id: "lotus-clue", once: true }, { kind: "music", state: "exploration" }],
    next: "complete",
  },
];

export const CHAPTERS: readonly ChapterDef[] = [
  {
    id: "prologue", order: 0, numeral: "Prologue", title: "The Shipwreck",
    line: "A storm takes the ship. You wake on a strange shore with your crew scattered.",
    region: "forgotten-shore", status: "playable", focus: ["survival", "exploration", "first combat", "rescue"],
    stages: PROLOGUE_STAGES, next: "chapter-1",
  },
  {
    id: "chapter-1", order: 1, numeral: "Chapter I", title: "The Hushbloom Garden",
    line: "An island asleep among its flowers, its gardens watched by the Thornwardens.",
    region: null, status: "planned", focus: ["rescue", "stealth", "boss", "maze escape"], trial: "lotus", stages: [], next: "chapter-2",
  },
  {
    id: "chapter-2", order: 2, numeral: "Chapter II", title: "The Deepshepherd's Hollow",
    line: "A chained giant, a stone on a chain, and a long run to daylight.",
    region: null, status: "planned", focus: ["puzzle", "stealth", "escape"], trial: "cyclops", stages: [], next: "chapter-3",
  },
  {
    id: "chapter-3", order: 3, numeral: "Chapter III", title: "The Gale Reaches",
    line: "Beacons in a line across the reaches, and a great shape in the wind above them.",
    region: null, status: "planned", focus: ["sailing", "navigation"], trial: "aeolus", stages: [], next: "chapter-4",
  },
  {
    id: "chapter-4", order: 4, numeral: "Chapter IV", title: "The Glass Conservatory",
    line: "A greenhouse under a red sun, and an alchemist who listens to the Sleeper.",
    region: null, status: "planned", focus: ["puzzle", "intrigue"], trial: "circe", stages: [], next: "chapter-5",
  },
  {
    id: "chapter-5", order: 5, numeral: "Chapter V", title: "The Choir Narrows",
    line: "Masked singers on the coral spires, and a song that knows your name.",
    region: null, status: "planned", focus: ["rhythm", "resistance"], trial: "sirens", stages: [], next: "chapter-6",
  },
  {
    id: "chapter-6", order: 6, numeral: "Chapter VI", title: "The Gullet Strait",
    line: "A whirlpool on one side, a leviathan in the cliff on the other.",
    region: null, status: "planned", focus: ["escape", "survival"], trial: "scylla", stages: [], next: "chapter-7",
  },
  {
    id: "chapter-7", order: 7, numeral: "Chapter VII", title: "The Driftwreck Crossing",
    line: "A graveyard of drifting hulls, and a storm that will not let you leave.",
    region: null, status: "planned", focus: ["survival", "storm"], trial: "calypso", stages: [], next: "chapter-8",
  },
  {
    id: "chapter-8", order: 8, numeral: "Chapter VIII", title: "The Hall of Twelve Rings",
    line: "Saltspire, a rival captain, and one arrow through twelve rings.",
    region: "ithaca", status: "planned", focus: ["rivalry", "archery"], trial: "bow", stages: [], next: "epilogue",
  },
  {
    id: "epilogue", order: 9, numeral: "Epilogue", title: GAME.subtitle,
    line: "Eight stones lit, and the Veil parting.",
    region: null, status: "planned", focus: ["revelation"], stages: [], next: null,
  },
];

const BY_ID = new Map(CHAPTERS.map(c => [c.id, c]));

export function chapter(id: string): ChapterDef | undefined {
  return BY_ID.get(id as ChapterId);
}

export function isChapterId(v: unknown): v is ChapterId {
  return typeof v === "string" && BY_ID.has(v as ChapterId);
}

export function stageOf(c: ChapterDef, id: string): StageDef | undefined {
  return c.stages.find(s => s.id === id);
}

export const FIRST_CHAPTER: ChapterId = "prologue";

/**
 * Check the registry's own rules (the unit tests run it): stages chain in
 * order with no dead ends, every `next` exists, only the last stage
 * completes the chapter and it completes on a gameplay objective (never a
 * film), planned chapters have no stages, and `next` chapters exist.
 */
export function lintChapters(list: readonly ChapterDef[] = CHAPTERS): string[] {
  const problems: string[] = [];
  const ids = new Set(list.map(c => c.id));
  list.forEach((c, i) => {
    if (c.order !== i) problems.push(`${c.id}: order ${c.order} should be ${i}`);
    if (c.next && !ids.has(c.next)) problems.push(`${c.id}: next chapter ${c.next} is not registered`);
    if (c.status === "planned") {
      if (c.stages.length) problems.push(`${c.id}: a planned chapter has stages`);
      return;
    }
    if (!c.region) problems.push(`${c.id}: a playable chapter needs a region`);
    if (!c.stages.length) problems.push(`${c.id}: a playable chapter has no stages`);
    const stageIds = new Set(c.stages.map(s => s.id));
    if (stageIds.size !== c.stages.length) problems.push(`${c.id}: duplicate stage ids`);
    c.stages.forEach((s, k) => {
      const last = k === c.stages.length - 1;
      if (s.objective && s.film) problems.push(`${c.id}/${s.id}: a stage has an objective or a film, not both`);
      if (!s.objective && !s.film) problems.push(`${c.id}/${s.id}: a stage needs an objective or a film`);
      if (last) {
        if (s.next !== "complete") problems.push(`${c.id}/${s.id}: the last stage must complete the chapter`);
        if (!s.objective) problems.push(`${c.id}/${s.id}: the chapter must complete on a gameplay objective, not a film`);
      } else if (s.next !== c.stages[k + 1].id) problems.push(`${c.id}/${s.id}: next should be ${c.stages[k + 1].id}, is ${s.next}`);
      if (s.objective?.type === "protect" && !s.protects) problems.push(`${c.id}/${s.id}: a protect objective names no crewman`);
    });
  });
  return problems;
}
