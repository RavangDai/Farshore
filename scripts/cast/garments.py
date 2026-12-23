"""Clothes and gear for the cast, built on a posed body in the game's T-pose.

Fitted pieces are cut from the body's own faces and pushed outward, keeping
their weights, so they deform exactly with it. Loose pieces (coat skirt,
collar, boots, belts, straps, pendants) are lofted around measurements of the
body. Everything goes into Part buffers, one mesh per material."""
import math

import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

import common as C

UP = np.array([0.0, 0.0, 1.0], np.float32)


def v3(x, y, z):
    return np.array([x, y, z], np.float32)


def unit(v):
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-9 else v


def fbm(p, freq, seed=0.0):
    return noise.fractal(Vector((p[0] * freq + seed, p[1] * freq, p[2] * freq)), 0.8, 2.0, 3)


class Part:
    """Vertices, faces, UVs, colours and weights accumulated into one mesh."""

    def __init__(self, name):
        self.name = name
        self.v, self.f, self.uv, self.c, self.w = [], [], [], [], []

    def add(self, verts, faces, color, weights, uvs=None, shade=True):
        base = len(self.v)
        for i, p in enumerate(verts):
            self.v.append(np.asarray(p, np.float32))
            tone = color[i] if isinstance(color, list) else color
            if shade:
                tone = tone * (1.0 + 0.12 * fbm(p, 23.0, 3.1))
            self.c.append(np.clip(tone, 0, 1))
            self.w.append(dict(weights[i] if isinstance(weights, list) else weights))
        for k, face in enumerate(faces):
            self.f.append([base + j for j in face])
            self.uv.append(uvs[k] if uvs is not None else None)
        return base

    def build(self, material, uv_scale=4.0):
        obj = C.new_object(self.name, self.v, self.f)
        C.box_uvs(obj, uv_scale)
        if any(u is not None for u in self.uv):
            layer = obj.data.uv_layers[0]
            for poly, face_uv in zip(obj.data.polygons, self.uv):
                if face_uv is None:
                    continue
                for j, loop in enumerate(poly.loop_indices):
                    layer.data[loop].uv = face_uv[j]
        C.set_colors(obj, np.array(self.c, np.float32))
        C.set_weights(obj, self.w)
        C.assign(obj, material)
        C.smooth_shade(obj)
        return obj


class Body:
    """The measurements the garments need from a posed body."""

    def __init__(self, obj, joints):
        mesh = obj.data
        mesh.update()
        self.co = C.coords(mesh)
        self.normals = C.vertex_normals(mesh)
        self.faces = [list(p.vertices) for p in mesh.polygons]
        self.weights = C.weights(obj)
        self.centres = np.array([self.co[f].mean(axis=0) for f in self.faces], np.float32)
        dominant = []
        for f in self.faces:
            total = C.mix_weights([(self.weights[i], 1.0) for i in f])
            dominant.append(max(total, key=total.get) if total else "")
        self.dominant = dominant
        self.vdom = [max(w, key=w.get) if w else "" for w in self.weights]
        self.kd = C.kd_of(self.co)
        self.bvh = BVHTree.FromPolygons([tuple(p) for p in self.co], self.faces)
        self.J = {name: np.array(head, np.float32) for name, (head, tail) in joints.items()}

    def w(self, p, k=4):
        """Weights of the body surface nearest p (inverse distance blend)."""
        near = self.kd.find_n(Vector(p), k)
        return C.mix_weights([(self.weights[i], 1.0 / (d * d + 1e-6)) for _, i, d in near])

    def nearest(self, p):
        co, normal, index, dist = self.bvh.find_nearest(Vector(p))
        return np.array(co, np.float32), np.array(normal, np.float32)

    def clear(self, p, gap):
        """p pushed out of the body to at least `gap` from its surface."""
        on, n = self.nearest(p)
        signed = float(np.dot(p - on, n))
        return p + n * (gap - signed) if signed < gap else p

    def support(self, z, phi, centre, band=0.035, keep=None):
        """How far the body reaches from `centre` (x, y) toward azimuth phi near height z."""
        d = np.array([math.sin(phi), -math.cos(phi)], np.float32)
        sel = np.abs(self.co[:, 2] - z) < band
        if keep is not None:
            sel &= keep
        if not sel.any():
            return 0.05
        return float(((self.co[sel, :2] - centre) @ d).max())

    def ray(self, origin, direction, distance=1.0):
        hit, normal, _, _ = self.bvh.ray_cast(Vector(origin), Vector(direction), distance)
        return (None, None) if hit is None else (np.array(hit, np.float32), np.array(normal, np.float32))

    def mask_of(self, predicate):
        return np.array([predicate(d) for d in self.vdom])


# ---------------------------------------------------------------- generators --

def shell(body, face_ids, part, offset, color, smooth=6, clear=0.003, rim=0.006, adjust=None):
    """Body faces pushed out by offset(p, n) metres into `part`. `adjust(p, source)`
    moves a finished vertex (to cut a clean neckline)."""
    face_ids = list(face_ids)
    if not face_ids:
        return
    verts = sorted({v for f in face_ids for v in body.faces[f]})
    remap = {v: i for i, v in enumerate(verts)}
    faces = [[remap[v] for v in body.faces[f]] for f in face_ids]
    P = body.co[verts].copy()
    N = body.normals[verts].copy()
    edges = {}
    for face in faces:
        for a, b in zip(face, face[1:] + face[:1]):
            edges[(a, b)] = edges.get((a, b), 0) + 1
    boundary = [(a, b) for (a, b) in edges if (b, a) not in edges]
    edge_verts = {v for e in boundary for v in e}
    neighbours = [set() for _ in verts]
    for face in faces:
        for a, b in zip(face, face[1:] + face[:1]):
            neighbours[a].add(b)
            neighbours[b].add(a)
    for _ in range(smooth):
        Q = P.copy()
        for i, around in enumerate(neighbours):
            if i not in edge_verts and around:
                Q[i] = 0.5 * P[i] + 0.5 * P[list(around)].mean(axis=0)
        P = Q
    out = []
    for i, v in enumerate(verts):
        p = P[i] + N[i] * offset(body.co[v], N[i])
        p = body.clear(p, clear)
        out.append(p if adjust is None else adjust(p, body.co[v]))
    weights = [body.weights[v] for v in verts]
    tones = [color(body.co[v]) for v in verts] if callable(color) else color
    part.add(out, faces, tones, weights)
    if rim:
        ring = sorted(edge_verts)
        index = {v: i for i, v in enumerate(ring)}
        inner = [body.clear(out[v] - N[v] * rim, 0.001) for v in ring]
        base_outer = [out[v] for v in ring]
        rim_faces = []
        for a, b in boundary:
            i, j = index[a], index[b]
            rim_faces.append([j, i, len(ring) + i, len(ring) + j])
        edge_tone = [tones[v] for v in ring] * 2 if callable(color) else color
        part.add(base_outer + inner, rim_faces, edge_tone, [weights[v] for v in ring] * 2)


def grid(part, points, color, weights, closed=False, flip=False, uvs=None):
    """A sheet from rows of points (rows x cols x 3). weights(row, col, p) -> dict."""
    rows, cols = len(points), len(points[0])
    verts, ws = [], []
    for r in range(rows):
        for c in range(cols):
            verts.append(points[r][c])
            ws.append(weights(r, c, points[r][c]) if callable(weights) else weights)
    faces, face_uvs = [], []
    last = cols if closed else cols - 1
    for r in range(rows - 1):
        for c in range(last):
            n = (c + 1) % cols
            quad = [r * cols + c, r * cols + n, (r + 1) * cols + n, (r + 1) * cols + c]
            quv = None
            if uvs is not None:
                quv = [uvs(r, c), uvs(r, c + 1), uvs(r + 1, c + 1), uvs(r + 1, c)]
            if flip:
                quad.reverse()
                if quv:
                    quv.reverse()
            faces.append(quad)
            face_uvs.append(quv)
    tone = color
    if callable(color):
        tone = [color(r, c) for r in range(rows) for c in range(cols)]
    part.add(verts, faces, tone, ws, face_uvs if uvs is not None else None)


def slab(part, points, thickness, color, weights, uvs=None, flip=False, closed=False):
    """A two-sided cloth sheet with thickness, from a grid of outer points."""
    rows, cols = len(points), len(points[0])
    normals = []
    for r in range(rows):
        row = []
        for c in range(cols):
            a = points[min(r + 1, rows - 1)][c] - points[max(r - 1, 0)][c]
            if closed:
                b = points[r][(c + 1) % cols] - points[r][(c - 1) % cols]
            else:
                b = points[r][min(c + 1, cols - 1)] - points[r][max(c - 1, 0)]
            n = unit(np.cross(b, a))
            row.append(-n if flip else n)
        normals.append(row)
    inner = [[points[r][c] - normals[r][c] * thickness for c in range(cols)] for r in range(rows)]
    grid(part, points, color, weights, closed=closed, flip=flip, uvs=uvs)
    grid(part, inner, color, weights, closed=closed, flip=not flip, uvs=uvs)
    # The edges.
    loops = [[(0, c) for c in range(cols)], [(rows - 1, c) for c in range(cols)]]
    if not closed:
        loops += [[(r, 0) for r in range(rows)], [(r, cols - 1) for r in range(rows)]]
    for loop in loops:
        strip = [[points[r][c] for r, c in loop], [inner[r][c] for r, c in loop]]
        w = lambda r, c, p, loop=loop: (weights(*loop[c], points[loop[c][0]][loop[c][1]]) if callable(weights) else weights)
        grid(part, strip, color if not callable(color) else color(0, 0), w, closed=closed and loop[0][0] == loop[1][0])


def tube(part, path, radius, color, weights, sides=6, closed=False, caps=True):
    """A round cord or strap along `path`. radius: number or f(i)."""
    n = len(path)
    rings = []
    normal = None
    for i in range(n):
        a = path[(i - 1) % n] if (closed or i > 0) else path[i]
        b = path[(i + 1) % n] if (closed or i < n - 1) else path[i]
        t = unit(b - a)
        if normal is None:
            seed = UP if abs(float(np.dot(t, UP))) < 0.9 else v3(1, 0, 0)
            normal = unit(np.cross(t, seed))
        normal = unit(normal - t * float(np.dot(normal, t)))
        side = np.cross(t, normal)
        r = radius(i) if callable(radius) else radius
        rings.append([path[i] + (normal * math.cos(k / sides * math.tau) + side * math.sin(k / sides * math.tau)) * r
                      for k in range(sides)])
    if closed:
        rings.append(rings[0])
    wfn = (lambda r, c, p: weights(p)) if callable(weights) else weights
    grid(part, rings, color, wfn, closed=True, flip=False)
    if caps and not closed:
        for i, ring in ((0, rings[0]), (n - 1, rings[-1])):
            centre = path[i]
            pts = ring + [centre]
            k = len(ring)
            faces = [[(j + 1) % k, j, k] if i == 0 else [j, (j + 1) % k, k] for j in range(k)]
            w = weights(centre) if callable(weights) else weights
            part.add(pts, faces, color, w)


def box(part, centre, axes, half, color, weights, bevel=0.0):
    """A box (optionally with chamfered edges) along three unit axes."""
    ax, ay, az = [unit(np.asarray(a, np.float32)) for a in axes]
    hx, hy, hz = half
    b = min(bevel, hx, hy, hz)
    verts, faces = [], []

    def p(x, y, z):
        return centre + ax * x + ay * y + az * z

    if b <= 0:
        corners = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
        verts = [p(sx * hx, sy * hy, sz * hz) for sx, sy, sz in corners]
        faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]
    else:
        # A chamfered box: an octagonal profile extruded, ends capped.
        profile = [(-hx + b, -hy), (hx - b, -hy), (hx, -hy + b), (hx, hy - b), (hx - b, hy), (-hx + b, hy), (-hx, hy - b), (-hx, -hy + b)]
        layers = [(-hz, 0.82), (-hz + b, 1.0), (hz - b, 1.0), (hz, 0.82)]
        for z, s in layers:
            verts += [p(x * s, y * s, z) for x, y in profile]
        for l in range(len(layers) - 1):
            for k in range(8):
                a, c = l * 8 + k, l * 8 + (k + 1) % 8
                faces.append([a, c, c + 8, a + 8])
        faces.append(list(range(7, -1, -1)))
        faces.append(list(range(24, 32)))
    part.add(verts, faces, color, weights)


def disc(part, centre, normal, radius, depth, color, weights, sides=20, dome=0.0):
    """A coin facing `normal`, optionally domed."""
    n = unit(np.asarray(normal, np.float32))
    a = unit(np.cross(n, UP if abs(float(np.dot(n, UP))) < 0.9 else v3(1, 0, 0)))
    b = np.cross(n, a)
    ring = lambda r, h: [centre + (a * math.cos(k / sides * math.tau) + b * math.sin(k / sides * math.tau)) * r + n * h
                         for k in range(sides)]
    rings = [ring(radius, -depth / 2), ring(radius, depth / 2), ring(radius * 0.6, depth / 2 + dome * 0.8),
             ring(radius * 0.2, depth / 2 + dome)]
    pts = [q for r in rings for q in r] + [centre + n * (depth / 2 + dome)]
    faces = []
    for l in range(len(rings) - 1):
        for k in range(sides):
            x, y = l * sides + k, l * sides + (k + 1) % sides
            faces.append([x, y, y + sides, x + sides])
    top = len(pts) - 1
    faces += [[(len(rings) - 1) * sides + k, (len(rings) - 1) * sides + (k + 1) % sides, top] for k in range(sides)]
    faces.append(list(range(sides - 1, -1, -1)))
    part.add(pts, faces, color, weights)


def ring_path(body, z, centre, gap, n=48, keep=None, band=0.03, tilt=None, extra=None):
    """A closed loop around the body at height z, `gap` outside it."""
    pts = []
    for k in range(n):
        phi = k / n * math.tau
        h = z + (tilt(phi) if tilt else 0.0)
        r = body.support(h, phi, centre, band=band, keep=keep) + gap
        if extra:
            r = max(r, extra(phi, h))
        pts.append(v3(centre[0] + math.sin(phi) * r, centre[1] - math.cos(phi) * r, h))
    return pts


def band(part, loop, width, thickness, color, weights, up=None):
    """A belt-like strip around a closed loop: `width` tall, `thickness` out."""
    n = len(loop)
    centre = sum(loop) / n
    rows = [[], []]
    outer = [[], []]
    for i, p in enumerate(loop):
        out = p - centre
        out[2] = 0
        out = unit(out)
        upward = UP if up is None else up(i)
        for r, s in enumerate((-0.5, 0.5)):
            q = p + upward * width * s
            rows[r].append(q)
            outer[r].append(q + out * thickness)
    wfn = lambda r, c, p: weights(p) if callable(weights) else weights
    grid(part, [outer[1], outer[0]], color, wfn, closed=True)
    grid(part, [rows[0], outer[0]], color, wfn, closed=True)
    grid(part, [outer[1], rows[1]], color, wfn, closed=True)


def ribbon(part, path, normals, width, thickness, color, weights, uvs=None):
    """A flat strap along `path` lying on the surface with `normals`."""
    n = len(path)
    top, side_a, side_b = [], [], []
    left, right, lin, rin = [], [], [], []
    for i in range(n):
        t = unit(path[min(i + 1, n - 1)] - path[max(i - 1, 0)])
        nrm = unit(normals[i] - t * float(np.dot(normals[i], t)))
        across = unit(np.cross(nrm, t))
        w = width(i) if callable(width) else width
        a, b = path[i] + across * w / 2, path[i] - across * w / 2
        left.append(a + nrm * thickness)
        right.append(b + nrm * thickness)
        lin.append(a)
        rin.append(b)
    wfn = lambda r, c, p: weights(p) if callable(weights) else weights
    uv = None
    if uvs:
        uv = lambda r, c: (r, c / (n - 1))
    grid(part, [list(x) for x in zip(left, right)], color, wfn, uvs=None if not uvs else (lambda r, c: (c, r / (n - 1))))
    grid(part, [list(x) for x in zip(lin, left)], color, wfn)
    grid(part, [list(x) for x in zip(right, rin)], color, wfn)


def surface_path(body, waypoints, direction, gap, steps=40):
    """Points and normals along `waypoints`, projected onto the body along `direction` and lifted `gap`."""
    d = unit(np.asarray(direction, np.float32))
    pts, normals = [], []
    total = [0.0]
    for a, b in zip(waypoints, waypoints[1:]):
        total.append(total[-1] + float(np.linalg.norm(b - a)))
    for i in range(steps + 1):
        s = i / steps * total[-1]
        k = max(0, min(len(waypoints) - 2, next((j for j in range(len(total) - 1) if total[j + 1] >= s), len(waypoints) - 2)))
        t = (s - total[k]) / max(1e-6, total[k + 1] - total[k])
        q = waypoints[k] + (waypoints[k + 1] - waypoints[k]) * t
        hit, normal = body.ray(q - d * 0.5, d, 1.0)
        if hit is None:
            hit, normal = body.nearest(q)
        pts.append(hit + normal * gap)
        normals.append(normal)
    # Smooth the path so it does not follow every dimple.
    for _ in range(4):
        pts = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, len(pts) - 1)] + [pts[-1]]
    pts = [body.clear(p, gap * 0.8) for p in pts]
    return pts, normals
