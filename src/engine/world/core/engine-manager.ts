// EngineManager: one rendering engine for the open world, WebGPU first.
//
// Sequence: check capability -> try WebGPU -> on any failure dispose that
// attempt completely (engine and its canvas: a canvas that has handed out a
// "webgpu" context can never give a WebGL2 one) -> fall back to WebGL2. Only
// one engine and one canvas exist at a time; `dispose()` removes both.

import { Engine } from "@babylonjs/core/Engines/engine";
import { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";

export type Backend = "webgpu" | "webgl2";
export type EngineRequest = "auto" | Backend;

export type EngineResult = {
  engine: AbstractEngine;
  canvas: HTMLCanvasElement;
  backend: Backend;
  /** Why WebGPU was not used, when it was not. */
  fallbackReason: string | null;
  renderer: string;
};

function makeCanvas(host: HTMLElement) {
  const canvas = document.createElement("canvas");
  canvas.className = "ow-canvas";
  canvas.setAttribute("aria-label", "The Forgotten Shore, a 3D island you explore");
  canvas.setAttribute("role", "img");
  canvas.tabIndex = -1;
  host.appendChild(canvas);
  return canvas;
}

async function tryWebGPU(host: HTMLElement): Promise<EngineResult> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) throw new Error("This browser does not expose WebGPU.");
  if (!(await WebGPUEngine.IsSupportedAsync)) throw new Error("WebGPU is present but no adapter is available.");
  const canvas = makeCanvas(host);
  let engine: WebGPUEngine | null = null;
  try {
    // Chrome on Windows ignores powerPreference for WebGPU adapters and warns about it, so ask only elsewhere.
    const power = navigator.userAgent.includes("Windows") ? {} : { powerPreference: "high-performance" as const };
    engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true, stencil: true, ...power });
    await engine.initAsync();
    const info = engine.getInfo();
    return { engine, canvas, backend: "webgpu", fallbackReason: null, renderer: `${info.vendor} ${info.renderer}`.trim() };
  } catch (error) {
    try {
      engine?.dispose();
    } catch {
      /* A half-initialised engine may fail to dispose; the canvas goes regardless. */
    }
    canvas.remove();
    throw error;
  }
}

function makeWebGL2(host: HTMLElement): EngineResult {
  const canvas = makeCanvas(host);
  try {
    // loseContextOnDispose releases the context when the world is left (Babylon keeps it alive by default).
    const engine = new Engine(canvas, true, { stencil: true, powerPreference: "high-performance", preserveDrawingBuffer: false, premultipliedAlpha: false, failIfMajorPerformanceCaveat: false, loseContextOnDispose: true }, true);
    if (engine.webGLVersion < 2) {
      engine.dispose();
      throw new Error("Only WebGL 1 is available; the open world needs WebGL 2 or WebGPU.");
    }
    const info = engine.getGlInfo();
    return { engine, canvas, backend: "webgl2", fallbackReason: null, renderer: `${info.vendor} ${info.renderer}`.trim() };
  } catch (error) {
    canvas.remove();
    throw error;
  }
}

/** Creates the engine. `request` forces a backend (the dev overlay and tests use `?backend=`). */
export async function createEngine(host: HTMLElement, request: EngineRequest = "auto", onStage?: (label: string) => void): Promise<EngineResult> {
  let fallbackReason: string | null = null;
  if (request !== "webgl2") {
    onStage?.("Starting WebGPU");
    try {
      return await tryWebGPU(host);
    } catch (error) {
      fallbackReason = error instanceof Error ? error.message : String(error);
      if (request === "webgpu") throw new Error(`WebGPU was requested but failed: ${fallbackReason}`);
    }
  } else fallbackReason = "WebGL 2 was requested.";
  onStage?.("Starting WebGL 2");
  const result = makeWebGL2(host);
  result.fallbackReason = fallbackReason;
  return result;
}

export function disposeEngine(result: EngineResult | null) {
  if (!result) return;
  result.engine.stopRenderLoop();
  result.engine.dispose();
  result.canvas.remove();
}
