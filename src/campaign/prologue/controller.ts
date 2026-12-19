// The Prologue on the Forgotten Shore: the CampaignDirector's story played
// out in the world. This is a region controller (the runtime boots it after
// the hero and drives it every frame); it never decides the story itself. It
// reports what happens (a zone reached, a man found, a fight won, a film
// ended) to the director and carries out the director's effects (play this
// film, wake that fight, save, teach a control, show a title).

import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { ControllerCandidate, ControllerFactory, RegionController } from "../../engine/world/core/region-controller.ts";
import type { WorldRuntime } from "../../engine/world/core/world-runtime.ts";
import type { RegionBuild } from "../../world/regions/forgotten-shore/build.ts";
import type { MoveIntent } from "../../engine/world/player/player-controller.ts";
import type { Action } from "../../systems/input/profiles.ts";
import { loadContainer } from "../../engine/world/assets/asset-manager.ts";
import { mergeByMaterial, shareSkeleton } from "../../engine/world/assets/shared-skeleton.ts";
import { GROUP } from "../../engine/world/physics/physics-manager.ts";
import { Navigation, navGeometry } from "../../systems/npc/navigation.ts";
import { readMotionLibrary, type MotionLibrary } from "../../systems/npc/npc-rig.ts";
import { readArcadeLook } from "../../engine/world/settings/world-preferences.ts";
import { WARDEN_OF_THE_SHORE } from "../../systems/combat/boss.ts";
import type { Difficulty } from "../../systems/combat/enemy-brain.ts";
import type { CampaignDirector } from "../director.ts";
import type { CampaignStore, TutorialPrompt } from "../campaign-store.ts";
import type { CampaignEvent, CrewId } from "../events.ts";
import type { DirectorEffect, MusicState, TutorialId } from "../chapters.ts";
import { chapter as chapterById } from "../chapters.ts";
import { objectiveView } from "../objectives.ts";
import { CREW, crewSummary } from "../crew.ts";
import { Actor, Armoury, grip } from "../actors.ts";
import { CampaignAudio } from "../audio.ts";
import { CinematicDirector, type FilmDef } from "../cinematic.ts";
import { CombatFx } from "../fx.ts";
import { Encounter, Foe, HeroCombat, type Shared } from "../combat.ts";
import { PROLOGUE, PROLOGUE_ASSETS } from "./layout.ts";
import { LINES, type LineId } from "./script.ts";
import { clueFilm, departFilm, stormFilm, stormProgress, wakeFilm, wardenFilm } from "./films.ts";
import { StormSet } from "./storm.ts";
import { PrologueSet } from "./set.ts";

export { PROLOGUE_ASSETS };

export type CampaignContext = {
  director: CampaignDirector;
  store: CampaignStore;
  /** Write the checkpoint save (the app knows the slot); false when nothing was written on purpose (a development jump). */
  save: () => Promise<boolean | void>;
  /** The journey was resumed (Continue, Chapter Select): films already seen are not replayed. */
  resumed: boolean;
  difficulty: Difficulty;
  /** Development hooks on window. */
  dev: boolean;
};

const TUTORIALS: Record<TutorialId, Omit<TutorialPrompt, "at" | "id">> = {
  move: { actions: ["up", "left", "down", "right"], text: "Move", mouse: null },
  look: { actions: [], text: "Look around", mouse: "look" },
  jump: { actions: ["jump"], text: "Jump", mouse: null },
  interact: { actions: ["interact"], text: "Interact", mouse: null },
  sprint: { actions: ["sprint"], text: "Hold to sprint", mouse: null },
  attack: { actions: ["attack"], text: "Strike (press again to chain)", mouse: "left" },
  block: { actions: ["block"], text: "Hold to raise your shield", mouse: "right" },
  dodge: { actions: ["dodge"], text: "Dodge roll (with a direction)", mouse: null },
};

const CREW_IDS: CrewId[] = ["polites", "elpenor", "eurylochus"];

/** Show or take away a piece of Kael's own kit that rides a bone of its own (scaled to nothing when away). */
function showGear(hero: { boneNode(name: string): import("@babylonjs/core/Meshes/transformNode").TransformNode | null }, bone: string, on: boolean) {
  hero.boneNode(bone)?.scaling.setAll(on ? 1 : 0.001);
}
/** Where followers walk, relative to the hero (right, back). */
const FORMATION: Record<CrewId, [number, number]> = { polites: [-1.5, -2.4], elpenor: [1.6, -2.6], eurylochus: [0.1, -3.9] };

type Queued = { id: LineId; at: number };

/** The registry names lines in kebab case ("polites-call"); the script's ids are camel case. */
export function lineId(name: string): LineId | null {
  const id = name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  return id in LINES ? (id as LineId) : null;
}

export class PrologueController implements RegionController {
  private rt: WorldRuntime;
  private ctx: CampaignContext;
  private store: CampaignStore;
  private director: CampaignDirector;
  private nav: Navigation;
  private lib: MotionLibrary;
  readonly films: CinematicDirector;
  readonly audio: CampaignAudio;
  private fx: CombatFx;
  readonly hero: HeroCombat;
  private armoury: Armoury;
  private set: PrologueSet;
  private storm: StormSet | null = null;
  readonly crew = new Map<CrewId, Actor>();
  private scouts: Foe[] = [];
  private warden!: Foe;
  private wardenAdd!: Foe;
  readonly ambush: Encounter;
  readonly fight: Encounter;
  private spots = new Map<Foe, { x: number; y: number; z: number; yaw: number }>();
  private heroBlade: import("@babylonjs/core/Meshes/transformNode").TransformNode | null = null;
  private inside = new Set<string>();
  private time = 0;
  private lines: Queued[] = [];
  private speaking: { id: LineId; until: number } | null = null;
  private tutorialQueue: TutorialId[] = [];
  private tutorial: { id: TutorialId; at: number; from: Vector3; yaw: number; jump: number; sprint: number; counts: Record<string, number> } | null = null;
  private tutorialGap = 0;
  /** Effects waiting for a film to end. */
  private pending: DirectorEffect[] = [];
  private defeatedAt = -1;
  private restarting = false;
  private heroOnShip = false;
  private puppetFeet = new Vector3();
  private puppetYaw = 0;
  private departing = false;
  /** E was pressed at the crate: the arms are coming out (no second search). */
  private searching = false;
  private disposed = false;
  private undo: (() => void)[] = [];
  private eye = new Vector3();

  private constructor(rt: WorldRuntime, build: RegionBuild, ctx: CampaignContext, nav: Navigation, lib: MotionLibrary, models: Map<string, AssetContainer>) {
    void build;
    this.rt = rt;
    this.ctx = ctx;
    this.store = ctx.store;
    this.director = ctx.director;
    this.nav = nav;
    this.lib = lib;
    const scene = rt.scene!;
    const still = () => readArcadeLook().still;
    this.audio = new CampaignAudio(() => rt.audio);
    this.fx = new CombatFx(scene, still());
    this.armoury = new Armoury(scene);
    const shared: Shared = { rt, audio: this.audio, store: this.store, fx: this.fx, still };
    this.hero = new HeroCombat(shared, this.director.state.health);
    this.hero.onDefeated = () => this.onHeroDown();
    this.films = new CinematicDirector({
      camera: rt.cam!.camera,
      get reducedMotion() {
        return still();
      },
      followPose: dt => {
        const p = rt.player!;
        rt.cam!.update(dt, rt.feet, p.crouched, p.sprinting, Math.hypot(p.velocity.x, p.velocity.z));
      },
      setFade: v => this.store.set({ fade: Math.round(v * 1000) / 1000 }),
      setLine: l => this.store.set({ subtitle: l ? { speaker: l.speaker, text: l.text, at: Date.now() } : null }),
      setCinematic: (on, skippable) => this.store.set({ cinematic: on, skippable }),
      get shake() {
        return readArcadeLook().shake;
      },
    });
    this.set = new PrologueSet(rt, this.armoury);
    // The crew.
    for (const id of CREW_IDS) {
      const spot = PROLOGUE.crew[id];
      const a = new Actor(scene, nav, rt.physics!, { id, name: CREW[id].name, container: models.get(`character.${id}`)!, unique: true, lib, at: this.at(spot.at), yaw: spot.yaw, speed: 2.2, group: GROUP.prop });
      this.crew.set(id, a);
      for (const m of a.meshes) rt.atmosphere?.addCaster(m);
    }
    // The Lotus scouts and the Warden.
    const scout = (id: string, at: readonly [number, number], yaw: number, seed: number) => {
      const actor = new Actor(scene, nav, rt.physics!, { id, name: "Tidebound scout", container: models.get("character.warden")!, unique: false, lib, at: this.at(at), yaw, speed: 3.6, group: GROUP.prop });
      const blade = this.armoury.make("kopis", id);
      actor.arm(blade, "r", "blade");
      for (const m of actor.meshes) rt.atmosphere?.addCaster(m);
      const foe = new Foe({ actor, name: "Tidebound scout", health: 70, moves: { slash: 3, cut: 2, lunge: 1 }, difficulty: ctx.difficulty, blade, home: { x: at[0], z: at[1] }, seed, poise: 30, steady: 0.8 });
      this.spots.set(foe, { ...this.at(at), yaw });
      return foe;
    };
    this.scouts = PROLOGUE.ambush.map((s, i) => scout(s.id, s.at, s.yaw, 101 + i * 7));
    {
      const w = PROLOGUE.warden;
      const actor = new Actor(scene, nav, rt.physics!, { id: "warden-captain", name: WARDEN_OF_THE_SHORE.name, container: models.get("character.warden-captain")!, unique: true, lib, at: this.at(w.at), yaw: w.yaw, speed: 3.4, group: GROUP.prop });
      const blade = this.armoury.make("warden-blade", "warden");
      actor.arm(blade, "r", "blade");
      actor.arm(this.armoury.make("warden-shield", "warden"), "l", "shield");
      for (const m of actor.meshes) rt.atmosphere?.addCaster(m);
      this.warden = new Foe({ actor, name: WARDEN_OF_THE_SHORE.name, health: WARDEN_OF_THE_SHORE.maxHealth, moves: WARDEN_OF_THE_SHORE.phases[0].moves, difficulty: ctx.difficulty, blade, home: { x: w.at[0], z: w.at[1] }, seed: 911, boss: WARDEN_OF_THE_SHORE, poise: 75, armoured: true, steady: 3 });
      this.spots.set(this.warden, { ...this.at(w.at), yaw: w.yaw });
      const add = PROLOGUE.wardenAdd;
      this.wardenAdd = scout("warden-add", add.at, add.yaw, 333);
      this.wardenAdd.dormant = true;
    }
    this.ambush = new Encounter(shared, this.hero, "grove-ambush", this.scouts, ctx.difficulty, { actor: this.crew.get("elpenor")!, health: 100, max: 100, name: CREW.elpenor.name });
    this.ambush.onWon = () => this.emit({ type: "encounter.won", encounter: "grove-ambush" });
    this.ambush.onWardLost = () => this.emit({ type: "crew.lost", crew: "elpenor" });
    this.ambush.onFoeStrike = () => this.teachOnce("block");
    this.fight = new Encounter(shared, this.hero, "warden-of-the-shore", [this.warden, this.wardenAdd], ctx.difficulty);
    this.fight.onWon = () => {
      this.say("wardenDown");
      this.emit({ type: "encounter.won", encounter: "warden-of-the-shore" });
    };
    this.fight.onFoeStrike = (_f, m) => {
      if (m.unblockable) this.teachOnce("dodge");
      else this.teachOnce("block");
    };
    this.hero.onBlocked = () => {
      if (this.tutorial?.id === "block") this.tutorial.counts.blocks = (this.tutorial.counts.blocks ?? 0) + 1;
    };
    if (ctx.dev) (window as unknown as { __odyssey?: unknown }).__odyssey = this.devHooks();
  }

  static async create(rt: WorldRuntime, build: RegionBuild, ctx: CampaignContext, report: (label: string, done: number, total: number) => void) {
    const scene = rt.scene!;
    const total = PROLOGUE_ASSETS.length + 2;
    let done = 0;
    report("Charting the shore", done, total);
    const parts = (build as RegionBuild & { navParts?: import("../../engine/world/physics/physics-manager.ts").ColliderPart[] }).navParts ?? [];
    const nav = await Navigation.bake(navGeometry(rt.field!, parts, PROLOGUE.nav, 1), 12);
    console.info(`[odyssey] navigation mesh: ${nav.report.polygons} polygons, ${nav.report.source} in ${nav.report.ms} ms`);
    report("Charting the shore", ++done, total);
    const motionBytes = rt.takeAsset("animations.farshore-combat");
    const motion = await loadContainer(motionBytes, scene, "farshore-combat.glb");
    const lib = readMotionLibrary(motion, motionBytes);
    // The hero learns the sword and shield from the same library (this disposes the container).
    rt.hero!.addClips(motion, motionBytes);
    report("Finding the crew", ++done, total);
    const models = new Map<string, AssetContainer>();
    for (const id of PROLOGUE_ASSETS) {
      if (id.startsWith("animations.")) continue;
      const c = await loadContainer(rt.takeAsset(id), scene, `${id}.glb`);
      shareSkeleton(c);
      mergeByMaterial(c);
      models.set(id, c);
      report("Finding the crew", ++done, total);
      rt.alive();
    }
    const controller = new PrologueController(rt, build, ctx, nav, lib, models);
    // The shared scout model stays loaded for the copies; the others went into the scene.
    controller.undo.push(() => models.get("character.warden")?.dispose());
    return controller;
  }

  // ------------------------------------------------------------------ helpers

  private at(xz: readonly [number, number]) {
    const y = this.rt.groundHeight(xz[0], xz[1], 12) ?? this.rt.field!.heightAt(xz[0], xz[1]);
    return { x: xz[0], y, z: xz[1] };
  }

  private get stage() {
    return this.director.state.stage;
  }

  private emit(event: CampaignEvent) {
    if (this.disposed) return;
    const before = this.stage;
    const r = this.director.dispatch(event);
    this.syncHud();
    if (r.advanced || r.effects.length) this.apply(r.effects);
    if (r.advanced && before !== this.stage) this.onStage(this.stage);
  }

  /** The HUD's view of the story. */
  private syncHud() {
    const st = this.director.state;
    const o = this.director.objective;
    const prev = this.store.get().objective;
    const view = o ? objectiveView(o) : null;
    this.store.set({
      chapter: st.chapter,
      stage: st.stage,
      objective: view ? (prev && prev.id === view.id ? prev : { id: view.id, label: view.label, hint: view.hint, at: Date.now() }) : null,
      crew: (() => {
        const s = crewSummary(st.crew);
        return { rescued: s.rescued, total: s.total };
      })(),
      armed: this.hero.armed,
    });
  }

  /** Carry out the director's effects, in order; a film holds the rest until it ends. */
  private apply(effects: readonly DirectorEffect[]) {
    const list = [...effects];
    // A checkpoint's save resumes at the checkpoint's own spot (as a restart does); a save
    // after progress (or on leaving) keeps where the hero stands.
    let checkpointed = false;
    while (list.length) {
      const e = list.shift()!;
      switch (e.kind) {
        case "cinematic":
          if (this.playFilm(e.id)) {
            this.pending.push(...list);
            return;
          }
          break;
        case "encounter":
          if (e.action === "activate") this.startEncounter(e.id);
          break;
        case "checkpoint":
          checkpointed = true;
          this.store.notice("Checkpoint");
          break;
        case "save":
          void this.save(!checkpointed);
          break;
        case "music":
          this.audio.setMusic(e.state);
          break;
        case "tutorial":
          this.teachOnce(e.id);
          break;
        case "call": {
          const id = lineId(e.line);
          if (id) this.call(e.crew, id);
          else console.warn(`[odyssey] no line "${e.line}"`);
          break;
        }
        case "title":
          break;
        case "chapter.complete":
          this.depart();
          break;
        case "restart":
          void this.restart();
          break;
        default:
          break;
      }
    }
  }

  /** Write the journey. `where`: keep the hero's spot (else resume at the checkpoint). */
  async save(where = true) {
    const st = this.director.state;
    const p = this.rt.player;
    const filmStage = this.stage === "storm" || this.stage === "awaken";
    if (!where || filmStage || this.departing || this.restarting) st.position = null;
    else if (p && !this.heroOnShip && !this.films.playing) {
      const safe = p.grounded && p.depth <= 0.05 ? this.rt.feet : p.safe;
      st.position = [safe.x, safe.y, safe.z];
      st.yaw = this.rt.facing;
    }
    st.health = Math.max(1, this.hero.core.health);
    this.store.set({ save: "saving" });
    try {
      // A development jump writes nothing, so it says nothing (no false "Journey saved").
      if ((await this.ctx.save()) === false) return void this.store.set({ save: "idle" });
      this.store.set({ save: "saved" });
      // The mark goes after a moment (with reduced motion too, where it does not fade).
      setTimeout(() => !this.disposed && this.store.get().save === "saved" && this.store.set({ save: "idle" }), 2600);
    } catch (error) {
      console.warn("[odyssey] save failed", error);
      this.store.set({ save: "failed" });
    }
  }

  // ------------------------------------------------------------------ lines and tutorials

  /** A line of dialogue (queued: never two at once). */
  say(id: LineId, delay = 0) {
    this.lines.push({ id, at: this.time + delay });
  }

  private call(crew: CrewId, id: LineId) {
    this.say(id);
    const a = this.crew.get(crew);
    a?.rig.playGesture("call");
    if (a) this.audio.play("sailor-rescue", { level: 0.25, at: a.pos, ref: 10 });
  }

  private teachOnce(id: TutorialId) {
    const flag = `tutorial:${id}`;
    if (this.director.flag(flag) || this.tutorialQueue.includes(id) || this.tutorial?.id === id) return;
    if ((id === "attack" || id === "block" || id === "dodge") && !this.hero.armed) return;
    if (id === "block" && !this.director.flag("tutorial:attack")) return;
    if (id === "dodge" && !this.director.flag("tutorial:block")) return;
    this.tutorialQueue.push(id);
  }

  private updateTutorial(dt: number) {
    const t = this.tutorial;
    const rt = this.rt;
    if (t) {
      const p = rt.player!;
      const c = this.hero.counts;
      let done = false;
      switch (t.id) {
        case "move":
          done = Vector3.Distance(t.from, rt.feet) > 2.5;
          break;
        case "look":
          t.counts.look = (t.counts.look ?? 0) + Math.abs(rt.cam!.yaw - t.yaw);
          t.yaw = rt.cam!.yaw;
          done = t.counts.look > 1.1;
          break;
        case "jump":
          done = p.jumpStamp !== t.jump;
          break;
        case "interact":
          done = this.director.state.stage !== "crate";
          break;
        case "sprint":
          if (p.sprinting) t.counts.sprint = (t.counts.sprint ?? 0) + dt;
          done = (t.counts.sprint ?? 0) > 1.2;
          break;
        case "attack":
          done = c.attacks - (t.counts.base ?? 0) >= 2;
          break;
        case "block":
          done = (t.counts.blocks ?? 0) >= 1;
          break;
        case "dodge":
          done = c.dodges - (t.counts.base ?? 0) >= 1;
          break;
      }
      if (done || this.time - t.at > 25) {
        this.director.setFlag(`tutorial:${t.id}`);
        this.tutorial = null;
        this.tutorialGap = 1.2;
        this.store.set({ tutorial: null });
      }
      return;
    }
    this.tutorialGap -= dt;
    if (this.tutorialGap > 0 || this.films.playing || !this.tutorialQueue.length) return;
    const id = this.tutorialQueue.shift()!;
    if (this.director.flag(`tutorial:${id}`)) return;
    const base = id === "attack" ? this.hero.counts.attacks : id === "dodge" ? this.hero.counts.dodges : 0;
    this.tutorial = { id, at: this.time, from: rt.feet.clone(), yaw: rt.cam!.yaw, jump: rt.player!.jumpStamp, sprint: 0, counts: { base } };
    this.store.set({ tutorial: { id, ...TUTORIALS[id], at: Date.now() } });
  }

  private updateLines() {
    if (this.speaking && this.time >= this.speaking.until) {
      this.speaking = null;
      if (!this.films.playing) this.store.set({ subtitle: null });
      this.audio.duck(false);
    }
    if (this.speaking || this.films.playing) return;
    const i = this.lines.findIndex(l => l.at <= this.time);
    if (i < 0) return;
    const { id } = this.lines.splice(i, 1)[0];
    const l = LINES[id];
    if (!l) return;
    this.speaking = { id, until: this.time + l.seconds };
    this.store.set({ subtitle: { speaker: l.speaker, text: l.text, at: Date.now() } });
    this.audio.duck(true);
  }

  // ------------------------------------------------------------------ films

  private skipNext: string | null = null;

  private playFilm(id: string): boolean {
    if (this.skipNext === id) {
      this.skipNext = null;
      return false;
    }
    let film: FilmDef | null = null;
    const rt = this.rt;
    switch (id) {
      case "against-the-tide":
        this.beginStorm();
        film = stormFilm({
          frame: this.storm!.frame,
          title: (numeral, title, line) => this.store.set({ title: { numeral, title, line, at: Date.now() } }),
          clearTitle: () => this.store.set({ title: null }),
          setLevel: k => this.storm && (this.storm.level = k),
          setProgress: p => this.storm && (this.storm.progress = p),
          bolt: near => this.storm?.bolt(near),
          sound: s => {
            if (s === "thunder-far") this.audio.thunder(0.7);
            else if (s === "wave") this.audio.play("maelstrom-surge", { level: 0.6 });
            else if (s === "creak") this.audio.play("raft-creak", { level: 0.8 });
            else if (s === "sail") this.audio.play("sail-flap", { level: 0.8 });
            else if (s === "impact") {
              this.audio.play("cave-impact", { level: 1 });
              this.audio.play("boulder-rumble", { level: 0.9, rate: 0.7 });
              this.audio.play("raft-creak", { level: 1, rate: 0.6 });
            }
          },
          startHelm: () => {
            this.storm?.startHelm();
            this.store.set({ helm: this.storm!.helmGauge, tutorial: { id: "move", actions: ["left", "right"], text: "Hold the helm: keep the bow into the waves", mouse: null, at: Date.now() } });
          },
          helmVerdict: () => {
            const ok = !!this.storm && this.storm.held >= 7;
            if (ok) this.director.setFlag("storm.held");
            return ok;
          },
          shake: (a, s) => this.films.shake(a, s),
          sayLine: l => this.store.set({ subtitle: { speaker: LINES[l].speaker, text: LINES[l].text, at: Date.now() } }),
          music: s => this.audio.setMusic(s),
        });
        break;
      case "awakening": {
        const w = PROLOGUE.wake;
        rt.placeHero(w.at[0], w.at[1], w.yaw);
        rt.hero!.play("getUp", true);
        const feet = rt.feet;
        film = wakeFilm({ feet: [feet.x, feet.y, feet.z], facing: w.yaw, release: () => rt.hero?.release(), music: s => this.audio.setMusic(s) });
        break;
      }
      case "warden-intro": {
        const w = this.warden.pos;
        const e = this.crew.get("eurylochus")!.pos;
        const f = rt.feet;
        film = wardenFilm({ warden: [w.x, w.y, w.z], wardenYaw: this.warden.actor.yaw, hero: [f.x, f.y, f.z], bound: [e.x, e.y, e.z], music: s => this.audio.setMusic(s), draw: () => this.warden.actor.rig.playGesture("sword_idle") });
        break;
      }
      case "lotus-clue": {
        const e = this.crew.get("eurylochus")!.pos;
        film = clueFilm({ from: [e.x, e.y, e.z], west: [e.x - 120, 6, e.z - 40] });
        break;
      }
      case "departure":
        film = departFilm({ shore: [PROLOGUE.boat.at[0] + 10, (this.rt.groundHeight(PROLOGUE.boat.at[0] + 10, PROLOGUE.boat.at[1] + 6) ?? 1) + 0.2, PROLOGUE.boat.at[1] + 6], music: s => this.audio.setMusic(s) });
        break;
      default:
        return false;
    }
    if (!film) return false;
    rt.input?.setContext("film");
    rt.input?.releaseLock();
    this.store.set({ tutorial: id === "against-the-tide" ? null : this.store.get().tutorial });
    this.audio.duck(true);
    this.films.play(film, skipped => this.filmEnded(id, skipped));
    return true;
  }

  private filmEnded(id: string, skipped: boolean) {
    const rt = this.rt;
    this.skipArmedAt = -99;
    this.store.set({ skipArmed: false });
    this.audio.duck(false);
    if (id === "against-the-tide") {
      this.endStorm();
      this.store.set({ helm: null, title: null, tutorial: null });
      // A skip of the storm skips the awakening too: one key, into play on the beach.
      if (skipped) {
        const w = PROLOGUE.wake;
        rt.placeHero(w.at[0], w.at[1], w.yaw);
        this.skipNext = "awakening";
        this.emit({ type: "cinematic.ended", cinematic: id, skipped: true });
        this.skipNext = null;
        if (this.stage === "awaken") {
          this.films.history.push({ id: "awakening", skipped: true });
          this.placeWorld();
          this.emit({ type: "cinematic.ended", cinematic: "awakening", skipped: true });
        }
        this.toPlay();
        const rest = this.pending.splice(0);
        if (rest.length) this.apply(rest);
        return;
      }
    }
    if (id === "awakening") rt.hero?.release();
    if (id === "departure") {
      this.afterDeparture();
      return;
    }
    this.toPlay();
    this.emit({ type: "cinematic.ended", cinematic: id, skipped });
    const rest = this.pending.splice(0);
    if (rest.length) this.apply(rest);
  }

  /** Back to the player: input on, the camera behind him. */
  private toPlay() {
    const rt = this.rt;
    if (this.departing) return;
    this.store.set({ cinematic: false, skippable: false, skipArmed: false, fade: 0 });
    rt.cam?.snap();
    rt.play();
    rt.input?.requestLock();
  }

  // ------------------------------------------------------------------ the storm

  private beginStorm() {
    const rt = this.rt;
    this.storm = new StormSet(rt, this.audio, readArcadeLook().still ? 1200 : 2200);
    this.heroOnShip = true;
    // The crew aboard.
    for (const id of CREW_IDS) {
      const a = this.crew.get(id)!;
      a.setFixed(true);
      a.rig.setActivity(id === "polites" ? "push" : id === "elpenor" ? "dazed" : "fold_arms");
    }
    rt.hero?.setStance("push", 0, 0.55);
  }

  private endStorm() {
    this.storm?.dispose();
    this.storm = null;
    this.heroOnShip = false;
    this.rt.hero?.setStance(null);
    this.placeWorld();
  }

  // ------------------------------------------------------------------ the world for the story's state

  /** Place the crew, the foes and the set as the story now stands (a resume, a restart, after the storm). */
  private placeWorld() {
    const st = this.director.state;
    const stage = this.stage;
    const status = (id: CrewId) => st.crew.find(c => c.id === id)!.status;
    for (const id of CREW_IDS) {
      const a = this.crew.get(id)!;
      a.setFixed(false);
      a.setVisible(true);
      const s = status(id);
      if (s === "missing") {
        const spot = PROLOGUE.crew[id];
        const p = this.at(spot.at);
        a.teleport(p.x, p.y, p.z, spot.yaw);
        a.faceYaw = spot.yaw;
        a.rig.setActivity(id === "polites" ? "sit" : id === "elpenor" ? (stage === "elpenor" ? "idle" : "shield") : "sit");
      } else {
        // Following: behind the hero.
        const f = FORMATION[id];
        const yaw = this.rt.facing;
        const x = this.rt.feet.x + Math.cos(yaw) * f[0] + Math.sin(yaw) * f[1];
        const z = this.rt.feet.z - Math.sin(yaw) * f[0] + Math.cos(yaw) * f[1];
        const p = this.at([x, z]);
        a.teleport(p.x, p.y, p.z, yaw);
        a.faceYaw = null;
        a.rig.setActivity("idle");
      }
    }
    // Elpenor waits for his captain once the scouts are down.
    if (stage === "elpenor") this.crew.get("elpenor")!.rig.setActivity("idle");
    // The arms.
    const armed = st.items.includes("xiphos");
    this.setArmed(armed);
    this.set.showArms(!armed);
    // The trail and the boat.
    this.set.showPetals(stage === "ruins" || stage === "warden");
    this.set.showBoat(stage === "regroup" || this.departing);
    // The fights.
    const ambushWon = st.encounters.includes("grove-ambush");
    const wardenWon = st.encounters.includes("warden-of-the-shore");
    this.ambush.reset(this.spots);
    this.fight.reset(this.spots);
    // Until a fight wakes, its foes stand where they wait (not yet a target).
    for (const f of [...this.scouts, this.warden, this.wardenAdd]) f.dormant = true;
    this.wardenAdd.actor.setVisible(false);
    this.wardenAdd.actor.setFixed(true);
    if (ambushWon) for (const f of this.scouts) this.lay(f);
    if (wardenWon) {
      this.lay(this.warden);
      this.lay(this.wardenAdd);
    }
    this.store.set({ boss: null, foe: null, ward: null });
  }

  /** A fallen foe stays fallen where it lies (after a resume: out of the way). */
  private lay(f: Foe) {
    f.health = 0;
    f.dormant = true;
    f.actor.setFixed(true);
    f.actor.setVisible(false);
  }

  /**
   * Kael's own buckler (a bone of his model) is on his arm once he has taken
   * his arms from the crate; the sabre is then a prop in his right hand, so the
   * sheathed hilt (its own bone too) stays away for the whole Prologue: before
   * the crate the scabbard is empty, after it the blade is drawn.
   */
  private setArmed(on: boolean) {
    this.hero.armed = on;
    const hero = this.rt.hero!;
    if (on && !this.heroBlade) {
      this.heroBlade = this.armoury.make("sabre", "hero");
      grip(this.heroBlade, n => hero.boneNode(n), "r", "blade");
      for (const m of this.heroBlade.getChildMeshes()) this.rt.atmosphere?.addCaster(m);
    }
    this.heroBlade?.setEnabled(on);
    showGear(hero, "buckler_l", on);
    showGear(hero, "sword_hilt_l", false);
    this.store.set({ armed: on });
  }

  private startEncounter(id: string) {
    if (id === "grove-ambush") {
      this.hero.foes = this.scouts;
      for (const f of this.scouts) {
        f.dormant = false;
        f.actor.setVisible(true);
      }
      this.ambush.start();
      this.say("ambush");
      this.teachOnce("attack");
    } else if (id === "warden-of-the-shore") {
      this.hero.foes = [this.warden, this.wardenAdd];
      this.warden.dormant = false;
      this.warden.actor.setVisible(true);
      this.warden.boss?.start(false);
      this.fight.start();
      this.teachOnce("attack");
    }
  }

  private stageAt = 0;
  private recalled = false;

  private onStage(stage: string | null) {
    if (!stage) return;
    this.stageAt = this.time;
    // Lines and world changes that belong to arriving at a stage.
    switch (stage) {
      case "wreckage":
        this.say("wreckage", 1.5);
        break;
      case "beam":
        this.say("politesFound1");
        this.say("politesFound2", 0.2);
        break;
      case "crate":
        this.say("crate", 0.3);
        break;
      case "footprints":
        this.say("footprints", 0.6);
        break;
      case "elpenor":
        this.say("ambushWon", 0.8);
        this.crew.get("elpenor")!.rig.setActivity("idle");
        this.store.set({ ward: null, foe: null });
        break;
      case "ruins":
        this.set.showPetals(true);
        this.say("petals", 4);
        break;
      case "warden":
        this.say("temple");
        break;
      case "eurylochus":
        this.store.set({ boss: null, foe: null });
        break;
      case "regroup":
        this.set.showPetals(false);
        this.set.showBoat(true);
        break;
    }
  }

  // ------------------------------------------------------------------ defeat and restart

  private onHeroDown() {
    this.defeatedAt = this.time;
    this.store.set({ defeated: true });
    this.audio.setMusic("silence");
    this.audio.play("defeat", { level: 0.5 });
  }

  private async restart() {
    if (this.restarting) return;
    this.restarting = true;
    const rt = this.rt;
    // Fade out, put everything back at the checkpoint, fade in. No long film replays.
    for (let i = 0; i <= 10; i++) {
      this.store.set({ fade: i / 10 });
      await new Promise(r => setTimeout(r, 40));
    }
    const effects = this.director.restartFromCheckpoint();
    const cp = this.director.state.checkpoint ? PROLOGUE.checkpoints[this.director.state.checkpoint.id] : PROLOGUE.checkpoints.beach;
    rt.placeHero(cp.at[0], cp.at[1], cp.yaw);
    this.hero.reset(this.director.state.health);
    rt.player?.restoreStamina();
    this.placeWorld();
    this.store.set({ defeated: false, health: this.hero.core.health, subtitle: null });
    this.lines.length = 0;
    this.speaking = null;
    this.defeatedAt = -1;
    this.syncHud();
    await new Promise(r => setTimeout(r, 250));
    for (let i = 10; i >= 0; i--) {
      this.store.set({ fade: i / 10 });
      await new Promise(r => setTimeout(r, 45));
    }
    this.restarting = false;
    // A moment to breathe before a fight wakes again.
    const wakes = effects.filter(e => e.kind === "encounter");
    this.apply(effects.filter(e => e.kind !== "encounter"));
    if (wakes.length) setTimeout(() => !this.disposed && this.apply(wakes), 1600);
  }

  /** The pause menu's Restart Checkpoint: the same path as a fall (the story's facts as they were there). */
  restartCheckpoint() {
    if (this.restarting || this.films.playing || this.departing || this.heroOnShip) return false;
    this.defeatedAt = -1;
    this.store.set({ defeated: false });
    void this.restart();
    return true;
  }

  // ------------------------------------------------------------------ the departure

  private depart() {
    this.departing = true;
    const st = this.director.state;
    // Aboard: the crew at their benches, the hero at the stern.
    this.set.showBoat(true);
    const seats = this.set.seats;
    CREW_IDS.forEach((id, i) => {
      const a = this.crew.get(id)!;
      a.setFixed(true);
      a.rig.setActivity(i === 0 ? "push" : "sit");
      const s = seats[i + 1];
      a.placeFixed(s.x, s.y, s.z, this.set.boat.root.rotation.y);
    });
    this.heroOnShip = true;
    const s0 = seats[0];
    this.puppetFeet.copyFrom(s0);
    this.puppetYaw = this.set.boat.root.rotation.y;
    this.store.set({ tutorial: null, objective: null, boss: null, foe: null, ward: null });
    void st;
    this.playFilm("departure");
  }

  private afterDeparture() {
    const next = chapterById("chapter-1")!;
    const store = this.store;
    store.set({ cinematic: true, fade: 1, journeyMap: { from: "The Forgotten Shore", to: "Isle of Somnar", progress: 0 } });
    const t0 = performance.now();
    const tick = () => {
      if (this.disposed) return;
      const p = Math.min(1, (performance.now() - t0) / 4200);
      store.set({ journeyMap: { from: "The Forgotten Shore", to: "Isle of Somnar", progress: p } });
      if (p < 1) requestAnimationFrame(tick);
      else
        setTimeout(() => {
          if (this.disposed) return;
          store.set({ journeyMap: null, title: { numeral: next.numeral, title: next.title, line: next.line, at: Date.now() } });
          this.audio.sting("stinger-unlock", 0.7);
          setTimeout(() => {
            if (this.disposed) return;
            store.set({ title: null, chapterEnd: { chapter: "prologue", title: "Against the Tide", next: { numeral: next.numeral, title: next.title, line: next.line }, crew: crewSummary(this.director.state.crew).rescued, seconds: Math.round(this.director.state.playSeconds) } });
          }, 4600);
        }, 600);
    };
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------------ RegionController

  begin() {
    const rt = this.rt;
    const resume = this.ctx.resumed;
    // The player clicked to get here (the menu, the lobby): ask for sound now, so the storm is heard
    // from its first second. If the browser still holds it, it starts on the first key, as before.
    rt.audio?.unlock();
    this.audio.wake();
    this.syncHud();
    this.store.set({ health: this.hero.core.health });
    const stage = this.stage;
    if (!stage) {
      // A finished prologue (Chapter I is not built): the end card.
      this.store.set({ fade: 1, cinematic: true });
      this.departing = true;
      this.afterDeparture();
      return;
    }
    if (stage === "storm" || stage === "awaken") {
      const effects = this.director.enterEffects(resume);
      if (!effects.some(e => e.kind === "cinematic")) {
        // The awakening was seen: wake standing on the beach.
        this.placeWorld();
        this.store.set({ fade: 0 });
        this.toPlay();
      }
      this.apply(effects);
      return;
    }
    // A checkpoint in play: the world as the story stands, then in.
    this.placeWorld();
    this.store.set({ fade: 1 });
    this.toPlay();
    const effects = this.director.enterEffects(true);
    const wakes = effects.filter(e => e.kind === "encounter");
    this.apply(effects.filter(e => e.kind !== "encounter" && e.kind !== "save"));
    let f = 1;
    const fadeIn = () => {
      if (this.disposed) return;
      f = Math.max(0, f - 0.05);
      this.store.set({ fade: f });
      if (f > 0) requestAnimationFrame(fadeIn);
    };
    requestAnimationFrame(fadeIn);
    if (wakes.length) setTimeout(() => !this.disposed && this.apply(wakes), 2200);
    void rt;
  }

  action(a: Action) {
    if (this.films.playing || this.departing) return true;
    return this.hero.press(a);
  }

  steer(intent: MoveIntent, dt: number) {
    if (this.films.playing || this.heroOnShip || this.restarting || this.departing) {
      intent.x = intent.z = intent.magnitude = 0;
      intent.sprint = false;
      intent.speed = 0;
      return;
    }
    this.hero.steer(intent, dt);
  }

  puppet() {
    if (!this.heroOnShip) return null;
    return { feet: this.puppetFeet, yaw: this.puppetYaw };
  }

  /** A film's skip takes two presses (the first shows "again to skip"), so a stray key never throws a scene away. */
  private skipArmedAt = -99;

  filmKey(e: KeyboardEvent) {
    if (e.code === "Escape" || e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") {
      // The helm uses its own keys (A and D); these only skip.
      e.preventDefault();
      if (e.repeat || !this.films.playing || !this.store.get().skippable) return true;
      if (this.time - this.skipArmedAt < 2.5) {
        this.skipArmedAt = -99;
        this.store.set({ skipArmed: false });
        this.films.skip();
      } else {
        this.skipArmedAt = this.time;
        this.store.set({ skipArmed: true });
      }
      return true;
    }
    return this.films.playing;
  }

  camera(dt: number) {
    return this.films.update(dt);
  }

  candidates(): readonly ControllerCandidate[] {
    const out: ControllerCandidate[] = [];
    const stage = this.stage;
    if (this.films.playing || this.departing) return out;
    const person = (id: CrewId, label: string) => {
      const a = this.crew.get(id)!;
      out.push({ id: `crew:${id}`, label, x: a.pos.x, y: a.pos.y + 1.1, z: a.pos.z, radius: 2.6 });
    };
    if (stage === "voice") person("polites", `Help ${CREW.polites.name} up`);
    if (stage === "elpenor") person("elpenor", `Speak with ${CREW.elpenor.name}`);
    if (stage === "eurylochus") person("eurylochus", `Cut ${CREW.eurylochus.name} free`);
    if (stage === "crate" && !this.searching) {
      const c = this.set.crateAt;
      out.push({ id: "prologue.crate", label: "Search the crate", x: c.x, y: c.y, z: c.z, radius: 2.4 });
    }
    if (stage === "regroup") {
      const b = this.set.boatAt;
      const ready = this.crewNear(14) >= 3;
      out.push({ id: "ships-boat", label: "Launch the ship's boat", x: b.x, y: b.y, z: b.z, radius: 4.5, blocked: ready ? undefined : "Your crew must be with you" });
    }
    return out;
  }

  private crewNear(range: number) {
    let n = 0;
    for (const [id, a] of this.crew) {
      const s = this.director.state.crew.find(c => c.id === id)!.status;
      if ((s === "following" || s === "waiting") && Math.hypot(a.pos.x - this.rt.feet.x, a.pos.z - this.rt.feet.z) < range) n++;
    }
    return n;
  }

  interact(id: string) {
    const rt = this.rt;
    if (id === "prologue.crate") {
      if (this.searching) return;
      this.searching = true;
      rt.hero?.play("pickUp");
      this.audio.play("pickup", { level: 0.8 });
      // The arms come out of the crate first, then the search counts: the stage's save then holds them.
      setTimeout(() => {
        this.searching = false;
        if (this.disposed || this.stage !== "crate") return;
        this.set.takeArms();
        this.emit({ type: "item.collected", item: "xiphos" });
        this.emit({ type: "item.collected", item: "aspis" });
        this.setArmed(true);
        this.say("armed");
        this.store.notice("Blade and buckler");
        this.emit({ type: "interacted", id });
      }, 700);
      return;
    }
    if (id === "ships-boat") {
      const n = this.crewNear(14);
      if (n < 3) {
        this.say("boatWait");
        return;
      }
      this.emit({ type: "boarded", vessel: "ships-boat", crew: n });
      return;
    }
    if (id.startsWith("crew:")) {
      const crew = id.slice(5) as CrewId;
      const a = this.crew.get(crew)!;
      a.faceToward(rt.feet.x, rt.feet.z);
      rt.facing = Math.atan2(a.pos.x - rt.feet.x, a.pos.z - rt.feet.z);
      if (crew === "polites") {
        rt.hero?.play("reach");
        a.rig.setActivity("idle");
        this.audio.play("sailor-rescue", { level: 0.6, at: a.pos });
        this.emit({ type: "crew.found", crew });
      } else if (crew === "elpenor") {
        this.say("elpenor1");
        this.say("elpenor2", 0.1);
        this.audio.play("sailor-rescue", { level: 0.6, at: a.pos });
        this.emit({ type: "crew.rescued", crew });
      } else if (crew === "eurylochus") {
        rt.hero?.play("pickUp");
        a.rig.setActivity("idle");
        this.say("eurylochus1");
        this.audio.play("sailor-rescue", { level: 0.6, at: a.pos });
        this.emit({ type: "crew.rescued", crew });
      }
    }
  }

  back() {
    return false;
  }

  closed() {}

  update(dt: number) {
    if (this.disposed) return;
    const rt = this.rt;
    this.time += dt;
    if (!this.films.playing && !this.departing) this.director.state.playSeconds += dt;
    this.eye.copyFrom(rt.cam!.camera.position);
    this.audio.wake();
    this.audio.setListener(this.eye.x, this.eye.y, this.eye.z, rt.cam!.yaw);
    // The storm and its ship.
    if (this.storm) {
      if (this.films.id === "against-the-tide" && !this.films.holding) this.storm.progress = stormProgress(this.films.time);
      this.storm.update(dt);
      if (this.storm.helmOn) {
        if (!this.storm.helmDone) this.store.set({ helm: this.storm.helmGauge });
        else {
          if (this.films.holding) this.films.release();
          if (this.store.get().helm) this.store.set({ helm: null, tutorial: null });
        }
      }
      const p = this.storm.deck(...StormSet.places.helm);
      this.puppetFeet.copyFrom(p);
      this.puppetYaw = this.storm.ship.root.rotation.y;
      for (const id of CREW_IDS) {
        const place = StormSet.places[id];
        const w = this.storm.deck(place[0], place[1], place[2]);
        this.crew.get(id)!.placeFixed(w.x, w.y, w.z, this.puppetYaw + (id === "elpenor" ? 1.2 : 0));
      }
    }
    if (this.departing && this.films.id === "departure") {
      this.set.sail(this.films.time);
      const s0 = this.set.aboard(0, -0.36);
      this.puppetFeet.copyFrom(s0);
      CREW_IDS.forEach((id, i) => {
        const seat = [[-0.7, 0.1], [0.7, -0.05], [0, 0.28]][i];
        const w = this.set.aboard(seat[0], seat[1]);
        this.crew.get(id)!.placeFixed(w.x, w.y, w.z, this.set.boat.root.rotation.y);
      });
    }
    // Combat.
    this.hero.frame(dt);
    this.ambush.update(dt);
    this.fight.update(dt);
    this.updateBoss(dt);
    if (this.defeatedAt >= 0 && this.time - this.defeatedAt > 2.8 && !this.restarting) {
      this.defeatedAt = -1;
      this.emit({ type: "player.defeated" });
    }
    // The crew, then the crowd steps (everyone who walks: crew and foes; the player is an obstacle in it).
    this.updateCrew(dt);
    this.nav.update(dt, rt.feet, rt.player!.velocity);
    for (const a of this.crew.values()) a.update(dt, this.eye);
    for (const f of [...this.scouts, this.warden, this.wardenAdd]) {
      // A foe waiting for its fight stands ready (the sword held), facing where it looks.
      if (f.dormant && f.alive) f.actor.rig.setStance("sword_idle", 0.45, 0.65);
      if (!f.actor.fixed || f.dormant) f.actor.update(dt, this.eye);
    }
    // Zones (only in play).
    if (!this.films.playing && !this.heroOnShip && !this.departing) this.updateZones();
    if (this.skipArmedAt > 0 && this.time - this.skipArmedAt >= 2.5) {
      this.skipArmedAt = -99;
      this.store.set({ skipArmed: false });
    }
    // Polites calls again if the captain has not turned to him.
    if (this.stage === "voice" && !this.recalled && this.time - this.stageAt > 9) {
      this.recalled = true;
      this.call("polites", "politesCall2");
    }
    this.updateTutorial(dt);
    this.updateLines();
    this.store.set({ health: this.hero.core.health });
  }

  private updateBoss(dt: number) {
    const w = this.warden;
    const boss = w.boss;
    if (!boss || !this.fight.active) return;
    const arena = WARDEN_OF_THE_SHORE.arena;
    for (const e of boss.update(dt, { inArena: Math.hypot(this.rt.feet.x - arena.x, this.rt.feet.z - arena.z) < arena.radius })) void e;
    for (const e of boss.take()) {
      if (e.type === "phase" && e.index > 0) {
        w.setPhase(e.phase.moves, e.phase.telegraph, e.phase.speed);
        this.say("wardenPhase");
        this.audio.play("magic-pulse", { level: 0.7, at: w.pos });
        if (e.phase.adds > 0) {
          const add = this.wardenAdd;
          const spot = this.spots.get(add)!;
          add.reset(spot.x, spot.y, spot.z, spot.yaw);
          add.dormant = false;
          for (let i = 1; i <= 4; i++) this.audio.play(`whisper-lotus-${i}` as "whisper-lotus-1", { level: 0.35, at: spot, ref: 12 });
        }
      } else if (e.type === "vulnerable") this.store.notice("The Warden is winded: strike now");
    }
    this.store.set({ boss: w.alive ? { name: WARDEN_OF_THE_SHORE.name, title: WARDEN_OF_THE_SHORE.title, health: Math.max(0, w.health), max: w.maxHealth, phase: boss.phaseIndex + 1, vulnerable: boss.vulnerableFor > 0 } : null });
  }

  private updateCrew(dt: number) {
    void dt;
    const rt = this.rt;
    if (this.heroOnShip || this.departing) return;
    const fighting = this.ambush.active || this.fight.active;
    const sprinting = rt.player!.sprinting;
    for (const id of CREW_IDS) {
      const a = this.crew.get(id)!;
      const s = this.director.state.crew.find(c => c.id === id)!.status;
      if (s !== "following" && s !== "waiting") continue;
      if (fighting) {
        // Hold back and watch the fight.
        a.stop();
        a.faceToward(rt.feet.x, rt.feet.z);
        continue;
      }
      const f = FORMATION[id];
      const yaw = rt.facing;
      // His place behind the hero, on walkable ground (the hero may stand where no one can path: the wet sand by the boat).
      const slot = { x: rt.feet.x + Math.cos(yaw) * f[0] + Math.sin(yaw) * f[1], y: rt.feet.y, z: rt.feet.z - Math.sin(yaw) * f[0] + Math.cos(yaw) * f[1] };
      const on = this.nav.snap(slot, 6) ?? slot;
      const tx = on.x;
      const tz = on.z;
      const d = Math.hypot(tx - a.pos.x, tz - a.pos.z);
      const far = Math.hypot(rt.feet.x - a.pos.x, rt.feet.z - a.pos.z);
      if (d > 2.6 || (a.goal && d > 0.9)) {
        const speed = far > 22 ? 6.2 : sprinting ? 5.6 : far > 7 ? 4.4 : 2.4;
        a.walkTo(tx, on.y, tz, speed);
        a.faceYaw = null;
      } else if (a.goal) {
        a.stop();
        a.faceYaw = rt.facing;
      }
      // Stuck behind something for long, out of the camera's sight: catch up the honest way (a path from where he is).
      if (a.stuck > 4 && far > 12) {
        a.stuck = 0;
        a.stop();
      }
    }
  }

  private updateZones() {
    const f = this.rt.feet;
    for (const [id, z] of Object.entries(PROLOGUE.zones)) {
      const inside = Math.hypot(f.x - z.at[0], f.z - z.at[1]) < z.r;
      if (inside && !this.inside.has(id)) {
        this.inside.add(id);
        this.emit({ type: "zone.entered", zone: id });
      } else if (!inside) this.inside.delete(id);
    }
    // Tutorials that wait for a place.
    const stage = this.stage;
    if (stage === "beam" && Math.hypot(f.x - PROLOGUE.beam.centre[0], f.z - PROLOGUE.beam.centre[1]) < 8) this.teachOnce("jump");
    if (stage === "crate" && Math.hypot(f.x - PROLOGUE.crate.at[0], f.z - PROLOGUE.crate.at[1]) < 5) this.teachOnce("interact");
  }

  stats() {
    return { stage: this.stage ?? "none", film: this.films.id ?? "none", combat: this.hero.core.state, health: this.hero.core.health };
  }

  private devHooks() {
    return {
      controller: this,
      director: this.director,
      store: this.store,
      emit: (e: CampaignEvent) => this.emit(e),
      skipFilm: () => this.films.skip(),
      teleport: (x: number, z: number, yaw = this.rt.facing) => this.rt.placeHero(x, z, yaw),
      zone: (id: string) => {
        const z = PROLOGUE.zones[id];
        if (z) this.rt.placeHero(z.at[0], z.at[1], this.rt.facing);
      },
      killAll: () => {
        for (const f of [...this.scouts, this.warden, this.wardenAdd]) if (!f.dormant && f.alive) f.takeHit(9999, true, this.time);
      },
      hurtHero: (damage: number) => this.hero.receive({ damage }, { x: this.rt.feet.x, y: this.rt.feet.y, z: this.rt.feet.z + 1 }, null),
      counts: () => ({ ...this.hero.counts, state: this.hero.core.state, health: this.hero.core.health }),
      helm: () => this.storm?.helmGauge ?? null,
      music: () => this.audio.stats,
      films: () => this.films.history.slice(),
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.films.dispose();
    this.storm?.dispose();
    this.storm = null;
    for (const a of this.crew.values()) a.dispose();
    for (const f of [...this.scouts, this.warden, this.wardenAdd]) f.dispose();
    this.heroBlade?.dispose();
    // The hero outlives the Prologue's controller in the runtime: give him his full kit back.
    const hero = this.rt.hero;
    if (hero && !hero.disposed) {
      showGear(hero, "buckler_l", true);
      showGear(hero, "sword_hilt_l", true);
    }
    this.set.dispose();
    this.armoury.dispose();
    this.fx.dispose();
    this.audio.dispose();
    this.nav.dispose();
    for (const u of this.undo) u();
    if (this.ctx.dev) delete (window as unknown as { __odyssey?: unknown }).__odyssey;
    void this.lib;
  }
}

export function prologueFactory(ctx: CampaignContext): ControllerFactory {
  return {
    assets: PROLOGUE_ASSETS,
    create: (rt, build, report) => PrologueController.create(rt, build, ctx, report),
  };
}

export type MusicCue = MusicState;
