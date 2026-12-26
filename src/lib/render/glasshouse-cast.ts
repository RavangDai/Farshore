// Everyone in the Glass Conservatory: Kael, Vessaline and her lamp, the crew
// she turned to glass, the other figures who only look like people, and each
// crewmate as he is once the glass has broken. Drawn from the round's state
// (encounters/glasshouse.ts); nothing here reads back into it.

import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { GLASSHOUSE_HERO, LOTUS_CREW, VESSALINE } from "../../engine/animation/profiles.ts";
import { VESSALINE_URL, characterUrl, loadGltf, loadMotionLibrary, type MotionLibrary } from "../../engine/animation/three/character-library.ts";
import { CharacterRig } from "../../engine/animation/three/character-rig.ts";
import { dressCast, loadWardrobe } from "../../engine/animation/three/cast-dress.ts";
import { CREW_SPOTS, DOOR, FERNS, FIGURES_OF_GLASS, RULES, route, type GlasshouseState, type Spot } from "../encounters/glasshouse.ts";
import { dice } from "./glasshouse-parts.ts";

/** The colour of everything worth reaching: wakeroot, and the life still inside the crew's glass. */
export const MINT = new THREE.Color(0x7dffd2);
/** What her lamp says: nothing, something, you. */
export const LAMP = { calm: new THREE.Color(0xa070ff), wary: new THREE.Color(0xffa62e), hunt: new THREE.Color(0xff2814) };

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (t: number) => t * t * (3 - 2 * t);

/** A body drawn between the engine's steps (32 ms apart), so it moves at the screen's own rate. */
export class Glide {
  x = 0;
  z = 0;
  /** Metres a second, as drawn. */
  speed = 0;
  private from = { x: 0, z: 0 };
  private to = { x: NaN, z: NaN };
  private since = 0;
  private span = 0.034;
  jumped = false;

  step(p: Spot, dt: number) {
    this.jumped = false;
    this.since += dt;
    if (p.x !== this.to.x || p.z !== this.to.z) {
      const far = !(Math.hypot(p.x - this.to.x, p.z - this.to.z) < 1.4);
      if (far) { this.x = p.x; this.z = p.z; this.jumped = true; }
      this.span += (Math.min(0.06, Math.max(0.012, this.since)) - this.span) * 0.2;
      this.from = { x: this.x, z: this.z };
      this.to = { x: p.x, z: p.z };
      this.since = 0;
    }
    const k = Math.min(1.15, (this.since + dt) / this.span), x = this.from.x + (this.to.x - this.from.x) * k, z = this.from.z + (this.to.z - this.from.z) * k;
    const v = dt > 0 && !this.jumped ? Math.hypot(x - this.x, z - this.z) / dt : 0;
    this.speed += (v - this.speed) * Math.min(1, dt * 12);
    if (this.jumped) this.speed = 0;
    this.x = x;
    this.z = z;
  }
}

type Figure = { group: THREE.Group; uniforms: { uTurn: { value: number }; uInner: { value: THREE.Color }; uCrack: { value: number }; uFlash: { value: number } }; face: number; want: number };
type Freed = { rig: CharacterRig; path: Spot[]; x: number; z: number; face: number; gone: boolean };

export type CastFrame = {
  dt: number;
  still: boolean;
  /** Seconds, for anything that breathes. */
  t: number;
  eye: THREE.Vector3;
  quality: "cinematic" | "balanced" | "lite";
  /** Lightning, 0-1. */
  flash: number;
};

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export class GlasshouseCast {
  ready = false;
  failed: unknown = null;
  readonly group = new THREE.Group();
  /** Where Kael is drawn, and Vessaline: the camera and the lights follow these. */
  readonly hero = new Glide();
  readonly her = new Glide();
  heroFace = Math.PI;
  herFace = 0;
  /** Her lamp: where it hangs, the way it shines and its colour. */
  readonly lamp = { at: new THREE.Vector3(), way: new THREE.Vector3(0, -0.2, 1), colour: LAMP.calm.clone(), power: 1 };
  /** Her face, in the world: what the camera looks at when she has him. */
  readonly herHead = new THREE.Vector3();
  /** Kael's footfalls since the last frame: how hard, 0-1. */
  footfall = 0;
  private kael: CharacterRig | null = null;
  private vessaline: CharacterRig | null = null;
  private lantern = new THREE.Group();
  private lanternGlass = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
  private sprig: THREE.Object3D | null = null;
  private figures: Figure[] = [];
  private freed: (Freed | null)[] = [];
  /** The three as they will be when the glass breaks, made ready beforehand so nothing stutters when it does. */
  private mates: CharacterRig[] = [];
  private faces: { mesh: THREE.Mesh; mouth: number; blink: number; squint: number }[] = [];
  private eyes: THREE.MeshStandardMaterial | null = null;
  private owned: { dispose(): void }[] = [];
  private swing = { x: 0, z: 0, vx: 0, vz: 0 };
  private heroY = 0;
  private interacts = 0;
  private hunts = 0;
  private wasHunting = false;
  private disposed = false;

  constructor(quality: CastFrame["quality"]) {
    Promise.all([loadGltf(characterUrl("odysseus", "lod1")), loadGltf(characterUrl("sailor", "lod1")), loadGltf(VESSALINE_URL), loadMotionLibrary(), loadWardrobe()])
      .then(([kael, sailor, vessaline, library, wardrobe]) => {
        if (this.disposed) return;
        dressCast(vessaline, wardrobe);
        const shadows = quality !== "lite";
        this.kael = new CharacterRig(kael, library, GLASSHOUSE_HERO, { height: 1.8, castShadow: shadows, tintable: true, simulateCoat: shadows, rim: 0.5 });
        this.vessaline = new CharacterRig(vessaline, library, VESSALINE, { height: 1.92, castShadow: shadows, fitLegs: true });
        this.vessaline.input.idleClip = "lantern";
        this.kael.input.idleClip = "crouch_idle";
        this.group.add(this.kael.root, this.vessaline.root);
        this.vessaline.model.traverse(child => {
          const mesh = child as THREE.Mesh, d = mesh.morphTargetDictionary;
          if (d && mesh.morphTargetInfluences) this.faces.push({ mesh, mouth: d.MouthOpen ?? -1, blink: d.Blink ?? -1, squint: d.Squint ?? -1 });
          const m = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (m?.name === "MI_Eyes") this.eyes = m;
          // She stands behind her own lamp: it throws no shadow of her.
          if (mesh.isMesh) {
            const g = mesh.geometry, { start, count } = g.drawRange;
            mesh.onBeforeShadow = (_r, _s, _c, lens) => { if ((lens as THREE.PerspectiveCamera).isPerspectiveCamera) g.setDrawRange(0, 0); };
            mesh.onAfterShadow = () => g.setDrawRange(start, count);
          }
        });
        this.buildLantern();
        this.buildSprig();
        this.buildFigures(sailor, library);
        for (let i = 0; i < 3; i++) {
          const mate = new CharacterRig(sailor, library, LOTUS_CREW, { height: 1.76, castShadow: shadows, tintable: true });
          mate.input.idleClip = "dazed";
          mate.root.visible = false;
          this.group.add(mate.root);
          this.mates.push(mate);
        }
        this.ready = true;
      })
      .catch(error => {
        this.failed = error;
        console.warn("The glasshouse's cast could not be loaded.", error);
      });
  }

  private keep<T extends { dispose(): void }>(thing: T) { this.owned.push(thing); return thing; }

  private buildLantern() {
    const iron = this.keep(new THREE.MeshStandardMaterial({ color: 0x4a3a2a, metalness: 0.9, roughness: 0.42 }));
    const add = (g: THREE.BufferGeometry, y: number, m: THREE.Material = iron) => { const mesh = new THREE.Mesh(this.keep(g), m); mesh.position.y = y; this.lantern.add(mesh); return mesh; };
    add(new THREE.CylinderGeometry(0.018, 0.075, 0.05, 6), -0.1);
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.018, 6), -0.33);
    add(new THREE.CylinderGeometry(0.052, 0.052, 0.19, 6), -0.225, this.lanternGlass);
    for (let i = 0; i < 6; i++) { const bar = add(new THREE.BoxGeometry(0.008, 0.21, 0.008), -0.225), a = (i / 6) * Math.PI * 2; bar.position.x = Math.sin(a) * 0.066; bar.position.z = Math.cos(a) * 0.066; }
    const ring = add(new THREE.TorusGeometry(0.036, 0.006, 6, 16), -0.036);
    ring.rotation.y = 0.6;
    this.owned.push(this.lanternGlass);
    this.group.add(this.lantern);
  }

  /** The sprig he carries, in his left hand. */
  private buildSprig() {
    const sprig = new THREE.Mesh(this.keep(wakeroot()), this.keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    sprig.scale.setScalar(0.7);
    this.sprig = sprig;
    this.group.add(sprig);
  }

  /**
   * People of glass. Each pose is a sailor stopped in the middle of a movement
   * and set, body and shirt together, as one still surface; `turning` says how
   * much of each point goes with the head, which is all that ever moves.
   */
  private buildFigures(sailor: GLTF, library: MotionLibrary) {
    const poses: [string, number][] = [["flinch", 0.22], ["interact", 0.42], ["dazed", 0.5], ["stumble", 0.2], ["cast_idle", 0.3], ["pick_up", 0.3]];
    const baked = poses.map(([clip, at]) => bake(sailor, library, clip, at));
    baked.forEach(b => this.owned.push(b.geometry));
    const plinth = this.keep(new THREE.CylinderGeometry(0.42, 0.47, 0.12, 20)), stone = this.keep(new THREE.MeshStandardMaterial({ color: 0x5c5a56, roughness: 0.8 })), r = dice(11);
    FIGURES_OF_GLASS.forEach((p, i) => {
      const pose = baked[i % baked.length], group = new THREE.Group(), uniforms = { uTurn: { value: 0 }, uInner: { value: new THREE.Color(0, 0, 0) }, uCrack: { value: 0 }, uFlash: { value: 0 } };
      const glass = this.keep(glassSkin(uniforms, pose.neck)), veil = this.keep(glassSkin(uniforms, pose.neck, true));
      const depth = new THREE.Mesh(pose.geometry, veil), body = new THREE.Mesh(pose.geometry, glass), base = new THREE.Mesh(plinth, stone);
      depth.renderOrder = 1;
      body.renderOrder = 2;
      body.castShadow = false;
      base.position.y = 0.02;
      base.receiveShadow = true;
      group.add(base, depth, body);
      depth.position.y = body.position.y = 0.08;
      // They were looking at something when it happened: mostly the way he will come from.
      const face = Math.atan2(-p.x * 0.3, 1) + (r() - 0.5) * 1.6;
      group.position.set(p.x, 0, p.z);
      group.rotation.y = face;
      this.group.add(group);
      this.figures.push({ group, uniforms, face, want: 0 });
    });
  }

  update(s: GlasshouseState, f: CastFrame) {
    if (!this.ready || !this.kael || !this.vessaline) return;
    this.moveHero(s, f);
    this.moveHer(s, f);
    this.moveFigures(s, f);
    this.moveFreed(s, f);
  }

  private moveHero(s: GlasshouseState, f: CastFrame) {
    const rig = this.kael!, g = this.hero;
    g.step(s.hero, f.dt);
    this.heroFace = g.jumped ? s.hero.face : this.heroFace + turn(s.hero.face - this.heroFace) * Math.min(1, f.dt * 11);
    rig.root.position.set(g.x, this.heroY, g.z);
    rig.root.rotation.y = this.heroFace;
    const input = rig.input;
    input.dt = f.dt;
    input.speed = g.speed / rig.unit;
    input.terminal = "none";
    if (s.work && !this.interacts) { input.interactStamp++; this.interacts = 1; }
    if (!s.work) this.interacts = 0;
    rig.root.visible = s.hidden < 0 && s.phase !== "caught";
    rig.update();
    this.footfall = rig.footfalls ? rig.footfallIntensity * (s.hero.running ? 1 : 0.3) : 0;
    rig.setNeutralFill(_fill.setRGB(0.4 + f.flash, 0.45 + f.flash, 0.52 + f.flash), 0.3, 0.7);
    if (this.sprig) {
      this.sprig.visible = s.carrying && rig.root.visible;
      rig.bones.handL.getWorldPosition(this.sprig.position);
      this.sprig.rotation.y = this.heroFace;
    }
  }

  private moveHer(s: GlasshouseState, f: CastFrame) {
    const rig = this.vessaline!, g = this.her, h = s.her, hunting = h.mode === "hunt", input = rig.input;
    g.step(h, f.dt);
    this.herFace = g.jumped ? h.face : this.herFace + turn(h.face - this.herFace) * Math.min(1, f.dt * 12);
    let x = g.x, z = g.z, face = this.herFace, lean = 0, reach = 0, mouth = 0, pitch = 0.12;
    if (hunting && !this.wasHunting) { input.hitStamp = ++this.hunts; input.hitKind = "alert"; }
    this.wasHunting = hunting;
    if (hunting) { reach = clamp01((4.5 - Math.hypot(g.x - this.hero.x, g.z - this.hero.z)) / 3); mouth = 0.25; }
    const inFern = s.hidden >= 0 && h.mode === "lean" && h.fern === s.hidden;
    if (inFern) {
      // Down among the leaves, a hand's breadth away.
      const p = FERNS[s.hidden], d = Math.hypot(g.x - p.x, g.z - p.z) || 1, k = ease(clamp01((RULES.leanMs - h.wait) / 700)) * ease(clamp01(h.wait / 500)), near = d + (1.12 - d) * k;
      x = p.x + ((g.x - p.x) / d) * near;
      z = p.z + ((g.z - p.z) / d) * near;
      face = Math.atan2(p.x - x, p.z - z);
      lean = 0.44 * k;
      pitch = -0.25 * k;
    }
    if (s.phase === "caught") {
      // Hers is the only face in the picture.
      const way = Math.atan2(g.x - this.hero.x, g.z - this.hero.z), k = ease(clamp01(s.timer / 170));
      const d = 1.6 - 0.7 * k;
      x = this.hero.x + Math.sin(way) * d;
      z = this.hero.z + Math.cos(way) * d;
      face = way + Math.PI;
      reach = f.still ? 0 : 1;
      lean = f.still ? 0.05 : 0.16;
      mouth = f.still ? 0 : k * clamp01((1500 - s.timer) / 500);
      pitch = -0.05;
    }
    rig.root.position.set(x, 0, z);
    rig.root.rotation.set(0, face, 0);
    rig.root.rotateX(lean);
    input.dt = f.dt;
    input.speed = s.phase === "caught" ? 0 : g.speed / rig.unit;
    input.urgency = hunting ? 1 : 0;
    input.scan = h.mode === "look" || h.mode === "search" ? 1 : 0;
    rig.update();
    const fwd = _a.set(Math.sin(face), 0, Math.cos(face)), right = _b.set(-Math.cos(face), 0, Math.sin(face));
    // The lamp arm, always ahead of her; the other comes up when she is close enough to take hold.
    rig.hold("R", _c.copy(fwd).multiplyScalar(0.62).addScaledVector(_up, -0.62).addScaledVector(right, 0.32).normalize().clone(), fwd.clone().addScaledVector(_up, 0.34 + lean).normalize(), s.phase === "caught" ? 0.5 : 0.95);
    if (reach > 0.02) rig.hold("L", fwd.clone().addScaledVector(_up, -0.12).addScaledVector(right, -0.2).normalize(), fwd.clone().addScaledVector(_up, 0.2).normalize(), reach * 0.95);
    if (pitch) rig.look(0, pitch);
    rig.root.updateMatrixWorld(true);
    rig.bones.head.getWorldPosition(this.herHead);
    if (s.phase === "caught" || inFern) {
      // Whatever the pose has done with it, her face comes to rest at arm's length or less from his.
      const k = s.phase === "caught" ? ease(clamp01(s.timer / 170)) : ease(clamp01((RULES.leanMs - h.wait) / 700)) * ease(clamp01(h.wait / 500));
      const hx = s.phase === "caught" ? this.hero.x : FERNS[s.hidden].x, hz = s.phase === "caught" ? this.hero.z : FERNS[s.hidden].z, near = s.phase === "caught" ? (f.still ? 0.85 : 0.52 + 0.025 * Math.sin(s.timer / 90)) : 0.62;
      rig.root.position.x += (hx - fwd.x * near - this.herHead.x) * k;
      rig.root.position.z += (hz - fwd.z * near - this.herHead.z) * k;
      rig.root.position.y += ((s.phase === "caught" ? 1.6 : 1.42) - this.herHead.y) * k;
      rig.root.updateMatrixWorld(true);
      rig.bones.head.getWorldPosition(this.herHead);
    }
    this.herHead.y += 0.08;
    const blink = f.still ? 0 : Math.max(0, 1 - Math.abs(((f.t * 0.23) % 1) - 0.5) * 60);
    for (const face of this.faces) {
      const set = (i: number, v: number) => { if (i >= 0) face.mesh.morphTargetInfluences![i] = v; };
      set(face.mouth, mouth);
      set(face.blink, inFern || s.phase === "caught" ? 0 : blink);
      set(face.squint, hunting && s.phase !== "caught" ? 0.7 : 0.15);
    }
    if (this.eyes) { this.eyes.emissive.setRGB(0.5, 0.75, 1); this.eyes.emissiveIntensity = hunting || inFern || s.phase === "caught" ? 0.5 : 0.12; }

    // The lamp hangs from her hand and lags behind it.
    rig.bones.handR.getWorldPosition(_c);
    const w = this.swing, dt = Math.min(0.03, f.dt), ax = this.lantern.position.x - _c.x, az = this.lantern.position.z - _c.z;
    if (f.dt > 0 && Math.hypot(ax, az) < 0.6) {
      w.vx += (-w.x * 46 - w.vx * 3 + ax * 260) * dt;
      w.vz += (-w.z * 46 - w.vz * 3 + az * 260) * dt;
      w.x = Math.max(-0.5, Math.min(0.5, w.x + w.vx * dt));
      w.z = Math.max(-0.5, Math.min(0.5, w.z + w.vz * dt));
    }
    this.lantern.position.copy(_c);
    this.lantern.rotation.set(-w.z, face, w.x, "YXZ");
    this.lantern.updateMatrixWorld();
    const want = hunting || s.phase === "caught" ? LAMP.hunt : h.mode === "rounds" ? LAMP.calm : LAMP.wary;
    // As she grows sure of him it warms before it turns.
    _fill.copy(want);
    if (h.mode === "rounds" && h.notice > 0.05) _fill.lerp(LAMP.wary, Math.min(1, h.notice * 1.6));
    this.lamp.colour.lerp(_fill, Math.min(1, f.dt * 7));
    this.lamp.power = (hunting && !f.still ? 1.25 + 0.2 * Math.sin(f.t * 31) : 1) * (f.still ? 1 : 0.95 + 0.05 * Math.sin(f.t * 9.1) * Math.sin(f.t * 5.3));
    this.lanternGlass.color.copy(this.lamp.colour).multiplyScalar(3.4 * this.lamp.power).addScalar(0.35);
    this.lamp.at.set(0, -0.22, 0).applyMatrix4(this.lantern.matrixWorld);
    this.lamp.way.copy(fwd.set(Math.sin(face), 0, Math.cos(face))).addScaledVector(_up, -0.13).normalize();

    // Lightning, and she is at the glass beside him with both hands on it. Her lamp never left where it was.
    const at = s.scare?.kind === "window" && s.phase === "play" ? s.elapsed - s.scare.at : 9999;
    if (at < (f.still ? 500 : 780)) {
      const wx = s.scare!.x, wz = s.scare!.z, way = Math.atan2(this.hero.x - wx, this.hero.z - wz);
      rig.root.position.set(wx, 0, wz);
      rig.root.rotation.set(0, way, 0);
      rig.root.updateMatrixWorld(true);
      fwd.set(Math.sin(way), 0, Math.cos(way));
      right.set(-Math.cos(way), 0, Math.sin(way));
      rig.hold("R", fwd.clone().multiplyScalar(0.5).addScaledVector(right, 0.6).addScaledVector(_up, 0.25).normalize(), fwd.clone().multiplyScalar(0.25).addScaledVector(_up, 1).normalize(), 1);
      rig.hold("L", fwd.clone().multiplyScalar(0.5).addScaledVector(right, -0.6).addScaledVector(_up, 0.25).normalize(), fwd.clone().multiplyScalar(0.25).addScaledVector(_up, 1).normalize(), 1);
      for (const face of this.faces) if (face.mouth >= 0) face.mesh.morphTargetInfluences![face.mouth] = 0.55;
    }
  }

  private moveFigures(s: GlasshouseState, f: CastFrame) {
    this.figures.forEach((g, i) => {
      const crew = s.crew.findIndex(c => c.spot === i), u = g.uniforms, mate = crew >= 0 ? s.crew[crew] : null;
      g.group.visible = !mate?.free;
      u.uFlash.value = f.flash;
      const pulse = f.still ? 0.8 : 0.62 + 0.38 * Math.max(0, Math.sin(f.t * 2.1 + i)) ** 3;
      u.uInner.value.copy(MINT).multiplyScalar(mate ? 0.55 * pulse : 0);
      u.uCrack.value = s.work?.kind === "free" && s.work.index === crew && crew >= 0 ? s.work.done : 0;
      // A head that has turned stays on him until he is well away; then it is as if it never moved.
      const scared = s.scare?.kind === "turn" && s.scare.spot === i && s.elapsed - s.scare.at < 5200;
      g.want = scared ? Math.max(-1.7, Math.min(1.7, turn(Math.atan2(this.hero.x - g.group.position.x, this.hero.z - g.group.position.z) - g.face))) : 0;
      // It snaps round in jerks, like glass: not a neck turning.
      const step = f.still ? 1 : g.want ? Math.min(1, f.dt * 26) : Math.min(1, f.dt * 0.9), to = g.want ? Math.round(g.want / 0.3) * 0.3 : 0;
      u.uTurn.value += (to - u.uTurn.value) * step;
    });
  }

  /** Out of the glass, a moment to find his feet, then away to the door by the paths. */
  private moveFreed(s: GlasshouseState, f: CastFrame) {
    s.crew.forEach((c, i) => {
      let mate = this.freed[i];
      if (!c.free) { if (mate) { mate.rig.root.visible = false; this.freed[i] = null; } return; }
      const p = CREW_SPOTS[c.spot];
      if (!mate) {
        const rig = this.mates[i];
        mate = this.freed[i] = { rig, path: route(p, { x: DOOR.x + (i - 1) * 0.7, z: DOOR.z }), x: p.x, z: p.z, face: this.figures[c.spot].face, gone: false };
      }
      const since = (s.elapsed - c.freedAt) / 1000;
      if (mate.gone) return;
      let speed = 0;
      if (since > 1.7) {
        const to = mate.path[0], d = to ? Math.hypot(to.x - mate.x, to.z - mate.z) : 0;
        if (!to) mate.gone = true;
        else if (d < 0.15) mate.path.shift();
        else {
          speed = Math.min(3.3, (since - 1.7) * 3);
          const k = Math.min(1, (speed * f.dt) / d);
          mate.x += (to.x - mate.x) * k;
          mate.z += (to.z - mate.z) * k;
          mate.face += turn(Math.atan2(to.x - mate.x, to.z - mate.z) - mate.face) * Math.min(1, f.dt * 7);
        }
      }
      mate.rig.root.visible = !mate.gone;
      mate.rig.root.position.set(mate.x, 0, mate.z);
      mate.rig.root.rotation.y = mate.face;
      mate.rig.input.dt = f.dt;
      mate.rig.input.speed = speed / mate.rig.unit;
      mate.rig.setNeutralFill(_fill.setRGB(0.42 + f.flash, 0.5 + f.flash, 0.6 + f.flash), 0.36, 0.7);
      mate.rig.update();
    });
  }

  snapshot() {
    return {
      ready: this.ready,
      hero: { x: +this.hero.x.toFixed(2), z: +this.hero.z.toFixed(2), speed: +this.hero.speed.toFixed(2), state: this.kael?.pose.state, feet: this.kael && [+this.kael.feet.left.y.toFixed(3), +this.kael.feet.right.y.toFixed(3)] },
      her: { x: +this.her.x.toFixed(2), z: +this.her.z.toFixed(2), speed: +this.her.speed.toFixed(2), state: this.vessaline?.pose.state, feet: this.vessaline && [+this.vessaline.feet.left.y.toFixed(3), +this.vessaline.feet.right.y.toFixed(3)], head: this.herHead.toArray().map(n => +n.toFixed(2)) },
    };
  }

  dispose() {
    this.disposed = true;
    this.kael?.dispose();
    this.vessaline?.dispose();
    this.mates.forEach(m => m.dispose());
    this.owned.forEach(o => o.dispose());
    this.group.removeFromParent();
  }
}
const _fill = new THREE.Color();

/** A sailor stopped at one moment of a clip, as plain geometry in metres. */
function bake(sailor: GLTF, library: MotionLibrary, clip: string, at: number) {
  const model = cloneSkinned(sailor.scene), mixer = new THREE.AnimationMixer(model), c = library.clips.get(clip) ?? library.clips.get("idle")!;
  mixer.clipAction(c).play();
  mixer.setTime(Math.min(at, c.duration - 0.01));
  model.updateMatrixWorld(true);
  const position: number[] = [], turning: number[] = [], index: number[] = [], v = new THREE.Vector3(), weight = new THREE.Vector4(), bone = new THREE.Vector4();
  model.traverse(child => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const g = mesh.geometry, n = g.getAttribute("position").count, start = position.length / 3, names = mesh.skeleton.bones.map(b => b.name);
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      position.push(v.x, v.y, v.z);
      weight.fromBufferAttribute(g.getAttribute("skinWeight") as THREE.BufferAttribute, i);
      bone.fromBufferAttribute(g.getAttribute("skinIndex") as THREE.BufferAttribute, i);
      let k = 0;
      for (let j = 0; j < 4; j++) { const name = names[bone.getComponent(j)]; k += weight.getComponent(j) * (name === "Head" ? 1 : name === "neck_01" ? 0.4 : 0); }
      turning.push(k);
    }
    const list = g.getIndex()!;
    for (let i = 0; i < list.count; i++) index.push(start + list.getX(i));
  });
  const neck = new THREE.Vector3();
  model.getObjectByName("Head")?.getWorldPosition(neck);
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("turning", new THREE.Float32BufferAttribute(turning, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, neck };
}

/** Glass in the shape of a person: clear face on, bright at the edge, with a light in it if there is anyone left inside. `veil`: its depth alone, drawn first. */
function glassSkin(uniforms: Figure["uniforms"], neck: THREE.Vector3, veil = false) {
  const m = new THREE.MeshStandardMaterial({ color: 0xbfe0e6, roughness: 0.08, metalness: 0, transparent: true, envMapIntensity: 1.8 });
  if (veil) m.colorWrite = false;
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, { uNeck: { value: neck } });
    const spin = "float a = uTurn * smoothstep(0.0, 0.9, turning); mat2 spin = mat2(cos(a), -sin(a), sin(a), cos(a));";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float turning; uniform float uTurn; uniform vec3 uNeck; varying vec3 vBody;")
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${spin}\nobjectNormal.xz = spin * objectNormal.xz;`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBody = position; transformed.xz = uNeck.xz + spin * (transformed.xz - uNeck.xz);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform vec3 uInner; uniform float uCrack, uFlash; varying vec3 vBody;
vec3 cell(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
float cracks(vec3 p) { vec3 i = floor(p), f = fract(p); float a = 9.0, b = 9.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 o = vec3(x, y, z); float d = length(o + cell(i + o) - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return b - a; }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
  float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), edge = pow(1.0 - facing, 2.0);
  diffuseColor.a = mix(0.3, 0.95, edge);
  diffuseColor.rgb *= 0.35;
  totalEmissiveRadiance += vec3(0.32, 0.46, 0.52) * edge * (0.24 + uFlash * 2.2);
  // Light held in the glass, strongest about the heart.
  float heart = exp(-3.2 * length((vBody - vec3(uNeck_x, 1.22, uNeck_z)) * vec3(1.0, 0.7, 1.0)));
  totalEmissiveRadiance += uInner * (0.16 + 1.9 * heart + 0.5 * edge);
  diffuseColor.a = max(diffuseColor.a, min(1.0, dot(uInner, vec3(1.0)) * heart));
  if (uCrack > 0.0) { float line = 1.0 - smoothstep(0.0, 0.05 + 0.1 * uCrack, cracks(vBody * 7.0)); line *= smoothstep(0.0, 0.25, uCrack * 1.25 - abs(vBody.y - 1.25) * 0.6); totalEmissiveRadiance += vec3(0.7, 1.0, 0.92) * line * (0.6 + 2.0 * uCrack); diffuseColor.a = max(diffuseColor.a, line); }`)
      .replace(/uNeck_x/g, neck.x.toFixed(3)).replace(/uNeck_z/g, neck.z.toFixed(3));
  };
  m.customProgramCacheKey = () => `glasshouse-figure-${neck.x.toFixed(3)}-${neck.z.toFixed(3)}`;
  return m;
}
