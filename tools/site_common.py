"""Společné pomůcky pro skripty site_*.py: rastry (DMR, DMP, nDSM, ortofoto, výkres) v lokálních
souřadnicích a převody bod ↔ pixel. Lokální x = E - E0 (východ), y = N - N0 (sever)."""
import json, os
import numpy as np
import cv2
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, '_work')
SITE = os.path.join(WORK, 'site')
E0, N0, H0 = -680750.0, -955580.0, 336.0


class Raster:
    """Mřížka s levým horním rohem (x0, y1) a krokem res; řádek 0 = sever."""

    def __init__(self, a, x0, y1, res):
        self.a, self.x0, self.y1, self.res = a, x0, y1, res
        self.h, self.w = a.shape[:2]

    def colrow(self, x, y):   # spojité souřadnice pixelu (střed pixelu 0 = 0.0)
        return (np.asarray(x) - self.x0) / self.res - 0.5, (self.y1 - np.asarray(y)) / self.res - 0.5

    def xy(self, c, r):
        return self.x0 + (np.asarray(c) + 0.5) * self.res, self.y1 - (np.asarray(r) + 0.5) * self.res

    def sample(self, x, y):   # bilineárně
        c, r = self.colrow(x, y)
        c = np.clip(c, 0, self.w - 1.001); r = np.clip(r, 0, self.h - 1.001)
        c0 = np.floor(c).astype(int); r0 = np.floor(r).astype(int)
        fc = c - c0; fr = r - r0
        a = self.a
        return (a[r0, c0] * (1 - fc) * (1 - fr) + a[r0, c0 + 1] * fc * (1 - fr)
                + a[r0 + 1, c0] * (1 - fc) * fr + a[r0 + 1, c0 + 1] * fc * fr)

    def grid_xy(self):
        c, r = np.meshgrid(np.arange(self.w), np.arange(self.h))
        return self.xy(c, r)


def tif(path):
    return np.array(Image.open(path), dtype=np.float32)


def near_rasters():
    """DMR (1 m) převzorkovaný na 0,5 m, DMP (0,5 m) a nDSM = DMP - DMR, vše -140…140."""
    dmr = Raster(tif(os.path.join(WORK, 'geo', 'dmr5g.tif')) - H0, -140.0, 140.0, 1.0)
    dmp = Raster(tif(os.path.join(WORK, 'geo', 'dmp1g.tif')) - H0, -140.0, 140.0, 0.5)
    gx, gy = dmp.grid_xy()
    dmr05 = Raster(dmr.sample(gx, gy).astype(np.float32), -140.0, 140.0, 0.5)
    ndsm = Raster((dmp.a - dmr05.a).astype(np.float32), -140.0, 140.0, 0.5)
    return dmr, dmr05, dmp, ndsm


def ortho_near():
    """Ortofoto 4096 px přes near bbox (-140…140), BGR."""
    a = cv2.imread(os.path.join(WORK, 'geo', 'ortho_4096.jpg'))
    return Raster(a, -140.0, 140.0, 280.0 / 4096)


def local_raster(name):
    """_work/<name>_local.png (ortho / sit / dz) 3 cm/px, x -80…75, y -70…50."""
    L = json.load(open(os.path.join(WORK, 'local_raster.json')))
    a = cv2.imread(os.path.join(WORK, f'{name}_local.png'))
    return Raster(a, L['x0'], L['y1'], L['res_m_per_px'])


def base():
    return json.load(open(os.path.join(ROOT, 'data', 'base.json')))


def poly_mask(raster, poly, value=1, dtype=np.uint8, shrink=0.0):
    m = np.zeros((raster.h, raster.w), dtype)
    c, r = raster.colrow(np.array([p[0] for p in poly]), np.array([p[1] for p in poly]))
    pts = np.stack([c + 0.5, r + 0.5], 1)
    cv2.fillPoly(m, [np.round(pts * 8).astype(np.int32)], value, shift=3)
    if shrink:
        k = max(1, int(round(abs(shrink) / raster.res)))
        ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))
        m = cv2.erode(m, ker) if shrink > 0 else cv2.dilate(m, ker)
    return m


def poly_area(p):
    p = np.asarray(p, float)
    return 0.5 * abs(np.dot(p[:, 0], np.roll(p[:, 1], -1)) - np.dot(p[:, 1], np.roll(p[:, 0], -1)))


def point_in_poly(x, y, poly):
    p = np.asarray(poly, float)
    inside = np.zeros(np.shape(x), bool)
    j = len(p) - 1
    for i in range(len(p)):
        xi, yi = p[i]; xj, yj = p[j]
        cond = ((yi > y) != (yj > y)) & (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi)
        inside ^= cond
        j = i
    return inside


def rect_from(p0, p1, width):
    """Obdélník podél úsečky p0→p1 o šířce width doleva (CCW)."""
    p0 = np.array(p0, float); p1 = np.array(p1, float)
    d = p1 - p0; d /= np.linalg.norm(d); n = np.array([-d[1], d[0]])
    return [list(p0), list(p1), list(p1 + n * width), list(p0 + n * width)]


def r2(v, nd=2):
    if isinstance(v, (list, tuple, np.ndarray)):
        return [r2(t, nd) for t in v]
    return round(float(v), nd)
