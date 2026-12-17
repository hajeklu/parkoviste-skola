"""Zvětšený výřez výkresu s pixelovou mřížkou (pro odečítání souřadnic).

python3 -I tools/varA_zoom.py sit|dz u0 v0 u1 v1 k out.png
Mřížka po 10 px (slabá) a po 50 px (výrazná, s popisem U/V výkresu 300 dpi).
"""
import sys
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from varA_util import img

name, u0, v0, u1, v1, k, out = sys.argv[1], *map(int, sys.argv[2:7]), sys.argv[7]
a = img(name)[v0:v1, u0:u1]
im = Image.fromarray(a).resize(((u1 - u0) * k, (v1 - v0) * k), Image.NEAREST)
d = ImageDraw.Draw(im, 'RGBA')
for u in range((u0 // 10 + 1) * 10, u1, 10):
    x = (u - u0) * k
    strong = u % 50 == 0
    d.line([(x, 0), (x, im.height)], fill=(0, 160, 255, 150 if strong else 50), width=1)
    if strong:
        d.text((x + 2, 2), str(u), fill=(0, 0, 255, 255))
for v in range((v0 // 10 + 1) * 10, v1, 10):
    y = (v - v0) * k
    strong = v % 50 == 0
    d.line([(0, y), (im.width, y)], fill=(0, 160, 255, 150 if strong else 50), width=1)
    if strong:
        d.text((2, y + 2), str(v), fill=(0, 0, 255, 255))
im.save(out)
