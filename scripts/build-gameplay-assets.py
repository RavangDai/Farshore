"""Build the FARSHORE gameplay asset set from the supplied art.

Inputs (public/art/cinematic/GAMEPLAY/):
  <trial>.png          eight 1672x941 gameplay design references, also used as
                       the cinematic loading artwork for each trial
The sprite atlases (art.png, art 2.png) are no longer cut here: since the M3
art (2026-12-18) both are assembled from one painting per sprite in
art-src/m3/sprites by scripts/build-sprite-atlas.mjs, which cuts them too. The
2026-11 sheets' sailor, maze-wall, wind-bag and shield were not repainted and
keep the WebPs those sheets gave them.
Inputs (public/art/cinematic/environments/):
  the painted environment plates from the 2026-11-19 cinematic pack

Outputs (public/assets/farshore/):
  characters/ enemies/ objects/ effects/   cleaned sprites, WebP with alpha
  cinematics/                              reference paintings as WebP plates
  environments/                            gameplay backdrop plates (WebP)
  sprites.json                             size and trim box of every sprite
                                           (merged: entries this script does
                                           not build are kept)

Glow is not baked into the sprites: the renderers add it, so it can follow
the quality setting and animate.

Run: python scripts/build-gameplay-assets.py
     python scripts/build-gameplay-assets.py --only ship-hull,ship-sail
       rebuilds just the named Scylla layers (scripts/scylla_cutouts.py) and
       their sprites.json entries, leaving every other output as it is.
"""

from __future__ import annotations

import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "public", "art", "cinematic", "GAMEPLAY")
# The pack's original paintings (public/ keeps only their WebP derivatives).
ENV_SRC = os.path.join(ROOT, "docs", "Farshore-Cinematic-Assets", "environments")
OUT = os.path.join(ROOT, "public", "assets", "farshore")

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


def trim(img: np.ndarray, pad: int = 4) -> tuple[np.ndarray, list[int]]:
    ys, xs = np.nonzero(img[..., 3] > 0)
    y0, y1 = max(0, ys.min() - pad), min(img.shape[0], ys.max() + 1 + pad)
    x0, x1 = max(0, xs.min() - pad), min(img.shape[1], xs.max() + 1 + pad)
    return img[y0:y1, x0:x1], [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]


def save_webp(img: Image.Image, path: str, quality: int = 86) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "WEBP", quality=quality, method=6)


def main() -> int:
    meta_path = os.path.join(OUT, "sprites.json")
    meta: dict[str, dict] = {}
    if os.path.exists(meta_path):
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
    only = None
    if "--only" in sys.argv:
        only = set(sys.argv[sys.argv.index("--only") + 1].split(","))
    for src, trial in ({} if only else CINEMATICS).items():
        im = Image.open(os.path.join(SRC, src)).convert("RGB")
        save_webp(im, os.path.join(OUT, "cinematics", f"{trial}.webp"), quality=84)
        print(f"cinematics/{trial}.webp {im.size[0]}x{im.size[1]}")

    for src, trial in ({} if only else ENVIRONMENTS).items():
        im = Image.open(os.path.join(ENV_SRC, f"{src}.png")).convert("RGB")
        save_webp(im, os.path.join(OUT, "environments", f"{trial}.webp"), quality=84)
        # A small, soft copy paints instantly while the full plate decodes.
        small = im.resize((im.size[0] // 8, im.size[1] // 8), Image.LANCZOS)
        save_webp(small, os.path.join(OUT, "environments", f"{trial}-lq.webp"), quality=60)
        print(f"environments/{trial}.webp {im.size[0]}x{im.size[1]}")

    ref = None if only else cv2.imread(os.path.join(ROOT, "public", REFERENCE))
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

    meta.update(scylla_cutouts.build(ROOT, OUT, save_layer, only))

    with open(meta_path, "w", newline="\n") as f:
        json.dump(meta, f, indent=1)
        f.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
