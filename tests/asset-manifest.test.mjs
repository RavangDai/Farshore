import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SPRITES, TRIAL_ASSETS, cinematicUrl, environmentPreviewUrl, environmentUrl, spriteUrl, trialUrls } from "../src/lib/assets/manifest.ts";
import { validQuestion } from "../src/lib/ai/oracle-cache.ts";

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

test("the Oracle cache keeps only checked, model-written questions", () => {
  const good = { id: "q1", question: "Who blinded Polyphemus?", options: ["Odysseus", "Ajax", "Achilles", "Hector"], answer: 0, explanation: "Odysseus did.", source: { id: "s1" }, retrieval: { chosen: [] } };
  assert.equal(validQuestion(good), true);
  assert.equal(validQuestion({ ...good, mock: true }), false, "test-mode questions are never cached");
  assert.equal(validQuestion({ ...good, options: ["a", "b", "c"] }), false, "four options");
  assert.equal(validQuestion({ ...good, answer: 4 }), false, "answer among the options");
  assert.equal(validQuestion({ ...good, source: undefined }), false, "a cited source");
  assert.equal(validQuestion(null), false);
});
