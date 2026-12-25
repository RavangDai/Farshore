"""Builds the crossing films' cast in Blender 4.5 with MPFB2 and CC0 MakeHuman assets.

  blender --background --python scripts/cast/build.py -- --only kael --preview

Needs MPFB2 installed in the Blender profile (BLENDER_USER_RESOURCES) and the
CC0 asset packs unpacked under --assets. Writes <name>.glb and <name>.json into
--out; scripts/cast/pack.mjs turns those into the game's files.
See docs/CAST.md."""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import body  # noqa: E402
import common as C  # noqa: E402
import garments  # noqa: E402
import hair  # noqa: E402
import outfits  # noqa: E402
import paint  # noqa: E402
import preview  # noqa: E402
import specs  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--only", nargs="*", default=None)
parser.add_argument("--out", default=os.path.join(ROOT, ".tmp", "cast"))
parser.add_argument("--assets", default=os.path.join(ROOT, ".tmp", "asset-sources", "mpfb", "unpacked"))
parser.add_argument("--preview", action="store_true")
parser.add_argument("--views", nargs="*", default=["portrait", "full"])
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

OUT = os.path.abspath(args.out).replace("\\", "/")
TEXTURES = OUT + "/textures"
ASSETS = os.path.join(args.assets, "makehuman_system_assets").replace("\\", "/")
SKELETON = os.path.join(ROOT, "public", "assets", "characters", "sailor.glb")


def reference():
    pts = C.glb_joints(SKELETON)
    return {name: C.to_blender(p) for name, p in pts.items() if name}


def tiling_textures():
    os.makedirs(TEXTURES, exist_ok=True)
    cloth = paint.cloth_textures(TEXTURES)
    leather = paint.leather_textures(TEXTURES)
    return {"cloth": cloth, "leather": leather, "trim": paint.wave_trim(TEXTURES), "hair": hair.strand_texture(TEXTURES)}


def hair_material(tex):
    mat = C.material("cast-hair", rough=0.74, image=tex["hair"], alpha=True)
    mat.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.16
    return mat


def materials(tex):
    return {
        "cloth": C.material("cast-cloth", rough=0.86, image=tex["cloth"][0], normal=tex["cloth"][1]),
        "leather": C.material("cast-leather", rough=0.56, image=tex["leather"][0], normal=tex["leather"][1]),
        "metal": C.material("cast-metal", rough=0.34, metallic=1.0),
        "gem": C.material("cast-gem", rough=0.07, metallic=0.25),
        "trim": C.material("cast-trim", rough=0.86, image=tex["trim"], vertex_color=False),
        "hair": hair_material(tex),
    }


def split_skin(name, parts, subdivide):
    """The head (with the face keys) apart from the hands, and subdivided for close-ups."""
    skin = parts["body"]
    weights = C.weights(skin)
    arm = []
    for poly in skin.data.polygons:
        total = C.mix_weights([(weights[i], 1.0) for i in poly.vertices])
        arm.append(outfits.is_arm(max(total, key=total.get)) if total else False)
    arm = np.array(arm)
    hands = C.duplicate(skin, f"{name}-hands")
    C.delete_faces(hands, ~arm)
    if hands.data.shape_keys:
        hands.shape_key_clear()
    C.delete_faces(skin, arm)
    skin.name = skin.data.name = f"{name}-head"
    if subdivide:
        skin.modifiers.clear()
        sub = skin.modifiers.new("sub", "SUBSURF")
        sub.levels = sub.render_levels = 1
        C.bake(skin)
        C.skin_to(skin, parts["rig"])
    C.smooth_shade(skin)
    return skin, hands


def build(name, ref, tex):
    started = time.time()
    spec = specs.resolve(specs.CAST[name], ASSETS)
    parts = body.create(spec, ASSETS, ref)
    marks = body.landmarks(parts)

    make, keep = outfits.OUTFITS[spec.get("outfit", name)]
    measured = garments.Body(parts["body"], body.joints(parts["rig"]))
    frame = outfits.Frame(measured)
    kit = outfits.Kit(name)
    make(measured, frame, kit, marks)
    bones = getattr(kit, "bones", None)
    if bones:
        outfits.add_bones(parts["rig"], bones)
    outfits.hide_skin(parts["body"], measured, frame, keep(frame))
    head, hands = split_skin(name, parts, spec.get("subdivide", False))

    size = spec.get("texture", 1024)
    skin_png = paint.skin([head, hands], spec["skin"], f"{TEXTURES}/{name}_skin.png", marks, size=size, **spec.get("paint", {}))

    roots = hair.Head(head, marks, np.random.default_rng(spec.get("seed", 7)))
    colour = C.srgb(spec.get("hair_colour", "#3b2a1f"))
    scalp = spec.get("paint", {}).get("scalp", True)
    if spec.get("hair") and scalp is True and spec.get("fringe", True):
        raised = max((options.get("raise_front", 0.0) for _, options in spec["hair"]), default=0.0)
        hair.fringe(kit("hair"), roots, colour, raise_front=raised)
    for style, options in spec.get("hair", ()):
        kwargs = dict(options)
        colour = C.srgb(kwargs.pop("colour")) if "colour" in kwargs else C.srgb(spec.get("hair_colour", "#3b2a1f"))
        if style == "swept_back":
            tie = outfits.COLOURS["brass"] if kwargs.get("tail", True) else None
            hair.swept_back(kit("hair"), kit("metal", "tie"), roots, colour, tie_colour=tie, **kwargs)
        elif style == "braid":
            hair.braid(kit("cloth", "braid"), roots, measured, colour, band=outfits.COLOURS["brass"], metal=kit("metal", "tie"), **kwargs)
        elif style == "pins":
            hair.pins(kit("gem", "pins"), roots, colour, **kwargs)
        elif style == "bun":
            hair.bun(kit("cloth", "braid"), roots, colour, **kwargs)
        else:
            getattr(hair, style)(kit("hair"), roots, colour, **kwargs)
    if "beard" in spec:
        options = dict(spec["beard"])
        beard_colour = C.srgb(options.pop("colour")) if "colour" in options else colour * 0.85
        hair.beard(kit("hair"), roots, beard_colour, **options)

    mats = materials(tex)
    clothes = kit.build(mats, parts["rig"])
    C.assign(head, C.material(f"skin-{name}", image=skin_png, rough=0.55, vertex_color=False))
    C.assign(hands, bpy.data.materials[f"skin-{name}"])
    eye_png = spec["eye_texture"]
    if "eye_tone" in spec:
        rgba = paint.load(eye_png, 512)
        # Only the iris is coloured; the white of the eye keeps its tone.
        saturation = rgba[..., :3].max(axis=2) - rgba[..., :3].min(axis=2)
        iris = np.clip((saturation - 0.12) / 0.2, 0, 1)[..., None]
        rgba[..., :3] *= 1 - iris * (1 - np.array(spec["eye_tone"], np.float32))
        eye_png = paint.save(rgba, f"{TEXTURES}/{name}_eyes.png", alpha=True)
    C.assign(parts["eyes"], C.material("MI_Eyes", image=eye_png, rough=0.12, alpha=True, vertex_color=False))
    brow_png = spec["brows"].replace(".mhclo", ".png")
    if parts["brows"] is not None and os.path.exists(brow_png):
        rgba = paint.load(brow_png)
        if spec.get("brow_grey"):
            rgba[..., :3] = rgba[..., :3].mean(axis=2, keepdims=True)
        rgba[..., :3] *= np.array(spec.get("brow_tone", (0.55, 0.5, 0.48)), np.float32)
        # The soft haze round the hairs would show as a grey patch on a dithered material.
        rgba[..., 3] = np.clip((rgba[..., 3] - 0.16) / 0.84, 0, 1)
        C.assign(parts["brows"], C.material(f"brow-{name}", image=paint.save(rgba, f"{TEXTURES}/{name}_brow.png", alpha=True), rough=0.75, alpha=True, vertex_color=False))
    lash = f"{ASSETS}/eyelashes/eyelashes0{spec.get('lashes', 1)}/eyelashes0{spec.get('lashes', 1)}.png"
    C.assign(parts["lashes"], C.material("lash", image=lash, rough=0.8, alpha=True, vertex_color=False))

    meshes = [head, hands, parts["eyes"], parts["brows"], parts["lashes"], *clothes]
    meshes = [o for o in meshes if o is not None]
    triangles = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes}
    print("triangles", sum(triangles.values()), triangles)
    if args.preview:
        preview.shoot(name, spec["height"], OUT + "/preview", args.views)
    return {"rig": parts["rig"], "meshes": meshes, "marks": marks, "spec": spec}


def export(name, built):
    rig = built["rig"]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [rig, *built["meshes"]]:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", export_format="GLB", use_selection=True, export_skins=True,
                              export_morph=True, export_morph_normal=True, export_yup=True, export_apply=False,
                              export_animations=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False,
                              export_image_format="AUTO", export_tangents=False, export_extras=False)
    joints = {b.name: [list(b.head_local), list(b.tail_local), b.parent.name if b.parent else None] for b in rig.data.bones}
    with open(f"{OUT}/{name}.json", "w", encoding="utf-8") as f:
        json.dump({"joints": joints, "height": built["spec"]["height"]}, f)


ref = reference()
for name in args.only or list(specs.CAST):
    started = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    tex = tiling_textures()
    built = build(name, ref, tex)
    export(name, built)
    print(f"built {name} in {time.time() - started:.1f}s")
