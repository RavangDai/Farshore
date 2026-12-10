// The open world's rules that do not need a renderer: the objective in any
// order, interactions and their requirements, the save format and its
// validation, places and checkpoints, the one-prompt picker, and the world's
// asset manifest (licence, size and checksum of every file it ships).

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { FORGOTTEN_SHORE } from "../src/world/regions/forgotten-shore/region.ts";
import { WORLD_SAVE_VERSION, WorldProgress, landmarkAt, nearestCheckpoint, parseWorldSave, pickInteractable } from "../src/engine/world/progress/progress.ts";
import { ARCADE_PREFS_KEY, DEFAULT_WORLD_PREFS, PRESET_BUDGET, parseWorldPreferences } from "../src/engine/world/settings/world-preferences.ts";
import { ARCADE_PREFS } from "../src/lib/arcade/arcade.ts";

const region = FORGOTTEN_SHORE;
const PLACES = ["shipwreck", "grove", "temple", "watchtower", "cave"];

function finish(order) {
  const p = new WorldProgress(region);
  for (const step of order) {
    if (step.startsWith("@")) p.discover(step.slice(1));
    else assert.ok(p.interact(step), `${step} could be done`);
  }
  return p;
}

test("Echoes of the Shore completes in any order, and is stamped once", () => {
  const a = finish(["@shipwreck", "@grove", "@temple", "temple.inscription", "temple.relic", "@watchtower", "watchtower.survey", "@cave", "cave.token"]);
  const b = finish(["@cave", "cave.token", "@watchtower", "watchtower.survey", "@temple", "temple.inscription", "temple.relic"]);
  for (const p of [a, b]) {
    const view = p.objective();
    assert.equal(view.title, "Echoes of the Shore");
    assert.ok(view.complete, view.steps.filter(s => !s.done).map(s => s.id).join());
    assert.equal(p.checkComplete(1000), true);
    assert.equal(p.checkComplete(2000), false, "completion is stamped once");
    assert.equal(p.completedAt, 1000);
  }
  const partial = finish(["@temple", "temple.inscription"]);
  assert.equal(partial.objective().complete, false);
  assert.equal(partial.checkComplete(), false);
  assert.equal(partial.objective().steps.find(s => s.id === "explore").done, false, "one place is not three");
});

test("the owl waits for the inscription; one-off things are spent; the lamp lights when taken", () => {
  const p = new WorldProgress(region);
  const blocked = p.availability("temple.relic");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "blocked");
  assert.equal(blocked.text, "Read the inscription first");
  assert.equal(p.interact("temple.relic"), false);
  assert.equal(p.interact("temple.inscription"), true);
  assert.equal(p.interact("temple.inscription"), false, "repeatable, but only the first time is new");
  assert.equal(p.availability("temple.inscription").ok, true, "a repeatable text can be read again");
  assert.equal(p.interact("temple.relic"), true);
  assert.deepEqual(p.availability("temple.relic"), { ok: false, reason: "spent" });
  assert.equal(p.lamp, "none");
  p.interact("cave.lamp");
  assert.equal(p.lamp, "on");
  assert.equal(p.discover("nowhere"), false, "unknown places are not discovered");
  assert.equal(p.discover("grove"), true);
  assert.equal(p.discover("grove"), false);
});

test("a save round-trips, and a bad or edited one is cleaned rather than trusted", () => {
  const p = finish(["@shipwreck", "@temple", "temple.inscription", "temple.relic", "@cave", "cave.lamp"]);
  p.checkpoint = "temple";
  p.playSeconds = 321.6;
  p.openingSeen = true;
  p.lamp = "off";
  const save = p.toSave([18.234, 12.5, 30.1], 1.23456, 5000);
  assert.equal(save.version, WORLD_SAVE_VERSION);
  assert.equal(save.region, "forgotten-shore");
  assert.deepEqual(parseWorldSave(JSON.parse(JSON.stringify(save)), region), save);
  const back = new WorldProgress(region);
  back.restore(save);
  assert.deepEqual(back.toSave([18.234, 12.5, 30.1], 1.23456, 5000), save);

  assert.equal(parseWorldSave(null, region), null);
  assert.equal(parseWorldSave({ ...save, version: 99 }, region), null, "another format version");
  assert.equal(parseWorldSave({ ...save, region: "ithaca" }, region), null, "another island");

  const edited = parseWorldSave({ ...save, discovered: ["temple", "atlantis", 7], interacted: ["temple.relic", "made.up"], lamp: "on", checkpoint: "olympus", position: [9999, 1, 0], playSeconds: -4 }, region);
  assert.deepEqual(edited.discovered, ["temple"]);
  assert.deepEqual(edited.interacted, [], "the owl without its inscription is dropped");
  assert.equal(edited.lamp, "none", "no lamp without having taken it");
  assert.equal(edited.checkpoint, region.spawn.id);
  assert.equal(edited.position[0], region.spawn.at[0]);
  assert.ok(Number.isNaN(edited.position[1]), "a bad position falls back to the checkpoint, height found on load");
  assert.equal(edited.playSeconds, 0);
});

test("places: the landmark you stand in, and the nearest checkpoint", () => {
  for (const l of region.landmarks) assert.equal(landmarkAt(region, l.at[0], l.at[1])?.id, l.id, `${l.id} centre`);
  assert.equal(landmarkAt(region, 0, 120), null, "out at sea");
  assert.deepEqual(region.landmarks.map(l => l.id).sort(), [...PLACES].sort(), "the five places of the brief");
  assert.equal(nearestCheckpoint(region, 60, -8).id, "watchtower");
  assert.equal(nearestCheckpoint(region, -62, 6).id, "cave");
  for (const c of region.checkpoints) assert.ok(region.landmarks.some(l => l.id === c.landmark), `${c.id} names a place`);
  for (const i of region.interactables) {
    assert.ok(region.landmarks.some(l => l.id === i.landmark), `${i.id} names a place`);
    for (const r of i.requires ?? []) assert.ok(region.interactables.some(x => x.id === r), `${i.id} requires a real thing`);
  }
  for (const s of region.objective.steps) {
    const w = s.when;
    if ("discovered" in w) assert.ok(PLACES.includes(w.discovered), s.id);
    if ("interacted" in w) assert.ok(region.interactables.some(i => i.id === w.interacted), s.id);
  }
});

test("one prompt: the nearest thing in reach, in front and in sight, without flicker", () => {
  const all = () => true;
  const a = { id: "a", x: 0, y: 1, z: 2, radius: 2.5, facing: 60 };
  const b = { id: "b", x: 0, y: 1, z: 1.6, radius: 2.5, facing: 60 };
  const me = { x: 0, y: 1.2, z: 0, yaw: 0 };
  assert.equal(pickInteractable([a, b], me, null, all), "b", "the nearer one");
  assert.equal(pickInteractable([a, b], me, null, id => id !== "b"), "a", "not through a wall");
  assert.equal(pickInteractable([a], { ...me, yaw: Math.PI }, null, all), null, "not behind you");
  assert.equal(pickInteractable([a], { ...me, z: -1 }, null, all), null, "out of reach");
  assert.equal(pickInteractable([{ ...a, y: 6 }], me, null, all), null, "not on the floor above");
  // Hysteresis: the current one is kept a little past its edge, and against a slightly nearer rival.
  assert.equal(pickInteractable([a], { ...me, z: -0.7 }, "a", all), "a");
  assert.equal(pickInteractable([a, { ...b, z: 1.85 }], me, "a", all), "a");
});

test("open-world preferences are clamped, and the world reads the arcade's own key", () => {
  assert.equal(ARCADE_PREFS_KEY, ARCADE_PREFS);
  assert.deepEqual(parseWorldPreferences({}), DEFAULT_WORLD_PREFS);
  const p = parseWorldPreferences({ preset: "ultra", sensitivity: 40, distance: 0, invertY: "yes" });
  assert.equal(p.preset, "auto");
  assert.equal(p.sensitivity, 3);
  assert.equal(p.distance, 2.5);
  assert.equal(p.invertY, false);
  for (const tier of ["low", "medium", "high", "cinematic"]) assert.ok(PRESET_BUDGET[tier], tier);
  assert.ok(PRESET_BUDGET.low.grass < PRESET_BUDGET.cinematic.grass);
});

test("every open-world asset is on disk, matches its size and checksum, and carries an allowed licence", () => {
  const manifest = JSON.parse(readFileSync(new URL("../public/assets/world/world-manifest.json", import.meta.url), "utf8"));
  const allowed = new Set(manifest.licencesAllowed);
  assert.ok(manifest.assets.length > 20);
  const ids = new Set();
  for (const a of manifest.assets) {
    assert.ok(!ids.has(a.id), `${a.id} listed once`);
    ids.add(a.id);
    assert.ok(allowed.has(a.licence), `${a.id}: ${a.licence}`);
    assert.ok(Array.isArray(a.sources) && a.sources.length, `${a.id} has a source`);
    for (const s of a.sources) {
      assert.ok(allowed.has(s.licence), `${a.id} source licence ${s.licence}`);
      if (s.licence !== "project-original") assert.match(s.page ?? "", /^https:\/\//, `${a.id} source page`);
    }
    const file = new URL(`../public${a.url}`, import.meta.url);
    assert.ok(existsSync(file), `${a.url} exists`);
    const bytes = readFileSync(file);
    assert.equal(bytes.length, a.bytes, `${a.id} size`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), a.sha256, `${a.id} checksum`);
  }
});
