// A region's own systems, beside the shared runtime: the people of a town,
// their conversations, shops and the shipyard. The runtime stays generic
// (terrain, hero, camera, save, prompt, HUD); a region that needs more
// registers a controller factory, which the runtime boots after the hero and
// drives every frame.
//
// The controller is handed the runtime itself (its scene, physics, hero,
// camera, store, audio and profile session are public) and the region's
// build output. It reports loading progress through `report`.

import type { InteractableDef } from "../../../world/types.ts";
import type { RegionBuild } from "../../../world/regions/forgotten-shore/build.ts";
import type { WorldRuntime } from "./world-runtime.ts";

/** Something that moves and can be spoken to (or used): offered to the prompt this frame. */
export type ControllerCandidate = { id: string; label: string; x: number; y: number; z: number; radius: number; facing?: number; blocked?: string };

export interface RegionController {
  /** Interaction candidates this frame (people, moving things). */
  candidates(): readonly ControllerCandidate[];
  /** E on one of this controller's candidates. */
  interact(id: string): void;
  /** A static interactable of the region was used: true when the controller handled it (no reading panel). */
  use?(def: InteractableDef, first: boolean): boolean;
  /** Every frame (also while a panel is open; not while paused). */
  update(dt: number): void;
  /** Escape inside one of the controller's panels: step back; false closes the panel. */
  back(): boolean;
  /** The runtime closed the controller's panel (Escape at the top, travel, pause). */
  closed(): void;
  /** The camera, while the controller holds it (a conversation's two-shot): true when it placed the camera this frame. */
  camera?(dt: number): boolean;
  /** Development counters for the overlay and the reports. */
  stats?(): Record<string, number | string>;
  dispose(): void;
}

export type ControllerFactory = {
  /** Manifest ids the controller needs downloaded with the region (counted in the loading bar). */
  assets: readonly string[];
  create(runtime: WorldRuntime, build: RegionBuild, report: (label: string, done: number, total: number) => void): Promise<RegionController>;
};
