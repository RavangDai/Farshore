// The CampaignDirector: where the story is, and the only thing that moves it.
//
// It holds the campaign state (chapter, stage, checkpoint, health, crew,
// items, encounters won, films seen, flags, chapters completed) and walks the
// chapter's stages in order. Gameplay events arrive through `dispatch`; the
// director records the facts they carry (a crewman found, an item taken, an
// encounter won) and, when one satisfies the current objective, makes the one
// transition the registry allows. What should happen next comes back as
// effects (play this film, wake that encounter, save, show a title), which the
// region's controller carries out. No UI component decides any of it.
//
// The rules that matter:
//   - a transition is only ever to the stage the registry names next;
//   - a film stage advances when its film ends (played or skipped);
//   - an objective is met only by a gameplay event, never by a film;
//   - a chapter is completed only from its last stage's gameplay objective;
//   - defeat returns to the last checkpoint, not the start of the chapter.
// Pure TypeScript: no Babylon, no DOM, unit-tested.

import { CHAPTERS, FIRST_CHAPTER, chapter as chapterById, stageOf, type ChapterDef, type ChapterId, type DirectorEffect, type StageDef } from "./chapters.ts";
import { applyCrewEvent, freshCrew, type CrewRecord } from "./crew.ts";
import { isGameplay, type CampaignEvent } from "./events.ts";
import { objectiveFailed, objectiveMet, type ObjectiveDef } from "./objectives.ts";

/**
 * Where a restart returns to. `facts` is the story as it stood when the checkpoint
 * was reached (crew, items, fights won): a restart puts them back, so going back to
 * "Defend Elpenor" after the fight means the fight again, never a fight already won
 * with no foes left. Films seen and flags (tutorials taught) are not rolled back.
 */
export type CheckpointFacts = { crew: CrewRecord[]; items: string[]; encounters: string[] };
export type CheckpointRecord = { id: string; chapter: ChapterId; stage: string; facts?: CheckpointFacts };

export type CampaignState = {
  chapter: ChapterId;
  /** The stage being played, or null while the chapter is not yet playable (the voyage waits for it). */
  stage: string | null;
  checkpoint: CheckpointRecord | null;
  /** Where the hero last stood on safe ground (null: spawn at the checkpoint). */
  position: [number, number, number] | null;
  yaw: number;
  health: number;
  crew: CrewRecord[];
  items: string[];
  encounters: string[];
  cinematics: string[];
  flags: string[];
  completedChapters: ChapterId[];
  playSeconds: number;
};

export type DirectorResult = {
  /** The stage changed (or the chapter completed). */
  advanced: boolean;
  completed: ChapterId | null;
  effects: DirectorEffect[];
};

export type Transition = { chapter: ChapterId; from: string | null; to: string; by: string };

export const MAX_HEALTH = 100;

export function freshCampaign(chapterId: ChapterId = FIRST_CHAPTER): CampaignState {
  const c = chapterById(chapterId) ?? CHAPTERS[0];
  return {
    chapter: c.id,
    stage: c.status === "playable" ? c.stages[0].id : null,
    checkpoint: null,
    position: null,
    yaw: 0,
    health: MAX_HEALTH,
    crew: freshCrew(),
    items: [],
    encounters: [],
    cinematics: [],
    flags: [],
    completedChapters: [],
    playSeconds: 0,
  };
}

const add = (list: string[], v: string) => (list.includes(v) ? list : [...list, v]);

export class CampaignDirector {
  state: CampaignState;
  readonly log: Transition[] = [];
  private chapters: readonly ChapterDef[];

  constructor(state: CampaignState, chapters: readonly ChapterDef[] = CHAPTERS) {
    this.state = state;
    this.chapters = chapters;
  }

  get chapter(): ChapterDef {
    const c = this.chapters.find(x => x.id === this.state.chapter);
    if (!c) throw new Error(`Chapter ${this.state.chapter} is not registered`);
    return c;
  }

  get stage(): StageDef | null {
    return this.state.stage ? (stageOf(this.chapter, this.state.stage) ?? null) : null;
  }

  get objective(): ObjectiveDef | null {
    return this.stage?.objective ?? null;
  }

  /** The chapter can be played now (it is built, and the story is inside it). */
  get playable() {
    return this.chapter.status === "playable" && !!this.stage;
  }

  flag(f: string) {
    return this.state.flags.includes(f);
  }

  setFlag(f: string) {
    this.state.flags = add(this.state.flags, f);
  }

  /**
   * What entering the current stage does. On a resume (Continue, a restart
   * after defeat) films marked `once` that were already seen are left out,
   * so the player never sits through a long film twice.
   */
  enterEffects(resume = false): DirectorEffect[] {
    const s = this.stage;
    if (!s) return [];
    return (s.enter ?? []).filter(e => !(resume && e.kind === "cinematic" && e.once && this.state.cinematics.includes(e.id)));
  }

  /** A gameplay or presentation event. Facts are recorded first, then the objective is checked. */
  dispatch(event: CampaignEvent): DirectorResult {
    const none: DirectorResult = { advanced: false, completed: null, effects: [] };
    const st = this.state;
    // Facts, whatever the stage.
    st.crew = applyCrewEvent(st.crew, event, st.chapter);
    switch (event.type) {
      case "item.collected":
        st.items = add(st.items, event.item);
        break;
      case "encounter.won":
      case "encounter.survived":
      case "encounter.escaped":
        st.encounters = add(st.encounters, event.encounter);
        break;
      case "trial.result":
        if (event.outcome === "won") st.encounters = add(st.encounters, event.encounter);
        break;
      case "cinematic.ended":
        st.cinematics = add(st.cinematics, event.cinematic);
        break;
      default:
        break;
    }
    const stage = this.stage;
    if (!stage || this.chapter.status !== "playable") return none;
    if (event.type === "player.defeated") return { ...none, effects: [{ kind: "restart" }] };
    const objective = stage.objective;
    if (objective && objectiveFailed(objective, event, stage.protects)) return { ...none, effects: [{ kind: "restart" }] };
    if (!objective) {
      // A film stage: only its own film ending moves on.
      if (event.type === "cinematic.ended" && event.cinematic === stage.film) return this.transition(stage.next, `film:${event.cinematic}${event.skipped ? " (skipped)" : ""}`);
      return none;
    }
    if (!isGameplay(event) || !objectiveMet(objective, event)) return none;
    return this.transition(stage.next, event.type);
  }

  /** Move to `to`, which must be what the registry names next. */
  private transition(to: string, by: string): DirectorResult {
    const stage = this.stage;
    if (!stage || to !== stage.next) throw new Error(`Invalid transition from ${stage?.id ?? "nothing"} to ${to}`);
    const from = stage.id;
    if (to === "complete") {
      // Guard the registry's promise at run time too: completion needs a gameplay objective.
      if (!stage.objective) throw new Error(`${this.chapter.id}/${from} cannot complete the chapter: it has no gameplay objective`);
      this.log.push({ chapter: this.chapter.id, from, to: "complete", by });
      return this.completeChapter();
    }
    if (!stageOf(this.chapter, to)) throw new Error(`Stage ${to} is not in ${this.chapter.id}`);
    this.state.stage = to;
    this.log.push({ chapter: this.chapter.id, from, to, by });
    const effects = this.enterEffects(false);
    const next = this.stage!;
    if (next.checkpoint) {
      this.state.checkpoint = { id: next.checkpoint, chapter: this.chapter.id, stage: next.id, facts: this.facts() };
      this.state.position = null;
      effects.push({ kind: "checkpoint", id: next.checkpoint }, { kind: "save" });
    }
    return { advanced: true, completed: null, effects };
  }

  private completeChapter(): DirectorResult {
    const done = this.chapter;
    const st = this.state;
    st.completedChapters = add(st.completedChapters, done.id) as ChapterId[];
    const next = done.next ? this.chapters.find(c => c.id === done.next) ?? null : null;
    const effects: DirectorEffect[] = [{ kind: "chapter.complete", chapter: done.id, next: next?.id ?? null }];
    if (next) {
      effects.push({ kind: "title", numeral: next.numeral, title: next.title });
      st.chapter = next.id;
      st.stage = next.status === "playable" ? next.stages[0].id : null;
      st.checkpoint = null;
      st.position = null;
    } else st.stage = null;
    effects.push({ kind: "save" });
    return { advanced: true, completed: done.id, effects };
  }

  /** After a defeat: back to the last checkpoint's stage, full health, its encounter fresh. */
  /** The story's facts now (copied: later events never change a checkpoint's record). */
  private facts(): CheckpointFacts {
    const st = this.state;
    return { crew: st.crew.map(c => ({ ...c, involvement: [...c.involvement] })), items: [...st.items], encounters: [...st.encounters] };
  }

  restartFromCheckpoint(): DirectorEffect[] {
    const cp = this.state.checkpoint;
    if (cp && cp.chapter === this.state.chapter && stageOf(this.chapter, cp.stage)) {
      if (cp.stage !== this.state.stage) this.log.push({ chapter: this.chapter.id, from: this.state.stage, to: cp.stage, by: "restart" });
      this.state.stage = cp.stage;
      if (cp.facts) {
        const f = cp.facts;
        this.state.crew = f.crew.map(c => ({ ...c, involvement: [...c.involvement] }));
        this.state.items = [...f.items];
        this.state.encounters = [...f.encounters];
      }
    }
    this.state.position = null;
    this.state.health = MAX_HEALTH;
    return this.enterEffects(true);
  }
}
