"""Výřez lokálního rastru (sit/dz/ortho, 3 cm/px) v lokálních souřadnicích, volitelně prolnutí.

python3 -I tools/varA_view.py x0 y0 x1 y1 out.jpg [sit|dz|ortho|blend-sit|blend-dz] [scale]
"""
import json, sys, os
import numpy as np
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = json.load(open(os.path.join(ROOT, '_work/local_raster.json')))
_c = {}


def load(n):
    if n not in _c:
        _c[n] = Image.open(os.path.join(ROOT, '_work/%s_local.png' % n)).convert('RGB')
    return _c[n]


def box(x0, y0, x1, y1):
    res = R['res_m_per_px']
    return (int(round((x0 - R['x0']) / res)), int(round((R['y1'] - y1) / res)),
            int(round((x1 - R['x0']) / res)), int(round((R['y1'] - y0) / res)))


def view(x0, y0, x1, y1, mode='sit', scale=1.0, grid=1.0):
    b = box(x0, y0, x1, y1)
    if mode.startswith('blend'):
        im = Image.blend(load('ortho').crop(b), load(mode.split('-')[1]).crop(b), 0.5)
    else:
        im = load(mode).crop(b)
    if scale != 1.0:
        im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    k = scale / R['res_m_per_px']
    d = ImageDraw.Draw(im, 'RGBA')
    if grid:
        import math
        gx = math.ceil(x0 / grid) * grid
        while gx < x1:
            X = (gx - x0) * k
            d.line([(X, 0), (X, im.height)], fill=(0, 120, 255, 110 if abs(gx - round(gx / 5) * 5) < 1e-6 else 40))
            if abs(gx - round(gx / 5) * 5) < 1e-6:
                d.text((X + 2, 2), '%g' % gx, fill=(0, 0, 255, 255))
            gx += grid
        gy = math.ceil(y0 / grid) * grid
        while gy < y1:
            Y = (y1 - gy) * k
            d.line([(0, Y), (im.width, Y)], fill=(0, 120, 255, 110 if abs(gy - round(gy / 5) * 5) < 1e-6 else 40))
            if abs(gy - round(gy / 5) * 5) < 1e-6:
                d.text((2, Y + 2), '%g' % gy, fill=(0, 0, 255, 255))
            gy += grid
    tf = lambda p: ((p[0] - x0) * k, (y1 - p[1]) * k)
    return im, d, tf


if __name__ == '__main__':
    x0, y0, x1, y1 = map(float, sys.argv[1:5])
    out = sys.argv[5]
    mode = sys.argv[6] if len(sys.argv) > 6 else 'sit'
    sc = float(sys.argv[7]) if len(sys.argv) > 7 else 1.0
    im, d, tf = view(x0, y0, x1, y1, mode, sc)
    im.save(out, quality=90)
