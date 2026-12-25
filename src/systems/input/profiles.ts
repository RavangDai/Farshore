import type { TrialId } from "../../lib/arcade/arcade.ts";

export type ProfileId = TrialId | "blind-cave" | "lotus-race" | "lotus-hunt" | "open-world" | "odyssey";
export type PadControl = `b${number}` | "up" | "down" | "left" | "right";
export type Action = "up" | "down" | "left" | "right" | "jump" | "slide" | "sail" | "row" | "draw" | "steady" | "hide" | "note1" | "note2" | "note3" | "note4" | "timingEarlier" | "timingLater" | "swap" | "third" | "hunter1" | "hunter2" | "hunter3" | "pause" | "fullscreen" | "toggleControls" | "inspector"
  | "sprint" | "crouch" | "interact" | "torch" | "camera" | "map" | "inventory" | "attack" | "block" | "dodge";

export interface Control {
  action: Action;
  label: string;
  keys: readonly string[];
  pad?: PadControl;
  essential?: boolean;
  fixed?: boolean;
}

interface ControlProfile {
  title: string;
  controls: readonly Control[];
  pointer?: { label: string; kind: "aim" | "click" };
  tone?: "bronze" | "lotus";
  side?: "left" | "right";
}

const control = (action: Action, label: string, keys: string[], pad?: PadControl, essential = false): Control =>
  ({ action, label, keys, pad, essential });
const left = (label = "Move left", extra: string[] = []) => control("left", label, ["KeyA", "ArrowLeft", ...extra], "left", true);
const right = (label = "Move right", extra: string[] = []) => control("right", label, ["KeyD", "ArrowRight", ...extra], "right", true);
const up = (label = "Move up", extra: string[] = []) => control("up", label, ["KeyW", "ArrowUp", ...extra], "up", true);
const down = (label = "Move down") => control("down", label, ["KeyS", "ArrowDown"], "down", true);
const move = () => [up(), left(), down(), right()];
const pause = control("pause", "Pause / resume", ["Escape"], "b9");
const fullscreen = { ...control("fullscreen", "Fullscreen", ["KeyF"]), fixed: true };
const toggle = { ...control("toggleControls", "Show or collapse controls", ["KeyH"]), fixed: true };
export const inspectorControl = { ...control("inspector", "Cycle AI Insights", ["F3"]), fixed: true };
const profile = (title: string, controls: Control[], options: Omit<ControlProfile, "title" | "controls"> = {}, full = true): ControlProfile =>
  ({ title, ...options, controls: [...controls, pause, ...(full ? [fullscreen] : []), toggle] });

export const profiles: Record<ProfileId, ControlProfile> = {
  cyclops: profile("Deepshepherd’s Hollow", [left("Shift left"), right("Shift right"),
    control("jump", "Leap", ["Space", "KeyW", "ArrowUp"], "b0", true),
    control("slide", "Slide", ["KeyS", "ArrowDown"], "b1", true)], { tone: "bronze", side: "left" }),
  lotus: profile("Hushbloom Garden", move(), { tone: "lotus", side: "right" }),
  aeolus: profile("Gale Reaches", [left("Steer left", ["KeyW", "ArrowUp"]), right("Steer right", ["KeyS", "ArrowDown"]), control("sail", "Hold for full sail", ["Space"], "b0", true)], { side: "left" }),
  circe: profile("Glass Conservatory", [up("Creep forward"), left("Creep left"), down("Creep back"), right("Creep right"),
    control("sprint", "Hold to run", ["ShiftLeft", "ShiftRight"], "b5", true),
    control("interact", "Take · free · hide", ["Space", "KeyE"], "b0", true)], { pointer: { label: "Drag to look around", kind: "click" }, side: "left" }),
  sirens: profile("Choir Narrows", [
    control("note1", "Red string", ["KeyA", "Digit1", "Numpad1"], "b2", true),
    control("note2", "Blue string", ["KeyS", "Digit2", "Numpad2"], "b0", true),
    control("note3", "Green string", ["KeyD", "Digit3", "Numpad3"], "b3", true),
    control("note4", "Gold string", ["KeyF", "Digit4", "Numpad4"], "b1", true),
    control("timingEarlier", "Timing −10 ms", ["BracketLeft"], "b4"),
    control("timingLater", "Timing +10 ms", ["BracketRight"], "b5"),
  ], { pointer: { label: "Tap a string on the beat", kind: "click" }, side: "right" }, false),
  scylla: profile("Gullet Strait", [up("Raise shield"), down("Lower shield"),
    control("row", "Hold to row", ["Space"], "b0", true)], { side: "right" }),
  calypso: profile("Driftwreck Crossing", [up("Hop forward", ["Space"]), left("Hop left"), down("Hop back"), right("Hop right")], { side: "left" }),
  bow: profile("Hall of Twelve Rings", [up("Aim high"), left("Aim left"), down("Aim low"), right("Aim right"),
    control("draw", "Hold to draw · release to shoot", ["Space"], "b0", true),
    control("steady", "Hold for fine aim", ["ShiftLeft", "ShiftRight"], "b4")], { pointer: { label: "Aim · hold click to draw", kind: "aim" }, side: "left" }),
  "blind-cave": profile("Blind Grid Tactics", [...move(), control("hide", "Hide among the mossgoats", ["Space"], "b0", true)], { tone: "bronze", pointer: { label: "Select an adjacent tile", kind: "click" } }),
  "lotus-race": profile("Rescue Race", move(), { tone: "lotus", side: "right" }),
  "lotus-hunt": profile("Warden Hunt", [...move(), control("swap", "Switch hunter", ["Tab", "KeyQ"], "b2", true),
    control("third", "Summon / dismiss hunter", ["Space"], "b0", true),
    control("hunter1", "Select first hunter", ["Digit1", "Numpad1"]), control("hunter2", "Select second hunter", ["Digit2", "Numpad2"]),
    control("hunter3", "Select third hunter", ["Digit3", "Numpad3"])], { tone: "lotus", side: "right" }),
  // The open world (Farshore 2.0 Phase 3). The mouse turns the camera (pointer lock); F is the oil
  // lamp, so fullscreen is not bound here. Crouch toggles: holding Ctrl with W would close the tab.
  "open-world": profile("The Open World", [up("Move forward"), left("Move left"), down("Move back"), right("Move right"),
    control("sprint", "Sprint", ["ShiftLeft", "ShiftRight"], "b10", true),
    control("jump", "Jump", ["Space"], "b0", true),
    control("crouch", "Crouch (toggle)", ["KeyC", "ControlLeft"], "b1"),
    control("interact", "Interact", ["KeyE"], "b2", true),
    control("torch", "Lamp", ["KeyF"], "b3"),
    control("camera", "Camera view", ["KeyV"], "b11"),
    control("map", "Map", ["KeyM"], "b8"),
    control("inventory", "Pack and coin", ["KeyI"], "b5")], { tone: "bronze", pointer: { label: "Look around", kind: "aim" }, side: "right" }, false),
  // The Journey campaign: the open world's movement plus the sword and shield. With the pointer
  // locked the left button strikes and the right button holds the shield; J, K and Q do the same.
  odyssey: profile("The Journey", [up("Move forward"), left("Move left"), down("Move back"), right("Move right"),
    control("sprint", "Sprint", ["ShiftLeft", "ShiftRight"], "b10", true),
    control("jump", "Jump", ["Space"], "b0", true),
    control("interact", "Interact", ["KeyE"], "b2", true),
    control("attack", "Strike (left mouse)", ["KeyJ"], "b7", true),
    control("block", "Shield, hold (right mouse)", ["KeyK"], "b6", true),
    control("dodge", "Dodge roll", ["KeyQ", "AltLeft"], "b1", true),
    control("crouch", "Crouch (toggle)", ["KeyC"]),
    control("camera", "Camera view", ["KeyV"], "b11")], { tone: "bronze", pointer: { label: "Look around", kind: "aim" }, side: "right" }, false),
};

export const directions: Partial<Record<Action, readonly [number, number]>> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
};

export const systemAction = (action: Action) =>
  action === "pause" || action === "fullscreen" || action === "toggleControls" || action === "inspector";
