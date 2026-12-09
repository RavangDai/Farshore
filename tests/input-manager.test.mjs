import assert from "node:assert/strict";
import { test } from "node:test";
import { bindingProblem, keyboardCode, keysFor } from "../src/systems/input/bindings.ts";
import { InputManager, padDown } from "../src/systems/input/manager.ts";
import { profiles } from "../src/systems/input/profiles.ts";

function session(profile = "cyclops") {
  const events = [];
  const input = new InputManager(profile);
  const options = { context: "play", onAction: (...event) => events.push(event) };
  input.configure(options);
  return { input, options, events };
}

test("resolves a physical keyboard code first and falls back to readable legacy keys", () => {
  assert.equal(keyboardCode({ key: "z", code: "KeyW" }), "KeyW");
  assert.equal(keyboardCode({ key: "w", code: "" }), "KeyW");
  assert.equal(keyboardCode({ key: "Up", code: "Unidentified" }), "ArrowUp");
  assert.equal(keyboardCode({ key: " " }), "Space");
});

test("keeps two movement inputs active and preserves alternate physical keys independently", () => {
  const { input, events } = session("lotus");
  input.press("KeyW", "up", "keyboard");
  input.press("KeyD", "right", "keyboard");
  input.press("ArrowUp", "up", "keyboard");
  assert.equal(input.axis("up", "down"), -1);
  assert.equal(input.axis("left", "right"), 1);
  input.release("KeyW");
  assert.equal(input.isHeld("up"), true);
  assert.equal(input.physicalHeld("KeyW"), false);
  assert.equal(input.physicalHeld("ArrowUp"), true);
  input.release("ArrowUp");
  assert.equal(input.isHeld("up"), false);
  assert.deepEqual(events, [["up", "pressed"], ["right", "pressed"], ["up", "released"]]);
});

test("debounces discrete actions across repeats and their aliases", () => {
  const { input, events } = session();
  input.press("Space", "jump", "keyboard");
  input.press("Space", "jump", "keyboard");
  input.press("KeyW", "jump", "keyboard");
  input.release("KeyW");
  input.release("Space");
  assert.deepEqual(events, [["jump", "pressed"], ["jump", "released"]]);
});

test("cancels held actions on pause and rejects unsupported gameplay actions", () => {
  const { input, events, options } = session("bow");
  input.press("Space", "draw", "keyboard");
  input.press("KeyE", "hide", "keyboard");
  input.configure({ ...options, context: "pause" });
  input.release("Space");
  input.press("KeyW", "up", "keyboard");
  input.press("Escape", "pause", "keyboard");
  assert.deepEqual(events, [["draw", "pressed"], ["draw", "cancelled"], ["pause", "pressed"]]);
  assert.equal(input.physicalHeld("Space"), false);
});

test("remapping is profile-scoped and reports key and browser conflicts", () => {
  const jump = profiles.cyclops.controls.find(control => control.action === "jump");
  const custom = { cyclops: { jump: { 0: "KeyJ" } } };
  assert.deepEqual(keysFor("cyclops", jump, custom), ["KeyJ", "KeyW", "ArrowUp"]);
  assert.deepEqual(keysFor("calypso", profiles.calypso.controls[0], custom), ["KeyW", "ArrowUp", "Space"]);
  assert.match(bindingProblem("cyclops", "jump", 0, "KeyD", custom), /shift right/);
  assert.match(bindingProblem("cyclops", "jump", 0, "ArrowUp", custom), /already assigned/);
  assert.match(bindingProblem("cyclops", "jump", 0, "KeyF", custom), /fullscreen/);
  assert.match(bindingProblem("cyclops", "jump", 0, "F11", custom), /choose a letter/i);
  assert.equal(bindingProblem("cyclops", "jump", 0, "KeyJ", {}), "");
});

test("standard-mapped gamepads use a configurable dead zone and release hysteresis", () => {
  const pad = { mapping: "standard", axes: [0, -0.40], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
  assert.equal(padDown(pad, "up", 50, false), false);
  assert.equal(padDown(pad, "up", 50, true), true);
  assert.equal(padDown(pad, "up", 100, false), true);
  pad.buttons[13].pressed = true;
  pad.buttons[0].pressed = true;
  assert.equal(padDown(pad, "down", 0, false), true);
  assert.equal(padDown(pad, "b0", 50, false), true);
  assert.equal(padDown({ ...pad, mapping: "" }, "b0", 50, false), false);
});

test("all game profiles have unique, supported keys and retain the restore shortcut", () => {
  for (const [id, profile] of Object.entries(profiles)) {
    const keys = profile.controls.flatMap(control => keysFor(id, control, {}));
    assert.equal(new Set(keys).size, keys.length, id);
    assert.ok(keys.includes("KeyH"), id);
    assert.ok(keys.includes("Escape"), id);
    assert.equal(profile.controls.find(control => control.action === "pause").pad, "b9", id);
  }
});
