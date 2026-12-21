import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { GALE_CREW, GALE_DECK, GALE_KAEL, GALE_LAND, GALE_SHORE } from "../src/lib/story/voyage-assets.ts";

if (!process.argv.includes("--manifest-only")) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
  const models = process.argv.includes("--headland-only") ? ["gale-headland"] : ["gale-headland", "gale-deck"];
  for (const name of models) {
    const file = `public/assets/voyage/${name}.glb`;
    const doc = await io.read(file);
    for (const mesh of doc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
      // These materials receive the existing ship and limestone texture sets in the voyage scene.
      const material = primitive.getMaterial()?.getName();
      if (material !== "Gale kit oak" && material !== "Gale limestone") primitive.setAttribute("TEXCOORD_0", null);
    }
    await doc.transform(weld(), dedup());
    if (name === "gale-headland") await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: .60, error: .0018 }));
    await doc.transform(prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    await io.write(file, doc);
  }
}

const entries = [
  [GALE_LAND, "Farshore", "scripts/build-gale-kit.py"],
  [GALE_DECK, "Farshore", "scripts/build-gale-kit.py"],
  [GALE_SHORE, "Farshore's Gale coastline", "scripts/build-gale-kit.py"],
  [GALE_KAEL, "Farshore's Kael (odysseus.glb)", "scripts/build-crossing-kael.mjs --gale"],
  ...GALE_CREW.map(url => [url, "Quaternius Modular Character Outfits and Universal Base Characters", "scripts/build-gale-crew.mjs"]),
];
const assets = await Promise.all(entries.map(async ([url, source, generator]) => {
  const bytes = await readFile(`public${url}`);
  return { url, source, generator, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}));
await writeFile("public/assets/voyage/gale-manifest.json", `${JSON.stringify({ assets }, null, 2)}\n`);
