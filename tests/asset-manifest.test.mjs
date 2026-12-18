import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SPRITES, SPRITE_POINTS, TRIAL_ASSETS, cinematicUrl, environmentPreviewUrl, environmentUrl, kaelPoseScale, spriteUrl, trialUrls } from "../src/lib/assets/manifest.ts";

const publicFile = path => new URL(`../public${path}`, import.meta.url);
const built = JSON.parse(readFileSync(new URL("../public/assets/farshore/sprites.json", import.meta.url), "utf8"));
const TRIALS = ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"];

test("every sprite in the manifest was built, at the size the manifest states", () => {
  for (const [id, meta] of Object.entries(SPRITES)) {
    assert.ok(existsSync(publicFile(spriteUrl(id))), `${id} file`);
    assert.ok(built[id], `${id} in sprites.json`);
    assert.equal(built[id].folder, meta.folder, `${id} folder`);
    assert.equal(built[id].w, meta.w, `${id} width`);
    assert.equal(built[id].h, meta.h, `${id} height`);
  }
  const fromReference = Object.keys(built).filter(id => built[id].source).length;
  assert.equal(Object.keys(SPRITES).length - fromReference, 24, "the two atlases hold 24 sprites");
  const lotus = Object.keys(built).filter(id => built[id].source?.startsWith("e6a230f9")).length;
  const scylla = Object.keys(built).filter(id => built[id].source === "Odysseus shields against Scylla.png");
  assert.equal(lotus, 9, "nine Lotus-Eaters cutouts come from their target reference");
  assert.equal(scylla.length, 10, "ten Scylla & Charybdis layers come from theirs");
  for (const id of ["scylla-0", "scylla-1", "scylla-2", "scylla-3", "scylla-4", "scylla-5"]) assert.ok(scylla.includes(id), `${id}: six distinct heads`);
  assert.equal(fromReference, lotus + scylla.length);
});

test("every trial has its plate, its preview and its cinematic, and only known sprites", () => {
  for (const trial of TRIALS) {
    assert.ok(existsSync(publicFile(environmentUrl(trial))), `${trial} plate`);
    assert.ok(existsSync(publicFile(environmentPreviewUrl(trial))), `${trial} preview`);
    assert.ok(existsSync(publicFile(cinematicUrl(trial))), `${trial} cinematic`);
    for (const id of TRIAL_ASSETS[trial].sprites) assert.ok(SPRITES[id], `${trial} uses ${id}`);
    assert.equal(trialUrls(trial)[0], environmentUrl(trial), "the plate loads first");
  }
});

// M3 atlas A: nine sprites assembled from one painting each (scripts/build-sprite-atlas.mjs).
const M3_ATLAS_A = ["odysseus-stand", "odysseus-run", "odysseus-leap", "lotus", "ship", "cyclops", "boulder", "brazier", "wind-compass"];

test("atlas A is built from the M3 originals, which keep their C2PA provenance", () => {
  for (const id of M3_ATLAS_A) {
    const meta = built[id];
    assert.equal(meta.atlas, "art.png", `${id} is cut from the assembled atlas`);
    assert.match(meta.original ?? "", /^art-src\/m3\/sprites\/[a-z-]+\.png$/, `${id} names its painting`);
    const png = readFileSync(new URL(`../${meta.original}`, import.meta.url));
    assert.equal(png.subarray(1, 4).toString("latin1"), "PNG", `${meta.original} is a PNG`);
    // The original as delivered: its C2PA manifest chunk is still there (a re-encode would drop it).
    assert.ok(png.includes(Buffer.from("caBX", "latin1")), `${meta.original} keeps its C2PA chunk`);
  }
  for (const id of ["sailor", "maze-wall", "wind-bag"]) assert.equal(built[id].atlas, "art.png (2026-11)", `${id} keeps its 2026-11 cut`);
});

test("the measured sprite points lie on their sprites, and Kael's poses share one scale", () => {
  const inside = (p, id) => assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1, `${id} point ${JSON.stringify(p)}`);
  for (const [id, points] of Object.entries(SPRITE_POINTS)) {
    assert.ok(SPRITES[id], `${id} is a sprite`);
    for (const value of Object.values(points)) {
      if (Array.isArray(value)) value.forEach(p => inside(p, id));
      else if ("w" in value) assert.ok(value.x >= 0 && value.y >= 0 && value.x + value.w <= 1 && value.y + value.h <= 1, `${id} box`);
      else inside(value, id);
    }
  }
  assert.equal(kaelPoseScale("odysseus-stand"), 1);
  // A crouched leap and a running stride stand lower than Kael upright, never taller.
  assert.ok(kaelPoseScale("odysseus-run") < 1 && kaelPoseScale("odysseus-run") > 0.75);
  assert.ok(kaelPoseScale("odysseus-leap") < kaelPoseScale("odysseus-run") && kaelPoseScale("odysseus-leap") > 0.6);
});
