import { Matrix4, Vector3 } from "three";
import sharp from "sharp";
import { buildCharacter, FILES } from "./build-character-assets.mjs";

// Sculpt in the bound pose, preserving the original skin and all rig joint names.
const profiles = {
  oarsman:    { shape: [ .11, .07, -.14], skin: [.87, .72, .56], age: .8, hair: [.08, .061, .040], styles: ["Hair_Buzzed", "Hair_Beard"], dye: [.36, .52, .55] },
  riveter:    { shape: [-.09,-.06,  .07], skin: [.70, .50, .36], age: .2, hair: [.27, .12, .055], styles: ["Hair_Buns"], dye: [.54, .30, .19], female: true },
  lookout:    { shape: [-.08, .12,  .04], skin: [1.0, .89, .74], age: .1, hair: [.16, .082, .048], styles: ["Hair_SimpleParted"], dye: [.37, .43, .31], ranger: true },
  deckhand:   { shape: [-.05,-.07, -.04], skin: [.72, .57, .47], age: .2, hair: [.045, .03, .025], styles: ["Hair_BuzzedFemale"], dye: [.63, .53, .35], female: true },
  helmswoman: { shape: [ .06, .10,  .09], skin: [.89, .75, .66], age: .9, hair: [.46, .40, .31], styles: ["Hair_Long"], dye: [.29, .38, .49], female: true, ranger: true },
  rigger:     { shape: [ .13,-.11,  .12], skin: [.61, .43, .32], age: .6, hair: [.078, .058, .045], styles: ["Hair_Beard"], dye: [.54, .43, .31], ranger: true },
};

async function finish(doc, profile, head) {
  const nodes = doc.getRoot().listNodes();
  for (const node of nodes.filter(node => node.getMesh() && node.getSkin())) {
    if (![head, "Eyes", "Eyebrows", ...profile.styles].includes(node.getName())) continue;
    const skin = node.getSkin();
    const matrix = new Matrix4().fromArray(skin.listJoints()[0].getWorldMatrix())
      .multiply(new Matrix4().fromArray(skin.getInverseBindMatrices().getElement(0, [])));
    const inverse = matrix.clone().invert();
    const p = new Vector3();
    for (const primitive of node.getMesh().listPrimitives()) {
      const positions = primitive.getAttribute("POSITION");
      for (let i = 0; i < positions.getCount(); i++) {
        p.fromArray(positions.getElement(i, [])).applyMatrix4(matrix);
        const jaw = Math.exp(-(((p.y - (profile.female ? 1.59 : 1.625)) / 0.072) ** 2));
        const face = Math.max(0, Math.min(1, p.z * 11));
        p.x *= 1 + profile.shape[0] * (0.36 + 0.64 * jaw);
        p.y += (p.y - (profile.female ? 1.59 : 1.63)) * profile.shape[1] * 0.45;
        p.z += profile.shape[2] * face * jaw * 0.043;
        positions.setElement(i, p.applyMatrix4(inverse).toArray());
      }
    }
  }

  const materials = doc.getRoot().listMaterials().filter(material => /^MI_Superhero/i.test(material.getName()));
  for (const mat of materials) {
    const color = mat.getBaseColorTexture();
    if (!color) continue;
    const { data, info } = await sharp(color.getImage()).resize(640, 640).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * info.channels;
      const mottling = Math.sin(x * .21 + Math.sin(y * .19)) * Math.cos(y * .18 + x * .03);
      const pores = Math.sin(x * 1.73 + y * .31) * Math.cos(y * 1.93);
      for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, data[i + c] * profile.skin[c] + profile.age * (mottling * 3.6 + pores * 3.2)));
    }
    color.setMimeType("image/png").setImage(await sharp(data, { raw: info }).png().toBuffer());
    mat.setRoughnessFactor(.83 + profile.age * .13);
  }
}

for (const [name, profile] of Object.entries(profiles)) {
  const outfit = `${profile.female ? "Female" : "Male"}_${profile.ranger ? "Ranger" : "Peasant"}`;
  const file = profile.female ? FILES.baseFemale : FILES.baseMale;
  const head = profile.female ? "Superhero_Female" : "SuperHero_Male";
  const foreground = !["oarsman", "riveter"].includes(name);
  const result = await buildCharacter(`gale-${name}`, {
    outfit, drop: profile.ranger ? [`${outfit}_Head_Hood`] : [],
    hair: profile.hair, dye: [{ s: [0, .45], v: [.40, 1], tint: profile.dye, amount: .85 }],
    parts: [
      { file, nodes: [head], headOnly: true },
      { file, nodes: ["Eyes", "Eyebrows"] },
      ...profile.styles.map(style => ({ file: FILES.hair(style), nodes: null })),
    ],
    customize: doc => finish(doc, profile, head),
  }, { suffix: "", ratio: foreground ? .72 : .49, baseColor: foreground ? 768 : 448, other: foreground ? 512 : 256 });
  console.log(result);
}
