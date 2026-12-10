// The open world's link to React: a small external store.
//
// The simulation never renders React. It writes a snapshot here only when
// something the HUD shows has actually changed (a new location, a prompt, a
// discovery, a few-degree turn of the compass), so a running world costs
// React nothing per frame. Components read it with useSyncExternalStore.

import type { WorldProfile } from "../progress/profile.ts";
import type { DialogueView } from "../../../systems/dialogue/dialogue.ts";
import type { ShipChoice } from "../../../systems/ship/ship.ts";

export type WorldPhase = "booting" | "loading" | "opening" | "playing" | "paused" | "error";

/** A panel that takes the mouse (the pointer is released while it is open). */
export type PanelKind = "inventory" | "dialogue" | "shop" | "shipyard";

export type PanelMessage = { ok: boolean; text: string; at: number } | null;

export type ShopView = { merchant: string; tab: "buy" | "sell"; selected: string | null; message: PanelMessage };

export type ShipyardView = { tab: "overview" | "upgrades" | "sails" | "hull" | "name" | "repair"; preview: ShipChoice | null; message: PanelMessage; orbit: boolean };

export type TravelView = { from: string; to: string; toName: string; line: string };

export type ChallengeView = { id: string; title: string; text: string; seconds: number | null; best: number | null; done: boolean };

export type LoadStage = { id: string; label: string; done: number; total: number };

export type WorldToast = { id: number; kind: "discovery" | "relic" | "objective" | "notice" | "complete"; title: string; text?: string };

export type WorldPrompt = { id: string; label: string; blocked?: string };

export type ObjectiveView = { id: string; title: string; steps: { id: string; label: string; done: boolean }[]; complete: boolean };

export type ReadingView = { title: string; text: string } | null;

export type MapLandmark = { id: string; name: string; icon: string; at: [number, number] };

export type WorldStats = {
  backend: string;
  renderer: string;
  fps: number;
  frameMs: number;
  drawCalls: number;
  meshes: number;
  activeMeshes: number;
  triangles: number;
  loadMs: number;
  scale: number;
  position: [number, number, number];
  velocity: [number, number, number];
  grounded: boolean;
  animation: string;
  physicsMs: number;
  preset: string;
};

export type WorldSnapshot = {
  phase: WorldPhase;
  stages: LoadStage[];
  error: string | null;
  backend: string | null;
  fallbackReason: string | null;
  /** Degrees, 0 = north, clockwise. Rounded to 2 degrees. */
  heading: number;
  location: { id: string; name: string; epithet: string } | null;
  /** Briefly true when the location title should be shown large. */
  locationFresh: number;
  prompt: WorldPrompt | null;
  /** 0-1, or null when stamina is full and the HUD hides it. */
  stamina: number | null;
  staminaExhausted: boolean;
  toasts: WorldToast[];
  objective: ObjectiveView | null;
  reading: ReadingView;
  lamp: "none" | "off" | "on";
  cameraMode: "explore" | "shoulder";
  pointerLocked: boolean;
  mapOpen: boolean;
  discovered: string[];
  player: { x: number; z: number; yaw: number };
  stats: WorldStats | null;
  saveState: "idle" | "saving" | "saved" | "failed";
  /** The opening film's overlay: the title and the line under it. */
  film: { title: boolean; line: string | null } | null;
  /** The island seen from above (a data URL) and the half-width in metres it covers. */
  mapImage: { url: string; span: number } | null;
  devOverlay: boolean;
  preset: "low" | "medium" | "high" | "cinematic";
  presetChoice: "auto" | "low" | "medium" | "high" | "cinematic";
  detectedPreset: "low" | "medium" | "high" | "cinematic";
  loadMs: number;
  completed: boolean;
  regionName: string;
  /** The places on the map (all of them; undiscovered ones are drawn unnamed). */
  landmarks: MapLandmark[];
  /** Confirmation that this island's progress was cleared (the page reloads). */
  restarting: boolean;
  /** Development: the collision shapes are drawn. */
  colliders: boolean;
  regionId: string;
  /** The traveller's profile as last published (wallet, pack, ship, ledger). */
  profile: WorldProfile | null;
  /** The last change to the wallet (the HUD pulses it). */
  walletPulse: { delta: number; at: number } | null;
  panel: PanelKind | null;
  dialogue: DialogueView | null;
  shop: ShopView | null;
  shipyard: ShipyardView | null;
  /** Sailing between regions: the travel screen over the loading. */
  travel: TravelView | null;
  challenge: ChallengeView | null;
};

export function initialSnapshot(): WorldSnapshot {
  return {
    phase: "booting",
    stages: [],
    error: null,
    backend: null,
    fallbackReason: null,
    heading: 0,
    location: null,
    locationFresh: 0,
    prompt: null,
    stamina: null,
    staminaExhausted: false,
    toasts: [],
    objective: null,
    reading: null,
    lamp: "none",
    cameraMode: "explore",
    pointerLocked: false,
    mapOpen: false,
    discovered: [],
    player: { x: 0, z: 0, yaw: 0 },
    stats: null,
    saveState: "idle",
    film: null,
    mapImage: null,
    devOverlay: false,
    preset: "medium",
    presetChoice: "auto",
    detectedPreset: "medium",
    loadMs: 0,
    completed: false,
    regionName: "",
    landmarks: [],
    restarting: false,
    colliders: false,
    regionId: "",
    profile: null,
    walletPulse: null,
    panel: null,
    dialogue: null,
    shop: null,
    shipyard: null,
    travel: null,
    challenge: null,
  };
}

export class WorldStore {
  private snapshot: WorldSnapshot = initialSnapshot();
  private listeners = new Set<() => void>();
  private toastId = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  get = () => this.snapshot;

  /** Replace the fields that changed; listeners run only if one did. */
  set(patch: Partial<WorldSnapshot>) {
    let changed = false;
    for (const key of Object.keys(patch) as (keyof WorldSnapshot)[]) {
      if (!Object.is(this.snapshot[key], patch[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  stage(id: string, label: string, done: number, total: number) {
    const stages = this.snapshot.stages.slice();
    const i = stages.findIndex(s => s.id === id);
    const next = { id, label, done, total };
    if (i >= 0) stages[i] = next;
    else stages.push(next);
    this.set({ stages });
  }

  toast(kind: WorldToast["kind"], title: string, text?: string, ms = 5200) {
    const toast = { id: ++this.toastId, kind, title, text };
    this.set({ toasts: [...this.snapshot.toasts.slice(-2), toast] });
    window.setTimeout(() => this.set({ toasts: this.snapshot.toasts.filter(t => t.id !== toast.id) }), ms);
  }
}
