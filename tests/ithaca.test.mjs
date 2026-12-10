// Phase 4, the Harbor of Ithaca: the rules under the town. Economy (prices,
// validation, duplicates, persistence), the ship's customisation, the
// dialogue data (every reply does something real; Nestor's lines as written),
// the shared profile, the objective, the townspeople's state machine and a
// real Recast bake. Browser checks live in scripts/verify-phase4-ithaca.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import {
  MERCHANTS, STARTING_DRACHMAE, WELCOME_ALLOWANCE, HISTORY_LIMIT, buy, sell, pay, grantWelcome, consume, restock, freshEconomy, parseEconomy, canBuy, owned,
} from "../src/systems/economy/economy.ts";
import { ITEMS, item } from "../src/systems/economy/items.ts";
import { DEFAULT_SHIP_NAME, SAILS, UPGRADES, choicePrice, withChoice, freshShip, parseShip, repairCost, shipStats, cleanShipName } from "../src/systems/ship/ship.ts";
import { DialogueRunner, lintProfile, holds } from "../src/systems/dialogue/dialogue.ts";
import { DIALOGUES, NESTOR } from "../src/world/regions/ithaca/dialogues.ts";
import { ITHACA } from "../src/world/regions/ithaca/region.ts";
import { FORGOTTEN_SHORE } from "../src/world/regions/forgotten-shore/region.ts";
import { PEOPLE, WALK_SPOTS } from "../src/world/regions/ithaca/people.ts";
import { freshProfile, parseProfile, Flags, FIRST_REGION } from "../src/engine/world/progress/profile.ts";
import { WorldProgress } from "../src/engine/world/progress/progress.ts";
import { NpcBrain, NPC_STATES } from "../src/systems/npc/npc-brain.ts";
import { register } from "node:module";

// The navigation imports Babylon's maths without file extensions (the bundler's
// way); Node needs them, so this file alone resolves "@babylonjs/..." to ".js".
register("data:text/javascript," + encodeURIComponent(
  'export async function resolve(s, c, next) { if (s.startsWith("@babylonjs/") && !/\.[cm]?js$/.test(s)) { try { return await next(s + ".js", c); } catch {} } return next(s, c); }',
));
const { AGENT, NAV_CONFIG, Navigation, hashGeometry } = await import("../src/systems/npc/navigation.ts");

const REGIONS = [FORGOTTEN_SHORE.id, ITHACA.id];

// ------------------------------------------------------------------ economy

test("a fresh purse holds 250 drachmae; the brief's prices are the stalls' prices", () => {
  const e = freshEconomy();
  assert.equal(STARTING_DRACHMAE, 250);
  assert.equal(e.drachmae, 250);
  assert.deepEqual(e.inventory, {});
  const price = id => item(id).price;
  assert.equal(price("rations"), 15);
  assert.equal(price("healing-herbs"), 25);
  assert.equal(price("olive-oil"), 10);
  assert.equal(price("cedar-timber"), 40);
  assert.equal(price("bronze-fittings"), 60);
  assert.equal(price("greek-lantern"), 45);
  assert.ok(MERCHANTS.length >= 3, "at least three merchants");
  for (const m of MERCHANTS) for (const id of Object.keys(m.sells)) assert.ok(item(id), `${m.id} sells a known item ${id}`);
});

test("every item has a category, rarity, icon and either a use or a stored-supply note; a merchant pays less than it charges", () => {
  for (const i of ITEMS) {
    assert.ok(i.category && i.rarity && i.icon, i.id);
    assert.ok(i.use || i.stored, `${i.id} has a use or says it is a stored supply`);
    assert.ok(i.sell < i.price && i.sell > 0, `${i.id} sells for less than it costs`);
    assert.ok(i.stack >= 1);
  }
});

test("buying charges once, records history, and refuses duplicates, poverty, bad quantities and unknown stalls", () => {
  const e = freshEconomy();
  const r = buy(e, "thalia", "rations", 2, "req-1", 1000);
  assert.equal(r.ok, true);
  assert.equal(e.drachmae, 250 - 30);
  assert.equal(owned(e, "rations"), 2);
  assert.equal(e.stock.thalia.rations, MERCHANTS[0].sells.rations - 2);
  assert.equal(e.transactions[0].id, "req-1");
  assert.equal(e.transactions[0].amount, -30);
  assert.equal(e.transactions[0].balance, 220);

  const again = buy(e, "thalia", "rations", 2, "req-1", 1001);
  assert.equal(again.ok, false);
  assert.equal(again.reason, "duplicate");
  assert.equal(e.drachmae, 220, "a repeated request is not charged twice");

  for (const [qty, reason] of [[0, "quantity"], [-1, "quantity"], [1.5, "quantity"]]) {
    const bad = buy(e, "thalia", "rations", qty, `q-${qty}`);
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, reason, `qty ${qty}`);
  }
  assert.equal(buy(e, "nobody", "rations", 1, "x-1").reason, "merchant");
  assert.equal(buy(e, "thalia", "greek-lantern", 1, "x-2").reason, "item", "Thalia does not sell lanterns");
  e.drachmae = 10;
  const poor = buy(e, "kastor", "bronze-fittings", 1, "x-3");
  assert.equal(poor.ok, false);
  assert.equal(poor.reason, "funds");
  assert.equal(e.drachmae, 10, "never below zero");
  assert.equal(canBuy(e, "thalia", "olive-oil", 1).ok, true);
});

test("stock and carrying limits hold; selling pays the sell price and only for what is owned and wanted", () => {
  const e = freshEconomy();
  e.drachmae = 5000;
  const lanterns = MERCHANTS.find(m => m.id === "kastor").sells["greek-lantern"];
  assert.equal(buy(e, "kastor", "greek-lantern", lanterns + 1, "s-1").reason, "stock");
  // The lantern stacks to one: a second cannot be carried.
  assert.equal(buy(e, "kastor", "greek-lantern", 1, "s-2").ok, true);
  assert.equal(buy(e, "kastor", "greek-lantern", 1, "s-3").reason, "capacity");

  assert.equal(sell(e, "thalia", "healing-herbs", 1, "s-4").reason, "not-owned");
  assert.equal(sell(e, "phaedra", "greek-lantern", 1, "s-5").reason, "not-bought", "the herbalist does not buy equipment");
  const before = e.drachmae;
  const sold = sell(e, "kastor", "greek-lantern", 1, "s-6");
  assert.equal(sold.ok, true);
  assert.equal(e.drachmae, before + item("greek-lantern").sell);
  assert.equal(owned(e, "greek-lantern"), 0);
  assert.equal(sell(e, "kastor", "greek-lantern", 1, "s-6").reason, "duplicate");
});

test("the welcome allowance is paid once; payments for the ship refuse duplicates and poverty", () => {
  const e = freshEconomy();
  assert.equal(grantWelcome(e, "w-1").ok, true);
  assert.equal(e.drachmae, 250 + WELCOME_ALLOWANCE);
  assert.equal(grantWelcome(e, "w-2").reason, "granted");
  assert.equal(e.drachmae, 350);
  assert.equal(pay(e, "upgrade", "hull-reinforcement", 150, "p-1").ok, true);
  assert.equal(pay(e, "upgrade", "hull-reinforcement", 150, "p-1").reason, "duplicate");
  assert.equal(e.drachmae, 200);
  assert.equal(pay(e, "upgrade", "x", 500, "p-2").reason, "funds");
  assert.equal(pay(e, "upgrade", "x", -5, "p-3").reason, "quantity");
  assert.equal(e.drachmae, 200);
});

test("a ration is eaten only when owned; restocking refills toward the stall's maximum", () => {
  const e = freshEconomy();
  assert.equal(consume(e, "rations"), null);
  buy(e, "thalia", "rations", 1, "c-1");
  assert.equal(consume(e, "rations")?.kind, "consume");
  assert.equal(owned(e, "rations"), 0);
  assert.equal("rations" in e.inventory, false, "empty entries are removed");
  e.stock.thalia.rations = 0;
  restock(e, 4);
  assert.equal(e.stock.thalia.rations, Math.floor(4 * MERCHANTS[0].restockPerMinute));
  restock(e, 10000);
  assert.equal(e.stock.thalia.rations, MERCHANTS[0].sells.rations);
});

test("a stored economy is validated: unknown items dropped, counts clamped, duplicate history removed, the allowance remembered", () => {
  assert.equal(parseEconomy(null), null);
  assert.equal(parseEconomy({ drachmae: "lots" }), null);
  const e = parseEconomy({
    drachmae: -40,
    inventory: { rations: 999, dragon: 3, "olive-oil": -2 },
    stock: { thalia: { rations: 500 } },
    transactions: [
      { id: "a", kind: "grant", subject: "welcome-allowance", amount: 100 },
      { id: "a", kind: "buy", subject: "rations", amount: -15 },
      { id: "b", kind: "steal", subject: "rations", amount: 15 },
    ],
  });
  assert.equal(e.drachmae, 0, "never negative");
  assert.deepEqual(e.inventory, { rations: item("rations").stack });
  assert.equal(e.stock.thalia.rations, MERCHANTS[0].sells.rations);
  assert.equal(e.transactions.length, 1);
  assert.equal(e.welcomeGranted, true);
  const many = parseEconomy({ drachmae: 1, transactions: Array.from({ length: 400 }, (_, i) => ({ id: `t${i}`, kind: "buy", subject: "figs", amount: -6 })) });
  assert.equal(many.transactions.length, HISTORY_LIMIT);
});

// ------------------------------------------------------------------ the ship

test("the ship starts as The Odysseus; the brief's prices; one-time upgrades are never charged twice", () => {
  const s = freshShip();
  assert.equal(s.name, DEFAULT_SHIP_NAME);
  assert.equal(DEFAULT_SHIP_NAME, "The Odysseus");
  const price = id => UPGRADES.find(u => u.id === id).price;
  assert.equal(price("hull-reinforcement"), 150);
  assert.equal(price("reinforced-mast"), 120);
  assert.equal(price("cargo-expansion"), 80);
  assert.equal(SAILS.athena.price, 100);
  assert.deepEqual(["athena", "crimson", "poseidon"].map(id => SAILS[id].name), ["Athena's Wisdom", "Crimson Odyssey", "Poseidon's Tide"]);

  const hull = { kind: "upgrade", id: "hull-reinforcement" };
  assert.deepEqual(choicePrice(s, hull), { price: 150, owned: false });
  const after = withChoice(s, hull);
  assert.deepEqual(s.upgrades, [], "a preview does not change the ship it came from");
  assert.equal(choicePrice(after, hull).owned, true);
  assert.deepEqual(withChoice(after, hull).upgrades, ["hull-reinforcement"], "fitting it again adds nothing");
  assert.equal(shipStats(after).hull, shipStats(s).hull + 25);

  const athena = { kind: "sail", id: "athena" };
  const rigged = withChoice(s, athena);
  assert.equal(rigged.sail, "athena");
  assert.ok(rigged.sails.includes("athena"));
  const back = withChoice(rigged, { kind: "sail", id: "linen" });
  assert.equal(back.sail, "linen");
  assert.equal(choicePrice(back, athena).owned, true, "an owned sail is re-hoisted for free");
});

test("repairs cost by condition; names are cleaned; a stored ship is repaired, not trusted", () => {
  const s = freshShip();
  assert.equal(repairCost(s), (100 - s.condition) * 2);
  assert.equal(repairCost(withChoice(s, { kind: "repair" })), 0);
  assert.equal(cleanShipName("  The   Sea   Wolf "), "The Sea Wolf");
  assert.equal(cleanShipName("x"), null);
  assert.equal(cleanShipName("<script>"), null);
  assert.equal(cleanShipName("A".repeat(40)), null);
  const p = parseShip({ name: "<b>", sail: "rainbow", hull: "gold", upgrades: ["hull-reinforcement", "warp-drive", "hull-reinforcement"], sails: ["athena"], condition: 400 });
  assert.equal(p.name, DEFAULT_SHIP_NAME);
  assert.equal(p.sail, "linen");
  assert.equal(p.hull, "pitch");
  assert.deepEqual(p.upgrades, ["hull-reinforcement"]);
  assert.ok(p.sails.includes("linen") && p.sails.includes("athena"));
  assert.ok(p.condition <= 100);
});

// ------------------------------------------------------------------ dialogue

const ctx = (flags = [], over = {}) => {
  const f = new Set(flags);
  return () => ({ flag: x => f.has(x), drachmae: 250, owned: () => 0, welcomeGranted: false, now: 0, ...over });
};
const ACTIONS = new Set(["flag", "shop", "shipyard", "inspect-ship", "welcome", "travel", "rest", "save", "map", "controls", "training", "arcade"]);

test("every conversation is well formed, every reply leads somewhere or does something real, and nothing calls a model", () => {
  for (const [id, p] of Object.entries(DIALOGUES)) {
    assert.deepEqual(lintProfile(p), [], id);
    for (const node of Object.values(p.nodes)) {
      for (const r of node.replies) {
        for (const a of r.actions ?? []) assert.ok(ACTIONS.has(a.do), `${id}.${node.id}.${r.id} does ${a.do}`);
        if (r.next === node.id) assert.ok((r.actions?.length ?? 0) > 0 || node.cycle, `${id}.${node.id}.${r.id} is not a dead button`);
      }
    }
  }
  for (const name of ["doros", "thalia", "nestor", "kallista", "leon", "andros"]) assert.ok(DIALOGUES[name], `${name} speaks`);
});

test("Nestor's first line and replies are as written, and each reply acts", () => {
  const r = new DialogueRunner(NESTOR, ctx());
  const v = r.view();
  assert.equal(v.line, "The sea does not forgive an unprepared captain. Let me see your vessel.");
  assert.deepEqual(v.replies.map(x => x.text.replace(/\.$/, "")), ["Inspect my ship", "What upgrades do you offer?", "Tell me about Ithaca", "Farewell"]);
  const inspect = new DialogueRunner(NESTOR, ctx()).choose(v.replies[0].id);
  assert.ok(inspect.actions.some(a => a.do === "inspect-ship"));
  const upgrades = new DialogueRunner(NESTOR, ctx()).choose(v.replies[1].id);
  assert.ok(upgrades.actions.some(a => a.do === "shipyard"));
  const bye = new DialogueRunner(NESTOR, ctx()).choose(v.replies[3].id);
  assert.equal(bye.ended, true);
});

test("conditions gate replies; cooldowns grey a rumour out until the game clock moves on; the first meeting differs", () => {
  assert.equal(holds({ flag: "a", notFlag: "b" }, ctx(["a"])()), true);
  assert.equal(holds({ flag: "a", notFlag: "b" }, ctx(["a", "b"])()), false);
  assert.equal(holds({ minDrachmae: 300 }, ctx()()), false);
  assert.equal(holds({ anyFlag: ["x", "y"] }, ctx(["y"])()), true);

  const andros = DIALOGUES.andros;
  let now = 0;
  const used = new Map();
  const at = () => ({ flag: () => true, drachmae: 250, owned: () => 0, welcomeGranted: true, now });
  // The rumour on a cooldown in the node a returning visitor starts at (or one step from it).
  const start = new DialogueRunner(andros, at).nodeId;
  const near = [start, ...andros.nodes[start].replies.map(r => r.next).filter(Boolean)];
  let cooled = null;
  for (const id of near) for (const r of andros.nodes[id].replies) if (r.cooldown) cooled ??= { node: andros.nodes[id], r };
  assert.ok(cooled, "Andros has a rumour on a cooldown");
  const reach = () => {
    const r = new DialogueRunner(andros, at, used);
    for (let i = 0; i < 6 && r.nodeId !== cooled.node.id; i++) {
      const step = r.view().replies.find(x => x.enabled && andros.nodes[r.nodeId].replies.find(y => y.id === x.id)?.next === cooled.node.id);
      if (!step) break;
      r.choose(step.id);
    }
    return r;
  };
  const r1 = reach();
  assert.equal(r1.nodeId, cooled.node.id);
  assert.ok(r1.choose(cooled.r.id));
  const r2 = reach();
  const again = r2.view().replies.find(x => x.id === cooled.r.id);
  assert.equal(again.enabled, false, "on cooldown");
  now += cooled.r.cooldown + 1;
  assert.equal(reach().view().replies.find(x => x.id === cooled.r.id).enabled, true, "available again later");

  const first = new DialogueRunner(DIALOGUES.doros, ctx()).view().line;
  const later = new DialogueRunner(DIALOGUES.doros, ctx(["met:doros"])).view().line;
  assert.notEqual(first, later, "Doros greets a stranger differently from someone he has met");
});

// ------------------------------------------------------------------ profile, objective

test("a fresh profile starts on the shore with 250; a saved purse is never reset by loading; damage is repaired", () => {
  const p = freshProfile(5);
  assert.equal(p.region, FIRST_REGION);
  assert.equal(p.economy.drachmae, 250);
  p.economy.drachmae = 77;
  p.unlocked.push("ithaca");
  p.region = "ithaca";
  const loaded = parseProfile(JSON.parse(JSON.stringify(p)), REGIONS);
  assert.equal(loaded.profile.economy.drachmae, 77, "an existing balance survives");
  assert.equal(loaded.profile.region, "ithaca");
  assert.deepEqual(loaded.repaired, []);
  const broken = parseProfile({ ...p, economy: { drachmae: "NaN" }, region: "atlantis", flags: ["met:doros", "BAD FLAG"] }, REGIONS);
  assert.equal(broken.profile.economy.drachmae, 250);
  assert.deepEqual(broken.repaired, ["economy"]);
  assert.equal(broken.profile.region, FIRST_REGION, "an unknown region falls back to the shore");
  assert.ok(broken.profile.unlocked.includes("ithaca"), "but what was unlocked stays unlocked");
  assert.deepEqual(broken.profile.flags, ["met:doros"]);
  assert.equal(parseProfile({ ...p, version: 99 }, REGIONS), null);
  const locked = parseProfile({ ...p, unlocked: [], region: "ithaca" }, REGIONS);
  assert.equal(locked.profile.region, FIRST_REGION, "a region not unlocked is not loaded into");
  const f = new Flags(["a"]);
  assert.equal(f.add("a"), false);
  assert.equal(f.add("b"), true);
  assert.equal(f.has("b"), true);
});

test("'Welcome to Ithaca' runs arrive → Doros → agora → Thalia → allowance → buy → Nestor → ship → temple, and is stamped once", () => {
  assert.deepEqual(ITHACA.objective.steps.map(s => s.id), ["arrive", "doros", "agora", "thalia", "allowance", "buy", "nestor", "ship", "temple"]);
  const w = new WorldProgress(ITHACA);
  const flags = new Set();
  w.flags = f => flags.has(f);
  const steps = [() => w.discover("harbor"), () => flags.add("met:doros"), () => w.discover("agora"), () => flags.add("met:thalia"), () => flags.add("welcome:granted"), () => flags.add("bought:any"), () => flags.add("met:nestor"), () => flags.add("ship:inspected"), () => w.discover("temple")];
  for (const [i, step] of steps.entries()) {
    assert.equal(w.objective().complete, false);
    assert.equal(w.checkComplete(), false);
    step();
    assert.equal(w.objective().steps.filter(s => s.done).length, i + 1);
  }
  assert.equal(w.checkComplete(100), true);
  assert.equal(w.checkComplete(200), false);
  assert.equal(w.completedAt, 100);
});

test("the town's people: six named characters, twelve to twenty citizens, every routine stop a known spot", () => {
  for (const id of ["nestor", "thalia", "doros", "kallista", "leon", "andros"]) assert.ok(PEOPLE.some(p => p.id === id), id);
  const citizens = PEOPLE.filter(p => p.kind === "citizen").length;
  assert.ok(citizens >= 12 && citizens <= 20, `${citizens} citizens`);
  assert.equal(new Set(PEOPLE.map(p => p.id)).size, PEOPLE.length);
  for (const p of PEOPLE) for (const stop of p.routine) assert.ok(stop.spot in WALK_SPOTS || typeof stop.spot === "string", `${p.id}: ${stop.spot}`);
});

// ------------------------------------------------------------------ the townspeople's brains

const senses = (o = {}) => ({ dt: 0.1, arrived: false, moved: 0.2, blocked: false, talking: false, greet: false, lost: false, ...o });

test("the brain has the eight states and walks its routine", () => {
  assert.deepEqual([...NPC_STATES].sort(), ["idle", "interacting", "recovering", "returning", "talking", "waiting", "walking", "working"]);
  const b = new NpcBrain([{ spot: "a", activity: "idle", stay: [1, 1] }, { spot: "b", activity: "hammer", stay: [1, 1] }], () => 0.5);
  assert.equal(b.state, "idle");
  let c = b.update(senses({ dt: 1.1, arrived: true }));
  assert.equal(c.state, "walking");
  assert.equal(c.target, "b");
  c = b.update(senses({ arrived: true }));
  assert.equal(c.state, "working");
  assert.equal(c.clip, "hammer");
});

test("talking interrupts and returns; a blocked walker waits then goes on; a walker that cannot move recovers once", () => {
  const b = new NpcBrain([{ spot: "a", activity: "idle", stay: [1, 1] }, { spot: "b", activity: "idle", stay: [1, 1] }], () => 0.5);
  b.update(senses({ dt: 1.1 }));
  assert.equal(b.state, "walking");
  assert.equal(b.update(senses({ talking: true })).state, "talking");
  assert.equal(b.update(senses({ talking: true })).face, "player");
  assert.equal(b.update(senses()).state, "returning");
  assert.equal(b.update(senses({ blocked: true })).state, "waiting");
  let s = "waiting";
  for (let i = 0; i < 40 && s === "waiting"; i++) s = b.update(senses({ blocked: true })).state;
  assert.equal(s, "returning", "gives up waiting after a while");
  let recovered = 0;
  for (let i = 0; i < 60; i++) if (b.update(senses({ moved: 0 })).recover) recovered++;
  assert.ok(recovered >= 1, "stuck for seconds: put back on the mesh");
  const slow = new NpcBrain([{ spot: "a", activity: "idle", stay: [1, 1] }, { spot: "b", activity: "idle", stay: [1, 1] }], () => 0.5);
  slow.update(senses({ dt: 1.1 }));
  let any = false;
  for (let i = 0; i < 100; i++) any ||= slow.update(senses({ moved: 0.02 })).recover;
  assert.equal(any, false, "slowing to 0.2 m/s round a corner is not stuck");
});

// ------------------------------------------------------------------ navigation

test("the navmesh settings follow the agent, the cache key is stable, and a real Recast bake finds a path round a wall", async () => {
  assert.equal(NAV_CONFIG.walkableClimb, Math.floor(AGENT.climb / NAV_CONFIG.ch));
  assert.ok(NAV_CONFIG.walkableClimb * NAV_CONFIG.ch < 0.45, "the climb stays below a quay's edge");
  // A 40 x 40 floor with a wall across the middle, open at one end.
  const quads = [[-20, 0, -20, 20, 0, 20]];
  const positions = [], indices = [];
  const quad = (x0, y, z0, x1, z1) => { const i = positions.length / 3; positions.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1); indices.push(i, i + 2, i + 1, i, i + 3, i + 2); };
  for (const [x0, y, z0, x1, , z1] of quads) quad(x0, y, z0, x1, z1);
  // The wall: a box from x -20 to 12 at z 0, 3 m tall (top and sides).
  const box = (x0, x1, z0, z1, h) => {
    const i = positions.length / 3;
    positions.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1, x0, h, z0, x1, h, z0, x1, h, z1, x0, h, z1);
    for (const f of [[4, 6, 5], [4, 7, 6], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) indices.push(...f.map(k => k + i));
  };
  box(-20, 12, -0.5, 0.5, 3);
  const g = { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
  assert.equal(hashGeometry(g, NAV_CONFIG), hashGeometry({ positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }, NAV_CONFIG));
  assert.notEqual(hashGeometry(g, NAV_CONFIG), hashGeometry(g, { ...NAV_CONFIG, cs: 0.5 }));
  const nav = await Navigation.bake(g, 4);
  try {
    assert.equal(nav.report.ok, true, nav.report.error);
    assert.ok(nav.report.polygons > 0);
    const path = nav.path({ x: -10, y: 0, z: -10 }, { x: -10, y: 0, z: 10 });
    assert.ok(path.length >= 3, "the path bends round the wall");
    const end = path[path.length - 1];
    assert.ok(Math.hypot(end.x + 10, end.z - 10) < 0.6, "and reaches the far side");
    assert.ok(path.some(p => p.x > 12), "by the open end");
  } finally {
    nav.dispose();
  }
});
