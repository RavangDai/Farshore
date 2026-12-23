"""An MPFB2 body for the cast: sculpted, rigged (game_engine), with eyes, brows,
lashes and expression keys, posed into the game skeleton's T-pose.

The body comes out in its own proportions with its joints at MPFB's positions;
pack.mjs rebinds it to the game's 65-bone skeleton (same names, same bone
orientations), so the motion library and the hand IK work unchanged."""
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

import common as C

EXPRESSIONS = {
    "Blink": [("eye-left-closure", 1.0), ("eye-right-closure", 1.0)],
    "Squint": [("eye-left-slit", 1.0), ("eye-right-slit", 1.0)],
    "Concern": [("eyebrows-left-inner-up", 0.8), ("eyebrows-right-inner-up", 0.8), ("mouth-depression", 0.35)],
    "WindSet": [("eye-left-slit", 0.55), ("eye-right-slit", 0.55), ("nose-compression", 0.4),
                ("mouth-compression", 0.3), ("eyebrows-left-down", 0.55), ("eyebrows-right-down", 0.55)],
    "Smile": [("mouth-corner-puller", 0.85), ("eye-left-slit", 0.18), ("eye-right-slit", 0.18)],
    "MouthOpen": [("mouth-open", 1.0)],
}

# The bones brought from MPFB's A-pose onto the game skeleton's T-pose, parents
# first, each with the joint its direction is aimed at.
AIMS = []
for side in ("l", "r"):
    AIMS += [(f"clavicle_{side}", f"upperarm_{side}"), (f"upperarm_{side}", f"lowerarm_{side}"),
             (f"lowerarm_{side}", f"hand_{side}"), (f"hand_{side}", f"middle_01_{side}")]
    for finger in ("thumb", "index", "middle", "ring", "pinky"):
        AIMS += [(f"{finger}_01_{side}", f"{finger}_02_{side}"), (f"{finger}_02_{side}", f"{finger}_03_{side}"),
                 (f"{finger}_03_{side}", f"{finger}_04_leaf_{side}")]
    AIMS += [(f"thigh_{side}", f"calf_{side}"), (f"calf_{side}", f"foot_{side}"), (f"foot_{side}", f"ball_{side}"),
             (f"ball_{side}", f"ball_leaf_{side}")]


def _target(body, name, weight):
    path = TargetService.target_full_path(name)
    if not path or not os.path.isfile(path):
        raise FileNotFoundError(f"MPFB target {name}")
    TargetService.load_target(body, path, weight=weight, name=name)


def _proxy(body, path, kind):
    obj = HumanService.add_mhclo_asset(path, body, asset_type=kind, material_type="NONE", subdiv_levels=0)
    obj.data.materials.clear()
    return obj


def _expression_keys(body, race):
    folder = os.path.join(LocationService.get_mpfb_data("targets"), "expression", "units", race)
    base = C.coords(body.data)
    cache = {}
    for unit, _ in {(u, w) for parts in EXPRESSIONS.values() for u, w in parts}:
        TargetService.load_target(body, os.path.join(folder, f"{unit}.target.gz"), weight=0.0, name=f"unit.{unit}")
        block = body.data.shape_keys.key_blocks[f"unit.{unit}"]
        cache[unit] = C.key_coords(block) - base
        body.shape_key_remove(block)
    for name, parts in EXPRESSIONS.items():
        C.add_key(body, name, base + sum(cache[u] * w for u, w in parts))


def _transfer_keys(body, body_mask, proxy):
    """Carry the body's expression keys onto a fitted proxy (lashes, brows)."""
    base = C.coords(body.data)
    idx = np.flatnonzero(body_mask)
    tree = C.kd_of(base[idx])
    pco = C.coords(proxy.data)
    picks = [tree.find_n(p, 4) for p in pco]
    for name, key in C.shape_keys(body).items():
        delta = key - base
        moved = pco.copy()
        for i, near in enumerate(picks):
            weights = [1.0 / (dist ** 4 + 1e-12) for _, _, dist in near]
            total = sum(weights)
            moved[i] = pco[i] + sum(delta[idx[j]] * (w / total) for (_, j, _), w in zip(near, weights))
        C.add_key(proxy, name, moved)


def _gaze_keys(eyes):
    """LookLeft / LookRight / LookDown: each eyeball turned about its centre."""
    co = C.coords(eyes.data)
    sides = [co[:, 0] > 0, co[:, 0] < 0]
    centres = [co[s].mean(axis=0) for s in sides]

    def turned(matrix):
        out = co.copy()
        for s, c in zip(sides, centres):
            m = np.array(matrix.to_3x3(), np.float32)
            out[s] = (co[s] - c) @ m.T + c
        return out

    # +Z turns the gaze (-Y) toward +X, the character's left; +X turns it down.
    C.add_key(eyes, "LookLeft", turned(Matrix.Rotation(0.36, 4, "Z")))
    C.add_key(eyes, "LookRight", turned(Matrix.Rotation(-0.36, 4, "Z")))
    C.add_key(eyes, "LookDown", turned(Matrix.Rotation(0.3, 4, "X")))


def _frame(forward, across):
    x = forward.normalized()
    z = x.cross(across).normalized()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed()


def _pose(rig, reference):
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    bones = rig.pose.bones
    name_of = {"ball_leaf_l": None, "ball_leaf_r": None}

    def point(name, parent):
        bone = bones.get(name)
        return bone.head.copy() if bone is not None else bones[parent].tail.copy()

    for bone, child in AIMS:
        pb = bones.get(bone)
        if pb is None:
            continue
        head = pb.head.copy()
        current = point(child, bone) - head
        wanted = reference[child] - reference[bone]
        if bone.startswith("hand_"):
            side = bone[-1]
            across_now = bones[f"index_01_{side}"].head - bones[f"pinky_01_{side}"].head
            across_want = reference[f"index_01_{side}"] - reference[f"pinky_01_{side}"]
            rot = (_frame(wanted, across_want) @ _frame(current, across_now).inverted()).to_4x4()
        else:
            rot = current.rotation_difference(wanted).to_matrix().to_4x4()
        pb.matrix = Matrix.Translation(head) @ rot @ Matrix.Translation(-head) @ pb.matrix
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")


def joints(rig):
    """{bone: (head, tail)} in armature space."""
    return {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in rig.data.bones}


def create(spec, assets, reference):
    """Build the body described by `spec`. Returns {body, rig, eyes, brows, lashes}."""
    macro = TargetService.get_default_macro_info_dict()
    macro.update(spec["macro"])
    macro["race"] = dict(spec["race"])
    body = HumanService.create_human(macro_detail_dict=macro)
    for name, weight in spec.get("targets", {}).items():
        _target(body, name, weight)
    TargetService.bake_targets(body)
    rig = HumanService.add_builtin_rig(body, "game_engine", import_weights=True)

    eyes = _proxy(body, f"{assets}/eyes/high-poly/high-poly.mhclo", "Eyes")
    brows = _proxy(body, spec["brows"], "Eyebrows") if spec.get("brows") else None
    lashes = _proxy(body, f"{assets}/eyelashes/eyelashes0{spec.get('lashes', 1)}/eyelashes0{spec.get('lashes', 1)}.mhclo", "Eyelashes")

    for obj in (body, eyes, brows, lashes, rig):
        if obj is not None and not np.allclose(np.array(obj.matrix_world), np.identity(4), atol=1e-5):
            raise ValueError(f"{obj.name} is not at the origin")

    groups = body.vertex_groups["body"].index
    body_mask = np.array([any(g.group == groups and g.weight > 0.5 for g in v.groups) for v in body.data.vertices])

    _expression_keys(body, spec.get("face_units", "caucasian"))
    for proxy in (brows, lashes):
        if proxy is not None:
            _transfer_keys(body, body_mask, proxy)
    _gaze_keys(eyes)

    # Into the game's T-pose, baked into every mesh and key.
    meshes = [o for o in (body, eyes, brows, lashes) if o is not None]
    for obj in meshes:
        for mod in list(obj.modifiers):
            if mod.type == "MASK":
                obj.modifiers.remove(mod)
            elif mod.type == "ARMATURE":
                mod.use_deform_preserve_volume = True
    _pose(rig, reference)
    for obj in meshes:
        C.bake(obj)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for obj in meshes:
        C.skin_to(obj, rig)

    # The visible body only, and only the groups that are bones.
    C.delete_vertices(body, ~body_mask)
    for obj in meshes:
        for group in list(obj.vertex_groups):
            if group.name not in rig.data.bones:
                obj.vertex_groups.remove(group)

    # To the character's height, standing on the ground.
    co = C.coords(body.data)
    low, high = float(co[:, 2].min()), float(co[:, 2].max())
    factor = spec["height"] / (high - low)
    for obj in meshes:
        pts = C.coords(obj.data)
        keys = C.shape_keys(obj)
        move = lambda p: (p - np.array([0, 0, low], np.float32)) * factor
        C.set_coords(obj.data, move(pts))
        if keys:
            C.set_key(obj.data.shape_keys.key_blocks[0], move(pts))
            for name, key in keys.items():
                C.set_key(obj.data.shape_keys.key_blocks[name], move(key))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for bone in rig.data.edit_bones:
        bone.use_connect = False
    for bone in rig.data.edit_bones:
        bone.head = (bone.head - Vector((0, 0, low))) * factor
        bone.tail = (bone.tail - Vector((0, 0, low))) * factor
    bpy.ops.object.mode_set(mode="OBJECT")
    if spec.get("belly"):
        _belly(body, rig, spec["belly"])
    for obj in meshes:
        C.smooth_shade(obj)
    return {"body": body, "rig": rig, "eyes": eyes, "brows": brows, "lashes": lashes}


def _belly(body, rig, amount):
    """A round stomach, which MPFB's macros barely give: pushed out in front, in every key."""
    bones = rig.data.bones
    centre = bones["spine_01"].head_local
    z0, shoulder = float(centre.z) + 0.02, abs(float(bones["upperarm_l"].head_local.x))
    base = C.coords(body.data)
    x, y, z = base[:, 0], base[:, 1] - float(centre.y), base[:, 2]
    weight = np.exp(-((z - z0) / np.where(z > z0, 0.15, 0.1)) ** 2) * C.smoothstep(shoulder - 0.01, shoulder - 0.05, np.abs(x))
    reach = np.maximum(np.hypot(x, y), 1e-4)
    front = np.clip(-y / 0.09, 0, 1)
    push = amount * weight * (0.28 + 0.72 * front)
    delta = np.zeros_like(base)
    delta[:, 0] = x / reach * push * 0.7
    delta[:, 1] = y / reach * push
    keys = C.shape_keys(body)
    C.set_coords(body.data, base + delta)
    if keys:
        C.set_key(body.data.shape_keys.key_blocks[0], base + delta)
        for name, key in keys.items():
            C.set_key(body.data.shape_keys.key_blocks[name], key + delta)


def landmarks(parts):
    """Face points measured on the posed body (Blender axes, facing -Y)."""
    body, eyes = parts["body"], parts["eyes"]
    co = C.coords(body.data)
    eco = C.coords(eyes.data)
    eye_l = eco[eco[:, 0] > 0].mean(axis=0)
    eye_r = eco[eco[:, 0] < 0].mean(axis=0)
    eye = (eye_l + eye_r) / 2
    top = float(co[:, 2].max())
    mid = (np.abs(co[:, 0]) < 0.012) & (co[:, 2] < eye[2] - 0.015) & (co[:, 2] > eye[2] - 0.075)
    nose = co[mid][np.argmin(co[mid][:, 1])]
    low = (np.abs(co[:, 0]) < 0.012) & (co[:, 2] < nose[2] - 0.035) & (co[:, 2] > nose[2] - 0.11) & (co[:, 1] < nose[1] + 0.05)
    chin = co[low][np.argmin(co[low][:, 2])]
    mouth = np.array([0.0, nose[1] + 0.012, nose[2] - 0.028], np.float32)
    head = np.array([0.0, float(co[(co[:, 2] > eye[2] - 0.02) & (co[:, 2] < eye[2] + 0.02)][:, 1].mean()), eye[2] + 0.01], np.float32)
    return {"eye_l": eye_l, "eye_r": eye_r, "eye": eye, "nose": nose, "chin": chin, "mouth": mouth, "head": head, "top": top}
