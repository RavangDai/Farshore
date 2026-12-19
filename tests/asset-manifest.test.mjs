import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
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

// M3 atlases A and B: twenty sprites assembled from one painting each (scripts/build-sprite-atlas.mjs).
const M3_ATLAS_A = ["odysseus-stand", "odysseus-run", "odysseus-leap", "lotus", "ship", "cyclops", "boulder", "brazier", "wind-compass"];
const M3_ATLAS_B = ["cauldron", "potion", "lyre", "siren", "scylla-head", "whirlpool", "driftwood", "raft", "lightning", "bow", "axe-target"];

test("atlases A and B are built from the M3 originals, which keep their C2PA provenance", () => {
  for (const [atlas, ids] of [["art.png", M3_ATLAS_A], ["art 2.png", M3_ATLAS_B]]) for (const id of ids) {
    const meta = built[id];
    assert.equal(meta.atlas, atlas, `${id} is cut from the assembled atlas`);
    assert.match(meta.original ?? "", /^art-src\/m3\/sprites\/[a-z-]+\.png$/, `${id} names its painting`);
    const png = readFileSync(new URL(`../${meta.original}`, import.meta.url));
    assert.equal(png.subarray(1, 4).toString("latin1"), "PNG", `${meta.original} is a PNG`);
    // The original as delivered: its C2PA manifest chunk is still there (a re-encode would drop it).
    assert.ok(png.includes(Buffer.from("caBX", "latin1")), `${meta.original} keeps its C2PA chunk`);
  }
  for (const id of ["sailor", "maze-wall", "wind-bag"]) assert.equal(built[id].atlas, "art.png (2026-11)", `${id} keeps its 2026-11 cut`);
  assert.equal(built.shield.atlas, "art 2.png (2026-11)", "the shield keeps its 2026-11 cut");
});

test("the strait's ship is Kael's: its sail comes from the M3 ship, and the reference's hero is painted out", () => {
  const sail = built["ship-sail"], hull = built["ship-hull"];
  // The scene draws both layers at the reference's boxes, so the repaint keeps them.
  assert.deepEqual(sail.box, [239, 317, 472, 584]);
  assert.deepEqual(hull.box, [22, 264, 683, 844]);
  assert.equal(sail.repaint, "art-src/m3/sprites/farshore-side.png", "the sail is Kael's ship's sail, warped onto the reference's");
  const png = readFileSync(new URL(`../${sail.repaint}`, import.meta.url));
  assert.ok(png.includes(Buffer.from("caBX", "latin1")), "the M3 ship painting keeps its C2PA chunk");
  assert.match(hull.paintedOut ?? "", /hero/, "the reference's hero is painted out of the deck");
  // Kael stands there instead, from his M3 sprite.
  assert.ok(TRIAL_ASSETS.scylla.sprites.includes("odysseus-stand"));
  assert.ok(!TRIAL_ASSETS.lotus.sprites.includes("odysseus-lotus"), "the Lotus trial no longer loads the 2026-11 hero");
});

/** Long, thin, vertical runs of opaque pixels between x0 and x1 (fractions of the width): a harp's strings. Their centres, as fractions. */
async function verticalStrings(file, x0 = 0.24, x1 = 0.76) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const A = (x, y) => data[(y * w + x) * 4 + 3];
  const thin = [];
  for (let x = Math.round(w * x0); x <= Math.round(w * x1); x++) {
    // Rows where this column is opaque inside a run no wider than 2 % of the width.
    let rows = 0;
    for (let y = 0; y < h; y++) {
      if (A(x, y) < 128) continue;
      let l = x, r = x;
      while (l > 0 && A(l - 1, y) >= 128) l--;
      while (r < w - 1 && A(r + 1, y) >= 128) r++;
      if (r - l + 1 <= w * 0.02) rows++;
    }
    if (rows > h * 0.35) thin.push(x);
  }
  const groups = [];
  for (const x of thin) {
    const g = groups[groups.length - 1];
    if (g && x - g[g.length - 1] <= 2) g.push(x);
    else groups.push([x]);
  }
  return groups.map(g => (g[0] + g[g.length - 1]) / 2 / w);
}

test("the rhythm trial's four lanes are the Wayharp's four painted strings", async () => {
  const harp = SPRITE_POINTS.lyre;
  // The painting has exactly four strings, evenly spaced.
  const painted = await verticalStrings(fileURLToPath(new URL("../art-src/m3/sprites/wayharp.png", import.meta.url)));
  assert.equal(painted.length, 4, `the Wayharp is painted with ${painted.length} strings`);
  assert.equal(harp.strings.length, 4, "one lane per string");
  // The lanes sit where the strings are: the same spacing, string for string.
  const rel = xs => xs.slice(1).map((x, i) => (x - xs[i]) / (xs[3] - xs[0]));
  rel(harp.strings).forEach((d, i) => assert.ok(Math.abs(d - rel(painted)[i]) < 0.02, `gap ${i}: lanes ${d.toFixed(3)}, painting ${rel(painted)[i].toFixed(3)}`));
  // The built sprite has its painted strings taken out, so the drawn lanes are the only strings.
  const left = await verticalStrings(fileURLToPath(publicFile(spriteUrl("lyre"))));
  assert.equal(left.length, 0, `the built Wayharp still shows ${left.length} painted strings`);
  assert.ok(harp.top < harp.bottom && harp.bottom < 0.85, "the strings run from the yoke down to the soundbox");
});

test("the measured sprite points lie on their sprites, and Kael's poses share one scale", () => {
  const inside = (p, id) => assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1, `${id} point ${JSON.stringify(p)}`);
  for (const [id, points] of Object.entries(SPRITE_POINTS)) {
    assert.ok(SPRITES[id], `${id} is a sprite`);
    for (const value of Object.values(points)) {
      if (typeof value === "number") assert.ok(value > 0 && value <= 1, `${id} fraction ${value}`);
      else if (Array.isArray(value)) value.forEach(p => (typeof p === "number" ? assert.ok(p >= 0 && p <= 1, `${id} fraction ${p}`) : inside(p, id)));
      else if ("w" in value) assert.ok(value.x >= 0 && value.y >= 0 && value.x + value.w <= 1 && value.y + value.h <= 1, `${id} box`);
      else inside(value, id);
    }
  }
  assert.equal(kaelPoseScale("odysseus-stand"), 1);
  // A crouched leap and a running stride stand lower than Kael upright, never taller.
  assert.ok(kaelPoseScale("odysseus-run") < 1 && kaelPoseScale("odysseus-run") > 0.75);
  assert.ok(kaelPoseScale("odysseus-leap") < kaelPoseScale("odysseus-run") && kaelPoseScale("odysseus-leap") > 0.6);
});
