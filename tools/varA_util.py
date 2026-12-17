"""Pomocné funkce pro digitalizaci varianty A (výkres C.1/C.2 studie, 300 dpi).

Výkresový rámec: pixel (U, V) v _work/pdf/sit_300.png (shodný s dz_300.png).
Metrický výkresový rámec: s = podél silnice (k Dolní Řasnici), t = kolmo od silnice ke škole (nahoru ve výkresu).
"""
import json, os
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W = lambda *p: os.path.join(ROOT, *p)

A = np.array(json.load(open(W('_work/pdf/georef_sit.json')))['affine_px300_to_sjtsk'])
E0, N0 = -680750.0, -955580.0
PX = 0.0254 / 300 * 250  # m/px

_cache = {}


def img(name='sit'):
    if name not in _cache:
        _cache[name] = np.array(Image.open(W('_work/pdf/%s_300.png' % name)).convert('RGB'))
    return _cache[name]


def px2loc(U, V):
    U = np.asarray(U, float); V = np.asarray(V, float)
    E = A[0, 0] * U + A[0, 1] * V + A[0, 2]
    N = A[1, 0] * U + A[1, 1] * V + A[1, 2]
    return E - E0, N - N0


def loc2px(x, y):
    M = A[:, :2]
    inv = np.linalg.inv(M)
    e = np.asarray(x, float) + E0 - A[0, 2]
    n = np.asarray(y, float) + N0 - A[1, 2]
    return inv[0, 0] * e + inv[0, 1] * n, inv[1, 0] * e + inv[1, 1] * n


# metrický výkresový rámec: s = U*PX, t = -V*PX (osa t nahoru)
def st2px(s, t):
    return np.asarray(s, float) / PX, -np.asarray(t, float) / PX


def px2st(U, V):
    return np.asarray(U, float) * PX, -np.asarray(V, float) * PX


def st2loc(s, t):
    U, V = st2px(s, t)
    return px2loc(U, V)


def red_mask(a):
    a = a.astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    return (r > 190) & (g < 90) & (b < 90)
