"""Mesh, shape-key and material helpers shared by the cast build (Blender 4.5)."""
import json
import math
import struct

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree


# ---------------------------------------------------------------- coordinates --

def coords(mesh):
    a = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", a)
    return a.reshape(-1, 3).copy()


def set_coords(mesh, co):
    mesh.vertices.foreach_set("co", np.asarray(co, np.float32).ravel())
    mesh.update()


def key_coords(block):
    a = np.empty(len(block.data) * 3, np.float32)
    block.data.foreach_get("co", a)
    return a.reshape(-1, 3).copy()


def set_key(block, co):
    block.data.foreach_set("co", np.asarray(co, np.float32).ravel())


def add_key(obj, name, co):
    if not obj.data.shape_keys:
        obj.shape_key_add(name="Basis", from_mix=False)
    block = obj.shape_key_add(name=name, from_mix=False)
    set_key(block, co)
    block.value = 0.0
    return block


def shape_keys(obj):
    """{name: coords} of the object's keys (without the basis)."""
    keys = obj.data.shape_keys
    if not keys:
        return {}
    return {k.name: key_coords(k) for k in keys.key_blocks[1:]}


def _evaluated(obj):
    graph = bpy.context.evaluated_depsgraph_get()
    graph.update()
    ev = obj.evaluated_get(graph)
    mesh = ev.to_mesh()
    co = coords(mesh)
    ev.to_mesh_clear()
    return co


def bake(obj):
    """Apply every modifier of `obj` to its basis and to each of its shape keys."""
    keys = obj.data.shape_keys.key_blocks if obj.data.shape_keys else []
    names = [k.name for k in keys][1:]
    for k in keys:
        k.value = 0.0
    obj.show_only_shape_key = False
    base = _evaluated(obj)
    deltas = {}
    for name in names:
        keys[name].value = 1.0
        deltas[name] = _evaluated(obj) - base
        keys[name].value = 0.0
    graph = bpy.context.evaluated_depsgraph_get()
    graph.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    old = obj.data
    obj.modifiers.clear()
    obj.data = mesh
    bpy.data.meshes.remove(old)
    set_coords(mesh, base)
    for name in names:
        add_key(obj, name, base + deltas[name])
    return obj


def delete_vertices(obj, doomed):
    """Delete the vertices where `doomed` (bool array) is true, keeping keys, UVs and groups."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(doomed)], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def delete_faces(obj, doomed):
    """Delete the faces where `doomed` (bool array, per polygon) is true."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.flatnonzero(doomed)], context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def duplicate(obj, name):
    copy = obj.copy()
    copy.data = obj.data.copy()
    copy.name = copy.data.name = name
    bpy.context.scene.collection.objects.link(copy)
    return copy


# -------------------------------------------------------------------- weights --

def weights(obj):
    """Per vertex: {group name: weight}."""
    names = [g.name for g in obj.vertex_groups]
    out = []
    for v in obj.data.vertices:
        out.append({names[g.group]: g.weight for g in v.groups if g.weight > 1e-4})
    return out


def set_weights(obj, per_vertex):
    obj.vertex_groups.clear()
    groups = {}
    for i, entry in enumerate(per_vertex):
        items = sorted(entry.items(), key=lambda kv: -kv[1])[:4]
        total = sum(w for _, w in items) or 1.0
        for name, w in items:
            group = groups.get(name)
            if group is None:
                group = groups[name] = obj.vertex_groups.new(name=name)
            group.add([i], w / total, "REPLACE")


def mix_weights(entries):
    """Blend [(weights dict, factor), ...] into one weights dict."""
    out = {}
    for entry, f in entries:
        if f <= 0:
            continue
        for name, w in entry.items():
            out[name] = out.get(name, 0.0) + w * f
    return out


# ------------------------------------------------------------------- objects --

def new_object(name, verts, faces, uvs=None, smooth=True):
    """A mesh object from vertex positions and faces (lists of vertex indices).
    `uvs`: per face corner, a list of (u, v) per face."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], [list(f) for f in faces])
    mesh.validate(clean_customdata=False)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if uvs is not None:
        layer = mesh.uv_layers.new(name="UVMap")
        k = 0
        for f, face_uv in zip(mesh.polygons, uvs):
            for j, loop in enumerate(f.loop_indices):
                layer.data[loop].uv = face_uv[j]
                k += 1
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    return obj


def set_colors(obj, colors):
    """Per-vertex linear RGB(A) colours in a 'Col' attribute."""
    mesh = obj.data
    colors = np.asarray(colors, np.float32)
    if colors.ndim == 1:
        colors = np.tile(colors, (len(mesh.vertices), 1))
    if colors.shape[1] == 3:
        colors = np.concatenate([colors, np.ones((len(colors), 1), np.float32)], axis=1)
    attr = mesh.color_attributes.get("Col") or mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", colors.ravel())
    mesh.color_attributes.active_color = attr
    mesh.update()


def srgb(hex_color):
    """Linear RGB from an sRGB hex string."""
    h = hex_color.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], np.float32)


def skin_to(obj, armature):
    obj.parent = armature
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = armature


def smooth_shade(obj):
    for poly in obj.data.polygons:
        poly.use_smooth = True


def box_uvs(obj, scale=1.0):
    """Planar UVs by each face's dominant axis, in metres * scale (even texel density)."""
    mesh = obj.data
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    layer = mesh.uv_layers.new(name="UVMap")
    co = coords(mesh)
    for poly in mesh.polygons:
        n = poly.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        u_axis, v_axis = [(1, 2), (0, 2), (0, 1)][axis]
        for loop in poly.loop_indices:
            v = co[mesh.loops[loop].vertex_index]
            layer.data[loop].uv = (float(v[u_axis]) * scale, float(v[v_axis]) * scale)


def bvh_of(obj):
    mesh = obj.data
    return BVHTree.FromPolygons([tuple(v.co) for v in mesh.vertices], [list(p.vertices) for p in mesh.polygons])


def kd_of(points):
    tree = KDTree(len(points))
    for i, p in enumerate(points):
        tree.insert(Vector(p), i)
    tree.balance()
    return tree


def vertex_normals(mesh):
    a = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("normal", a)
    return a.reshape(-1, 3).copy()


# ------------------------------------------------------------------ materials --

def material(name, color=(0.8, 0.8, 0.8), rough=0.6, metallic=0.0, image=None, normal=None, alpha=False, vertex_color=True):
    """A Principled material the glTF exporter understands: base colour = image x vertex colour."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    source = None
    if image is not None:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = image if isinstance(image, bpy.types.Image) else bpy.data.images.load(image)
        source = tex.outputs["Color"]
        if alpha:
            links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.surface_render_method = "DITHERED"
    if vertex_color:
        attr = nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        if source is None:
            source = attr.outputs["Color"]
        else:
            mix = nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            links.new(source, mix.inputs["A"])
            links.new(attr.outputs["Color"], mix.inputs["B"])
            source = mix.outputs["Result"]
    if source is not None:
        links.new(source, bsdf.inputs["Base Color"])
    if normal is not None:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = normal if isinstance(normal, bpy.types.Image) else bpy.data.images.load(normal)
        tex.image.colorspace_settings.name = "Non-Color"
        nmap = nodes.new("ShaderNodeNormalMap")
        links.new(tex.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


# ---------------------------------------------------------------------- glTF --

def glb_joints(path):
    """World positions (glTF axes) of every named node of a GLB."""
    with open(path, "rb") as f:
        data = f.read()
    length = struct.unpack("<I", data[12:16])[0]
    doc = json.loads(data[20:20 + length])
    nodes = doc["nodes"]
    parent = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}

    def local(n):
        x, y, z, w = n.get("rotation", [0, 0, 0, 1])
        sx, sy, sz = n.get("scale", [1, 1, 1])
        m = np.identity(4)
        m[:3, :3] = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) @ np.diag([sx, sy, sz])
        m[:3, 3] = n.get("translation", [0, 0, 0])
        return m

    out = {}
    for i, n in enumerate(nodes):
        m, j = local(n), i
        while j in parent:
            j = parent[j]
            m = local(nodes[j]) @ m
        out[n.get("name")] = m[:3, 3]
    return out


def to_blender(p):
    """glTF (Y up, +Z forward) to Blender (Z up, -Y forward)."""
    return Vector((p[0], -p[2], p[1]))


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def angle_of(x, y):
    """Azimuth around the up axis: 0 in front (-Y), +pi/2 at the character's left (+X)."""
    return math.atan2(x, -y)
