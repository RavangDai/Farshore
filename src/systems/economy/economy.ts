// The drachma economy: the wallet, the inventory, the merchants' stock and
// every exchange between them. Pure rules on plain data (the profile save
// holds the state), so they are unit-tested in Node.
//
// A purchase is validated completely before anything changes: the merchant
// exists and sells the item, the stock covers it, the wallet covers it, the
// pack has room. Only then is the price deducted, the item added, the stock
// reduced and a transaction recorded, all together. Every exchange carries a
// request id; one already recorded is refused, so a double click or a
// repeated key cannot buy twice. Drachmae are the game's coin: there are no
// real-money purchases anywhere.

import { ITEMS, item, type ItemCategory, type ItemDef } from "./items.ts";

export const STARTING_DRACHMAE = 250;
export const WELCOME_ALLOWANCE = 100;
/** Most transactions kept in the save (older ones are dropped, newest first). */
export const HISTORY_LIMIT = 120;
/** Most drachmae a wallet holds (keeps a hand-edited save sane). */
export const WALLET_CAP = 99999;

export type TransactionKind = "buy" | "sell" | "grant" | "upgrade" | "repair";

export type Transaction = {
  /** The request id (unique per exchange). */
  id: string;
  at: number;
  kind: TransactionKind;
  /** What changed hands (an item id, an upgrade id, or a grant's name). */
  subject: string;
  qty: number;
  /** Drachmae into the wallet (negative when paying). */
  amount: number;
  /** The wallet afterwards. */
  balance: number;
  merchant?: string;
};

export type EconomyState = {
  drachmae: number;
  welcomeGranted: boolean;
  /** Item id -> count (only items with a count above zero). */
  inventory: Record<string, number>;
  /** Merchant id -> item id -> count on the stall. */
  stock: Record<string, Record<string, number>>;
  /** Newest first. */
  transactions: Transaction[];
};

export type Merchant = {
  id: string;
  name: string;
  /** Who they are, under the name. */
  trade: string;
  /** NPC id who keeps the stall (dialogue, camera). */
  npc: string;
  /** Item id -> most they keep (restocked over time). */
  sells: Readonly<Record<string, number>>;
  /** Categories they buy from the player. */
  buys: readonly ItemCategory[];
  /** Units of each item restocked per minute of play, up to the maximum. */
  restockPerMinute: number;
};

export const MERCHANTS: readonly Merchant[] = [
  {
    id: "thalia", name: "Thalia", trade: "General supplies · the Agora", npc: "thalia",
    sells: { rations: 12, figs: 20, "olive-oil": 10, "dried-fish": 10, wine: 6, rope: 4, amphora: 4 },
    buys: ["provisions", "herbs", "materials", "equipment", "trade"],
    restockPerMinute: 0.5,
  },
  {
    id: "phaedra", name: "Phaedra", trade: "Herbalist · the Agora", npc: "phaedra",
    sells: { "healing-herbs": 8, "thyme-honey": 5, "sea-salt": 10, figs: 10 },
    buys: ["herbs", "provisions"],
    restockPerMinute: 0.35,
  },
  {
    id: "kastor", name: "Kastor", trade: "Chandler · equipment and materials", npc: "kastor",
    sells: { "cedar-timber": 6, "bronze-fittings": 4, rope: 8, pitch: 8, sailcloth: 4, "greek-lantern": 2, "fishing-net": 2, "murex-shell": 2 },
    buys: ["materials", "equipment", "trade"],
    restockPerMinute: 0.25,
  },
];

export function merchant(id: string): Merchant | undefined {
  return MERCHANTS.find(m => m.id === id);
}

/** A fresh economy: 250 drachmae, an empty pack, full stalls. */
export function freshEconomy(): EconomyState {
  return {
    drachmae: STARTING_DRACHMAE,
    welcomeGranted: false,
    inventory: {},
    stock: Object.fromEntries(MERCHANTS.map(m => [m.id, { ...m.sells }])),
    transactions: [],
  };
}

export type Refusal = "merchant" | "item" | "quantity" | "stock" | "funds" | "capacity" | "not-owned" | "not-bought" | "duplicate" | "granted";

export type Exchange = { ok: true; tx: Transaction } | { ok: false; reason: Refusal; message: string };

const MESSAGES: Record<Refusal, string> = {
  merchant: "There is no such stall.",
  item: "That is not for sale here.",
  quantity: "Choose how many first.",
  stock: "The stall has run out.",
  funds: "Not enough drachmae.",
  capacity: "You cannot carry more of that.",
  "not-owned": "You have none to sell.",
  "not-bought": "This merchant does not buy that.",
  duplicate: "That exchange is already done.",
  granted: "The welcome allowance has already been given.",
};

const refuse = (reason: Refusal): Exchange => ({ ok: false, reason, message: MESSAGES[reason] });

const done = (state: EconomyState, id: string) => state.transactions.some(t => t.id === id);

function record(state: EconomyState, tx: Transaction) {
  state.transactions.unshift(tx);
  if (state.transactions.length > HISTORY_LIMIT) state.transactions.length = HISTORY_LIMIT;
  return tx;
}

export const owned = (state: EconomyState, id: string) => state.inventory[id] ?? 0;

/** Can the player buy `qty` of an item from this merchant now? (The same checks `buy` makes.) */
export function canBuy(state: EconomyState, merchantId: string, itemId: string, qty = 1): { ok: true; total: number } | { ok: false; reason: Refusal; message: string } {
  const m = merchant(merchantId);
  if (!m) return refuse("merchant") as { ok: false; reason: Refusal; message: string };
  const def = item(itemId);
  if (!def || !(itemId in m.sells)) return refuse("item") as { ok: false; reason: Refusal; message: string };
  if (!Number.isInteger(qty) || qty < 1) return refuse("quantity") as { ok: false; reason: Refusal; message: string };
  if ((state.stock[m.id]?.[itemId] ?? 0) < qty) return refuse("stock") as { ok: false; reason: Refusal; message: string };
  const total = def.price * qty;
  if (state.drachmae < total) return refuse("funds") as { ok: false; reason: Refusal; message: string };
  if (owned(state, itemId) + qty > def.stack) return refuse("capacity") as { ok: false; reason: Refusal; message: string };
  return { ok: true, total };
}

/** Buy: validate everything, then deduct, add, reduce the stock and record, together. */
export function buy(state: EconomyState, merchantId: string, itemId: string, qty: number, requestId: string, now = Date.now()): Exchange {
  if (done(state, requestId)) return refuse("duplicate");
  const check = canBuy(state, merchantId, itemId, qty);
  if (!check.ok) return check;
  state.drachmae -= check.total;
  state.inventory[itemId] = owned(state, itemId) + qty;
  state.stock[merchantId][itemId] -= qty;
  return { ok: true, tx: record(state, { id: requestId, at: now, kind: "buy", subject: itemId, qty, amount: -check.total, balance: state.drachmae, merchant: merchantId }) };
}

export function canSell(state: EconomyState, merchantId: string, itemId: string, qty = 1): { ok: true; total: number } | { ok: false; reason: Refusal; message: string } {
  const m = merchant(merchantId);
  if (!m) return refuse("merchant") as { ok: false; reason: Refusal; message: string };
  const def = item(itemId);
  if (!def) return refuse("item") as { ok: false; reason: Refusal; message: string };
  if (!m.buys.includes(def.category)) return refuse("not-bought") as { ok: false; reason: Refusal; message: string };
  if (!Number.isInteger(qty) || qty < 1) return refuse("quantity") as { ok: false; reason: Refusal; message: string };
  if (owned(state, itemId) < qty) return refuse("not-owned") as { ok: false; reason: Refusal; message: string };
  return { ok: true, total: def.sell * qty };
}

/** Sell to a merchant: the item leaves the pack, the coin arrives, the stall keeps it (up to its maximum). */
export function sell(state: EconomyState, merchantId: string, itemId: string, qty: number, requestId: string, now = Date.now()): Exchange {
  if (done(state, requestId)) return refuse("duplicate");
  const check = canSell(state, merchantId, itemId, qty);
  if (!check.ok) return check;
  const left = owned(state, itemId) - qty;
  if (left > 0) state.inventory[itemId] = left;
  else delete state.inventory[itemId];
  state.drachmae = Math.min(WALLET_CAP, state.drachmae + check.total);
  const m = merchant(merchantId)!;
  if (itemId in m.sells) {
    const stall = state.stock[merchantId] ?? (state.stock[merchantId] = {});
    stall[itemId] = Math.min(m.sells[itemId], (stall[itemId] ?? 0) + qty);
  }
  return { ok: true, tx: record(state, { id: requestId, at: now, kind: "sell", subject: itemId, qty, amount: check.total, balance: state.drachmae, merchant: merchantId }) };
}

/** Pay for something that is not an item (a ship upgrade, a repair). Validated, then recorded. */
export function pay(state: EconomyState, kind: "upgrade" | "repair", subject: string, amount: number, requestId: string, now = Date.now()): Exchange {
  if (done(state, requestId)) return refuse("duplicate");
  if (!Number.isInteger(amount) || amount <= 0) return refuse("quantity");
  if (state.drachmae < amount) return refuse("funds");
  state.drachmae -= amount;
  return { ok: true, tx: record(state, { id: requestId, at: now, kind, subject, qty: 1, amount: -amount, balance: state.drachmae, merchant: "nestor" }) };
}

/** The one-time welcome allowance (Thalia's, on behalf of the harbour council). */
export function grantWelcome(state: EconomyState, requestId: string, now = Date.now()): Exchange {
  if (state.welcomeGranted) return refuse("granted");
  if (done(state, requestId)) return refuse("duplicate");
  state.welcomeGranted = true;
  state.drachmae = Math.min(WALLET_CAP, state.drachmae + WELCOME_ALLOWANCE);
  return { ok: true, tx: record(state, { id: requestId, at: now, kind: "grant", subject: "welcome-allowance", qty: 1, amount: WELCOME_ALLOWANCE, balance: state.drachmae, merchant: "thalia" }) };
}

/** Use one of an item that has a real effect. Returns the effect, or null when it has none (or none is owned). */
export function consume(state: EconomyState, itemId: string): ItemDef["use"] | null {
  const def = item(itemId);
  if (!def?.use || def.use.kind !== "consume" || owned(state, itemId) < 1) return null;
  const left = owned(state, itemId) - 1;
  if (left > 0) state.inventory[itemId] = left;
  else delete state.inventory[itemId];
  return def.use;
}

/** Stalls refill slowly while the player is away or playing (whole units only). */
export function restock(state: EconomyState, minutes: number) {
  if (!(minutes > 0)) return;
  for (const m of MERCHANTS) {
    const stall = state.stock[m.id] ?? (state.stock[m.id] = {});
    for (const [id, max] of Object.entries(m.sells)) {
      const have = stall[id] ?? 0;
      if (have >= max) continue;
      stall[id] = Math.min(max, have + Math.floor(minutes * m.restockPerMinute));
    }
  }
}

/** A request id for one exchange (unique enough for a save's history). */
export function requestId(prefix: string) {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/** Validate a stored economy against the item and merchant lists; anything unknown or impossible is dropped or clamped. */
export function parseEconomy(raw: unknown): EconomyState | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const fresh = freshEconomy();
  const count = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
  const drachmae = typeof o.drachmae === "number" && Number.isFinite(o.drachmae) ? Math.max(0, Math.min(WALLET_CAP, Math.floor(o.drachmae))) : null;
  if (drachmae === null) return null;
  const inventory: Record<string, number> = {};
  if (o.inventory && typeof o.inventory === "object") {
    for (const [id, n] of Object.entries(o.inventory as Record<string, unknown>)) {
      const def = item(id);
      const c = def ? count(n, def.stack) : 0;
      if (c > 0) inventory[id] = c;
    }
  }
  const stock = fresh.stock;
  if (o.stock && typeof o.stock === "object") {
    for (const m of MERCHANTS) {
      const stall = (o.stock as Record<string, unknown>)[m.id];
      if (!stall || typeof stall !== "object") continue;
      for (const [id, max] of Object.entries(m.sells)) {
        const v = (stall as Record<string, unknown>)[id];
        if (v !== undefined) stock[m.id][id] = count(v, max);
      }
    }
  }
  const kinds = new Set<TransactionKind>(["buy", "sell", "grant", "upgrade", "repair"]);
  const transactions: Transaction[] = [];
  const seen = new Set<string>();
  if (Array.isArray(o.transactions)) {
    for (const t of o.transactions as Record<string, unknown>[]) {
      if (!t || typeof t !== "object" || typeof t.id !== "string" || seen.has(t.id) || !kinds.has(t.kind as TransactionKind)) continue;
      if (typeof t.subject !== "string" || typeof t.amount !== "number" || !Number.isFinite(t.amount)) continue;
      seen.add(t.id);
      transactions.push({
        id: t.id, at: typeof t.at === "number" ? t.at : 0, kind: t.kind as TransactionKind, subject: t.subject,
        qty: typeof t.qty === "number" ? Math.max(1, Math.floor(t.qty)) : 1, amount: Math.round(t.amount),
        balance: typeof t.balance === "number" ? Math.round(t.balance) : 0, merchant: typeof t.merchant === "string" ? t.merchant : undefined,
      });
      if (transactions.length >= HISTORY_LIMIT) break;
    }
  }
  return { drachmae, welcomeGranted: o.welcomeGranted === true || transactions.some(t => t.kind === "grant" && t.subject === "welcome-allowance"), inventory, stock, transactions };
}

export const ALL_ITEMS = ITEMS;
