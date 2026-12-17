"""Zóny varianty A z výkresu C.2 (DZ): rozhledová pole (zelené výplně) a vlečné křivky (fialové).

Výstup: _work/varA/zones_px.json  {"sight": [[[U,V],...],...], "swept": [...]}
Souřadnice v pixelech výkresu 300 dpi (stejný rámec jako sit_300.png).
"""
import json, os, sys
import numpy as np
import cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from varA_util import img, W

d = img('dz').astype(np.int16)
s = img('sit').astype(np.int16)
r, g, b = d[..., 0], d[..., 1], d[..., 2]
H, Wd = r.shape
frame = np.zeros((H, Wd), bool)
frame[1000:3020, 80:4885] = True          # kreslicí plocha výkresu (bez rohového razítka a legendy)
frame[2900:, :] = False                   # kóty rozhledů pod silnicí

# zelené průsvitné výplně rozhledů (nad silnicí i nad bílým podkladem)
green = (g > r + 12) & (g > b + 8)
dzgrass = (np.abs(r - 210) < 18) & (g > 238) & (np.abs(b - 173) < 22)      # městská zeleň z legendy
sitgreen_fill = (np.abs(s[..., 0] - 210) < 18) & (s[..., 1] > 238) & (np.abs(s[..., 2] - 173) < 22)
tri_green = (np.abs(s[..., 0] - 174) < 14) & (np.abs(s[..., 1] - 228) < 14) & (np.abs(s[..., 2] - 88) < 18)
treeg = (g > 90) & (r < 90) & (b < 90) & (g - r > 50)
mg = green & ~dzgrass & ~sitgreen_fill & ~tri_green & ~treeg & frame
mg = mg.astype(np.uint8)
mg = cv2.morphologyEx(mg, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
mg = cv2.morphologyEx(mg, cv2.MORPH_CLOSE, np.ones((31, 31), np.uint8))
mg = cv2.morphologyEx(mg, cv2.MORPH_CLOSE, np.ones((3, 241), np.uint8))   # přes zebru přechodu

# fialové vlečné křivky (magenta / růžová výplň)
mag = ((r - g > 35) & (b - g > 5) & (r > 120) & (np.abs(r - b) < 80)) & frame
mag[1560:1680, 1360:1620] = False         # symbol zaparkovaného auta ve stání 4 (není vlečná křivka)
mag[2085:2140, 1400:1650] = False         # fialové ohraničení varovného pásu
mag = mag.astype(np.uint8)
mag = cv2.morphologyEx(mag, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
mag = cv2.morphologyEx(mag, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))


def polys(mask, min_area, eps):
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    out = []
    for c in cnts:
        if cv2.contourArea(c) < min_area:
            continue
        a = cv2.approxPolyDP(c, eps, True)[:, 0, :]
        out.append(a.astype(float).tolist())
    return out


res = {'sight': polys(mg, 40000, 4.0), 'swept': polys(mag, 15000, 3.0)}
json.dump(res, open(W('_work/varA/zones_px.json'), 'w'))
vis = np.full((H, Wd, 3), 255, np.uint8)
vis[mg > 0] = (60, 200, 120)
vis[mag > 0] = (220, 60, 220)
for k, col in (('sight', (0, 90, 0)), ('swept', (120, 0, 120))):
    for p in res[k]:
        cv2.polylines(vis, [np.array(p, np.int32)], True, col, 3)
cv2.imwrite(W('_work/varA/zones_mask.jpg'), cv2.resize(vis[900:3100, 0:4950], (1650, 733))[:, :, ::-1])
print({k: [len(p) for p in v] for k, v in res.items()})
