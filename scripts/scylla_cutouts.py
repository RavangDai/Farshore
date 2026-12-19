"""Scylla & Charybdis layers, cut from the supplied 2.5D target reference.

`public/Odysseus shields against Scylla.png` (1672x941) is the user's target
for the encounter. The scene is not drawn from it as a picture: its parts are
cut into independent layers, each animated on its own by
`src/components/play/scenes/strait-scene.tsx`:

  ship          the angled hull, deck, mast and rigging, with the painted
                oars removed (the scene draws oars that row) and the sail and
                pennant cut away (the scene ripples them)
  ship-sail     the sail, rippled by the scene
  ship-pennant  the red pennant at the masthead
  scylla-0..5   the six heads, each cut at the jaw (the scene grows necks
                from the cliff to them and animates each one)
  strait-rocks  the rocks at the cliff foot, in front of the sea

Everything else (sky, sea, whirlpool, cliff face, bolts, rain) is drawn in
code. GrabCut runs inside a hand-traced polygon per layer; pixels outside
it are background, a key removes the teal sea, and painted parts that move
separately are filled from their surroundings (cv2.inpaint).

Since the M3 art (2026-12-18) this is Kael's ship. The reference's hero is
painted out of the deck (the scene stands Kael's M3 sprite where he stood),
the eye on the bow is painted out (the scene sets the Wayglass rose on that
panel), and the owl sail is replaced by the sail of Kael's ship from the M3
painting (art-src/m3/sprites/farshore-side.png), warped onto the reference
sail's corners. The layers keep the reference's boxes, so the scene's
coordinates are unchanged.
"""

from __future__ import annotations

import os

import cv2
import numpy as np

REFERENCE = "Odysseus shields against Scylla.png"

# Hand-traced outlines on the 1672x941 reference.
HULL = [
    (66, 485), (95, 466), (140, 466), (168, 492), (168, 535), (178, 575), (300, 556), (398, 546), (402, 468),
    (520, 462), (574, 470), (574, 532), (640, 532), (660, 548), (650, 600), (690, 610), (690, 676), (640, 716),
    (520, 752), (420, 778), (300, 806), (200, 824), (120, 838), (60, 848), (24, 846), (28, 760), (50, 640),
]
MAST = [(318, 258), (344, 258), (344, 620), (318, 620)]
YARD = [(196, 392), (204, 378), (446, 296), (452, 312), (210, 404)]
SAIL = [(242, 384), (300, 364), (436, 318), (452, 330), (468, 400), (468, 470), (452, 520), (300, 576), (272, 582), (258, 540), (246, 470)]
PENNANT = [(150, 352), (158, 330), (210, 312), (262, 302), (318, 296), (322, 318), (290, 322), (248, 330), (204, 346), (168, 362)]
SHIELD = ((690, 530), (50, 88))  # centre, half axes of the shield ellipse, kept out of the ship
# The reference's hero on the deck, and the far rail behind him: above the rail he is cut away
# (sky shows there), below it he is filled from the deck and rail around him.
HERO = [
    (490, 466), (546, 466), (554, 490), (572, 520), (588, 558), (578, 577), (563, 584), (566, 600), (578, 612), (594, 624),
    (590, 647), (540, 653), (500, 659), (458, 671), (421, 671), (423, 646), (440, 624), (458, 612), (420, 608), (398, 598),
    (399, 574), (418, 546), (426, 528), (452, 518), (476, 510), (486, 490),
]
FAR_RAIL = [(380, 566), (470, 555), (550, 545), (600, 539)]  # the far rail's top edge where he stands
DECK_STRIP = [(363, 540), (396, 536), (396, 700), (363, 700)]  # clean deck and rail between the mast and him, tiled over where he stood
PLANKS = (1.0, -0.12)  # the direction the deck planks and the far rail run (forward along the ship)
EYE = ((205, 739), (72, 34), -6)  # centre, half axes, rotation of the painted eye on the bow
M3_SHIP = os.path.join("art-src", "m3", "sprites", "farshore-side.png")
M3_SAIL = [(357, 361), (813, 404), (830, 687), (424, 683)]  # the sail's corners on the M3 painting (TL, TR, BR, BL)
SAIL_QUAD = [(241, 383), (446, 318), (470, 503), (268, 584)]  # where they go on the reference
SAIL_BOX = (239, 317, 472, 584)  # the sail layer's box, as the scene draws it
# The five painted oars: (port, blade tip, shaft width).
OARS = [((353, 706), (424, 836), 15), ((424, 691), (486, 796), 15), ((472, 680), (541, 776), 15), ((524, 669), (593, 757), 15), ((568, 658), (638, 738), 15)]
BLADES = [((424, 836), 24), ((486, 796), 24), ((541, 776), 24), ((593, 757), 24), ((638, 738), 24)]

# The six heads: (name, centre, half axes, rotation in degrees). Lanes by
# height: 0 and 1 strike high, 2 and 3 the middle, 4 and 5 low.
HEADS = [
    ("scylla-0", (1214, 130), (48, 66), -8, (1212, 168)),
    ("scylla-1", (1448, 172), (46, 70), 6, (1451, 214)),
    ("scylla-2", (1127, 250), (58, 64), -12, (1103, 283)),
    ("scylla-3", (1270, 338), (74, 102), -6, (1248, 398)),
    ("scylla-4", (1328, 447), (54, 56), -10, (1314, 478)),
    ("scylla-5", (1494, 446), (50, 66), 0, (1478, 487)),
]
ROCKS = [(1100, 941), (1100, 760), (1180, 700), (1230, 650), (1330, 600), (1460, 560), (1560, 540), (1672, 520), (1672, 941)]


def exemplar_fill(img: np.ndarray, hole: np.ndarray, source: np.ndarray, patch: int = 11, window: int = 150) -> np.ndarray:
    """Fill `hole` with patches copied from `source` pixels nearby (onion-peel exemplar inpainting).

    The fill works inward from the hole's edge, the best-known patches first; each patch is
    matched against the known pixels around it, so planking, seams and rail posts carry on
    through the hole instead of blurring as a diffusion fill would.
    """
    out = img.copy()
    todo = hole > 0
    known = (~todo) & (source > 0)
    r = patch // 2
    h, w = todo.shape
    # A patch may be copied from only where every pixel of it is known source.
    valid_src = cv2.erode(known.astype(np.uint8), np.ones((patch, patch), np.uint8)) > 0
    confidence = known.astype(np.float32)
    while todo.any():
        edge = todo & (cv2.dilate((~todo).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)
        ys, xs = np.nonzero(edge)
        if not len(ys):
            break
        # The patch on the edge with the most known pixels goes first.
        conf = cv2.boxFilter(confidence, -1, (patch, patch), normalize=True, borderType=cv2.BORDER_CONSTANT)
        k = int(np.argmax(conf[ys, xs]))
        cy, cx = int(np.clip(ys[k], r, h - r - 1)), int(np.clip(xs[k], r, w - r - 1))
        tpl = out[cy - r:cy + r + 1, cx - r:cx + r + 1]
        mask = (~todo[cy - r:cy + r + 1, cx - r:cx + r + 1]).astype(np.uint8)
        y0, y1 = max(0, cy - window), min(h, cy + window + 1)
        x0, x1 = max(0, cx - window), min(w, cx + window + 1)
        area = out[y0:y1, x0:x1]
        if mask.sum() == 0:
            mask[:] = 1
        score = cv2.matchTemplate(area.astype(np.float32), tpl.astype(np.float32), cv2.TM_SQDIFF, mask=np.dstack([mask] * 3).astype(np.float32))
        ok = valid_src[y0 + r:y0 + r + score.shape[0], x0 + r:x0 + r + score.shape[1]]
        score[~ok] = np.inf
        if not np.isfinite(score).any():
            # Nothing to copy from in reach: widen the search for this patch.
            window *= 2
            continue
        sy, sx = np.unravel_index(int(np.argmin(score)), score.shape)
        src = out[y0 + sy:y0 + sy + patch, x0 + sx:x0 + sx + patch]
        fill = todo[cy - r:cy + r + 1, cx - r:cx + r + 1]
        out[cy - r:cy + r + 1, cx - r:cx + r + 1][fill] = src[fill]
        confidence[cy - r:cy + r + 1, cx - r:cx + r + 1][fill] = conf[cy, cx]
        todo[cy - r:cy + r + 1, cx - r:cx + r + 1] = False
    return out


def tile_fill(img: np.ndarray, hole: np.ndarray, strip: np.ndarray, along, period: float, reach: int = 12):
    """Fill `hole` by tiling `strip` along a direction: each hole pixel takes the pixel `k` periods
    back along `along` (the first k that lands in the strip). Planking and rails that run along
    that direction carry straight through, posts and plank ends repeat at the period. Returns the
    filled image and the hole pixels whose sample was sea (the gaps between rail posts), which the
    caller keeps transparent."""
    out = img.copy()
    through = np.zeros(hole.shape, np.uint8)
    sea = sea_key(img)
    dx, dy = along
    n = (dx * dx + dy * dy) ** 0.5
    dx, dy = dx / n, dy / n
    h, w = hole.shape
    ys, xs = np.nonzero(hole)
    left = np.ones(len(ys), bool)
    for k in range(1, reach + 1):
        qx = np.rint(xs - k * period * dx).astype(int)
        qy = np.rint(ys - k * period * dy).astype(int)
        inside = left & (qx >= 0) & (qx < w) & (qy >= 0) & (qy < h)
        take = inside.copy()
        take[inside] = strip[qy[inside], qx[inside]] > 0
        out[ys[take], xs[take]] = img[qy[take], qx[take]]
        wet = take.copy()
        wet[take] = sea[qy[take], qx[take]]
        through[ys[wet], xs[wet]] = 255
        left &= ~take
    return out, through


def poly_mask(shape, points, value=255):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.array(points, np.int32)], value)
    return m


def sea_key(img: np.ndarray) -> np.ndarray:
    """Teal and cyan sea and its white foam: True where the pixel is sea."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[..., 0].astype(int), hsv[..., 1].astype(int), hsv[..., 2].astype(int)
    teal = (h >= 78) & (h <= 102) & (s >= 70)
    return teal


def grabcut_in(img: np.ndarray, region: np.ndarray, sure: np.ndarray | None = None, iterations: int = 8) -> np.ndarray:
    """GrabCut inside `region`; `sure` marks pixels that must stay."""
    mask = np.full(img.shape[:2], cv2.GC_BGD, np.uint8)
    mask[region > 0] = cv2.GC_PR_FGD
    if sure is not None:
        mask[(sure > 0) & (region > 0)] = cv2.GC_FGD
    bgd = np.zeros((1, 65), np.float64)
    fgd = np.zeros((1, 65), np.float64)
    cv2.setRNGSeed(7)
    cv2.grabCut(img, mask, None, bgd, fgd, iterations, cv2.GC_INIT_WITH_MASK)
    return np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)


def largest(m: np.ndarray, keep: int = 1) -> np.ndarray:
    n, labels, stats, _ = cv2.connectedComponentsWithStats(m)
    if n <= 1:
        return m
    order = 1 + np.argsort(-stats[1:, cv2.CC_STAT_AREA])
    out = np.zeros_like(m)
    for i in order[:keep]:
        out[labels == i] = 255
    return out


def soften(m: np.ndarray, r: float = 0.8) -> np.ndarray:
    return cv2.GaussianBlur(m, (0, 0), r)


def rgba(img: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    out = cv2.cvtColor(img, cv2.COLOR_BGR2BGRA)
    out[..., 3] = alpha
    return out


def trim(a: np.ndarray, pad: int = 2):
    ys, xs = np.where(a[..., 3] > 8)
    x0, x1 = max(0, xs.min() - pad), min(a.shape[1], xs.max() + 1 + pad)
    y0, y1 = max(0, ys.min() - pad), min(a.shape[0], ys.max() + 1 + pad)
    return a[y0:y1, x0:x1], (int(x0), int(y0), int(x1 - x0), int(y1 - y0))


def cut_ship(ref: np.ndarray):
    shape = ref.shape
    oar_mask = np.zeros(shape[:2], np.uint8)
    for (p, q, w) in OARS:
        cv2.line(oar_mask, p, q, 255, w)
    for (c, r) in BLADES:
        cv2.circle(oar_mask, c, r, 255, -1)
    hull = poly_mask(shape, HULL)
    body = cv2.bitwise_or(hull, poly_mask(shape, MAST))
    body = cv2.bitwise_or(body, poly_mask(shape, YARD))
    sail = poly_mask(shape, SAIL)
    pennant = poly_mask(shape, PENNANT)
    shield = np.zeros(shape[:2], np.uint8)
    cv2.ellipse(shield, SHIELD[0], SHIELD[1], 0, 0, 360, 255, -1)
    # The painted oars are filled from the hull around them where they cross it.
    clean = ref.copy()
    over_hull = cv2.bitwise_and(oar_mask, hull)
    clean = cv2.inpaint(clean, cv2.dilate(over_hull, np.ones((3, 3), np.uint8)), 5, cv2.INPAINT_TELEA)
    # The reference's hero: cut away above the far rail, filled from the deck and rail below it.
    hero = poly_mask(shape, HERO)
    sky = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(sky, [np.array(FAR_RAIL + [(FAR_RAIL[-1][0], 0), (FAR_RAIL[0][0], 0)], np.int32)], 255)
    hero_sky = cv2.bitwise_and(hero, sky)
    # The deck and far rail just aft of him, tiled forward along the planks over where he stood;
    # where the tiling lands on sea (between the rail's posts) the sea shows through.
    strip = cv2.bitwise_and(poly_mask(shape, DECK_STRIP), cv2.bitwise_not(cv2.dilate(cv2.bitwise_or(hero, oar_mask), np.ones((5, 5), np.uint8))))
    clean, through = tile_fill(clean, cv2.bitwise_and(cv2.dilate(hero, np.ones((5, 5), np.uint8)), cv2.bitwise_not(sky)), strip, PLANKS, 33)
    # The eye on the bow is filled from the planking round it.
    eye = np.zeros(shape[:2], np.uint8)
    cv2.ellipse(eye, EYE[0], EYE[1], EYE[2], 0, 360, 255, -1)
    bow = cv2.bitwise_and(hull, cv2.bitwise_not(cv2.dilate(eye, np.ones((7, 7), np.uint8))))
    # Only the red planking of the bow: not its gilded trim, nor the spray.
    b, g, r = (ref[..., i].astype(int) for i in range(3))
    bow[~((r > g * 2.0) & (r > b * 1.7) & (r > 70))] = 0
    clean = exemplar_fill(clean, eye, bow, patch=9, window=110)
    region = cv2.bitwise_and(cv2.bitwise_or(body, sail), cv2.bitwise_not(shield))
    # Nothing on the ship is teal: the sea showing over the rail goes too.
    region[sea_key(ref)] = 0
    sure = cv2.erode(cv2.bitwise_and(hull, cv2.bitwise_not(cv2.dilate(oar_mask, np.ones((9, 9), np.uint8)))), np.ones((25, 25), np.uint8))
    sure[sea_key(ref)] = 0
    fg = grabcut_in(clean, region, sure)
    fg[sea_key(ref)] = 0
    fg[(oar_mask > 0) & (hull == 0)] = 0
    fg[shield > 0] = 0
    fg = largest(fg)
    ship_alpha = fg.copy()
    ship_alpha[sail > 0] = 0
    ship_alpha[pennant > 0] = 0
    ship_alpha[(hero_sky > 0) | (through > 0)] = 0
    ship_alpha = soften(cv2.morphologyEx(ship_alpha, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)))
    sail_alpha = soften(cv2.bitwise_and(grabcut_in(ref, sail), sail))
    pennant_fg = grabcut_in(ref, cv2.bitwise_and(pennant, np.where(sea_key(ref), 0, 255).astype(np.uint8)))
    pennant_alpha = soften(largest(pennant_fg))
    return clean, ship_alpha, sail_alpha, pennant_alpha


def cut_head(ref: np.ndarray, centre, axes, angle, mouth):
    region = np.zeros(ref.shape[:2], np.uint8)
    cv2.ellipse(region, centre, axes, angle, 0, 360, 255, -1)
    sure = np.zeros_like(region)
    cv2.ellipse(sure, (centre[0] - axes[0] // 5, centre[1]), (axes[0] // 3, axes[1] // 3), angle, 0, 360, 255, -1)
    # The open mouth is dark and would be lost to the rock behind it.
    cv2.circle(sure, mouth, max(10, axes[0] // 4), 255, -1)
    fg = grabcut_in(ref, region, sure, iterations=10)
    fg = largest(cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)))
    # Fade the back of the head (toward the neck) so the drawn neck meets it softly.
    h, w = ref.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    a = np.deg2rad(angle)
    u = ((xx - centre[0]) * np.cos(a) + (yy - centre[1]) * np.sin(a)) / axes[0]
    fade = np.clip((1.0 - u) / 0.35, 0, 1)
    alpha = (soften(fg).astype(np.float32) * fade).astype(np.uint8)
    return alpha


def cut_rocks(ref: np.ndarray):
    region = poly_mask(ref.shape, ROCKS)
    keep = np.where(sea_key(ref), 0, 255).astype(np.uint8)
    fg = cv2.bitwise_and(region, keep)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    # Moss keyed out with the sea leaves pinholes in the rock: fill the small ones.
    holes = cv2.bitwise_and(cv2.bitwise_not(fg), region)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(holes)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 900:
            fg[labels == i] = 255
    return soften(fg, 1.2)


def m3_sail(root: str, shape):
    """Kael's sail from the M3 ship painting, warped onto the reference sail: (BGR image, alpha)."""
    m3 = cv2.imread(os.path.join(root, M3_SHIP), cv2.IMREAD_UNCHANGED)
    if m3 is None or m3.shape[2] != 4:
        raise FileNotFoundError(M3_SHIP)
    # Halve it first: the sail lands at about half its painted size, and a warp does not filter.
    half = cv2.resize(m3, (m3.shape[1] // 2, m3.shape[0] // 2), interpolation=cv2.INTER_AREA)
    warp = cv2.getPerspectiveTransform(np.float32(M3_SAIL) / 2, np.float32(SAIL_QUAD))
    sail = cv2.warpPerspective(half, warp, (shape[1], shape[0]), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    alpha = cv2.bitwise_and(sail[..., 3], poly_mask(shape, SAIL_QUAD))
    return sail[..., :3].copy(), alpha


def build(root: str, out: str, save, only: set[str] | None = None) -> dict:
    """Cut every layer (or just those in `only`); `save(rgba_bgra, folder, name)` writes one. Returns sprites.json entries."""
    ref = cv2.imread(os.path.join(root, "public", REFERENCE))
    if ref is None:
        return {}
    meta = {}
    clean, ship_a, _, pennant_a = cut_ship(ref)
    sail_img, sail_a = m3_sail(root, ref.shape)
    layers = [("objects", "ship-hull", clean, ship_a), ("objects", "ship-sail", sail_img, sail_a), ("objects", "ship-pennant", ref, pennant_a)]
    for name, c, ax, ang, mouth in HEADS:
        layers.append(("enemies", name, ref, cut_head(ref, c, ax, ang, mouth)))
    layers.append(("objects", "strait-rocks", ref, cut_rocks(ref)))
    notes = {
        "ship-hull": {"paintedOut": "the reference's hero and the eye on the bow (2026-12-18)"},
        "ship-sail": {"repaint": M3_SHIP.replace(os.sep, "/")},
    }
    for folder, name, img, alpha in layers:
        if only is not None and name not in only:
            continue
        if name == "ship-sail":
            # The sail keeps the reference sail's box: the scene draws it there.
            x0, y0, x1, y1 = SAIL_BOX
            sprite, box = rgba(img, alpha)[y0:y1, x0:x1], [x0, y0, x1 - x0, y1 - y0]
        else:
            sprite, box = trim(rgba(img, alpha))
        save(sprite, folder, name)
        meta[name] = {"folder": folder, "w": box[2], "h": box[3], "source": REFERENCE, "box": [box[0], box[1], box[0] + box[2], box[1] + box[3]], **notes.get(name, {})}
    return meta


if __name__ == "__main__":
    import sys
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    preview = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, ".cache", "scylla-preview")
    os.makedirs(preview, exist_ok=True)

    def save(sprite, folder, name):
        cv2.imwrite(os.path.join(preview, f"{name}.png"), sprite)

    meta = build(root, preview, save)
    for k, v in meta.items():
        print(k, v)
