// The rigged characters and motion library: every file is the one the
// manifest records (bytes and sha256), carries a licence on the allowlist,
// fits the download budget, and has what the motion engine asks of it:
// every clip a profile or warden activity can play, and every bone the rig
// drives. Read straight from each GLB's JSON chunk, no three.js needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { EXTRA_IDLE_CLIPS, MOTION_ASSETS, MOTION_URL, RIG_BONES } from "../src/engine/animation/assets.ts";
import { PROFILES, profileClips } from "../src/engine/animation/profiles.ts";
import { COAT_BONES, SCABBARD_BONE } from "../src/engine/animation/coat-dynamics.ts";
import { PEOPLE_ASSETS } from "../src/world/regions/ithaca/people.ts";
import { PROLOGUE_ASSETS } from "../src/campaign/prologue/layout.ts";

const root = join(import.meta.dirname, "..");
const manifest = JSON.parse(readFileSync(join(root, "public/assets/asset-manifest.json"), "utf8"));
const fileOf = url => join(root, "public", url);

/** A GLB's JSON chunk. */
function gltfJson(url) {
  const bytes = readFileSync(fileOf(url));
  assert.equal(bytes.toString("latin1", 0, 4), "glTF", `${url} is a GLB`);
  const length = bytes.readUInt32LE(12);
  assert.equal(bytes.toString("latin1", 16, 20), "JSON", `${url} starts with its JSON chunk`);
  return JSON.parse(bytes.subarray(20, 20 + length).toString("utf8"));
}

/** Triangles across every primitive (indexed, or three vertices each). */
function triangles(json) {
  let n = 0;
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) n += (p.indices !== undefined ? json.accessors[p.indices].count : json.accessors[p.attributes.POSITION].count) / 3;
  return n;
}

const MiB = 1024 * 1024;

test("every manifest file exists, unchanged, under an allowed licence", () => {
  assert.ok(manifest.assets.length >= 7);
  const allowed = new Set(manifest.licencesAllowed);
  for (const a of manifest.assets) {
    assert.ok(existsSync(fileOf(a.url)), `${a.url} exists`);
    const bytes = readFileSync(fileOf(a.url));
    assert.equal(bytes.length, a.bytes, `${a.id} size matches the manifest`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), a.sha256, `${a.id} sha256 matches the manifest`);
    assert.ok(allowed.has(a.licence), `${a.id} licence ${a.licence} is allowed`);
    assert.ok(a.sources.length > 0, `${a.id} names its sources`);
    for (const s of a.sources) {
      assert.ok(allowed.has(s.licence), `${a.id} source ${s.file} is ${s.licence}`);
      assert.ok(/^https:\/\//.test(s.page) && /^https:\/\//.test(s.download), `${a.id} source ${s.file} links its page and download`);
    }
    if (a.licence === "CC0-1.0") assert.equal(a.attributionRequired, false);
    assert.ok(a.modifications.length > 0, `${a.id} records what was changed`);
  }
});

test("every file a trial loads is in the manifest, and the downloads fit the budget", () => {
  // Vessaline and the textures her costume shares are the crossing cast's (scripts/cast), with a manifest of their own.
  const cast = JSON.parse(readFileSync(join(root, "public/assets/characters/cast/cast-manifest.json"), "utf8")).assets;
  const byUrl = new Map([...manifest.assets, ...cast].map(a => [a.url, a]));
  for (const [trial, urls] of Object.entries(MOTION_ASSETS)) {
    let bytes = 0;
    for (const url of urls) {
      assert.ok(byUrl.has(url), `${trial} loads ${url}, which the manifest records`);
      bytes += byUrl.get(url).bytes;
    }
    // The glasshouse has the one villain seen at arm's length.
    const budget = trial === "circe" ? 3.4 : 2.5;
    assert.ok(bytes <= budget * MiB, `${trial} downloads ${(bytes / MiB).toFixed(2)} MiB of characters and motion (budget ${budget})`);
  }
  // The arcade's own characters keep their budget; the Harbor of Ithaca's townspeople
  // (loaded only by the open world, on the way into Ithaca) and The Odyssey's Prologue cast
  // (loaded only by /journey) have theirs. A file a trial also loads stays on the arcade's side.
  const byId = new Map(manifest.assets.map(a => [a.id, a]));
  const trialUrls = new Set(Object.values(MOTION_ASSETS).flat());
  const town = new Set(PEOPLE_ASSETS);
  const campaignOnly = new Set(PROLOGUE_ASSETS.filter(id => !trialUrls.has(byId.get(id)?.url)));
  const arcade = manifest.assets.filter(a => !town.has(a.id) && !campaignOnly.has(a.id)).reduce((sum, a) => sum + a.bytes, 0);
  assert.ok(arcade <= 4.5 * MiB, `the arcade's 3D assets total ${(arcade / MiB).toFixed(2)} MiB (budget 4.5)`);
  let prologue = 0;
  for (const id of PROLOGUE_ASSETS) {
    assert.ok(byId.has(id), `the Prologue loads ${id}, which the manifest records`);
    prologue += byId.get(id).bytes;
  }
  assert.ok(prologue <= 4.5 * MiB, `the Prologue's cast and combat clips download ${(prologue / MiB).toFixed(2)} MiB (budget 4.5)`);
  let ithaca = 0;
  for (const id of PEOPLE_ASSETS) {
    assert.ok(byId.has(id), `Ithaca loads ${id}, which the manifest records`);
    ithaca += byId.get(id).bytes;
  }
  assert.ok(ithaca <= 7 * MiB, `Ithaca's townspeople download ${(ithaca / MiB).toFixed(2)} MiB (budget 7)`);
});

test("character triangle counts match the manifest and stay in budget", () => {
  for (const a of manifest.assets.filter(a => a.kind === "character")) {
    const n = triangles(gltfJson(a.url));
    assert.equal(n, a.triangles, `${a.id} triangle count matches the manifest`);
    assert.ok(n <= (a.id.endsWith("-lod1") ? 16000 : 35000), `${a.id} has ${n} triangles`);
  }
});

test("every character carries every bone the rig drives", () => {
  for (const a of manifest.assets.filter(a => a.kind === "character")) {
    const json = gltfJson(a.url);
    assert.ok(json.skins?.length, `${a.id} is skinned`);
    const joints = new Set(json.skins.flatMap(s => s.joints.map(j => json.nodes[j].name)));
    for (const name of Object.values(RIG_BONES)) assert.ok(joints.has(name), `${a.id} has bone ${name}`);
  }
});

test("Kael is the hero: his own coat and gear, the bones that swing them, inside his budget", () => {
  const full = manifest.assets.find(a => a.id === "character.odysseus");
  const lod = manifest.assets.find(a => a.id === "character.odysseus-lod1");
  assert.equal(full.builtBy, "scripts/build-kael.mjs");
  assert.equal(lod.builtBy, "scripts/build-kael.mjs");
  // The primary model's budget, and a lighter level of detail for the garden and crowds.
  assert.ok(full.triangles <= 15000, `Kael has ${full.triangles} triangles (budget 15,000)`);
  assert.ok(lod.triangles <= full.triangles * 0.5, `Kael's LOD1 has ${lod.triangles} triangles`);
  for (const a of [full, lod]) {
    const json = gltfJson(a.url);
    const joints = new Set(json.skins.flatMap(s => s.joints.map(j => json.nodes[j].name)));
    for (const name of [...Object.values(COAT_BONES).flat(), SCABBARD_BONE, "sword_hilt_l", "buckler_l"]) assert.ok(joints.has(name), `${a.id} has bone ${name}`);
    const materials = new Set(json.materials.map(m => m.name));
    for (const name of ["MI_Kael_Cloth", "MI_Kael_Coat", "MI_Kael_Gear", "MI_Kael_Wayglass", "MI_Kael_HairStreak"]) assert.ok(materials.has(name), `${a.id} has ${name}`);
    // No cape and no old outfit: the red cape and the Ranger's linen and bronze are gone.
    assert.ok(!json.nodes.some(n => /cape/i.test(n.name ?? "")), `${a.id} has no cape`);
    assert.ok(!materials.has("MI_Ranger"), `${a.id} does not wear the Ranger outfit`);
    // Physically based throughout: textured, and nothing mirror-glossy but the Wayglass' glass.
    for (const m of json.materials) {
      const pbr = m.pbrMetallicRoughness ?? {};
      if (m.name !== "MI_Kael_Wayglass") assert.ok((pbr.roughnessFactor ?? 1) >= 0.3 || pbr.metallicRoughnessTexture, `${a.id} ${m.name} is not glossy plastic`);
    }
  }
});

test("the motion library has every clip the profiles and warden activities ask for", () => {
  const json = gltfJson(MOTION_URL);
  const clips = new Map(json.animations.map(a => [a.name, a.extras ?? {}]));
  const wanted = new Set(EXTRA_IDLE_CLIPS);
  for (const profile of Object.values(PROFILES)) for (const clip of profileClips(profile)) wanted.add(clip);
  for (const clip of wanted) assert.ok(clips.has(clip), `motion library has ${clip}`);
  // Locomotion clips carry their stride, which keeps the feet planted at any speed.
  for (const profile of Object.values(PROFILES)) {
    for (const clip of profile.locomotion) {
      const extras = clips.get(clip);
      assert.equal(extras.loop, true, `${clip} loops`);
      assert.ok(extras.metresPerCycle > 0.5, `${clip} records metres per cycle`);
    }
  }
  // Animation only: no meshes ride along in the clip file.
  assert.equal(json.meshes, undefined);
});
