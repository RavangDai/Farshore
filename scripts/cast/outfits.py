"""What each member of the cast wears."""
import math

import bpy
import numpy as np
from mathutils import Vector

import common as C
import garments as G
from garments import unit, v3

COLOURS = {k: C.srgb(v) for k, v in {
    "navy": "#232b3e", "navy_dark": "#1a2030", "cream": "#c6b797", "linen": "#b9a888", "brown": "#43362b",
    "leather": "#4a2f1e", "leather_dark": "#2e1e14", "boot": "#3a281c", "sole": "#19120d", "brass": "#c29a55",
    "brass_dark": "#8a6a36", "teal": "#1f8a90", "cord": "#3a291c", "sand": "#a3906a", "olive": "#4f4e30",
    "olive_dark": "#383a23", "rust": "#77392a", "red": "#6b2b20", "charcoal": "#38342f", "slate": "#3e4553",
    "umber": "#4f3a28", "blue": "#2f3d5c", "rope": "#a48a5e", "parchment": "#cdbd97", "white": "#cfc8b8", "plum": "#3a1f36", "plum_dark": "#27142a", "stained": "#4a2f27",
}.items()}


class Kit:
    """The parts of one character, one per material."""

    def __init__(self, name):
        self.name = name
        self.parts = {}

    def __call__(self, material, suffix=None):
        key = suffix or material
        if key not in self.parts:
            part = G.Part(f"{self.name}-{key}")
            part.material = material
            self.parts[key] = part
        return self.parts[key]

    def build(self, materials, rig):
        out = []
        for part in self.parts.values():
            if not part.v:
                continue
            obj = part.build(materials[part.material])
            C.skin_to(obj, rig)
            out.append(obj)
        return out


def add_bones(rig, bones):
    """[(name, parent, head, tail)] added to the armature (for coat tails and props)."""
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, parent, head, tail in bones:
        bone = rig.data.edit_bones.new(name)
        bone.head, bone.tail = Vector(head), Vector(tail)
        bone.parent = rig.data.edit_bones[parent]
        bone.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")


def smooth01(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


class Frame:
    """Key heights and points of a posed body."""

    def __init__(self, body):
        J = body.J
        self.pelvis = float(J["pelvis"][2])
        self.waist = float(J["spine_01"][2]) - 0.012
        self.knee = float(J["calf_l"][2])
        self.ankle = float(J["foot_l"][2])
        self.neck = float(J["neck_01"][2])
        self.shoulder_x = abs(float(J["upperarm_l"][0]))
        self.elbow_x = abs(float(J["lowerarm_l"][0]))
        self.wrist_x = abs(float(J["hand_l"][0]))
        self.arm_z = float(J["upperarm_l"][2])
        waist = np.abs(body.co[:, 2] - self.waist) < 0.03
        self.centre = np.array([0.0, float((body.co[waist, 1].min() + body.co[waist, 1].max()) / 2)], np.float32)
        neck_y = float(J["neck_01"][1])
        self.neck_centre = np.array([0.0, neck_y - 0.004], np.float32)
        self.neck_base = self.neck - 0.045
        self.boot_top = self.knee - 0.085

    def neck_radius(self, body, phi, z):
        origin = v3(self.neck_centre[0], self.neck_centre[1], z)
        hit, _ = body.ray(origin, v3(math.sin(phi), -math.cos(phi), 0), 0.2)
        return 0.062 if hit is None else float(np.linalg.norm((hit - origin)[:2]))


ARM = ("upperarm", "lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky")
TORSO = ("pelvis", "spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r")


def is_arm(d):
    return d.startswith(ARM)


def in_neck(F, c):
    return c[2] > F.neck_base - 0.008 and math.hypot(c[0] - F.neck_centre[0], c[1] - F.neck_centre[1]) < 0.078


# ------------------------------------------------------------------- torso --

def v_half_at(F, z, bottom, half_top):
    """Half-width of a front V that opens from `bottom` up to the collar."""
    return lerp(0.002, half_top, min(1.0, max(0.0, (z - bottom) / (F.neck_base + 0.02 - bottom))))


def v_open(F, c, bottom, half_top):
    if c[1] > F.centre[1] or c[2] < bottom:
        return False
    return abs(c[0]) < v_half_at(F, c[2], bottom, half_top)


def v_cut(F, bottom, half_top):
    """Slide the vertices inside the V out to its edge, so the neckline is clean."""
    def adjust(p, source):
        if source[1] < F.centre[1] and source[2] > bottom:
            half = v_half_at(F, source[2], bottom, half_top)
            if abs(source[0]) < half:
                p = p.copy()
                p[0] = (1.0 if source[0] >= 0 else -1.0) * max(abs(p[0]), half)
        return p
    return adjust


def covered_by_v(body, F, i, bottom, half_top):
    """Faces wholly inside the V."""
    return all(v_open(F, body.co[v], bottom, half_top) for v in body.faces[i])


def drape(body, F, offset, loose):
    """Cloth hanging from the chest and shoulder blades instead of clinging under them."""
    torso = body.mask_of(lambda d: d in TORSO)
    chest = F.neck_base - 0.2

    def adjust(p, source):
        z = float(source[2])
        if not (F.waist + 0.015 < z < chest):
            return p
        near = torso & (np.abs(body.co[:, 0] - source[0]) < 0.035) & (np.abs(body.co[:, 2] - chest) < 0.045)
        if near.sum() < 3:
            return p
        k = loose * smooth01(F.waist + 0.02, F.waist + 0.13, z)
        p = p.copy()
        if source[1] < F.centre[1]:
            p[1] = lerp(p[1], min(p[1], float(body.co[near, 1].min()) - offset), k)
        else:
            p[1] = lerp(p[1], max(p[1], float(body.co[near, 1].max()) + offset), k)
        return p
    return adjust


def coat_top(body, F, kit, colour, sleeve_end=None, offset=0.012, v_bottom=None, v_half=0.06, bottom=None, clear=0.0075,
             material="cloth", loose=0.0):
    """A coat or tunic body with sleeves to `sleeve_end` (|x|; None = sleeveless)."""
    bottom = F.waist - 0.04 if bottom is None else bottom
    faces = []
    for i, c in enumerate(body.centres):
        d = body.dominant[i]
        torso = d in TORSO and bottom < c[2] < F.neck_base + 0.02
        arm = sleeve_end is not None and d.startswith(("upperarm", "lowerarm")) and abs(c[0]) < sleeve_end
        if sleeve_end is None and d.startswith("upperarm"):
            torso = abs(c[0]) < F.shoulder_x + 0.012
        if not (torso or arm) or d in ("neck_01", "head") or in_neck(F, c):
            continue
        if v_bottom is not None and covered_by_v(body, F, i, v_bottom, v_half):
            continue
        faces.append(i)

    def off(p, n):
        arm = abs(p[0]) > F.shoulder_x + 0.03
        base = offset * (0.72 if arm else 1.0)
        folds = 0.0035 * G.fbm(p, 17.0, 1.7) + (0.004 * max(0.0, math.sin(abs(p[0]) * 160)) * smooth01(F.elbow_x - 0.12, F.elbow_x, abs(p[0])) if arm else 0.0)
        cinch = -0.004 * math.exp(-((p[2] - F.waist) / 0.04) ** 2)
        return base + folds + cinch

    steps = []
    if v_bottom is not None:
        steps.append(v_cut(F, v_bottom, v_half))
    if loose:
        steps.append(drape(body, F, offset, loose))
    if sleeve_end is None:
        # A clean armhole: the cut edge runs straight over the shoulder.
        edge = F.shoulder_x + 0.012

        def armhole(p, source):
            if abs(source[0]) <= edge - 0.02 or source[2] <= F.arm_z - 0.13:
                return p
            # Fading out down the side: below the armpit the cloth follows the body.
            k = smooth01(F.arm_z - 0.13, F.arm_z - 0.06, float(source[2]))
            return np.array([lerp(float(p[0]), math.copysign(edge, p[0]), k), p[1], p[2]], np.float32)
        steps.append(armhole)

    def adjust(p, source):
        for step in steps:
            p = step(p, source)
        return p

    G.shell(body, faces, kit(material), off, colour, smooth=10, clear=clear, rim=0.006, adjust=adjust if steps else None)


def shirt(body, F, kit, colour, v_bottom, v_half=0.028):
    """The shirt inside the coat's V: two flaps with a rolled placket, open at the throat."""
    top, foot = F.neck_base + 0.012, v_bottom - 0.035
    for s in (1, -1):
        rows, edge = [], []
        for k in range(14):
            z = lerp(top, foot, k / 13)
            inner = v_half_at(F, z, v_bottom + 0.075, v_half) if z > v_bottom + 0.075 else 0.0
            line = []
            for j in range(9):
                x = s * lerp(inner, 0.08, j / 8)
                hit, n = body.ray(v3(x, F.centre[1] - 0.5, z), v3(0, 1, 0))
                if hit is None:
                    hit, n = body.nearest(v3(x, F.centre[1] - 0.08, z))
                line.append(hit + n * (0.0038 + 0.0012 * G.fbm((x, z, 0), 30.0)))
            rows.append(line)
            edge.append(line[0] + v3(0, -0.0015, 0))
        G.grid(kit("cloth"), rows, colour, lambda r, c, p: body.w(p), flip=s > 0)
        G.tube(kit("cloth"), edge[:9], 0.0032, colour * 1.06, lambda p: body.w(p), sides=5)


def collar(body, F, kit, colour, height_front=0.038, height_back=0.068, open_half=0.6, flare=0.016):
    """A standing collar round the neck, open at the throat."""
    cols, rows = 40, 4
    grid = []
    base = F.neck_base - 0.006
    for r in range(rows):
        t = r / (rows - 1)
        line = []
        for k in range(cols):
            u = k / (cols - 1)
            phi = lerp(open_half, math.tau - open_half, u)
            back = (1 - math.cos(phi)) / 2
            h = lerp(height_front, height_back, smooth01(0.0, 0.8, back))
            z = base + h * t
            rad = F.neck_radius(body, phi, base + 0.01) + 0.012 + flare * t ** 1.6 + 0.004 * (1 - t)
            # The collar points at the throat fold outward a little.
            tip = max(0.0, 1 - min(u, 1 - u) / 0.08)
            rad += 0.012 * tip * t
            line.append(v3(F.neck_centre[0] + math.sin(phi) * rad, F.neck_centre[1] - math.cos(phi) * rad, z - 0.01 * tip * t))
        grid.append(line)
    G.slab(kit("cloth"), grid, 0.006, colour, lambda r, c, p: body.w(p))


def elbow_rolls(body, F, kit, colour, cuff_colour):
    for s in (1, -1):
        x = s * (F.elbow_x - 0.028)
        ring = []
        cy, cz = float(body.J["lowerarm_l"][1]), F.arm_z
        for k in range(24):
            a = k / 24 * math.tau
            d = v3(0, math.cos(a), math.sin(a))
            hit, _ = body.ray(v3(x, cy, cz) + d * 0.2, -d, 0.3)
            rad = 0.048 if hit is None else float(np.linalg.norm((hit - v3(x, cy, cz))[1:]))
            rad += 0.011 + 0.002 * G.fbm(v3(x, a * 0.05, 0), 9.0, s)
            ring.append(v3(x + s * 0.004 * math.sin(a * 3), cy + math.cos(a) * rad, cz + math.sin(a) * rad))
        G.tube(kit("cloth"), ring, lambda i: 0.0135 + 0.0015 * math.sin(i * 1.7), colour, lambda p: body.w(p), sides=8, closed=True)
        faces = [i for i, c in enumerate(body.centres) if body.dominant[i].startswith("lowerarm") and c[0] * s > 0
                 and F.elbow_x - 0.012 < abs(c[0]) < F.elbow_x + 0.038]
        G.shell(body, faces, kit("cloth"), lambda p, n: 0.0085, cuff_colour, smooth=4, rim=0.004)


def wraps(body, F, kit, colour, start=0.45, both=True):
    """Linen strips wound round the forearms."""
    begin = F.elbow_x + (F.wrist_x - F.elbow_x) * start
    faces = [i for i, c in enumerate(body.centres) if (body.dominant[i].startswith(("lowerarm", "hand")))
             and begin < abs(c[0]) < F.wrist_x + 0.006 and (both or c[0] > 0)]

    def off(p, n):
        angle = math.atan2(p[2] - F.arm_z, p[1])
        return 0.0048 + 0.0018 * max(0.0, math.sin(abs(p[0]) * 300 + angle)) + 0.0006 * G.fbm(p, 60.0)

    def shade(p):
        angle = math.atan2(p[2] - F.arm_z, p[1])
        return colour * (0.74 + 0.3 * max(0.0, math.sin(abs(p[0]) * 300 + angle)) ** 0.5)

    G.shell(body, faces, kit("cloth"), off, shade, smooth=3, rim=0.004)


# -------------------------------------------------------------------- legs --

def trousers(body, F, kit, colour, hem=None, loose=0.006, blouse=0.016, gather=None):
    hem = F.boot_top - 0.07 if hem is None else hem
    gather = F.boot_top + 0.045 if gather is None else gather
    faces = [i for i, c in enumerate(body.centres)
             if body.dominant[i].startswith(("pelvis", "thigh", "calf", "spine_01")) and hem < c[2] < F.waist + 0.01]

    def off(p, n):
        thigh = smooth01(F.knee, F.pelvis - 0.1, p[2])
        puff = blouse * math.exp(-((p[2] - gather) / 0.045) ** 2)
        fold = 0.006 * G.fbm((p[0] * 1.0, p[1] * 1.0, p[2] * 2.6), 11.0, 8.0)
        knee = 0.004 * math.sin((p[2] - F.knee) * 140) * math.exp(-((p[2] - F.knee) / 0.07) ** 2)
        return 0.008 + loose * thigh + puff + fold + knee

    G.shell(body, faces, kit("cloth"), off, colour, smooth=8, clear=0.004, rim=0.006)


def _leg_mask(body, side):
    return np.array([d.startswith(("thigh", "calf", "foot", "ball")) and d.endswith(side) for d in body.vdom])


def _around(body, leg, z, band=0.018):
    """The leg's vertices near height z (at least a ring's worth)."""
    near = leg & (np.abs(body.co[:, 2] - z) < band)
    if near.sum() >= 8:
        return near
    ids = np.flatnonzero(leg)
    near = np.zeros(len(leg), bool)
    near[ids[np.argsort(np.abs(body.co[ids, 2] - z))[:24]]] = True
    return near


def _centre_of(body, near):
    return (body.co[near, :2].min(axis=0) + body.co[near, :2].max(axis=0)) / 2


def _reach(body, near, phi, centre):
    d = np.array([math.sin(phi), -math.cos(phi)], np.float32)
    return float(((body.co[near, :2] - centre) @ d).max())


def boots(body, F, kit, colour, top=None, straps=(0.13, 0.245, 0.36), sole=True):
    top = F.boot_top if top is None else top
    for side, s in (("_l", 1), ("_r", -1)):
        leg = _leg_mask(body, side)
        cols = 26
        rows = []
        heights = [lerp(0.075, top, k / 15) for k in range(16)]
        for z in heights:
            near = _around(body, leg, z)
            centre = _centre_of(body, near)
            line = []
            for c in range(cols):
                phi = c / cols * math.tau
                rad = _reach(body, near, phi, centre) + 0.011 + 0.0025 * G.fbm((c * 0.1, z * 3, s), 3.0)
                line.append(v3(centre[0] + math.sin(phi) * rad, centre[1] - math.cos(phi) * rad, z))
            rows.append(line)
        G.grid(kit("leather"), rows, colour, lambda r, c, p: body.w(p), closed=True, flip=True)
        # A turned-down cuff.
        upper = rows[-1]
        mid = sum(upper) / len(upper)
        cuff = []
        for drop, grow in ((0.012, 0.004), (0.004, 0.017), (-0.035, 0.02), (-0.042, 0.008)):
            cuff.append([p + unit(v3(p[0] - mid[0], p[1] - mid[1], 0)) * grow + v3(0, 0, drop) for p in upper])
        G.grid(kit("leather"), cuff, colour * 1.12, lambda r, c, p: body.w(p), closed=True, flip=False)
        _boot_foot(body, F, kit, colour, side, leg, sole)
        for z in straps:
            if z >= top - 0.03:
                continue
            near = _around(body, leg, z)
            centre = _centre_of(body, near)
            loop = []
            for c in range(32):
                phi = c / 32 * math.tau
                rad = _reach(body, near, phi, centre) + 0.0155
                loop.append(v3(centre[0] + math.sin(phi) * rad, centre[1] - math.cos(phi) * rad, z + 0.006 * math.sin(phi + s)))
            G.band(kit("leather"), loop, 0.022, 0.004, COLOURS["leather_dark"], lambda p: body.w(p))
            phi = s * 1.45
            rad = _reach(body, near, phi, centre) + 0.022
            at = v3(centre[0] + math.sin(phi) * rad, centre[1] - math.cos(phi) * rad, z + 0.006 * math.sin(phi + s))
            out = v3(math.sin(phi), -math.cos(phi), 0)
            buckle(kit("metal"), at, out, v3(0, 0, 1), 0.026, 0.03, COLOURS["brass_dark"], body.w(at))


def _boot_foot(body, F, kit, colour, side, leg, sole):
    foot = leg & (body.co[:, 2] < F.ankle + 0.035)
    pts = body.co[foot]
    y_front, y_back = float(pts[:, 1].min()), float(pts[:, 1].max())
    stations = 18
    rows, outline = [], []
    for k in range(stations + 1):
        t = k / stations
        y = lerp(y_back + 0.012, y_front - 0.014, t)
        near = np.abs(pts[:, 1] - y) < 0.02
        if near.sum() < 3:
            near = np.argsort(np.abs(pts[:, 1] - y))[:12]
        slice_ = pts[near]
        x0, x1 = float(slice_[:, 0].min()), float(slice_[:, 0].max())
        cx, half = (x0 + x1) / 2, (x1 - x0) / 2 + 0.009
        top = float(slice_[:, 2].max()) + 0.008
        # Rounded heel and toe.
        cap = 1.0
        if t < 0.12:
            cap = math.sqrt(max(0.0, 1 - ((0.12 - t) / 0.12) ** 2)) * 0.55 + 0.45
        if t > 0.82:
            cap = math.sqrt(max(0.0, 1 - ((t - 0.82) / 0.2) ** 2))
        half *= cap
        top = 0.022 + (min(top, 0.13) - 0.022) * (0.4 + 0.6 * cap)
        line = []
        for j in range(17):
            a = math.pi * j / 16
            line.append(v3(cx + math.cos(a) * half, y, 0.02 + (math.sin(a) ** 0.8) * (top - 0.02)))
        rows.append(line)
        outline.append((cx, y, half + 0.006))
    G.grid(kit("leather"), rows, colour, lambda r, c, p: body.w(p), flip=False)
    G.grid(kit("leather"), [rows[0], [v3(outline[0][0], outline[0][1] + 0.004, 0.02)] * len(rows[0])], colour, lambda r, c, p: body.w(p), flip=True)
    if sole:
        top, bottom = [], []
        for cx, y, half in outline:
            top.append(v3(cx + half, y, 0.022))
            bottom.append(v3(cx + half, y, 0.0))
        for cx, y, half in reversed(outline):
            top.append(v3(cx - half, y, 0.022))
            bottom.append(v3(cx - half, y, 0.0))
        G.grid(kit("leather"), [top, bottom], COLOURS["sole"], lambda r, c, p: body.w(p), closed=True, flip=False)
        n = len(top)
        for level, flip in ((top, False), (bottom, True)):
            centre = sum(level) / n
            faces = [[(i + 1) % n, i, n] if flip else [i, (i + 1) % n, n] for i in range(n)]
            kit("leather").add(level + [centre], faces, COLOURS["sole"], body.w(centre))


# ----------------------------------------------------------------- skirts --

def coat_skirt(body, F, kit, colour, hem=None, open_front=True, trim=True, flare=0.04, vent=True, bones=True,
               material="cloth", pleat=0.035, top=None, stripe=None, grow=0.0, trim_rows=2):
    """A split coat skirt (two halves), weighted to the thighs and the coat-tail bones."""
    top = F.waist + 0.004 if top is None else top
    hem = F.knee - 0.065 if hem is None else hem
    centre = F.centre
    rows, cols = 22, 30

    def radius(phi, z, t):
        a = math.tau - phi if phi > math.pi else phi
        back = smooth01(1.3, 2.6, a)
        r = body.support(top, phi, centre) + 0.02 + grow + (flare * 0.7 + flare * back) * t ** 1.15 + 0.01 * t
        if t > 0.04:
            legs = body.support(z, phi, centre, band=0.05)
            r = max(r, legs + 0.022 + grow + 0.012 * smooth01(0.04, 0.3, t))
        return r * (1 + pleat * math.sin(a * 11.0 + 1.7 * math.sin(a * 3.0)) * smooth01(0.1, 0.8, t))

    def weights(side, a, z, t):
        other = "r" if side == "l" else "l"
        front = 1 - smooth01(1.0, 2.15, a)
        structure = 1 - smooth01(0.0, 0.3, t)
        chain2 = smooth01(0.42, 0.85, t)
        thigh = (0.12 + 0.5 * front) * smooth01(0.1, 0.75, t)

        def motion(s):
            if not bones:
                return {f"thigh_{s}": thigh + (1 - thigh) * 0.35 * t, "pelvis": (1 - thigh) * (1 - 0.35 * t)}
            return {f"thigh_{s}": thigh,
                    f"coat_f{s}_01": (1 - thigh) * front * (1 - chain2), f"coat_b{s}_01": (1 - thigh) * (1 - front) * (1 - chain2),
                    f"coat_f{s}_02": (1 - thigh) * front * chain2, f"coat_b{s}_02": (1 - thigh) * (1 - front) * chain2}

        # Above the vent the two halves are one cloth down the back seam.
        vent_z = F.knee + 0.2
        joined = smooth01(math.pi - 0.55, math.pi, a) * smooth01(vent_z - 0.05, vent_z + 0.02, z)
        low = C.mix_weights([(motion(side), 1 - joined / 2), (motion(other), joined / 2)])
        anchor = body.w(v3(math.sin(a) * radius(a, top, 0), centre[1] - math.cos(a) * radius(a, top, 0), top))
        return C.mix_weights([(anchor, structure), (low, 1 - structure)])

    if bones:
        specs = []
        for side, sx in (("l", 1), ("r", -1)):
            for fb, angle in (("f", 1.0), ("b", 2.55)):
                pts = []
                for t in (0.05, 0.52, 1.0):
                    z = lerp(top, hem, t)
                    r = radius(angle, z, t)
                    pts.append((sx * math.sin(angle) * r, centre[1] - math.cos(angle) * r, z))
                specs.append((f"coat_{fb}{side}_01", "pelvis", pts[0], pts[1]))
                specs.append((f"coat_{fb}{side}_02", f"coat_{fb}{side}_01", pts[1], pts[2]))
        kit.bones = specs

    kit.skirt_radius = lambda phi, z: radius(min(phi % math.tau, math.tau - phi % math.tau), z, min(1.0, max(0.0, (top - z) / (top - hem))))
    part = kit(material)
    for side, sx in (("l", 1), ("r", -1)):
        outer, info = [], []
        for i in range(rows + 1):
            t = i / rows
            z = lerp(top, hem, t)
            line, meta = [], []
            opening = (0.16 + 0.28 * t) if open_front else 0.0
            back_end = math.pi - (0.05 * smooth01(F.knee + 0.26, F.knee + 0.05, z) if vent else 0.0)
            for j in range(cols + 1):
                a = lerp(opening, back_end, j / cols)
                r = radius(a, z, t)
                line.append(v3(sx * math.sin(a) * r, centre[1] - math.cos(a) * r, z))
                meta.append((a, z, t))
            outer.append(line)
            info.append(meta)
        wfn = lambda r, c, p, side=side, info=info: weights(side, *info[min(r, rows)][min(c, cols)])
        cut = rows - trim_rows if trim else rows
        cloth = colour if stripe is None else (lambda r, c: stripe if (c % 6) in (2, 3) else colour)
        G.slab(part, outer[:cut + 1], 0.006, cloth, wfn, flip=side == "r")
        if trim:
            band_rows = outer[cut:]
            arcs = [[0.0] for _ in band_rows]
            for i, line in enumerate(band_rows):
                for a, b in zip(line, line[1:]):
                    arcs[i].append(arcs[i][-1] + float(np.linalg.norm(b - a)))
            uvs = lambda r, c, arcs=arcs, n=len(band_rows): (arcs[r][min(c, cols)] / 0.22 * (1 if sx > 0 else -1), 1 - r / (n - 1))
            trim_w = lambda r, c, p, side=side, info=info, cut=cut: weights(side, *info[min(cut + r, rows)][min(c, cols)])
            # Outside the cloth's thickness (6 mm outward of these points), facing out.
            proud = [[p + unit(v3(p[0], p[1] - centre[1], 0)) * 0.0075 for p in line] for line in band_rows]
            G.grid(kit("trim"), proud, v3(1, 1, 1), trim_w, uvs=uvs, flip=side == "l")
            G.slab(part, band_rows, 0.006, colour, trim_w, flip=side == "r")


# ------------------------------------------------------------------- gear --

def buckle(part, at, out, up, w, h, colour, weights, bar=0.0045, depth=0.006):
    """A rectangular buckle frame with its tongue, facing `out`."""
    out, up = unit(out), unit(up)
    side = unit(np.cross(up, out))
    for dy, sx, sy in ((h / 2, w / 2, bar / 2), (-h / 2, w / 2, bar / 2)):
        G.box(part, at + up * dy, (side, up, out), (sx + bar / 2, sy, depth / 2), colour, weights, bevel=0.0012)
    for dx in (w / 2, -w / 2):
        G.box(part, at + side * dx, (side, up, out), (bar / 2, h / 2, depth / 2), colour, weights, bevel=0.0012)
    G.box(part, at + side * w * 0.08 + out * 0.003, (side, up, out), (w * 0.45, bar * 0.35, depth * 0.3), colour, weights)


def over_skirt(kit, gap):
    radius = getattr(kit, "skirt_radius", None)
    return None if radius is None else (lambda phi, h: radius(phi, h) + gap)


def belt(body, F, kit, z, width, gap, colour, tilt=None, extra=None, buckle_size=(0.05, 0.046), at_phi=0.0):
    loop = G.ring_path(body, z, F.centre, gap, n=56, tilt=tilt, extra=extra or over_skirt(kit, gap - 0.016))
    G.band(kit("leather"), loop, width, 0.0055, colour, lambda p: body.w(p))
    if buckle_size:
        k = int(round(at_phi / math.tau * len(loop))) % len(loop)
        p = loop[k]
        out = unit(v3(math.sin(at_phi), -math.cos(at_phi), 0))
        buckle(kit("metal"), p + out * 0.009, out, v3(0, 0, 1), buckle_size[0], buckle_size[1], COLOURS["brass"], body.w(p))
    return loop


def pouch(body, F, kit, phi, z, colour, size=(0.085, 0.1, 0.042), gap=0.045):
    out = unit(v3(math.sin(phi), -math.cos(phi), 0))
    side = unit(np.cross(v3(0, 0, 1), out))
    r = body.support(z, phi, F.centre, band=0.06) + gap
    at = v3(F.centre[0] + out[0] * r, F.centre[1] + out[1] * r, z)
    w = body.w(at - out * 0.04)
    hw, hh, hd = size[0] / 2, size[1] / 2, size[2] / 2
    G.box(kit("leather"), at, (side, v3(0, 0, 1), out), (hw, hh, hd), colour, w, bevel=0.012)
    G.box(kit("leather"), at + v3(0, 0, hh * 0.55) + out * (hd + 0.002), (side, v3(0, 0, 1), out), (hw * 1.06, hh * 0.52, 0.004), colour * 0.82, w, bevel=0.004)
    buckle(kit("metal"), at + v3(0, 0, hh * 0.18) + out * (hd + 0.008), out, v3(0, 0, 1), 0.018, 0.02, COLOURS["brass_dark"], w, bar=0.0032)


def harness(body, F, kit, colour, gap=0.019, width=0.036):
    """Two straps crossing on chest and back, over the shoulders, with buckles."""
    hip = F.waist + 0.012
    top = F.neck_base - 0.02
    for s in (1, -1):
        x_top, x_hip = -s * 0.135, s * 0.115
        back = G.surface_path(body, [v3(x_hip, 0, hip), v3(0.0, 0, (hip + top) / 2 + 0.01), v3(x_top, 0, top - 0.03)], v3(0, -1, 0), gap, steps=26)
        high = F.neck_base + 0.35
        over = G.surface_path(body, [v3(x_top, 0.075, high), v3(x_top * 1.02, 0.01, high), v3(x_top, -0.055, high)], v3(0, 0, -1), gap, steps=12)
        front = G.surface_path(body, [v3(x_top, 0, top - 0.035), v3(0.0, 0, (hip + top) / 2 - 0.02), v3(x_hip, 0, hip)], v3(0, 1, 0), gap + 0.001 * s, steps=28)
        points = back[0] + over[0][1:-1] + front[0]
        normals = back[1] + over[1][1:-1] + front[1]
        G.ribbon(kit("leather"), points, normals, width, 0.005, colour, lambda p: body.w(p))
        k = len(back[0]) + len(over[0]) - 2 + 6
        p, n = points[k], normals[k]
        along = unit(points[k + 1] - points[k - 1])
        buckle(kit("metal"), p + unit(n) * 0.008, n, along, width * 1.25, 0.042, COLOURS["brass"], body.w(p))


def shoulder_badges(body, F, kit, gap=0.0105):
    for s in (1, -1):
        x = s * (F.shoulder_x + 0.07)
        hit, n = body.ray(v3(x, float(body.J["upperarm_l"][1]), F.arm_z + 0.3), v3(0, 0, -1))
        if hit is None:
            continue
        at = hit + v3(0, 0, gap)
        a, b = unit(v3(1, 1, 0)), unit(v3(1, -1, 0))
        for d, axis in ((a, b), (-a, b), (b, a), (-b, a)):
            G.box(kit("metal"), at + d * 0.018, (axis, d, v3(0, 0, 1)), (0.022, 0.0035, 0.0028), COLOURS["brass_dark"], body.w(at), bevel=0.001)


def sash(body, F, kit, colour, tail_phi=0.52, gap=0.022):
    z = F.waist - 0.05
    loop = G.ring_path(body, z, F.centre, gap, n=56, tilt=lambda phi: -0.012 * math.sin(phi), extra=over_skirt(kit, 0.009))
    G.band(kit("cloth"), loop, 0.062, 0.006, colour, lambda p: body.w(p))
    # The hanging end at the left of the front, fringed, with a wave woven near the foot.
    top, bottom = z - 0.015, F.knee + 0.11
    rows, cols = 16, 8
    outer = []
    for i in range(rows + 1):
        t = i / rows
        zz = lerp(top, bottom, t)
        phi = tail_phi + 0.06 * math.sin(t * 3.0)
        r = max(body.support(zz, phi, F.centre, band=0.05) + 0.052 + 0.012 * t, body.support(top, phi, F.centre) + 0.035)
        out = v3(math.sin(phi), -math.cos(phi), 0)
        side = unit(np.cross(v3(0, 0, 1), out))
        width = 0.105 - 0.012 * t
        centre = v3(F.centre[0] + out[0] * r, F.centre[1] + out[1] * r, zz)
        line = []
        for j in range(cols + 1):
            u = j / cols - 0.5
            fold = 0.007 * math.sin(u * 17 + t * 2)
            line.append(centre + side * u * width + out * (fold - 0.02 * u * u))
        outer.append(line)

    def weights(r, c, p):
        t = min(r, rows) / rows
        return C.mix_weights([({"pelvis": 1}, 1 - t * 0.7), ({"thigh_l": 1}, t * 0.7)])

    split = rows - 4
    G.slab(kit("cloth"), outer[:split + 1], 0.004, colour, weights)
    patterned = outer[split:]
    proud = [[p + unit(v3(p[0] - F.centre[0], p[1] - F.centre[1], 0)) * 0.0055 for p in line] for line in patterned]
    G.grid(kit("trim"), proud, v3(1, 1, 1), lambda r, c, p: weights(split + r, c, p), flip=True,
           uvs=lambda r, c, n=len(patterned): (min(c, cols) / cols * 0.75, 1 - r / (n - 1)))
    G.slab(kit("cloth"), [[p - v3(0, 0, 0) for p in line] for line in patterned], 0.004, colour, lambda r, c, p: weights(split + r, c, p))
    foot = outer[-1]
    for j in range(cols):
        for k in (0.2, 0.7):
            a = foot[j] + (foot[j + 1] - foot[j]) * k
            G.tube(kit("cloth"), [a, a + v3(0, -0.002, -0.022), a + v3(0.002, 0, -0.042 - 0.008 * G.fbm(a, 40.0))],
                   lambda i: 0.0022 - i * 0.0006, colour, weights(rows, j, a), sides=4)


def medallion(body, F, kit, z=None, gap=0.014):
    """The Veilstone compass on its cord."""
    z = F.neck_base - 0.155 if z is None else z
    hit, n = body.ray(v3(0, F.centre[1] - 0.5, z), v3(0, 1, 0))
    at = hit + v3(0, -(gap + 0.016), 0)
    face = unit(v3(0, -1, 0.08))
    up = unit(v3(0, 0.08, 1))
    metal = kit("metal", "wayglass-metal")
    w = body.w(at)
    G.disc(metal, at, face, 0.037, 0.011, COLOURS["brass"], w, sides=28)
    G.disc(kit("gem", "wayglass-gem"), at + face * 0.0068, face, 0.0275, 0.003, COLOURS["teal"], w, sides=28, dome=0.0045)
    ring = [at + face * 0.008 + (v3(1, 0, 0) * math.cos(k / 24 * math.tau) + up * math.sin(k / 24 * math.tau)) * 0.0295 for k in range(24)]
    G.tube(metal, ring, 0.0028, COLOURS["brass"], w, sides=6, closed=True)
    for k in range(8):
        a = k / 8 * math.tau + math.pi / 8
        d = v3(1, 0, 0) * math.cos(a) + up * math.sin(a)
        G.disc(metal, at + d * 0.042, face, 0.0055, 0.007, COLOURS["brass_dark"], w, sides=10)
    needle = unit(v3(1, 0, 0) * 0.82 + up * 0.57)
    G.box(metal, at + face * 0.0135, (needle, np.cross(face, needle), face), (0.022, 0.0022, 0.001), C.srgb("#e8cf86"), w)
    loop_at = at + up * 0.047
    loop = [loop_at + (v3(1, 0, 0) * math.cos(k / 16 * math.tau) + up * math.sin(k / 16 * math.tau)) * 0.0095 for k in range(16)]
    G.tube(metal, loop, 0.0026, COLOURS["brass"], w, sides=5, closed=True)
    cord = kit("leather", "wayglass-cord")
    for s in (1, -1):
        pts, _ = G.surface_path(body, [loop_at + v3(s * 0.004, 0, 0.004), v3(s * 0.04, 0, F.neck_base - 0.07), v3(s * 0.062, 0, F.neck_base - 0.004)], v3(0, 1, 0), gap + 0.004, steps=20)
        pts[0] = loop_at + v3(s * 0.003, -0.002, 0.008)
        behind = [v3(s * 0.066, F.neck_centre[1] + 0.02, F.neck_base + 0.012), v3(s * 0.035, F.neck_centre[1] + 0.074, F.neck_base + 0.016),
                  v3(0, F.neck_centre[1] + 0.082, F.neck_base + 0.014)]
        G.tube(cord, pts + behind, 0.0028, COLOURS["cord"], lambda p: body.w(p), sides=5)


def hide_skin(body_obj, body, F, keep):
    """Delete the body faces the clothes cover."""
    doomed = np.array([not keep(body.centres[i], body.dominant[i]) for i in range(len(body.faces))])
    C.delete_faces(body_obj, doomed)


# ------------------------------------------------------------- crew pieces --

def neckline_hem(body, F, kit, colour, v_bottom, v_half, offset, radius=0.0042):
    """A rolled hem down both sides of the V and round the back of the neck."""
    for s in (1, -1):
        line = []
        for k in range(12):
            z = lerp(F.neck_base + 0.012, v_bottom, k / 11)
            x = s * v_half_at(F, z, v_bottom, v_half)
            hit, n = body.ray(v3(x, F.centre[1] - 0.5, z), v3(0, 1, 0))
            if hit is None:
                hit, n = body.nearest(v3(x, F.centre[1] - 0.09, z))
            line.append(hit + unit(n) * (offset + 0.002))
        G.tube(kit("cloth"), line, radius, colour, lambda p: body.w(p), sides=6)
    back = []
    for k in range(20):
        phi = lerp(0.55, math.tau - 0.55, k / 19)
        rad = F.neck_radius(body, phi, F.neck_base + 0.004) + offset + 0.004
        back.append(v3(F.neck_centre[0] + math.sin(phi) * rad, F.neck_centre[1] - math.cos(phi) * rad, F.neck_base + 0.004 + 0.012 * (1 - math.cos(phi)) / 2))
    G.tube(kit("cloth"), back, radius, colour, lambda p: body.w(p), sides=6)


def armhole_hem(body, F, kit, colour, offset):
    for s in (1, -1):
        x = s * (F.shoulder_x + 0.012)
        cy, cz = float(body.J["upperarm_l"][1]), F.arm_z - 0.012
        ring = []
        for k in range(26):
            a = k / 26 * math.tau
            d = v3(0, math.cos(a), math.sin(a))
            hit, _ = body.ray(v3(x, cy, cz) + d * 0.22, -d, 0.3)
            r = 0.062 if hit is None else float(np.linalg.norm((hit - v3(x, cy, cz))[1:]))
            ring.append(v3(x, cy + d[1] * (r + offset * 0.8), cz + d[2] * (r + offset * 0.8)))
        G.tube(kit("cloth"), ring, 0.004, colour, lambda p: body.w(p), sides=6, closed=True)


def tunic(body, F, kit, colour, sleeve, hem, v_depth=0.14, v_half=0.05, trim=False, offset=0.012, flare=0.025, loose=0.85):
    """A loose pull-on tunic: body, sleeves to `sleeve` (|x|, None sleeveless) and a short skirt (hem None: none)."""
    v_bottom = F.neck_base - v_depth
    coat_top(body, F, kit, colour, sleeve_end=sleeve, v_bottom=v_bottom, v_half=v_half, offset=offset, loose=loose)
    neckline_hem(body, F, kit, colour * 1.08, v_bottom, v_half, offset)
    if sleeve is None:
        armhole_hem(body, F, kit, colour * 1.08, offset)
    if hem is not None:
        coat_skirt(body, F, kit, colour, hem=hem, open_front=False, trim=trim, flare=flare, vent=False, bones=False, pleat=0.028)


def kilt(body, F, kit, colour, hem, trim=True, stripe=None):
    coat_skirt(body, F, kit, colour, hem=hem, open_front=False, trim=trim, flare=0.02, vent=False, bones=False, pleat=0.075, stripe=stripe)


def calf_wraps(body, F, kit, colour, top, bottom=None):
    """Strips wound up the shins."""
    bottom = F.ankle - 0.02 if bottom is None else bottom
    faces = [i for i, c in enumerate(body.centres) if body.dominant[i].startswith(("calf", "foot")) and bottom < c[2] < top]

    def off(p, n):
        return 0.0045 + 0.0017 * max(0.0, math.sin(p[2] * 290 + math.atan2(p[1], p[0]) * (1 if p[0] > 0 else -1))) + 0.0006 * G.fbm(p, 60.0)

    def shade(p):
        return colour * (0.72 + 0.34 * max(0.0, math.sin(p[2] * 290 + math.atan2(p[1], p[0]) * (1 if p[0] > 0 else -1))) ** 0.5)

    G.shell(body, faces, kit("leather"), off, shade, smooth=3, rim=0.004)


def sandals(body, F, kit, colour, lace=0.3):
    """Flat soles, straps across the foot and round the ankle, laced up the shin."""
    for side, s in (("_l", 1), ("_r", -1)):
        leg = _leg_mask(body, side)
        foot = leg & (body.co[:, 2] < F.ankle + 0.02)
        pts = body.co[foot]
        y_front, y_back = float(pts[:, 1].min()), float(pts[:, 1].max())
        outline = []
        for k in range(15):
            y = lerp(y_back + 0.008, y_front - 0.01, k / 14)
            near = np.abs(pts[:, 1] - y) < 0.02
            if near.sum() < 3:
                near = np.argsort(np.abs(pts[:, 1] - y))[:12]
            x0, x1 = float(pts[near][:, 0].min()), float(pts[near][:, 0].max())
            cap = 1.0 if 0.07 < k / 14 < 0.9 else 0.72
            outline.append(((x0 + x1) / 2, y, ((x1 - x0) / 2 + 0.008) * cap))
        loop = [(cx + h, y) for cx, y, h in outline] + [(cx - h, y) for cx, y, h in reversed(outline)]
        top = [v3(x, y, 0.006) for x, y in loop]
        bottom = [v3(x, y, -0.014) for x, y in loop]
        G.grid(kit("leather"), [top, bottom], COLOURS["sole"], lambda r, c, p: body.w(p), closed=True)
        for level, flip in ((top, False), (bottom, True)):
            centre = sum(level) / len(level)
            n = len(level)
            faces = [[(i + 1) % n, i, n] if flip else [i, (i + 1) % n, n] for i in range(n)]
            kit("leather").add(level + [centre], faces, COLOURS["sole"], body.w(centre))
        # Straps over the instep and behind the toes, hugging the foot.
        for at in (0.55, 0.8):
            y = lerp(y_back, y_front, at)
            near = np.argsort(np.abs(pts[:, 1] - y))[:40]
            x0, x1 = float(pts[near][:, 0].min()), float(pts[near][:, 0].max())
            arc = []
            for j in range(13):
                x = lerp(x0 - 0.004, x1 + 0.004, j / 12)
                hit, n = body.ray(v3(x, y, F.ankle + 0.12), v3(0, 0, -1))
                z = 0.01 if hit is None else float(hit[2]) + 0.004
                arc.append(v3(x, y, z))
            G.tube(kit("leather"), arc, 0.0045, colour, lambda p: body.w(p), sides=5)
        # The lacing crossing up the shin.
        for turn in (1, -1):
            path = []
            for k in range(60):
                t = k / 59
                z = lerp(F.ankle - 0.012, lace, t)
                near = _around(body, leg, z)
                centre = _centre_of(body, near)
                phi = turn * (t * 3.2 * math.tau) + (0 if turn > 0 else math.pi)
                r = _reach(body, near, phi, centre) + 0.0055
                path.append(v3(centre[0] + math.sin(phi) * r, centre[1] - math.cos(phi) * r, z))
            G.tube(kit("leather"), path, 0.0036, colour, lambda p: body.w(p), sides=4)


def _draped(body, F, phi, elevation, lift, origin_z):
    """The surface point seen from inside the chest toward (azimuth, elevation), lifted."""
    origin = v3(F.neck_centre[0], F.neck_centre[1] + 0.005, origin_z)
    d = v3(math.sin(phi) * math.cos(elevation), -math.cos(phi) * math.cos(elevation), math.sin(elevation))
    hit, n = body.ray(origin, d, 0.6)
    if hit is None:
        hit, n = body.nearest(origin + d * 0.22)
    return hit + unit(n + d * 0.4) * lift


def shawl(body, F, kit, colour, front=0.21, back=0.13, shoulder=0.11, fringe=True, lift=0.02):
    """A square of cloth thrown round the shoulders, its points at front and back."""
    cols, rows = 48, 9
    origin_z = F.neck_base - 0.13
    grid = []
    for r in range(rows):
        t = r / (rows - 1)
        line = []
        for k in range(cols):
            phi = k / cols * math.tau
            c, s = math.cos(phi), math.sin(phi)
            drop = lerp(shoulder, front if c > 0 else back, abs(c) ** 2)
            z = F.neck_base + 0.02 - drop * t
            if r == 0:
                rad = F.neck_radius(body, phi, F.neck_base + 0.012) + 0.02
                line.append(v3(F.neck_centre[0] + s * rad, F.neck_centre[1] - c * rad, z))
                continue
            # Toward the shoulders the cloth runs out along the collarbone.
            reach = lerp(0.075, 0.2 if abs(s) > 0.7 else 0.12, t * abs(s) ** 0.5 + 0.0)
            elevation = math.atan2(z - origin_z, reach)
            line.append(_draped(body, F, phi, elevation, lift + 0.004 * G.fbm((phi, t * 3, 0), 4.0), origin_z))
        grid.append(line)
    G.slab(kit("cloth"), grid, 0.005, colour, lambda r, c, p: _draped_weights(body, p), closed=True)
    if fringe:
        edge = grid[-1]
        for k in range(cols * 2):
            a = edge[k // 2] + (edge[(k // 2 + 1) % cols] - edge[k // 2]) * (k % 2) * 0.5
            G.tube(kit("cloth"), [a, a + v3(0, 0, -0.022), a + v3(0.002, -0.001, -0.038 - 0.012 * G.fbm(a, 40.0))],
                   lambda i: 0.0024 - i * 0.0006, colour * 1.08, _draped_weights(body, a), sides=4)


def _draped_weights(body, p, arm_share=0.3):
    """Cloth laid over the shoulders: it rides the collarbone and takes only part of
    the arm, so a raised arm does not tear it from the back."""
    w = dict(body.w(p))
    arm = sum(v for k, v in w.items() if k.startswith(("upperarm", "lowerarm")))
    total = sum(w.values()) or 1.0
    if arm / total <= arm_share:
        return w
    keep = arm_share * total / arm
    for k in [k for k in w if k.startswith(("upperarm", "lowerarm"))]:
        clavicle = "clavicle_" + k.rsplit("_", 1)[1]
        w[clavicle] = w.get(clavicle, 0.0) + w[k] * (1 - keep)
        w[k] *= keep
    return w


def cloak(body, F, kit, colour, hem, brooch=True):
    """A heavy cloak from the shoulders down the back, pinned over one shoulder."""
    cols, rows = 30, 20
    top = F.neck_base + 0.012
    grid = []
    for r in range(rows):
        t = r / (rows - 1)
        z = lerp(top, hem, t)
        line = []
        for k in range(cols):
            u = k / (cols - 1)
            a = lerp(1.45 - 0.3 * t, math.tau - 1.45 + 0.3 * t, u)
            high = min(z, F.arm_z - 0.02)
            r_body = body.support(high, a, F.centre, band=0.045, keep=body.mask_of(lambda d: not d.startswith(ARM)))
            over = smooth01(F.arm_z - 0.05, top, z)
            rad = r_body + 0.034 + 0.05 * t ** 1.4 + (0.014 + 0.02 * t) * math.sin(a * 9.0 + 1.3 * math.sin(a * 2.0))
            rad = lerp(rad, F.neck_radius(body, a, F.neck_base + 0.006) + 0.05, over ** 2)
            line.append(v3(F.centre[0] + math.sin(a) * rad, F.centre[1] - math.cos(a) * rad, z))
        grid.append(line)

    def weights(r, c, p):
        z = float(p[2])
        high = smooth01(F.waist, F.arm_z, z)
        low = 1 - smooth01(F.knee, F.pelvis, z)
        return C.mix_weights([({"spine_03": 1.0}, high), ({"pelvis": 1.0}, (1 - high) * (1 - low)),
                              ({"thigh_l" if p[0] > 0 else "thigh_r": 1.0}, (1 - high) * low * 0.6), ({"pelvis": 1.0}, (1 - high) * low * 0.4)])

    G.slab(kit("cloth"), grid, 0.008, colour, weights)
    if brooch:
        hit, n = body.ray(v3(F.shoulder_x * 0.62, F.centre[1] - 0.5, F.arm_z + 0.005), v3(0, 1, 0))
        at = hit + v3(0, -0.04, 0)
        ring = [at + (v3(1, 0, 0) * math.cos(k / 20 * math.tau) + v3(0, 0, 1) * math.sin(k / 20 * math.tau)) * 0.026 for k in range(20)]
        G.tube(kit("metal"), ring, 0.0045, COLOURS["brass"], body.w(at), sides=6, closed=True)
        G.box(kit("metal"), at, (v3(0.8, 0, 0.6), v3(-0.6, 0, 0.8), v3(0, 1, 0)), (0.034, 0.003, 0.003), COLOURS["brass_dark"], body.w(at))
        band_pts, normals = G.surface_path(body, [v3(F.shoulder_x * 0.62, 0, F.arm_z + 0.01), v3(-0.02, 0, F.neck_base - 0.11), v3(-F.shoulder_x * 0.85, 0, F.arm_z - 0.06)],
                                           v3(0, 1, 0), 0.032, steps=20)
        G.ribbon(kit("cloth"), band_pts, normals, 0.07, 0.006, colour * 1.1, lambda p: body.w(p))


def headscarf(body, F, kit, colour, marks):
    """Tied round the head, knotted at the back with two ends hanging."""
    eye = marks["eye"][2]
    head_y = marks["head"][1]
    faces = []
    for i, c in enumerate(body.centres):
        if body.dominant[i] != "head":
            continue
        theta = abs(math.atan2(c[0], -(c[1] - head_y)))
        line = eye + float(np.interp(theta, [0.0, 0.8, 1.4, 2.2, math.pi], [0.052, 0.048, 0.04, -0.012, -0.035]))
        if c[2] > line:
            faces.append(i)
    G.shell(body, faces, kit("cloth"), lambda p, n: 0.011 + 0.003 * G.fbm(p, 45.0), colour, smooth=4, clear=0.009, rim=0.008)
    hit, _ = body.ray(v3(0, head_y + 0.3, eye - 0.012), v3(0, -1, 0))
    knot = hit + v3(0, 0.022, 0)
    for k in range(3):
        loop = [knot + v3(math.cos(a) * (0.022 - k * 0.004), 0.006 * math.sin(a * 2 + k), math.sin(a) * (0.014 - k * 0.002) + k * 0.004)
                for a in (j / 14 * math.tau for j in range(14))]
        G.tube(kit("cloth"), loop, 0.0075, colour * 0.92, {"head": 1.0}, sides=6, closed=True)
    for s in (1, -1):
        rows = [[knot + v3(s * (0.006 + 0.04 * t) + u * 0.03 * (1 - 0.4 * t), 0.008 + 0.01 * t, -0.11 * t) for u in (-0.5, 0.0, 0.5)] for t in (j / 6 for j in range(7))]
        G.slab(kit("cloth"), rows, 0.004, colour, lambda r, c, p: C.mix_weights([({"head": 1.0}, 1 - r / 6), ({"neck_01": 1.0}, r / 6)]))


def apron(body, F, kit, colour, phi=0.0, width=0.24, length=0.34, stripe=None, gap=0.03, material="cloth"):
    """A cloth hung from the belt."""
    top = F.waist - 0.03
    rows, cols = 16, 16
    skirt = over_skirt(kit, gap)
    grid = []
    for i in range(rows + 1):
        t = i / rows
        z = top - length * t
        line = []
        for j in range(cols + 1):
            u = j / cols - 0.5
            a = phi + u * width / max(0.14, body.support(top, phi, F.centre))
            r = body.support(z, a, F.centre, band=0.05) + gap + 0.012 * t + (0.004 + 0.009 * t) * math.sin(u * 19 + t * 4 + math.sin(u * 7)) + 0.004 * G.fbm((u, t, 0), 6.0)
            if skirt:
                r = max(r, skirt(a % math.tau, z) - 0.004)
            line.append(v3(F.centre[0] + math.sin(a) * r, F.centre[1] - math.cos(a) * r, z))
        grid.append(line)

    def weights(r, c, p):
        t = min(r, rows) / rows
        leg = "thigh_l" if p[0] > 0 else "thigh_r"
        return C.mix_weights([({"pelvis": 1.0}, 1 - t * 0.75), ({leg: 1.0}, t * 0.75)])

    # Creased and grubbier toward the foot, with a woven stripe near the hem.
    def tone(r, c):
        base = stripe if stripe is not None and r in (rows - 4, rows - 3, rows - 1) else colour
        u = c / cols - 0.5
        return base * (0.9 + 0.1 * math.sin(u * 19 + r / rows * 4) - 0.1 * (r / rows) ** 2)

    G.slab(kit(material), grid, 0.004, tone, weights)


def bib(body, F, kit, colour, gap=0.026, half=0.105):
    """The apron's chest: a leather panel on two straps over the shoulders."""
    top, foot = F.neck_base - 0.115, F.waist - 0.03
    rows, cols = 14, 12
    panel = []
    for i in range(rows + 1):
        t = i / rows
        z = lerp(top, foot, t)
        reach = lerp(half * 0.86, half * 1.18, smooth01(0.35, 1.0, t))
        line = []
        for j in range(cols + 1):
            x = lerp(-reach, reach, j / cols)
            hit, n = body.ray(v3(x, F.centre[1] - 0.5, z), v3(0, 1, 0))
            if hit is None:
                hit, n = body.nearest(v3(x, F.centre[1] - 0.1, z))
            line.append(v3(x, hit[1] - gap - 0.003 * G.fbm((x, z, 0), 14.0), z))
        panel.append(line)
    # Leather hangs flat: straight down from the fullest of the chest, and in to the belt.
    furthest = 1e9
    belt_front = F.centre[1] - body.support(F.waist, 0.0, F.centre) - 0.036
    for i, line in enumerate(panel):
        furthest = min(furthest, min(float(p[1]) for p in line) - 0.012)
        hang = lerp(furthest, belt_front, smooth01(0.5, 1.0, i / rows))
        for p in line:
            p[1] = min(float(p[1]) - 0.004, hang + 0.9 * abs(float(p[0])) ** 1.7)
    G.slab(kit("leather"), panel, 0.005, lambda r, c: colour * (0.86 + 0.14 * math.sin(c * 1.9 + r * 0.6)), lambda r, c, p: body.w(p))
    for s in (1, -1):
        x = s * half * 0.72
        # The way over the shoulder starts below the ears: from higher the ray would find them first.
        high, wide = F.neck_base + 0.07, s * 0.118
        front = G.surface_path(body, [v3(x, 0, top + 0.012), v3(wide * 0.96, 0, F.neck_base - 0.045)], v3(0, 1, 0), gap, steps=8)
        over = G.surface_path(body, [v3(wide, -0.05, high), v3(wide, 0.01, high), v3(wide * 0.97, 0.06, high)], v3(0, 0, -1), gap - 0.004, steps=12)
        back = G.surface_path(body, [v3(wide * 0.94, 0, F.neck_base - 0.055), v3(-x * 0.7, 0, F.waist + 0.01)], v3(0, -1, 0), gap - 0.002, steps=22)
        points, normals = front[0] + over[0][1:-1] + back[0], front[1] + over[1][1:-1] + back[1]
        G.ribbon(kit("leather"), points, normals, 0.032, 0.005, colour * 0.8, lambda p: body.w(p))
        p, n = points[3], normals[3]
        buckle(kit("metal"), p + unit(n) * 0.008, n, unit(points[4] - points[2]), 0.04, 0.036, COLOURS["brass_dark"], body.w(p))


def rope_coil(part, centre, a, b, radii, turns, weights, seed=0.0, thickness=0.0085, spread=0.0):
    """Loops of laid rope in the plane of axes a, b, side by side across `spread`."""
    rope = COLOURS["rope"]
    normal = unit(np.cross(a, b))
    for k in range(turns):
        jitter = v3(G.fbm((k, 0.3, seed), 1.7), G.fbm((k, 1.7, seed), 1.7), G.fbm((k, 2.9, seed), 1.7)) * 0.012
        jitter = jitter + normal * spread * (k / max(1, turns - 1) - 0.5)
        scale = 1.0 + 0.09 * G.fbm((k, seed, 5.0), 1.3)
        loop = [centre + jitter + a * (math.cos(t) * radii[0] * scale) + b * (math.sin(t) * radii[1] * scale) for t in (j / 36 * math.tau for j in range(36))]
        tone = lambda r, c, k=k: rope * (0.72 if (r * 2 + c + k) % 4 == 0 else 1.05 if (r * 2 + c + k) % 4 == 2 else 0.92)
        G.tube(part, loop, thickness, tone, weights, sides=6, closed=True)


def shoulder_rope(body, F, kit):
    """A coil over the left shoulder, hanging across chest and back."""
    top = F.arm_z + 0.055
    centre = v3(F.shoulder_x * 0.66, F.centre[1] + 0.005, top - 0.215)

    def weights(p):
        high = smooth01(centre[2] - 0.05, top - 0.04, float(p[2]))
        return C.mix_weights([({"spine_02": 1.0}, 1 - high), ({"clavicle_l": 0.6, "spine_03": 0.4}, high)])

    depth = max(body.support(z, a, F.centre, band=0.05) for z in (centre[2], F.arm_z - 0.1) for a in (0.0, math.pi))
    rope_coil(kit("cloth"), centre, unit(v3(0.3, 0, 1)), v3(0, 1, 0), (0.24, depth + 0.03), 8, weights, seed=1.0, thickness=0.0105, spread=0.085)


def satchel(body, F, kit, colour, phi=1.35):
    """A bag on the hip, its strap across the chest and back."""
    top = F.neck_base - 0.015
    hip = F.waist - 0.02
    side = 1 if math.sin(phi) > 0 else -1
    front = G.surface_path(body, [v3(-side * 0.12, 0, top), v3(0.01, 0, (top + hip) / 2 - 0.02), v3(side * 0.14, 0, hip)], v3(0, 1, 0), 0.026, steps=24)
    back = G.surface_path(body, [v3(side * 0.14, 0, hip), v3(0.0, 0, (top + hip) / 2 + 0.02), v3(-side * 0.12, 0, top)], v3(0, -1, 0), 0.024, steps=24)
    for pts, normals in (front, back):
        G.ribbon(kit("leather"), pts, normals, 0.034, 0.005, COLOURS["leather_dark"], lambda p: body.w(p))
    pouch(body, F, kit, phi, F.waist - 0.11, colour, size=(0.17, 0.17, 0.07), gap=0.06)


def astrolabe(body, F, kit, phi=0.42):
    z = F.waist - 0.11
    out = unit(v3(math.sin(phi), -math.cos(phi), 0))
    r = body.support(z, phi, F.centre, band=0.05) + 0.075
    at = v3(F.centre[0] + out[0] * r, F.centre[1] + out[1] * r, z)
    w = body.w(at - out * 0.05)
    side = unit(np.cross(v3(0, 0, 1), out))
    up = v3(0, 0, 1)
    metal = kit("metal")
    for radius, thick in ((0.062, 0.0062), (0.038, 0.0042)):
        ring = [at + (side * math.cos(k / 28 * math.tau) + up * math.sin(k / 28 * math.tau)) * radius for k in range(28)]
        G.tube(metal, ring, thick, COLOURS["brass"], w, sides=6, closed=True)
    for k in range(4):
        a = k / 4 * math.pi
        d = side * math.cos(a) + up * math.sin(a)
        G.tube(metal, [at - d * 0.062, at + d * 0.062], 0.0032, COLOURS["brass_dark"], w, sides=5)
    G.disc(metal, at + out * 0.004, out, 0.012, 0.008, COLOURS["brass"], w, sides=12, dome=0.003)
    G.tube(kit("leather"), [at + up * 0.062, at + up * 0.1 - out * 0.025], 0.004, COLOURS["leather_dark"], w, sides=5)


def shin_skin(F, c, hem):
    return c[2] < hem


def keep_for(arms, legs=None, feet=False, v_depth=0.14, v_half=0.075, chest=True, armpit=False):
    """What skin shows: arms beyond `arms(F)` (|x|), legs below `legs(F)` (z), bare feet, the throat's V
    (and, for the sleeveless, the armpits)."""
    def outer(F):
        def keep(c, d):
            if d in ("head", "neck_01") or in_neck(F, c):
                return True
            if armpit and abs(c[0]) > F.shoulder_x - 0.04 and c[2] > F.arm_z - 0.15 and not d.startswith(("pelvis", "thigh")):
                return True
            if d.startswith(("hand", "thumb", "index", "middle", "ring", "pinky")):
                return True
            if d.startswith(("upperarm", "lowerarm", "clavicle")):
                return abs(c[0]) > arms(F)
            if d.startswith(("foot", "ball")):
                return feet
            if d.startswith(("calf", "thigh")):
                return legs is not None and c[2] < legs(F)
            if d in TORSO and c[1] < F.centre[1] and chest:
                return c[2] > F.neck_base - v_depth and abs(c[0]) < v_half
            return False
        return keep
    return outer


# ----------------------------------------------------------------- outfits --

def kael(body, F, kit):
    coat_top(body, F, kit, COLOURS["navy"], sleeve_end=F.elbow_x - 0.012, v_bottom=F.neck_base - 0.21, v_half=0.066)
    shirt(body, F, kit, COLOURS["cream"], v_bottom=F.neck_base - 0.21)
    collar(body, F, kit, COLOURS["navy_dark"])
    elbow_rolls(body, F, kit, COLOURS["navy"], COLOURS["linen"])
    wraps(body, F, kit, COLOURS["linen"], start=0.5)
    trousers(body, F, kit, COLOURS["brown"])
    boots(body, F, kit, COLOURS["boot"])
    coat_skirt(body, F, kit, COLOURS["navy"], trim_rows=4)
    belt(body, F, kit, F.waist + 0.012, 0.052, 0.024, COLOURS["leather"])
    belt(body, F, kit, F.waist - 0.085, 0.034, 0.033, COLOURS["leather_dark"], tilt=lambda phi: -0.03 * math.sin(phi),
         buckle_size=(0.036, 0.03), at_phi=-0.35)
    sash(body, F, kit, COLOURS["cream"])
    pouch(body, F, kit, 1.15, F.waist - 0.075, COLOURS["leather"])
    pouch(body, F, kit, -1.3, F.waist - 0.065, COLOURS["leather"], size=(0.07, 0.085, 0.038))
    harness(body, F, kit, COLOURS["leather"])
    shoulder_badges(body, F, kit)
    medallion(body, F, kit)


def keep_kael(F):
    """The skin Kael shows: head, neck, hands, the throat's V and the bare forearm below the roll."""
    def keep(c, d):
        if d in ("head", "neck_01") or in_neck(F, c):
            return True
        if d.startswith(("hand", "thumb", "index", "middle", "ring", "pinky")):
            return True
        if d.startswith("lowerarm"):
            return abs(c[0]) < F.elbow_x + (F.wrist_x - F.elbow_x) * 0.62 or abs(c[0]) > F.wrist_x - 0.012
        if d in TORSO and c[1] < F.centre[1]:
            return c[2] > F.neck_base - 0.14 and abs(c[0]) < 0.075
        return False
    return keep


def helmsman(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["sand"], sleeve=F.elbow_x - 0.012, hem=F.knee + 0.06, v_depth=0.13, trim=True)
    elbow_rolls(body, F, kit, COLOURS["sand"], COLOURS["linen"])
    wraps(body, F, kit, COLOURS["umber"], start=0.6)
    trousers(body, F, kit, COLOURS["charcoal"], hem=F.knee - 0.2, loose=0.016, blouse=0.026, gather=F.knee - 0.08)
    boots(body, F, kit, COLOURS["boot"], top=F.knee - 0.14, straps=(0.12, 0.22))
    belt(body, F, kit, F.waist + 0.006, 0.06, 0.028, COLOURS["leather_dark"])
    belt(body, F, kit, F.waist - 0.07, 0.038, 0.034, COLOURS["leather"], tilt=lambda phi: -0.028 * math.sin(phi), buckle_size=(0.036, 0.03), at_phi=0.4)
    pouch(body, F, kit, -1.25, F.waist - 0.09, COLOURS["leather"])
    cloak(body, F, kit, COLOURS["blue"], hem=F.knee - 0.03)


def oarsman(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["sand"], sleeve=None, hem=None, v_depth=0.17, v_half=0.06)
    kilt(body, F, kit, COLOURS["linen"], hem=F.knee + 0.055, stripe=COLOURS["brown"])
    calf_wraps(body, F, kit, COLOURS["umber"], top=F.knee - 0.13)
    sandals(body, F, kit, COLOURS["leather"], lace=F.knee - 0.14)
    wraps(body, F, kit, COLOURS["umber"], start=0.55)
    belt(body, F, kit, F.waist + 0.012, 0.045, 0.03, COLOURS["leather_dark"], buckle_size=None)
    sash(body, F, kit, COLOURS["red"], tail_phi=0.35, gap=0.03)


def oarswoman(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["rust"], sleeve=None, hem=F.knee + 0.17, v_depth=0.1, v_half=0.045, trim=True)
    trousers(body, F, kit, COLOURS["charcoal"], hem=F.knee - 0.12, loose=0.012, blouse=0.018, gather=F.knee - 0.08)
    calf_wraps(body, F, kit, COLOURS["umber"], top=F.knee - 0.14)
    sandals(body, F, kit, COLOURS["leather"], lace=F.knee - 0.16)
    wraps(body, F, kit, COLOURS["linen"], start=0.35)
    belt(body, F, kit, F.waist + 0.008, 0.055, 0.026, COLOURS["leather"], buckle_size=(0.044, 0.04))
    apron(body, F, kit, COLOURS["sand"], phi=1.35, width=0.14, length=0.26, gap=0.038)


def veteran(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["linen"], sleeve=F.elbow_x - 0.012, hem=F.pelvis - 0.12, v_depth=0.16, v_half=0.055)
    elbow_rolls(body, F, kit, COLOURS["linen"], COLOURS["linen"])
    coat_top(body, F, kit, COLOURS["umber"], sleeve_end=None, offset=0.024, v_bottom=F.waist - 0.06, v_half=0.075, material="leather",
             clear=0.018, loose=0.85)
    trousers(body, F, kit, COLOURS["slate"], hem=F.knee - 0.23, loose=0.02, blouse=0.028, gather=F.knee - 0.11)
    boots(body, F, kit, COLOURS["boot"], top=F.knee - 0.17, straps=(0.12, 0.2))
    belt(body, F, kit, F.waist - 0.01, 0.062, 0.034, COLOURS["leather_dark"])
    pouch(body, F, kit, 1.1, F.waist - 0.09, COLOURS["leather"])


def youth(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["olive"], sleeve=None, hem=F.pelvis - 0.13, v_depth=0.14, v_half=0.04, trim=True)
    trousers(body, F, kit, COLOURS["brown"], hem=F.knee - 0.1, loose=0.012, blouse=0.022, gather=F.knee - 0.06)
    calf_wraps(body, F, kit, COLOURS["sand"], top=F.knee - 0.12)
    sandals(body, F, kit, COLOURS["leather"], lace=F.knee - 0.14)
    wraps(body, F, kit, COLOURS["umber"], start=0.6)
    sash(body, F, kit, COLOURS["slate"], tail_phi=-0.5, gap=0.026)


def lookout(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["linen"], sleeve=None, hem=F.pelvis - 0.14, v_depth=0.12, v_half=0.04)
    trousers(body, F, kit, COLOURS["charcoal"], hem=F.knee - 0.09, loose=0.016, blouse=0.026, gather=F.knee - 0.05)
    sandals(body, F, kit, COLOURS["leather"], lace=F.knee - 0.13)
    wraps(body, F, kit, COLOURS["leather_dark"], start=0.66, both=False)
    belt(body, F, kit, F.waist + 0.008, 0.05, 0.026, COLOURS["leather"], buckle_size=(0.042, 0.038))
    sash(body, F, kit, COLOURS["slate"], tail_phi=0.42, gap=0.03)
    satchel(body, F, kit, COLOURS["umber"], phi=1.45)
    shawl(body, F, kit, COLOURS["olive"], front=0.2, back=0.17, shoulder=0.1, lift=0.032)


def rigger(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["olive_dark"], sleeve=F.elbow_x - 0.012, hem=F.knee + 0.11, v_depth=0.18, v_half=0.05, trim=True)
    elbow_rolls(body, F, kit, COLOURS["olive_dark"], COLOURS["sand"])
    wraps(body, F, kit, COLOURS["umber"], start=0.55)
    trousers(body, F, kit, COLOURS["charcoal"], hem=F.knee - 0.21, loose=0.018, blouse=0.028, gather=F.knee - 0.09)
    boots(body, F, kit, COLOURS["boot"], top=F.knee - 0.15, straps=(0.11, 0.2, 0.28))
    belt(body, F, kit, F.waist + 0.01, 0.055, 0.03, COLOURS["leather"])
    sash(body, F, kit, COLOURS["red"], tail_phi=-0.55, gap=0.032)
    shoulder_rope(body, F, kit)


def navigator(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["parchment"], sleeve=F.elbow_x + 0.04, hem=F.knee - 0.21, v_depth=0.09, v_half=0.04, flare=0.05, loose=0.4)
    coat_skirt(body, F, kit, COLOURS["blue"], hem=F.knee + 0.02, open_front=True, trim=True, flare=0.075, vent=False, bones=False, pleat=0.05,
               top=F.waist + 0.012, grow=0.02)
    boots(body, F, kit, COLOURS["boot"], top=F.knee - 0.15, straps=(0.1, 0.2))
    belt(body, F, kit, F.waist + 0.01, 0.052, 0.03, COLOURS["leather"])
    belt(body, F, kit, F.waist - 0.062, 0.032, 0.036, COLOURS["leather_dark"], tilt=lambda phi: -0.026 * math.sin(phi), buckle_size=(0.032, 0.028), at_phi=-0.3)
    satchel(body, F, kit, COLOURS["leather"], phi=-1.45)
    astrolabe(body, F, kit)
    shawl(body, F, kit, COLOURS["blue"], front=0.25, back=0.22, shoulder=0.08, fringe=False, lift=0.034)


def cook(body, F, kit, marks):
    tunic(body, F, kit, COLOURS["parchment"], sleeve=F.elbow_x - 0.012, hem=F.pelvis - 0.1, v_depth=0.14, v_half=0.05)
    elbow_rolls(body, F, kit, COLOURS["parchment"], COLOURS["parchment"])
    coat_top(body, F, kit, COLOURS["leather"], sleeve_end=None, offset=0.024, v_bottom=F.waist - 0.06, v_half=0.08, material="leather",
             clear=0.018, loose=0.85)
    trousers(body, F, kit, COLOURS["slate"], hem=F.knee - 0.24, loose=0.024, blouse=0.034, gather=F.knee - 0.12)
    boots(body, F, kit, COLOURS["boot"], top=F.knee - 0.18, straps=(0.11,))
    belt(body, F, kit, F.waist - 0.02, 0.07, 0.036, COLOURS["leather_dark"])
    apron(body, F, kit, COLOURS["linen"], phi=0.34, width=0.2, length=0.33, stripe=COLOURS["blue"], gap=0.046)
    pouch(body, F, kit, -1.0, F.waist - 0.11, COLOURS["leather"])
    headscarf(body, F, kit, COLOURS["blue"], marks)


def lens(body, F, kit, z, gap):
    """A magnifying lens in a brass ring, on a chain round the neck."""
    hit, n = body.ray(v3(0, F.centre[1] - 0.5, z), v3(0, 1, 0))
    at = hit + v3(0, -gap - 0.006, 0)
    out, w = v3(0, -1, 0), body.w(hit)
    ring = [at + v3(math.cos(k / 24 * math.tau), 0, math.sin(k / 24 * math.tau)) * 0.034 for k in range(24)]
    G.tube(kit("metal"), ring, 0.0052, COLOURS["brass"], w, sides=7, closed=True)
    G.disc(kit("gem", "lens"), at, out, 0.032, 0.004, C.srgb("#cfc4e6"), w, sides=24, dome=0.006)
    for s in (1, -1):
        way = G.surface_path(body, [v3(s * 0.006, 0, z + 0.04), v3(s * 0.05, 0, F.neck_base - 0.06), v3(s * 0.075, 0, F.neck_base - 0.02)], v3(0, 1, 0), gap, steps=20)
        G.tube(kit("metal"), way[0], 0.0028, COLOURS["brass_dark"], lambda p: body.w(p), sides=5)


def vessaline(body, F, kit, marks):
    """The Glass Alchemist: a plum robe to the floor (no feet are ever seen), a stained leather apron, a lens on a chain."""
    plum, dark = COLOURS["plum"], COLOURS["plum_dark"]
    coat_top(body, F, kit, plum, sleeve_end=F.elbow_x + 0.03, offset=0.017, v_bottom=F.neck_base - 0.05, v_half=0.02, loose=0.35)
    collar(body, F, kit, dark, height_front=0.05, height_back=0.085, open_half=0.34, flare=0.022)
    elbow_rolls(body, F, kit, plum, COLOURS["linen"])
    coat_skirt(body, F, kit, plum, hem=0.012, open_front=False, trim=False, flare=0.17, vent=False, bones=False, pleat=0.06)
    belt(body, F, kit, F.waist + 0.004, 0.05, 0.03, COLOURS["leather_dark"], buckle_size=None)
    bib(body, F, kit, COLOURS["stained"])
    apron(body, F, kit, COLOURS["stained"], width=0.27, length=0.56, gap=0.036, material="leather")
    pouch(body, F, kit, 1.25, F.waist - 0.1, COLOURS["leather"])
    lens(body, F, kit, z=F.waist + 0.13, gap=0.036)


def _kael(body, F, kit, marks):
    kael(body, F, kit)


def _elbow(F):
    return F.elbow_x - 0.03


def _shoulder(F):
    return F.shoulder_x - 0.02


OUTFITS = {
    "kael": (_kael, keep_kael),
    "helmsman": (helmsman, keep_for(_elbow, v_depth=0.14, v_half=0.06)),
    "oarsman": (oarsman, keep_for(_shoulder, legs=lambda F: F.knee + 0.09, feet=True, v_depth=0.19, v_half=0.07, armpit=True)),
    "oarswoman": (oarswoman, keep_for(_shoulder, legs=lambda F: F.knee - 0.09, feet=True, v_depth=0.12, v_half=0.05, armpit=True)),
    "veteran": (veteran, keep_for(_elbow, v_depth=0.18, v_half=0.065)),
    "youth": (youth, keep_for(_shoulder, legs=lambda F: F.knee - 0.07, feet=True, v_depth=0.16, v_half=0.05, armpit=True)),
    "lookout": (lookout, keep_for(_shoulder, legs=lambda F: F.knee - 0.06, feet=True, v_depth=0.14, v_half=0.05, armpit=True)),
    "rigger": (rigger, keep_for(_elbow, v_depth=0.2, v_half=0.06)),
    "navigator": (navigator, keep_for(lambda F: F.elbow_x + 0.02, legs=lambda F: F.knee - 0.1, v_depth=0.11, v_half=0.05)),
    "vessaline": (vessaline, keep_for(lambda F: F.elbow_x - 0.012, v_depth=0.07, v_half=0.03)),
    "cook": (cook, keep_for(_elbow, v_depth=0.16, v_half=0.06)),
}
