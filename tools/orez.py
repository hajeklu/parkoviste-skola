"""Ořeže model na školu, parkoviště a nejbližší okolí (kruh kolem školy).

Spouštět: python3 tools/orez.py (numpy, Pillow), vždy až po prepare_base.py a site_build.py:
- assets/dem_near.bin, assets/ortho_near*.jpg, data/terrain.json: výřez z _work/geo (když podklady
  chybí, terén se nechá být);
- data/site.json: vyhodí domy, stromy, silnice a sloupy za okrajem, přesahující silnice ořízne.
Opakované spuštění nic dalšího nezmění.
"""
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GEO = os.path.join(ROOT, '_work', 'geo')
CENTER = (18, 12)       # střed výřezu v lokálních metrech
FADE = (84, 104)        # mezi těmito vzdálenostmi terén zmizí v oparu (js/terrain.js)
R_OBJ = 86              # dál už nestojí žádný dům, strom ani sloup
H0 = 336.0
NEAR = 140              # podklady v _work/geo pokrývají ±140 m


def dist(p):
    return math.hypot(p[0] - CENTER[0], p[1] - CENTER[1])


def clip(poly):
    """Sutherland–Hodgman: průnik s kruhem R_OBJ (96úhelník)."""
    n = 96
    for k in range(n):
        a = 2 * math.pi * (k + .5) / n
        nx, ny, lim = math.cos(a), math.sin(a), R_OBJ * math.cos(math.pi / n)
        out = []
        for i, p in enumerate(poly):
            q = poly[(i + 1) % len(poly)]
            dp = lim - (p[0] - CENTER[0]) * nx - (p[1] - CENTER[1]) * ny
            dq = lim - (q[0] - CENTER[0]) * nx - (q[1] - CENTER[1]) * ny
            if dp >= 0:
                out.append(p)
            if (dp >= 0) != (dq >= 0):
                t = dp / (dp - dq)
                out.append([round(u + (v - u) * t, 3) for u, v in zip(p, q)])
        poly = out
        if len(poly) < 3:
            return []
    return poly


def crop_site():
    path = os.path.join(ROOT, 'data', 'site.json')
    site = json.load(open(path))
    before = len(site['features'])
    out = []
    for f in site['features']:
        if f['kind'] == 'trees':
            f['items'] = [i for i in f['items'] if dist(i) <= R_OBJ]
            if f['items']:
                out.append(f)
            continue
        pts = f.get('polygon') or f.get('footprint') or f.get('line') or ([f['pos']] if 'pos' in f else [])
        far = max(map(dist, pts), default=0)
        if far <= R_OBJ + .01:      # ořez zaokrouhluje na mm
            out.append(f)
        elif f['kind'] == 'surface' and not f.get('holes'):
            f['polygon'] = clip(f['polygon'])
            if f['polygon']:
                out.append(f)
    site['features'] = out
    with open(path, 'w') as fh:
        fh.write(json.dumps(site, ensure_ascii=False, separators=(',', ':')))
    print('site.json:', before, '->', len(out), 'prvků,', sum(len(f['items']) for f in out if f['kind'] == 'trees'), 'stromů v porostech')


def crop_terrain():
    import numpy as np
    from PIL import Image
    dem, ort = os.path.join(GEO, 'dmr5g.tif'), os.path.join(GEO, 'ortho_4096.jpg')
    if not (os.path.exists(dem) and os.path.exists(ort)):
        print('terén beze změny: chybí _work/geo')
        return
    half = FADE[1]
    x0, x1, y0, y1 = CENTER[0] - half, CENTER[0] + half, CENTER[1] - half, CENTER[1] + half
    a = np.array(Image.open(dem), dtype=np.float32)          # 1 m, řádek 0 = sever
    a = a[NEAR - y1:NEAR - y0, x0 + NEAR:x1 + NEAR]
    (a - H0).astype('<f4').tofile(os.path.join(ROOT, 'assets', 'dem_near.bin'))
    im = Image.open(ort).convert('RGB')
    s = im.width / (2 * NEAR)
    box = [(x0 + NEAR) * s, (NEAR - y1) * s, (x1 + NEAR) * s, (NEAR - y0) * s]
    for size, name in ((3072, 'ortho_near.jpg'), (1536, 'ortho_near_low.jpg')):
        im.resize((size, size), Image.LANCZOS, box=box).save(
            os.path.join(ROOT, 'assets', name), quality=84, optimize=True, progressive=True)
    meta = {
        'area': {'center': list(CENTER), 'fade': list(FADE)},
        'near': {'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1,
                 'dem': 'assets/dem_near.bin', 'dem_w': a.shape[1], 'dem_h': a.shape[0],
                 'dem_note': 'float32 LE, row 0 = sever (y1), hodnoty = H - H0, středy pixelů',
                 'ortho': 'assets/ortho_near.jpg', 'ortho_low': 'assets/ortho_near_low.jpg'},
    }
    with open(os.path.join(ROOT, 'data', 'terrain.json'), 'w') as fh:
        json.dump(meta, fh, indent=1)
    print('terén', a.shape, 'výšky', float(a.min() - H0), float(a.max() - H0))


crop_site()
crop_terrain()
