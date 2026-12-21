"""Author the Gale Reaches coastline and ship fittings in Blender 4.5.

blender -b --factory-startup --python scripts/build-gale-kit.py -- public/assets/voyage
Coordinates in this file follow the ship diagram: x across, z forward, y up.
"""
import math
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector, noise

DEST = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
DEST.mkdir(parents=True, exist_ok=True)
TAU = math.tau
SHORE_SIZE = 160
SHORE_SPAN = 512

def reset():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for material in list(bpy.data.materials):
        if not material.users:
            bpy.data.materials.remove(material)

def mat(name, color, roughness, metal=0.0, emission=0.0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metal
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*color, 1)
        bsdf.inputs["Emission Strength"].default_value = emission
    return m

def pt(p):
    x, y, z = p
    return (-x, -z, y)

def mesh(name, points, faces, materials, indices=None, smooth=False, colors=None, uv_scale=0.0):
    data = bpy.data.meshes.new(name)
    # Author in the left-handed ship frame before converting to Blender's axes.
    data.from_pydata([pt(p) for p in points], [], faces)
    data.update()
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    for m in materials:
        data.materials.append(m)
    uv = data.uv_layers.new(name="Surface") if uv_scale else None
    pigment = data.color_attributes.new(name="Stone pigment", domain="POINT", type="FLOAT_COLOR") if colors else None
    if pigment:
        for elem, rgb in zip(pigment.data, colors):
            elem.color = (*rgb, 1)
        data.color_attributes.active_color = pigment
    for poly in data.polygons:
        poly.use_smooth = smooth
        if indices:
            poly.material_index = indices[poly.index]
        if uv:
            for loop in poly.loop_indices:
                x, y, z = points[data.loops[loop].vertex_index]
                uv.data[loop].uv = ((x + z * 0.73) * uv_scale, (y + z * 0.29) * uv_scale)
    return ob

def bevel(ob, width, segments=2):
    b = ob.modifiers.new("Cut edges", "BEVEL")
    b.width = width
    b.segments = segments
    normal = ob.modifiers.new("Weighted planes", "WEIGHTED_NORMAL")
    normal.keep_sharp = True

def box(name, position, dimensions, material, edges=0.0, yaw=0.0, edge_segments=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pt(position))
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = (dimensions[0], dimensions[2], dimensions[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ob.rotation_euler.z = -yaw
    ob.data.materials.append(material)
    if edges:
        bevel(ob, edges, edge_segments)
    return ob

def cyl(name, position, radius, length, material, sides=12, axis=None, upper=None):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=upper if upper is not None else radius, depth=length, location=pt(position))
    ob = bpy.context.object
    ob.name = name
    if axis:
        ob.rotation_euler = Vector(pt(axis)).to_track_quat("Z", "Y").to_euler()
    ob.data.materials.append(material)
    for p in ob.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    return ob

def tube(name, positions, radius, material, sides=7, caps=True):
    points, faces = [], []
    for i, (x, y, z) in enumerate(positions):
        before = positions[max(0, i - 1)]
        after = positions[min(len(positions) - 1, i + 1)]
        axis = Vector(after) - Vector(before)
        axis.normalize()
        side = axis.cross(Vector((0, 1, 0)))
        if side.length < 0.001:
            side = axis.cross(Vector((1, 0, 0)))
        side.normalize()
        up = axis.cross(side)
        for k in range(sides):
            angle = k / sides * TAU
            points.append(tuple(Vector((x, y, z)) + radius * (side * math.cos(angle) + up * math.sin(angle))))
    for i in range(len(positions) - 1):
        for k in range(sides):
            a = i * sides + k
            b = i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    if caps:
        faces += [tuple(reversed(range(sides))), tuple(range(len(points) - sides, len(points)))]
    return mesh(name, points, faces, [material], smooth=True)

def join_by_material():
    # Apply modeling modifiers, then emit one draw per material for the static kit.
    groups = {}
    for obj in list(bpy.context.scene.objects):
        groups.setdefault(obj.data.materials[0].name, []).append(obj)
    for name, objects in groups.items():
        bpy.ops.object.select_all(action="DESELECT")
        for ob in objects:
            bpy.context.view_layer.objects.active = ob
            ob.select_set(True)
            for modifier in list(ob.modifiers):
                bpy.ops.object.modifier_apply(modifier=modifier.name)
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            ob.select_set(False)
        for ob in objects:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        if len(objects) > 1:
            bpy.ops.object.join()
            bpy.context.object.name = name

def export(name):
    bpy.ops.export_scene.gltf(filepath=str(DEST / (name + ".glb")), export_format="GLB",
                              export_animations=False, export_tangents=False, export_vertex_color="ACTIVE")

def shelf(name, x, z, width, depth, height, seed, material, segments, rings, waterlines):
    vertices, colors, faces = [], [], []
    rng = random.Random(seed)
    # Draw broad fracture planes first. Angular samples fall between those planes,
    # so the sea-facing edge breaks into staggered escarpments and re-entrant gullies.
    fields = max(7, round(segments / 6))
    outline = [(i / fields + rng.uniform(-.025, .025), rng.uniform(.79, 1.14), rng.uniform(-.12, .11)) for i in range(fields)]
    samples = []
    for i in range(segments):
        t = i / segments * fields
        index = math.floor(t)
        f = t - index
        a, r, fault = outline[index]
        b, rr, next_fault = outline[(index + 1) % fields]
        if index == fields - 1:
            b += 1
        a *= TAU
        b *= TAU
        # Straight plan-view chords instead of a polar interpolation that rounds the ridges.
        dx = (1 - f) * math.cos(a) * r + f * math.cos(b) * rr
        dz = (1 - f) * math.sin(a) * r + f * math.sin(b) * rr
        cut = math.exp(-((f - .16) / .095) ** 2) * (.09 + .23 * abs(fault))
        samples.append((dx, dz, cut, (1 - f) * fault + f * next_fault))

    for row in range(rings + 1):
        v = row / rings
        for i, (dx, dz, cut, fault) in enumerate(samples):
            turn = i / segments * TAU
            r = 1.02 - .16 * v + fault * v
            r -= cut * (.8 + .2 * math.sin(v * 5.8 + seed))
            strata = (v * 7.8 + dx * 1.14 - dz * .51 + fault * 2.1) % 1.0
            # Each bed weathers back over its height and leaves a harder lip at the lower edge.
            ledge = .039 * (1.0 - strata) + .017 * math.exp(-((strata - .10) / .18) ** 2)
            shatter = noise.fractal(Vector((dx * 4.9 + seed, dz * 5.7, v * 3.3)), .86, 2.15, 3)
            radial = r + ledge + shatter * .042
            px = x + dx * width * radial
            pz = z + dz * depth * radial
            crest = math.sin(turn * 1.8 + seed) * .082 + math.sin(turn * 4.6 - seed) * .036
            surface = -5 + (height + 5) * v + height * crest * v
            surface += noise.noise(Vector((px * .075, pz * .075, v * 4))) * min(2.4, height * .14)
            vertices.append((px + .17 * (surface - height) * math.sin(seed), surface, pz))
            mineral = .66 + .25 * shatter + .12 * math.sin((surface + px * .17) * .52)
            mineral -= .23 * math.exp(-((strata - .82) / .10) ** 2) + cut * 2.05
            salt = .40 + .60 * min(1, max(0, surface / 9))
            moss = max(0, shatter + cut * 1.1 - .23) * min(1, v * 1.8)
            pigment = (mineral + .06 * moss, mineral + .10 * moss, mineral * .89 - .09 * moss)
            colors.append(tuple(max(.065, c * salt) for c in pigment))
    # Intersect the actual rock mesh with mean sea level, including isolated stacks and talus.
    outline = []
    for i in range(segments):
        for row in range(rings):
            a = vertices[row * segments + i]
            b = vertices[(row + 1) * segments + i]
            if a[1] <= 0 < b[1]:
                t = -a[1] / (b[1] - a[1])
                outline.append((a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t))
                break
    if len(outline) >= 3:
        waterlines.append(outline)

    first = len(vertices) - segments
    for row in range(rings):
        for i in range(segments):
            a, b = row * segments + i, row * segments + (i + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    # A sloping crown with grassy gullies instead of a flat cylinder lid.
    top = height + (12 if height > 55 else 4)
    for ring in range(1, 5):
        inner = 1 - ring / 5
        start = len(vertices)
        for i in range(segments):
            a = i / segments * TAU
            outer = vertices[first + i]
            px = x + (outer[0] - x) * inner
            pz = z + (outer[2] - z) * inner
            surface = outer[1] * inner + top * (1 - inner) + noise.noise(Vector((px * .042, pz * .047, seed))) * min(7, height * .12)
            vertices.append((px, surface, pz))
            n = noise.fractal(Vector((px * .072, pz * .077, seed)), 1.2, 2.3, 3)
            moss = max(0.25, min(0.86, .58 + n * .38))
            colors.append(tuple(moss * c for c in (.38, .49, .23)))
        for i in range(segments):
            j = (i + 1) % segments
            faces.append((start - segments + i, start - segments + j, start + j, start + i))
    center = len(vertices)
    vertices.append((x, top, z))
    colors.append((.26, .36, .18))
    for i in range(segments):
        faces.append((center - segments + i, center - segments + (i + 1) % segments, center))
    ob = mesh(name, vertices, faces, [material], smooth=True, colors=colors, uv_scale=.22)
    ob.data.set_sharp_from_angle(angle=math.radians(27))
    return ob

def beacon(x, y, z, radius, height, masonry, roof, bronze, window, rng):
    cyl("Battered stone buttress", (x, y+2.1, z), radius * 1.25, 6, masonry, 12, upper=radius * .96)
    courses = 8
    for level in range(courses):
        bottom = y + 4 + height * level / courses
        r = radius * (1.03 - 0.28 * level / courses)
        for n in range(12):
            a = TAU / 12 * (n + (level % 2) * .5)
            box("Dressed ashlar", (x + r * math.cos(a), bottom + height / (2 * courses), z + r * math.sin(a)),
                (r * .29, height / courses + .035, r * .56), masonry, .15, -a, 1)
        if level in (2, 4, 6):
            cyl("Stone drip course", (x, bottom+.24, z), r * 1.10, .65, masonry, 14)
    yy = y + height + 4
    r = radius * .82
    cyl("Corbelled gallery", (x, yy, z), r * 1.32, 2.0, masonry, 16, upper=r * 1.44)
    for n in range(10):
        a = n * TAU / 10
        cyl("Lantern mullion", (x+math.sin(a)*r, yy+r*.58, z+math.cos(a)*r), .17, r * 1.2, bronze, 8)
        cyl("Balustrade pillar", (x+math.sin(a)*r*1.35, yy+1.19, z+math.cos(a)*r*1.35), .20, 1.3, masonry, 6)
    cyl("Recessed lantern glazing", (x, yy+r*.57, z), r*.82, r * 0.88, window, 10)
    cyl("Standing seam lantern roof", (x, yy+r*1.51, z), r*1.23, r*.83, roof, 10, upper=r*.18)
    cyl("Bronze finial", (x, yy+r*2.03, z), .22, r*.48, bronze, 7, upper=.035)
    return yy + r*.61

def bake_shoreline(waterlines):
    """Union the bedrock footprints into a one-channel signed distance field."""
    grid = ((np.arange(SHORE_SIZE, dtype=np.float32) + .5) / SHORE_SIZE - .5) * SHORE_SPAN
    px, pz = np.meshgrid(grid, grid)
    shore = np.full_like(px, 80)
    for polygon in waterlines:
        distance2 = np.full_like(px, np.inf)
        inside = np.zeros_like(px, dtype=bool)
        for (ax, az), (bx, bz) in zip(polygon, polygon[1:] + polygon[:1]):
            dx, dz = bx - ax, bz - az
            norm2 = dx * dx + dz * dz
            if norm2 < 1e-7:
                continue
            t = np.clip(((px - ax) * dx + (pz - az) * dz) / norm2, 0, 1)
            distance2 = np.minimum(distance2, (px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2)
            if abs(dz) > 1e-7:
                inside ^= ((az > pz) != (bz > pz)) & (px < ax + (pz - az) * dx / dz)
        signed = np.sqrt(distance2) * np.where(inside, -1, 1)
        shore = np.minimum(shore, signed)
    pixels = np.rint(np.clip((shore + 12) / 92, 0, 1) * 255).astype(np.uint8)
    (DEST / "gale-shoreline.bin").write_bytes(pixels.tobytes())

def coast():
    reset()
    chalk = mat("Gale limestone", (.80,.77,.69), .91)
    masonry = mat("Gale dressed stone", (.36,.32,.25), .90)
    roof = mat("Gale oxide slate", (.082,.116,.105), .66, .28)
    bronze = mat("Gale beacon metal", (.26,.17,.076), .48, .76)
    lamp = mat("Gale beacon living amber", (.95,.46,.12), .3, .1, 2.1)
    rng = random.Random(38104)
    waterlines = []
    shelf("Western headland", -95, -7, 90, 83, 86, 5.3, chalk, 104, 37, waterlines)
    shelf("Eastern raised bluff", 64, -36, 73, 67, 117, 2.1, chalk, 96, 40, waterlines)
    shelf("Low broken apron", -119, 66, 66, 33, 32, 7.9, chalk, 78, 28, waterlines)
    shelf("Eastern foot", 102, 53, 54, 40, 52, 8.6, chalk, 75, 26, waterlines)
    shelf("Distant upland", 50, -137, 108, 59, 145, 1.1, chalk, 78, 29, waterlines)
    for x, z, width, depth, height, seed in [(120, 125, 15, 13, 38, 3), (-106, 126, 22, 17, 45, 2.7), (-145, 142, 18, 16, 29, 1.6), (151, 128, 10, 8, 27, 6.6), (153, 94, 18, 15, 49, 5.5)]:
        shelf("Broken coastal stack", x, z, width, depth, height, seed, chalk, 36, 16, waterlines)
    for i in range(13):
        shelf("Detached wave-cut debris", rng.uniform(-161,162), rng.uniform(55,147), rng.uniform(3,13), rng.uniform(2,9), rng.uniform(-1,8), 12+i, chalk, 17, 8, waterlines)
    beacon(46, 119, -39, 5.7, 28, masonry, roof, bronze, lamp, rng)
    beacon(-77, 87, 20, 4.5, 18, masonry, roof, bronze, lamp, rng)
    beacon(107, 51, 74, 3.5, 12, masonry, roof, bronze, lamp, rng)
    # Ruined enclosures and terraced retaining walls keep the beacons grounded.
    for x, y, z, span in [(40,122,-19,31),(-71,87,34,29),(108,53,83,21)]:
        for j in range(int(span / 2.1)):
            dx = j * 2.1 - span/2
            yy = y - max(0, abs(dx)-6) * .3
            box("Weathered seawall block", (x+dx, yy, z+math.sin(dx*.24)), (2.21, rng.uniform(2,5), 2.05), masonry, .16, rng.uniform(-.12,.12), 1)
        for j in range(5):
            box("Approach terrace", (x+4, y-j*.72, z+3+j*1.65), (6.2, 1.26, 2.3), masonry, .12, edge_segments=1)
    join_by_material()
    export("gale-headland")
    bake_shoreline(waterlines)

def fittings():
    reset()
    oak = mat("Gale kit oak", (.17,.096,.046), .8)
    brass = mat("Gale kit bronze", (.28,.14,.045), .39, .76)
    canvas = mat("Gale kit sailcloth", (.38,.30,.19), .93)
    hemp = mat("Gale kit line", (.26,.17,.088), .91)
    iron = mat("Gale kit iron", (.072,.078,.066), .59, .74)
    for side in [-1,1]:
        x=side*2.18
        for z in [-3.13,-1.22,.88,2.82,4.82]:
            box("Beveled oak knees", (x,2.14,z), (.29,.77,.13), oak, .034, side*.12)
            for y in [2.04,2.28]:
                cyl("Clenched bronze pin", (x-side*.154,y,z),.045,.046,brass,12,(side,0,0))
        for z in [-1.28,1.58]:
            for dx,dz in [(-.16,-.2),(.16,.2)]:
                cyl("Belaying pin", (x+dx,2.76,z+dz),.029,.31,oak,10,upper=.045)
            box("Pin rack", (x,2.69,z), (.28,.12,.67), oak, .023)
            for n in range(7):
                coil=[(x + .16*math.cos(k/18*TAU), 2.62-n*.065+.05*math.sin(k/18*TAU), z+.29*math.sin(k/18*TAU)) for k in range(19)]
                tube("Coiled halyard", coil, .018, hemp, sides=5)
        # Bronze ports are mounted to the outer skin, clear of the oar's moving collar.
        for k in range(8):
            z = -3.60 + k * 1.18
            reach = (z + 1.2) / (11.2 if z >= -1.2 else 8.8)
            beam = 2.7 * ((1 - abs(reach) ** 2.15) ** .6 if reach >= 0 else .2 + .8 * math.sqrt(1 - abs(reach) ** 2.8))
            x = side * (beam + .025)
            for dy, dz in [(.18,.16),(-.16,.16),(.18,-.16),(-.16,-.16)]:
                cyl("Clench bolts around oar port", (x,2.25+dy,z+dz), .027,.061,brass,10,(side,0,0),.022)
            path = [(x, 2.25 + .175 * math.sin(i/20*TAU), z + .175 * math.cos(i/20*TAU)) for i in range(21)]
            tube("Recessed bronze port escutcheon", path, .023, brass, 6, False)
    for x in [-.57,.57]:
        box("Stern navigation table", (x,4.17,-9.0), (.6,.078,.43), oak, .022)
        box("Table's bronze scupper", (x,4.19,-9.13), (.49,.012,.036), brass, .005)
        box("Table support", (x, 3.91, -9.0), (.12,.56,.12), oak, .014)
    box("Laced chart leather case",(-.56,4.24,-8.95),(.42,.08,.27),canvas,.018)
    for n in range(8):
        cyl("Chart casing pin",(-.715 + n*.046,4.288,-9.05),.009,.012,brass,7)
    for side in [-1,1]:
        # Footropes and sheaves on the standing mast; clear of the brace and cloth.
        x=side*.24
        box("Mast cheek block",(x,8.62,.34),(.19,.43,.33),oak,.038)
        cyl("Sheave axle",(x+side*.105,8.63,.34),.061,.055,brass,12,(side,0,0))
    join_by_material()
    export("gale-deck")

coast()
if "--headland-only" not in sys.argv[sys.argv.index("--") + 2:]:
    fittings()
