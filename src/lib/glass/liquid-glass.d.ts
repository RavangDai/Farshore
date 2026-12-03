// Types for the vendored liquid-glass.js v1.0.0 (MIT): only what its documented API exports.

export type GlassOptics = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  refraction: number;
  bezel: number;
  curvature: number;
  ior: number;
  invert: boolean;
  chroma: number;
  blur: number;
  specular: number;
  specularWidth: number;
  lightAngle: number;
  mapScale: number;
};

export type GlassOptions = Partial<GlassOptics> & {
  mode?: "content" | "backdrop";
  fit?: boolean;
  clip?: boolean;
  fallback?: string;
  sync?: boolean;
  hidden?: boolean;
};

export type Glass = {
  update(next?: Partial<GlassOptics> & { hidden?: boolean }): void;
  flush(): void;
  readonly params: GlassOptics;
  readonly filterId: string;
  destroy(): void;
};

export type Spring = {
  set(next: number, options?: { immediate?: boolean }): void;
  readonly value: number;
  readonly target: number;
  stop(): void;
};

export const DEFAULTS: Readonly<GlassOptics>;
export const engine: "blink" | "webkit" | "gecko" | "unknown";
export const reducedMotion: { matches: boolean };
export function createGlass(target: HTMLElement, options?: GlassOptions): Glass;
export function createSpring(initial: number, onUpdate: (value: number, velocity: number) => void, options?: { stiffness?: number; damping?: number; mass?: number }): Spring;
export function renderLensMap(options?: Partial<GlassOptics>, scale?: number): { canvas: HTMLCanvasElement; width: number; height: number; scale: number };
