// The crew: the campaign's emotional thread, kept deliberately small.
//
// Each crewman has an id, a name, where he is and how he is. Status follows
// the story (missing until found, then following, aboard at a departure);
// rescued and injured are separate facts. There is no management screen: the
// HUD shows "Crew rescued: 2 / 3" and the world shows the men themselves.

import type { CampaignEvent, CrewId } from "./events.ts";

export type CrewStatus = "missing" | "found" | "following" | "waiting" | "aboard" | "lost";

export type CrewRecord = {
  id: CrewId;
  status: CrewStatus;
  rescued: boolean;
  injured: boolean;
  /** The region he is in now (where he was last seen while missing). */
  region: string;
  /** Chapters he has had a part in. */
  involvement: string[];
};

export type CrewDef = {
  id: CrewId;
  name: string;
  epithet: string;
  /** Character model (asset manifest id). */
  model: string;
  /** Where the story finds him in the prologue. */
  startRegion: string;
};

export const CREW: Readonly<Record<CrewId, CrewDef>> = {
  polites: { id: "polites", name: "Polites", epithet: "your oldest friend", model: "character.polites", startRegion: "forgotten-shore" },
  elpenor: { id: "elpenor", name: "Elpenor", epithet: "the youngest of the crew", model: "character.elpenor", startRegion: "forgotten-shore" },
  eurylochus: { id: "eurylochus", name: "Eurylochus", epithet: "your second in command", model: "character.eurylochus", startRegion: "forgotten-shore" },
};

export const CREW_IDS = Object.keys(CREW) as CrewId[];

export function isCrewId(v: unknown): v is CrewId {
  return typeof v === "string" && v in CREW;
}

export function freshCrew(): CrewRecord[] {
  return CREW_IDS.map(id => ({ id, status: "missing", rescued: false, injured: false, region: CREW[id].startRegion, involvement: [] }));
}

/** Apply a gameplay event to the roster (a new array; unrelated events return the same one). */
export function applyCrewEvent(records: readonly CrewRecord[], event: CampaignEvent, chapter: string): CrewRecord[] {
  if (event.type !== "crew.found" && event.type !== "crew.rescued" && event.type !== "crew.lost" && event.type !== "boarded") return records as CrewRecord[];
  return records.map(r => {
    const involve = (rec: CrewRecord) => (rec.involvement.includes(chapter) ? rec.involvement : [...rec.involvement, chapter]);
    if (event.type === "boarded") return r.status === "following" || r.status === "waiting" ? { ...r, status: "aboard" } : r;
    if (event.crew !== r.id) return r;
    if (event.type === "crew.lost") return { ...r, status: "lost", involvement: involve(r) };
    // Found and rescued are the same moment for a man you pull free; he follows you from then on.
    return { ...r, status: r.status === "aboard" ? "aboard" : "following", rescued: true, involvement: involve(r) };
  });
}

/** Mark a crewman injured (or recovered). */
export function setInjured(records: readonly CrewRecord[], id: CrewId, injured: boolean): CrewRecord[] {
  return records.map(r => (r.id === id ? { ...r, injured } : r));
}

export function crewSummary(records: readonly CrewRecord[]) {
  const rescued = records.filter(r => r.rescued && r.status !== "lost").length;
  return { rescued, total: records.length, following: records.filter(r => r.status === "following").length };
}

/** Validate stored crew records: unknown ids dropped, missing ones restored fresh. */
export function parseCrew(raw: unknown): CrewRecord[] {
  const fresh = freshCrew();
  if (!Array.isArray(raw)) return fresh;
  const statuses: CrewStatus[] = ["missing", "found", "following", "waiting", "aboard", "lost"];
  return fresh.map(f => {
    const o = raw.find((x): x is Record<string, unknown> => !!x && typeof x === "object" && (x as { id?: unknown }).id === f.id);
    if (!o) return f;
    const status = statuses.includes(o.status as CrewStatus) ? (o.status as CrewStatus) : f.status;
    const rescued = o.rescued === true;
    return {
      id: f.id,
      // A man cannot be following you if he was never rescued.
      status: !rescued && (status === "following" || status === "aboard") ? "missing" : status,
      rescued,
      injured: o.injured === true,
      region: typeof o.region === "string" && /^[a-z0-9-]{1,40}$/.test(o.region) ? o.region : f.region,
      involvement: Array.isArray(o.involvement) ? [...new Set(o.involvement.filter((c): c is string => typeof c === "string" && /^[a-z0-9-]{1,24}$/.test(c)))].slice(0, 12) : [],
    };
  });
}
