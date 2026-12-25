// Builds the voyage's runtime assets (M4.5: the cinematic crossing between islands).
//
// Every source is CC0 (Poly Haven):
//   - texture sets (1k JPG: albedo, OpenGL normal, AO/roughness/metal) -> WebP:
//       ship sets carry albedo, normal with height in alpha, and an ARM map;
//       terrain sets carry roughness in the albedo's alpha and a small raw height tile;
//   - cargo (a wine barrel, a crate, a bucket) -> simplified, 512 px WebP textures, voyage-props.glb;
//   - rock scans (rock faces, a mountainside, a coastal cliff, boulders) -> simplified geometry only
//     (the islands draw them with their own triplanar rock, so the scans' textures are dropped),
//     voyage-rocks.glb and a lighter Balanced pack;
//   - Saltspire's wooden pier joins the cargo pack.
//
// The ship, the sail, the lanterns, the Wayglass, the trees, the sky and the sea are generated in
// code (Poly Haven's island trees model every leaf: 1 - 2 million triangles each).
// Downloads are cached under .tmp/asset-sources/polyhaven (git-ignored, shared with
// scripts/build-world-assets.mjs). Output goes to public/assets/voyage/** with
// public/assets/voyage/voyage-manifest.json (bytes, sha256, licence, sources, modifications),
// which tests/voyage-assets.test.mjs checks. FARSHORE ARCADE ships this folder (the Dockerfile
// removes only the open world's assets).
//
// Run with:  node scripts/build-voyage-assets.mjs [textures] [props] [rocks] [rocks-balanced]

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, flatten, meshopt, mergeDocuments, prune, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE = path.join(ROOT, ".tmp", "asset-sources", "polyhaven");
const OUT = path.join(ROOT, "public", "assets", "voyage");
const UA = "FarshoreAssetBuild/1.0 (+https://polyhaven.com/license)";
const TODAY = new Date().toISOString().slice(0, 10);

const PH = (id, kind) => ({ author: "Poly Haven", pack: `${id} (${kind})`, page: `https://polyhaven.com/a/${id}`, download: `https://api.polyhaven.com/files/${id}`, file: id, licence: "CC0-1.0" });

/** Ship surfaces (albedo, normal, ARM) and island surfaces (albedo with roughness in alpha, normal). */
const TEXTURES = [
  { slug: "hull", id: "weathered_brown_planks", size: 1024, arm: true, use: "The Farshore's hull strakes, one board to a strake" },
  { slug: "deck", id: "wood_planks", size: 1024, arm: true, use: "The Farshore's deck, bulwark linings and bulkheads" },
  { slug: "timber", id: "rough_wood", size: 1024, arm: true, use: "Single timbers (mast, yard, oars, rails, posts, wrecks) and the fine grain over every plank" },
  { slug: "canvas", id: "hessian_380", size: 512, arm: true, use: "Canvas aboard: the oiled tarp over the cargo (the sail and pennant are painted in code)" },
  { slug: "iron", id: "rust_coarse_01", size: 512, arm: true, use: "Iron straps, chains and hoops" },
  { slug: "basalt", id: "lichen_rock", size: 512, terrain: true, use: "Dark rock: basalt, sea cliffs, the strait's walls (tinted per island)" },
  { slug: "limestone", id: "rocks_ground_06", size: 512, terrain: true, use: "Pale rock: limestone terraces, chalk stacks, the harbour hill (tinted per island)" },
  { slug: "masonry", id: "seaworn_sandstone_brick", size: 512, terrain: true, use: "Dressed stone: garden ruins, arches, quays, towers, the Great Hall" },
  { slug: "cliff", id: "cliff_side", size: 512, terrain: true, use: "Layered cliff faces (tinted per island)" },
  { slug: "grass", id: "leafy_grass", size: 512, terrain: true, use: "Grass and undergrowth on the islands' slopes" },
  { slug: "sand", id: "coast_sand_01", size: 512, terrain: true, use: "Beaches and shoals" },
];

/** Cargo for the deck and Saltspire's pier, with their own textures. */
const PROPS = [
  { name: "barrel", id: "wine_barrel_01", tris: 1400, use: "Water and stores barrels lashed on deck" },
  { name: "crate", id: "wooden_crate_01", tris: 500, use: "Cargo crates" },
  { name: "bucket", id: "wooden_bucket_01", tris: 500, use: "A deck bucket" },
  { name: "pier", id: "modular_wooden_pier", tris: 6000, use: "Saltspire's wooden docks" },
];

/** Rock scans: geometry only (the islands draw them with triplanar rock). */
const ROCKS = [
  { name: "rock-face-a", id: "rock_face_01", tris: 5000, use: "Cliff faces, scaled into sea cliffs" },
  { name: "rock-face-b", id: "rock_face_02", tris: 5000, use: "Layered cliff faces" },
  { name: "mountainside", id: "mountainside", tris: 7000, use: "Peaks and island cores" },
  { name: "coastal-cliff", id: "coastal_cliff_02", tris: 5000, use: "Shore cliffs and ledges" },
  { name: "moss-rocks", id: "rock_moss_set_01", tris: 3000, use: "Rock clusters at the waterline" },
  { name: "round-cliff", id: "namaqualand_cliff_01", tris: 4500, use: "Rounded rock masses" },
];


const manifest = [];
const downloads = [];
const mkdir = dir => fs.mkdirSync(dir, { recursive: true });
const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const rel = file => "/" + path.relative(path.join(ROOT, "public"), file).replaceAll("\\", "/");

async function fetchCached(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return fs.readFileSync(file);
  mkdir(path.dirname(file));
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": UA } });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      fs.writeFileSync(file, bytes);
      process.stdout.write(`  fetched ${path.basename(path.dirname(file))}/${path.basename(file)} (${(bytes.length / 1048576).toFixed(1)} MiB)\n`);
      return bytes;
    } catch (error) {
      if (attempt >= 3) throw new Error(`${url}: ${error.message}`);
      await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
}
async function filesOf(id) {
  return JSON.parse((await fetchCached(`https://api.polyhaven.com/files/${id}`, path.join(CACHE, id, "files.json"))).toString("utf8"));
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
    const maps = [["Diffuse", "diff"], ["nor_gl", "nor_gl"], ["arm", "arm"], ["Displacement", "disp"]];
    const [diff, nor, arm, disp] = await Promise.all(maps.map(([key, name]) =>
      fetchCached(jpg(key).url, path.join(CACHE, t.id, `${name}_1k.jpg`))));
    downloads.push({ id: t.id, files: maps.map(([key]) => jpg(key).url) });
    const albedoFile = path.join(dir, `${t.slug}_albedo.webp`), normalFile = path.join(dir, `${t.slug}_normal.webp`), armFile = path.join(dir, `${t.slug}_arm.webp`);
    const base = { kind: "texture", sources: [PH(t.id, "texture")], use: t.use };
    if (t.terrain) {
      // Triplanar island rock reads albedo and roughness from one texture.
      const rough = await sharp(arm).resize(t.size, t.size).extractChannel("green").toBuffer();
      await sharp(diff).resize(t.size, t.size).removeAlpha().joinChannel(rough).webp({ quality: 80, alphaQuality: 70 }).toFile(albedoFile);
      record({ ...base, id: `voyage.texture.${t.slug}.albedo`, label: `${t.use}: albedo (roughness in alpha)`, modifications: [`1k JPG albedo resized to ${t.size}px; the ARM map's roughness channel stored as alpha; WebP`] }, albedoFile);
      const heightFile = path.join(dir, `${t.slug}_height.bin`);
      const height = await sharp(disp).resize(64, 64).toColourspace("b-w").raw().toBuffer();
      fs.writeFileSync(heightFile, height);
      record({ ...base, id: `voyage.texture.${t.slug}.height`, label: `${t.use}: terrain height`, modifications: ["Displacement map resampled to a 64 × 64 row-major tile of unsigned height bytes"] }, heightFile);
    } else {
      await sharp(diff).resize(t.size, t.size).removeAlpha().webp({ quality: 82 }).toFile(albedoFile);
      record({ ...base, id: `voyage.texture.${t.slug}.albedo`, label: `${t.use}: albedo`, modifications: [`1k JPG albedo resized to ${t.size}px; WebP`] }, albedoFile);
    }
    const normal = sharp(nor).resize(t.size, t.size);
    if (!t.terrain) {
      const height = await sharp(disp).resize(t.size, t.size).toColourspace("b-w").png().toBuffer();
      normal.joinChannel(height);
    }
    // The ship's own sets are large and carry a height map: the relief gives a little, the height nothing (lossy, it terraces).
    await normal.webp({ quality: t.terrain ? 88 : 80, alphaQuality: 100 }).toFile(normalFile);
    record({ ...base, id: `voyage.texture.${t.slug}.normal`, label: `${t.use}: OpenGL normal map`, modifications: [`1k OpenGL normal map resized to ${t.size}px; WebP`, ...(!t.terrain ? ["Poly Haven displacement map stored as alpha for parallax occlusion"] : [])] }, normalFile);
    if (t.arm) {
      await sharp(arm).resize(t.size / 2, t.size / 2).webp({ quality: 80 }).toFile(armFile);
      record({ ...base, id: `voyage.texture.${t.slug}.arm`, label: `${t.use}: AO, roughness, metal`, modifications: [`1k ARM map resized to ${t.size / 2}px; WebP`] }, armFile);
    }
  }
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

/** One root node named `name` holding the model; its materials take the name as a prefix. */
function rootUnder(doc, name) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const holder = doc.createNode(name);
  for (const child of scene.listChildren()) { scene.removeChild(child); holder.addChild(child); }
  scene.addChild(holder);
  for (const material of doc.getRoot().listMaterials()) material.setName(`${name}:${material.getName()}`);
  return holder;
}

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

/** Geometry only: every material, texture and UV set dropped (the islands' triplanar rock replaces them). */
function stripSurface(doc) {
  const root = doc.getRoot();
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    prim.setMaterial(null);
    for (const semantic of prim.listSemantics()) if (semantic !== "POSITION" && semantic !== "NORMAL") prim.setAttribute(semantic, null);
  }
  for (const m of root.listMaterials()) m.dispose();
  for (const t of root.listTextures()) t.dispose();
}

async function buildPack(models, file, { geometryOnly = false, textureSize = 512 } = {}) {
  const merged = new Document();
  merged.createBuffer();
  const mods = [], sources = [];
  for (const m of models) {
    const doc = await readPolyHavenModel(m.id);
    for (const a of doc.getRoot().listAnimations()) a.dispose();
    for (const node of doc.getRoot().listNodes()) if (node.getSkin()) node.setSkin(null);
    for (const skin of doc.getRoot().listSkins()) skin.dispose();
    if (geometryOnly) stripSurface(doc);
    await doc.transform(flatten(), weld());
    const before = triangleCount(doc);
    const ratio = Math.min(1, m.tris / before);
    if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: geometryOnly ? 0.05 : 0.02, lockBorder: !geometryOnly }));
    const after = triangleCount(doc);
    rootUnder(doc, m.name);
    mergeDocuments(merged, doc);
    sources.push(PH(m.id, "model"));
    mods.push(`${m.name}: ${m.id} simplified from ${before} to ${after} triangles (${m.use})`);
  }
  joinScenesAndBuffers(merged);
  const steps = [dedup(), prune()];
  if (!geometryOnly) steps.push(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [textureSize, textureSize], quality: 80 }));
  steps.push(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await merged.transform(...steps);
  await io().write(file, merged);
  return { sources, mods, triangles: triangleCount(merged) };
}

async function buildProps() {
  mkdir(OUT);
  const file = path.join(OUT, "voyage-props.glb");
  const { sources, mods, triangles } = await buildPack(PROPS, file);
  record({ id: "voyage.model.props", kind: "model", label: "Cargo (a barrel, a crate, a bucket) and a wooden pier", sources, triangles, use: "Cargo lashed on the Farshore's deck; Saltspire's docks", modifications: [...mods, "Joined into one GLB, one root node per model; textures resized to 512px WebP; meshopt-compressed"] }, file);
}

async function buildRocks(balanced = false) {
  mkdir(OUT);
  const file = path.join(OUT, balanced ? "voyage-rocks-balanced.glb" : "voyage-rocks.glb");
  const models = balanced ? ROCKS.map(rock => ({ ...rock, tris: Math.round(rock.tris * 0.34) })) : ROCKS;
  const { sources, mods, triangles } = await buildPack(models, file, { geometryOnly: true });
  record({ id: balanced ? "voyage.model.rocks-balanced" : "voyage.model.rocks", kind: "model", label: balanced ? "Balanced rock scans (geometry only)" : "Rock scans (geometry only)", sources, triangles, use: "Cliffs, peaks, stacks and boulders for the eight islands, drawn with the voyage's triplanar rock", modifications: [...mods, "Materials, textures and UV sets removed (the islands texture them triplanar); joined into one GLB, one root node per model; meshopt-compressed"] }, file);
}

const STEPS = { textures: buildTextures, props: buildProps, rocks: buildRocks, "rocks-balanced": () => buildRocks(true) };

async function main() {
  mkdir(OUT);
  const only = process.argv.slice(2).filter(a => a in STEPS);
  for (const name of only.length ? only : Object.keys(STEPS)) {
    console.log(name);
    await STEPS[name]();
  }
  const manifestFile = path.join(OUT, "voyage-manifest.json");
  if (only.length && fs.existsSync(manifestFile)) {
    const previous = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
    const rebuilt = new Set(manifest.map(a => a.id));
    manifest.push(...previous.assets.filter(a => !rebuilt.has(a.id)));
    const seen = new Set(downloads.map(d => d.id));
    downloads.push(...(previous.downloads ?? []).filter(d => !seen.has(d.id)));
  }
  // Only what the built files came from: a replaced source leaves the list with its file.
  const used = new Set(manifest.flatMap(a => a.sources.map(s => s.file)));
  const out = {
    $schema: "Farshore voyage asset manifest v1",
    note: "The voyage's runtime assets (the crossing between islands). Rebuild with scripts/build-voyage-assets.mjs; licences are summarised in docs/ASSET_LICENSES.md. The ship, sail, lanterns, Wayglass, sky and sea are generated in code.",
    built: TODAY,
    licencesAllowed: ["CC0-1.0"],
    assets: manifest.sort((a, b) => a.url.localeCompare(b.url)),
    downloads: [...new Map(downloads.filter(d => used.has(d.id)).map(entry => [entry.id, entry])).values()],
  };
  fs.writeFileSync(manifestFile, JSON.stringify(out, null, 2) + "\n");
  const total = manifest.reduce((n, a) => n + a.bytes, 0);
  console.log(`wrote ${manifest.length} files, ${(total / 1048576).toFixed(2)} MiB`);
}

main().catch(error => { console.error(error); process.exit(1); });
