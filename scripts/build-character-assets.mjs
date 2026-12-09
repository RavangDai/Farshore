#!/usr/bin/env node
/**
 * Builds Farshore's rigged characters and the shared motion library from the
 * Quaternius CC0 packs that `python -I scripts/fetch-quaternius.py` downloads
 * (and unzips into each pack's `x/` folder).
 *
 *   public/assets/characters/<id>.glb        full detail (close cameras: the cave)
 *   public/assets/characters/<id>-lod1.glb   ~35% triangles (small on screen: Lotus)
 *   public/assets/animations/farshore-motion.glb   clip-only, canonical names
 *   public/assets/asset-manifest.json        sources, licences, hashes, sizes
 *
 * Every character is one outfit from "Modular Character Outfits - Fantasy" plus
 * the head (only the head: the readme warns the full body clips through the
 * clothes), eyes, brows and hair from "Universal Base Characters". All of them
 * share one 65-bone humanoid skeleton with identical joint order, so parts are
 * re-bound to the outfit's skin directly.
 *
 * The clips come from the in-place ("no root motion") Universal Animation
 * Library 1 and 2 files. Their mannequin is a little taller in the hips than
 * the outfit bodies, so the clips are retargeted: rotations are kept, per-bone
 * translation and scale tracks are dropped (bones keep the character's own
 * lengths), and the pelvis track is re-expressed around the character's own
 * pelvis rest position and scaled by the hip-height ratio so the feet still
 * meet the ground.
 *
 * Run:  node scripts/build-character-assets.mjs
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { compactPrimitive, copyToDocument, dedup, meshopt, prune, resample, simplify, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, ".tmp", "asset-sources", "quaternius");
const OUT = path.join(ROOT, "public", "assets");
const BUILT = new Date().toISOString().slice(0, 10);

const PACKS = {
  ual1: {
    title: "Universal Animation Library (Standard)",
    dir: "universal-animation-library/x/Universal Animation Library[Standard]",
    page: "https://quaternius.com/packs/universalanimationlibrary.html",
    download: "https://quaternius.itch.io/universal-animation-library",
  },
  ual2: {
    title: "Universal Animation Library 2 (Standard)",
    dir: "universal-animation-library-2/x/Universal Animation Library 2[Standard]",
    page: "https://quaternius.com/packs/universalanimationlibrary2.html",
    download: "https://quaternius.itch.io/universal-animation-library-2",
  },
  base: {
    title: "Universal Base Characters (Standard)",
    dir: "universal-base-characters/x/Universal Base Characters[Standard]",
    page: "https://quaternius.com/packs/universalbasecharacters.html",
    download: "https://quaternius.itch.io/universal-base-characters",
  },
  outfits: {
    title: "Modular Character Outfits - Fantasy (Standard)",
    dir: "modular-character-outfits-fantasy/x/Modular Character Outfits - Fantasy[Standard]",
    page: "https://quaternius.com/packs/modularcharacteroutfitsfantasy.html",
    download: "https://quaternius.itch.io/modular-character-outfits-fantasy",
  },
};
const packFile = (pack, rel) => path.join(SRC, PACKS[pack].dir, rel);

const FILES = {
  ual1: packFile("ual1", "Unreal-Godot/UAL1_Standard.glb"),
  ual2: packFile("ual2", "Unreal-Godot/UAL2_Standard.glb"),
  // The root-motion twins, read only to measure how far each clip travels.
  ual1RM: packFile("ual1", "Unreal-Godot/UAL1_Standard_RM.glb"),
  ual2RM: packFile("ual2", "Unreal-Godot/UAL2_Standard_RM.glb"),
  baseMale: packFile("base", "Base Characters/Godot - UE/Superhero_Male_FullBody.gltf"),
  hair: name => packFile("base", `Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)/${name}.gltf`),
  outfit: name => packFile("outfits", `Exports/glTF (Godot-Unreal)/Outfits/${name}.gltf`),
  outfitTexture: rel => packFile("outfits", `Textures/${rel}`),
};

/**
 * Canonical clip name -> [library, source clip]. The motion engine only ever
 * asks for canonical names, so a better clip can be swapped in here later
 * (a Mixamo export, the paid UAL strafes) without touching game code.
 */
export const CLIPS = {
  idle: ["ual1", "Idle_Loop"],
  walk: ["ual1", "Walk_Loop"],
  jog: ["ual1", "Jog_Fwd_Loop"],
  sprint: ["ual1", "Sprint_Loop"],
  crouch_idle: ["ual1", "Crouch_Idle_Loop"],
  crouch_walk: ["ual1", "Crouch_Fwd_Loop"],
  jump_start: ["ual1", "Jump_Start"],
  jump_air: ["ual1", "Jump_Loop"],
  jump_land: ["ual1", "Jump_Land"],
  slide_start: ["ual2", "Slide_Start"],
  slide: ["ual2", "Slide_Loop"],
  slide_exit: ["ual2", "Slide_Exit"],
  stumble: ["ual1", "Hit_Chest"],
  flinch: ["ual1", "Hit_Head"],
  knockback: ["ual2", "Hit_Knockback"],
  roll: ["ual1", "Roll"],
  death: ["ual1", "Death01"],
  get_up: ["ual2", "LayToIdle"],
  victory: ["ual2", "Yes"],
  interact: ["ual1", "Interact"],
  pick_up: ["ual1", "PickUp_Table"],
  sit: ["ual1", "Sitting_Idle_Loop"],
  dazed: ["ual2", "Zombie_Idle_Loop"],
  lantern: ["ual2", "Idle_Lantern_Loop"],
  cast_idle: ["ual1", "Spell_Simple_Idle_Loop"],
  fold_arms: ["ual2", "Idle_FoldArms_Loop"],
};

/** Bones whose mesh stays when only the head of a base character is wanted. */
const HEAD_BONES = ["Head", "neck_01"];

const CHARACTERS = {
  odysseus: {
    label: "Odysseus",
    outfit: "Male_Ranger",
    drop: ["Male_Ranger_Head_Hood"],
    // The cream-linen, leather and gold Ranger variant reads as a Greek chiton and cuirass.
    baseColor: { material: "MI_Ranger", file: "Ranger/T_Ranger_3_BaseColor.png" },
    // The variant's olive pauldron and trims become bronze.
    recolor: { material: "MI_Ranger", hue: 34, from: [42, 170], sat: 0.85, val: 1.05 },
    hair: [0.13, 0.085, 0.06],
    parts: [
      { pack: "base", file: FILES.baseMale, nodes: ["SuperHero_Male"], headOnly: true },
      { pack: "base", file: FILES.baseMale, nodes: ["Eyes", "Eyebrows"] },
      { pack: "base", file: FILES.hair("Hair_SimpleParted"), nodes: null },
      { pack: "base", file: FILES.hair("Hair_Beard"), nodes: null },
    ],
    modifications: [
      "Ranger outfit without its hood, using the pack's third (linen and gold) colour variant",
      "Head, eyes and brows taken from Superhero_Male_FullBody (body triangles removed)",
      "Hair_SimpleParted and Hair_Beard added and tinted dark brown",
      "Olive trims hue-shifted to bronze",
    ],
  },
  sailor: {
    label: "Ithacan sailor",
    outfit: "Male_Peasant",
    drop: [],
    hair: [0.3, 0.19, 0.11],
    parts: [
      { pack: "base", file: FILES.baseMale, nodes: ["SuperHero_Male"], headOnly: true },
      { pack: "base", file: FILES.baseMale, nodes: ["Eyes", "Eyebrows"] },
      { pack: "base", file: FILES.hair("Hair_Buzzed"), nodes: null },
      { pack: "base", file: FILES.hair("Hair_Beard"), nodes: null },
    ],
    modifications: ["Peasant outfit with the base head, eyes, brows, Hair_Buzzed and Hair_Beard"],
  },
  warden: {
    label: "Lotus Warden",
    outfit: "Male_Ranger",
    drop: [],
    // Ranger greens become the wardens' lotus violet; leather darkens.
    recolor: { material: "MI_Ranger", hue: 284, from: [55, 175], sat: 0.62, val: 0.72, others: 0.62 },
    parts: [
      { pack: "base", file: FILES.baseMale, nodes: ["SuperHero_Male"], headOnly: true },
      { pack: "base", file: FILES.baseMale, nodes: ["Eyes"] },
    ],
    modifications: ["Hooded Ranger outfit; its green cloth hue-shifted to violet and its leather darkened", "Head and eyes from Superhero_Male_FullBody (body triangles removed)"],
  },
};

const LODS = [
  { suffix: "", baseColor: 1024, other: 512, ratio: 1 },
  { suffix: "-lod1", baseColor: 512, other: 256, ratio: 0.35 },
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

// ---------------------------------------------------------------------------
// Reading the packs
// ---------------------------------------------------------------------------

const imageIndex = new Map();
function indexImages() {
  if (imageIndex.size) return;
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.(png|jpe?g)$/i.test(entry.name)) {
        const key = entry.name.toLowerCase();
        imageIndex.set(key, [...(imageIndex.get(key) ?? []), p]);
      }
    }
  };
  walk(SRC);
}

/**
 * The packs' .gltf files sometimes name textures that are not in the zip
 * (`T_Hair_1_Normal_png.png` for `T_Hair_1_Normal.png`). Resolve each image
 * next to the file first, then by name anywhere in the packs. glTF normal maps
 * use the OpenGL (+Y) convention, so the Unreal copies are never chosen.
 */
function resolveImage(dir, uri) {
  const direct = path.join(dir, uri);
  const candidates = [uri, uri.replace(/_png\.png$/i, ".png"), uri.replace(/_png\.png$/i, "_png.png")].map(n => path.basename(n).toLowerCase());
  const isNormal = /normal/i.test(uri);
  for (const name of candidates) {
    const options = (imageIndex.get(name) ?? []).filter(p => !/unreal/i.test(p));
    if (isNormal) {
      const gl = options.find(p => /unity - godot/i.test(p));
      if (gl) return gl;
    }
    if (fs.existsSync(direct) && path.basename(direct).toLowerCase() === name) return direct;
    const sibling = options.find(p => path.dirname(p) === dir);
    if (sibling) return sibling;
    if (options.length) return options[0];
  }
  return null;
}

async function readGltf(file) {
  if (file.endsWith(".glb")) return io.read(file);
  indexImages();
  const dir = path.dirname(file);
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  const resources = {};
  for (const b of json.buffers ?? []) resources[b.uri] = new Uint8Array(fs.readFileSync(path.join(dir, decodeURIComponent(b.uri))));
  for (const image of json.images ?? []) {
    if (!image.uri) continue;
    const found = resolveImage(dir, decodeURIComponent(image.uri));
    if (!found) throw new Error(`${path.basename(file)}: cannot find texture ${image.uri}`);
    resources[image.uri] = new Uint8Array(fs.readFileSync(found));
  }
  return io.readJSON({ json, resources });
}

// ---------------------------------------------------------------------------
// Character assembly
// ---------------------------------------------------------------------------

const skinOf = doc => doc.getRoot().listSkins()[0];

/** Keep only the triangles whose three vertices are mostly weighted to the given bones. */
function keepBones(prim, skin, bones) {
  const names = skin.listJoints().map(j => j.getName());
  const keep = new Set(bones.map(b => names.indexOf(b)));
  const joints = prim.getAttribute("JOINTS_0");
  const weights = prim.getAttribute("WEIGHTS_0");
  const indices = prim.getIndices();
  const ok = new Uint8Array(joints.getCount());
  const j = [];
  const w = [];
  for (let v = 0; v < ok.length; v++) {
    joints.getElement(v, j);
    weights.getElement(v, w);
    let sum = 0;
    for (let k = 0; k < 4; k++) if (keep.has(j[k])) sum += w[k];
    ok[v] = sum >= 0.5 ? 1 : 0;
  }
  const source = indices.getArray();
  const kept = [];
  for (let t = 0; t < source.length; t += 3) {
    if (ok[source[t]] && ok[source[t + 1]] && ok[source[t + 2]]) kept.push(source[t], source[t + 1], source[t + 2]);
  }
  indices.setArray(new Uint32Array(kept));
  compactPrimitive(prim);
  return kept.length / 3;
}

/** Copy skinned mesh nodes from a part file and bind them to the outfit's skeleton. */
async function addPart(doc, part) {
  const src = await readGltf(part.file);
  const srcSkin = skinOf(src);
  const skin = skinOf(doc);
  const srcNames = srcSkin.listJoints().map(j => j.getName()).join();
  if (srcNames !== skin.listJoints().map(j => j.getName()).join()) throw new Error(`${path.basename(part.file)}: skeleton joint order differs from the outfit`);
  const armature = skin.listJoints()[0].getParentNode();
  const nodes = src.getRoot().listNodes().filter(n => n.getMesh() && n.getSkin() && (!part.nodes || part.nodes.includes(n.getName())));
  if (!nodes.length) throw new Error(`${path.basename(part.file)}: none of ${part.nodes} found`);
  if (part.headOnly) for (const n of nodes) for (const p of n.getMesh().listPrimitives()) keepBones(p, srcSkin, HEAD_BONES);
  const map = copyToDocument(doc, src, nodes);
  for (const n of nodes) {
    const copy = map.get(n);
    copy.setSkin(skin);
    armature.addChild(copy);
  }
  // The copy brought its own skeleton along; nothing references it now.
  const copiedSkin = map.get(srcSkin);
  if (copiedSkin) {
    for (const joint of copiedSkin.listJoints()) joint.dispose();
    copiedSkin.dispose();
  }
}

async function imageBytes(file, size) {
  return new Uint8Array(await sharp(file).resize(size, size, { fit: "inside" }).png().toBuffer());
}

/** Rotate one hue band of a texture to a new hue (keeps shading); optionally darken everything else. */
async function recolorTexture(texture, { hue, from, sat = 0.95, val = 0.82, others = 1 }, size) {
  const { data, info } = await sharp(Buffer.from(texture.getImage())).resize(size, size, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d > 1e-5) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : d / max;
    let v = max;
    let nh = h, ns = s;
    if (h >= from[0] && h <= from[1] && s > 0.12) {
      nh = hue;
      ns = Math.min(1, s * sat);
      v *= val;
    } else {
      v *= others;
    }
    const c = v * ns, x = c * (1 - Math.abs(((nh / 60) % 2) - 1)), m = v - c;
    const [rr, gg, bb] = nh < 60 ? [c, x, 0] : nh < 120 ? [x, c, 0] : nh < 180 ? [0, c, x] : nh < 240 ? [0, x, c] : nh < 300 ? [x, 0, c] : [c, 0, x];
    data[i] = Math.round((rr + m) * 255);
    data[i + 1] = Math.round((gg + m) * 255);
    data[i + 2] = Math.round((bb + m) * 255);
  }
  texture.setImage(new Uint8Array(await sharp(data, { raw: info }).png().toBuffer()));
  texture.setMimeType("image/png");
}

function triangles(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  return Math.round(n);
}

async function buildCharacter(id, spec, lod) {
  const doc = await readGltf(FILES.outfit(spec.outfit));
  for (const node of doc.getRoot().listNodes()) if (spec.drop.includes(node.getName())) node.dispose();
  for (const part of spec.parts) await addPart(doc, part);
  const materials = doc.getRoot().listMaterials();
  if (spec.baseColor) {
    const mat = materials.find(m => m.getName() === spec.baseColor.material);
    mat.getBaseColorTexture().setImage(await imageBytes(FILES.outfitTexture(spec.baseColor.file), lod.baseColor)).setMimeType("image/png");
  }
  if (spec.recolor) {
    const mat = materials.find(m => m.getName() === spec.recolor.material);
    await recolorTexture(mat.getBaseColorTexture(), spec.recolor, lod.baseColor);
  }
  // The base kit's hair texture is near-white and tinted per character.
  if (spec.hair) for (const m of materials) if (/^MI_Hair/.test(m.getName())) m.setBaseColorFactor([...spec.hair, 1]);
  // One scene, named after the character, with the armature at its root.
  const scene = doc.getRoot().listScenes()[0];
  scene.setName(id);
  await doc.transform(prune(), dedup());
  if (lod.ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: lod.ratio, error: 0.004 }));
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [lod.baseColor, lod.baseColor], slots: /^baseColor/, quality: 86 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [lod.other, lod.other], slots: /^(?!baseColor)/, quality: 82 }),
    prune(),
    unpartition(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = path.join(OUT, "characters", `${id}${lod.suffix}.glb`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await io.write(file, doc);
  return { file, triangles: triangles(doc) };
}

// ---------------------------------------------------------------------------
// Motion library
// ---------------------------------------------------------------------------

async function buildMotion() {
  const doc = await readGltf(FILES.ual1);
  const ual2 = await readGltf(FILES.ual2);
  const outfit = await readGltf(FILES.outfit("Male_Ranger"));
  const nodeByName = new Map(doc.getRoot().listNodes().map(n => [n.getName(), n]));

  // Bring UAL2's clips over and point their channels at UAL1's (identical) skeleton.
  const wantedUal2 = new Set(Object.values(CLIPS).filter(([lib]) => lib === "ual2").map(([, name]) => name));
  const ual1Clips = new Set(doc.getRoot().listAnimations());
  const map = copyToDocument(doc, ual2, ual2.getRoot().listAnimations().filter(a => wantedUal2.has(a.getName())));
  for (const anim of map.values()) {
    if (anim.propertyType !== "Animation") continue;
    for (const ch of anim.listChannels()) ch.setTargetNode(nodeByName.get(ch.getTargetNode().getName()));
  }

  // Character rest pose for the pelvis retarget.
  const charPelvis = outfit.getRoot().listNodes().find(n => n.getName() === "pelvis").getTranslation();
  const ualPelvis = nodeByName.get("pelvis").getTranslation();
  const hipRatio = charPelvis[2] / ualPelvis[2];

  const keep = new Map(); // source animation -> canonical name
  for (const [canonical, [lib, name]] of Object.entries(CLIPS)) {
    const anim = doc.getRoot().listAnimations().find(a => a.getName() === name && ual1Clips.has(a) === (lib === "ual1"));
    if (!anim) throw new Error(`clip ${lib}:${name} not found`);
    if (keep.has(anim)) throw new Error(`clip ${name} mapped twice`);
    keep.set(anim, canonical);
  }
  // Metres the root travels per play-through, from the root-motion files: a
  // locomotion clip played at rate 1 plants its feet exactly when the body
  // moves this far per cycle, which is what gait sync divides by.
  const travel = {};
  for (const [lib, file] of [["ual1", FILES.ual1RM], ["ual2", FILES.ual2RM]]) {
    const rm = await io.read(file);
    for (const anim of rm.getRoot().listAnimations()) {
      const ch = anim.listChannels().find(c => c.getTargetNode().getName() === "root" && c.getTargetPath() === "translation");
      if (!ch) continue;
      const out = ch.getSampler().getOutput();
      const first = out.getElement(0, []);
      const last = out.getElement(out.getCount() - 1, []);
      travel[`${lib}:${anim.getName()}`] = Math.hypot(last[0] - first[0], last[1] - first[1], last[2] - first[2]) * hipRatio;
    }
  }
  const sourceOf = Object.fromEntries(Object.entries(CLIPS).map(([canonical, [lib, name]]) => [canonical, `${lib}:${name}`]));

  const durations = {};
  const metres = {};
  for (const anim of doc.getRoot().listAnimations()) {
    const canonical = keep.get(anim);
    if (!canonical) {
      // Samplers outlive their animation unless disposed, and keep their keyframes alive through prune().
      for (const ch of anim.listChannels()) ch.dispose();
      for (const s of anim.listSamplers()) s.dispose();
      anim.dispose();
      continue;
    }
    anim.setName(canonical);
    for (const ch of anim.listChannels()) {
      const target = ch.getTargetNode().getName();
      const p = ch.getTargetPath();
      const sampler = ch.getSampler();
      if (p === "scale" || (p === "translation" && target !== "pelvis")) {
        ch.dispose();
        sampler.dispose();
        continue;
      }
      if (p === "translation") {
        // pelvis: the character's own rest position plus the clip's motion, scaled to its hips.
        const out = sampler.getOutput().clone();
        const arr = out.getArray();
        for (let i = 0; i < arr.length; i += 3) for (let k = 0; k < 3; k++) arr[i + k] = charPelvis[k] + (arr[i + k] - ualPelvis[k]) * hipRatio;
        out.setArray(arr);
        sampler.setOutput(out);
      }
    }
    let duration = 0;
    for (const s of anim.listSamplers()) duration = Math.max(duration, s.getInput().getMax([])[0]);
    durations[canonical] = +duration.toFixed(3);
    const loop = /_Loop$/.test(CLIPS[canonical][1]);
    metres[canonical] = +(travel[sourceOf[canonical]] ?? 0).toFixed(3);
    // three's GLTFLoader copies these into AnimationClip.userData.
    anim.setExtras({ loop, metresPerCycle: metres[canonical], source: CLIPS[canonical].join(" ") });
  }
  // The clip file carries no mesh: only the named nodes its tracks target.
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) node.setMesh(null).setSkin(null);
  doc.getRoot().listScenes()[0].setName("farshore-motion");
  await doc.transform(prune({ keepLeaves: true }), resample(), dedup(), unpartition(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const file = path.join(OUT, "animations", "farshore-motion.glb");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await io.write(file, doc);
  return { file, durations, metres, hipRatio };
}

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const publicUrl = file => "/" + path.relative(path.join(ROOT, "public"), file).split(path.sep).join("/");
const source = (pack, file) => ({
  author: "Quaternius",
  pack: PACKS[pack].title,
  page: PACKS[pack].page,
  download: PACKS[pack].download,
  file: path.basename(file),
  licence: "CC0-1.0",
});

async function main() {
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  if (!fs.existsSync(SRC)) throw new Error(`No packs at ${SRC}. Run: python -I scripts/fetch-quaternius.py (then unzip each into its pack's x/ folder)`);
  const assets = [];
  for (const [id, spec] of Object.entries(CHARACTERS)) {
    for (const lod of LODS) {
      const { file, triangles: tris } = await buildCharacter(id, spec, lod);
      const bytes = fs.statSync(file).size;
      console.log(`${publicUrl(file)}  ${(bytes / 1e6).toFixed(2)} MB  ${tris} triangles`);
      assets.push({
        id: `character.${id}${lod.suffix}`,
        kind: "character",
        label: spec.label,
        url: publicUrl(file),
        bytes,
        sha256: sha256(file),
        triangles: tris,
        licence: "CC0-1.0",
        attributionRequired: false,
        sources: [source("outfits", FILES.outfit(spec.outfit)), ...[...new Set(spec.parts.map(p => p.file))].map(f => source("base", f))],
        modifications: [...spec.modifications, `Textures resized to ${lod.baseColor}px (colour) / ${lod.other}px (other) and stored as WebP`, ...(lod.ratio < 1 ? [`Simplified to about ${Math.round(lod.ratio * 100)}% of the vertices (meshoptimizer)`] : []), "Meshopt-compressed (EXT_meshopt_compression, KHR_mesh_quantization)"],
      });
    }
  }
  const motion = await buildMotion();
  const bytes = fs.statSync(motion.file).size;
  console.log(`${publicUrl(motion.file)}  ${(bytes / 1e6).toFixed(2)} MB  ${Object.keys(motion.durations).length} clips (hip ratio ${motion.hipRatio.toFixed(3)})`);
  assets.push({
    id: "animations.farshore-motion",
    kind: "animations",
    label: "Farshore motion library",
    url: publicUrl(motion.file),
    bytes,
    sha256: sha256(motion.file),
    clips: Object.fromEntries(Object.entries(CLIPS).map(([canonical, [lib, name]]) => [canonical, { source: `${lib === "ual1" ? "UAL1" : "UAL2"} ${name}`, duration: motion.durations[canonical], metresPerCycle: motion.metres[canonical] }])),
    licence: "CC0-1.0",
    attributionRequired: false,
    sources: [source("ual1", FILES.ual1), source("ual2", FILES.ual2)],
    modifications: [
      "In-place (no root motion) versions; clips renamed to Farshore's canonical names",
      `Retargeted to the outfit skeleton: rotations kept, bone translation/scale tracks dropped, pelvis track re-based on the character rest pose and scaled by ${motion.hipRatio.toFixed(3)}`,
      "Redundant keyframes resampled away; meshopt-compressed",
    ],
  });
  const manifestPath = path.join(OUT, "asset-manifest.json");
  const retained = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8")).assets.filter(asset => asset.kind === "controller-glyph")
    : [];
  const manifest = {
    $schema: "Farshore asset manifest v1",
    note: "3D characters, animation and HUD glyphs. Licences are also summarised in docs/ASSET_LICENSES.md; the painted 2D art is credited in docs/ART-CREDITS.md. Rebuild the 3D assets with scripts/build-character-assets.mjs.",
    built: BUILT,
    licencesAllowed: ["CC0-1.0", "project-original"],
    assets: [...assets, ...retained],
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`wrote ${publicUrl(path.join(OUT, "asset-manifest.json"))}`);
}

await main();
