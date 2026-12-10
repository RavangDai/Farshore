// Open-world preferences: graphics preset and camera handling. They live in
// their own local key (like the graphics tier, they describe this device) and
// are shared by the main Settings panel and the in-world pause menu, which
// both subscribe here. Reduced motion and volumes are NOT stored here: the
// world reads the game's existing preferences (ARCADE_PREFS, the mixer) so a
// player sets them once for every mode.

export type GraphicsPreset = "low" | "medium" | "high" | "cinematic";
export type PresetChoice = GraphicsPreset | "auto";

export type WorldPreferences = {
  version: 1;
  preset: PresetChoice;
  /** Mouse look multiplier, 0.3-3. */
  sensitivity: number;
  /** Camera distance behind the hero, metres (2.5-6). */
  distance: number;
  invertY: boolean;
  /** Show the frame-rate and engine panel (development builds only). */
  devOverlay: boolean;
};

export const WORLD_PREFS_KEY = "farshore-world-preferences-v1";
export const PRESET_LABELS: Record<PresetChoice, string> = {
  auto: "Automatic",
  low: "Low",
  medium: "Medium",
  high: "High",
  cinematic: "Cinematic",
};

export const DEFAULT_WORLD_PREFS: WorldPreferences = { version: 1, preset: "auto", sensitivity: 1, distance: 4, invertY: false, devOverlay: false };

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/** Accepts anything (a stored string, an old version) and returns valid preferences. */
export function parseWorldPreferences(raw: unknown): WorldPreferences {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const preset = o.preset === "low" || o.preset === "medium" || o.preset === "high" || o.preset === "cinematic" ? o.preset : "auto";
  return {
    version: 1,
    preset,
    sensitivity: clamp(o.sensitivity, 0.3, 3, DEFAULT_WORLD_PREFS.sensitivity),
    distance: clamp(o.distance, 2.5, 6, DEFAULT_WORLD_PREFS.distance),
    invertY: o.invertY === true,
    devOverlay: o.devOverlay === true,
  };
}

const listeners = new Set<() => void>();
let cached: WorldPreferences | null = null;

export function readWorldPreferences(): WorldPreferences {
  if (cached) return cached;
  if (typeof window === "undefined") return DEFAULT_WORLD_PREFS;
  try {
    cached = parseWorldPreferences(JSON.parse(localStorage.getItem(WORLD_PREFS_KEY) ?? "{}"));
  } catch {
    cached = { ...DEFAULT_WORLD_PREFS };
  }
  return cached;
}

export function writeWorldPreferences(patch: Partial<WorldPreferences>) {
  cached = parseWorldPreferences({ ...readWorldPreferences(), ...patch });
  try {
    localStorage.setItem(WORLD_PREFS_KEY, JSON.stringify(cached));
  } catch {
    /* Storage is optional: the change still applies to this visit. */
  }
  for (const l of listeners) l();
}

export function subscribeWorldPreferences(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === WORLD_PREFS_KEY) {
      cached = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** What each preset actually changes. Every field is read by the engine. */
export type PresetBudget = {
  /** Highest device-pixel ratio rendered (the adaptive scaler may go lower). */
  maxDpr: number;
  /** Lowest render scale the adaptive scaler may drop to. */
  minScale: number;
  shadows: { cascades: number; size: number; distance: number; soft: boolean } | null;
  ssao: false | "half" | "full";
  bloom: boolean;
  sharpen: boolean;
  /** The near sea's grid spacing in metres (2 = full swell and shoreline foam detail; 4 = simplified). Fixed at load. */
  waterStep: number;
  /** Fraction of grass and flowers placed. */
  grass: number;
  /** Distance (m) beyond which small vegetation is culled. */
  grassDistance: number;
  /** Particle density for flames and cave drips (fixed at load). */
  particles: number;
  /** Antialiasing: FXAA always; MSAA samples on the pipeline. */
  msaa: number;
};

export const PRESET_BUDGET: Record<GraphicsPreset, PresetBudget> = {
  low: { waterStep: 4, maxDpr: 1, minScale: 0.6, shadows: { cascades: 1, size: 1024, distance: 45, soft: false }, ssao: false, bloom: false, sharpen: false, grass: 0.35, grassDistance: 34, particles: 0.4, msaa: 1 },
  medium: { waterStep: 2, maxDpr: 1, minScale: 0.7, shadows: { cascades: 2, size: 1024, distance: 70, soft: true }, ssao: false, bloom: true, sharpen: false, grass: 0.6, grassDistance: 48, particles: 0.7, msaa: 1 },
  high: { waterStep: 2, maxDpr: 1.25, minScale: 0.75, shadows: { cascades: 3, size: 2048, distance: 90, soft: true }, ssao: "half", bloom: true, sharpen: true, grass: 1, grassDistance: 62, particles: 1, msaa: 1 },
  cinematic: { waterStep: 2, maxDpr: 2, minScale: 0.8, shadows: { cascades: 4, size: 2048, distance: 120, soft: true }, ssao: "full", bloom: true, sharpen: true, grass: 1, grassDistance: 80, particles: 1, msaa: 4 },
};

/** The preset this device gets on "Automatic": the GPU's maker and the backend decide the start; the adaptive scaler does the rest. */
export function detectPreset(info: { backend: "webgpu" | "webgl2"; renderer: string; cores: number; memory: number }): GraphicsPreset {
  const r = info.renderer.toLowerCase();
  const integrated = /intel|uhd|iris|mali|adreno|powervr|apple m1|swiftshader|llvmpipe|basic render/.test(r);
  const software = /swiftshader|llvmpipe|basic render|software/.test(r);
  if (software || info.cores <= 2 || info.memory <= 2) return "low";
  if (integrated || info.cores < 6 || info.memory < 6) return "medium";
  return "high";
}

/** The arcade preferences the open world honours (the player sets them once, in Settings). */
export type ArcadeLook = { sound: boolean; still: boolean; effects: number; music: number; shake: boolean };

/** ARCADE_PREFS in src/lib/arcade/arcade.ts (kept as a literal so this module stays light; a test checks they match). */
export const ARCADE_PREFS_KEY = "farshore-arcade-preferences-v1";

export function readArcadeLook(): ArcadeLook {
  // As in the arcade: the game's own Reduced motion switch decides; the OS only gives its starting value.
  const os = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const fallback: ArcadeLook = { sound: true, still: os, effects: 0.45, music: 0.24, shake: true };
  if (typeof localStorage === "undefined") return fallback;
  try {
    const v = JSON.parse(localStorage.getItem(ARCADE_PREFS_KEY) || "null") as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return fallback;
    const level = (x: unknown, d: number) => (typeof x === "number" && x >= 0 && x <= 1 ? x : d);
    return {
      sound: typeof v.sound === "boolean" ? v.sound : fallback.sound,
      still: typeof v.still === "boolean" ? v.still : os,
      effects: level(v.effects, fallback.effects),
      music: level(v.music, fallback.music),
      shake: v.shake !== false,
    };
  } catch {
    return fallback;
  }
}
