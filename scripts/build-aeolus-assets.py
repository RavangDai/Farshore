"""Build the Island of Aeolus sprite set from the supplied sheets.

Inputs (docs/):
  Painterly Aegean water texture-1.png          the sea, 1672x941
  Greek Coastline, Islet, and Harbor Sprites-3.png
      four pieces: two coastline strips (top row), an islet and a harbour
      (bottom row), matted like the older atlases: bodies at alpha 240-253
      inside a red/yellow/cyan haze of alpha 1-200
  Greek ship, golden buoy, Aeolus-4.png         ship, buoy and Aeolus on clear alpha

Outputs (public/assets/aeolus/):
  ocean.webp                          the sea, made seamless in both directions
  coastline-01.png coastline-02.png   the coast strips
  island.png harbor.png               the islet and the harbour
  ship.png buoy.png aeolus.png        the ship, the gate buoy, the god of the winds
  sprites.json                        size and land profile of every sprite
And src/lib/encounters/aeolus-shores.ts, the land profiles the engine collides
against, so the rock you see is the rock you hit.

Each sprite is cleaned the same way as scripts/build-gameplay-assets.py does
it: the body is the alpha >= 200 region minus specks, the haze is cleared, the
anti-aliased edge takes the colour of the nearest body pixel. The coast pieces
carry a band of painted sea along their foot; it is kept as translucent
shallows so it melts into the scrolling sea instead of showing a seam.

Run: python scripts/build-aeolus-assets.py
"""

from __future__ import annotations

import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")
OUT = os.path.join(ROOT, "public", "assets", "aeolus")
TS_OUT = os.path.join(ROOT, "src", "lib", "encounters", "aeolus-shores.ts")

WATER = "Painterly Aegean water texture-1.png"
COAST = "Greek Coastline, Islet, and Harbor Sprites-3.png"
CAST = "Greek ship, golden buoy, Aeolus-4.png"

# Boxes (x0, y0, x1, y1) around each piece, from the alpha >= 200 components
# of each sheet with a margin for the soft edge.
COAST_PIECES = {
    "coastline-01": (0, 10, 890, 375),
    "coastline-02": (884, 84, 1774, 372),
    "island": (78, 446, 732, 866),
    "harbor": (884, 436, 1774, 852),
}
CAST_PIECES = {
    "ship": (0, 0, 820, 712),
    "buoy": (930, 100, 1292, 672),
    "aeolus": (1392, 100, 2172, 652),
}
# Profiles are sampled at this many points across each coast piece.
SAMPLES = 96


def body_mask(alpha: np.ndarray) -> np.ndarray:
    body = alpha >= 200
    labels, count = ndimage.label(body)
    if count:
        sizes = ndimage.sum(body, labels, index=np.arange(1, count + 1))
        keep = np.zeros(count + 1, dtype=bool)
        keep[1:] = sizes >= max(60, body.size * 0.004)
        body = keep[labels]
    holes = ndimage.binary_fill_holes(body) & ~body
    hole_labels, hole_count = ndimage.label(holes)
    if hole_count:
        idx = np.arange(1, hole_count + 1)
        sizes = ndimage.sum(holes, hole_labels, index=idx)
        mean_alpha = ndimage.mean(alpha, hole_labels, index=idx)
        fill = np.zeros(hole_count + 1, dtype=bool)
        fill[1:] = (sizes < 120) | (mean_alpha >= 160)
        body = body | fill[hole_labels]
    return body


def clean(cell: np.ndarray, band: float = 2.5) -> tuple[np.ndarray, np.ndarray]:
    """The cleaned RGBA and its body mask."""
    rgba = cell.astype(np.float32)
    alpha = rgba[..., 3]
    body = body_mask(alpha)
    distance, (iy, ix) = ndimage.distance_transform_edt(~body, return_indices=True)
    edge = (~body) & (distance <= band) & (alpha >= 8)
    out = np.zeros_like(rgba)
    out[body, :3] = rgba[body, :3]
    out[body, 3] = 255
    out[edge, :3] = rgba[iy[edge], ix[edge], :3]
    fade = np.clip(1 - (distance[edge] - 0.5) / band, 0, 1)
    out[edge, 3] = np.minimum(alpha[edge], 255) * fade
    return out, body


def shallows(out: np.ndarray, body: np.ndarray) -> np.ndarray:
    """The painted sea along a coast piece's foot, as translucent shallows.

    Sea pixels are teal (blue and green well above red). Only sea touching
    the piece's outline counts: a blue door in the harbour stays a door.
    Foam (bright, low saturation) keeps more of its alpha than the water."""
    r, g, b = out[..., 0], out[..., 1], out[..., 2]
    sea = body & (b > r + 25) & (g > r + 12)
    outside = ndimage.binary_dilation(~body, iterations=3)
    labels, count = ndimage.label(sea)
    if count:
        touching = np.unique(labels[outside & sea])
        sea = np.isin(labels, touching[touching > 0])
    land = body & ~sea
    # Distance into the sea from the land: 0 at the rock, growing outward.
    reach = ndimage.distance_transform_edt(~land)
    brightness = (r + g + b) / 3
    foam = np.clip((brightness - 150) / 70, 0, 1)
    water_alpha = np.clip(0.62 - reach / 60, 0.0, 0.62)
    a = np.where(sea, 255 * np.maximum(water_alpha, foam * np.clip(0.85 - reach / 45, 0, 0.85)), out[..., 3])
    res = out.copy()
    res[..., 3] = a
    return res, land


def trim(img: np.ndarray, pad: int = 2) -> tuple[np.ndarray, tuple[int, int]]:
    ys, xs = np.nonzero(img[..., 3] > 2)
    y0, y1 = max(0, ys.min() - pad), min(img.shape[0], ys.max() + 1 + pad)
    x0, x1 = max(0, xs.min() - pad), min(img.shape[1], xs.max() + 1 + pad)
    return img[y0:y1, x0:x1], (x0, y0)


def running_median(values: np.ndarray, window: int) -> np.ndarray:
    out = values.copy()
    half = window // 2
    for i in range(len(values)):
        seg = values[max(0, i - half): i + half + 1]
        seg = seg[seg >= 0]
        out[i] = np.median(seg) if len(seg) else -1
    return out


def profiles(land: np.ndarray) -> dict[str, list[float]]:
    """Per column, the land's lowest pixel (where a far shore meets the
    channel) and its highest pixel without trees, columns or cypresses (where
    a near shore's rock rises from it). Trunks, columns and cypresses are
    narrower than the opening kernel, so they fall away, and the crowns they
    held up are no longer joined to the main mass."""
    h, w = land.shape
    ground = ndimage.binary_opening(land, structure=np.ones((1, 61)))
    labels, count = ndimage.label(ground)
    if count:
        sizes = ndimage.sum(ground, labels, index=np.arange(1, count + 1))
        ground = labels == (1 + int(np.argmax(sizes)))
    bottom = np.full(w, -1.0)
    top = np.full(w, -1.0)
    for x in range(w):
        col = np.nonzero(land[:, x])[0]
        if len(col):
            bottom[x] = col.max()
        g = np.nonzero(ground[:, x])[0]
        if len(g):
            top[x] = g.min()
    bottom = running_median(bottom, 15)
    top = running_median(top, 25)
    xs = np.linspace(0, w - 1, SAMPLES)
    sample = lambda arr: [round(float(arr[int(round(x))]), 1) for x in xs]
    return {"bottom": sample(bottom), "top": sample(top)}


def seamless(img: np.ndarray) -> np.ndarray:
    """Seamless in both directions: blend the texture with itself rolled by
    half, weighting each by how far it is from its own seams."""
    h, w = img.shape[:2]
    rolled = np.roll(np.roll(img, h // 2, axis=0), w // 2, axis=1)
    fx = 1 - np.abs(np.linspace(-1, 1, w))
    fy = 1 - np.abs(np.linspace(-1, 1, h))
    smooth = lambda t: t * t * (3 - 2 * t)
    m = np.minimum(smooth(np.clip(fx * 1.6, 0, 1))[None, :], smooth(np.clip(fy * 1.6, 0, 1))[:, None])[..., None]
    return (img * m + rolled * (1 - m)).astype(np.uint8)


def main() -> int:
    os.makedirs(OUT, exist_ok=True)
    meta: dict[str, dict] = {}

    sea = np.array(Image.open(os.path.join(DOCS, WATER)).convert("RGB")).astype(np.float32)
    tile = seamless(sea)
    Image.fromarray(tile).save(os.path.join(OUT, "ocean.webp"), "WEBP", quality=82, method=6)
    meta["ocean"] = {"w": tile.shape[1], "h": tile.shape[0], "file": "ocean.webp"}
    print(f"ocean.webp {tile.shape[1]}x{tile.shape[0]} (seamless)")

    coast = np.array(Image.open(os.path.join(DOCS, COAST)).convert("RGBA"))
    for name, (x0, y0, x1, y1) in COAST_PIECES.items():
        out, body = clean(coast[y0:y1, x0:x1])
        out, land = shallows(out, body)
        out = out.clip(0, 255).astype(np.uint8)
        out, (ox, oy) = trim(out)
        land = land[oy: oy + out.shape[0], ox: ox + out.shape[1]]
        prof = profiles(land)
        Image.fromarray(out, "RGBA").save(os.path.join(OUT, f"{name}.png"), optimize=True)
        meta[name] = {"w": out.shape[1], "h": out.shape[0], "file": f"{name}.png", **prof}
        print(f"{name}.png {out.shape[1]}x{out.shape[0]}")

    cast = np.array(Image.open(os.path.join(DOCS, CAST)).convert("RGBA"))
    for name, (x0, y0, x1, y1) in CAST_PIECES.items():
        out, _ = clean(cast[y0:y1, x0:x1], band=2.0)
        out, _ = trim(out.clip(0, 255).astype(np.uint8))
        Image.fromarray(out, "RGBA").save(os.path.join(OUT, f"{name}.png"), optimize=True)
        meta[name] = {"w": out.shape[1], "h": out.shape[0], "file": f"{name}.png"}
        print(f"{name}.png {out.shape[1]}x{out.shape[0]}")

    with open(os.path.join(OUT, "sprites.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)

    shores = {k: meta[k] for k in COAST_PIECES}
    lines = [
        "// Generated by scripts/build-aeolus-assets.py from the supplied coast sheet. Do not edit.",
        "//",
        "// Each coast piece's land outline, sampled at evenly spaced columns across",
        "// its width, in the piece's own pixels (-1 where a column holds no land):",
        "// `bottom` is the land's lowest point (where a far shore meets the channel),",
        "// `top` its highest rock without trees (where a near shore rises from it).",
        "",
        "export type ShoreId = \"coastline-01\" | \"coastline-02\" | \"island\" | \"harbor\";",
        "export type ShoreShape = { w: number; h: number; bottom: readonly number[]; top: readonly number[] };",
        "",
        "export const SHORE_SHAPES: Record<ShoreId, ShoreShape> = {",
    ]
    for k, v in shores.items():
        lines.append(f"  \"{k}\": {{ w: {v['w']}, h: {v['h']}, bottom: {json.dumps(v['bottom'])}, top: {json.dumps(v['top'])} }},")
    lines.append("};")
    lines.append("")
    lines.append("/** Sizes of the other Aeolus sprites, so the scene can lay them out before their pixels arrive. */")
    lines.append("export const AEOLUS_SPRITE_SIZES = {")
    for k in ["ship", "buoy", "aeolus", "ocean"]:
        lines.append(f"  {k}: {{ w: {meta[k]['w']}, h: {meta[k]['h']} }},")
    lines.append("} as const;")
    lines.append("")
    with open(TS_OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines))
    print(f"wrote {os.path.relpath(TS_OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
