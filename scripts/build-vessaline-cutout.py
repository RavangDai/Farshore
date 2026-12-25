"""Cuts Vessaline out of the Glass Conservatory's painting, to stand in the glasshouse three.js builds.

    python -E -P scripts/build-vessaline-cutout.py [preview.png]

Reads docs/Farshore-Cinematic-Assets/environments/04-circes-palace.png, writes
public/assets/farshore/characters/vessaline.webp. Her outline below is drawn by
hand on the painting; GrabCut settles the band either side of it, a guided
filter gives the hair its soft edge, and the window's pink is taken back out of
the half-covered pixels.
"""
import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs/Farshore-Cinematic-Assets/environments/04-circes-palace.png"
OUT = ROOT / "public/assets/farshore/characters/vessaline.webp"
# The working crop of the painting, and the scale the outline was traced at.
LEFT, RIGHT, TRACE = 620, 1420, 1.6

OUTLINE = [(410, 250), (405, 205), (380, 200), (380, 180), (425, 165), (435, 130), (405, 95), (415, 80), (470, 85), (530, 66), (600, 52), (690, 52), (765, 75), (812, 100), (838, 150), (853, 220), (850, 262),
           (828, 292), (812, 330), (800, 368), (776, 390), (748, 400), (742, 448), (780, 456), (814, 470), (800, 510), (792, 550), (835, 572), (885, 600), (935, 640), (972, 690), (1002, 718),
           (1036, 752), (1052, 765), (1064, 690), (1078, 565), (1072, 490), (1076, 430), (1064, 368), (1080, 318), (1094, 270), (1104, 226), (1142, 226), (1148, 290), (1140, 330), (1168, 345), (1203, 380),
           (1198, 455), (1172, 505), (1146, 555), (1148, 660), (1150, 765), (1188, 800), (1198, 850), (1184, 925), (1152, 968), (1148, 1022), (1080, 1062), (1006, 1046), (1040, 1082), (1078, 1090), (1092, 1150),
           (1107, 1242), (1066, 1248), (1066, 1334), (900, 1342), (660, 1354), (440, 1368), (346, 1376), (345, 1395), (290, 1412), (250, 1402), (192, 1446), (130, 1452), (78, 1422), (98, 1360), (175, 1318),
           (250, 1300), (278, 1190), (288, 1135), (243, 1085), (248, 1010), (276, 955), (243, 925), (238, 880), (286, 800), (330, 715), (325, 640), (368, 560), (388, 490), (450, 452), (530, 446), (560, 446),
           (556, 412), (520, 400), (478, 352), (436, 300)]
# Daylight between her arm and her skirt, and the mortar that stands before her.
GAPS = [[(503, 1040), (528, 966), (556, 1000), (562, 1036), (512, 1112), (482, 1200), (456, 1262), (456, 1152), (492, 1106)],
        [(972, 1240), (1100, 1200), (1100, 1350), (985, 1350)]]
# Loose hair and the bottle: the band is wider there.
SOFT = [((640, 215), (245, 185)), ((1125, 300), (62, 88))]


def guided(I, p, r, eps):
    """He's guided filter with a colour guide's luminance."""
    box = lambda a: cv2.boxFilter(a, cv2.CV_64F, (r, r))
    mi, mp = box(I), box(p)
    a = (box(I * p) - mi * mp) / (box(I * I) - mi * mi + eps)
    return box(a) * I + box(mp - a * mi)


def main():
    painting = cv2.imread(str(SRC))[:, LEFT:RIGHT]
    h, w = painting.shape[:2]
    pts = lambda poly: np.round(np.array(poly, np.float64) / TRACE).astype(np.int32)
    inside = np.zeros((h, w), np.uint8)
    cv2.fillPoly(inside, [pts(OUTLINE)], 255)
    for gap in GAPS:
        cv2.fillPoly(inside, [pts(gap)], 0)
    disc = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    sure, maybe = cv2.erode(inside, disc(6)), cv2.dilate(inside, disc(5))
    soft = np.zeros((h, w), np.uint8)
    for centre, axes in SOFT:
        cv2.ellipse(soft, (pts([centre])[0].tolist(), (2 * axes[0] / TRACE, 2 * axes[1] / TRACE), 0), 255, -1)
    sure = np.where(soft > 0, cv2.erode(inside, disc(17)), sure)
    maybe = np.where(soft > 0, cv2.dilate(inside, disc(9)), maybe)
    mask = np.full((h, w), cv2.GC_BGD, np.uint8)
    mask[maybe > 0] = cv2.GC_PR_BGD
    mask[inside > 0] = cv2.GC_PR_FGD
    mask[sure > 0] = cv2.GC_FGD
    cv2.grabCut(painting, mask, None, np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_MASK)
    hard = np.isin(mask, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.uint8)
    # One figure, no crumbs.
    n, labels, stats, _ = cv2.connectedComponentsWithStats(hard, connectivity=8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 160:
            hard[labels == i] = 0
    grey = cv2.cvtColor(painting, cv2.COLOR_BGR2GRAY).astype(np.float64) / 255
    fine = guided(grey, hard.astype(np.float64), 9, 4e-4)
    edge = cv2.GaussianBlur(hard.astype(np.float64), (0, 0), 0.8)
    alpha = np.where(soft > 0, fine, edge)
    alpha = np.clip((alpha - 0.12) / 0.76, 0, 1)
    alpha[maybe == 0] = 0
    alpha[sure > 0] = 1
    # Half-covered pixels take the colour of the nearest whole one.
    whole = (alpha > 0.96).astype(np.uint8)
    _, near = cv2.distanceTransformWithLabels(1 - whole, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(whole)
    order = np.zeros(near.max() + 1, np.int64)
    order[near[ys, xs]] = np.arange(len(ys))
    pull = painting[ys[order[near]], xs[order[near]]].astype(np.float64)
    pull = cv2.GaussianBlur(pull, (0, 0), 1.2)
    k = alpha[..., None]
    colour = np.where(k > 0.96, painting, painting * k + pull * (1 - k))
    bgra = np.dstack([np.clip(colour, 0, 255), alpha * 255]).astype(np.uint8)
    rows, cols = np.nonzero(alpha > 0.02)
    y0, y1, x0, x1 = max(0, rows.min() - 4), rows.max() + 1, max(0, cols.min() - 4), min(w, cols.max() + 5)
    cut = bgra[y0:y1, x0:x1]
    print(f"in the painting: x {LEFT + x0}..{LEFT + x1}, y {y0}..{y1}; {cut.shape[1]} x {cut.shape[0]}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    ok, data = cv2.imencode(".webp", cut, [cv2.IMWRITE_WEBP_QUALITY, 92])
    assert ok
    OUT.write_bytes(data.tobytes())
    if len(sys.argv) > 1:
        ground = np.zeros_like(cut[..., :3])
        ground[:, : cut.shape[1] // 2] = (60, 40, 30)
        ground[:, cut.shape[1] // 2 :] = (190, 200, 190)
        a = cut[..., 3:].astype(np.float64) / 255
        cv2.imwrite(sys.argv[1], (cut[..., :3] * a + ground * (1 - a)).astype(np.uint8))


main()
