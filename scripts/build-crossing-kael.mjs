// Rebuild the close-up asset from Farshore's shipped Kael rig.
// Usage: node scripts/build-crossing-kael.mjs
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { Matrix3, Matrix4, Vector3 } from "three";
import sharp from "sharp";
import path from "node:path";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder,
});
const characters = path.resolve(import.meta.dirname, "../public/assets/characters");
const gale = process.argv.includes("--gale");
const doc = await io.read(path.join(characters, "odysseus.glb"));
await doc.transform(dequantize());
const root = doc.getRoot();
const gauss = (x, width) => Math.exp(-((x / width) ** 2));
const ease = v => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };

// The source GLB folds mesh quantization into the skin's inverse bind matrices.
const bindFrame = skin => new Matrix4().fromArray(skin.listJoints()[0].getWorldMatrix())
  .multiply(new Matrix4().fromArray(skin.getInverseBindMatrices().getElement(0, [])));

/** Refine the rounded surfaces used in close-up, carrying UVs and skinning onto each new edge vertex. */
function refine(primitive, curvature) {
  const channels = new Map(primitive.listSemantics().map(name => [name, { accessor: primitive.getAttribute(name), values: [] }]));
  const positions = channels.get("POSITION");
  for (const { accessor, values } of channels.values()) {
    for (let i = 0; i < accessor.getCount(); i++) values.push(...accessor.getElement(i, []));
  }
  const normal = channels.get("NORMAL").values;
  const joints = channels.get("JOINTS_0").values;
  const weights = channels.get("WEIGHTS_0").values;
  const indices = primitive.getIndices();
  const source = indices.getArray(), refined = [];
  const edges = new Map();
  const p = new Vector3(), q = new Vector3(), pn = new Vector3(), qn = new Vector3(), n = new Vector3(), v = new Vector3();

  function midpoint(a, b) {
    const key = a < b ? `${a}/${b}` : `${b}/${a}`;
    if (edges.has(key)) return edges.get(key);
    const index = positions.values.length / 3;
    edges.set(key, index);
    p.fromArray(positions.values, a * 3);
    q.fromArray(positions.values, b * 3);
    pn.fromArray(normal, a * 3).normalize();
    qn.fromArray(normal, b * 3).normalize();
    n.copy(pn).add(qn).normalize();
    v.copy(q).sub(p);
    const bulge = Math.max(0, qn.dot(v) - pn.dot(v)) * curvature;
    v.copy(p).lerp(q, 0.5).addScaledVector(n, bulge);
    positions.values.push(v.x, v.y, v.z);
    normal.push(n.x, n.y, n.z);
    const influences = new Map();
    for (const vertex of [a, b]) for (let i = 0; i < 4; i++) {
      const offset = vertex * 4 + i, joint = joints[offset];
      influences.set(joint, (influences.get(joint) ?? 0) + weights[offset]);
    }
    const selected = [...influences].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const total = selected.reduce((sum, [, weight]) => sum + weight, 0) || 1;
    for (let i = 0; i < 4; i++) {
      joints.push(selected[i]?.[0] ?? 0);
      weights.push((selected[i]?.[1] ?? 0) / total);
    }
    for (const [name, { accessor, values }] of channels) {
      if (["POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0"].includes(name)) continue;
      const stride = accessor.getElementSize();
      for (let i = 0; i < stride; i++) values.push((values[a * stride + i] + values[b * stride + i]) * 0.5);
    }
    return index;
  }
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i], b = source[i + 1], c = source[i + 2];
    const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
    refined.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  for (const [name, { accessor, values }] of channels) {
    accessor.setNormalized(false).setArray(name === "JOINTS_0" ? Uint8Array.from(values) : Float32Array.from(values));
  }
  indices.setArray(Uint16Array.from(refined));
}

for (const node of root.listNodes().filter(node => node.getMesh())) {
  for (const part of node.getMesh().listPrimitives()) {
    if (["SuperHero_Male", "Hair_SimpleParted", "Hair_Beard"].includes(node.getName()) || part.getMaterial().getName() === "MI_Regular_Male") {
      refine(part, node.getName() === "SuperHero_Male" ? 0.12 : 0.08);
    }
  }
}

function sculpt(nodeName, shape, expressions = [], { material, pigment } = {}) {
  const node = root.listNodes().find(node => node.getName() === nodeName);
  const mesh = node.getMesh(), skin = node.getSkin();
  const decode = bindFrame(skin);
  const encode = decode.clone().invert();
  const intoWorldNormal = new Matrix3().getNormalMatrix(decode);
  const intoMeshNormal = new Matrix3().getNormalMatrix(encode);
  const names = expressions.map(([name]) => name);
  for (const primitive of mesh.listPrimitives()) {
    if (material && primitive.getMaterial().getName() !== material) continue;
    const positions = primitive.getAttribute("POSITION");
    const normals = primitive.getAttribute("NORMAL");
    const colors = primitive.getAttribute("COLOR_0");
    const original = positions.getArray(), sculpted = new Float32Array(original.length);
    const targets = expressions.map(() => new Float32Array(original.length));
    const position = new Vector3(), point = new Vector3(), posed = new Vector3();
    const normal = new Vector3(), tangent = new Vector3(), bitangent = new Vector3(), sample = new Vector3();
    const alongTangent = new Vector3(), alongBitangent = new Vector3();
    const up = new Vector3(0, 1, 0), side = new Vector3(1, 0, 0);
    for (let i = 0; i < original.length; i += 3) {
      point.fromArray(original, i).applyMatrix4(decode);
      const base = shape(point.x, point.y, point.z);
      position.set(...base).applyMatrix4(encode).toArray(sculpted, i);
      if (gale && pigment) {
        // Carry the source shading normals through the sculpt Jacobian. This keeps the
        // original soft transitions across UV seams and turns the new orbital and knuckle planes.
        normal.fromArray(normals.getElement(i / 3, [])).applyNormalMatrix(intoWorldNormal);
        tangent.crossVectors(normal, Math.abs(normal.y) < .8 ? up : side).normalize();
        bitangent.crossVectors(normal, tangent).normalize();
        sample.copy(point).addScaledVector(tangent, .00022);
        alongTangent.set(...shape(sample.x, sample.y, sample.z)).sub(sample.set(...base));
        sample.copy(point).addScaledVector(bitangent, .00022);
        alongBitangent.set(...shape(sample.x, sample.y, sample.z)).sub(sample.set(...base));
        normal.crossVectors(alongTangent, alongBitangent).applyNormalMatrix(intoMeshNormal);
        normals.setElement(i / 3, normal.toArray());
        if (colors) {
          const source = colors.getElement(i / 3, []);
          const tint = pigment(...base);
          for (let c = 0; c < 3; c++) source[c] = Math.min(1, Math.max(0, source[c] * tint[c]));
          colors.setElement(i / 3, source);
        }
      }
      expressions.forEach(([, expression], index) => {
        posed.set(...expression(...base)).applyMatrix4(encode).sub(position).toArray(targets[index], i);
      });
    }
    positions.setArray(sculpted);
    for (const delta of targets) {
      const accessor = doc.createAccessor().setType("VEC3").setArray(delta).setBuffer(positions.getBuffer());
      primitive.addTarget(doc.createPrimitiveTarget().setAttribute("POSITION", accessor));
    }
  }
  if (names.length) {
    mesh.setExtras({ ...mesh.getExtras(), targetNames: names });
    mesh.setWeights(names.map(() => 0));
  }
}

const eyeY = 1.6986, eyeX = 0.03375, eyeZ = 0.066;
function lid(x, y, z) {
  return gauss(Math.abs(x) - eyeX, 0.017) * gauss(y - eyeY, 0.014) * gauss(z - 0.080, 0.017);
}

const nearFace = (x, y, z, a, b, c, u, v, w) => gauss(Math.abs(x) - a, u) * gauss(y - b, v) * gauss(z - c, w);
const jawSet = (x, y, z) => {
  const jaw = nearFace(x, y, z, .036, 1.594, .077, .049, .031, .067);
  return [x + Math.sign(x) * jaw * .0012, y + jaw * .0025, z + jaw * .0007];
};

function facePigment(x, y, z) {
  const eyeRim = nearFace(x, y, z, .034, 1.695, .078, .018, .009, .016);
  const cheek = nearFace(x, y, z, .057, 1.664, .052, .022, .025, .033);
  const lips = nearFace(x, y, z, .012, 1.625, .095, .038, .008, .026);
  const cold = cheek * .041 + lips * .095;
  return [1 + cold - eyeRim * .09, 1 - cold * .56 - eyeRim * .13, 1 - cold * .52 - eyeRim * .10];
}

sculpt("SuperHero_Male", (x, y, z) => {
  const side = Math.abs(x);
  const cheek = gauss(side - 0.056, 0.022) * gauss(y - 1.677, 0.023) * gauss(z - 0.055, 0.045);
  const nose = gauss(side, 0.016) * gauss(y - 1.671, 0.022) * gauss(z - 0.096, 0.028);
  const lips = gauss(side, 0.034) * gauss(y - 1.625, 0.009) * gauss(z - 0.085, 0.020);
  const jaw = gauss(side - 0.055, 0.018) * gauss(y - 1.61, 0.022);
  const underEye = gauss(side - eyeX, .024) * gauss(y - (eyeY - .017), .009) * gauss(z - .077, .023);
  const bridge = gauss(side, .013) * gauss(y - 1.687, .013) * gauss(z - .088, .028);
  const upperLid = nearFace(x, y, z, eyeX, 1.705, .079, .017, .0038, .02);
  const lidCrease = nearFace(x, y, z, eyeX, 1.711, .080, .020, .0032, .022);
  const brow = nearFace(x, y, z, .034, 1.723, .077, .031, .011, .026);
  const noseWing = nearFace(x, y, z, .012, 1.661, .095, .009, .011, .021);
  const tragus = nearFace(x, y, z, .084, 1.666, -.021, .010, .026, .021);
  const sculptX = jaw * .0032 + cheek * .0018 - tragus * .0018 + noseWing * .0019;
  const sculptY = -jaw * .0022 + brow * .0019 - upperLid * .0015;
  const sculptZ = .0035 * bridge - .0016 * underEye + upperLid * .0021 - lidCrease * .0022 + brow * .0041 + noseWing * .0015;
  return [x + Math.sign(x) * (cheek * .0017 + (gale ? sculptX : 0)), y + (gale ? sculptY : 0),
    z + cheek * .003 + nose * .0026 + lips * .0018 + (gale ? sculptZ : 0)];
}, [
  ["Blink", (x, y, z) => [x, y - (y - eyeY + 0.001) * lid(x, y, z) * 1.68, z + lid(x, y, z) * 0.0018]],
  ["Squint", (x, y, z) => [x, y - (y - eyeY) * lid(x, y, z) * 0.57, z]],
  ...(gale ? [["WindSet", jawSet]] : []),
], { pigment: facePigment });
sculpt("Eyebrows", (x, y, z) => [x, y, z], [
  ["Concern", (x, y, z) => [x, y + 0.003 * gauss(Math.abs(x) - 0.023, 0.016), z]],
]);

function gaze(x, y, z, yaw, pitch) {
  const cx = Math.sign(x) * eyeX;
  const v = new Vector3(x - cx, y - eyeY, z - eyeZ);
  v.applyAxisAngle(new Vector3(0, 1, 0), yaw).applyAxisAngle(new Vector3(1, 0, 0), pitch);
  return [cx + v.x, eyeY + v.y, eyeZ + v.z];
}
sculpt("Eyes", (x, y, z) => [x, y, z + (gale ? .0009 * nearFace(x, y, z, eyeX, eyeY, .080, .009, .009, .007) : 0)], [
  ["LookLeft", (x, y, z) => gaze(x, y, z, 0.24, 0)],
  ["LookRight", (x, y, z) => gaze(x, y, z, -0.24, 0)],
  ["LookDown", (x, y, z) => gaze(x, y, z, 0, 0.22)],
  ["LidCover", (x, y, z) => [x, y, z - 0.016 * gauss(x - Math.sign(x) * eyeX, 0.02) * Math.max(0, (z - eyeZ) / 0.014)]],
]);

if (gale) {
  const node = root.listNodes().find(node => node.getName() === "Male_Peasant_Arms");
  const skin = node.getSkin();
  const bare = node.getMesh().listPrimitives().find(part => part.getMaterial().getName() === "MI_Regular_Male");
  const position = bare.getAttribute("POSITION"), ids = bare.getAttribute("JOINTS_0"), weights = bare.getAttribute("WEIGHTS_0");
  const toWorld = bindFrame(skin), point = new Vector3(), jointNames = skin.listJoints().map(joint => joint.getName());
  const hidden = new Uint8Array(position.getCount());
  for (let i = 0; i < position.getCount(); i++) {
    point.fromArray(position.getElement(i, [])).applyMatrix4(toWorld);
    const extent = Math.abs(point.x);
    if (extent < .673) { hidden[i] = 1; continue; }
    if (extent >= .732) continue;
    const side = point.x < 0 ? "r" : "l";
    const arm = jointNames.indexOf(`lowerarm_${side}`), hand = jointNames.indexOf(`hand_${side}`);
    const fade = 1 - ease((extent - .692) / .040);
    const wrapHand = .45 * ease((extent - .640) / .060);
    const oldIds = ids.getElement(i, []), oldWeights = weights.getElement(i, []);
    const merged = new Map();
    for (let j = 0; j < 4; j++) merged.set(oldIds[j], (merged.get(oldIds[j]) ?? 0) + oldWeights[j] * (1 - fade));
    merged.set(arm, (merged.get(arm) ?? 0) + fade * (1 - wrapHand));
    merged.set(hand, (merged.get(hand) ?? 0) + fade * wrapHand);
    const sorted = [...merged].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = sorted.reduce((total, [, weight]) => total + weight, 0);
    ids.setElement(i, [0, 1, 2, 3].map(j => sorted[j]?.[0] ?? 0));
    weights.setElement(i, [0, 1, 2, 3].map(j => (sorted[j]?.[1] ?? 0) / sum));
  }
  // Remove the skin's ragged cut edge from underneath the wrapped forearm.
  const indices = bare.getIndices(), old = indices.getArray(), kept = [];
  for (let i = 0; i < old.length; i += 3) {
    if (!hidden[old[i]] && !hidden[old[i + 1]] && !hidden[old[i + 2]]) kept.push(old[i], old[i + 1], old[i + 2]);
  }
  indices.setArray(Uint16Array.from(kept));

  const fingertips = [[.790, 1.392, .003], [.881, 1.447, -.035], [.891, 1.451, -.062], [.879, 1.453, -.086], [.854, 1.451, -.110]];
  const nailMask = (x, y, z) => Math.max(...fingertips.map(([w, h, d]) => nearFace(x, y, z, w, h, d, .009, .003, .006)));
  sculpt("Male_Peasant_Arms", (x, y, z) => {
    const extent = Math.abs(x), back = gauss(y - 1.459, .018) * gauss(z + .071, .061);
    const knuckles = gauss(extent - .797, .019) * back;
    const tendons = gauss(extent - .747, .047) * back * (.55 + .45 * Math.cos((z + .054) * 253));
    const heel = gauss(extent - .708, .022) * gauss(y - 1.436, .024) * gauss(z + .074, .037);
    // Give the weighted wrap's last rings clearance when the wrist bends toward the lantern.
    const underWrap = gauss(extent - .669, .025);
    const innerY = 1.449 + (y - 1.449) * (1 - .37 * underWrap);
    const innerZ = -.062 + (z + .062) * (1 - .38 * underWrap);
    return [x, innerY + .0034 * knuckles + .0019 * tendons - .0021 * heel + .0008 * nailMask(x, y, z), innerZ];
  }, [], {
    material: "MI_Regular_Male",
    pigment: (x, y, z) => {
      const nail = nailMask(x, y, z);
      const blush = nearFace(x, y, z, .795, 1.457, -.063, .03, .014, .055);
      return [1 + .02 * blush + .08 * nail, 1 - .043 * blush + .07 * nail, 1 - .036 * blush + .084 * nail];
    },
  });
  sculpt("Hair_Beard", (x, y, z) => [x, y, z], [["WindSet", jawSet]]);
}

// A slight S-curve in the tied-back layers breaks the straight cut of the tips.
sculpt("Hair_Long", (x, y, z) => {
  const free = Math.min(1, Math.max(0, (1.635 - y) / 0.22)) ** 1.5;
  return [x + free * (0.005 + 0.009 * Math.sin(37 * x + 11 * y)), y, z - 0.012 * free];
});

// Bake tapered strands onto the curved scalp and beard meshes. Their thickness is in
// model space and the skin's bind matrices carry the original hair and head motion.
function groom(nodeName, col, density, depth) {
  const node = root.listNodes().find(candidate => candidate.getName() === nodeName);
  const skin = node.getSkin();
  const decode = bindFrame(skin);
  const encode = decode.clone().invert();
  const normalMatrix = encode.clone().transpose();
  const material = doc.createMaterial(`${nodeName} groom`).setBaseColorFactor([...col, 1]).setRoughnessFactor(.76).setDoubleSided(true);
  const geometry = doc.createMesh(`${nodeName} swept strands`);
  const strandNode = doc.createNode(`${nodeName}_Groom`).setMesh(geometry).setSkin(skin);
  const parent = node.getParentNode();
  if (parent) parent.addChild(strandNode);
  else root.listScenes()[0].addChild(strandNode);
  for (const primitive of node.getMesh().listPrimitives()) {
    const pos = primitive.getAttribute("POSITION"), srcNormals = primitive.getAttribute("NORMAL");
    const joints = primitive.getAttribute("JOINTS_0"), weights = primitive.getAttribute("WEIGHTS_0");
    const positions = [], normals = [], jointIds = [], jointWeights = [], colors = [], indices = [];
    const source = primitive.getIndices().getArray();
    let seed = 41821;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), delta = new Vector3();
    const mid = new Vector3(), normal = new Vector3(), tangent = new Vector3(), across = new Vector3();
    const vertex = new Vector3(), flow = new Vector3(0, nodeName === "Hair_Beard" ? -.94 : -.22, -1).normalize();
    for (let i = 0; i < source.length; i += 3) {
      if (random() > density) continue;
      const [j, k, l] = [source[i], source[i + 1], source[i + 2]];
      a.fromArray(pos.getElement(j, [])).applyMatrix4(decode);
      b.fromArray(pos.getElement(k, [])).applyMatrix4(decode);
      c.fromArray(pos.getElement(l, [])).applyMatrix4(decode);
      if (nodeName === "Hair_Beard" && a.z < .015) continue;
      delta.subVectors(b, a);
      const length = Math.min(.006, delta.length() * .26);
      if (length < .0008) continue;
      normal.fromArray(srcNormals.getElement(j, [])).transformDirection(normalMatrix);
      tangent.copy(flow).addScaledVector(normal, -flow.dot(normal)).normalize();
      across.crossVectors(normal, tangent).normalize();
      const u = .16 + random() * .23, v = .17 + random() * .22;
      mid.copy(a).addScaledVector(delta, u).addScaledVector(c.sub(a), v).addScaledVector(normal, depth * (.42 + random() * .45));
      const width = .00026 + random() * .00029, tone = .55 + random() * .65;
      const offset = positions.length / 3;
      const bind = joints.getElement(j, []), influences = weights.getElement(j, []);
      for (const [along, halfWidth, lift] of [[-1, .1, 0], [-.23, -1, .4], [.32, .61, .52], [1, .08, 0]]) {
        vertex.copy(mid).addScaledVector(tangent, along * length).addScaledVector(across, halfWidth * width).addScaledVector(normal, depth * lift);
        positions.push(...vertex.applyMatrix4(encode).toArray());
        normals.push(...srcNormals.getElement(j, []));
        jointIds.push(...bind);
        jointWeights.push(...influences);
        colors.push(tone, tone, tone);
      }
      indices.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
    }
    const accessor = (type, ArrayType, data) => doc.createAccessor().setType(type).setArray(ArrayType.from(data)).setBuffer(pos.getBuffer());
    geometry.addPrimitive(doc.createPrimitive().setMaterial(material)
      .setIndices(accessor("SCALAR", Uint16Array, indices))
      .setAttribute("POSITION", accessor("VEC3", Float32Array, positions))
      .setAttribute("NORMAL", accessor("VEC3", Float32Array, normals))
      .setAttribute("COLOR_0", accessor("VEC3", Float32Array, colors))
      .setAttribute("JOINTS_0", accessor("VEC4", Uint8Array, jointIds))
      .setAttribute("WEIGHTS_0", accessor("VEC4", Float32Array, jointWeights)));
  }
}

if (gale) {
  groom("Hair_SimpleParted", [.11, .068, .043], .25, .00075);
  groom("Hair_Long", [.095, .060, .038], .34, .00085);
  groom("Hair_Beard", [.090, .056, .035], .43, .0008);
}

const skin = root.listMaterials().find(material => material.getName() === "MI_Superhero_Male");
const normal = skin.getNormalTexture();
const raw = await sharp(normal.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height, channels } = raw.info;
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  const i = (y * width + x) * channels;
  const pores = Math.sin(x * 2.01 + Math.sin(y * 1.42)) * Math.cos(y * 1.81 + x * 0.18);
  const fine = Math.sin(y * 2.31 - Math.sin(x * 1.08)) * Math.cos(x * 1.53 + y * 0.26);
  raw.data[i] = Math.round(Math.min(255, Math.max(0, raw.data[i] + pores * 2.7)));
  raw.data[i + 1] = Math.round(Math.min(255, Math.max(0, raw.data[i + 1] + fine * 2.7)));
}
normal.setImage(await sharp(raw.data, { raw: raw.info }).webp({ quality: 92 }).toBuffer());

if (gale) {
  const color = skin.getBaseColorTexture();
  const surface = await sharp(color.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const roughness = Buffer.alloc(surface.info.width * surface.info.height * 3);
  for (let y = 0; y < surface.info.height; y++) for (let x = 0; x < surface.info.width; x++) {
    const index = y * surface.info.width + x;
    const i = index * surface.info.channels;
    const freckle = Math.sin(x * 1.929 + Math.cos(y * 1.47)) * Math.cos(y * 2.39 - Math.sin(x * 2.27));
    const mottle = Math.sin(x * .13 + Math.sin(y * .24)) * Math.cos(y * .27 + x * .14);
    for (let c = 0; c < 3; c++) surface.data[i + c] = Math.min(255, Math.max(0, surface.data[i + c] + (c === 0 ? 1.8 : -.6) * mottle + freckle * 2.5));
    roughness[index * 3] = 255;
    roughness[index * 3 + 1] = 176 + mottle * 12 + freckle * 8;
    roughness[index * 3 + 2] = 0;
  }
  color.setMimeType("image/webp").setImage(await sharp(surface.data, { raw: surface.info }).webp({ quality: 93 }).toBuffer());
  const map = doc.createTexture("Kael skin roughness").setMimeType("image/png");
  map.setImage(await sharp(roughness, { raw: { width: surface.info.width, height: surface.info.height, channels: 3 } }).png().toBuffer());
  skin.setMetallicRoughnessTexture(map).setRoughnessFactor(1).setMetallicFactor(0);

  // Replace the fixed painted reflection with radial iris fibres under the live corneal highlight.
  const eye = root.listMaterials().find(material => material.getName() === "MI_Eyes");
  const iris = eye.getBaseColorTexture();
  const eyePixels = await sharp(iris.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: iw, height: ih, channels: ic } = eyePixels.info;
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    const dx = (x / iw - .5) / .107, dy = (y / ih - .503) / .107;
    const radius = Math.hypot(dx, dy);
    if (radius >= 1.03) continue;
    const angle = Math.atan2(dy, dx);
    const flecks = .54 + .20 * Math.sin(angle * 26 + radius * 13) + .13 * Math.sin(angle * 49 - radius * 9) + .065 * Math.sin(angle * 73 + radius * 29);
    const pupil = ease((radius - .34) / .095);
    const limbus = 1 - ease((radius - .76) / .25);
    const rim = 1 - ease((radius - .93) / .10);
    const irisTone = pupil * (limbus * .79 + .21) * flecks;
    const pixel = (y * iw + x) * ic;
    for (let c = 0; c < 3; c++) eyePixels.data[pixel + c] = eyePixels.data[pixel + c] * (1 - rim) + rim * (12 + irisTone * [145, 101, 53][c]);
  }
  iris.setImage(await sharp(eyePixels.data, { raw: eyePixels.info }).webp({ quality: 96 }).toBuffer());
}

await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(path.join(characters, gale ? "kael-gale.glb" : "kael-crossing.glb"), doc);
