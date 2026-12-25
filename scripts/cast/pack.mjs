#!/usr/bin/env node
/**
 * Packs the Blender exports of scripts/cast/build.py into the game's cast:
 * public/assets/characters/cast/<name>.glb, the shared costume textures and a
 * manifest with sizes and hashes. See docs/CAST.md.
 *
 * The MPFB rig is renamed and re-based onto the game's 65-bone skeleton (the
 * reference sailor's joint orientations, the new body's joint positions), so
 * the shared motion library drives it. The armature is named "CastArmature",
 * which tells the crossing to fit the library's hips to these proportions.
 * Costume materials ("cast-*") carry no textures of their own: the crossing
 * gives each of them the shared set.
 *
 * The crew are simplified to the distance they are seen from (DETAIL); Kael,
 * the close-up, is kept whole. Hair cards are thinned in Blender instead.
 * The rowers also get a far version (<name>-far.glb) for the tiers that draw
 * them small: under half the triangles, fewer hair cards, no blink, no lashes.
 * Kael has one too, for the trials that show him from well off the ship.
 *
 *   node scripts/cast/pack.mjs [name...]
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTTextureWebP } from "@gltf-transform/extensions";
import { compactPrimitive, dedup, meshopt, prune, simplifyPrimitive, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { Matrix4, Quaternion, Vector3 } from "three";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SRC = path.join(root, ".tmp", "cast");
const OUT = path.join(root, "public", "assets", "characters", "cast");
const REFERENCE = path.join(root, "public", "assets", "characters", "sailor.glb");

/** MPFB's game_engine names that differ from the game's. */
const RENAME = { Root: "root", head: "Head" };
const SOURCE_NAME = Object.fromEntries(Object.entries(RENAME).map(([a, b]) => [b, a]));
/** End bones MPFB lacks: each sits at the tail of the bone before it. */
const LEAVES = {};
for (const s of ["l", "r"]) {
  for (const f of ["index", "middle", "ring", "pinky", "thumb"]) LEAVES[`${f}_04_leaf_${s}`] = `${f}_03_${s}`;
  LEAVES[`ball_leaf_${s}`] = `ball_${s}`;
}
/** The shared costume and hair textures: [file, has alpha]. */
const SHARED = [["cloth_albedo", false], ["cloth_normal", false], ["leather_albedo", false], ["leather_normal", false], ["trim_albedo", false], ["hair_strands", true]];

/** The share of each part's triangles kept: the rowers are seen down the deck, the other hands closer. */
const ROWER = { head: 0.34, hands: 0.34, eyes: 0.5, "cast-cloth": 0.42, "cast-leather": 0.45, "cast-metal": 0.6 };
const HAND = { head: 0.6, hands: 0.55, eyes: 0.6, "cast-cloth": 0.62, "cast-leather": 0.65, "cast-metal": 0.8 };
const DETAIL = { oarsman: ROWER, oarswoman: ROWER, veteran: ROWER, youth: ROWER, helmsman: HAND, rigger: HAND, navigator: HAND, lookout: HAND, cook: HAND,
  // The Glass Conservatory's hunter: seen across a room, and once a round face to face.
  vessaline: { hands: 0.5, eyes: 0.7, "cast-cloth": 0.5, "cast-leather": 0.55, "cast-metal": 0.6, "cast-gem": 0.7 } };
/** The share of a rower's hair cards kept: fewer, close to, look the same. */
const NEAR_CARDS = 0.8;
/**
 * The far rowers, and the share of their hair cards kept (the far deck hands' too). MEDIUM shows them close
 * in the oar shot: the error limit is what keeps their shirts whole and their faces calm, not the share.
 */
const FAR = { head: 0.18, hands: 0.14, eyes: 0.3, "cast-cloth": 0.18, "cast-leather": 0.2, "cast-metal": 0.4 };
/**
 * The low tier's deck hands: the script's shots come close to them, and cloth
 * simplified as far as the rowers' tears and lets the skin show through.
 */
const FAR_HAND = { head: 0.3, hands: 0.25, eyes: 0.5, "cast-cloth": 0.45, "cast-leather": 0.45, "cast-metal": 0.6 };
const FAR_CARDS = 0.32;
/** The far rowers' own, a little fewer, so their cloth can keep its shape within their budget. */
const FAR_ROWER_CARDS = 0.27;
const ROWERS = ["oarsman", "oarswoman", "veteran", "youth"];
/** The deck hands a scripted crossing shows: the low tier draws them far-detail too. */
const SHOT_HANDS = ["helmsman", "rigger", "navigator", "lookout"];
/** Kael from thirty metres and more: a twentieth of the picture high at most. */
const FAR_KAEL = { head: 0.12, hands: 0.12, eyes: 0.3, "cast-cloth": 0.4, "cast-leather": 0.35, "cast-metal": 0.4 };
const FAR_KAEL_CARDS = 0.22;
/** The simplifier's error limit, as a share of the mesh's radius (a head is small: it may move more). */
const LIMIT = { head: 0.012, hands: 0.006 };

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

/** The reference skeleton: joint names in order, parents and world orientations. */
async function reference() {
  const doc = await io.read(REFERENCE);
  return doc.getRoot().listSkins()[0].listJoints().map(joint => {
    const parent = joint.getParentNode();
    return { name: joint.getName(), parent: parent && parent.getName() !== "Armature" ? parent.getName() : null, rotation: new Quaternion(...joint.getWorldRotation()) };
  });
}

/** Blender's Z-up point to glTF's Y-up. */
const toGltf = ([x, y, z]) => new Vector3(x, z, -y);

function rebase(doc, ref, rig) {
  const sourceName = name => SOURCE_NAME[name] ?? name;
  const position = name => {
    if (name === "root") return new Vector3();
    if (LEAVES[name]) return toGltf(rig[sourceName(LEAVES[name])][1]);
    const joint = rig[sourceName(name)];
    if (!joint) throw new Error(`The export has no joint ${name}`);
    return toGltf(joint[0]);
  };
  const known = new Set(ref.map(j => j.name));
  // Bones the reference has no counterpart for (the coat tails): square to the model.
  const extras = Object.entries(rig)
    .filter(([name]) => !known.has(RENAME[name] ?? name))
    .map(([name, [, , parent]]) => ({ name, parent: RENAME[parent] ?? parent, rotation: new Quaternion() }));
  const joints = [...ref, ...extras];
  const world = new Map(joints.map(j => [j.name, { position: position(j.name), rotation: j.rotation }]));

  const armature = doc.createNode("CastArmature");
  const nodes = new Map(joints.map(j => [j.name, doc.createNode(j.name)]));
  const ibm = new Float32Array(joints.length * 16);
  joints.forEach((j, i) => {
    const own = world.get(j.name), parent = j.parent ? world.get(j.parent) : null;
    const back = parent ? parent.rotation.clone().invert() : new Quaternion();
    const t = own.position.clone().sub(parent ? parent.position : new Vector3()).applyQuaternion(back);
    const r = back.clone().multiply(own.rotation);
    nodes.get(j.name).setTranslation(t.toArray()).setRotation(r.toArray());
    (j.parent ? nodes.get(j.parent) : armature).addChild(nodes.get(j.name));
    new Matrix4().compose(own.position, own.rotation, new Vector3(1, 1, 1)).invert().toArray(ibm, i * 16);
  });
  const buffer = doc.getRoot().listBuffers()[0];
  const skin = doc.createSkin("cast").setInverseBindMatrices(doc.createAccessor("ibm").setType("MAT4").setArray(ibm).setBuffer(buffer)).setSkeleton(nodes.get("root"));
  for (const j of joints) skin.addJoint(nodes.get(j.name));
  const index = new Map(joints.map((j, i) => [j.name, i]));

  const before = doc.getRoot().listNodes().filter(n => n !== armature && ![...nodes.values()].includes(n));
  const meshNodes = before.filter(n => n.getMesh());
  for (const node of meshNodes) {
    const old = node.getSkin();
    if (!old) throw new Error(`${node.getName()} is not skinned`);
    const names = old.listJoints().map(j => RENAME[j.getName()] ?? j.getName());
    // The export bakes skinned vertices in model space; the joints must agree with the rig's.
    // (The root is pinned to the origin: it moves no vertex at rest.)
    for (const joint of old.listJoints().slice(1, 5)) {
      const name = RENAME[joint.getName()] ?? joint.getName();
      const off = new Vector3(...joint.getWorldTranslation()).distanceTo(position(name));
      if (off > 1e-3) throw new Error(`${node.getName()}: joint ${name} is ${off.toFixed(4)} m from the rig's`);
    }
    for (const primitive of node.getMesh().listPrimitives()) {
      const source = primitive.getAttribute("JOINTS_0"), weights = primitive.getAttribute("WEIGHTS_0");
      const remapped = source.clone().setArray(new Uint16Array(source.getCount() * 4));
      const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
      for (let v = 0; v < source.getCount(); v++) {
        source.getElement(v, j);
        weights.getElement(v, w);
        remapped.setElement(v, j.map((old, k) => {
          if (w[k] <= 0) return 0;
          const at = index.get(names[old]);
          if (at === undefined) throw new Error(`No joint ${names[old]} in the new skin`);
          return at;
        }));
      }
      primitive.setAttribute("JOINTS_0", remapped);
    }
    node.setSkin(skin).setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
    armature.addChild(node);
  }
  for (const s of doc.getRoot().listSkins()) if (s !== skin) s.dispose();
  for (const node of before) if (!node.getMesh()) node.dispose();
  const scene = doc.getRoot().listScenes()[0];
  for (const child of scene.listChildren()) scene.removeChild(child);
  scene.addChild(armature);
  return meshNodes;
}

function dress(doc, name, meshNodes) {
  for (const node of meshNodes) {
    const mesh = node.getMesh();
    const materials = mesh.listPrimitives().map(p => p.getMaterial()?.getName() ?? "");
    const morphs = mesh.listPrimitives().some(p => p.listTargets().length);
    const part = materials[0] === `skin-${name}` ? (morphs ? "head" : "hands")
      : materials[0] === "MI_Eyes" ? "eyes" : materials[0].startsWith("brow-") ? "brows" : materials[0] === "lash" ? "lashes" : null;
    if (part) node.setName(`${name}-${part}`);
    mesh.setName(node.getName());
    for (const primitive of mesh.listPrimitives()) {
      // Vertex colours tint the costume and hair; on skin and eyes a stray layer would darken them.
      if (!materials[0].startsWith("cast-")) primitive.setAttribute("COLOR_0", null);
      primitive.setAttribute("TEXCOORD_1", null).setAttribute("TANGENT", null);
    }
  }
  // The Wayglass is hidden while he holds it in his hand: its own materials keep it from
  // being merged with the rest of the costume.
  const own = new Map();
  for (const node of meshNodes.filter(n => n.getName().includes("wayglass"))) {
    for (const primitive of node.getMesh().listPrimitives()) {
      const source = primitive.getMaterial();
      if (!own.has(source)) own.set(source, source.clone().setName(`${source.getName()}-wayglass`));
      primitive.setMaterial(own.get(source));
    }
  }
  for (const material of doc.getRoot().listMaterials()) {
    const id = material.getName();
    if (id.startsWith("cast-")) material.setBaseColorTexture(null).setNormalTexture(null);
    if (id === "cast-hair") material.setAlphaMode("MASK").setAlphaCutoff(0.3).setDoubleSided(true);
    else if (id.startsWith("brow-") || id === "lash") material.setAlphaMode("BLEND").setDoubleSided(true);
    else if (id === "MI_Eyes") material.setAlphaMode("MASK").setAlphaCutoff(0.5);
    else if (id.startsWith("skin-")) material.setAlphaMode("OPAQUE").setDoubleSided(false);
    else material.setAlphaMode("OPAQUE");
  }
}

async function compressTextures(doc, far) {
  const skins = new Set(doc.getRoot().listMaterials().filter(m => m.getName().startsWith("skin-")).map(m => m.getBaseColorTexture()));
  for (const texture of doc.getRoot().listTextures()) {
    if (!texture.listParents().some(p => p.propertyType === "Material")) continue;
    const skin = skins.has(texture);
    const size = skin && !far ? 2048 : 512;
    const image = await sharp(texture.getImage()).resize(size, size, { fit: "inside", withoutEnlargement: true }).webp({ quality: skin ? 88 : 86, alphaQuality: 92 }).toBuffer();
    texture.setImage(new Uint8Array(image)).setMimeType("image/webp").setURI("");
  }
  doc.createExtension(EXTTextureWebP).setRequired(true);
}

/** Keeps a share of a hair mesh's cards (its connected pieces), spread evenly and the same every time. */
function thinCards(primitive, keep) {
  const indices = primitive.getIndices().getArray();
  const parent = Uint32Array.from({ length: primitive.getAttribute("POSITION").getCount() }, (_, i) => i);
  const find = i => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let t = 0; t < indices.length; t += 3) for (const v of [indices[t + 1], indices[t + 2]]) parent[find(v)] = find(indices[t]);
  const order = new Map();
  const kept = [];
  for (let t = 0; t < indices.length; t += 3) {
    const card = find(indices[t]);
    if (!order.has(card)) order.set(card, order.size);
    if ((order.get(card) * 0.6180339887) % 1 < keep) kept.push(indices[t], indices[t + 1], indices[t + 2]);
  }
  primitive.getIndices().setArray(new (indices.constructor)(kept));
  compactPrimitive(primitive);
}

/** What the far rowers do without: the lashes and every morph (no blink, seen small). */
function strip(meshNodes, name) {
  return meshNodes.filter(node => {
    if (node.getName() === `${name}-lashes`) {
      node.dispose();
      return false;
    }
    const mesh = node.getMesh();
    for (const primitive of mesh.listPrimitives()) for (const target of primitive.listTargets()) primitive.removeTarget(target);
    mesh.setWeights([]).setExtras({});
    node.setWeights([]);
    return true;
  });
}

function simplify(doc, name, meshNodes, detail = DETAIL[name], limit = node => LIMIT[node] ?? 0.004, keepEdges = false) {
  if (!detail) return;
  for (const node of meshNodes) {
    const part = node.getName().slice(name.length + 1);
    for (const primitive of node.getMesh().listPrimitives()) {
      const material = primitive.getMaterial()?.getName() ?? "";
      const ratio = detail[part] ?? detail[material];
      if (ratio) simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio, error: limit(part), lockBorder: keepEdges && material.startsWith("cast-") });
    }
  }
}

const triangles = doc => doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0);

async function pack(name, ref, far = false) {
  const doc = await io.read(path.join(SRC, `${name}.glb`));
  const { joints, height } = JSON.parse(await readFile(path.join(SRC, `${name}.json`), "utf8"));
  let meshNodes = rebase(doc, ref, joints);
  dress(doc, name, meshNodes);
  if (far) meshNodes = strip(meshNodes, name);
  await doc.transform(prune({ keepLeaves: true, keepAttributes: true }));
  await compressTextures(doc, far);
  await doc.transform(dedup({ keepUniqueNames: true }), weld());
  if (ROWERS.includes(name) || far) for (const node of meshNodes) for (const primitive of node.getMesh().listPrimitives())
    if (primitive.getMaterial()?.getName() === "cast-hair") thinCards(primitive, !far ? NEAR_CARDS : ROWERS.includes(name) ? FAR_ROWER_CARDS : name === "kael" ? FAR_KAEL_CARDS : FAR_CARDS);
  if (far && name === "kael") simplify(doc, name, meshNodes, FAR_KAEL, () => 0.02);
  else if (far && SHOT_HANDS.includes(name)) simplify(doc, name, meshNodes, FAR_HAND, part => LIMIT[part] ?? 0.006);
  else if (far) simplify(doc, name, meshNodes, FAR, part => LIMIT[part] ?? 0.01, true);
  else simplify(doc, name, meshNodes);
  await doc.transform(prune({ keepLeaves: true, keepAttributes: true }), unpartition(), meshopt({ encoder: MeshoptEncoder, level: "high", quantizationVolume: "scene" }));
  doc.getRoot().listScenes()[0].setName(name);
  const file = path.join(OUT, `${name}${far ? "-far" : ""}.glb`);
  await io.write(file, doc);
  console.log(`${name}${far ? "-far" : ""}: ${(await stat(file)).size} bytes, ${triangles(doc)} triangles, ${height} m, meshes ${meshNodes.map(n => n.getName()).join(" ")}`);
}

async function shared() {
  await mkdir(path.join(OUT, "textures"), { recursive: true });
  for (const [file, alpha] of SHARED) {
    const image = sharp(path.join(SRC, "textures", `${file}.png`));
    await (alpha ? image.webp({ quality: 88, alphaQuality: 95 }) : image.removeAlpha().webp({ quality: 86 })).toFile(path.join(OUT, "textures", `${file}.webp`));
  }
}

async function manifest() {
  const files = (await readdir(OUT, { recursive: true })).map(f => f.replaceAll("\\", "/")).filter(f => /\.(glb|webp)$/.test(f)).sort();
  const assets = [];
  for (const f of files) {
    const bytes = await readFile(path.join(OUT, f));
    assets.push({ url: `/assets/characters/cast/${f}`, source: "Farshore's crossing cast", generator: "scripts/cast/build.py, scripts/cast/pack.mjs", licence: "CC0-1.0", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  await writeFile(path.join(OUT, "cast-manifest.json"), `${JSON.stringify({ assets }, null, 2)}\n`);
  return assets.reduce((n, a) => n + a.bytes, 0);
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : (await readdir(SRC)).filter(f => f.endsWith(".glb")).map(f => f.slice(0, -4));
await mkdir(OUT, { recursive: true });
const ref = await reference();
for (const name of names) {
  await pack(name, ref);
  if (ROWERS.includes(name) || SHOT_HANDS.includes(name) || name === "kael") await pack(name, ref, true);
}
await shared();
console.log(`cast total ${(await manifest() / 1048576).toFixed(2)} MiB`);
