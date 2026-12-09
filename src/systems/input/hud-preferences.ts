import { useSyncExternalStore } from "react";
import { uiSound } from "../../lib/audio/ui-bus";
import type { UiSound } from "../../lib/audio/voyage-audio";

export const HUD_SETTINGS_KEY = "farshore-hud-preferences-v1";
export type Visibility = "expanded" | "compact" | "contextual" | "hidden";
export type GlyphStyle = "auto" | "generic" | "xbox" | "playstation";
export interface HudPreferences {
  visibility: Visibility;
  position: "auto" | "left" | "right";
  scale: number;
  opacity: number;
  highlight: number;
  animation: number;
  glyphs: GlyphStyle;
  sensitivity: number;
  minimize: boolean;
  prompts: boolean;
  sound: boolean;
}

export const defaultHud: HudPreferences = {
  visibility: "expanded", position: "auto", scale: 100, opacity: 53, highlight: 65, animation: 100,
  glyphs: "auto", sensitivity: 50, minimize: true, prompts: true, sound: true,
};
let prefs: HudPreferences | undefined;
const listeners = new Set<() => void>();
const getDefault = () => defaultHud;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function getHudPreferences(): HudPreferences {
  if (prefs) return prefs;
  if (typeof window === "undefined") return defaultHud;
  try {
    const raw = JSON.parse(localStorage.getItem(HUD_SETTINGS_KEY) ?? "null");
    const choice = <T extends string>(key: keyof HudPreferences, values: readonly T[], fallback: T) =>
      values.includes(raw?.[key]) ? raw[key] as T : fallback;
    const number = (key: "scale" | "opacity" | "highlight" | "animation" | "sensitivity", min = 0, max = 100) => {
      const value = raw?.[key];
      return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : defaultHud[key];
    };
    const bool = (key: "minimize" | "prompts" | "sound") => typeof raw?.[key] === "boolean" ? raw[key] : defaultHud[key];
    prefs = {
      visibility: choice("visibility", ["expanded", "compact", "contextual", "hidden"], defaultHud.visibility),
      position: choice("position", ["auto", "left", "right"], defaultHud.position),
      glyphs: choice("glyphs", ["auto", "generic", "xbox", "playstation"], defaultHud.glyphs),
      scale: number("scale", 80, 135), opacity: number("opacity"), highlight: number("highlight"), animation: number("animation"),
      sensitivity: number("sensitivity"), minimize: bool("minimize"), prompts: bool("prompts"), sound: bool("sound"),
    };
  } catch { prefs = defaultHud; }
  return prefs;
}

export function setHudPreferences(update: Partial<HudPreferences>) {
  prefs = { ...getHudPreferences(), ...update };
  try { localStorage.setItem(HUD_SETTINGS_KEY, JSON.stringify(prefs)); } catch { /* The current session still uses the preference. */ }
  for (const listener of listeners) listener();
}
export const useHudPreferences = () => useSyncExternalStore(subscribe, getHudPreferences, getDefault);
export function hudSound(name: UiSound) { if (getHudPreferences().sound) uiSound(name); }
