// Builds the open world's runtime assets (Farshore 2.0 Phase 3, The Forgotten Shore).
//
// Every source is CC0:
//   - Poly Haven textures (1k JPG: albedo, OpenGL normal, AO/roughness/metal) -> WebP,
//   - a Poly Haven sky (the 1k Radiance .hdr for image-based light, and the upper half of its
//     tonemapped panorama as the visible sky) -> .hdr + WebP,
//   - Poly Haven models (glTF 1k) -> simplified, WebP textures, joined into props.glb,
//   - the Quaternius Stylized Nature MegaKit (glTF) -> WebP textures, joined into nature.glb,
//   - the Havok physics WebAssembly from @babylonjs/havok (MIT), served locally.
//
// Downloads are cached under .tmp/asset-sources (git-ignored); the Quaternius kit is fetched by
// `python -I scripts/fetch-quaternius.py stylized-nature-megakit`. Output goes to
// public/assets/world/** with public/assets/world/world-manifest.json (bytes, sha256, licence,
// sources, modifications), which tests/world-assets.test.mjs checks.
//
// Run with:  node scripts/build-world-assets.mjs

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, simplify, textureCompress, weld, mergeDocuments, flatten } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE = path.join(ROOT, ".tmp", "asset-sources", "polyhaven");
const MEGAKIT = path.join(ROOT, ".tmp", "asset-sources", "quaternius", "stylized-nature-megakit", "x", "glTF");
const OUT = path.join(ROOT, "public", "assets", "world");
const UA = "FarshoreAssetBuild/1.0 (+https://polyhaven.com/license)";
const TODAY = new Date().toISOString().slice(0, 10);

const PH = (id, kind) => ({
  author: "Poly Haven",
  pack: `${id} (${kind})`,
  page: `https://polyhaven.com/a/${id}`,
  download: `https://api.polyhaven.com/files/${id}`,
  file: id,
  licence: "CC0-1.0",
});
const MEGAKIT_SOURCE = file => ({
  author: "Quaternius",
  pack: "Stylized Nature MegaKit (Standard)",
  page: "https://quaternius.com/packs/stylizednaturemegakit.html",
  download: "https://quaternius.itch.io/stylized-nature-megakit",
  file,
  licence: "CC0-1.0",
});

/** Surfaces: id -> Poly Haven texture, output size, and what it is for. */
const TEXTURES = [
  // Terrain layers read roughness from the albedo's alpha, so they ship no ARM map.
  { slug: "sand", id: "coast_sand_01", size: 1024, use: "Beach sand (terrain layer)", terrain: true },
  { slug: "meadow", id: "leafy_grass", size: 1024, use: "Meadow and grove ground (terrain layer)", terrain: true },
  { slug: "trail", id: "rocky_trail", size: 1024, use: "Footpaths (terrain layer)", terrain: true },
  { slug: "limestone", id: "rock_pitted_mossy", size: 1024, use: "Limestone cliffs and boulders (terrain layer, rocks)", terrain: true },
  { slug: "cave-rock", id: "rock_face", size: 1024, use: "Sea-cave walls" },
  { slug: "paving", id: "stone_pathway", size: 1024, use: "Temple approach and grove paving" },
  { slug: "marble", id: "marble_01", size: 1024, use: "Columns, altar, statue, relic plinth" },
  { slug: "ashlar", id: "white_sandstone_blocks_02", size: 1024, use: "Temple walls, steps, watchtower masonry" },
  { slug: "planks", id: "weathered_planks", size: 1024, use: "The wrecked boat, debris, torch shafts" },
  { slug: "linen", id: "rough_linen", size: 512, use: "Sail cloth and banners" },
  // Harbor of Ithaca (Phase 4).
  { slug: "cobble", id: "cobblestone_large_01", size: 1024, use: "Ithaca's streets and squares (terrain layer)", terrain: true },
  { slug: "plaster", id: "white_plaster_rough_02", size: 1024, use: "Ithaca's limewashed house walls" },
  { slug: "roof-tiles", id: "clay_roof_tiles_02", size: 1024, use: "Ithaca's terracotta roofs" },
  { slug: "quay", id: "seaworn_sandstone_brick", size: 1024, use: "Harbour quays, sea walls and terraces" },
  { slug: "deck", id: "wood_floor_deck", size: 1024, use: "Piers, the shipyard platforms and ship decks" },
];

/** The sky: a partly cloudy afternoon. */
const SKY = { id: "kloofendal_48d_partly_cloudy_puresky" };

/** Poly Haven models, each simplified to a triangle budget. */
const PH_MODELS = [
  { name: "rock_face_01", id: "rock_face_01", tris: 3200, use: "Cliff-foot boulders" },
  { name: "rock_face_02", id: "rock_face_02", tris: 3600, use: "Cliff-foot boulders" },
  { name: "rock_07", id: "rock_07", tris: 2400, use: "Beach and path boulders" },
  { name: "rock_09", id: "rock_09", tris: 2400, use: "Beach and path boulders" },
  { name: "driftwood", id: "dry_branches_medium_01", tris: 2200, use: "Driftwood on the beach" },
  { name: "bust", id: "marble_bust_01", tris: 5000, use: "The olive-grove shrine's marble bust" },
  { name: "fire_pit", id: "stone_fire_pit", tris: 3900, use: "Hearth stones under the braziers" },
  { name: "sorrel", id: "shrub_sorrel_01", tris: 3400, use: "Coastal ground cover" },
  { name: "fern", id: "fern_02", tris: 3000, use: "Cave-mouth and grove ferns" },
];

/** The Harbor of Ithaca's props (Phase 4): Poly Haven models, their own pack so the shore's stays as it is. */
const ITHACA_MODELS = [
  { name: "crate_a", id: "wooden_crate_01", tris: 1600, use: "Cargo crates on the quays and in the shipyard" },
  { name: "crate_b", id: "wooden_crate_02", tris: 1600, use: "Cargo crates" },
  { name: "barrel", id: "Barrel_01", tris: 1400, use: "Water and pitch barrels" },
  { name: "wine_barrel", id: "wine_barrel_01", tris: 2200, use: "The tavern's wine barrels" },
  { name: "basket", id: "wicker_basket_01", tris: 2400, use: "Market baskets, fish baskets" },
  { name: "vase_a", id: "ceramic_vase_01", tris: 1500, use: "Amphorae and market pottery" },
  { name: "vase_b", id: "ceramic_vase_02", tris: 1500, use: "Market pottery" },
  { name: "vase_c", id: "ceramic_vase_03", tris: 1500, use: "Market pottery" },
  { name: "vase_d", id: "ceramic_vase_04", tris: 1500, use: "Market pottery" },
  { name: "urn", id: "antique_ceramic_vase_01", tris: 2400, use: "Painted urns (the temple, the potter's stall)" },
  { name: "jug", id: "jug_01", tris: 1500, use: "Jugs on tables and stalls" },
  { name: "planter", id: "planter_pot_clay", tris: 1200, use: "Planters for herbs and bougainvillea" },
  { name: "brass_pot", id: "brass_pot_01", tris: 1500, use: "Bronze pots (the equipment stall, the hearth)" },
  { name: "goblets", id: "brass_goblets", tris: 1500, use: "Cups on the tavern tables" },
  { name: "lantern", id: "brass_diya_lantern", tris: 2000, use: "Bronze lanterns on the quays" },
  { name: "oil_lamp", id: "vintage_oil_lamp", tris: 1600, use: "Oil lamps (tavern, temple)" },
  { name: "pomegranate", id: "food_pomegranate_01", tris: 600, use: "Fruit on the stalls" },
  { name: "lemon", id: "lemon", tris: 500, use: "Fruit on the stalls" },
  { name: "apple", id: "food_apple_01", tris: 500, use: "Fruit on the stalls" },
  { name: "onion", id: "yellow_onion", tris: 500, use: "Vegetables on the stalls" },
  { name: "bowl", id: "wooden_bowl_01", tris: 1000, use: "Bowls (stalls, tavern)" },
  { name: "plate", id: "carved_wooden_plate", tris: 600, use: "Plates (tavern)" },
  { name: "table", id: "WoodenTable_01", tris: 952, use: "Tables (tavern, workshops)" },
  { name: "stool", id: "wooden_stool_01", tris: 1400, use: "Stools (tavern, market)" },
  { name: "bucket", id: "wooden_bucket_01", tris: 1200, use: "Buckets (docks, fountain)" },
  { name: "ladder", id: "wooden_ladder", tris: 1400, use: "Ladders against the scaffolding" },
  { name: "rowboat", id: "ship_pinnace", tris: 7000, use: "Fishing boats moored in the harbour" },
  { name: "shell", id: "lambis_shell", tris: 1200, use: "Shells on the fish stall and the memorial" },
  { name: "chest", id: "treasure_chest", tris: 3000, use: "The captain's chest aboard the ship" },
  { name: "lion_head", id: "lion_head", tris: 3500, use: "The agora fountain's spout" },
];

/** Quaternius MegaKit models (names kept). */
const KIT_MODELS = [
  "TwistedTree_1", "TwistedTree_2", "TwistedTree_3", "TwistedTree_4", "TwistedTree_5",
  "Pine_3", "Pine_5",
  "Bush_Common", "Bush_Common_Flowers",
  "Grass_Wispy_Short", "Grass_Wispy_Tall", "Grass_Common_Short", "Grass_Common_Tall",
  "Flower_3_Group", "Flower_4_Group", "Plant_1", "Plant_7", "Fern_1", "Clover_1",
  "Rock_Medium_1", "Rock_Medium_2", "Rock_Medium_3",
  "Pebble_Round_1", "Pebble_Round_2", "Pebble_Round_3", "Pebble_Round_4", "Pebble_Round_5",
  "RockPath_Round_Small_1", "RockPath_Round_Small_2", "RockPath_Round_Small_3", "RockPath_Round_Wide", "RockPath_Square_Wide",
];

const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const rel = p => "/" + path.relative(path.join(ROOT, "public"), p).split(path.sep).join("/");
const mkdir = p => fs.mkdirSync(p, { recursive: true });
const manifest = [];
const downloads = [];

async function fetchCached(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return fs.readFileSync(file);
  mkdir(path.dirname(file));
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": UA } });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      fs.writeFileSync(file, bytes);
      process.stdout.write(`  fetched ${path.basename(file)} (${(bytes.length / 1048576).toFixed(1)} MiB)\n`);
      return bytes;
    } catch (error) {
      if (attempt >= 3) throw new Error(`${url}: ${error.message}`);
      await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
}
async function filesOf(id) {
  const file = path.join(CACHE, id, "files.json");
  return JSON.parse((await fetchCached(`https://api.polyhaven.com/files/${id}`, file)).toString("utf8"));
}
function record(entry, file) {
  const bytes = fs.readFileSync(file);
  manifest.push({ ...entry, url: rel(file), bytes: bytes.length, sha256: sha256(bytes), licence: entry.licence ?? "CC0-1.0", attributionRequired: false });
}

// ------------------------------------------------------------------ textures
async function buildTextures() {
  const dir = path.join(OUT, "textures");
  mkdir(dir);
  for (const t of TEXTURES) {
    const files = await filesOf(t.id);
    const jpg = key => files[key]["1k"].jpg;
    const diff = await fetchCached(jpg("Diffuse").url, path.join(CACHE, t.id, "diff_1k.jpg"));
    const nor = await fetchCached(jpg("nor_gl").url, path.join(CACHE, t.id, "nor_gl_1k.jpg"));
    const arm = await fetchCached(jpg("arm").url, path.join(CACHE, t.id, "arm_1k.jpg"));
    downloads.push({ id: t.id, files: [jpg("Diffuse").url, jpg("nor_gl").url, jpg("arm").url] });
    const albedoFile = path.join(dir, `${t.slug}_albedo.webp`);
    const normalFile = path.join(dir, `${t.slug}_normal.webp`);
    const armFile = path.join(dir, `${t.slug}_arm.webp`);
    // The albedo carries roughness in its alpha: the terrain splat reads both from one texture.
    const rough = await sharp(arm).resize(t.size, t.size).extractChannel("green").toBuffer();
    await sharp(diff).resize(t.size, t.size).removeAlpha().joinChannel(rough).webp({ quality: 80, alphaQuality: 70 }).toFile(albedoFile);
    await sharp(nor).resize(t.size, t.size).webp({ quality: 88 }).toFile(normalFile);
    if (!t.terrain) await sharp(arm).resize(t.size / 2, t.size / 2).webp({ quality: 80 }).toFile(armFile);
    const base = { kind: "texture", sources: [PH(t.id, "texture")], use: t.use };
    record({ ...base, id: `texture.${t.slug}.albedo`, label: `${t.use}: albedo (roughness in alpha)`, modifications: [`1k JPG albedo resized to ${t.size}px; the AO/rough/metal map's roughness channel stored as alpha; WebP`] }, albedoFile);
    record({ ...base, id: `texture.${t.slug}.normal`, label: `${t.use}: OpenGL normal map`, modifications: [`1k OpenGL normal map resized to ${t.size}px; WebP`] }, normalFile);
    if (!t.terrain) record({ ...base, id: `texture.${t.slug}.arm`, label: `${t.use}: AO, roughness, metal`, modifications: [`1k ARM map resized to ${t.size / 2}px; WebP`] }, armFile);
  }
}

// ------------------------------------------------------------------ the sky
async function buildSky() {
  const dir = path.join(OUT, "hdri");
  mkdir(dir);
  const files = await filesOf(SKY.id);
  const hdrUrl = files.hdri["1k"].hdr.url, panoUrl = files.tonemapped.url;
  const hdr = await fetchCached(hdrUrl, path.join(CACHE, SKY.id, "sky_1k.hdr"));
  const pano = await fetchCached(panoUrl, path.join(CACHE, SKY.id, "tonemapped.jpg"));
  downloads.push({ id: SKY.id, files: [hdrUrl, panoUrl] });
  const hdrFile = path.join(dir, "sky_1k.hdr");
  fs.writeFileSync(hdrFile, hdr);
  // Only the upper hemisphere is ever seen above the sea; keep it at 4096 x 1024.
  const meta = await sharp(pano, { limitInputPixels: false }).metadata();
  const skyFile = path.join(dir, "sky_upper.webp");
  await sharp(pano, { limitInputPixels: false })
    .extract({ left: 0, top: 0, width: meta.width, height: Math.floor(meta.height / 2) })
    .resize(4096, 1024).webp({ quality: 84 }).toFile(skyFile);
  const sources = [PH(SKY.id, "HDRI")];
  record({ id: "sky.hdr", kind: "hdri", label: "Image-based light (1k Radiance HDR)", sources, use: "Environment light and reflections", modifications: ["Unchanged 1k .hdr"] }, hdrFile);
  record({ id: "sky.panorama", kind: "sky", label: "Visible sky dome", sources, use: "The sky above the horizon", modifications: ["Poly Haven's tonemapped 8k panorama: upper half only, resized to 4096 x 1024, WebP"] }, skyFile);
}

// ------------------------------------------------------------------ models
const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

async function readPolyHavenModel(id) {
  const files = await filesOf(id);
  const gltf = files.gltf["1k"].gltf;
  const dir = path.join(CACHE, id, "gltf");
  const main = path.join(dir, path.basename(new URL(gltf.url).pathname));
  await fetchCached(gltf.url, main);
  const urls = [gltf.url];
  for (const [relative, info] of Object.entries(gltf.include)) {
    await fetchCached(info.url, path.join(dir, relative));
    urls.push(info.url);
  }
  downloads.push({ id, files: urls });
  return io().read(main);
}

/** Names the scene's root `name` and leaves one root per model. */
function rootUnder(doc, name) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const holder = doc.createNode(name);
  for (const child of scene.listChildren()) { scene.removeChild(child); holder.addChild(child); }
  scene.addChild(holder);
  for (const material of doc.getRoot().listMaterials()) material.setName(`${name}:${material.getName()}`);
  return holder;
}

/** mergeDocuments() appends each source as its own scene and buffer: gather every root into one scene and one buffer. */
function joinScenesAndBuffers(doc) {
  const root = doc.getRoot();
  const [main, ...rest] = root.listScenes();
  for (const scene of rest) { for (const child of scene.listChildren()) { scene.removeChild(child); main.addChild(child); } scene.dispose(); }
  root.setDefaultScene(main);
  const [buffer, ...extra] = root.listBuffers();
  for (const accessor of root.listAccessors()) accessor.setBuffer(buffer);
  for (const b of extra) b.dispose();
}

function triangleCount(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const indices = p.getIndices();
    n += (indices ? indices.getCount() : p.getAttribute("POSITION").getCount()) / 3;
  }
  return n;
}

async function buildProps() {
  const dir = path.join(OUT, "props");
  mkdir(dir);
  const merged = new (await import("@gltf-transform/core")).Document();
  merged.createBuffer();
  const mods = [];
  const sources = [];
  for (const m of PH_MODELS) {
    const doc = await readPolyHavenModel(m.id);
    await doc.transform(flatten(), weld());
    const before = triangleCount(doc);
    const ratio = Math.min(1, m.tris / before);
    if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: false }));
    const after = triangleCount(doc);
    rootUnder(doc, m.name);
    mergeDocuments(merged, doc);
    sources.push(PH(m.id, "model"));
    mods.push(`${m.name}: ${m.id} simplified from ${before} to ${after} triangles (${m.use})`);
  }
  joinScenesAndBuffers(merged);
  await merged.transform(
    dedup(), prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 80 }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = path.join(dir, "props.glb");
  await io().write(file, merged);
  record({ id: "model.props", kind: "model", label: "Rocks, driftwood, bust, hearth stones and plants", sources, triangles: triangleCount(merged), use: "Scattered props", modifications: [...mods, "Joined into one GLB, one root node per model; textures resized to 512px WebP; meshopt-compressed"] }, file);
}

async function buildModelPack(models, file) {
  const merged = new (await import("@gltf-transform/core")).Document();
  merged.createBuffer();
  const mods = [];
  const sources = [];
  for (const m of models) {
    const doc = await readPolyHavenModel(m.id);
    // Rigged models (the pinnace) carry skins and animations a static prop does not need.
    for (const a of doc.getRoot().listAnimations()) a.dispose();
    for (const node of doc.getRoot().listNodes()) if (node.getSkin()) node.setSkin(null);
    for (const skin of doc.getRoot().listSkins()) skin.dispose();
    await doc.transform(flatten(), weld());
    const before = triangleCount(doc);
    const ratio = Math.min(1, m.tris / before);
    if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: false }));
    const after = triangleCount(doc);
    rootUnder(doc, m.name);
    mergeDocuments(merged, doc);
    sources.push(PH(m.id, "model"));
    mods.push(`${m.name}: ${m.id} simplified from ${before} to ${after} triangles (${m.use})`);
  }
  joinScenesAndBuffers(merged);
  await merged.transform(
    dedup(), prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 80 }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  await io().write(file, merged);
  return { sources, mods, triangles: triangleCount(merged) };
}

async function buildIthacaProps() {
  const dir = path.join(OUT, "props");
  mkdir(dir);
  const file = path.join(dir, "ithaca-props.glb");
  const { sources, mods, triangles } = await buildModelPack(ITHACA_MODELS, file);
  record({ id: "model.ithaca-props", kind: "model", label: "Harbor of Ithaca: cargo, pottery, food, furniture, lamps, boats", sources, triangles, use: "The Harbor of Ithaca's props (Phase 4)", modifications: [...mods, "Skins and animations removed; joined into one GLB, one root node per model; textures resized to 512px WebP; meshopt-compressed"] }, file);
}

async function buildNature() {
  const dir = path.join(OUT, "vegetation");
  mkdir(dir);
  if (!fs.existsSync(MEGAKIT)) throw new Error(`Missing ${MEGAKIT}: run python -I scripts/fetch-quaternius.py stylized-nature-megakit and unzip it into its x/ folder`);
  const merged = new (await import("@gltf-transform/core")).Document();
  merged.createBuffer();
  const greyed = new Map();
  for (const name of KIT_MODELS) {
    const doc = await io().read(path.join(MEGAKIT, `${name}.gltf`));
    // The twisted-tree leaves ship pre-coloured autumn red: keep their leaf shading as a
    // grey detail map, so the open world can tint the same cards olive (and scrub green).
    for (const texture of doc.getRoot().listTextures()) {
      if (!/Leaves_TwistedTree_C/.test(texture.getURI() || texture.getName())) continue;
      if (!greyed.has("twisted")) greyed.set("twisted", await greyDetail(texture.getImage()));
      texture.setImage(greyed.get("twisted")).setMimeType("image/png").setURI("Leaves_TwistedTree_Grey.png").setName("Leaves_TwistedTree_Grey");
    }
    await doc.transform(flatten(), weld());
    rootUnder(doc, name);
    mergeDocuments(merged, doc);
  }
  joinScenesAndBuffers(merged);
  await merged.transform(
    dedup(), prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 82 }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = path.join(dir, "nature.glb");
  await io().write(file, merged);
  record({
    id: "model.nature", kind: "model", label: "Olive, cypress, shrubs, grass, flowers, rocks and path stones",
    sources: KIT_MODELS.map(n => MEGAKIT_SOURCE(`glTF/${n}.gltf`)), triangles: triangleCount(merged),
    use: "Vegetation and small rocks, drawn as thin instances; tinted at runtime toward olive, cypress and Mediterranean scrub",
    modifications: [`${KIT_MODELS.length} models joined into one GLB, one root node per model`, "Leaves_TwistedTree_C (autumn red) converted to a grey detail map (per-pixel value, alpha kept) so the leaves are tinted olive and scrub green at runtime", "Textures resized to at most 1024px WebP", "Meshopt-compressed"],
  }, file);
}

/** A pre-coloured leaf card -> grey detail (value normalised so the bright leaves sit near 0.9), alpha kept. */
async function greyDetail(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const values = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 60) values.push(Math.max(data[i], data[i + 1], data[i + 2]));
  values.sort((a, b) => a - b);
  const high = values[Math.floor(values.length * 0.95)] || 255;
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.min(255, Math.round((Math.max(data[i], data[i + 1], data[i + 2]) / high) * 232));
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = data[i + 3];
  }
  return new Uint8Array(await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer());
}

// ------------------------------------------------------------------ runtime
// ------------------------------------------------------------------ hero outfit
// The open world's hero wears the Phase 1 Odysseus outfit (Quaternius, CC0)
// re-dyed as a Greek adventurer: the brown leather armour becomes bronze, the
// buckles and studs gold, the grey cloth deep navy wool, the linen brighter.
// Read from the project's own odysseus.glb; written as two textures the open
// world swaps onto the MI_Ranger material at load.
const mixc = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, mx > 0 ? d / mx : 0, mx];
}
async function buildHeroOutfit() {
  const dir = path.join(OUT, "characters");
  mkdir(dir);
  await MeshoptDecoder.ready;
  const reader = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await reader.read(path.join(ROOT, "public", "assets", "characters", "odysseus.glb"));
  const mat = doc.getRoot().listMaterials().find(m => m.getName() === "MI_Ranger");
  const base = mat.getBaseColorTexture();
  const orm = mat.getMetallicRoughnessTexture();
  const size = 1024;
  const A = await sharp(Buffer.from(base.getImage())).resize(size, size).removeAlpha().raw().toBuffer();
  const O = await sharp(Buffer.from(orm.getImage())).resize(size, size, { kernel: "nearest" }).removeAlpha().raw().toBuffer();
  const outA = Buffer.alloc(size * size * 3);
  const outO = Buffer.alloc(size * size * 3);
  const BRONZE = [198, 142, 80], GOLD = [222, 182, 104], LINEN = [232, 220, 192], NAVY = [36, 46, 74];
  for (let i = 0; i < size * size; i++) {
    const r = A[i * 3] / 255, g = A[i * 3 + 1] / 255, b = A[i * 3 + 2] / 255;
    const [h, s, v] = hsv(r, g, b);
    const ao = O[i * 3], rough = O[i * 3 + 1] / 255, metal = O[i * 3 + 2] / 255;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const metalM = sstep(0.45, 0.6, metal);
    // The atlas's roughness tells the materials apart: leather ~0.78, cloth 1.0, metal is marked metallic.
    const warm = sstep(4, 14, h) * (1 - sstep(52, 64, h));
    const cloth = sstep(0.88, 0.95, rough) * (1 - metalM);
    const leather = warm * (1 - sstep(0.86, 0.93, rough)) * (1 - sstep(0.32, 0.42, v)) * (1 - metalM);
    const grey = cloth * (1 - sstep(0.2, 0.27, v));
    const linen = cloth * sstep(0.24, 0.32, v);
    const keep = Math.max(0, 1 - metalM - leather - linen - grey);
    const detail = (ref, lo, hi) => Math.min(hi, Math.max(lo, lum / ref));
    const dB = Math.min(1.15, Math.max(0.78, 0.86 + (lum - 0.1) * 2.2)), dG = detail(0.5, 0.7, 1.25), dL = detail(0.42, 0.78, 1.12), dN = Math.min(1.4, Math.max(0.7, 0.85 + (lum - 0.1) * 3));
    for (let c = 0; c < 3; c++) {
      const orig = A[i * 3 + c];
      const v2 = orig * keep + BRONZE[c] * dB * leather + GOLD[c] * dG * metalM + LINEN[c] * dL * linen + NAVY[c] * dN * grey;
      outA[i * 3 + c] = Math.max(0, Math.min(255, Math.round(v2)));
    }
    // Occlusion kept; bronze is smooth metal dulled in the creases, gold brighter, wool rough.
    const roughOut = rough * keep + mixc(0.32, 0.5, 1 - Math.min(1, (dB - 0.78) / 0.37)) * leather + 0.28 * metalM + 0.92 * linen + 0.88 * grey;
    const metalOut = metal * keep + 1 * leather + 1 * metalM;
    outO[i * 3] = ao;
    outO[i * 3 + 1] = Math.round(Math.min(1, roughOut) * 255);
    outO[i * 3 + 2] = Math.round(Math.min(1, metalOut) * 255);
  }
  const albedoFile = path.join(dir, "hero_outfit_albedo.webp");
  const ormFile = path.join(dir, "hero_outfit_orm.webp");
  await sharp(outA, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 90 }).toFile(albedoFile);
  await sharp(outO, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 92 }).toFile(ormFile);
  const sources = [{ author: "Quaternius", pack: "Modular Character Outfits - Fantasy (via public/assets/characters/odysseus.glb)", page: "https://quaternius.com/packs/modularcharacteroutfitsfantasy.html", download: "https://quaternius.itch.io/modular-character-outfits-fantasy", file: "Ranger/T_Ranger_3_BaseColor.png and T_Ranger_ORM.png as embedded in odysseus.glb", licence: "CC0-1.0" }];
  const mods = ["Brown leather re-dyed as polished bronze (metallic), buckles and studs as gold, grey cloth as navy wool, linen brightened", "Resized to 1024 px, WebP"];
  record({ id: "texture.hero.albedo", kind: "texture", label: "Hero outfit, bronze and linen (base colour)", sources, modifications: mods, use: "MI_Ranger base colour on the open world's hero" }, albedoFile);
  record({ id: "texture.hero.orm", kind: "texture", label: "Hero outfit, bronze and linen (occlusion, roughness, metallic)", sources, modifications: mods, use: "MI_Ranger occlusion/roughness/metallic on the open world's hero" }, ormFile);
}

function copyRuntime() {
  const dir = path.join(OUT, "runtime");
  mkdir(dir);
  const src = path.join(ROOT, "node_modules", "@babylonjs", "havok", "lib", "esm", "HavokPhysics.wasm");
  const file = path.join(dir, "HavokPhysics.wasm");
  fs.copyFileSync(src, file);
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", "@babylonjs", "havok", "package.json"), "utf8")).version;
  record({
    id: "runtime.havok", kind: "runtime", label: `Havok Physics WebAssembly (@babylonjs/havok ${version})`, licence: "MIT",
    sources: [{ author: "Babylon.js / Havok", pack: `@babylonjs/havok ${version}`, page: "https://www.npmjs.com/package/@babylonjs/havok", download: "https://registry.npmjs.org/@babylonjs/havok", file: "lib/esm/HavokPhysics.wasm", licence: "MIT" }],
    use: "Physics, served locally so nothing loads from a CDN", modifications: ["Copied unchanged from the npm package"],
  }, file);
}

// Steps by name; `node scripts/build-world-assets.mjs hero` rebuilds only the named steps and keeps the rest of the manifest.
const STEPS = { textures: buildTextures, sky: buildSky, props: buildProps, ithaca: buildIthacaProps, nature: buildNature, hero: buildHeroOutfit, runtime: copyRuntime };

async function main() {
  mkdir(OUT);
  const only = process.argv.slice(2).filter(a => a in STEPS);
  const run = only.length ? only : Object.keys(STEPS);
  for (const name of run) {
    console.log(name);
    await STEPS[name]();
  }
  if (only.length) {
    // Keep every other asset (and download record) from the existing manifest.
    const previous = JSON.parse(fs.readFileSync(path.join(OUT, "world-manifest.json"), "utf8"));
    const rebuilt = new Set(manifest.map(a => a.id));
    manifest.push(...previous.assets.filter(a => !rebuilt.has(a.id)));
    const seen = new Set(downloads.map(d => d.id));
    downloads.push(...(previous.downloads ?? []).filter(d => !seen.has(d.id)));
  }
  const out = {
    $schema: "Farshore world asset manifest v1",
    note: "The open world's runtime assets (The Forgotten Shore, the Harbor of Ithaca). Rebuild with scripts/build-world-assets.mjs; licences are summarised in docs/ASSET_LICENSES.md.",
    built: TODAY,
    licencesAllowed: ["CC0-1.0", "MIT", "project-original"],
    assets: manifest.sort((a, b) => a.url.localeCompare(b.url)),
    downloads,
  };
  fs.writeFileSync(path.join(OUT, "world-manifest.json"), JSON.stringify(out, null, 2) + "\n");
  const total = manifest.reduce((n, a) => n + a.bytes, 0);
  console.log(`wrote ${manifest.length} files, ${(total / 1048576).toFixed(2)} MiB`);
}

main().catch(error => { console.error(error); process.exit(1); });
