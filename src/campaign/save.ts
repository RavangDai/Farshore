// The campaign's checkpoint record: versioned, validated, and kept in its own
// slot apart from everything else Farshore saves.
//
//   main    the journey: what Continue Journey resumes.
//   replay  a chapter replayed from Chapter Select; it never touches `main`.
//
// The arcade's progress (localStorage and the account database) and the free
// open world's region saves (IndexedDB "farshore-open-world") are never read
// or written here. Everything loaded is checked against the registry: an
// unknown chapter or stage, a stage of an unplayable chapter, a position off
// the map or impossible numbers are dropped or replaced, and a record that
// cannot be read at all counts as no save (Continue Journey stays hidden).

import { CHAPTERS, chapter as chapterById, isChapterId, stageOf, type ChapterId } from "./chapters.ts";
import { parseCrew } from "./crew.ts";
import { MAX_HEALTH, type CampaignState, type CheckpointFacts, type CheckpointRecord } from "./director.ts";

export const CAMPAIGN_SAVE_VERSION = 1;

export type SaveSlot = "main" | "replay";

export type CampaignSave = CampaignState & {
  version: 1;
  slot: SaveSlot;
  savedAt: number;
  /** For the replay slot: the chapter being replayed. */
  replayOf: ChapterId | null;
};

const ID = /^[a-z0-9][a-z0-9:._-]{0,63}$/;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const ids = (v: unknown, max = 200) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, max) : []);

/** A checkpoint's facts, validated like the live ones (absent or malformed: no rollback, never a crash). */
function checkpointFacts(raw: unknown): { facts?: CheckpointFacts } {
  if (!raw || typeof raw !== "object") return {};
  const f = raw as Record<string, unknown>;
  if (!Array.isArray(f.crew) || !Array.isArray(f.items) || !Array.isArray(f.encounters)) return {};
  return { facts: { crew: parseCrew(f.crew), items: ids(f.items), encounters: ids(f.encounters) } };
}

export function toSave(state: CampaignState, slot: SaveSlot, replayOf: ChapterId | null = null, now = Date.now()): CampaignSave {
  return {
    ...JSON.parse(JSON.stringify(state)),
    version: CAMPAIGN_SAVE_VERSION,
    slot,
    savedAt: now,
    replayOf,
    position: state.position ? (state.position.map(v => Math.round(v * 100) / 100) as [number, number, number]) : null,
    yaw: Math.round(state.yaw * 1000) / 1000,
    health: Math.round(state.health),
    playSeconds: Math.round(state.playSeconds),
  };
}

/**
 * Check a stored value. Null when it cannot be a campaign save at all
 * (another version, the wrong slot, an unknown chapter, a stage that does not
 * exist); otherwise a clean record.
 */
export function parseCampaignSave(raw: unknown, slot: SaveSlot): CampaignSave | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== CAMPAIGN_SAVE_VERSION || o.slot !== slot) return null;
  if (!isChapterId(o.chapter)) return null;
  const c = chapterById(o.chapter)!;
  let stage: string | null = null;
  if (c.status === "playable") {
    if (typeof o.stage !== "string" || !stageOf(c, o.stage)) return null;
    stage = o.stage;
  } else if (o.stage !== null && o.stage !== undefined) return null;
  // Chapters completed: registered, and only those before the current one (no skipping ahead by editing).
  const completed = (Array.isArray(o.completedChapters) ? o.completedChapters : []).filter(isChapterId).filter(id => chapterById(id)!.order < c.order);
  const completedChapters = [...new Set(completed)].sort((a, b) => chapterById(a)!.order - chapterById(b)!.order);
  // Every chapter before this one must have been completed (the main journey is a sequence).
  if (slot === "main" && completedChapters.length !== c.order) return null;
  const cp = o.checkpoint as Record<string, unknown> | null | undefined;
  const checkpoint: CheckpointRecord | null =
    cp && typeof cp === "object" && cp.chapter === c.id && typeof cp.id === "string" && ID.test(cp.id) && typeof cp.stage === "string" && stageOf(c, cp.stage) ? { id: cp.id, chapter: c.id, stage: cp.stage, ...checkpointFacts(cp.facts) } : null;
  const p = o.position;
  const position = Array.isArray(p) && p.length === 3 && p.every(finite) && Math.abs(p[0]) < 2000 && Math.abs(p[2]) < 2000 && p[1] > -50 && p[1] < 500 ? ([p[0], p[1], p[2]] as [number, number, number]) : null;
  const replayOf = slot === "replay" && isChapterId(o.replayOf) ? o.replayOf : null;
  if (slot === "replay" && !replayOf) return null;
  return {
    version: CAMPAIGN_SAVE_VERSION,
    slot,
    savedAt: finite(o.savedAt) ? o.savedAt : 0,
    replayOf,
    chapter: c.id,
    stage,
    checkpoint,
    position,
    yaw: finite(o.yaw) ? o.yaw : 0,
    health: finite(o.health) ? Math.max(1, Math.min(MAX_HEALTH, Math.round(o.health))) : MAX_HEALTH,
    crew: parseCrew(o.crew),
    items: ids(o.items),
    encounters: ids(o.encounters),
    cinematics: ids(o.cinematics),
    flags: ids(o.flags, 400),
    completedChapters,
    playSeconds: finite(o.playSeconds) && o.playSeconds >= 0 ? Math.min(o.playSeconds, 1e7) : 0,
  };
}

/** What the main menu and Journey Progress show for a save. */
export function journeySummary(save: CampaignSave | null) {
  const current = save ? chapterById(save.chapter) ?? null : null;
  return {
    hasJourney: !!save,
    chapter: current,
    /** The chapter can be resumed (built); otherwise Continue shows where the voyage waits. */
    resumable: !!current && current.status === "playable" && !!save?.stage,
    completed: new Set(save?.completedChapters ?? []),
    chapters: CHAPTERS,
  };
}

/** Chapter Select: a chapter may be replayed once completed on the journey, and only if it is built. */
export function canReplay(save: CampaignSave | null, id: ChapterId) {
  const c = chapterById(id);
  return !!c && c.status === "playable" && !!save?.completedChapters.includes(id);
}
