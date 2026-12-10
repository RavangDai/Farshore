// The traveller's profile: what belongs to the player rather than to one
// region. Which regions are open and where they are now, the drachmae, the
// pack, the merchants' stalls and the exchange history, the ship, the flags
// set by conversations and challenges, and the last checkpoint. Each region
// keeps its own save (progress.ts) as before, so the Forgotten Shore's
// progress is never rewritten by anything that happens in Ithaca.
//
// Plain data and pure functions. The profile is versioned and validated on
// load: unknown ids are dropped, impossible numbers clamped, and a value that
// cannot be read at all gives a fresh profile only when there was none
// (an existing wallet is never replaced by the starting 250).

import { freshEconomy, parseEconomy, type EconomyState } from "../../../systems/economy/economy.ts";
import { freshShip, parseShip, type ShipState } from "../../../systems/ship/ship.ts";

export const PROFILE_VERSION = 1;
export const PROFILE_ID = "traveller";
export const FIRST_REGION = "forgotten-shore";

export type WorldProfile = {
  version: 1;
  id: typeof PROFILE_ID;
  savedAt: number;
  /** Where the player is (the region the open world loads). */
  region: string;
  /** Regions the player may travel to. */
  unlocked: string[];
  economy: EconomyState;
  ship: ShipState;
  /** Set by conversations, discoveries and challenges ("met:nestor", "training:marker"). */
  flags: string[];
  /** The last place the game was saved at, for the HUD and recovery. */
  checkpoint: { region: string; id: string } | null;
};

const FLAG = /^[a-z0-9][a-z0-9:._-]{0,63}$/;
export const isFlag = (v: unknown): v is string => typeof v === "string" && FLAG.test(v);

export function freshProfile(now = Date.now()): WorldProfile {
  return { version: PROFILE_VERSION, id: PROFILE_ID, savedAt: now, region: FIRST_REGION, unlocked: [FIRST_REGION], economy: freshEconomy(), ship: freshShip(), flags: [], checkpoint: null };
}

/**
 * Validate a stored profile against the registered regions. Returns null only
 * when nothing usable is there (no record, another version, not an object);
 * the caller then starts a fresh profile. A damaged economy keeps the record
 * but resets only the economy (and says so).
 */
export function parseProfile(raw: unknown, regions: readonly string[]): { profile: WorldProfile; repaired: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== PROFILE_VERSION) return null;
  const repaired: string[] = [];
  const known = new Set(regions);
  const unlocked = new Set<string>([FIRST_REGION]);
  if (Array.isArray(o.unlocked)) for (const r of o.unlocked) if (typeof r === "string" && known.has(r)) unlocked.add(r);
  let region = typeof o.region === "string" && unlocked.has(o.region) ? o.region : FIRST_REGION;
  if (!known.has(region)) region = FIRST_REGION;
  let economy = parseEconomy(o.economy);
  if (!economy) {
    economy = freshEconomy();
    repaired.push("economy");
  }
  const flags = Array.isArray(o.flags) ? [...new Set(o.flags.filter(isFlag))].slice(0, 400) : [];
  const cp = o.checkpoint as Record<string, unknown> | null | undefined;
  const checkpoint = cp && typeof cp === "object" && typeof cp.region === "string" && known.has(cp.region) && typeof cp.id === "string" ? { region: cp.region, id: cp.id } : null;
  return {
    profile: {
      version: PROFILE_VERSION,
      id: PROFILE_ID,
      savedAt: typeof o.savedAt === "number" && Number.isFinite(o.savedAt) ? o.savedAt : 0,
      region,
      unlocked: [...unlocked],
      economy,
      ship: parseShip(o.ship),
      flags,
      checkpoint,
    },
    repaired,
  };
}

/** A deep copy (the runtime edits a working copy and saves it whole). */
export function cloneProfile(p: WorldProfile): WorldProfile {
  return JSON.parse(JSON.stringify(p)) as WorldProfile;
}

export class Flags {
  private set: Set<string>;
  constructor(list: readonly string[]) {
    this.set = new Set(list.filter(isFlag));
  }
  has(flag: string) {
    return this.set.has(flag);
  }
  /** True when it was not set before. */
  add(flag: string) {
    if (!isFlag(flag) || this.set.has(flag)) return false;
    this.set.add(flag);
    return true;
  }
  remove(flag: string) {
    return this.set.delete(flag);
  }
  list() {
    return [...this.set].sort();
  }
}
