// The player's ship: what it looks like, what has been done to it and what the
// shipyard offers. Plain data and rules (the profile save holds the state;
// the Ithaca builder draws the model from it), unit-tested in Node.
//
// Every purchase changes the model the player sees. Numbers that only matter
// once there is sailing (speed, storm resistance, cargo) are stored now and
// shown labelled "for future voyages": Phase 8 reads them; nothing here
// pretends they act yet.

import { HERO, cap } from "../../lib/lore/names.ts";
export type SailId = "linen" | "athena" | "crimson" | "poseidon";
/** What is painted on a sail. "compass" is Kael's own mark, a compass rose broken by a wave (the story's sail, never sold). */
export type SailEmblem = "none" | "owl" | "eye" | "trident" | "compass";
/** How a sail is painted: its cloth, its trim and border, its emblem. */
export type SailLook = { colour: string; trim: string; emblem: SailEmblem };
export type HullFinish = "pitch" | "ochre" | "azure";

export type ShipState = {
  name: string;
  sail: SailId;
  hull: HullFinish;
  /** One-time upgrades bought (ids from UPGRADES). */
  upgrades: string[];
  /** Sails owned (the linen sail always is). */
  sails: SailId[];
  /** Hull finishes owned (pitch always is). */
  finishes: HullFinish[];
  /** 0-100: the hull's condition (tracked, so Nestor can repair it). */
  condition: number;
};

export const DEFAULT_SHIP_NAME = cap(HERO.ship);
/** The hull after the crossing: worn, not wrecked. */
export const ARRIVAL_CONDITION = 72;
export const REPAIR_PER_POINT = 2;

export const SAILS: Record<SailId, SailLook & { name: string; price: number; text: string }> = {
  linen: { name: "Saltspire linen", price: 0, colour: "#e9dfc8", trim: "#b89a62", emblem: "none", text: "The plain sail she crossed with, patched and salt-stiff." },
  athena: { name: "Watchful Gold", price: 100, colour: "#f1ead8", trim: "#c9a24a", emblem: "owl", text: "Bleached linen with a gold owl and olive border: a night-sighted watcher at your back." },
  crimson: { name: "Crimson Watch", price: 100, colour: "#8f2a2a", trim: "#1d1a18", emblem: "eye", text: "Madder-dyed red with a black-figure eye that watches the sea ahead." },
  poseidon: { name: "Deepwater Indigo", price: 100, colour: "#1f3f63", trim: "#e7dcc2", emblem: "trident", text: "Deep indigo with a pale trident and running waves, an old sailors' charm against the deep." },
};

/** The Farshore's own sail on the open sea: indigo cloth with Kael's mark. The voyages between islands fly it; the shipyard does not sell it. */
export const STORY_SAIL: SailLook = { colour: "#22344d", trim: "#e2d3ae", emblem: "compass" };

export const HULL_FINISHES: Record<HullFinish, { name: string; price: number; band: string; text: string }> = {
  pitch: { name: "Black pitch", price: 0, band: "#1b1714", text: "Tarred black, the way every Saltspire hull leaves the slip." },
  ochre: { name: "Ochre strakes", price: 40, band: "#b5742e", text: "A band of ochre along the sheer strake, bright from far off." },
  azure: { name: "Azure strakes", price: 40, band: "#2f6f8f", text: "A band of sea-blue along the sheer strake." },
};

export type UpgradeDef = {
  id: string;
  name: string;
  price: number;
  text: string;
  /** What the model shows once it is bought. */
  shows: string;
  /** Stored for Phase 8 (sailing): never presented as active. */
  future: string;
};

export const UPGRADES: readonly UpgradeDef[] = [
  { id: "hull-reinforcement", name: "Hull reinforcement", price: 150, text: "Doubled oak ribs and bronze-shod strakes along the waterline.", shows: "Bronze bands along the hull", future: "Hull strength +25 (for future voyages)" },
  { id: "reinforced-mast", name: "Reinforced mast", price: 120, text: "A thicker fir mast fished with bronze collars and new stays.", shows: "Bronze collars on a heavier mast", future: "Storm resistance +1 (for future voyages)" },
  { id: "cargo-expansion", name: "Cargo expansion", price: 80, text: "A raised hold and lashing rails for more amphorae and crates.", shows: "A cargo net and more stowed cargo amidships", future: "Cargo capacity 20 → 30 (for future voyages)" },
  { id: "bronze-prow", name: "Bronze prow ornament", price: 70, text: "A cast bronze ram cap and painted eyes at the bow.", shows: "A bronze ram and eyes at the bow", future: "None: an honour, not an advantage" },
  { id: "rail-shields", name: "Shields on the rail", price: 60, text: "Painted round shields hung along the rail, the crew's own.", shows: "Round shields along both rails", future: "None: the crew's pride" },
];

export function upgrade(id: string) {
  return UPGRADES.find(u => u.id === id);
}

export function freshShip(): ShipState {
  return { name: DEFAULT_SHIP_NAME, sail: "linen", hull: "pitch", upgrades: [], sails: ["linen"], finishes: ["pitch"], condition: ARRIVAL_CONDITION };
}

/** What the stored numbers are (for future voyages): derived, never stored twice. */
export function shipStats(s: ShipState) {
  const has = (id: string) => s.upgrades.includes(id);
  return {
    cargo: 20 + (has("cargo-expansion") ? 10 : 0),
    hull: 100 + (has("hull-reinforcement") ? 25 : 0),
    storm: 1 + (has("reinforced-mast") ? 1 : 0),
    speed: 1,
  };
}

export const repairCost = (s: ShipState) => Math.max(0, Math.round((100 - s.condition) * REPAIR_PER_POINT));

/** A ship name the player typed: trimmed, 2-28 letters, spaces, apostrophes and hyphens. */
export function cleanShipName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 28) return null;
  if (!/^[\p{L}][\p{L}\s'’\-.]*$/u.test(name)) return null;
  return name;
}

/** What a shipyard choice would cost and whether it can be bought (the shipyard UI previews before this). */
export type ShipChoice = { kind: "upgrade"; id: string } | { kind: "sail"; id: SailId } | { kind: "hull"; id: HullFinish } | { kind: "repair" };

export function choicePrice(s: ShipState, c: ShipChoice): { price: number; owned: boolean } {
  switch (c.kind) {
    case "upgrade": {
      const u = upgrade(c.id);
      return { price: u?.price ?? 0, owned: s.upgrades.includes(c.id) };
    }
    case "sail":
      return { price: SAILS[c.id].price, owned: s.sails.includes(c.id) };
    case "hull":
      return { price: HULL_FINISHES[c.id].price, owned: s.finishes.includes(c.id) };
    case "repair":
      return { price: repairCost(s), owned: s.condition >= 100 };
  }
}

/** The ship as a choice would make it (the preview, and what a purchase applies). */
export function withChoice(s: ShipState, c: ShipChoice): ShipState {
  const next: ShipState = { ...s, upgrades: [...s.upgrades], sails: [...s.sails], finishes: [...s.finishes] };
  switch (c.kind) {
    case "upgrade":
      if (upgrade(c.id) && !next.upgrades.includes(c.id)) next.upgrades.push(c.id);
      break;
    case "sail":
      if (!next.sails.includes(c.id)) next.sails.push(c.id);
      next.sail = c.id;
      break;
    case "hull":
      if (!next.finishes.includes(c.id)) next.finishes.push(c.id);
      next.hull = c.id;
      break;
    case "repair":
      next.condition = 100;
      break;
  }
  return next;
}

/** Validate a stored ship; unknown parts are dropped, the condition clamped. */
export function parseShip(raw: unknown): ShipState {
  const fresh = freshShip();
  if (!raw || typeof raw !== "object") return fresh;
  const o = raw as Record<string, unknown>;
  const sails = new Set<SailId>(["linen"]);
  if (Array.isArray(o.sails)) for (const v of o.sails) if (typeof v === "string" && v in SAILS) sails.add(v as SailId);
  const finishes = new Set<HullFinish>(["pitch"]);
  if (Array.isArray(o.finishes)) for (const v of o.finishes) if (typeof v === "string" && v in HULL_FINISHES) finishes.add(v as HullFinish);
  const upgrades = Array.isArray(o.upgrades) ? [...new Set(o.upgrades.filter((v): v is string => typeof v === "string" && !!upgrade(v)))] : [];
  const sail = typeof o.sail === "string" && sails.has(o.sail as SailId) ? (o.sail as SailId) : "linen";
  const hull = typeof o.hull === "string" && finishes.has(o.hull as HullFinish) ? (o.hull as HullFinish) : "pitch";
  const condition = typeof o.condition === "number" && Number.isFinite(o.condition) ? Math.max(0, Math.min(100, Math.round(o.condition))) : fresh.condition;
  const name = typeof o.name === "string" ? cleanShipName(o.name) ?? fresh.name : fresh.name;
  return { name, sail, hull, upgrades, sails: [...sails], finishes: [...finishes], condition };
}
