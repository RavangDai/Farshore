"""Hair and beards as strand cards, rooted on the head's own surface."""
import math

import numpy as np
from mathutils import Vector

import common as C
import garments as G
import paint
from garments import unit, v3

DOWN = v3(0, 0, -1)


# ----------------------------------------------------------------- texture --

def strand_texture(out):
    """Four strand clumps side by side (root at v=0), white on clear, tinted by
    vertex colour. Each clump is a handful of locks with gaps and their own
    shade, so the strands still read as streaks once the card is a few pixels wide."""
    w, h = 512, 1024
    rgba = np.zeros((h, w, 4), np.float32)
    rng = np.random.default_rng(5)
    for col, (strands, locks) in enumerate(((96, 6), (80, 5), (64, 5), (48, 4))):
        x0 = col * 128
        span = 112 / locks
        shade_of = rng.uniform(0.5, 1.0, locks)
        swing = [(rng.uniform(0.5, 2.2), rng.random() * 6.3, rng.uniform(0.6, 3.0)) for _ in range(locks)]
        for k in range(strands):
            lock = k % locks
            x = x0 + 8 + (lock + 0.5) * span + rng.normal(0, span * 0.17)
            length = 0.62 + 0.38 * rng.random()
            n = int(h * length)
            v = np.arange(n) / h
            waves, phase, amplitude = swing[lock]
            wobble = np.sin(v * math.tau * waves + phase) * amplitude + np.sin(v * math.tau * rng.uniform(1.5, 3.5) + rng.random() * 6.3) * rng.uniform(0.2, 1.0)
            xs = x + wobble + (x0 + 64 - x) * (v / length) ** 2 * 0.32
            bright, width = shade_of[lock] * rng.uniform(0.78, 1.15), rng.uniform(0.7, 1.7)
            # Thinned at the root too, so a card never starts on a hard edge.
            alpha = np.clip((length - v) / (length * 0.28), 0, 1) * np.clip(v / 0.09 + 0.12, 0, 1)
            for dx in (-2, -1, 0, 1, 2, 3):
                cols = np.floor(xs).astype(int) + dx
                cover = np.clip(width - np.abs(cols + 0.5 - xs) + 0.15, 0, 1) * alpha
                valid = (cols >= x0 + 1) & (cols < x0 + 127) & (cover > 0.01)
                rows, cc, a = np.arange(n)[valid], cols[valid], cover[valid].astype(np.float32)
                old = rgba[rows, cc, 3]
                new = a + old * (1 - a)
                shade = (bright * (0.72 + 0.28 * v[valid] / length)).astype(np.float32)
                rgba[rows, cc, :3] = (shade[:, None] * a[:, None] + rgba[rows, cc, :3] * (old * (1 - a))[:, None]) / np.maximum(new, 1e-4)[:, None]
                rgba[rows, cc, 3] = new
    # Soft card edges: the strands thin out toward each side of a clump.
    across = (np.arange(w) % 128 + 0.5) / 128
    rgba[..., 3] *= np.clip(np.minimum(across, 1 - across) / 0.14, 0, 1).astype(np.float32)[None, :]
    rgba[rgba[..., 3] < 0.01, :3] = 0.6
    return paint.save(rgba, f"{out}/hair_strands.png", alpha=True)


# ------------------------------------------------------------------- roots --

class Head:
    """Sampling and ray casting on the head's surface."""

    def __init__(self, obj, marks, rng):
        mesh = obj.data
        mesh.calc_loop_triangles()
        co = C.coords(mesh)
        tris = np.array([t.vertices for t in mesh.loop_triangles])
        self.a, self.b, self.c = co[tris[:, 0]], co[tris[:, 1]], co[tris[:, 2]]
        self.centres = (self.a + self.b + self.c) / 3
        normal = np.cross(self.b - self.a, self.c - self.a)
        self.areas = np.linalg.norm(normal, axis=1) / 2
        self.normals = normal / np.maximum(1e-12, np.linalg.norm(normal, axis=1))[:, None]
        self.bvh = C.bvh_of(obj)
        self.m = marks
        self.centre = np.array(marks["head"], np.float32)
        self.rng = rng

    def sample(self, weight, count, threshold=0.5):
        """(points, normals) spread over the triangles where weight(p) is high."""
        w = weight(self.centres)
        probability = self.areas * np.where(w > threshold, w, 0)
        probability = probability / probability.sum()
        picks = self.rng.choice(len(probability), size=count, p=probability)
        r1, r2 = np.sqrt(self.rng.random(count)), self.rng.random(count)
        points = (1 - r1)[:, None] * self.a[picks] + (r1 * (1 - r2))[:, None] * self.b[picks] + (r1 * r2)[:, None] * self.c[picks]
        return points.astype(np.float32), self.normals[picks].astype(np.float32)

    def surface(self, direction, lift=0.0):
        d = unit(direction)
        hit, _, _, _ = self.bvh.ray_cast(Vector(self.centre), Vector(d), 0.3)
        reach = 0.095 if hit is None else float((Vector(hit) - Vector(self.centre)).length)
        return self.centre + d * (reach + lift)


def slerp(a, b, t):
    a, b = unit(a), unit(b)
    dot = float(np.clip(np.dot(a, b), -1, 1))
    omega = math.acos(dot)
    if omega < 1e-4:
        return a
    return (a * math.sin((1 - t) * omega) + b * math.sin(t * omega)) / math.sin(omega)


# ------------------------------------------------------------------- cards --

def card(part, points, normals, root_width, tip_width, colour, weights, column, flip=False):
    n = len(points)
    verts, ws, uvs, faces = [], [], [], []
    for i, p in enumerate(points):
        t = unit(points[min(i + 1, n - 1)] - points[max(i - 1, 0)])
        side = unit(np.cross(t, normals[i]))
        width = root_width + (tip_width - root_width) * (i / (n - 1))
        verts += [p - side * width / 2, p + side * width / 2]
        w = weights(i / (n - 1)) if callable(weights) else weights
        ws += [w, w]
    u0 = column * 0.25 + 0.008
    for i in range(n - 1):
        face = [2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]
        v0, v1 = i / (n - 1), (i + 1) / (n - 1)
        uv = [(u0, v0), (u0 + 0.234, v0), (u0 + 0.234, v1), (u0, v1)]
        if flip:
            face, uv = face[::-1], uv[::-1]
        faces.append(face)
        uvs.append(uv)
    part.add(verts, faces, colour, ws, uvs, shade=False)


def tone(rng, colour, spread=0.3):
    return colour * float(rng.uniform(1 - spread * 0.6, 1 + spread))


HEAD = {"head": 1.0}


# ------------------------------------------------------------------ styles --

def swept_back(part, metal, head, colour, count=820, volume=0.02, tail=True, tail_length=0.19, tail_cards=130, raise_front=0.0,
               wave=0.005, tie_colour=None, width=0.0082):
    """Hair combed back off the forehead into a tied tail at the nape."""
    rng, m = head.rng, head.m
    c = head.centre
    tie_dir = unit(v3(0, 1.0, (m["eye"][2] - 0.03 - c[2]) / 0.09))
    tie = head.surface(tie_dir, 0.022)
    roots, _ = head.sample(lambda p: paint.scalp_weight(p, m, raise_front), count)
    for index, root in enumerate(roots):
        d0 = unit(root - c)
        side = 1.0 if root[0] >= 0 else -1.0
        front = float(np.clip((c[1] - root[1]) / 0.08, 0, 1))
        layer = rng.random()
        via = None
        # Side hair goes back above the ear, not through it.
        if abs(d0[0]) > 0.62 and d0[2] < 0.35 and d0[1] < 0.35:
            via = unit(v3(side * 0.82, 0.42, max(0.38, d0[2] + 0.22)))
        steps = 9
        points, normals = [], []
        phase = rng.random() * 6.3
        for k in range(steps + 1):
            t = k / steps
            if via is None:
                d = slerp(d0, tie_dir, t)
            else:
                d = slerp(d0, via, min(1.0, t * 2)) if t < 0.5 else slerp(via, tie_dir, (t - 0.5) * 2)
            lift = 0.0015 + 0.0045 * layer + volume * math.sin(math.pi * min(1.0, t * 1.5)) * (0.35 + 0.65 * front) * (0.6 + 0.4 * layer)
            p = head.surface(d, lift)
            if k == 0:
                p = root
            blend = max(0.0, (t - 0.72) / 0.28)
            p = p + (tie - p) * blend * blend
            points.append(p)
            normals.append(unit(p - c))
        for k in range(1, steps):
            t = k / steps
            across = unit(np.cross(points[k + 1] - points[k - 1], normals[k]))
            points[k] = points[k] + across * wave * math.sin(t * 9.0 + phase) * math.sin(math.pi * t)
        card(part, points, normals, width, width * 0.39, tone(rng, colour, 0.22), HEAD, int(rng.integers(0, 3)))
    # Loose wisps falling past the temples, close to the skin.
    for side in (1.0, -1.0):
        for k in range(9):
            angle = 0.86 + 0.085 * k + rng.random() * 0.06
            d = unit(v3(side * math.sin(angle), -math.cos(angle), 0.66 - 0.035 * k + rng.random() * 0.05))
            root = head.surface(d, 0.006)
            points, normals = [root], [unit(root - c)]
            length = 0.028 + rng.random() * 0.042
            for s in range(1, 6):
                t = s / 5
                sweep = unit(v3(d[0] + side * 0.1 * t, d[1] + 0.45 * t, d[2] - length * 7 * t))
                p = head.surface(sweep, 0.007 + 0.006 * math.sin(math.pi * t))
                p[2] = min(p[2], root[2] - length * t * t)
                points.append(p)
                normals.append(unit(p - c))
            card(part, points, normals, 0.0095, 0.004, tone(rng, colour, 0.18), HEAD, 3)
    if not tail:
        return tie
    drop = unit(v3(0, 0.78, -0.62))
    for k in range(tail_cards):
        offset = unit(v3(rng.normal(), rng.normal() * 0.4, rng.normal()))
        start = tie + offset * (0.011 * rng.random() ** 0.5)
        length = tail_length * (0.72 + 0.45 * rng.random())
        spread = offset * 0.028 * rng.random()
        phase = rng.random() * 6.3
        points, normals = [], []
        for s in range(8):
            t = s / 7
            p = start + drop * length * t + v3(0, 0, -0.045 * t * t) + spread * t + v3(math.sin(t * 8 + phase), 0, math.cos(t * 7 + phase)) * 0.007 * t
            points.append(p)
            normals.append(unit(offset + v3(0, 0.6, 0)))
        card(part, points, normals, 0.012, 0.002, tone(rng, colour), lambda t: {"head": 1 - 0.45 * t, "neck_01": 0.45 * t},
             int(rng.integers(0, 4)), flip=bool(k % 2))
    if tie_colour is not None:
        axis = drop
        a = unit(np.cross(axis, v3(1, 0, 0)))
        b = np.cross(axis, a)
        band = [tie + drop * 0.012 + (a * math.cos(i / 16 * math.tau) + b * math.sin(i / 16 * math.tau)) * 0.0175 for i in range(16)]
        G.tube(metal, band, 0.0058, tie_colour, HEAD, sides=7, closed=True)
    return tie


def fringe(part, head, colour, count=240, raise_front=0.0):
    """Short fine hairs along the hairline, so it does not end in an edge."""
    rng, m = head.rng, head.m
    c = head.centre

    def near_line(p):
        theta = np.abs(np.arctan2(p[:, 0], -(p[:, 1] - m["head"][1])))
        line = paint.hairline(theta, m, raise_front)
        return np.exp(-((p[:, 2] - line - 0.003) / 0.006) ** 2) * (theta < 2.2)

    roots, normals_ = head.sample(near_line, count, 0.35)
    for root, n in zip(roots, normals_):
        flow = unit(v3(0.35 * np.sign(root[0]), 0.75, 0.3) + v3(*(rng.normal(size=3) * 0.3)))
        flow = unit(flow - n * float(np.dot(flow, n)))
        span = 0.01 + 0.014 * rng.random()
        points = [root + flow * span * t + n * (0.0008 + 0.0035 * t * rng.random()) for t in (0.0, 0.5, 1.0)]
        normals = [unit(p - c) for p in points]
        card(part, points, normals, 0.0045, 0.0012, tone(rng, colour, 0.2), HEAD, 3)


def curls(part, head, colour, count=900, length=0.05, radius=0.007, lift=0.012, turns=1.6, raise_front=0.0, width=0.0085, segments=8):
    """A head of curls: each card winds round its own lock."""
    rng, m = head.rng, head.m
    c = head.centre
    roots, normals_ = head.sample(lambda p: paint.scalp_weight(p, m, raise_front), count)
    for root, n in zip(roots, normals_):
        flow = unit(v3(0.3 * np.sign(root[0]), 0.35, -0.75) + v3(*(rng.normal(size=3) * 0.35)))
        flow = unit(flow - n * float(np.dot(flow, n)))
        a = unit(np.cross(flow, n))
        span, phase = length * (0.65 + 0.7 * rng.random()), rng.random() * 6.3
        points, normals = [], []
        for s in range(segments + 1):
            t = s / segments
            angle = t * turns * math.tau + phase
            p = root + flow * span * t * 0.75 + n * (0.002 + lift * t * (0.6 + 0.4 * rng.random()))
            p = p + (a * math.cos(angle) + n * math.sin(angle)) * radius * min(1.0, t * 3)
            points.append(p)
            normals.append(unit(p - c))
        card(part, points, normals, width, width * 0.33, tone(rng, colour, 0.25), HEAD, int(rng.integers(0, 3)))


def short_crop(part, head, colour, count=900, length=0.024, curl=0.004, raise_front=0.0, bald_crown=False, lift=0.004, width=0.0075):
    """Short hair lying forward-to-back over the scalp; curl makes it wavy.
    bald_crown keeps only the sides and back."""
    rng, m = head.rng, head.m
    c = head.centre
    top = m["eye"][2] + 0.034

    def weight(p):
        w = paint.scalp_weight(p, m, raise_front)
        return w * (p[:, 2] < top + 0.012 * np.clip((p[:, 1] - m["head"][1]) / 0.08, 0, 1)) if bald_crown else w

    roots, normals_ = head.sample(weight, count)
    for root, n in zip(roots, normals_):
        flow = unit(v3(0.12 * np.sign(root[0]), 0.75, -0.55))
        flow = unit(flow - n * float(np.dot(flow, n)) + v3(*(rng.normal(size=3) * 0.25)))
        span = length * (0.7 + 0.6 * rng.random())
        points, normals = [], []
        phase = rng.random() * 6.3
        for s in range(5):
            t = s / 4
            p = root + flow * span * t + n * (lift * math.sin(math.pi * t * 0.8) + 0.001)
            across = unit(np.cross(flow, n))
            p = p + (across * math.sin(t * 7 + phase) + n * math.cos(t * 7 + phase) * 0.6) * curl * t
            points.append(p)
            normals.append(unit(p - c))
        card(part, points, normals, width, width * 0.33, tone(rng, colour), HEAD, int(rng.integers(0, 4)))


def long_wavy(part, head, colour, count=700, length=0.16, wave=0.011, raise_front=0.0, width=0.012):
    """Shoulder-length hair falling from the crown."""
    rng, m = head.rng, head.m
    c = head.centre
    roots, _ = head.sample(lambda p: paint.scalp_weight(p, m, raise_front), count)
    for root in roots:
        d0 = unit(root - c)
        side = 1.0 if root[0] >= 0 else -1.0
        back = unit(v3(d0[0] * 1.2 + side * 0.25, max(d0[1], 0.25) + 0.35, -0.25))
        points, normals = [root], [unit(root - c)]
        phase = rng.random() * 6.3
        span = length * (0.7 + 0.5 * rng.random())
        for s in range(1, 10):
            t = s / 9
            d = slerp(d0, back, min(1.0, t * 1.4))
            p = head.surface(d, 0.008 + 0.012 * min(1.0, t * 2))
            fall = max(0.0, t - 0.45)
            p = p + DOWN * span * fall * 1.6
            p = p + v3(math.sin(t * 10 + phase), math.cos(t * 9 + phase), 0) * wave * t
            points.append(p)
            normals.append(unit(v3(p[0] - c[0], p[1] - c[1], 0.3)))
        card(part, points, normals, width, width * 0.25, tone(rng, colour), lambda t: {"head": 1 - 0.3 * t, "neck_01": 0.3 * t}, int(rng.integers(0, 4)))


def bun(part, head, colour, radius=0.034, height=-0.02):
    """Hair drawn up and knotted at the back of the head."""
    rng, m = head.rng, head.m
    at = head.surface(unit(v3(0, 1.0, (m["eye"][2] + height - head.centre[2]) / 0.09)), 0.018)
    for k in range(9):
        a = unit(v3(rng.normal(), rng.normal() * 0.6 + 0.5, rng.normal()))
        b = unit(np.cross(a, v3(rng.normal(), rng.normal(), rng.normal())))
        loop = [at + (a * math.cos(j / 16 * math.tau) + b * math.sin(j / 16 * math.tau)) * radius * (0.75 + 0.3 * rng.random())
                for j in range(17)]
        G.tube(part, loop, 0.0052, tone(rng, colour, 0.2), HEAD, sides=5)


def pins(part, head, colour, height=0.05, length=0.15):
    """Two glass pins through the bun."""
    m = head.m
    at = head.surface(unit(v3(0, 1.0, (m["eye"][2] + height - head.centre[2]) / 0.09)), 0.02)
    for lean, rise in ((0.9, 0.42), (-0.75, 0.6)):
        way = unit(v3(lean, 0.12, rise))
        path = [at + way * length * (t - 0.42) for t in (0.0, 0.06, 0.5, 0.86, 0.94, 1.0)]
        G.tube(part, path, 0.0034, colour, HEAD, sides=6)
        G.disc(part, path[-1], way, 0.0075, 0.006, colour * 1.3, HEAD, sides=8, dome=0.004)


def braid(part, head, body, colour, side=1, length=0.3, radius=0.0125, band=None, metal=None):
    """One thick plait from the nape, brought forward over a shoulder to the chest."""
    m = head.m
    nape = head.surface(unit(v3(side * 0.35, 1.0, (m["eye"][2] - 0.055 - head.centre[2]) / 0.09)), 0.012)
    neck = float(body.J["neck_01"][2])
    shoulder_z = float(body.J["upperarm_l"][2])
    front_y = float(body.co[np.abs(body.co[:, 2] - (neck - 0.16)) < 0.02, 1].min())
    anchors = [nape, v3(side * 0.07, nape[1] + 0.006, neck - 0.005), v3(side * 0.118, float(body.J["neck_01"][1]) - 0.03, shoulder_z + 0.072),
               v3(side * 0.105, front_y + 0.02, neck - 0.13), v3(side * 0.085, front_y - 0.004, neck - 0.13 - length * 0.55),
               v3(side * 0.07, front_y - 0.004, neck - 0.13 - length)]
    path = []
    for i in range(len(anchors) - 1):
        p0, p1, p2, p3 = anchors[max(0, i - 1)], anchors[i], anchors[i + 1], anchors[min(len(anchors) - 1, i + 2)]
        for k in range(14):
            t = k / 14
            path.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    path.append(anchors[-1])
    for _ in range(2):
        path = [p if i == 0 else body.clear(p, radius * 1.5) for i, p in enumerate(path)]
        path = [path[0]] + [(path[i - 1] + path[i] * 2 + path[i + 1]) / 4 for i in range(1, len(path) - 1)] + [path[-1]]
    n = len(path)

    def weights(p):
        high = float(np.clip((p[2] - (neck - 0.02)) / 0.08, 0, 1))
        return C.mix_weights([(body.w(p), 1 - high), (HEAD, high)])

    lengths = [0.0]
    for a, b in zip(path, path[1:]):
        lengths.append(lengths[-1] + float(np.linalg.norm(b - a)))
    for strand in range(3):
        line = []
        for i, p in enumerate(path):
            t = unit(path[min(i + 1, n - 1)] - path[max(i - 1, 0)])
            u = unit(np.cross(t, v3(0, 1, 0)))
            w = np.cross(t, u)
            phase = lengths[i] / 0.062 * math.tau + strand * math.tau / 3
            taper = 1 - 0.45 * (i / (n - 1)) ** 2
            line.append(p + u * math.sin(phase) * radius * 0.72 * taper + w * math.sin(phase * 2) * radius * 0.34 * taper)
        G.tube(part, line, lambda i: radius * 0.68 * (1 - 0.45 * (i / (n - 1)) ** 2), colour * (0.9 + 0.1 * strand), weights, sides=6)
    if metal is not None and band is not None:
        end, t = path[-3], unit(path[-1] - path[-5])
        u = unit(np.cross(t, v3(0, 1, 0)))
        w = np.cross(t, u)
        ring = [end + (u * math.cos(j / 14 * math.tau) + w * math.sin(j / 14 * math.tau)) * radius * 1.05 for j in range(14)]
        G.tube(metal, ring, 0.0042, band, weights(end), sides=6, closed=True)


def beard(part, head, colour, count=1500, length=0.017, moustache=320, gravity=0.0, chin_extra=0.6, curl=0.0016, density=None, width=0.005):
    """A beard and moustache following the jaw; gravity > 0 hangs a long one."""
    rng, m = head.rng, head.m
    weight = (lambda p: paint.beard_weight(p, m)) if density is None else density
    mouth_z, chin = m["mouth"][2], np.array(m["chin"], np.float32)
    # Weighted toward the thick of it, so the cheek and neck lines thin out instead of stopping dead.
    roots, normals_ = head.sample(lambda p: weight(p) ** 1.35, count, 0.34)
    if moustache:
        # The moustache gets its own roots, or it takes only its share of the jaw's and shows skin.
        lip = lambda p: weight(p) * ((p[:, 2] > mouth_z + 0.003) & (np.abs(p[:, 0]) < 0.036) & (p[:, 1] < m["mouth"][1] + 0.025))
        extra, extra_normals = head.sample(lip, moustache, 0.3)
        roots, normals_ = np.concatenate([roots, extra]), np.concatenate([normals_, extra_normals])
    depth = weight(roots)
    for root, n, solid in zip(roots, normals_, depth):
        upper = root[2] > mouth_z + 0.003 and abs(root[0]) < 0.036 and root[1] < m["mouth"][1] + 0.025
        if upper:
            flow = v3(np.sign(root[0]) * 1.3, 0.0, -0.55)
            span = 0.012 * (0.7 + 0.6 * rng.random()) * (1 + abs(root[0]) * 6)
        else:
            flow = v3(root[0] * 2.0, -0.25, -1.0)
            near_chin = math.exp(-float(np.sum((root - chin) ** 2)) / 0.035 ** 2)
            span = length * (0.45 + 1.0 * rng.random()) * (1 + chin_extra * near_chin) * (0.35 + 0.65 * float(solid) ** 2)
        flow = unit(flow)
        flow = unit(flow - n * float(np.dot(flow, n)))
        points, normals = [], []
        phase = rng.random() * 6.3
        for s, (out, along) in enumerate(((-0.05, 0.0), (0.14, 0.36), (0.2, 0.72), (0.14, 1.0))):
            t = s / 3
            p = root + n * span * out + flow * span * along + DOWN * gravity * t * t
            p = p + np.cross(flow, n) * math.sin(t * 9 + phase) * curl
            points.append(p)
            normals.append(n)
        card(part, points, normals, width, width * 0.28, tone(rng, colour, 0.25), HEAD, int(rng.integers(0, 2)))
