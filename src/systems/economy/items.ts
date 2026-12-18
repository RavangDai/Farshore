// What can be owned, bought and sold in the open world (Phase 4: the Harbor of
// Ithaca). Plain data: the economy rules (economy.ts), the inventory panel and
// the merchants all read it, and nothing else invents an item.
//
// An item only claims an effect the game really has. Food restores stamina
// (the player controller's), the Greek lantern is the oil lamp the F key
// carries; everything else is honestly a stored supply, labelled "for the
// voyages ahead", until a later phase gives it a use.

export type ItemCategory = "provisions" | "herbs" | "materials" | "equipment" | "trade";
export type Rarity = "common" | "fine" | "rare";

/** What using an item does. Only effects the game has. */
export type ItemUse =
  /** Eat: the stamina bar refills at once (the item is used up). */
  | { kind: "consume"; effect: "stamina" }
  /** Carry: the oil lamp (F) is available while it is owned. */
  | { kind: "equip"; effect: "lamp" };

export type ItemDef = {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: Rarity;
  /** Buying price in drachmae. */
  price: number;
  /** What a merchant pays for one (never more than the price). */
  sell: number;
  /** Most of one item the player can carry. */
  stack: number;
  description: string;
  /** The inventory's glyph (an icon drawn by the panel). */
  icon: "bread" | "amphora" | "fish" | "fig" | "herb" | "honey" | "timber" | "bronze" | "rope" | "pitch" | "cloth" | "lantern" | "net" | "jar" | "shell" | "wine";
  use?: ItemUse;
  /** For an item with no use yet: what it is kept for (shown as "Stored supply"). */
  stored?: string;
};

export const CATEGORY_LABEL: Record<ItemCategory, string> = {
  provisions: "Provisions",
  herbs: "Herbs",
  materials: "Ship materials",
  equipment: "Equipment",
  trade: "Trade goods",
};

export const RARITY_LABEL: Record<Rarity, string> = { common: "Common", fine: "Fine", rare: "Rare" };

const VOYAGE = "Stored supply: kept in the hold for the voyages ahead.";

export const ITEMS: readonly ItemDef[] = [
  { id: "rations", name: "Travel rations", category: "provisions", rarity: "common", price: 15, sell: 7, stack: 20, icon: "bread", description: "Barley bread, hard cheese and dried figs wrapped in cloth. Eat one to get your breath back at once.", use: { kind: "consume", effect: "stamina" } },
  { id: "figs", name: "Dried figs", category: "provisions", rarity: "common", price: 6, sell: 3, stack: 30, icon: "fig", description: "A string of sun-dried figs from the terraces above the town. Eat a handful to recover your stamina.", use: { kind: "consume", effect: "stamina" } },
  { id: "olive-oil", name: "Olive oil", category: "provisions", rarity: "common", price: 10, sell: 5, stack: 20, icon: "amphora", description: "A sealed jar of green oil, pressed this autumn.", stored: VOYAGE },
  { id: "dried-fish", name: "Salted fish", category: "provisions", rarity: "common", price: 12, sell: 6, stack: 20, icon: "fish", description: "Sardines salted and packed in a reed basket. Keeps for a month at sea.", stored: VOYAGE },
  { id: "wine", name: "Watered wine", category: "provisions", rarity: "fine", price: 18, sell: 9, stack: 12, icon: "wine", description: "Dark Saltspire wine in a stoppered jug, already cut with water the way sailors drink it.", stored: VOYAGE },
  { id: "healing-herbs", name: "Healing herbs", category: "herbs", rarity: "common", price: 25, sell: 12, stack: 15, icon: "herb", description: "Yarrow, sage and wild thyme, bundled for poultices.", stored: "Stored supply: healing has no use yet; kept for the voyages ahead." },
  { id: "thyme-honey", name: "Thyme honey", category: "herbs", rarity: "fine", price: 22, sell: 11, stack: 10, icon: "honey", description: "Honey from the hillside hives, said to soothe a sore throat and a sore heart.", stored: VOYAGE },
  { id: "sea-salt", name: "Sea salt", category: "herbs", rarity: "common", price: 8, sell: 4, stack: 20, icon: "jar", description: "Coarse salt raked from the pans by the harbour mouth.", stored: VOYAGE },
  { id: "cedar-timber", name: "Cedar timber", category: "materials", rarity: "fine", price: 40, sell: 20, stack: 10, icon: "timber", description: "Seasoned cedar planks, straight-grained, for hull repairs.", stored: "Stored supply: ship material for future repairs at sea." },
  { id: "bronze-fittings", name: "Bronze fittings", category: "materials", rarity: "fine", price: 60, sell: 30, stack: 10, icon: "bronze", description: "Cast bronze rings, nails and oarlock collars from the foundry by the shipyard.", stored: "Stored supply: ship material for future upgrades." },
  { id: "rope", name: "Hemp rope", category: "materials", rarity: "common", price: 22, sell: 11, stack: 12, icon: "rope", description: "Forty cubits of tarred hemp rope.", stored: "Stored supply: rigging spares for the voyages ahead." },
  { id: "pitch", name: "Pine pitch", category: "materials", rarity: "common", price: 18, sell: 9, stack: 12, icon: "pitch", description: "Black resin for caulking seams.", stored: "Stored supply: caulking for future repairs at sea." },
  { id: "sailcloth", name: "Sailcloth", category: "materials", rarity: "fine", price: 35, sell: 17, stack: 8, icon: "cloth", description: "A bolt of heavy linen, doubled and stitched for patching a sail.", stored: "Stored supply: sail patches for the voyages ahead." },
  { id: "greek-lantern", name: "Brass lantern", category: "equipment", rarity: "fine", price: 45, sell: 22, stack: 1, icon: "lantern", description: "A bronze oil lantern with a horn shade. While you carry it, F lights or shades it.", use: { kind: "equip", effect: "lamp" } },
  { id: "fishing-net", name: "Fishing net", category: "equipment", rarity: "common", price: 30, sell: 15, stack: 2, icon: "net", description: "A knotted casting net with lead weights, mended many times.", stored: VOYAGE },
  { id: "amphora", name: "Painted amphora", category: "trade", rarity: "fine", price: 28, sell: 14, stack: 8, icon: "amphora", description: "A two-handled jar painted with black dolphins. Merchants on other islands pay well for Saltspire pottery.", stored: "Trade good: worth carrying to other islands." },
  { id: "murex-shell", name: "Murex shell", category: "trade", rarity: "rare", price: 55, sell: 27, stack: 6, icon: "shell", description: "A spiny sea snail's shell, the source of purple dye. Rare this far north.", stored: "Trade good: worth carrying to other islands." },
];

const BY_ID = new Map(ITEMS.map(i => [i.id, i]));

export function item(id: string): ItemDef | undefined {
  return BY_ID.get(id);
}

export const isItem = (id: unknown): id is string => typeof id === "string" && BY_ID.has(id);
