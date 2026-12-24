// The crossing's cast (scripts/cast): every body stands on the game's skeleton
// with its face morphs, the costumes leave their textures to the shared set,
// the crew are light enough to seat sixteen of them, and the arcade image keeps them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GALE_HANDS, GALE_HANDS_LOW, GALE_KAEL, GALE_ROWERS, GALE_ROWERS_FAR, galeHands, galeRowers, voyageAssetUrls } from "../src/lib/story/voyage-assets.ts";
import { voyageBudget } from "../src/lib/story/voyage-quality.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The JSON chunk of a .glb file. */
function glbJson(url) {
  const bytes = readFileSync(path.join(root, "public", url));
  assert.equal(bytes.toString("latin1", 0, 4), "glTF", url);
  return JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
}

const sailor = glbJson("/assets/characters/sailor.glb");
const jointNames = doc => doc.skins[0].joints.map(i => doc.nodes[i].name);
const primitives = doc => doc.meshes.flatMap(mesh => mesh.primitives.map(p => ({ mesh, p })));
const triangles = doc => primitives(doc).reduce((n, { p }) => n + doc.accessors[p.indices].count / 3, 0);

test("the cast stands on the game's skeleton, under the armature that refits the hips", () => {
  const reference = jointNames(sailor);
  for (const url of [GALE_KAEL, ...GALE_ROWERS, ...GALE_HANDS]) {
    const doc = glbJson(url);
    assert.equal(doc.skins.length, 1, `${url}: skins`);
    const names = jointNames(doc);
    assert.deepEqual(names.slice(0, reference.length), reference, `${url}: joint order`);
    assert.ok(doc.nodes.some(n => n.name === "CastArmature"), `${url}: armature`);
    assert.ok(doc.meshes.some(m => m.extras?.targetNames?.includes("Blink")), `${url}: no Blink morph`);
    for (const name of ["Squint", "Concern", "MouthOpen", "Smile"]) assert.ok(doc.meshes.some(m => m.extras?.targetNames?.includes(name)), `${url}: no ${name} morph`);
    assert.ok(doc.meshes.some(m => m.extras?.targetNames?.includes("LookLeft")), `${url}: the eyes cannot turn`);
  }
});

test("costume materials carry no textures (the crossing shares one set) and vertex colour only where it tints", () => {
  for (const url of [GALE_KAEL, ...GALE_ROWERS, ...GALE_HANDS]) {
    const doc = glbJson(url);
    for (const material of doc.materials) {
      if (!material.name.startsWith("cast-")) continue;
      assert.equal(material.pbrMetallicRoughness?.baseColorTexture, undefined, `${url}: ${material.name} has a texture`);
      assert.equal(material.normalTexture, undefined, `${url}: ${material.name} has a normal map`);
    }
    for (const { mesh, p } of primitives(doc)) {
      const name = doc.materials[p.material].name;
      assert.ok(p.attributes.TEXCOORD_0 !== undefined, `${url}: ${mesh.name} lost its UVs`);
      if (!name.startsWith("cast-")) assert.equal(p.attributes.COLOR_0, undefined, `${url}: ${mesh.name} is tinted`);
    }
  }
});

test("the crew are light enough to seat: rowers for the benches, the hands closer, Kael whole", () => {
  const budget = [...GALE_ROWERS.map(url => [url, 40_000]), ...GALE_HANDS.map(url => [url, 52_000]), [GALE_KAEL, 130_000]];
  for (const [url, limit] of budget) {
    const n = triangles(glbJson(url));
    assert.ok(n <= limit, `${url}: ${n} triangles (budget ${limit})`);
  }
});

test("the small tiers seat the far rowers: under half the triangles, the same skeleton, no morphs to work", () => {
  assert.deepEqual([galeRowers("low"), galeRowers("medium")], [GALE_ROWERS_FAR, GALE_ROWERS_FAR]);
  assert.deepEqual([galeRowers("high"), galeRowers("cinematic")], [GALE_ROWERS, GALE_ROWERS]);
  const reference = jointNames(sailor);
  GALE_ROWERS_FAR.forEach((url, i) => {
    const doc = glbJson(url), near = glbJson(GALE_ROWERS[i]);
    assert.deepEqual(jointNames(doc).slice(0, reference.length), reference, `${url}: joint order`);
    assert.ok(triangles(doc) <= 15_000 && triangles(doc) < triangles(near) * 0.5, `${url}: ${triangles(doc)} triangles`);
    assert.ok(doc.meshes.every(m => m.primitives.every(p => !p.targets)), `${url} carries morphs`);
  });
  const medium = voyageAssetUrls("cyclops", "aeolus"), cinematic = voyageAssetUrls("cyclops", "aeolus", "cinematic"), low = voyageAssetUrls("cyclops", "aeolus", "low");
  for (const url of GALE_ROWERS) assert.ok(!medium.includes(url) && cinematic.includes(url), url);
  for (const url of GALE_HANDS) assert.ok(medium.includes(url) && !low.includes(url), url);
  for (const url of GALE_HANDS_LOW) assert.ok(low.includes(url) && !medium.includes(url), url);
});

test("the low tier still seats the hands the scripted shots show, far-detail", () => {
  assert.ok(voyageBudget("low", "aeolus").hands);
  assert.deepEqual([galeHands("low"), galeHands("medium")], [GALE_HANDS_LOW, GALE_HANDS]);
  const reference = jointNames(sailor);
  assert.deepEqual(GALE_HANDS_LOW.map(url => url.match(/([a-z]+)-far\.glb$/)[1]), ["helmsman", "rigger", "navigator", "lookout"]);
  GALE_HANDS_LOW.forEach((url, i) => {
    const doc = glbJson(url), near = glbJson(GALE_HANDS[i]);
    assert.deepEqual(jointNames(doc).slice(0, reference.length), reference, `${url}: joint order`);
    assert.ok(triangles(doc) <= 26_000 && triangles(doc) < triangles(near) * 0.6, `${url}: ${triangles(doc)} triangles`);
  });
});

test("the arcade image keeps the cast", () => {
  const docker = readFileSync(path.join(root, "Dockerfile"), "utf8");
  assert.match(docker, /! -path 'characters\/cast\/\*'/);
});
