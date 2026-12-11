// The storm of the opening, raised in the shore's own scene: the sky goes
// out, fog closes in, rain falls around the camera, the swell grows (the
// ocean shader's storm factor), lightning flashes, and Odysseus's ship runs
// before it toward the sea stack off Shipwreck Beach.
//
// The helm is the one thing the player does: A and D (or the left stick)
// hold the steering oar against the waves that shove the bow aside. Holding
// the bow true long enough earns a word from Eurylochus; failing changes a
// line, never the story (the rocks are fate). Everything the storm changed is
// put back when it ends.

import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { Scene } from "@babylonjs/core/scene";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { shading } from "../../engine/world/environment/world-material-plugin.ts";
import { plainMaterial } from "../../engine/world/environment/world-materials.ts";
import type { WorldRuntime } from "../../engine/world/core/world-runtime.ts";
import { PlayerShip } from "../../world/regions/ithaca/ship-model.ts";
import { freshShip } from "../../systems/ship/ship.ts";
import { Rain } from "../fx.ts";
import type { CampaignAudio } from "../audio.ts";
import type { HelmGauge } from "../campaign-store.ts";
import { PROLOGUE } from "./layout.ts";

/** The ocean shader's swell (owSwell), on the CPU: the ship rides the same waves the sea draws. */
export function swell(x: number, z: number, t: number, storm: number) {
  const base = Math.sin(x * 0.11 + z * 0.07 + t * 0.9) * 0.22 + Math.sin(x * -0.05 + z * 0.16 + t * 1.3) * 0.13 + Math.sin(x * 0.27 + z * -0.19 + t * 2.1) * 0.05;
  return base * (1 + storm * 3.2);
}

type Saved = {
  sun: number;
  env: number;
  fog: Color3;
  fogDensity: number;
  clear: Color4;
  wind: [number, number, number];
  sky: boolean;
};

/** Tuned by simulation (400 seeded runs, 2026-12-10): idle never holds 7 s in 20; steering with a 0.25 s reaction holds it in 9.0 s (median), 10.6 s (p90). */
export const HELM = { need: 7, limit: 20, band: 0.3 };

export class StormSet {
  readonly ship: PlayerShip;
  private rt: WorldRuntime;
  private scene: Scene;
  private audio: CampaignAudio;
  private rain: Rain;
  private saved: Saved;
  private flashLight: HemisphericLight;
  private mats: PBRMaterial[] = [];
  /** 0 calm - 1 full storm (the film raises it). */
  level = 0;
  /** 0 at the start of the run, 1 at the rocks. */
  progress = 0;
  private flash = 0;
  private nextBolt = 2.5;
  private time = 0;
  private yawOffset = 0;
  // The helm.
  helmOn = false;
  balance = 0;
  held = 0;
  helmTime = 0;
  private push = 0;
  private gust = 0;
  private keys = { left: false, right: false };
  private onKey = (e: KeyboardEvent) => {
    const down = e.type === "keydown";
    if (e.code === "KeyA" || e.code === "ArrowLeft") this.keys.left = down;
    else if (e.code === "KeyD" || e.code === "ArrowRight") this.keys.right = down;
    else return;
    e.preventDefault();
  };
  disposed = false;
  /** The deck point the helmsman stands on (ship-local), and the crew's places. */
  static readonly places = {
    helm: [0, 0.32, -0.36] as const,
    polites: [0.9, 0, 0.12] as const,
    elpenor: [-1.0, 0, 0.3] as const,
    eurylochus: [1.1, 0.25, -0.3] as const,
  };

  constructor(rt: WorldRuntime, audio: CampaignAudio, rainCapacity: number) {
    this.rt = rt;
    this.scene = rt.scene!;
    this.audio = audio;
    const s = this.scene;
    const atm = rt.atmosphere!;
    this.saved = {
      sun: atm.sun.intensity,
      env: s.environmentIntensity,
      fog: s.fogColor.clone(),
      fogDensity: s.fogDensity,
      clear: s.clearColor.clone(),
      wind: [...shading.wind] as [number, number, number],
      sky: atm.sky.isEnabled(),
    };
    const m = (name: string, hex: string, r: number, metal = 0) => {
      const mat = plainMaterial(`storm-${name}`, s, hex, r, metal);
      this.mats.push(mat);
      return mat;
    };
    const [fx, fz] = PROLOGUE.storm.from;
    this.ship = new PlayerShip(s, { hull: m("hull", "#211a15", 0.62), deck: m("deck", "#6e5238", 0.8), wood: m("wood", "#5f4630", 0.8), bronze: m("bronze", "#a87440", 0.35, 1), rope: m("rope", "#7c6848", 0.95), linen: m("linen", "#cfc3a8", 0.9) }, new Vector3(fx, 0, fz), this.heading, 16, 4.4);
    const state = freshShip();
    state.condition = 40;
    this.ship.apply(state);
    for (const mesh of this.ship.meshes) rt.atmosphere?.addCaster(mesh);
    this.rain = new Rain(s, rainCapacity);
    this.flashLight = new HemisphericLight("storm-flash", new Vector3(0.2, 1, -0.3), s);
    this.flashLight.intensity = 0;
    this.flashLight.diffuse = new Color3(0.75, 0.82, 1);
    this.flashLight.groundColor = new Color3(0.2, 0.22, 0.3);
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
  }

  /** The heading from the start of the run to the rocks (Babylon yaw). */
  get heading() {
    const [ax, az] = PROLOGUE.storm.from;
    const [bx, bz] = PROLOGUE.storm.to;
    return Math.atan2(bx - ax, bz - az);
  }

  /** The ship's frame for the film's camera (ship-local keys). */
  frame = () => {
    const r = this.ship.root;
    return { x: r.position.x, y: r.position.y, z: r.position.z, yaw: r.rotation.y };
  };

  /** A ship-local point in the world (the deck is at `ship.deck`). */
  deck(x: number, y: number, z: number) {
    return this.ship.world(x, this.ship.deck + y, z * this.ship.length);
  }

  /** Lightning: a double flash, thunder after (the delay says how far). */
  bolt(near = false) {
    this.flash = 1;
    const distance = near ? 0.1 : 0.3 + Math.random() * 0.6;
    window.setTimeout(() => {
      if (!this.disposed) this.audio.thunder(distance);
    }, 120 + distance * 1600);
    window.setTimeout(() => {
      if (!this.disposed) this.flash = Math.max(this.flash, 0.7);
    }, 140);
  }

  startHelm() {
    this.helmOn = true;
    this.balance = 0.15;
    this.held = 0;
    this.helmTime = 0;
  }

  /** The helm's verdict: held long enough, or ran out of time. */
  get helmDone() {
    return this.held >= HELM.need || this.helmTime >= HELM.limit;
  }

  get helmGauge(): HelmGauge {
    return { balance: this.balance, held: this.held, need: HELM.need, warning: Math.abs(this.balance) > HELM.band };
  }

  update(dt: number) {
    if (this.disposed) return;
    this.time += dt;
    const s = this.scene;
    const atm = this.rt.atmosphere!;
    const L = this.level;
    // The ship's run and its ride on the swell.
    const [ax, az] = PROLOGUE.storm.from;
    const [bx, bz] = PROLOGUE.storm.to;
    const x = ax + (bx - ax) * this.progress;
    const z = az + (bz - az) * this.progress;
    // The helm.
    if (this.helmOn && !this.helmDone) {
      this.helmTime += dt;
      this.gust -= dt;
      if (this.gust <= 0) {
        // A wave shoves the bow: harder as the storm builds.
        this.push = (Math.random() < 0.5 ? -1 : 1) * (0.85 + Math.random() * 0.55);
        this.gust = 1.6 + Math.random() * 1.6;
        this.audio.play("wind-gust", { level: 0.5 });
      }
      let steer = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
      try {
        for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && Math.abs(p.axes[0] ?? 0) > 0.2) steer = p.axes[0];
      } catch {
        /* No gamepads. */
      }
      this.balance += (this.push * 1.0 + steer * 1.35) * dt;
      this.push *= Math.pow(0.8, dt);
      this.balance = Math.max(-1, Math.min(1, this.balance * Math.pow(0.96, dt)));
      if (Math.abs(this.balance) <= HELM.band) this.held += dt;
    }
    this.yawOffset += (this.balance * 0.35 - this.yawOffset) * Math.min(1, dt * 2);
    const t = shading.time;
    const r = this.ship.root;
    const fwd = 6, side = 2;
    const yaw = this.heading + this.yawOffset;
    const sx = Math.sin(yaw), cz = Math.cos(yaw);
    const h = swell(x, z, t, L);
    const bow = swell(x + sx * fwd, z + cz * fwd, t, L), stern = swell(x - sx * fwd, z - cz * fwd, t, L);
    const port = swell(x - cz * side, z + sx * side, t, L), star = swell(x + cz * side, z - sx * side, t, L);
    r.position.set(x, h * 0.9 - 0.15, z);
    r.rotation.set(Math.atan2(stern - bow, fwd * 2) * 0.9, yaw, Math.atan2(port - star, side * 2) * 0.7 + Math.sin(this.time * 0.9) * 0.05 * L);
    // The sky and the light.
    this.flash = Math.max(0, this.flash - dt * 5);
    const k = L;
    atm.sky.setEnabled(k < 0.35 ? this.saved.sky : false);
    atm.sun.intensity = this.saved.sun * (1 - 0.88 * k) + this.flash * 4;
    s.environmentIntensity = this.saved.env * (1 - 0.72 * k) + this.flash * 1.2;
    const storm = new Color3(0.07, 0.085, 0.1);
    Color3.LerpToRef(this.saved.fog, storm, k, s.fogColor);
    s.fogColor.addInPlace(new Color3(0.3, 0.33, 0.4).scale(this.flash * 0.8));
    s.fogDensity = this.saved.fogDensity + k * 0.016;
    s.clearColor.set(s.fogColor.r, s.fogColor.g, s.fogColor.b, 1);
    this.flashLight.intensity = this.flash * 2.2;
    shading.storm = k;
    shading.wind = [this.saved.wind[0], this.saved.wind[1], this.saved.wind[2] * (1 + k * 2.5)];
    // Rain around the camera; lightning now and then.
    const cam = this.rt.cam?.camera.position;
    if (cam) {
      this.rain.update(cam, k);
      this.audio.setRain(k);
    }
    if (k > 0.5) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.bolt();
        this.nextBolt = 3 + Math.random() * 4;
      }
    }
  }

  /** Put the world back as the storm found it. */
  restore() {
    const s = this.scene;
    const atm = this.rt.atmosphere;
    if (atm) {
      atm.sun.intensity = this.saved.sun;
      atm.sky.setEnabled(this.saved.sky);
    }
    s.environmentIntensity = this.saved.env;
    s.fogColor.copyFrom(this.saved.fog);
    s.fogDensity = this.saved.fogDensity;
    s.clearColor.copyFrom(this.saved.clear);
    shading.storm = 0;
    shading.wind = [...this.saved.wind] as [number, number, number];
    this.audio.setRain(0);
  }

  dispose() {
    if (this.disposed) return;
    this.restore();
    this.disposed = true;
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    for (const mesh of this.ship.meshes) this.rt.atmosphere?.removeCaster(mesh);
    this.ship.dispose();
    this.rain.dispose();
    this.flashLight.dispose();
    for (const m of this.mats) m.dispose();
  }
}
