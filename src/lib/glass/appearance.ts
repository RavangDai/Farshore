export const GLASS_APPEARANCE_KEY = "farshore-glass-appearance-v1";

export const GLASS_CONTROLS = {
  frost: "Frost intensity",
  transparency: "Glass transparency",
  refraction: "Optical refraction",
  reflections: "Edge reflections",
} as const;

export type GlassAppearance = Record<keyof typeof GLASS_CONTROLS, number>;

export const GLASS_APPEARANCES = {
  clear: { label: "Clear", values: { frost: 20, transparency: 85, refraction: 80, reflections: 70 } },
  frosted: { label: "Frosted", values: { frost: 55, transparency: 64, refraction: 64, reflections: 62 } },
  deep: { label: "Deep Frost", values: { frost: 95, transparency: 25, refraction: 32, reflections: 42 } },
} satisfies Record<string, { label: string; values: GlassAppearance }>;

export const DEFAULT_GLASS_APPEARANCE = GLASS_APPEARANCES.frosted.values;

export function readGlassAppearance(): GlassAppearance {
  try {
    const raw = JSON.parse(localStorage.getItem(GLASS_APPEARANCE_KEY) ?? "null");
    const keys = Object.keys(GLASS_CONTROLS) as (keyof GlassAppearance)[];
    const appearance = { ...DEFAULT_GLASS_APPEARANCE };
    for (const key of keys) {
      const value = raw?.[key];
      if (typeof value === "number" && Number.isFinite(value)) appearance[key] = Math.round(Math.max(0, Math.min(100, value)));
    }
    return appearance;
  } catch {
    return DEFAULT_GLASS_APPEARANCE;
  }
}
