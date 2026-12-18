// Phase 4 acceptance: the Harbor of Ithaca in a real browser (headless Edge,
// the machine's own GPU), against the running dev server.
//
//   FARSHORE_PLAYWRIGHT=<path to playwright-core's index.mjs> node scripts/verify-phase4-ithaca.mjs
//
// playwright-core is not a project dependency: install it anywhere
// (`npm i playwright-core` in a scratch folder) and point the variable at it.
// Options: FARSHORE_WORLD_URL (default http://localhost:3000), FARSHORE_EDGE
// (the browser), FARSHORE_PHASE4_OUT (default .tmp/phase4).
//
// It walks the "Welcome to Ithaca" objective with a fresh profile: real
// conversations (replies chosen by id, as a click does), the allowance, a
// purchase and a replayed purchase, the pack, the shipyard (preview, cancel,
// confirm, a replayed confirm), boarding, the temple, Leon's drills (the hurdle
// is jumped with the keyboard), the tavern, the regional sound, a reload
// (persistence), travel to the Forgotten Shore and back by the shore's boat,
// the pause menu's glass controls, and a frame-time sample. Positions are
// reached with the dev teleport (development builds only); everything after
// arriving is the game's own code. Every screenshot is written as taken; every
// number in acceptance.json is measured here.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const { chromium } = await import(process.env.FARSHORE_PLAYWRIGHT ?? "playwright-core");
const origin = process.env.FARSHORE_WORLD_URL ?? "http://localhost:3000";
const out = path.resolve(process.env.FARSHORE_PHASE4_OUT ?? ".tmp/phase4");
await mkdir(out, { recursive: true });

const results = [];
const facts = {};
const check = (id, ok, detail) => {
  results.push({ id, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}${detail !== undefined ? `  ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};

const browser = await chromium.launch({
  executablePath: process.env.FARSHORE_EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: 1366, height: 633 }, reducedMotion: "no-preference" });
// The arcade's attempt log is a server route with a database behind it: not under test here.
await ctx.route("**/api/attempts**", r => r.fulfill({ status: 200, contentType: "application/json", body: "{\"attempts\":[]}" }));
const page = await ctx.newPage();
const errors = [];
page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
page.on("pageerror", e => errors.push(`pageerror: ${e.message.slice(0, 300)}`));

const sleep = ms => page.waitForTimeout(ms);
const shot = async name => { await page.screenshot({ path: path.join(out, `${name}.png`) }); };
const snap = () => page.evaluate(() => {
  const s = window.__world.store.get();
  return { phase: s.phase, region: s.regionId, panel: s.panel, prompt: s.prompt, toasts: s.toasts.map(t => t.title), drachmae: s.profile?.economy.drachmae, inventory: s.profile?.economy.inventory, ship: s.profile?.ship, objective: s.objective, completed: s.completed, dialogue: s.dialogue, shop: s.shop, shipyard: s.shipyard, challenge: s.challenge, travel: s.travel };
});
const flags = () => page.evaluate(() => window.__world.session.flags.list());
const waitPhase = async (want, seconds = 120) => {
  for (let i = 0; i < seconds * 4; i++) {
    const p = await page.evaluate(() => window.__world?.store?.get()?.phase ?? "none").catch(() => "nav");
    if (want.includes(p)) return p;
    await sleep(250);
  }
  return "timeout";
};
const boot = async (url, label) => {
  const t0 = Date.now();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 });
  const p = await waitPhase(["opening", "playing", "error"], 180);
  facts[`boot_${label}_s`] = +((Date.now() - t0) / 1000).toFixed(1);
  if (p === "opening") await page.evaluate(() => window.__world.skipOpening());
  await waitPhase(["playing"], 20);
  await sleep(1200);
  return p;
};
/** Stand in front of a person and press E (the prompt must name them). */
const talkTo = async id => {
  const p = await page.evaluate(i => window.__world.controller.debugPeople().find(x => x.id === i), id);
  if (!p) return false;
  for (const [dx, dz] of [[0, -1.5], [0, 1.5], [1.5, 0], [-1.5, 0], [1.1, -1.1], [-1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) {
    const ok = await page.evaluate(({ x, z, y, dx, dz }) => window.__world.devTeleport(x + dx, z + dz, Math.atan2(-dx, -dz), y + 1.2), { ...p, dx, dz });
    if (!ok) continue;
    await sleep(450);
    const s = await snap();
    if (s.prompt?.id === `npc:${id}`) {
      await page.keyboard.press("KeyE");
      await sleep(500);
      return (await snap()).panel === "dialogue";
    }
  }
  return false;
};
const feetNow = () => page.evaluate(() => [window.__world.feet.x, window.__world.feet.y, window.__world.feet.z].map(v => +v.toFixed(2)));
/** Hold a key (real keyboard input) and return where the hero ended up. */
const hold = async (key, ms) => { await page.keyboard.down(key); await sleep(ms); await page.keyboard.up(key); await sleep(400); return feetNow(); };
const resources = () => page.evaluate(() => {
  const s = window.__world.scene;
  return { meshes: s.meshes.length, materials: s.materials.length, textures: s.textures.length, geometries: s.geometries.length, skeletons: s.skeletons.length, lights: s.lights.length, canvases: document.querySelectorAll("canvas").length, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
});
const choose = async reply => { await page.evaluate(r => window.__world.controller.choose(r), reply); await sleep(350); };
const replies = async () => (await snap()).dialogue?.replies.map(r => r.id) ?? [];
const close = async () => { await page.evaluate(() => window.__world.closePanel()); await sleep(300); };
const go = async (x, z, yaw = 0, hint = 30) => { await page.evaluate(a => window.__world.devTeleport(a.x, a.z, a.yaw, a.hint), { x, z, yaw, hint }); await sleep(700); };
const stepDone = (s, id) => !!s.objective?.steps.find(x => x.id === id)?.done;

try {
  // ------------------------------------------------------------- A: arrival
  const first = await boot(`${origin}/open-world?region=ithaca`, "first");
  check("A1 boots into Ithaca", first === "opening" || first === "playing", first);
  const nav = await page.evaluate(() => window.__world.controller.stats());
  facts.nav = nav;
  check("A2 townspeople present (6 named, 2 merchants, citizens)", nav.people >= 20, nav);
  let s = await snap();
  facts.start_drachmae = s.drachmae;
  check("A3 fresh purse is 250 drachmae", s.drachmae === 250, s.drachmae);
  const feet = await page.evaluate(() => [window.__world.feet.x, window.__world.feet.y, window.__world.feet.z].map(v => +v.toFixed(2)));
  check("A4 spawn stands on the mole (not the seabed)", feet[1] > 1.5, feet);
  check("A5 arrival step done", stepDone(s, "arrive"));
  await page.mouse.click(683, 300);
  await sleep(500);
  await shot("01-arrival");

  // Every routine spot is reachable on the navigation mesh from the harbour.
  const reach = await page.evaluate(() => {
    const c = window.__world.controller;
    const ids = [...new Set([...c.defs.values()].flatMap(d => [...d.routine, ...(d.firstMeet ? [d.firstMeet] : [])].map(r => r.spot)))];
    return ids.map(id => ({ id, ...c.debugPath("doros-mole", id) })).filter(r => !r.reached);
  });
  check("A6 every routine spot is reachable from the harbour", reach.length === 0, reach.length ? reach : "all reached");

  // ------------------------------------------------------------- B: Doros
  check("B1 E speaks with Doros", await talkTo("doros"));
  s = await snap();
  check("B2 first-meeting line and four replies", s.dialogue?.replies.length === 4, s.dialogue?.replies.map(r => r.text));
  await shot("02-doros");
  await choose("work");
  check("B3 reply leads on (coin node)", (await replies()).includes("thalia"), await replies());
  await choose("thalia");
  s = await snap();
  check("B4 conversation closes; met:doros recorded", !s.panel && (await flags()).includes("met:doros"));
  check("B5 objective: Doros", stepDone(s, "doros"));
  // The conversation ended through a reply; the keyboard must drive the hero again.
  await sleep(600);
  const beforeWalk = await feetNow();
  let afterWalk = await hold("KeyS", 800);
  let walked = Math.hypot(afterWalk[0] - beforeWalk[0], afterWalk[2] - beforeWalk[2]);
  if (walked < 0.5) { afterWalk = await hold("KeyA", 800); walked = Math.hypot(afterWalk[0] - beforeWalk[0], afterWalk[2] - beforeWalk[2]); }
  check("B6 after the conversation, the keyboard moves the hero again", walked > 0.8, { metres: +walked.toFixed(2) });

  // ------------------------------------------------------------- C/D: the agora and Thalia
  await go(-6, -60, Math.PI);
  s = await snap();
  check("C1 the agora is discovered", stepDone(s, "agora"));
  check("D1 E speaks with Thalia", await talkTo("thalia"));
  await choose("help");
  check("D2 welcome offered", (await replies()).includes("take"), await replies());
  await choose("take");
  s = await snap();
  check("D3 allowance paid once (+100)", s.drachmae === 350, s.drachmae);
  check("D4 objective: Thalia and allowance", stepDone(s, "thalia") && stepDone(s, "allowance"));
  await choose("buy");
  s = await snap();
  check("D5 stall opens", s.panel === "shop" && s.shop?.merchant === "thalia", s.panel);
  await sleep(600);
  await shot("03-stall");
  const r1 = await page.evaluate(() => window.__world.controller.trade("buy", "rations", 2, "accept-r1"));
  s = await snap();
  check("D6 buy 2 rations for 30 dr", r1?.ok && s.drachmae === 320 && s.inventory.rations === 2, { ok: r1?.ok, drachmae: s.drachmae });
  const r2 = await page.evaluate(() => window.__world.controller.trade("buy", "rations", 2, "accept-r1"));
  s = await snap();
  check("D7 replayed request refused, nothing charged", !r2?.ok && r2?.reason === "duplicate" && s.drachmae === 320, { reason: r2?.reason, drachmae: s.drachmae });
  check("D8 objective: bought a supply", stepDone(s, "buy"));
  const poor = await page.evaluate(() => window.__world.controller.trade("buy", "wine", 99, "accept-r2"));
  s = await snap();
  check("D9 impossible purchase refused, purse unchanged", !poor?.ok && s.drachmae === 320, poor?.message);
  await page.evaluate(() => window.__world.controller.shopTab("sell"));
  const sold = await page.evaluate(() => window.__world.controller.trade("sell", "rations", 1, "accept-s1"));
  s = await snap();
  check("D10 sell one ration back (+7)", sold?.ok && s.drachmae === 327 && s.inventory.rations === 1, s.drachmae);
  await shot("04-stall-sold");
  await close();
  // The allowance is the objective's one reward: asking again pays nothing.
  check("D11 E speaks with Thalia again", await talkTo("thalia"));
  const purse = (await snap()).drachmae;
  if ((await replies()).includes("help")) await choose("help");
  const takeAgain = (await snap()).dialogue?.replies.find(r => r.id === "take" && r.enabled) ?? null;
  await page.evaluate(() => window.__world.controller.perform({ do: "welcome" }));
  await sleep(300);
  s = await snap();
  check("D12 the welcome allowance cannot be taken twice", !takeAgain && s.drachmae === purse, { offered: !!takeAgain, before: purse, after: s.drachmae });
  await close();

  // ------------------------------------------------------------- E: the pack
  await page.keyboard.press("KeyI");
  await sleep(500);
  s = await snap();
  check("E1 I opens the pack", s.panel === "inventory", s.panel);
  await shot("05-pack");
  await page.evaluate(() => window.__world.useItem("rations"));
  await sleep(300);
  s = await snap();
  check("E2 at full stamina a ration is kept (Not hungry)", s.inventory.rations === 1 && s.toasts.includes("Not hungry"), { inventory: s.inventory, toasts: s.toasts });
  const ledger = await page.evaluate(() => window.__world.session.live.economy.transactions.map(t => `${t.kind}:${t.subject}:${t.amount}`));
  check("E3 ledger records every exchange", ledger.length >= 3, ledger);
  await close();
  // A real sprint along the quay (Shift + W held), then eat.
  await go(-20, -91, Math.PI / 2, 3);
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  await sleep(3200);
  await page.keyboard.up("KeyW");
  await page.keyboard.up("ShiftLeft");
  await sleep(150);
  const stamina = await page.evaluate(() => window.__world.store.get().stamina);
  facts.stamina_after_sprint = stamina;
  await page.keyboard.press("KeyI");
  await sleep(400);
  await page.evaluate(() => window.__world.useItem("rations"));
  await sleep(300);
  s = await snap();
  check("E4 after a sprint, eating the ration uses it", stamina !== null && stamina < 0.999 && (s.inventory.rations ?? 0) === 0, { stamina, inventory: s.inventory });
  await close();

  // ------------------------------------------------------------- F: Nestor and the shipyard
  check("F1 E speaks with Nestor", await talkTo("nestor"));
  s = await snap();
  check("F2 Nestor's line from the brief", /The sea does not forgive an unprepared captain\. Let me see your vessel\./.test(s.dialogue?.line ?? ""), s.dialogue?.line);
  check("F3 Nestor's four replies", ["inspect", "upgrades", "ithaca", "bye"].every(r => s.dialogue?.replies.some(x => x.id === r)), s.dialogue?.replies.map(r => r.text));
  await choose("inspect");
  s = await snap();
  check("F4 inspect opens the shipyard overview", s.panel === "shipyard" && s.shipyard?.tab === "overview", s.shipyard);
  check("F5 objective: Nestor and the ship", stepDone(s, "nestor") && stepDone(s, "ship"));
  await sleep(1500);
  await shot("06-yard-overview");
  const before = await snap();
  // The sail cloth the 3D ship is wearing (its material is named after the sail).
  const sailOnModel = () => page.evaluate(() => window.__world.build.ship.meshes.filter(m => !m.isDisposed()).map(m => m.material?.name).find(n => n?.startsWith("sail-")) ?? null);
  const sailBefore = await sailOnModel();
  await page.evaluate(() => { const c = window.__world.controller; c.shipTab("sails"); c.preview({ kind: "sail", id: "athena" }); });
  await sleep(1200);
  const sailPreviewed = await sailOnModel();
  await shot("07-yard-preview-athena");
  await page.evaluate(() => window.__world.controller.cancelPreview());
  await sleep(300);
  s = await snap();
  const sailCancelled = await sailOnModel();
  check("F6 a preview hangs the sail on the model; cancelling charges nothing and puts the old sail back", sailPreviewed === "sail-athena" && sailCancelled === sailBefore && s.drachmae === before.drachmae && s.ship.sail === before.ship.sail, { model: [sailBefore, sailPreviewed, sailCancelled], drachmae: s.drachmae, sail: s.ship.sail });
  await page.evaluate(() => { const c = window.__world.controller; c.preview({ kind: "sail", id: "athena" }); c.confirm("accept-y1"); });
  await sleep(500);
  s = await snap();
  const sailBought = await sailOnModel();
  check("F7 Athena's sails bought for 100 and hoisted on the model", s.ship.sail === "athena" && sailBought === "sail-athena" && s.drachmae === before.drachmae - 100, { sail: s.ship.sail, model: sailBought, drachmae: s.drachmae });
  await page.evaluate(() => { const c = window.__world.controller; c.preview({ kind: "sail", id: "athena" }); c.confirm("accept-y2"); });
  await sleep(300);
  const after1 = await snap();
  check("F8 choosing an owned sail again is free", after1.drachmae === s.drachmae, after1.drachmae);
  await page.evaluate(() => { const c = window.__world.controller; c.shipTab("upgrades"); c.preview({ kind: "upgrade", id: "hull-reinforcement" }); c.confirm("accept-y3"); });
  await sleep(500);
  s = await snap();
  check("F9 hull reinforcement fitted for 150", s.ship.upgrades.includes("hull-reinforcement") && s.drachmae === after1.drachmae - 150, { upgrades: s.ship.upgrades, drachmae: s.drachmae });
  await page.evaluate(() => { const c = window.__world.controller; c.preview({ kind: "upgrade", id: "hull-reinforcement" }); c.confirm("accept-y4"); });
  await sleep(300);
  const after2 = await snap();
  check("F10 a one-time upgrade is never charged twice", after2.drachmae === s.drachmae, after2.drachmae);
  // Too little coin: the 120 dr mast with 77 dr in the purse.
  await page.evaluate(() => { const c = window.__world.controller; c.preview({ kind: "upgrade", id: "reinforced-mast" }); c.confirm("accept-y5"); });
  await sleep(300);
  const broke = await snap();
  check("F11 an upgrade the purse cannot cover is refused, nothing charged or fitted", broke.drachmae === after2.drachmae && !broke.ship.upgrades.includes("reinforced-mast") && /Not enough drachmae/.test(broke.shipyard?.message?.text ?? ""), { drachmae: broke.drachmae, upgrades: broke.ship.upgrades, message: broke.shipyard?.message?.text });
  const meshes = await page.evaluate(() => window.__world.build.ship.meshes.length);
  facts.ship_meshes_after = meshes;
  await sleep(1200);
  await shot("08-yard-after-upgrades");
  await close();

  // ------------------------------------------------------------- G: boarding
  await go(30.6, -111.5, Math.PI, 4);
  const onDeck = await page.evaluate(() => window.__world.feet.y);
  check("G1 the deck holds the player above the water", onDeck > 1.2, +onDeck.toFixed(2));
  await go(30.6, -112.6, Math.PI, 4);
  s = await snap();
  check("G2 cargo prompt on deck", /hold|cargo/i.test(s.prompt?.label ?? ""), s.prompt?.label);
  await page.keyboard.press("KeyE");
  await sleep(500);
  s = await snap();
  check("G3 the hold opens the pack", s.panel === "inventory", s.panel);
  await close();
  await shot("09-on-deck");
  // Off the ship down the gangway (walking west), then back aboard (walking east).
  await go(29.6, -111, -Math.PI / 2, 4);
  const ashore = await hold("KeyW", 1000);
  check("G4 walking down the gangway puts the hero on the Long Pier", ashore[0] > 23 && ashore[0] < 27 && ashore[1] > 1.6, ashore);
  await go(24.6, -111, Math.PI / 2, 4);
  const aboard = await hold("KeyW", 1000);
  check("G5 walking up the gangway puts the hero back on the deck", aboard[0] > 28.3 && aboard[1] > 1.2 && aboard[1] < 2.3, aboard);
  // A building's wall stops a three-second run (the tavern's east wall, x = -44).
  await go(-40, -71, -Math.PI / 2, 3);
  const atWall = await hold("KeyW", 3000);
  check("G6 a building wall stops the hero", atWall[0] > -44 && atWall[0] < -42.5, atWall);

  // ------------------------------------------------------------- H: the temple and Kallista
  await go(5, 19, 0, 23);
  await go(5, 22.5, 0, 24);
  s = await snap();
  check("H1 the temple is discovered", stepDone(s, "temple"));
  check("H2 Welcome to Ithaca complete", s.completed === true, s.objective?.steps.filter(x => !x.done).map(x => x.label));
  await sleep(800);
  await shot("10-temple");
  check("H3 E speaks with Kallista", await talkTo("kallista"));
  await choose("oracle");
  const oracle = await replies();
  check("H4 Kallista answers about the future, and the talk can end", oracle.includes("bye") && !oracle.includes("go"), oracle);
  await shot("11-kallista-future");
  await choose("bye");

  // ------------------------------------------------------------- I: training
  check("I1 E speaks with Leon", await talkTo("leon"));
  await choose("train");
  await choose("marker");
  s = await snap();
  check("I2 a drill starts", s.challenge?.id === "marker", s.challenge);
  const t = await page.evaluate(() => { const m = window.__world.build.training.marker; return { x: m.x, y: m.y, z: m.z }; });
  await go(t.x, t.z, 0, t.y + 1);
  await sleep(600);
  check("I3 the platform drill completes", (await flags()).includes("training:marker"));
  // The hurdle, with the keyboard: run at the bar and jump it.
  await talkTo("leon");
  if ((await snap()).dialogue?.node !== "drills") await choose("drills");
  await choose("hurdle");
  const h = await page.evaluate(() => { const b = window.__world.build.training.hurdle; return { x: (b.a.x + b.b.x) / 2, z: b.a.z, y: b.a.y }; });
  await go(h.x, h.z + 4, Math.PI, h.y + 1);
  await sleep(600);
  await page.keyboard.down("KeyW");
  await sleep(1050);
  await page.keyboard.press("Space");
  await sleep(900);
  await page.keyboard.up("KeyW");
  await sleep(500);
  const hz = await page.evaluate(() => window.__world.feet.z);
  check("I4 the hurdle is jumped with the keyboard", (await flags()).includes("training:hurdle"), { feetZ: +hz.toFixed(2), challenge: (await snap()).challenge });
  // The gates, in order.
  await talkTo("leon");
  if (!(await replies()).includes("sprint")) await choose("drills");
  await choose("sprint");
  const gates = await page.evaluate(() => window.__world.build.training.gates.map(g => ({ x: g.x, z: g.z, y: g.y })));
  for (const g of gates) { await go(g.x, g.z, 0, g.y + 1); await sleep(400); }
  await sleep(500);
  s = await snap();
  check("I5 the gates drill records a time", (await flags()).some(f => f.startsWith("best:sprint:")), s.challenge);
  await shot("12-training");
  check("I6 all drills done", (await flags()).includes("training:all"));

  // ------------------------------------------------------------- J: the tavern
  check("J1 E speaks with Andros", await talkTo("andros"));
  await choose("rest");
  s = await snap();
  const cp = await page.evaluate(() => window.__world.progress.checkpoint);
  check("J2 rest sets the tavern checkpoint", cp === "tavern", cp);
  await choose("rumour");
  check("J3 a rumour is told", (await flags()).includes("rumour:andros"));
  await shot("13-tavern");
  await close();

  // ------------------------------------------------------------- K: sound by place
  const listen = async (x, z, yaw, label, hint = 8) => {
    await go(x, z, yaw, hint);
    await sleep(3500);
    // The analyser's first read after it is made is empty: read twice.
    await page.evaluate(() => window.__world.audio?.probe());
    await sleep(300);
    const p = await page.evaluate(() => window.__world.audio?.probe());
    facts[`audio_${label}`] = p;
    return p;
  };
  const harbor = await listen(-8, -98, Math.PI, "harbor");
  const agora = await listen(-6, -60, Math.PI, "agora");
  // Inside the tavern: the ground-finding hint must sit below the roof.
  const tavern = await listen(-52, -71, 0, "tavern", 2.3);
  const yard = await listen(55, -80, 0, "shipyard");
  check("K1 audio runs", harbor?.state === "running", harbor?.state);
  check("K2 harbour: lapping water, no market", harbor?.beds.lap > 0.1 && harbor?.beds.murmur < 0.1, harbor?.beds);
  check("K3 agora: the market murmur takes over", agora?.beds.murmur > 0.3 && agora?.beds.lap < harbor?.beds.lap, agora?.beds);
  check("K4 tavern: a room, the sea muffled", tavern?.beds.room > 0.2 && tavern?.beds.surf < harbor?.beds.surf, tavern?.beds);
  check("K5 positional emitters built (fountain, hammers, saw, blades)", agora?.emitters.live >= 5, agora?.emitters);
  check("K6 the beds carry real signal", [harbor, agora, tavern, yard].every(p => p && p.rms > 0.002), [harbor, agora, tavern, yard].map(p => p?.rms));
  check("K7 a conversation ducks the beds", await (async () => { await talkTo("andros"); await sleep(400); const p = await page.evaluate(() => window.__world.audio?.probe()); await close(); return p?.ducked; })());

  // ------------------------------------------------------------- L: persistence
  const keep = await snap();
  await page.evaluate(() => window.__world.session.flush());
  await boot(`${origin}/open-world?region=ithaca`, "reload");
  s = await snap();
  check("L1 purse, pack and ship survive a reload", s.drachmae === keep.drachmae && s.ship.sail === "athena" && s.ship.upgrades.includes("hull-reinforcement"), { drachmae: s.drachmae, sail: s.ship.sail });
  check("L2 objective and flags survive", s.completed === true && (await flags()).includes("training:all"));
  facts.nav_reload = await page.evaluate(() => window.__world.controller.stats());
  facts.resources_fresh_boot = await resources();
  check("L3 the navigation mesh comes from the cache on a reload", facts.nav_reload.navMs < 200, facts.nav_reload.navMs);

  // ------------------------------------------------------------- M: travel there and back
  await page.evaluate(() => { void window.__world.travel("forgotten-shore"); });
  await sleep(1500);
  await shot("14-crossing");
  s = await snap().catch(() => null);
  await page.waitForFunction(() => window.__world?.store?.get()?.regionId === "forgotten-shore" && ["opening", "playing"].includes(window.__world.store.get().phase), null, { timeout: 180000 });
  await page.evaluate(() => window.__world.skipOpening?.());
  await waitPhase(["playing"], 30);
  await sleep(1000);
  s = await snap();
  check("M1 travel reaches the Forgotten Shore", s.region === "forgotten-shore" && s.phase === "playing");
  check("M2 the purse travels with you", s.drachmae === keep.drachmae, s.drachmae);
  const blockedBoat = await page.evaluate(() => window.__world.progress.interactable?.("shore.passage") ?? null);
  facts.shore_boat_before = blockedBoat;
  await page.evaluate(() => window.__world.devComplete());
  await go(-14.4, -82.4, Math.PI, 3);
  s = await snap();
  check("M3 with the shore complete, the boat offers 'Travel to Ithaca'", /Travel to Ithaca/.test(s.prompt?.label ?? ""), s.prompt);
  await shot("15-shore-boat");
  await page.evaluate(() => window.__world.devInteract());
  await sleep(1200);
  await shot("16-crossing-to-ithaca");
  await page.waitForFunction(() => window.__world?.store?.get()?.regionId === "ithaca" && ["opening", "playing"].includes(window.__world.store.get().phase), null, { timeout: 180000 });
  await page.evaluate(() => window.__world.skipOpening?.());
  await waitPhase(["playing"], 30);
  s = await snap();
  check("M4 the boat brings you back to Ithaca, progress kept", s.region === "ithaca" && s.completed === true && s.ship.sail === "athena");
  await sleep(1500);
  const afterTrip = await resources();
  facts.resources_after_round_trip = afterTrip;
  const fresh = facts.resources_fresh_boot;
  const near = k => Math.abs(afterTrip[k] - fresh[k]) <= Math.max(3, fresh[k] * 0.03);
  check("M5 after Ithaca → shore → Ithaca, the scene holds what a fresh boot holds (one canvas)", afterTrip.canvases === 1 && ["meshes", "materials", "textures", "geometries", "skeletons", "lights"].every(near), { fresh, afterTrip });

  // ------------------------------------------------------------- N: glass
  await page.keyboard.press("Escape");
  await sleep(600);
  const glassTab = page.getByRole("tab", { name: "Glass" });
  await glassTab.evaluate(b => b.click());
  await sleep(400);
  const frostBefore = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--glass-frost").trim());
  await page.locator(".ow-glass-fields input[type=range]").first().evaluate(el => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, "0.9");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await sleep(400);
  const frostAfter = await page.evaluate(() => ({ css: getComputedStyle(document.documentElement).getPropertyValue("--glass-frost").trim(), saved: localStorage.getItem("farshore-glass-appearance-v1") }));
  check("N1 the frost slider changes the shared glass and is saved", frostAfter.css !== frostBefore && /"frost":90/.test(frostAfter.saved ?? ""), { before: frostBefore, after: frostAfter });
  await shot("17-pause-glass");
  await page.keyboard.press("Escape");
  await sleep(500);

  // ------------------------------------------------------------- O: people over time
  await go(-6, -66, Math.PI, 8);
  const t0 = await page.evaluate(() => window.__world.controller.debugPeople());
  await sleep(45000);
  const t1 = await page.evaluate(() => window.__world.controller.debugPeople());
  const moved = t1.filter(p => { const a = t0.find(q => q.id === p.id); return a && Math.hypot(a.x - p.x, a.z - p.z) > 2; }).length;
  const states = [...new Set(t1.map(p => p.state))];
  const census = await page.evaluate(() => window.__world.controller.stats());
  facts.people_45s = { moved, states, census, recoveryLog: await page.evaluate(() => window.__world.controller.people.recoveryLog) };
  check("O1 people move between routine stops", moved >= 4, { moved, states });
  check("O2 nobody stuck (recoveries counted)", census.recoveries <= 3, census);

  // ------------------------------------------------------------- P: frame time
  const frames = await page.evaluate(() => new Promise(resolve => {
    const d = [];
    let last = performance.now();
    const tick = now => { d.push(now - last); last = now; if (d.length < 1200) requestAnimationFrame(tick); else resolve(d); };
    requestAnimationFrame(tick);
  }));
  frames.sort((a, b) => a - b);
  const pct = q => frames[Math.floor(frames.length * q)];
  facts.frames_agora = { n: frames.length, median_ms: +pct(0.5).toFixed(2), p95_ms: +pct(0.95).toFixed(2), p99_ms: +pct(0.99).toFixed(2), fps_median: +(1000 / pct(0.5)).toFixed(1), renderer: await page.evaluate(() => { const s = window.__world.store.get(); return { backend: s.backend, preset: s.preset ?? s.detectedPreset }; }) };
  check("P1 frame time sampled in the agora (1,200 frames)", true, facts.frames_agora);
  // The crowd from the south edge of the square: the fountain, the stalls and the stoa beyond.
  await go(-6, -77, 0, 8);
  await sleep(1500);
  await shot("18-agora-crowd");

  // ------------------------------------------------------------- Q: WebGL 2
  // The same save, booted on the WebGL 2 backend.
  const gl = await boot(`${origin}/open-world?region=ithaca&backend=webgl2`, "webgl2");
  const glInfo = await page.evaluate(() => { const s = window.__world.store.get(); return { backend: window.__world.engineResult?.backend, renderer: window.__world.engineResult?.renderer, preset: window.__world.preset, fallback: window.__world.engineResult?.fallbackReason }; });
  facts.webgl2 = glInfo;
  check("Q1 Ithaca boots on WebGL 2", (gl === "opening" || gl === "playing") && glInfo.backend === "webgl2", glInfo);
  check("Q2 E speaks with Thalia on WebGL 2", await talkTo("thalia"));
  await choose("buy");
  const glBuy = await page.evaluate(() => window.__world.controller.trade("buy", "figs", 1, "accept-gl-1"));
  s = await snap();
  check("Q3 a purchase works on WebGL 2", glBuy?.ok === true && s.inventory.figs >= 1, { ok: glBuy?.ok, figs: s.inventory.figs });
  await close();
  check("Q4 Nestor's shipyard opens on WebGL 2", await talkTo("nestor"));
  await choose("upgrades");
  await page.evaluate(() => { const c = window.__world.controller; c.shipTab("sails"); c.preview({ kind: "sail", id: "poseidon" }); });
  await sleep(1500);
  await shot("20-webgl2-shipyard-preview");
  const glPurse = (await snap()).drachmae;
  await page.evaluate(() => window.__world.controller.cancelPreview());
  await sleep(400);
  s = await snap();
  check("Q5 a cancelled preview charges nothing on WebGL 2", s.drachmae === glPurse && s.ship.sail === "athena", { drachmae: s.drachmae, sail: s.ship.sail });
  await close();
  await go(-6, -72, 0, 8);
  await sleep(2500);
  const glFrames = await page.evaluate(() => new Promise(resolve => {
    const d = [];
    let last = performance.now();
    const tick = now => { d.push(now - last); last = now; if (d.length < 600) requestAnimationFrame(tick); else resolve(d); };
    requestAnimationFrame(tick);
  }));
  glFrames.sort((a, b) => a - b);
  facts.frames_agora_webgl2 = { n: glFrames.length, median_ms: +glFrames[300].toFixed(2), p95_ms: +glFrames[570].toFixed(2), fps_mean: +(1000 * glFrames.length / glFrames.reduce((a, b) => a + b, 0)).toFixed(1) };
  check("Q6 frame time sampled in the agora on WebGL 2 (600 frames)", true, facts.frames_agora_webgl2);
  await shot("21-webgl2-agora");
} catch (err) {
  check("script", false, String(err?.stack ?? err).slice(0, 800));
  await shot("zz-failure").catch(() => {});
} finally {
  facts.console_errors = errors.slice(0, 40);
  const passed = results.filter(r => r.ok).length;
  await writeFile(path.join(out, "acceptance.json"), JSON.stringify({ when: new Date().toISOString(), origin, passed, total: results.length, results, facts }, null, 2));
  console.log(`\n${passed}/${results.length} passed; ${errors.length} console errors. Written to ${out}`);
  await browser.close();
}
