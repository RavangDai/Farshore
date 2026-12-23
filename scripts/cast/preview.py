"""Quick Cycles renders of a built character, for checking the model by eye."""
import math

import bpy
from mathutils import Vector


def _camera(scene, at, offset, lens):
    cam = bpy.data.objects.new("preview-cam", bpy.data.cameras.new("preview-cam"))
    scene.collection.objects.link(cam)
    cam.data.lens = lens
    cam.location = at + Vector(offset)
    cam.rotation_euler = (at - cam.location).to_track_quat("-Z", "Y").to_euler()
    return cam


def _light(scene, at, name, energy, offset, color, size=0.6):
    light = bpy.data.lights.new(name, "AREA")
    light.energy, light.color, light.size = energy, color, size
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = at + Vector(offset)
    obj.rotation_euler = (at - obj.location).to_track_quat("-Z", "Y").to_euler()


def _setup(scene):
    world = bpy.data.worlds.new("preview-world")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.19, 0.18, 0.19, 1)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except TypeError:
            continue
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            break
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"


def shoot(name, height, out, views=("portrait", "full")):
    """Render the current scene's character: views from 'portrait', 'full', 'side', 'back', 'bust'."""
    scene = bpy.context.scene
    _setup(scene)
    face = Vector((0, -0.03, height - 0.12))
    mid = Vector((0, 0, height * 0.52))
    _light(scene, mid, "key", 110, (1.4, -1.6, 1.3), (1.0, 0.92, 0.82), 1.0)
    _light(scene, mid, "fill", 30, (-1.8, -1.0, 0.2), (0.74, 0.82, 1.0), 1.5)
    _light(scene, mid, "rim", 90, (-0.8, 1.4, 1.0), (0.82, 0.88, 1.0), 0.8)
    shots = {
        "portrait": (face, (0.42, -0.95, 0.03), 90, (900, 1000)),
        "portrait-r": (face, (-0.45, -0.93, 0.02), 90, (900, 1000)),
        "bust": (face - Vector((0, 0, 0.16)), (0.5, -1.45, 0.08), 80, (900, 1000)),
        "full": (mid, (0.6, -3.9, 0.25), 70, (720, 1100)),
        "side": (mid, (3.9, -0.4, 0.2), 70, (720, 1100)),
        "back": (mid, (-0.5, 3.9, 0.3), 70, (720, 1100)),
    }
    paths = []
    for view in views:
        at, offset, lens, size = shots[view]
        scene.camera = _camera(scene, at, offset, lens)
        scene.render.resolution_x, scene.render.resolution_y = size
        scene.render.filepath = f"{out}/{name}-{view}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(scene.render.filepath)
    for obj in [o for o in scene.collection.objects if o.name.startswith(("preview-cam", "key", "fill", "rim"))]:
        bpy.data.objects.remove(obj)
    return paths
