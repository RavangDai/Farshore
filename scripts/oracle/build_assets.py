"""Builds the Oracle of Delphi's image layers into public/art/oracle.

    python scripts/oracle/build_assets.py

Needs numpy, opencv-python and Pillow. Reads the supplied artwork in public/:
  * "Pythia beneath the celestial astrolabe-3.png"  the clean temple painting
  * "FARSHORE Oracle of Delphi UI board-2.png"      the prophecy card and journal board
and the eight trial paintings in docs/Farshore-Cinematic-Assets/environments.

Writes:
  temple-back.webp    the painting with Pythia filled in behind her own edge, so she can move over it
  pythia.webp         Pythia and her tripod, cut out (GrabCut from a hand outline)
  temple-full.webp    the painting untouched, for phones and Lite devices
  fog-a/fog-b.webp    seamless fog, drifted by CSS
  grain.png           film grain
  leather.webp        the cover of the journal
  candle.webp         the lamp from the board, feathered
  cards/<trial>.webp  engraved plates for the prophecy cards (and -thumb for the journal)
"""
import os

import cv2
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PUB = os.path.join(ROOT, "public")
OUT = os.path.join(PUB, "art", "oracle")
os.makedirs(os.path.join(OUT, "cards"), exist_ok=True)
TEMPLE = os.path.join(PUB, "Pythia beneath the celestial astrolabe-3.png")
BOARD = os.path.join(PUB, "FARSHORE Oracle of Delphi UI board-2.png")
rng = np.random.default_rng(1207)


def save(img, name, **kw):
    path = os.path.join(OUT, name)
    img.save(path, **({"quality": 86, "method": 6} | kw) if name.endswith(".webp") else kw)
    print(f"{name:28s} {img.size[0]}x{img.size[1]}  {os.path.getsize(path) // 1024} KB")


# ------------------------------------------------------------------ Pythia
OUTER = [[305, 92], [335, 96], [372, 100], [392, 122], [398, 160], [393, 200], [392, 235], [418, 268], [432, 318], [438, 342], [460, 382], [466, 412], [470, 455], [492, 500], [515, 520], [560, 540], [600, 538], [640, 536], [668, 552], [640, 580], [672, 582], [690, 600], [700, 660], [722, 735], [760, 800], [800, 850], [870, 875], [940, 895], [990, 915], [1000, 941],
         [0, 941], [0, 905], [70, 905], [95, 850], [115, 800], [130, 740], [138, 690], [80, 745], [60, 735], [40, 690], [8, 625], [0, 600], [30, 590], [70, 560], [110, 500], [120, 455], [125, 420], [150, 360], [172, 310], [178, 250], [195, 200], [205, 160], [225, 130], [265, 105]]
INNER = [[290, 125], [330, 115], [370, 125], [385, 160], [380, 200], [378, 230], [390, 290], [420, 340], [440, 385], [448, 430], [470, 490], [505, 530], [560, 556], [630, 556], [655, 590], [680, 650], [705, 740], [750, 815], [820, 870], [900, 910], [900, 935], [360, 935], [330, 900], [300, 880], [250, 760], [160, 680], [90, 690], [60, 640], [120, 560], [150, 480], [160, 420], [190, 340], [200, 260], [225, 180], [255, 140]]


def ellipse(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


painting = cv2.imread(TEMPLE)
h, w = painting.shape[:2]
mask = np.full((h, w), cv2.GC_BGD, np.uint8)
outer = np.zeros((h, w), np.uint8)
cv2.fillPoly(outer, [np.array(OUTER, np.int32)], 255)
inner = np.zeros((h, w), np.uint8)
cv2.fillPoly(inner, [np.array(INNER, np.int32)], 255)
mask[cv2.dilate(outer, ellipse(25)) > 0] = cv2.GC_PR_BGD
mask[outer > 0] = cv2.GC_PR_FGD
mask[cv2.erode(inner, ellipse(15)) > 0] = cv2.GC_FGD
# The left arm of the astrolabe touches the veil; it belongs to the temple.
cv2.rectangle(mask, (150, 172), (212, 204), int(cv2.GC_BGD), -1)
cv2.grabCut(painting, mask, None, np.zeros((1, 65)), np.zeros((1, 65)), 8, cv2.GC_INIT_WITH_MASK)
figure = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
count, labels, stats, _ = cv2.connectedComponentsWithStats(figure)
figure = np.where(labels == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA])), 255, 0).astype(np.uint8)
figure = cv2.morphologyEx(figure, cv2.MORPH_CLOSE, ellipse(5))

alpha = cv2.GaussianBlur(figure, (0, 0), 1.1).astype(np.float32) / 255
alpha = np.clip((alpha - 0.18) / 0.72, 0, 1)
cut = cv2.cvtColor(painting, cv2.COLOR_BGR2RGB)
save(Image.fromarray(np.dstack([cut, (alpha * 255).astype(np.uint8)])), "pythia.webp", quality=90, alpha_quality=92)

# The temple behind her: her silhouette is filled from around it, so moving the
# cut-out a few pixels never shows a second edge.
small = cv2.resize(painting, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
hole = cv2.resize(cv2.dilate(figure, ellipse(9)), (w // 2, h // 2), interpolation=cv2.INTER_NEAREST)
filled = cv2.resize(cv2.inpaint(small, hole, 7, cv2.INPAINT_TELEA), (w, h), interpolation=cv2.INTER_CUBIC)
blend = cv2.GaussianBlur(cv2.dilate(figure, ellipse(7)), (0, 0), 2.2).astype(np.float32)[..., None] / 255
back = (filled * blend + painting * (1 - blend)).astype(np.uint8)
save(Image.fromarray(cv2.cvtColor(back, cv2.COLOR_BGR2RGB)), "temple-back.webp", quality=88)
save(Image.fromarray(cut), "temple-full.webp", quality=88)
save(Image.fromarray(cut).crop((60, 0, 780, 941)).resize((540, 706), Image.LANCZOS), "temple-card.webp", quality=82)


# ------------------------------------------------------------------ fog, grain, leather
def seamless_noise(width, height, octaves, falloff=0.55, stretch=1.0):
    """Noise that tiles in both directions: filtered in the frequency domain."""
    out = np.zeros((height, width))
    fy, fx = np.meshgrid(np.fft.fftfreq(height) * height, np.fft.fftfreq(width) * width, indexing="ij")
    radius = np.sqrt((fx * stretch) ** 2 + fy ** 2)
    for i in range(octaves):
        centre = 2.0 * 2 ** i
        band = np.exp(-((radius - centre) / (centre * 0.62)) ** 2)
        layer = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((height, width))) * band))
        out += layer / (np.abs(layer).max() + 1e-9) * falloff ** i
    out -= out.min()
    return out / out.max()


for name, seed_stretch, tint in (("fog-a.webp", 0.5, (196, 208, 228)), ("fog-b.webp", 0.36, (226, 214, 196))):
    n = seamless_noise(1024, 512, 6, 0.58, seed_stretch)
    a = np.clip((n - 0.42) / 0.5, 0, 1) ** 1.5
    # Fades to nothing at the top and bottom of the tile, so a band of fog has no hard edge.
    a *= np.sin(np.linspace(0, np.pi, 512))[:, None] ** 0.9
    rgba = np.zeros((512, 1024, 4), np.uint8)
    rgba[..., :3] = tint
    rgba[..., 3] = (a * 255).astype(np.uint8)
    save(Image.fromarray(rgba), name, quality=60, alpha_quality=70)

grain = np.clip(128 + rng.normal(0, 46, (200, 200)), 0, 255).astype(np.uint8)
save(Image.fromarray(grain, "L"), "grain.png", optimize=True)

# Leather: the grain is a tiling field of small cells, raised in the middle and creased between.
SIZE = 512
points = rng.integers(0, SIZE, (2600, 2))
seeds = np.full((SIZE * 3, SIZE * 3), 255, np.uint8)
for px, py in points:
    for ox in range(3):
        for oy in range(3):
            seeds[py + oy * SIZE, px + ox * SIZE] = 0
# Blurred over the repeated field, then cut from its middle, so the tile still wraps.
cells = cv2.GaussianBlur(np.clip(cv2.distanceTransform(seeds, cv2.DIST_L2, 5) / 8.5, 0, 1), (0, 0), 0.8)[SIZE:SIZE * 2, SIZE:SIZE * 2]
relief = -(cv2.Sobel(cells, cv2.CV_32F, 1, 0) + cv2.Sobel(cells, cv2.CV_32F, 0, 1))
value = 25 + 15 * (seamless_noise(SIZE, SIZE, 5, 0.6) - 0.5) - 15 * cells + 9 * relief + rng.normal(0, 1.4, (SIZE, SIZE))
leather = np.dstack([value * 1.12, value * 1.03, value * 1.0])
save(Image.fromarray(np.clip(leather, 0, 255).astype(np.uint8)), "leather.webp", quality=80)

board = Image.open(BOARD).convert("RGB")
lamp = np.asarray(board.crop((1500, 690, 1752, 866))).astype(np.float32)
lh, lw = lamp.shape[:2]
yy, xx = np.mgrid[0:lh, 0:lw]
feather = np.clip((xx - 10) / 110, 0, 1) ** 1.4 * np.clip((yy - 4) / 60, 0, 1)
# Everything dark and cool in the crop is the page behind the lamp; let it fall away.
warm = np.clip((lamp.max(axis=2) - 34) / 46, 0, 1)
a = np.clip(feather * np.maximum(warm, np.clip((yy - 118) / 40, 0, 1)), 0, 1)
save(Image.fromarray(np.dstack([lamp, cv2.GaussianBlur(a, (0, 0), 1.4) * 255]).astype(np.uint8)), "candle.webp", quality=88, alpha_quality=88)


# ------------------------------------------------------------------ engraved plates
NAVY, INK, BRONZE, GOLD, PALE = (np.array(c, np.float32) for c in ((9, 16, 27), (22, 24, 30), (126, 82, 36), (206, 158, 84), (250, 226, 172)))
STOPS = [(0.0, NAVY), (0.2, INK), (0.46, BRONZE), (0.74, GOLD), (1.0, PALE)]


def gradient_map(v):
    out = np.zeros(v.shape + (3,), np.float32)
    for (a0, ca), (b0, cb) in zip(STOPS, STOPS[1:]):
        t = np.clip((v - a0) / (b0 - a0), 0, 1)[..., None]
        out = np.where((v >= a0)[..., None], ca * (1 - t) + cb * t, out)
    return out


def engrave(img, size=(760, 676), contrast=1.0):
    """Turns a painting into a bronze plate: tone-mapped, outlined, and cut with line work that follows the light."""
    rgb = np.asarray(img.convert("RGB").resize(size, Image.LANCZOS)).astype(np.float32)
    lum = cv2.cvtColor(rgb.astype(np.uint8), cv2.COLOR_RGB2LAB)[..., 0]
    lum = cv2.createCLAHE(2.4, (6, 6)).apply(lum).astype(np.float32) / 255
    lum = cv2.bilateralFilter(lum, 7, 0.12, 5)
    lum = np.clip((lum - 0.1) * 1.18 * contrast, 0, 1) ** 1.12
    base = gradient_map(lum)
    H, W = lum.shape
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    soft = cv2.GaussianBlur(lum, (0, 0), 3)
    gx, gy = cv2.Sobel(soft, cv2.CV_32F, 1, 0), cv2.Sobel(soft, cv2.CV_32F, 0, 1)
    # Burin lines bend with the form, as they do on an engraved plate.
    phase = y + x * 0.34 + cv2.GaussianBlur(lum, (0, 0), 6) * 26
    lines = 0.5 + 0.5 * np.sin(phase * 2 * np.pi / 4.6)
    cut_depth = np.clip(1.15 - lum * 1.25, 0, 1)
    shade = np.where(lines < cut_depth * 0.62, 0.66, 1.0)
    cross = 0.5 + 0.5 * np.sin((y * 0.42 - x) * 2 * np.pi / 5.4)
    shade = np.where((lum < 0.3) & (cross < 0.34), shade * 0.8, shade)
    shade = cv2.GaussianBlur(shade.astype(np.float32), (0, 0), 0.6)
    # Outlines: a struck edge with a lit side.
    lap = cv2.Laplacian(cv2.GaussianBlur(lum, (0, 0), 1.4), cv2.CV_32F, ksize=3)
    relief = np.clip(-(gx * 0.7 + gy) * 0.5, -0.5, 0.5)[..., None]
    out = base * shade[..., None] * (1 + relief) - np.clip(lap, 0, 1)[..., None] * 170 + np.clip(-lap, 0, 1)[..., None] * 120
    vign = 1 - 0.42 * np.clip((((x / W - 0.5) * 1.75) ** 2 + ((y / H - 0.5) * 1.75) ** 2) - 0.35, 0, 1)
    out = out * vign[..., None] + rng.normal(0, 3.2, (H, W, 1))
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def plate(name, img, thumb_box=None):
    save(img, f"cards/{name}.webp", quality=84)
    W, H = img.size
    box = thumb_box or (int(W * 0.5 - H * 0.42), int(H * 0.08), int(W * 0.5 + H * 0.42), int(H * 0.92))
    save(img.crop(box).resize((220, 220), Image.LANCZOS), f"cards/{name}-thumb.webp", quality=82)


# The Cyclops plate is the supplied board's own engraving.
giant = np.asarray(board.crop((697, 152, 1063, 478)))[..., ::-1].copy()
corners = np.zeros(giant.shape[:2], np.uint8)
gw = giant.shape[1]
# The board's card frame overlaps the top corners of its engraving; fill them with the night behind.
for flip in (False, True):
    tri = [(0, 0), (62, 0), (34, 22), (24, 52), (0, 78)]
    cv2.fillPoly(corners, [np.array([(gw - 1 - x, y) if flip else (x, y) for x, y in tri], np.int32)], 255)
giant = cv2.inpaint(giant, corners, 9, cv2.INPAINT_TELEA)
giant = Image.fromarray(giant[..., ::-1])
plate("cyclops", giant.resize((760, 677), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.6, 70, 2)), (190, 10, 590, 410))
# The pack's original paintings (public/ keeps only their WebP derivatives).
ENV = os.path.join(ROOT, "docs", "Farshore-Cinematic-Assets", "environments")
# Each crop is the x-centre and width in the painting, chosen on the subject of the trial.
CROPS = {
    "lotus": ("01-lotus-eaters.png", 0.71, 0.56, 1.0), "aeolus": ("03-aeolus.png", 0.64, 0.5, 1.0), "circe": ("04-circes-palace.png", 0.74, 0.5, 1.12),
    "sirens": ("05-sirens-passage.png", 0.72, 0.5, 1.15), "scylla": ("06-scylla-charybdis.png", 0.68, 0.6, 1.1), "calypso": ("07-calypsos-raft.png", 0.7, 0.54, 1.0), "bow": ("08-ithaca.png", 0.6, 0.56, 1.0),
}
for name, (file, cx, cw, contrast) in CROPS.items():
    src = Image.open(os.path.join(ENV, file)).convert("RGB")
    W, H = src.size
    chpx = min(H, int(W * cw * 676 / 760))
    cwpx = int(chpx * 760 / 676)
    x0 = int(np.clip(cx * W - cwpx / 2, 0, W - cwpx))
    y0 = int((H - chpx) * 0.4)
    plate(name, engrave(src.crop((x0, y0, x0 + cwpx, y0 + chpx)), contrast=contrast))
# A prophecy for the whole voyage belongs to no single trial: the moonlit ship for home.
plate("voyage", engrave(Image.open(os.path.join(ENV, "00-home.png")).convert("RGB").crop((760, 120, 1672, 931)), contrast=1.05))
print("done")
