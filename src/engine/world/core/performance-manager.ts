// PerformanceManager: measures frames and adapts the render scale.
//
// Frame times are measured (not assumed): an exponential average of the real
// interval between frames, plus a rolling window for percentiles in the dev
// overlay and the performance report. Decisions use the median of the last
// 90 frames, so a lone hitch (a teleport, a shader compiling) does not cost
// resolution: if the median stays above the budget the render resolution steps
// down (never below the preset's floor); with headroom it steps back up to the
// preset's ceiling. After play begins, a recovery or a preset change it waits
// a moment before judging. Nothing else changes behind the player's back.

import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import type { Scene } from "@babylonjs/core/scene";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import type { PresetBudget } from "../settings/world-preferences.ts";

export type FrameReport = { frames: number; avgMs: number; p50: number; p95: number; p99: number; worst: number; fps: number };

export class PerformanceManager {
  private engine: AbstractEngine;
  private instrumentation: SceneInstrumentation;
  private budget: PresetBudget;
  private avg = 16.7;
  private slowFor = 0;
  private fastFor = 0;
  private window: number[] = [];
  private cursor = 0;
  private recent = new Float32Array(90);
  private recentCount = 0;
  private median = 16.7;
  private holdFor = 0;
  /** Fraction of the preset's highest pixel ratio being rendered (minScale..1). */
  scale = 1;
  adaptive = true;
  /** Frame-time budget in ms (55 fps). */
  targetMs = 18.2;

  constructor(engine: AbstractEngine, scene: Scene, budget: PresetBudget) {
    this.engine = engine;
    this.budget = budget;
    this.instrumentation = new SceneInstrumentation(scene);
    this.instrumentation.captureFrameTime = true;
    this.applyScale();
  }

  setBudget(budget: PresetBudget) {
    this.budget = budget;
    this.scale = 1;
    this.slowFor = this.fastFor = 0;
    this.hold(3);
    this.applyScale();
  }

  /** Do not judge for a while (play just began, the hero was moved, the preset changed). */
  hold(seconds: number) {
    this.holdFor = Math.max(this.holdFor, seconds);
    this.slowFor = this.fastFor = 0;
  }

  private applyScale() {
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    const ratio = Math.min(dpr, this.budget.maxDpr) * this.scale;
    this.engine.setHardwareScalingLevel(1 / Math.max(0.25, ratio));
  }

  /** Call once per rendered frame with the real interval since the previous one. */
  frame(dtMs: number) {
    if (!(dtMs > 0) || dtMs > 1000) return;
    this.avg += (dtMs - this.avg) * 0.05;
    if (this.window.length < 600) this.window.push(dtMs);
    else {
      this.window[this.cursor] = dtMs;
      this.cursor = (this.cursor + 1) % 600;
    }
    this.recent[this.recentCount++ % this.recent.length] = dtMs;
    if (this.recentCount % 15 === 0 && this.recentCount >= this.recent.length) {
      const sorted = Array.from(this.recent).sort((a, b) => a - b);
      this.median = sorted[sorted.length >> 1];
    }
    if (!this.adaptive) return;
    const s = dtMs / 1000;
    if (this.holdFor > 0) {
      this.holdFor -= s;
      return;
    }
    if (this.median > this.targetMs) {
      this.slowFor += s;
      this.fastFor = 0;
    } else if (this.median < this.targetMs * 0.8) {
      this.fastFor += s;
      this.slowFor = 0;
    } else {
      this.slowFor = Math.max(0, this.slowFor - s);
      this.fastFor = Math.max(0, this.fastFor - s);
    }
    if (this.slowFor > 2 && this.scale > this.budget.minScale + 1e-3) {
      this.scale = Math.max(this.budget.minScale, this.scale - 0.1);
      this.slowFor = 0;
      this.applyScale();
    } else if (this.fastFor > 4 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.05);
      this.fastFor = 0;
      this.applyScale();
    }
  }

  get averageMs() {
    return this.avg;
  }

  get drawCalls() {
    return this.instrumentation.drawCallsCounter.current;
  }

  /** Percentiles over the last 600 frames (about ten seconds). */
  report(): FrameReport {
    const w = this.window.slice().sort((a, b) => a - b);
    const at = (q: number) => (w.length ? w[Math.min(w.length - 1, Math.floor(q * w.length))] : 0);
    const mean = w.length ? w.reduce((a, b) => a + b, 0) / w.length : 0;
    return { frames: w.length, avgMs: mean, p50: at(0.5), p95: at(0.95), p99: at(0.99), worst: w[w.length - 1] ?? 0, fps: mean ? 1000 / mean : 0 };
  }

  resetWindow() {
    this.window = [];
    this.cursor = 0;
  }

  dispose() {
    this.instrumentation.dispose();
  }
}
