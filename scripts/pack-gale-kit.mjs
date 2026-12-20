import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
for (const name of ["gale-headland", "gale-deck"]) {
  const file = `public/assets/voyage/${name}.glb`;
  const doc = await io.read(file);
  await doc.transform(weld(), dedup());
  if (name === "gale-headland") await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: .60, error: .0018 }));
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(file, doc);
}
