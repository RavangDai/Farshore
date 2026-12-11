// Small, restrained effects for the campaign: sparks where bronze meets
// bronze, a puff of sand where a body lands, and the storm's rain. One
// particle system per kind, emitted in bursts; reduced motion halves them.

import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

/** A soft round dot (sparks, dust) or a thin vertical streak (rain). */
export function particleTexture(scene: Scene, kind: "dot" | "streak") {
  const w = kind === "dot" ? 32 : 8;
  const h = kind === "dot" ? 32 : 64;
  const tex = new DynamicTexture(`fx-${kind}`, { width: w, height: h }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  if (kind === "dot") {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.4, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.8)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(w / 2 - 1, 0, 2, h);
  }
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

export class CombatFx {
  private sparks: ParticleSystem;
  private dust: ParticleSystem;
  private emitter = new Vector3();
  private dustAt = new Vector3();
  private still: boolean;
  private tex: DynamicTexture;

  constructor(scene: Scene, still: boolean) {
    this.still = still;
    this.tex = particleTexture(scene, "dot");
    const sparks = new ParticleSystem("fx-sparks", 160, scene);
    sparks.particleTexture = this.tex;
    sparks.emitter = this.emitter;
    sparks.minEmitBox = new Vector3(-0.04, -0.04, -0.04);
    sparks.maxEmitBox = new Vector3(0.04, 0.04, 0.04);
    sparks.color1 = new Color4(1, 0.82, 0.45, 1);
    sparks.color2 = new Color4(1, 0.6, 0.25, 1);
    sparks.colorDead = new Color4(0.6, 0.2, 0.05, 0);
    sparks.minSize = 0.025;
    sparks.maxSize = 0.06;
    sparks.minLifeTime = 0.12;
    sparks.maxLifeTime = 0.32;
    sparks.minEmitPower = 1.6;
    sparks.maxEmitPower = 3.6;
    sparks.direction1 = new Vector3(-1, 0.4, -1);
    sparks.direction2 = new Vector3(1, 1.4, 1);
    sparks.gravity = new Vector3(0, -7, 0);
    sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
    sparks.emitRate = 0;
    sparks.manualEmitCount = 0;
    sparks.start();
    this.sparks = sparks;
    const dust = new ParticleSystem("fx-dust", 120, scene);
    dust.particleTexture = this.tex;
    dust.emitter = this.dustAt;
    dust.minEmitBox = new Vector3(-0.3, 0, -0.3);
    dust.maxEmitBox = new Vector3(0.3, 0.05, 0.3);
    dust.color1 = new Color4(0.78, 0.7, 0.56, 0.35);
    dust.color2 = new Color4(0.66, 0.6, 0.5, 0.25);
    dust.colorDead = new Color4(0.6, 0.55, 0.45, 0);
    dust.minSize = 0.25;
    dust.maxSize = 0.6;
    dust.minLifeTime = 0.5;
    dust.maxLifeTime = 1.1;
    dust.minEmitPower = 0.3;
    dust.maxEmitPower = 0.9;
    dust.direction1 = new Vector3(-1, 0.2, -1);
    dust.direction2 = new Vector3(1, 0.6, 1);
    dust.gravity = new Vector3(0, -0.2, 0);
    dust.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    dust.emitRate = 0;
    dust.start();
    this.dust = dust;
  }

  /** Bronze meets bronze (or flesh): a burst at the contact. */
  spark(at: Vector3, strong = false) {
    this.emitter.copyFrom(at);
    this.sparks.manualEmitCount = Math.round((strong ? 26 : 12) * (this.still ? 0.5 : 1));
  }

  /** A fall, a roll, a heavy step: sand rises. */
  puff(at: Vector3, amount = 1) {
    this.dustAt.copyFrom(at);
    this.dust.manualEmitCount = Math.round(14 * amount * (this.still ? 0.5 : 1));
  }

  dispose() {
    this.sparks.dispose();
    this.dust.dispose();
    this.tex.dispose();
  }
}

/** Rain that follows the camera: streaks falling at a slant, as dense as `level`. */
export class Rain {
  private system: ParticleSystem;
  private at = new Vector3();
  private tex: DynamicTexture;
  private max: number;

  constructor(scene: Scene, capacity: number) {
    this.tex = particleTexture(scene, "streak");
    this.max = capacity;
    const p = new ParticleSystem("fx-rain", capacity, scene);
    p.particleTexture = this.tex;
    p.emitter = this.at;
    p.minEmitBox = new Vector3(-18, 8, -18);
    p.maxEmitBox = new Vector3(18, 12, 18);
    p.color1 = new Color4(0.7, 0.76, 0.82, 0.5);
    p.color2 = new Color4(0.6, 0.66, 0.74, 0.35);
    p.colorDead = new Color4(0.6, 0.66, 0.74, 0);
    p.minSize = 0.05;
    p.maxSize = 0.08;
    p.minScaleY = 9;
    p.maxScaleY = 14;
    p.minLifeTime = 0.6;
    p.maxLifeTime = 0.9;
    p.minEmitPower = 16;
    p.maxEmitPower = 20;
    p.direction1 = new Vector3(0.25, -1, 0.1);
    p.direction2 = new Vector3(0.35, -1, 0.2);
    p.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    p.isBillboardBased = true;
    p.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    p.emitRate = 0;
    p.start();
    this.system = p;
  }

  update(camera: { x: number; y: number; z: number }, level: number) {
    this.at.set(camera.x, camera.y, camera.z);
    this.system.emitRate = this.max * 1.4 * Math.max(0, Math.min(1, level));
  }

  dispose() {
    this.system.dispose();
    this.tex.dispose();
  }
}
