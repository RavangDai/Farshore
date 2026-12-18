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
import { pathToFileURL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { compactPrimitive, copyToDocument, dedup, meshopt, prune, resample, simplify, textureCompress, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, ".tmp", "asset-sources", "quaternius");
const OUT = path.join(ROOT, "public", "assets");
const BUILT = new Date().toISOString().slice(0, 10);

export const PACKS = {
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
export const packFile = (pack, rel) => path.join(SRC, PACKS[pack].dir, rel);

export const FILES = {
  ual1: packFile("ual1", "Unreal-Godot/UAL1_Standard.glb"),
  ual2: packFile("ual2", "Unreal-Godot/UAL2_Standard.glb"),
  // The root-motion twins, read only to measure how far each clip travels.
  ual1RM: packFile("ual1", "Unreal-Godot/UAL1_Standard_RM.glb"),
  ual2RM: packFile("ual2", "Unreal-Godot/UAL2_Standard_RM.glb"),
  baseMale: packFile("base", "Base Characters/Godot - UE/Superhero_Male_FullBody.gltf"),
  baseFemale: packFile("base", "Base Characters/Godot - UE/Superhero_Female_FullBody.gltf"),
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
export const HEAD_BONES = ["Head", "neck_01"];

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

/**
 * The Harbor of Ithaca's townspeople (Phase 4): their own clip library, so the
 * trials' farshore-motion.glb stays exactly as it is. Canonical name -> source.
 */
export const ITHACA_CLIPS = {
  idle: ["ual1", "Idle_Loop"],
  walk: ["ual1", "Walk_Loop"],
  walk_formal: ["ual1", "Walk_Formal_Loop"],
  walk_carry: ["ual2", "Walk_Carry_Loop"],
  talk: ["ual1", "Idle_Talking_Loop"],
  sit_enter: ["ual1", "Sitting_Enter"],
  sit: ["ual1", "Sitting_Idle_Loop"],
  sit_talk: ["ual1", "Sitting_Talking_Loop"],
  sit_exit: ["ual1", "Sitting_Exit"],
  kneel_work: ["ual1", "Fixing_Kneeling"],
  chop: ["ual2", "TreeChopping_Loop"],
  harvest: ["ual2", "Farm_Harvest"],
  water: ["ual2", "Farm_Watering"],
  push: ["ual1", "Push_Loop"],
  open_chest: ["ual2", "Chest_Open"],
  drink: ["ual2", "Consume"],
  rail: ["ual2", "Idle_Rail_Loop"],
  call: ["ual2", "Idle_Rail_Call"],
  fold_arms: ["ual2", "Idle_FoldArms_Loop"],
  no: ["ual2", "Idle_No_Loop"],
  yes: ["ual2", "Yes"],
  lantern: ["ual2", "Idle_Lantern_Loop"],
  shield: ["ual2", "Idle_Shield_Loop"],
  torch: ["ual1", "Idle_Torch_Loop"],
  sword_idle: ["ual1", "Sword_Idle"],
  sword_slash: ["ual2", "Sword_Regular_A"],
  jab: ["ual1", "Punch_Jab"],
  dance: ["ual1", "Dance_Loop"],
  throw: ["ual2", "OverhandThrow"],
  interact: ["ual1", "Interact"],
  pick_up: ["ual1", "PickUp_Table"],
};

const PEASANT_2 = { material: "MI_Peasant", file: "Peasant/T_Peasant_2_BaseColor.png" };
const RANGER_3 = { material: "MI_Ranger", file: "Ranger/T_Ranger_3_BaseColor.png" };
/** Dye the pale linen (light, unsaturated) to a cloth colour, keeping its folds; leather stays. */
const linen = (tint, amount = 0.92) => ({ s: [0, 0.42], v: [0.5, 1], tint, amount });
/** Dye the mid-brown wool (trousers, cloaks) toward a colour. */
const wool = (tint, amount = 0.7) => ({ h: [0, 50], s: [0.25, 1], v: [0.18, 0.5], tint, amount });
const male = (hair) => [
  { pack: "base", file: FILES.baseMale, nodes: ["SuperHero_Male"], headOnly: true },
  { pack: "base", file: FILES.baseMale, nodes: ["Eyes", "Eyebrows"] },
  ...hair.map(h => ({ pack: "base", file: FILES.hair(h), nodes: null })),
];
const female = (hair) => [
  { pack: "base", file: FILES.baseFemale, nodes: ["Superhero_Female"], headOnly: true },
  { pack: "base", file: FILES.baseFemale, nodes: ["Eyes", "Eyebrows"] },
  ...hair.map(h => ({ pack: "base", file: FILES.hair(h), nodes: null })),
];
const FULL_ONLY = [LODS[0]];
const LOD1_ONLY = [LODS[1]];

export const ITHACA_CHARACTERS = {
  nestor: {
    label: "Nestor the shipwright", outfit: "Male_Peasant", drop: [], lods: FULL_ONLY,
    dye: [linen([0.78, 0.66, 0.46]), wool([0.32, 0.22, 0.14], 0.5)], hair: [0.62, 0.6, 0.57],
    parts: male(["Hair_Buzzed", "Hair_Beard"]),
    modifications: ["Peasant outfit; the linen dyed sandy ochre, the wool darkened to tar-brown", "Base head, eyes and brows; Hair_Buzzed and Hair_Beard tinted grey"],
  },
  doros: {
    label: "Doros the fisherman", outfit: "Male_Peasant", drop: [], lods: FULL_ONLY, baseColor: PEASANT_2,
    dye: [linen([0.36, 0.5, 0.6]), wool([0.24, 0.27, 0.3], 0.55)], hair: [0.36, 0.34, 0.32],
    parts: male(["Hair_Long", "Hair_Beard"]),
    modifications: ["Peasant outfit (second colour variant); the linen dyed faded sea-blue, the wool weathered grey", "Base head, eyes and brows; Hair_Long and Hair_Beard tinted salt-grey"],
  },
  andros: {
    label: "Andros the innkeeper", outfit: "Male_Peasant", drop: [], lods: FULL_ONLY,
    dye: [linen([0.55, 0.16, 0.18]), wool([0.2, 0.13, 0.1], 0.45)], hair: [0.06, 0.05, 0.05],
    parts: male(["Hair_Buzzed", "Hair_Beard"]),
    modifications: ["Peasant outfit; the linen dyed wine-red, the wool darkened", "Base head, eyes and brows; Hair_Buzzed and Hair_Beard tinted black"],
  },
  leon: {
    label: "Leon the training master", outfit: "Male_Ranger", drop: ["Male_Ranger_Head_Hood"], lods: FULL_ONLY,
    recolor: { material: "MI_Ranger", hue: 356, from: [70, 170], sat: 0.9, val: 0.78 }, hair: [0.11, 0.08, 0.06],
    parts: male(["Hair_Buzzed"]),
    modifications: ["Ranger outfit without its hood; its greens hue-shifted to crimson", "Base head, eyes and brows; Hair_Buzzed tinted dark brown"],
  },
  thalia: {
    label: "Thalia the merchant", outfit: "Female_Peasant", drop: [], lods: FULL_ONLY,
    dye: [linen([0.74, 0.29, 0.22]), wool([0.55, 0.36, 0.12], 0.6)], hair: [0.36, 0.14, 0.07],
    parts: female(["Hair_Buns"]),
    modifications: ["Peasant outfit (female); the linen dyed madder-red, the wool saffron-brown", "Female base head, eyes and brows; Hair_Buns tinted auburn"],
  },
  kallista: {
    label: "Kallista the priestess", outfit: "Female_Ranger", drop: ["Female_Ranger_Head_Hood"], lods: FULL_ONLY, baseColor: RANGER_3,
    dye: [{ h: [0, 50], s: [0.25, 1], v: [0.12, 0.6], tint: [0.86, 0.84, 0.78], amount: 0.75 }, linen([0.95, 0.94, 0.9], 0.6)], hair: [0.05, 0.04, 0.04],
    parts: female(["Hair_Long"]),
    modifications: ["Ranger outfit (linen and gold variant) without its hood; its leather bleached to temple white, gold kept", "Female base head, eyes and brows; Hair_Long tinted black"],
  },
  "citizen-a": {
    label: "Ithacan citizen (navy)", outfit: "Male_Peasant", drop: [], lods: LOD1_ONLY,
    dye: [linen([0.2, 0.27, 0.42])], hair: [0.25, 0.16, 0.09],
    parts: male(["Hair_SimpleParted"]),
    modifications: ["Peasant outfit; the linen dyed navy", "Base head, eyes and brows; Hair_SimpleParted"],
  },
  "citizen-b": {
    label: "Ithacan citizen (olive)", outfit: "Male_Peasant", drop: [], lods: LOD1_ONLY, baseColor: PEASANT_2,
    dye: [linen([0.48, 0.47, 0.28])], hair: [0.3, 0.26, 0.22],
    parts: male(["Hair_Buzzed", "Hair_Beard"]),
    modifications: ["Peasant outfit (second colour variant); the linen dyed olive", "Base head, eyes and brows; Hair_Buzzed and Hair_Beard"],
  },
  "citizen-c": {
    label: "Ithacan citizen (turquoise)", outfit: "Female_Peasant", drop: [], lods: LOD1_ONLY,
    dye: [linen([0.24, 0.5, 0.48])], hair: [0.22, 0.13, 0.07],
    parts: female(["Hair_Long"]),
    modifications: ["Peasant outfit (female); the linen dyed turquoise", "Female base head, eyes and brows; Hair_Long"],
  },
  "citizen-d": {
    label: "Ithacan citizen (crimson)", outfit: "Female_Peasant", drop: [], lods: LOD1_ONLY, baseColor: PEASANT_2,
    dye: [linen([0.6, 0.2, 0.19])], hair: [0.06, 0.05, 0.05],
    parts: female(["Hair_Buns"]),
    modifications: ["Peasant outfit (female, second colour variant); the linen dyed crimson", "Female base head, eyes and brows; Hair_Buns tinted black"],
  },
  guard: {
    label: "Harbour guard", outfit: "Male_Ranger", drop: ["Male_Ranger_Head_Hood"], lods: LOD1_ONLY, baseColor: RANGER_3,
    recolor: { material: "MI_Ranger", hue: 34, from: [42, 170], sat: 0.85, val: 1.05 },
    dye: [linen([0.52, 0.12, 0.12])], hair: [0.1, 0.07, 0.05],
    parts: male(["Hair_Buzzed", "Hair_Beard"]),
    modifications: ["Ranger outfit (linen and gold variant) without its hood; trims hue-shifted to bronze, the linen dyed crimson", "Base head, eyes and brows; Hair_Buzzed and Hair_Beard"],
  },
};

/**
 * The Odyssey campaign (Phase 5): the hero's sword-and-shield moves, and the
 * crew's and the Lotus wardens' bodies. Its own library, so the trials'
 * farshore-motion.glb and Ithaca's library stay exactly as they are.
 */
export const CAMPAIGN_CLIPS = {
  idle: ["ual1", "Idle_Loop"],
  walk: ["ual1", "Walk_Loop"],
  jog: ["ual1", "Jog_Fwd_Loop"],
  sprint: ["ual1", "Sprint_Loop"],
  sword_idle: ["ual1", "Sword_Idle"],
  sword_a: ["ual2", "Sword_Regular_A"],
  sword_a_rec: ["ual2", "Sword_Regular_A_Rec"],
  sword_b: ["ual2", "Sword_Regular_B"],
  sword_b_rec: ["ual2", "Sword_Regular_B_Rec"],
  sword_c: ["ual2", "Sword_Regular_C"],
  sword_heavy: ["ual1", "Sword_Attack"],
  sword_dash: ["ual2", "Sword_Dash"],
  sword_block: ["ual2", "Sword_Block"],
  shield: ["ual2", "Idle_Shield_Loop"],
  shield_break: ["ual2", "Idle_Shield_Break"],
  shield_bash: ["ual2", "Shield_OneShot"],
  hook: ["ual2", "Melee_Hook"],
  roll: ["ual1", "Roll"],
  hit_chest: ["ual1", "Hit_Chest"],
  hit_head: ["ual1", "Hit_Head"],
  knockback: ["ual2", "Hit_Knockback"],
  death: ["ual1", "Death01"],
  get_up: ["ual2", "LayToIdle"],
  dazed: ["ual2", "Zombie_Idle_Loop"],
  sit: ["ual1", "Sitting_Idle_Loop"],
  sit_exit: ["ual1", "Sitting_Exit"],
  talk: ["ual1", "Idle_Talking_Loop"],
  call: ["ual2", "Idle_Rail_Call"],
  fold_arms: ["ual2", "Idle_FoldArms_Loop"],
  kneel_work: ["ual1", "Fixing_Kneeling"],
  push: ["ual1", "Push_Loop"],
  yes: ["ual2", "Yes"],
  no: ["ual2", "Idle_No_Loop"],
  climb: ["ual2", "ClimbUp_1m"],
  swim: ["ual1", "Swim_Idle_Loop"],
};

/** Odysseus's three surviving crewmen and the Lotus wardens' captain. */
export const CAMPAIGN_CHARACTERS = {
  polites: {
    label: "Polites, Odysseus's friend", outfit: "Male_Peasant", drop: [], lods: FULL_ONLY,
    dye: [linen([0.42, 0.52, 0.58]), wool([0.3, 0.2, 0.12], 0.55)], hair: [0.36, 0.3, 0.25],
    parts: male(["Hair_Buzzed", "Hair_Beard"]),
    modifications: ["Peasant outfit; the linen dyed sea-grey blue, the wool darkened", "Base head, eyes and brows; Hair_Buzzed and Hair_Beard tinted grey-brown"],
  },
  eurylochus: {
    label: "Eurylochus, second in command", outfit: "Male_Ranger", drop: ["Male_Ranger_Head_Hood"], lods: FULL_ONLY, baseColor: RANGER_3,
    recolor: { material: "MI_Ranger", hue: 34, from: [42, 170], sat: 0.85, val: 1.05 },
    dye: [linen([0.2, 0.3, 0.44])], hair: [0.05, 0.045, 0.04],
    parts: male(["Hair_SimpleParted", "Hair_Beard"]),
    modifications: ["Ranger outfit (linen and gold variant) without its hood; trims hue-shifted to bronze, the linen dyed indigo", "Base head, eyes and brows; Hair_SimpleParted and Hair_Beard tinted black"],
  },
  elpenor: {
    label: "Elpenor, the youngest of the crew", outfit: "Male_Peasant", drop: [], lods: FULL_ONLY, baseColor: PEASANT_2,
    dye: [linen([0.8, 0.6, 0.3])], hair: [0.42, 0.27, 0.14],
    parts: male(["Hair_Buzzed"]),
    modifications: ["Peasant outfit (second colour variant); the linen dyed saffron", "Base head, eyes and brows; Hair_Buzzed tinted light brown, no beard"],
  },
  "warden-captain": {
    label: "The Warden of the Shore", outfit: "Male_Ranger", drop: [], lods: FULL_ONLY,
    recolor: { material: "MI_Ranger", hue: 318, from: [55, 175], sat: 0.7, val: 0.5, others: 0.48 },
    parts: [
      { pack: "base", file: FILES.baseMale, nodes: ["SuperHero_Male"], headOnly: true },
      { pack: "base", file: FILES.baseMale, nodes: ["Eyes"] },
    ],
    modifications: ["Hooded Ranger outfit; its green cloth hue-shifted to a dark lotus crimson and its leather blackened", "Head and eyes from Superhero_Male_FullBody (body triangles removed)"],
  },
};

export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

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

export async function readGltf(file) {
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
export function keepBones(prim, skin, bones) {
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
export async function addPart(doc, part) {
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

/**
 * Dye a texture: each pixel takes the first operation whose hue/saturation/value
 * ranges it falls in, and moves toward the operation's colour scaled by its own
 * brightness (so folds and seams keep their shading).
 */
async function dyeTexture(texture, ops, size) {
  const { data, info } = await sharp(Buffer.from(texture.getImage())).resize(size, size, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const inside = (v, range) => !range || (v >= range[0] && v <= range[1]);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d > 1e-5) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : d / max;
    const op = ops.find(o => inside(h, o.h) && inside(s, o.s) && inside(max, o.v));
    if (!op) continue;
    const lum = 0.3 * r + 0.59 * g + 0.11 * b;
    const k = Math.min(1.25, lum / 0.62);
    for (let c = 0; c < 3; c++) {
      const from = [r, g, b][c];
      const to = Math.min(1, op.tint[c] * k);
      data[i + c] = Math.round((from + (to - from) * op.amount) * 255);
    }
  }
  texture.setImage(new Uint8Array(await sharp(data, { raw: info }).png().toBuffer()));
  texture.setMimeType("image/png");
}

export function triangles(doc) {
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
  if (spec.dye) {
    const mat = materials.find(m => m.getName() === (spec.baseColor?.material ?? spec.recolor?.material ?? (spec.outfit.endsWith("Ranger") ? "MI_Ranger" : "MI_Peasant")));
    await dyeTexture(mat.getBaseColorTexture(), spec.dye, lod.baseColor);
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

async function buildMotion(clips = CLIPS, name = "farshore-motion") {
  const doc = await readGltf(FILES.ual1);
  const ual2 = await readGltf(FILES.ual2);
  const outfit = await readGltf(FILES.outfit("Male_Ranger"));
  const nodeByName = new Map(doc.getRoot().listNodes().map(n => [n.getName(), n]));

  // Bring UAL2's clips over and point their channels at UAL1's (identical) skeleton.
  const wantedUal2 = new Set(Object.values(clips).filter(([lib]) => lib === "ual2").map(([, name]) => name));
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
  for (const [canonical, [lib, name]] of Object.entries(clips)) {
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
  const sourceOf = Object.fromEntries(Object.entries(clips).map(([canonical, [lib, name]]) => [canonical, `${lib}:${name}`]));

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
    const loop = /_Loop$/.test(clips[canonical][1]);
    metres[canonical] = +(travel[sourceOf[canonical]] ?? 0).toFixed(3);
    // three's GLTFLoader copies these into AnimationClip.userData.
    anim.setExtras({ loop, metresPerCycle: metres[canonical], source: clips[canonical].join(" ") });
  }
  // The clip file carries no mesh: only the named nodes its tracks target.
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) node.setMesh(null).setSkin(null);
  doc.getRoot().listScenes()[0].setName(name);
  // The pelvis rest the clips were re-based on (a character with other hips offsets by the difference).
  doc.getRoot().listScenes()[0].setExtras({ pelvisRest: charPelvis });
  await doc.transform(prune({ keepLeaves: true }), resample(), dedup(), unpartition(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const file = path.join(OUT, "animations", `${name}.glb`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await io.write(file, doc);
  return { file, durations, metres, hipRatio };
}

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

export const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
export const publicUrl = file => "/" + path.relative(path.join(ROOT, "public"), file).split(path.sep).join("/");
export const source = (pack, file) => ({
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
  // `node scripts/build-character-assets.mjs ithaca` rebuilds only the Harbor of Ithaca's people and clips.
  // `... campaign` rebuilds only the Odyssey campaign's crew, captain and combat clips.
  const onlyCampaign = process.argv.slice(2).includes("campaign");
  const onlyIthaca = process.argv.slice(2).includes("ithaca");
  const partial = onlyIthaca || onlyCampaign;
  const characters = onlyCampaign ? CAMPAIGN_CHARACTERS : onlyIthaca ? ITHACA_CHARACTERS : { ...CHARACTERS, ...ITHACA_CHARACTERS, ...CAMPAIGN_CHARACTERS };
  const assets = [];
  for (const [id, spec] of Object.entries(characters)) {
    for (const lod of spec.lods ?? LODS) {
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
  const campaignLib = { id: "farshore-combat", clips: CAMPAIGN_CLIPS, label: "The Odyssey's combat and crew motion library" };
  const libraries = onlyCampaign
    ? [campaignLib]
    : onlyIthaca
      ? [{ id: "ithaca-motion", clips: ITHACA_CLIPS, label: "Harbor of Ithaca townspeople's motion library" }]
      : [{ id: "farshore-motion", clips: CLIPS, label: "Farshore motion library" }, { id: "ithaca-motion", clips: ITHACA_CLIPS, label: "Harbor of Ithaca townspeople's motion library" }, campaignLib];
  for (const lib of libraries) {
    const motion = await buildMotion(lib.clips, lib.id);
    const bytes = fs.statSync(motion.file).size;
    console.log(`${publicUrl(motion.file)}  ${(bytes / 1e6).toFixed(2)} MB  ${Object.keys(motion.durations).length} clips (hip ratio ${motion.hipRatio.toFixed(3)})`);
    assets.push({
      id: `animations.${lib.id}`,
      kind: "animations",
      label: lib.label,
      url: publicUrl(motion.file),
      bytes,
      sha256: sha256(motion.file),
      clips: Object.fromEntries(Object.entries(lib.clips).map(([canonical, [l, name]]) => [canonical, { source: `${l === "ual1" ? "UAL1" : "UAL2"} ${name}`, duration: motion.durations[canonical], metresPerCycle: motion.metres[canonical] }])),
      licence: "CC0-1.0",
      attributionRequired: false,
      sources: [source("ual1", FILES.ual1), source("ual2", FILES.ual2)],
      modifications: [
        "In-place (no root motion) versions; clips renamed to Farshore's canonical names",
        `Retargeted to the outfit skeleton: rotations kept, bone translation/scale tracks dropped, pelvis track re-based on the character rest pose and scaled by ${motion.hipRatio.toFixed(3)}`,
        "Redundant keyframes resampled away; meshopt-compressed",
      ],
    });
  }
  const manifestPath = path.join(OUT, "asset-manifest.json");
  const rebuilt = new Set(assets.map(a => a.id));
  // Keep the HUD glyphs, and on a partial build every asset it did not rebuild.
  const retained = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8")).assets.filter(asset => !rebuilt.has(asset.id) && (asset.kind === "controller-glyph" || partial))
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

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
