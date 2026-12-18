"""Build the FARSHORE gameplay asset set from the supplied art.

Inputs (public/art/cinematic/GAMEPLAY/):
  art 2.png            atlas B, a 4x3 transparent sprite atlas (12 sprites)
  <trial>.png          eight 1672x941 gameplay design references, also used as
                       the cinematic loading artwork for each trial
Atlas A (art.png) is no longer cut here: since the M3 art (2026-12-18) it is
assembled from one painting per sprite in art-src/m3/sprites by
scripts/build-sprite-atlas.mjs, which cuts it too. Atlas B moves there when its
M3 paintings arrive. The 2026-11 atlas A's sailor, maze-wall and wind-bag were
not repainted and keep the WebPs that sheet gave them.
Inputs (public/art/cinematic/environments/):
  the painted environment plates from the 2026-11-19 cinematic pack

Outputs (public/assets/farshore/):
  characters/ enemies/ objects/ effects/   cleaned sprites, WebP with alpha
  cinematics/                              reference paintings as WebP plates
  environments/                            gameplay backdrop plates (WebP)
  sprites.json                             size and trim box of every sprite
                                           (merged: entries this script does
                                           not build are kept)

The 2026-11 atlases were matted badly: the sprite bodies sit at alpha 250-253 inside a
haze of alpha 1-200 pixels whose colours are pure red, yellow, cyan and
magenta. Each sprite is cut at the gutters between cells, then
  1. its body is the alpha >= 200 region, minus specks under 0.4% of the cell;
  2. only pixels within a few pixels of the body keep any alpha (the
     anti-aliased edge); the rest of the haze is cleared;
  3. every edge pixel takes the colour of the nearest body pixel, so the
     edge carries the sprite's own colour instead of the matting's red;
  4. the body is made fully opaque.
Glow is not baked into the sprites: the renderers add it, so it can follow
the quality setting and animate.

Run: python scripts/build-gameplay-assets.py
"""

from __future__ import annotations

import json
import os
import sys

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "public", "art", "cinematic", "GAMEPLAY")
# The pack's original paintings (public/ keeps only their WebP derivatives).
ENV_SRC = os.path.join(ROOT, "docs", "Farshore-Cinematic-Assets", "environments")
OUT = os.path.join(ROOT, "public", "assets", "farshore")

# Row-major cell order in each atlas, and the folder each sprite belongs in.
ATLASES = {
    "art 2.png": [
        ("objects", "cauldron"), ("objects", "potion"), ("objects", "lyre"), ("characters", "siren"),
        ("enemies", "scylla-head"), ("objects", "shield"), ("effects", "whirlpool"), ("objects", "driftwood"),
        ("objects", "raft"), ("effects", "lightning"), ("objects", "bow"), ("objects", "axe-target"),
    ],
}

# Gutters measured from the alpha >= 200 occupancy of each atlas (column and
# row runs with no body pixels). Cells are cut at the middle of each gutter.
GUTTERS = {
    "art 2.png": {"x": [0, 400, 690, 1083, 1448], "y": [0, 355, 707, 1086]},
}

# Sprites whose body is mostly translucent (water spray, light) keep a wider
# edge band so they do not lose their soft outline.
SOFT = {"whirlpool": 6, "lightning": 5}

CINEMATICS = {
    "lotus.png": "lotus",
    "cave.png": "cyclops",
    "aeolus.png": "aeolus",
    "circe.png": "circe",
    "sirens.png": "sirens",
    "s and c.png": "scylla",
    "raft.png": "calypso",
    "ithaka.png": "bow",
}

ENVIRONMENTS = {
    "01-lotus-eaters": "lotus",
    "02-cyclops-cave": "cyclops",
    "03-aeolus": "aeolus",
    "04-circes-palace": "circe",
    "05-sirens-passage": "sirens",
    "06-scylla-charybdis": "scylla",
    "07-calypsos-raft": "calypso",
    "08-ithaca": "bow",
}


# The Lotus-Eaters' illustrated cast and props, cut from the supplied target
# reference (public/e6a230f9-31d4-4649-9d7f-e02557ea7030.png, 1672x941) with
# OpenCV GrabCut: (folder, name, crop box x0 y0 x1 y1, GrabCut rect inside the
# crop, whether to key out navy sea showing between leaves or rigging).
REFERENCE = "e6a230f9-31d4-4649-9d7f-e02557ea7030.png"
REFERENCE_CUTOUTS = [
    ("enemies", "lotus-warden", (905, 290, 1080, 450), (12, 8, 150, 150), False),
    ("characters", "odysseus-lotus", (335, 455, 470, 600), (8, 6, 125, 135), False),
    ("characters", "sailor-bound-a", (675, 180, 760, 292), (6, 6, 78, 104), False),
    ("characters", "sailor-bound-b", (990, 640, 1085, 755), (6, 6, 88, 108), False),
    ("objects", "olive-tree", (95, 80, 320, 300), (8, 4, 215, 205), True),
    ("objects", "rowboat", (1505, 325, 1672, 520), (8, 6, 158, 186), True),
    ("objects", "laurel", (752, 232, 815, 292), (4, 4, 58, 54), False),
    ("objects", "lotus-bloom", (1380, 185, 1470, 250), (4, 4, 84, 58), False),
    ("objects", "torch-stand", (360, 50, 410, 165), (4, 2, 44, 112), False),
]


def grabcut(src: np.ndarray, box, rect, key_sea: bool) -> np.ndarray:
    """Cut one figure out of the reference: GrabCut, optional sea key, the
    largest connected piece only, a one-pixel soft edge."""
    x0, y0, x1, y1 = box
    crop = src[y0:y1, x0:x1].copy()
    mask = np.zeros(crop.shape[:2], np.uint8)
    bgd = np.zeros((1, 65), np.float64)
    fgd = np.zeros((1, 65), np.float64)
    cv2.setRNGSeed(7)
    cv2.grabCut(crop, mask, rect, bgd, fgd, 10, cv2.GC_INIT_WITH_RECT)
    m = np.where((mask == 1) | (mask == 3), 255, 0).astype(np.uint8)
    if key_sea:
        b, g, r = crop[..., 0].astype(int), crop[..., 1].astype(int), crop[..., 2].astype(int)
        m[(b > r + 20) & (b >= g) & (b + g + r < 330)] = 0
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(m)
    if n > 1:
        big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        m = np.where(labels == big, 255, 0).astype(np.uint8)
    m = cv2.GaussianBlur(m, (3, 3), 0)
    rgba = cv2.cvtColor(crop, cv2.COLOR_BGR2RGBA)
    rgba[..., 3] = m
    return rgba


def clean(cell: np.ndarray, name: str) -> np.ndarray:
    """Remove the matting haze around one sprite and decontaminate its edge."""
    rgba = cell.astype(np.float32)
    alpha = rgba[..., 3]
    body = alpha >= 200

    # Drop specks: haze occasionally crosses 200.
    labels, count = ndimage.label(body)
    if count:
        sizes = ndimage.sum(body, labels, index=np.arange(1, count + 1))
        keep = np.zeros(count + 1, dtype=bool)
        keep[1:] = sizes >= max(60, body.size * 0.004)
        body = keep[labels]
    # Fill pinholes so interior pixels are never treated as edge, but leave
    # real openings (between the lyre's arms, the bow and its string, the
    # target's stand) clear: those hold only haze in the source.
    holes = ndimage.binary_fill_holes(body) & ~body
    hole_labels, hole_count = ndimage.label(holes)
    if hole_count:
        idx = np.arange(1, hole_count + 1)
        sizes = ndimage.sum(holes, hole_labels, index=idx)
        mean_alpha = ndimage.mean(alpha, hole_labels, index=idx)
        fill = np.zeros(hole_count + 1, dtype=bool)
        fill[1:] = (sizes < 120) | (mean_alpha >= 160)
        body = body | fill[hole_labels]

    band = SOFT.get(name, 2.5)
    distance, (iy, ix) = ndimage.distance_transform_edt(~body, return_indices=True)
    edge = (~body) & (distance <= band) & (alpha >= 8)

    out = np.zeros_like(rgba)
    # Body: its own colour, fully opaque.
    out[body, :3] = rgba[body, :3]
    out[body, 3] = 255
    # Edge: the nearest body colour, alpha fading with distance and capped by
    # the original coverage.
    nearest = rgba[iy[edge], ix[edge], :3]
    out[edge, :3] = nearest
    fade = np.clip(1 - (distance[edge] - 0.5) / band, 0, 1)
    out[edge, 3] = np.minimum(alpha[edge], 255) * fade
    return out.clip(0, 255).astype(np.uint8)


def trim(img: np.ndarray, pad: int = 4) -> tuple[np.ndarray, list[int]]:
    ys, xs = np.nonzero(img[..., 3] > 0)
    y0, y1 = max(0, ys.min() - pad), min(img.shape[0], ys.max() + 1 + pad)
    x0, x1 = max(0, xs.min() - pad), min(img.shape[1], xs.max() + 1 + pad)
    return img[y0:y1, x0:x1], [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]


def remove_lyre_strings(img: np.ndarray) -> np.ndarray:
    """The lyre is played with four strings drawn by the game, so the painted
    strings are taken out: thin vertical runs between the arms are cleared
    while the arms, the yoke and the soundbox, all much wider, remain."""
    h, w = img.shape[:2]
    alpha = img[..., 3] > 0
    # A horizontal opening removes features narrower than the kernel.
    wide = ndimage.binary_opening(alpha, structure=np.ones((1, 15)))
    wide = ndimage.binary_dilation(wide, structure=np.ones((3, 3)))
    region = np.zeros_like(alpha)
    # Only between the arms and between the yoke and the soundbox.
    region[int(h * 0.2):int(h * 0.76), int(w * 0.24):int(w * 0.76)] = True
    strings = alpha & ~wide & region
    out = img.copy()
    out[strings, 3] = 0
    return out


def save_webp(img: Image.Image, path: str, quality: int = 86) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "WEBP", quality=quality, method=6)


def main() -> int:
    meta_path = os.path.join(OUT, "sprites.json")
    meta: dict[str, dict] = {}
    if os.path.exists(meta_path):
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
    for atlas, cells in ATLASES.items():
        sheet = np.array(Image.open(os.path.join(SRC, atlas)).convert("RGBA"))
        g = GUTTERS[atlas]
        for i, (folder, name) in enumerate(cells):
            col, row = i % 4, i // 4
            x0, x1 = g["x"][col], g["x"][col + 1]
            y0, y1 = g["y"][row], g["y"][row + 1]
            cell = sheet[y0:y1, x0:x1]
            sprite = clean(cell, name)
            if name == "lyre":
                sprite = remove_lyre_strings(sprite)
            sprite, box = trim(sprite)
            path = os.path.join(OUT, folder, f"{name}.webp")
            save_webp(Image.fromarray(sprite, "RGBA"), path, quality=88)
            meta[name] = {"folder": folder, "w": box[2], "h": box[3], "atlas": atlas, "cell": [x0, y0, x1 - x0, y1 - y0]}
            print(f"{folder}/{name}.webp {box[2]}x{box[3]}")

    for src, trial in CINEMATICS.items():
        im = Image.open(os.path.join(SRC, src)).convert("RGB")
        save_webp(im, os.path.join(OUT, "cinematics", f"{trial}.webp"), quality=84)
        print(f"cinematics/{trial}.webp {im.size[0]}x{im.size[1]}")

    for src, trial in ENVIRONMENTS.items():
        im = Image.open(os.path.join(ENV_SRC, f"{src}.png")).convert("RGB")
        save_webp(im, os.path.join(OUT, "environments", f"{trial}.webp"), quality=84)
        # A small, soft copy paints instantly while the full plate decodes.
        small = im.resize((im.size[0] // 8, im.size[1] // 8), Image.LANCZOS)
        save_webp(small, os.path.join(OUT, "environments", f"{trial}-lq.webp"), quality=60)
        print(f"environments/{trial}.webp {im.size[0]}x{im.size[1]}")

    ref = cv2.imread(os.path.join(ROOT, "public", REFERENCE))
    if ref is not None:
        for folder, name, box, rect, key_sea in REFERENCE_CUTOUTS:
            sprite, trimbox = trim(grabcut(ref, box, rect, key_sea), pad=2)
            save_webp(Image.fromarray(sprite, "RGBA"), os.path.join(OUT, folder, f"{name}.webp"), quality=92)
            meta[name] = {"folder": folder, "w": trimbox[2], "h": trimbox[3], "source": REFERENCE, "box": list(box)}
            print(f"{folder}/{name}.webp {trimbox[2]}x{trimbox[3]} (cut from the reference)")

    # Scylla & Charybdis: layers cut from the encounter's own target reference.
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import scylla_cutouts

    def save_layer(sprite, folder, name):
        save_webp(Image.fromarray(cv2.cvtColor(sprite, cv2.COLOR_BGRA2RGBA), "RGBA"), os.path.join(OUT, folder, f"{name}.webp"), quality=92)
        print(f"{folder}/{name}.webp {sprite.shape[1]}x{sprite.shape[0]} (cut from the Scylla reference)")

    meta.update(scylla_cutouts.build(ROOT, OUT, save_layer))

    with open(meta_path, "w", newline="\n") as f:
        json.dump(meta, f, indent=1)
        f.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
