// FARSHORE's optical glass: the three material presets, the tier each device
// gets, and the lens each surface asks the engine (liquid-glass.js) for in
// each state. Pure TypeScript, so the rules are tested in node
// (tests/liquid-glass.test.mjs); the browser half is components/glass/liquid.tsx.
//
// Every option here is one the engine documents (liquid-glass.js DEFAULTS):
// refraction, bezel, curvature, chroma, blur, specular, specularWidth,
// lightAngle, mapScale. Nothing is invented on top of it.

export type GlassPreset = "crystal" | "frosted" | "readable";
/**
 * optical: real refraction (backdrop-filter: url(#lens), Chromium) with chroma.
 * light:   real refraction, no chroma and a coarser lens map (one displacement pass, not three).
 * frosted: the CSS fallback only, blur and saturate; what WebKit and Gecko always get.
 * solid:   no see-through glass at all: high contrast, or the device asks for less transparency.
 */
export type GlassTier = "optical" | "light" | "frosted" | "solid";
export type GlassState = "rest" | "hover" | "pressed" | "disabled" | "success";

export type LensOptics = {
  refraction: number;
  bezel: number;
  curvature: number;
  chroma: number;
  blur: number;
  specular: number;
  specularWidth: number;
  lightAngle: number;
  mapScale: number;
};

export type PresetSpec = LensOptics & {
  /** The plain backdrop-filter used before the lens map is ready, outside Chromium, and on the frosted tier. */
  fallback: string;
  /**
   * Panels only: the width (px) of the clear, curved rim that bends the scene.
   * Inside it a separate frost layer (.glass-frost, CSS blur) keeps text on a
   * calm field, so a big pane reads as thick glass: sharp lensing at the
   * edge, frosted in the middle. The engine's bezel is this band as a
   * fraction of the pane's half-size.
   */
  band?: number;
  /** Panels only: the frost of the centre field, CSS px. */
  frost?: number;
};

/**
 * CRYSTAL: controls. A dome over the whole button (wide bezel), a strong bend
 * at the rim, a bright lit edge, no frost: the scene stays sharp through it.
 * FROSTED: dialogs and conversation. A thin curved rim (narrow bezel) around
 * a flat, frosted centre, so the edge bends the painting and text in the
 * middle sits on a calm field. Starts from the lg-lens brief: refraction 46,
 * bezel 0.1, curvature 4, chroma 0.5, blur 2, specular 0.25, with more frost
 * for reading.
 * READABLE: charts and HUDs. The same thin rim, gentler, and the most frost.
 */
export const PRESETS: Record<GlassPreset, PresetSpec> = {
  crystal: { refraction: 16, bezel: 0.8, curvature: 3, chroma: 0.18, blur: 0, specular: 0.6, specularWidth: 1.5, lightAngle: -120, mapScale: 0, fallback: "blur(6px) saturate(150%)" },
  frosted: { refraction: 40, bezel: 0.1, curvature: 4, chroma: 0.5, blur: 1, specular: 0.25, specularWidth: 2, lightAngle: -120, mapScale: 0, fallback: "blur(22px) saturate(145%)", band: 22, frost: 18 },
  readable: { refraction: 18, bezel: 0.1, curvature: 4, chroma: 0, blur: 1, specular: 0.2, specularWidth: 1.5, lightAngle: -120, mapScale: 0, fallback: "blur(16px) saturate(125%)", band: 14, frost: 16 },
};

/** How the lens answers the pointer: stronger when hovered, strongest when pressed, almost flat when disabled. */
export const STATE_REFRACTION: Record<GlassState, number> = { rest: 1, hover: 1.4, pressed: 1.85, disabled: 0.35, success: 1.6 };

/** At most this many surfaces refract at once; any more get the frosted fallback. */
export const LENS_BUDGET = 28;

/** The device's tier, from the graphics setting (lib/cinema/quality.ts) and the accessibility settings. */
export function glassTier(quality: "cinematic" | "balanced" | "lite", o: { contrast?: boolean; lessTransparency?: boolean } = {}): GlassTier {
  if (o.contrast || o.lessTransparency) return "solid";
  return quality === "lite" ? "frosted" : quality === "balanced" ? "light" : "optical";
}

/** True when the tier draws a real lens. */
export const refracts = (tier: GlassTier) => tier === "optical" || tier === "light";

/**
 * The lens for one surface. `room` is the distance (px) from the surface to the
 * nearest edge of the window: the rim never bends in more than that, because
 * past the window there is nothing to bend in, only black.
 */
export function lensFor(preset: GlassPreset, tier: GlassTier, state: GlassState = "rest", room = Infinity, size?: { width: number; height: number }, moving = false): LensOptics {
  const p = PRESETS[preset];
  const light = tier === "light";
  // Chroma is three displacement passes, not one. Over a moving scene every lens is redrawn every frame, so
  // only the control under the pointer (or a right answer) splits colour; over a still scene every lens does.
  const split = !light && state !== "disabled" && (!moving || state === "hover" || state === "pressed" || state === "success");
  const reach = Math.max(4, Math.floor(room) - 2);
  return {
    refraction: Math.round(Math.min(p.refraction * STATE_REFRACTION[state], reach) * 10) / 10,
    bezel: p.band && size ? bandBezel(p.band, size.width, size.height) : p.bezel,
    curvature: p.curvature,
    chroma: split ? p.chroma : 0,
    blur: light ? Math.round(p.blur * 0.6) : p.blur,
    specular: p.specular,
    specularWidth: p.specularWidth,
    lightAngle: p.lightAngle,
    mapScale: light ? 1 : p.mapScale,
  };
}

/** A rim band (px) as the engine's bezel: a fraction of the pane's half-size, two decimals (each value is a new lens map). */
export function bandBezel(band: number, width: number, height: number): number {
  const half = Math.min(width, height) / 2;
  return half > 0 ? Math.min(0.6, Math.max(0.03, Math.round((band / half) * 100) / 100)) : 0.1;
}

/**
 * How far the lens layer reaches past the surface on every side. The engine's
 * filter output is clipped to its layer's box, and a convex rim draws in what
 * lies up to refraction * (1 + chroma) beyond the edge, so the layer must
 * reach that far for the rim to bend real pixels; and no further, because
 * every pixel of the layer is filtered every frame the scene behind moves.
 * Controls reach as far as their hover bend (a press bends further for a
 * moment, into the edge); panels as far as their rest bend, which the room
 * to the window's edge may already have cut.
 */
export function bleedFor(preset: GlassPreset, tier: GlassTier, room = Infinity, refraction = PRESETS[preset].refraction, chroma = PRESETS[preset].chroma): number {
  const reach = Math.max(4, Math.floor(room) - 2);
  const bend = Math.min(refraction * (preset === "crystal" ? STATE_REFRACTION.hover : 1), reach);
  return Math.min(preset === "frosted" ? 48 : 28, Math.ceil(bend * (1 + (tier === "light" ? 0 : chroma))) + 2);
}

/** A corner radius as the engine wants it: px, never more than half the shorter side. */
export function lensRadius(css: string, width: number, height: number): number {
  const half = Math.min(width, height) / 2;
  const v = parseFloat(css);
  if (!Number.isFinite(v)) return 0;
  return Math.min(half, css.trim().endsWith("%") ? (v / 100) * Math.min(width, height) : v);
}

/** The distance from a box to the nearest window edge. */
export function roomIn(rect: { left: number; top: number; right: number; bottom: number }, width: number, height: number): number {
  return Math.min(rect.left, rect.top, width - rect.right, height - rect.bottom);
}
