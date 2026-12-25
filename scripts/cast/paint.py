"""Textures made for the cast: skin painted through a UV position map, and the
tiling cloth, leather and wave-hem sheets (numpy only; Blender has no PIL)."""
import math

import bpy
import numpy as np

import common as C


# ----------------------------------------------------------------------- io --

def load(path, size=None):
    """(h, w, 4) floats in the file's own (sRGB) space, row 0 at the bottom."""
    img = bpy.data.images.load(path, check_existing=False)
    if size and tuple(img.size) != (size, size):
        img.scale(size, size)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def save(array, path, alpha=False):
    h, w = array.shape[:2]
    if array.shape[2] == 3:
        array = np.concatenate([array, np.ones((h, w, 1), np.float32)], axis=2)
    img = bpy.data.images.new(path.rsplit("/", 1)[-1], w, h, alpha=alpha)
    img.pixels.foreach_set(np.clip(array, 0, 1).astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path


# -------------------------------------------------------------------- noise --

def _hash(ix, iy, iz, seed):
    h = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791) ^ (seed * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h ^ (h >> 16)) & 0xffff).astype(np.float32) / 65535.0


def value_noise(p, freq, seed=0):
    """Smooth 0-1 noise at points p (n, 3)."""
    q = p * freq
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(p), np.float32)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out += w.astype(np.float32) * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


# ----------------------------------------------------------------- raster --

class Surface:
    """Per texel: the 3D point of the skin it covers."""

    def __init__(self, objects, size):
        self.size = size
        pos = np.zeros((size, size, 3), np.float32)
        mask = np.zeros((size, size), bool)
        for obj in objects:
            mesh = obj.data
            mesh.calc_loop_triangles()
            co = C.coords(mesh)
            uv = np.empty(len(mesh.loops) * 2, np.float32)
            mesh.uv_layers.active.data.foreach_get("uv", uv)
            uv = uv.reshape(-1, 2) * size
            for tri in mesh.loop_triangles:
                a, b, c = (uv[i] for i in tri.loops)
                lo = np.floor(np.minimum(np.minimum(a, b), c) - 0.5).astype(int)
                hi = np.ceil(np.maximum(np.maximum(a, b), c) + 0.5).astype(int)
                lo, hi = np.maximum(lo, 0), np.minimum(hi, size - 1)
                if hi[0] < lo[0] or hi[1] < lo[1]:
                    continue
                xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1) + 0.5, np.arange(lo[1], hi[1] + 1) + 0.5)
                d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
                if abs(d) < 1e-9:
                    continue
                l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
                l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
                l3 = 1 - l1 - l2
                inside = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
                if not inside.any():
                    continue
                va, vb, vc = (co[i] for i in tri.vertices)
                pts = l1[inside, None] * va + l2[inside, None] * vb + l3[inside, None] * vc
                rows, cols = (ys[inside] - 0.5).astype(int), (xs[inside] - 0.5).astype(int)
                pos[rows, cols] = pts
                mask[rows, cols] = True
        # Bleed into the gutters so seams do not show.
        for _ in range(6):
            for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
                moved, moved_mask = np.roll(pos, step, axis), np.roll(mask, step, axis)
                fill = ~mask & moved_mask
                pos[fill] = moved[fill]
                mask |= fill
        self.mask = mask
        self.p = pos[mask]

    def blend(self, rgb, colour, weight):
        """rgb[mask] = lerp(rgb, colour, weight) for the covered texels."""
        sel = rgb[self.mask]
        w = np.clip(weight, 0, 1)[:, None]
        rgb[self.mask] = sel * (1 - w) + np.asarray(colour, np.float32) * w

    def scale(self, rgb, factor, weight=None):
        sel = rgb[self.mask]
        f = np.asarray(factor, np.float32)
        if weight is None:
            rgb[self.mask] = sel * f
        else:
            w = np.clip(weight, 0, 1)[:, None]
            rgb[self.mask] = sel * (1 - w) + sel * f * w


def segment_distance(p, a, b):
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    ab = b - a
    t = np.clip(((p - a) @ ab) / max(1e-9, float(ab @ ab)), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1), t


# --------------------------------------------------------------------- skin --

def beard_weight(p, m, density=1.0):
    """How bearded each point of the face is (0-1)."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    mouth_z, nose_z, chin_z, eye_z = m["mouth"][2], m["nose"][2], m["chin"][2], m["eye"][2]
    front = C.smoothstep(m["head"][1] + 0.03, m["head"][1] + 0.0, y)
    # Under the lip and round the chin and jaw; the line rises to the sideburns.
    line = mouth_z - 0.012 + np.clip(x - 0.028, 0, None) * 0.72
    jaw = C.smoothstep(line + 0.011, line - 0.008, z) * C.smoothstep(chin_z - 0.036, chin_z - 0.012, z)
    lips = np.exp(-((x / 0.026) ** 4 + ((z - mouth_z) / 0.0095) ** 4)) * (y < m["mouth"][1] + 0.02)
    lips = np.clip(lips * 1.4, 0, 1)
    moustache = (C.smoothstep(0.034, 0.024, x) * C.smoothstep(mouth_z + 0.005, mouth_z + 0.008, z)
                 * C.smoothstep(nose_z - 0.008, nose_z - 0.013, z) * (y < m["mouth"][1] + 0.02))
    # Sideburns: wide where they meet the jaw, narrowing to the temple.
    edge = 0.044 + 0.022 * C.smoothstep(mouth_z - 0.006, eye_z - 0.012, z)
    sideburn = (C.smoothstep(edge, edge + 0.006, x) * C.smoothstep(eye_z + 0.008, eye_z - 0.01, z) * C.smoothstep(mouth_z - 0.03, mouth_z, z)
                * C.smoothstep(m["head"][1] - 0.035, m["head"][1] - 0.015, y) * C.smoothstep(m["head"][1] + 0.028, m["head"][1] + 0.012, y))
    # The corners of the mouth, joining the moustache to the chin.
    corners = (C.smoothstep(0.02, 0.025, x) * C.smoothstep(0.043, 0.035, x) * C.smoothstep(mouth_z - 0.022, mouth_z - 0.012, z)
               * C.smoothstep(mouth_z + 0.008, mouth_z + 0.002, z) * (y < m["mouth"][1] + 0.035))
    weight = np.clip(np.maximum(np.maximum(jaw * front, sideburn), corners) * (1 - lips) + moustache, 0, 1)
    return weight * density


def hairline(theta, m, raise_front=0.0):
    """The height of the hairline at azimuth |theta| (0 front, pi back)."""
    eye = m["eye"][2]
    angles = [0.0, 0.5, 0.95, 1.25, 1.55, 1.95, 2.45, math.pi]
    heights = [0.068 + raise_front, 0.062 + raise_front, 0.052, 0.03, 0.022, -0.012, -0.05, -0.062]
    return eye + np.interp(theta, angles, heights)


def scalp_weight(p, m, raise_front=0.0, soft=0.008):
    theta = np.abs(np.arctan2(p[:, 0], -(p[:, 1] - m["head"][1])))
    line = hairline(theta, m, raise_front)
    return C.smoothstep(line - soft, line + soft, p[:, 2])


def skin(objects, source, out, m, tone=(1.0, 1.0, 1.0), beard=0.0, beard_colour=(0.13, 0.09, 0.07), hair_colour=(0.11, 0.07, 0.05),
         scalp=True, raise_front=0.0, scar=False, weathered=0.0, age=0.0, freckles=0.0, size=2048, lips=(0.95, 0.9, 0.9),
         stain=None, hollow=0.0):
    """Paint a character's skin from a CC0 diffuse."""
    rgb = load(source, size)[..., :3].copy()
    surf = Surface(objects, size)
    p = surf.p
    x, z = p[:, 0], p[:, 2]
    # A sea-weathered tan over everything, redder across nose and cheeks.
    surf.scale(rgb, tone)
    flush = np.exp(-(((np.abs(x) - 0.028) / 0.024) ** 2 + ((z - (m["nose"][2] + 0.004)) / 0.022) ** 2)) * (p[:, 1] < m["head"][1])
    surf.scale(rgb, (1.04, 0.91, 0.86), flush * weathered)
    blotch = value_noise(p, 110.0, 3) - 0.5
    pores = value_noise(p, 900.0, 5) - 0.5
    rgb[surf.mask] *= (1 + (blotch * 0.09 + pores * 0.12) * (0.4 + weathered))[:, None]
    if freckles:
        dots = C.smoothstep(0.72, 0.82, value_noise(p, 620.0, 11))
        near = np.exp(-(((np.abs(x) - 0.026) / 0.03) ** 2 + ((z - m["nose"][2]) / 0.025) ** 2))
        surf.scale(rgb, (0.78, 0.66, 0.6), dots * near * freckles)
    if age:
        # Forehead furrows and the folds beside the nose.
        forehead = C.smoothstep(m["eye"][2] + 0.022, m["eye"][2] + 0.04, z) * (p[:, 1] < m["head"][1] - 0.03)
        lines = np.abs(np.sin((z - m["eye"][2]) * 520 + value_noise(p, 60.0, 2) * 2.5)) ** 12
        surf.scale(rgb, (0.8, 0.74, 0.72), forehead * lines * age * 0.6)
        for side in (1, -1):
            d, _ = segment_distance(p, (side * 0.02, m["nose"][1] + 0.02, m["nose"][2] - 0.004), (side * 0.033, m["mouth"][1] + 0.018, m["mouth"][2] - 0.01))
            surf.scale(rgb, (0.82, 0.76, 0.74), np.exp(-(d / 0.003) ** 2) * age * 0.7)
    # Lips a little darker and browner than the doll-pink source.
    mouth = np.exp(-((np.abs(x) / 0.025) ** 4 + ((z - m["mouth"][2]) / 0.0085) ** 4)) * (p[:, 1] < m["mouth"][1] + 0.02)
    surf.scale(rgb, lips, mouth)
    if hollow:
        # Sunken eyes and cheeks: the shadow a lamp held low would find.
        for side in (1, -1):
            d = np.sqrt(((x - side * 0.031) / 0.021) ** 2 + ((z - m["eye"][2] + 0.004) / 0.015) ** 2)
            surf.scale(rgb, (0.5, 0.4, 0.46), np.exp(-(d ** 4)) * (p[:, 1] < m["head"][1]) * hollow)
            cheek = np.exp(-(((x - side * 0.05) / 0.016) ** 2 + ((z - m["mouth"][2] - 0.006) / 0.022) ** 2)) * (p[:, 1] < m["head"][1])
            surf.scale(rgb, (0.76, 0.7, 0.72), cheek * hollow)
    if stain:
        # Dye to the wrists, darkest at the fingertips (x runs out along the arm), thinning up the forearm.
        colour, wrist = stain
        out_ = np.abs(x) + (value_noise(p, 70.0, 31) - 0.5) * 0.09 + (value_noise(p, 420.0, 32) - 0.5) * 0.03
        w = C.smoothstep(wrist - 0.06, wrist + 0.13, out_)
        surf.scale(rgb, colour, w * 0.92)
        surf.blend(rgb, tuple(c * 0.5 for c in colour), w * w * 0.45)
    if beard:
        # The stubble reaches past the cards, broken into dots where it thins.
        jittered = p.copy()
        jittered[:, 2] -= 0.004 + (value_noise(p, 300.0, 21) - 0.5) * 0.008
        w = np.maximum(beard_weight(p, m), beard_weight(jittered, m)) ** 0.8
        dots = C.smoothstep(0.35, 0.65, value_noise(p, 1500.0, 7))
        cover = w * np.clip(dots + (w - 0.55) * 1.4, 0, 1) * beard
        # Darken and keep the skin's warmth: a flat blend toward near-black reads grey.
        surf.scale(rgb, (0.55, 0.43, 0.36), cover)
        surf.blend(rgb, beard_colour, cover * 0.4)
    if scalp:
        # A broken, feathered hairline: a hard painted edge reads as a cap.
        shifted = p.copy()
        shifted[:, 2] += (value_noise(p, 260.0, 15) - 0.5) * 0.006 + (value_noise(p, 900.0, 16) - 0.5) * 0.004
        w = scalp_weight(shifted, m, raise_front, soft=0.014)
        if scalp == "sides":
            w = w * C.smoothstep(m["eye"][2] + 0.055, m["eye"][2] + 0.03, z)
        surf.blend(rgb, hair_colour, w * (0.6 + 0.3 * value_noise(p, 700.0, 9)))
    if scar:
        # A thin pale cut across the right cheek, pink at its edges.
        # Measured in the face-on plane, so it lies on the skin whatever its depth.
        flat = p * np.array([1.0, 0.0, 1.0], np.float32)
        d, t = segment_distance(flat, (-0.054, 0.0, m["eye"][2] - 0.02), (-0.032, 0.0, m["eye"][2] - 0.05))
        d = d + (value_noise(p, 400.0, 13) - 0.5) * 0.0016 + np.where(p[:, 1] < m["head"][1] - 0.02, 0.0, 1.0)
        taper = np.sin(np.clip(t, 0.02, 0.98) * math.pi) ** 0.5
        surf.scale(rgb, (0.84, 0.6, 0.56), np.exp(-(d / (0.0017 * taper + 1e-6)) ** 2) * 0.8)
        surf.blend(rgb, (0.82, 0.62, 0.53), np.exp(-(d / (0.00065 * taper + 1e-6)) ** 2) * 0.75)
    return save(rgb, out)


# ------------------------------------------------------------------ tiling --

def _periodic_noise(size, cells, seed):
    rng = np.random.default_rng(seed)
    grid = rng.random((cells, cells)).astype(np.float32)
    x = np.arange(size) * cells / size
    i = np.floor(x).astype(int)
    f = x - i
    f = f * f * (3 - 2 * f)
    a, b = i % cells, (i + 1) % cells
    top = grid[a][:, a] * (1 - f)[None, :] + grid[a][:, b] * f[None, :]
    bottom = grid[b][:, a] * (1 - f)[None, :] + grid[b][:, b] * f[None, :]
    return top * (1 - f)[:, None] + bottom * f[:, None]


def _normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], axis=2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5).astype(np.float32)


def cloth_textures(out):
    """A coarse woven sailcloth-like weave: (albedo, normal) paths."""
    size = 512
    u, v = np.meshgrid(np.arange(size) / size, np.arange(size) / size)
    threads = 96
    warp = np.abs(np.sin(u * threads * math.pi)) ** 0.6
    weft = np.abs(np.sin(v * threads * math.pi)) ** 0.6
    over = (np.floor(u * threads) + np.floor(v * threads)) % 2
    height = np.where(over > 0, warp, weft).astype(np.float32)
    slub = _periodic_noise(size, 64, 1) * 0.6 + _periodic_noise(size, 16, 2) * 0.4
    height = height * (0.8 + 0.4 * slub)
    wear = _periodic_noise(size, 8, 3)
    shade = 0.8 + 0.16 * height + 0.1 * (slub - 0.5) + 0.12 * (wear - 0.5)
    albedo = np.repeat(np.clip(shade, 0, 1)[..., None], 3, axis=2).astype(np.float32)
    return save(albedo, f"{out}/cloth_albedo.png"), save(_normal_from_height(height, 1.6), f"{out}/cloth_normal.png")


def leather_textures(out):
    size = 512
    grain = _periodic_noise(size, 110, 4) * 0.55 + _periodic_noise(size, 48, 5) * 0.45
    cracks = 1 - np.abs(_periodic_noise(size, 24, 6) - 0.5) * 2
    cracks = np.clip((cracks - 0.86) / 0.14, 0, 1)
    scuff = _periodic_noise(size, 6, 7)
    height = (grain - cracks * 0.8).astype(np.float32)
    shade = 0.82 + 0.16 * (grain - 0.5) - 0.2 * cracks + 0.22 * (scuff - 0.5)
    albedo = np.repeat(np.clip(shade, 0, 1)[..., None], 3, axis=2).astype(np.float32)
    return save(albedo, f"{out}/leather_albedo.png"), save(_normal_from_height(height, 2.2), f"{out}/leather_normal.png")


def wave_trim(out, ground=(0.14, 0.17, 0.25), ink=(0.44, 0.48, 0.55)):
    """The Farshore wave-scroll, woven into a hem (u repeats, v from the foot)."""
    w, h = 512, 256
    u, v = np.meshgrid((np.arange(w) + 0.5) / w, (np.arange(h) + 0.5) / h)
    px, py = u * 2.0, v  # two scrolls per tile, square units
    curves = []
    for k in range(3):
        base = k * 1.0
        t = np.linspace(0, 1, 220)
        # The swell: rises along the unit and breaks into a curl.
        sx = base + t * 0.7
        sy = 0.3 + 0.28 * np.sin(t * math.pi * 0.85) ** 1.5 + 0.06 * t
        curves.append((np.stack([sx, sy], 1), 0.042 * (0.35 + 0.65 * np.sin(np.clip(t, 0.05, 0.95) * math.pi))))
        a = np.linspace(0, 1, 260)
        angle = math.pi * 0.55 - a * math.pi * 2.6
        radius = 0.2 * (1 - a * 0.8)
        cx, cy = base + 0.72, 0.47
        curves.append((np.stack([cx + np.cos(angle) * radius, cy + np.sin(angle) * radius], 1), 0.038 * (1 - a * 0.6)))
    cover = np.zeros((h, w), np.float32)
    pts = np.stack([px.ravel(), py.ravel()], 1).astype(np.float32)
    for line, width in curves:
        for i in range(0, len(line), 6):
            seg, wid = line[i:i + 7], width[i:i + 7]
            for offset in (0.0, -2.0, 2.0):
                box_lo, box_hi = seg.min(0) + (offset, 0) - 0.06, seg.max(0) + (offset, 0) + 0.06
                sel = np.flatnonzero((pts[:, 0] >= box_lo[0]) & (pts[:, 0] <= box_hi[0]) & (pts[:, 1] >= box_lo[1]) & (pts[:, 1] <= box_hi[1]))
                if not len(sel):
                    continue
                d = np.linalg.norm(pts[sel, None, :] - (seg + (offset, 0)).astype(np.float32)[None], axis=2) - wid[None]
                alpha = np.clip(0.5 - d.min(1) * 180, 0, 1)
                flat = cover.ravel()
                flat[sel] = np.maximum(flat[sel], alpha)
                cover = flat.reshape(h, w)
    for y0, thick in ((0.1, 0.022), (0.9, 0.016)):
        cover = np.maximum(cover, np.clip(0.5 - (np.abs(v - y0) - thick / 2) * 260, 0, 1))
    weave = _periodic_noise(512, 128, 8)[:h, :w]
    wear = _periodic_noise(512, 12, 9)[:h, :w]
    cover *= np.clip(0.55 + wear * 0.8, 0, 1)
    base = np.array(ground, np.float32) * (0.9 + 0.2 * weave)[..., None]
    top = np.array(ink, np.float32) * (0.85 + 0.3 * weave)[..., None]
    rgb = base * (1 - cover[..., None]) + top * cover[..., None]
    return save(rgb.astype(np.float32), f"{out}/trim_albedo.png")
