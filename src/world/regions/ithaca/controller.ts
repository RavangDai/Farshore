// Ithaca's own systems on top of the shared runtime: the townspeople
// (navigation, routines, bodies), conversations, the three stalls, the
// shipyard and the player's ship, the training drills, the tavern's rest and
// rumours, and the dialogue and shipyard cameras.
//
// Everything that changes the profile (drachmae, pack, ship, flags) goes
// through the ProfileSession, so it is published to the HUD and saved.
// Purchases carry a request id: a double click, a repeated key or a replayed
// call cannot buy twice, and a refusal changes nothing.

import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { ControllerFactory, ControllerCandidate, RegionController } from "../../../engine/world/core/region-controller.ts";
import type { WorldRuntime } from "../../../engine/world/core/world-runtime.ts";
import type { RegionBuild } from "../forgotten-shore/build.ts";
import type { InteractableDef } from "../../types.ts";
import type { ShipyardView, ShopView } from "../../../engine/world/core/world-store.ts";
import { loadContainer } from "../../../engine/world/assets/asset-manager.ts";
import { mergeByMaterial, shareSkeleton } from "../../../engine/world/assets/shared-skeleton.ts";
import { rng } from "../../../engine/world/environment/terrain-field.ts";
import { GROUP } from "../../../engine/world/physics/physics-manager.ts";
import { DialogueRunner, type DialogueAction, type DialogueContext } from "../../../systems/dialogue/dialogue.ts";
import { buy, sell, grantWelcome, pay, restock, requestId, merchant as merchantDef, owned, type Exchange } from "../../../systems/economy/economy.ts";
import { item as itemDef } from "../../../systems/economy/items.ts";
import { choicePrice, cleanShipName, repairCost, withChoice, type ShipChoice, type ShipState } from "../../../systems/ship/ship.ts";
import { Navigation, navGeometry } from "../../../systems/npc/navigation.ts";
import { NpcManager, type Spot } from "../../../systems/npc/npc-manager.ts";
import { readMotionLibrary } from "../../../systems/npc/npc-rig.ts";
import { PEOPLE, PEOPLE_ASSETS, WALK_SPOTS, type NpcDef } from "./people.ts";
import { DIALOGUES } from "./dialogues.ts";
import type { IthacaBuild } from "./build.ts";

const NAV_BOUNDS = { x0: -84, x1: 90, z0: -134, z1: 50 };
const TALK_RANGE = 3.2;

type Challenge = { id: "marker" | "hurdle" | "sprint"; t: number; gate: number; best: number | null; armed: boolean };

const CHALLENGES = {
  marker: { title: "The platform", text: "Climb the ramp and stand on the raised platform." },
  hurdle: { title: "The hurdle", text: "Jump the bar between the posts by the north fence." },
  sprint: { title: "The gates", text: "Run through the four gates in order: blue, red, blue, red. 40 seconds." },
} as const;
const SPRINT_LIMIT = 40;

export class IthacaController implements RegionController {
  private rt: WorldRuntime;
  private build: IthacaBuild;
  private people: NpcManager;
  private nav: Navigation;
  private defs = new Map<string, NpcDef>();
  private talk: { npc: string; runner: DialogueRunner } | null = null;
  private memory = new Map<string, { used: Map<string, number>; cycles: Map<string, number> }>();
  private barks = new Map<string, number>();
  private clock = 0;
  private challenge: Challenge | null = null;
  private lastFeetY = 0;
  private shipPreview: ShipState | null = null;
  private orbit = { yaw: 0.6, pitch: 0.32, distance: 26, dragging: false };
  private camPos = new Vector3();
  private camTarget = new Vector3();
  private camLive = false;
  private undo: (() => void)[] = [];
  private lastRestock = 0;
  readonly navReport: Navigation["report"];
  private containers: AssetContainer[] = [];
  private spots = new Map<string, Spot>();
  private soundPlaced = false;

  /** Sounds with a place: the agora's fountain, the shipyard's hammers and saw, practice blades. (The runtime makes its audio after the region's systems, so this runs on the first frame.) */
  private placeSounds() {
    const audio = this.rt.audio;
    if (!audio || this.soundPlaced) return;
    this.soundPlaced = true;
    audio.addEmitter("fountain", { x: -6, y: 6.4, z: -64 }, { gain: 0.9, ref: 3 });
    for (const [kind, id, gain] of [["hammer", "workbench-52", 1], ["hammer", "shipwright-a", 0.8], ["saw", "shipwright-b", 0.7], ["clack", "trainee-a", 0.8]] as const) {
      const p = this.spots.get(id);
      if (p) audio.addEmitter(kind, { x: p.x, y: p.y + 1, z: p.z }, { gain, ref: 5 });
    }
  }

  private constructor(rt: WorldRuntime, build: IthacaBuild, nav: Navigation, people: NpcManager) {
    this.rt = rt;
    this.build = build;
    this.nav = nav;
    this.people = people;
    this.navReport = nav.report;
  }

  static async create(rt: WorldRuntime, built: RegionBuild, report: (label: string, done: number, total: number) => void): Promise<IthacaController> {
    const build = built as IthacaBuild;
    const scene = rt.scene!;
    const total = PEOPLE_ASSETS.length + 2;
    let done = 0;
    report("Mapping the streets", done, total);
    // The navigation mesh, baked from the town's own geometry.
    const nav = await Navigation.bake(navGeometry(rt.field!, build.navParts, NAV_BOUNDS, 1), PEOPLE.length);
    console.info(`[ithaca] navigation mesh: ${nav.report.polygons} polygons from ${nav.report.triangles} triangles, ${nav.report.source} in ${nav.report.ms} ms`);
    report("Mapping the streets", ++done, total);
    // The motion library (bones by name), then the bodies.
    const motionBytes = rt.takeAsset("animations.ithaca-motion");
    const motion = await loadContainer(motionBytes, scene, "ithaca-motion.glb");
    const lib = readMotionLibrary(motion, motionBytes);
    motion.dispose();
    report("Waking the town", ++done, total);
    const spots = new Map<string, Spot>(build.spots);
    for (const [id, [x, y, z, yaw]] of Object.entries(WALK_SPOTS)) spots.set(id, { x, y, z, yaw });
    const people = new NpcManager(scene, nav, rt.physics!, spots, lib, rng(4127));
    const controller = new IthacaController(rt, build, nav, people);
    controller.spots = spots;
    const models = new Map<string, AssetContainer>();
    const uses = new Map<string, number>();
    let shared = 0, joined = 0;
    for (const p of PEOPLE) uses.set(p.model, (uses.get(p.model) ?? 0) + 1);
    for (const id of PEOPLE_ASSETS) {
      if (id.startsWith("animations.")) continue;
      const container = await loadContainer(rt.takeAsset(id), scene, `${id}.glb`);
      shared += shareSkeleton(container);
      joined += mergeByMaterial(container);
      models.set(id, container);
      report("Waking the town", ++done, total);
      rt.alive();
    }
    console.info(`[ithaca] character skeletons: ${shared} per-mesh skeletons merged into one per model; ${joined} meshes joined by material`);
    const flags = rt.session.flags;
    for (const def of PEOPLE) {
      controller.defs.set(def.id, def);
      const container = models.get(def.model)!;
      // A model used by one person is that person; shared models are copied for each.
      const unique = uses.get(def.model) === 1;
      const routine = def.firstMeet && !flags.has(`met:${def.id}`) ? [def.firstMeet] : def.routine;
      const npc = people.add({ id: def.id, routine, walk: def.walk, speed: def.speed }, container, unique);
      if (def.walk) npc.rig.setWalk(def.walk);
    }
    for (const [id, c] of models) if ((uses.get(id) ?? 0) > 1) controller.containers.push(c);
    // Shadows from the people near the camera only (the manager decides who).
    people.onCasting = (npc, on) => {
      for (const m of npc.rig.meshes) {
        if (m.getTotalVertices() < 400) continue;
        if (on) rt.atmosphere?.addCaster(m as AbstractMesh);
        else rt.atmosphere?.removeCaster(m as AbstractMesh);
      }
    };
    // The ship as the profile says.
    build.ship.apply(rt.session.profile.ship);
    build.ship.onRebuilt = meshes => {
      for (const m of meshes) rt.atmosphere?.addCaster(m);
    };
    for (const m of build.ship.meshes) rt.atmosphere?.addCaster(m);
    controller.listen();
    return controller;
  }

  private listen() {
    // Orbiting the ship in the shipyard: drag on the open canvas.
    const canvas = this.rt.engine?.getRenderingCanvas();
    if (!canvas) return;
    let lastX = 0, lastY = 0;
    const down = (e: PointerEvent) => {
      if (this.rt.store.get().panel !== "shipyard") return;
      this.orbit.dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const move = (e: PointerEvent) => {
      if (!this.orbit.dragging) return;
      this.orbit.yaw -= (e.clientX - lastX) * 0.008;
      this.orbit.pitch = Math.max(0.08, Math.min(0.9, this.orbit.pitch + (e.clientY - lastY) * 0.005));
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const up = () => {
      this.orbit.dragging = false;
    };
    const wheel = (e: WheelEvent) => {
      if (this.rt.store.get().panel !== "shipyard") return;
      this.orbit.distance = Math.max(14, Math.min(40, this.orbit.distance + Math.sign(e.deltaY) * 2));
    };
    canvas.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    canvas.addEventListener("wheel", wheel, { passive: true });
    this.undo.push(() => {
      canvas.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      canvas.removeEventListener("wheel", wheel);
    });
  }

  // ------------------------------------------------------------------ prompt and interaction

  candidates(): readonly ControllerCandidate[] {
    const out: ControllerCandidate[] = [];
    const feet = this.rt.feet;
    for (const [id, npc] of this.people.people) {
      if (npc.talking) continue;
      const d = Math.hypot(npc.pos.x - feet.x, npc.pos.z - feet.z);
      if (d > TALK_RANGE + 1 || Math.abs(npc.pos.y - feet.y) > 2) continue;
      const def = this.defs.get(id)!;
      const label = def.talk ? `${def.verb ?? "Speak with"} ${def.name}` : `Greet the ${def.name.toLowerCase()}`;
      out.push({ id: `npc:${id}`, label, x: npc.pos.x, y: npc.pos.y + 1.5, z: npc.pos.z, radius: def.talk ? TALK_RANGE : 2.4 });
    }
    return out;
  }

  interact(id: string) {
    const npcId = id.replace(/^npc:/, "");
    const def = this.defs.get(npcId);
    const npc = this.people.people.get(npcId);
    if (!def || !npc) return;
    this.rt.facing = Math.atan2(npc.pos.x - this.rt.feet.x, npc.pos.z - this.rt.feet.z);
    if (def.talk) this.startTalk(def);
    else this.bark(def);
  }

  /** A townsperson's line: a subtitle, a nod. No panel. */
  private bark(def: NpcDef) {
    const lines = def.barks ?? ["Good day."];
    const i = this.barks.get(def.id) ?? 0;
    this.barks.set(def.id, i + 1);
    this.people.gesture(def.id, i % 2 ? "yes" : "call");
    this.rt.store.toast("notice", def.name, lines[i % lines.length], 6000);
    this.rt.audio?.cue("open", 0.25);
  }

  private context = (): DialogueContext => {
    const p = this.rt.session.live;
    return { flag: f => this.rt.session.flags.has(f), drachmae: p.economy.drachmae, owned: id => owned(p.economy, id), welcomeGranted: p.economy.welcomeGranted, now: this.clock };
  };

  private startTalk(def: NpcDef) {
    const profile = DIALOGUES[def.talk!];
    if (!profile) return;
    const mem = this.memory.get(def.id) ?? { used: new Map(), cycles: new Map() };
    this.memory.set(def.id, mem);
    const runner = new DialogueRunner(profile, this.context, mem.used, mem.cycles);
    this.talk = { npc: def.id, runner };
    this.people.setTalking(def.id, true);
    this.camLive = false;
    const view = runner.view();
    this.rt.openPanel("dialogue", { dialogue: view });
    this.people.gesture(def.id, view.gesture === "yes" ? "yes" : view.gesture === "call" ? "call" : "talk");
  }

  /** How a person's lines sound with the optional browser voice. */
  voiceOf(id: string) {
    return this.defs.get(id)?.voice;
  }

  /** The player chose a reply (click, number key). */
  choose(replyId: string) {
    const talk = this.talk;
    if (!talk) return;
    const result = talk.runner.choose(replyId);
    if (!result) return;
    this.rt.audio?.cue("open", 0.2);
    let handedOff = false;
    for (const action of result.actions) handedOff = this.perform(action) || handedOff;
    if (handedOff) return;
    if (result.ended) {
      this.endTalk();
      this.rt.closePanel();
      return;
    }
    const view = talk.runner.view();
    this.rt.store.set({ dialogue: view });
    if (view.gesture && view.gesture !== "talk") this.people.gesture(talk.npc, view.gesture);
  }

  private endTalk() {
    if (!this.talk) return;
    this.people.setTalking(this.talk.npc, false);
    this.talk = null;
    this.camLive = false;
    this.rt.cam?.snap();
  }

  /** Carry out one action. True when it took over the screen (another panel, travel, the arcade). */
  private perform(a: DialogueAction): boolean {
    const session = this.rt.session;
    switch (a.do) {
      case "flag":
        this.setFlag(a.flag);
        return false;
      case "welcome": {
        const r = session.change(p => grantWelcome(p.economy, requestId("welcome")));
        if (r.ok) {
          this.setFlag("welcome:granted");
          this.rt.audio?.cue("pickup");
          this.rt.store.toast("relic", `+${r.tx.amount} drachmae`, "Thalia's welcome purse");
        }
        return false;
      }
      case "shop":
        this.openShop(a.merchant, a.tab ?? "buy");
        return true;
      case "shipyard":
        this.openShipyard("upgrades");
        return true;
      case "inspect-ship":
        this.setFlag("ship:inspected");
        this.openShipyard("overview");
        return true;
      case "travel":
        this.endTalk();
        void this.rt.travel(a.region);
        return true;
      case "rest": {
        this.rt.player?.restoreStamina();
        this.rt.progress.checkpoint = "tavern";
        this.setFlag("rested:tavern");
        this.rt.requestSave();
        this.rt.store.toast("notice", "Rested at The Wandering Sailor", "Stamina restored. Your place is saved here.");
        return false;
      }
      case "save":
        this.rt.progress.checkpoint = "tavern";
        this.rt.requestSave();
        void session.flush();
        this.rt.store.toast("notice", "Journey saved", "The Wandering Sailor is your checkpoint.");
        return false;
      case "map":
        this.endTalk();
        this.rt.closePanel();
        this.rt.toggleMap();
        return true;
      case "controls":
        this.endTalk();
        this.rt.showText("Leon's lesson", "W A S D move. Shift sprints (watch your breath). Space jumps. C crouches. E speaks and takes. F lights the lamp. V changes the camera. M opens the map. I opens your pack. Esc pauses. A gamepad works too: the left stick moves, A jumps, X interacts.");
        return true;
      case "training":
        this.endTalk();
        this.rt.closePanel();
        this.startChallenge(a.challenge as Challenge["id"]);
        return true;
      case "arcade":
        this.endTalk();
        this.rt.closePanel();
        void this.leaveForArcade(a.view);
        return true;
    }
    return false;
  }

  private setFlag(flag: string) {
    if (this.rt.session.addFlag(flag)) {
      this.rt.flagged();
      // The first meeting changes a named person's day.
      const m = /^met:(.+)$/.exec(flag);
      const def = m ? this.defs.get(m[1]) : undefined;
      if (def?.firstMeet) this.people.setRoutine(def.id, def.routine);
    }
  }

  private async leaveForArcade(view: "trials" | "oracle") {
    this.rt.store.toast("notice", view === "oracle" ? "To Delphi" : "To the trials", "Saving your journey first.");
    await this.rt.saveAndWait();
    await this.rt.session.flush();
    window.location.assign(`/?screen=${view}`);
  }

  back() {
    const panel = this.rt.store.get().panel;
    if (panel === "shipyard" && this.shipPreview) {
      this.cancelPreview();
      return true;
    }
    return false;
  }

  closed() {
    this.endTalk();
    // A stall or the shipyard keeps its keeper facing the player while it is open
    // (the conversation that opened it has already ended): let them go.
    if (this.servedBy) {
      this.people.setTalking(this.servedBy, false);
      this.servedBy = null;
    }
    this.cancelPreview();
    this.camLive = false;
    this.rt.cam?.snap();
  }

  // ------------------------------------------------------------------ stalls

  openShop(merchantId: string, tab: "buy" | "sell") {
    const m = merchantDef(merchantId);
    if (!m) return;
    // Stalls fill again with time (game minutes since the last visit).
    const minutes = (this.clock - this.lastRestock) / 60;
    if (minutes > 0.5) {
      this.rt.session.change(p => restock(p.economy, minutes), { save: "soon" });
      this.lastRestock = this.clock;
    }
    const keep = this.talk?.npc;
    if (keep) this.people.setTalking(keep, true);
    this.talk = null;
    this.rt.openPanel("shop", { shop: { merchant: merchantId, tab, selected: null, message: null }, dialogue: null });
    this.servedBy = keep ?? null;
  }
  private servedBy: string | null = null;

  shopTab(tab: ShopView["tab"]) {
    const shop = this.rt.store.get().shop;
    if (shop) this.rt.store.set({ shop: { ...shop, tab, selected: null, message: null } });
  }

  shopSelect(id: string | null) {
    const shop = this.rt.store.get().shop;
    if (shop) this.rt.store.set({ shop: { ...shop, selected: id } });
  }

  /** Buy or sell. `request` is made by the panel once per press, so a repeat is refused, not charged. */
  trade(kind: "buy" | "sell", itemId: string, qty: number, request: string): Exchange | null {
    const shop = this.rt.store.get().shop;
    if (!shop) return null;
    const result = this.rt.session.change(p => (kind === "buy" ? buy(p.economy, shop.merchant, itemId, qty, request) : sell(p.economy, shop.merchant, itemId, qty, request)), { save: "now" });
    const name = itemDef(itemId)?.name ?? itemId;
    if (result.ok) {
      this.rt.audio?.cue("pickup", 0.7);
      if (kind === "buy") {
        this.setFlag("bought:any");
        this.setFlag(`bought:${itemId}`);
      } else this.setFlag("sold:any");
      if (this.servedBy) this.people.gesture(this.servedBy, "yes");
      this.rt.store.set({ shop: { ...shop, message: { ok: true, text: kind === "buy" ? `Bought ${qty} × ${name} for ${-result.tx.amount} dr.` : `Sold ${qty} × ${name} for ${result.tx.amount} dr.`, at: Date.now() } } });
    } else {
      if (this.servedBy && result.reason !== "duplicate") this.people.gesture(this.servedBy, "no");
      this.rt.store.set({ shop: { ...shop, message: { ok: false, text: result.message, at: Date.now() } } });
    }
    return result;
  }

  // ------------------------------------------------------------------ shipyard

  openShipyard(tab: ShipyardView["tab"]) {
    const keep = this.talk?.npc;
    this.talk = null;
    if (keep) this.people.setTalking(keep, true);
    this.servedBy = keep ?? null;
    this.shipPreview = null;
    this.camLive = false;
    this.orbit.yaw = 0.7;
    this.rt.openPanel("shipyard", { shipyard: { tab, preview: null, message: null, orbit: true }, dialogue: null });
  }

  shipTab(tab: ShipyardView["tab"]) {
    const y = this.rt.store.get().shipyard;
    if (!y) return;
    this.cancelPreview();
    this.rt.store.set({ shipyard: { ...y, tab, preview: null, message: null } });
  }

  /** Show a choice on the model (nothing is charged until confirmed). */
  preview(choice: ShipChoice | null) {
    const y = this.rt.store.get().shipyard;
    if (!y) return;
    const ship = this.rt.session.live.ship;
    if (!choice) return this.cancelPreview();
    const { owned: has } = choicePrice(ship, choice);
    this.shipPreview = has && choice.kind === "upgrade" ? null : withChoice(ship, choice);
    this.build.ship.apply(this.shipPreview ?? ship);
    this.rt.store.set({ shipyard: { ...y, preview: choice, message: null } });
  }

  cancelPreview() {
    if (!this.shipPreview) {
      const y = this.rt.store.get().shipyard;
      if (y?.preview) this.rt.store.set({ shipyard: { ...y, preview: null } });
      return;
    }
    this.shipPreview = null;
    this.build.ship.apply(this.rt.session.live.ship);
    const y = this.rt.store.get().shipyard;
    if (y) this.rt.store.set({ shipyard: { ...y, preview: null } });
  }

  /** Pay for the previewed choice and make it so. Owned one-time upgrades are never charged again. */
  confirm(request: string) {
    const y = this.rt.store.get().shipyard;
    if (!y?.preview) return;
    const choice = y.preview;
    const session = this.rt.session;
    const { price, owned: has } = choicePrice(session.live.ship, choice);
    if (has && price === 0) {
      // Selecting a sail or finish already bought: no charge, just fit it.
      session.change(p => {
        p.ship = withChoice(p.ship, choice);
      });
      this.shipPreview = null;
      this.build.ship.apply(session.live.ship);
      this.rt.store.set({ shipyard: { ...y, preview: null, message: { ok: true, text: "Fitted. No charge for what you already own.", at: Date.now() } } });
      return;
    }
    if (has) {
      this.rt.store.set({ shipyard: { ...y, message: { ok: false, text: "Already fitted to your ship.", at: Date.now() } } });
      return;
    }
    const subject = choice.kind === "repair" ? "repair" : `${choice.kind}:${choice.id}`;
    const result = session.change(p => {
      const r = pay(p.economy, choice.kind === "repair" ? "repair" : "upgrade", subject, price, request);
      if (r.ok) p.ship = withChoice(p.ship, choice);
      return r;
    }, { save: "now" });
    this.shipPreview = null;
    this.build.ship.apply(session.live.ship);
    if (result.ok) {
      this.setFlag("ship:upgraded");
      this.rt.audio?.cue("complete", 0.5);
      if (this.servedBy) this.people.gesture(this.servedBy, "yes");
      this.rt.store.set({ shipyard: { ...y, preview: null, message: { ok: true, text: choice.kind === "repair" ? `Repaired for ${price} dr.` : `Done, for ${price} dr. You can see it on her now.`, at: Date.now() } } });
    } else {
      this.rt.store.set({ shipyard: { ...y, preview: null, message: { ok: false, text: result.message, at: Date.now() } } });
    }
  }

  rename(raw: string) {
    const y = this.rt.store.get().shipyard;
    const name = cleanShipName(raw);
    if (!y) return;
    if (!name) {
      this.rt.store.set({ shipyard: { ...y, message: { ok: false, text: "A name of 2 to 24 letters, please (spaces, apostrophes and hyphens are fine).", at: Date.now() } } });
      return;
    }
    this.rt.session.change(p => {
      p.ship.name = name;
    }, { save: "now" });
    this.build.ship.apply(this.rt.session.live.ship);
    this.setFlag("ship:named");
    this.rt.store.set({ shipyard: { ...y, message: { ok: true, text: `She is ${name} now. The name is painted on her stern.`, at: Date.now() } } });
  }

  repairQuote() {
    return repairCost(this.rt.session.live.ship);
  }

  // ------------------------------------------------------------------ the ship's interactables

  use(def: InteractableDef, first: boolean) {
    void first;
    if (def.id === "ship.cargo") {
      this.setFlag("ship:inspected");
      this.setFlag("ship:boarded");
      this.rt.openPanel("inventory");
      this.rt.store.toast("notice", "The hold", "Your stored supplies travel with the ship.");
      return true;
    }
    if (def.id === "ship.helm") {
      this.setFlag("ship:inspected");
      this.setFlag("ship:boarded");
      return false;
    }
    return false;
  }

  // ------------------------------------------------------------------ training

  private startChallenge(id: Challenge["id"]) {
    const best = id === "sprint" ? this.bestSprint() : null;
    this.challenge = { id, t: 0, gate: 0, best, armed: true };
    const c = CHALLENGES[id];
    this.rt.store.set({ challenge: { id, title: c.title, text: c.text, seconds: id === "sprint" ? 0 : null, best, done: false } });
    this.rt.audio?.cue("open", 0.5);
  }

  private bestSprint() {
    const f = this.rt.session.flags.list().find(x => x.startsWith("best:sprint:"));
    return f ? Number(f.slice(12)) / 10 : null;
  }

  private finishChallenge(ok: boolean, text: string) {
    const ch = this.challenge;
    if (!ch) return;
    this.challenge = null;
    const c = CHALLENGES[ch.id];
    if (ok) {
      this.setFlag(`training:${ch.id}`);
      if (["marker", "hurdle", "sprint"].every(x => this.rt.session.flags.has(`training:${x}`))) this.setFlag("training:all");
      this.rt.audio?.cue("discovery", 0.8);
      this.rt.store.toast("objective", `${c.title}: done`, text);
    } else this.rt.store.toast("notice", `${c.title}: not this time`, text);
    this.rt.store.set({ challenge: ok ? { id: ch.id, title: c.title, text, seconds: ch.id === "sprint" ? Math.round(ch.t * 10) / 10 : null, best: this.bestSprint(), done: true } : null });
    if (ok) window.setTimeout(() => {
      if (this.rt.store.get().challenge?.done) this.rt.store.set({ challenge: null });
    }, 4000);
  }

  private updateChallenge(dt: number) {
    const ch = this.challenge;
    if (!ch) return;
    const f = this.rt.feet;
    const t = this.build.training;
    ch.t += dt;
    // Leaving the grounds abandons it.
    if (Math.abs(f.x - 53) > 24 || Math.abs(f.z + 33) > 18) return this.finishChallenge(false, "You left the training grounds.");
    if (ch.id === "marker") {
      if (Math.abs(f.x - t.marker.x) < 1.9 && Math.abs(f.z - t.marker.z) < 1.9 && f.y > t.marker.y - 0.25) this.finishChallenge(true, "Up and steady. Leon nods.");
    } else if (ch.id === "hurdle") {
      const z = t.hurdle.a.z;
      const crossed = (this.lastZ - z) * (f.z - z) < 0;
      const between = f.x > t.hurdle.a.x + 0.1 && f.x < t.hurdle.b.x - 0.1;
      if (crossed && between) {
        const over = Math.min(f.y, this.lastFeetY) > t.hurdle.a.y + t.hurdle.height - 0.12;
        if (over) this.finishChallenge(true, "Clean over the bar.");
        else this.rt.store.toast("notice", "Through the bar", "Jump it (Space), don't walk through it.");
      }
    } else if (ch.id === "sprint") {
      const gate = t.gates[ch.gate];
      if (Math.hypot(f.x - gate.x, f.z - gate.z) < 1.7) {
        ch.gate++;
        this.rt.audio?.cue("pickup", 0.4);
        if (ch.gate >= t.gates.length) {
          const s = Math.round(ch.t * 10) / 10;
          const best = this.bestSprint();
          if (best === null || s < best) {
            const flags = this.rt.session.flags;
            for (const old of flags.list().filter(x => x.startsWith("best:sprint:"))) flags.remove(old);
            this.setFlag(`best:sprint:${Math.round(s * 10)}`);
          }
          return this.finishChallenge(true, `Four gates in ${s.toFixed(1)} s${best !== null && s < best ? ". A new best." : "."}`);
        }
      }
      if (ch.t > SPRINT_LIMIT) return this.finishChallenge(false, "Out of time. Catch your breath and ask Leon again.");
      const view = this.rt.store.get().challenge;
      const shown = Math.floor(ch.t * 10) / 10;
      if (view && view.seconds !== shown) this.rt.store.set({ challenge: { ...view, seconds: shown, text: `Gate ${ch.gate + 1} of ${t.gates.length}: ${ch.gate % 2 ? "red" : "blue"}.` } });
    }
  }
  private lastZ = 0;

  // ------------------------------------------------------------------ every frame

  update(dt: number) {
    this.clock += dt;
    if (!this.soundPlaced) this.placeSounds();
    const rt = this.rt;
    const player = rt.player;
    if (!player) return;
    const eye = rt.cam?.camera.globalPosition ?? rt.feet;
    this.people.update(dt, rt.feet, player.velocity, eye);
    this.updateChallenge(dt);
    this.lastFeetY = rt.feet.y;
    this.lastZ = rt.feet.z;
    // In conversation: keep facing the speaker.
    const talking = this.talk ? this.people.people.get(this.talk.npc) : this.servedBy ? this.people.people.get(this.servedBy) : null;
    if (talking && rt.panelOpen) rt.facing = Math.atan2(talking.pos.x - rt.feet.x, talking.pos.z - rt.feet.z);
  }

  /** The conversation two-shot and the shipyard orbit. */
  camera(dt: number): boolean {
    const rt = this.rt;
    const cam = rt.cam;
    const physics = rt.physics;
    if (!cam || !physics || !rt.panelOpen) return false;
    const panel = rt.store.get().panel;
    const camera = cam.camera;
    let pos: Vector3 | null = null;
    let target: Vector3 | null = null;
    if ((panel === "dialogue" || panel === "shop") && (this.talk || this.servedBy)) {
      const npc = this.people.people.get(this.talk?.npc ?? this.servedBy!);
      if (!npc) return false;
      const a = new Vector3(rt.feet.x, rt.feet.y + 1.55, rt.feet.z);
      const b = new Vector3(npc.pos.x, npc.pos.y + 1.55, npc.pos.z);
      const mid = a.add(b).scale(0.5);
      const dir = b.subtract(a);
      dir.y = 0;
      const len = Math.max(0.5, dir.length());
      dir.scaleInPlace(1 / len);
      const side = new Vector3(dir.z, 0, -dir.x);
      // Over the player's shoulder, to one side, at a distance that frames both; the first that is clear of walls.
      for (const s of [1, -1]) {
        for (const back of [1.9, 1.4, 0.9]) {
          const c = a.subtract(dir.scale(back)).add(side.scale(s * 0.95)).add(new Vector3(0, 0.2, 0));
          if (!physics.raycast(mid, c, GROUP.terrain | GROUP.solid | GROUP.prop) && !physics.raycast(a, c, GROUP.terrain | GROUP.solid | GROUP.prop) && !physics.raycast(b, c, GROUP.terrain | GROUP.solid | GROUP.prop)) {
            pos = c;
            break;
          }
        }
        if (pos) break;
      }
      pos ??= a.subtract(dir.scale(0.6)).add(new Vector3(0, 0.45, 0));
      target = Vector3.Lerp(b, mid, 0.25);
    } else if (panel === "shipyard") {
      const ship = this.build.ship;
      const centre = ship.world(0, ship.deck + 2.2, 0);
      if (!this.orbit.dragging && !rt.reducedMotion) this.orbit.yaw += dt * 0.08;
      const o = this.orbit;
      pos = centre.add(new Vector3(Math.sin(o.yaw) * Math.cos(o.pitch) * o.distance, Math.sin(o.pitch) * o.distance, Math.cos(o.yaw) * Math.cos(o.pitch) * o.distance));
      // Keep above the water and out of the quay wall.
      pos.y = Math.max(pos.y, 2.5);
      const hit = physics.raycast(centre, pos, GROUP.terrain | GROUP.solid);
      if (hit) pos = Vector3.Lerp(centre, hit.hitPointWorld, 0.92);
      target = centre;
    } else return false;
    // Reduced motion cuts; otherwise ease.
    if (!this.camLive || rt.reducedMotion) {
      this.camPos.copyFrom(pos);
      this.camTarget.copyFrom(target);
      this.camLive = true;
    } else {
      const k = 1 - Math.exp(-dt * 5);
      this.camPos.addInPlace(pos.subtract(this.camPos).scaleInPlace(k));
      this.camTarget.addInPlace(target.subtract(this.camTarget).scaleInPlace(k));
    }
    camera.position.copyFrom(this.camPos);
    camera.setTarget(this.camTarget);
    return true;
  }

  stats() {
    const census = this.people.census();
    return { ...census, navPolys: this.navReport.polygons, navMs: this.navReport.ms, spots: this.people.spotCount };
  }

  /** Development and tests: the people and where they are. */
  debugPeople() {
    return [...this.people.people.values()].map(n => ({ id: n.spec.id, state: n.state, x: Math.round(n.pos.x * 10) / 10, y: Math.round(n.pos.y * 10) / 10, z: Math.round(n.pos.z * 10) / 10, speed: Math.round(n.speed * 100) / 100, visible: n.rig.isVisible, stop: n.brain.stop.spot }));
  }

  /** Development: the navigation mesh's triangles, marked reachable or not from a spot. */
  debugReach(from = "doros-mole") {
    const a = this.people.spot(from);
    return a ? this.nav.debugReach(a) : [];
  }

  /** Development: a path between two spots (the acceptance test checks the town is connected). */
  debugPath(from: string, to: string) {
    const a = this.people.spot(from), b = this.people.spot(to);
    if (!a || !b) return null;
    const path = this.nav.path(a, b);
    const end = path[path.length - 1];
    return { corners: path.length, reached: !!end && Math.hypot(end.x - b.x, end.z - b.z) < 0.8 };
  }

  dispose() {
    for (const u of this.undo.splice(0)) u();
    this.people.dispose();
    this.nav.dispose();
    for (const c of this.containers) c.dispose();
    this.containers = [];
  }
}

export const ITHACA_CONTROLLER: ControllerFactory = {
  assets: PEOPLE_ASSETS,
  create: (rt, build, report) => IthacaController.create(rt, build, report),
};
