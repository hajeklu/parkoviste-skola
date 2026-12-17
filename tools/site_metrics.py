"""Společné měření pro statistiky variant (tools/varA_build.py, tools/varB_build.py, tools/varC_build.py).

Všechny varianty počítají vzdálenosti parkoviště od hřišť touto funkcí se stejnou definicí:
- sportovní hřiště = parcela 235/3 (data/base.json);
- herní plochy dětí = dětské hřiště za školou (playground-sand) a pískoviště MŠ (play-sandbox) ze site.json;
- parkoviště = plochy stání a uličky dané varianty (bez sjezdu na silnici).
Vzdálenost = nejmenší vzdálenost dvou polygonů (0, když se překrývají)."""
import math
import re

# plochy parkoviště (stání a ulička, bez sjezdu na silnici) podle id prvků variant
PARK_RE = {'A': r'a-park-aisle$|a-stall-', 'B': r'b-park-(ulicka|stani)', 'C': r'c-park-(ulicka|stani)'}
COURT_PARCEL = '235/3'
PLAY_AREAS = [('playground-sand', 'dětské hřiště za školou'), ('play-sandbox', 'pískoviště MŠ')]

DEF_COURT = ('Vzdálenost od sportovního hřiště = nejmenší vzdálenost ploch stání a uličky parkoviště od hranice '
             'parcely 235/3 (sportovní hřiště).')
DEF_PLAY = ('Vzdálenost od dětského hřiště = nejmenší vzdálenost ploch stání a uličky od nejbližší herní plochy dětí: '
            'pískové plochy dětského hřiště za školou nebo pískoviště MŠ.')


def _seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def _cross(o, p, q):
    return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])


def _intersect(a, b, c, d):
    return _cross(c, d, a) * _cross(c, d, b) < 0 and _cross(a, b, c) * _cross(a, b, d) < 0


def inside(p, P):
    x, y = p[0], p[1]
    c = False
    n = len(P)
    for i in range(n):
        x1, y1 = P[i][0], P[i][1]
        x2, y2 = P[(i + 1) % n][0], P[(i + 1) % n][1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def poly_dist(P, Q):
    """Nejmenší vzdálenost dvou polygonů (0 při překryvu nebo průniku hran)."""
    if any(inside(p, Q) for p in P) or any(inside(q, P) for q in Q):
        return 0.0
    best = float('inf')
    for i in range(len(P)):
        a, b = P[i], P[(i + 1) % len(P)]
        for j in range(len(Q)):
            c, d = Q[j], Q[(j + 1) % len(Q)]
            if _intersect(a, b, c, d):
                return 0.0
            best = min(best, _seg_dist(a, c, d), _seg_dist(b, c, d), _seg_dist(c, a, b), _seg_dist(d, a, b))
    return best


def footprint(f):
    """Půdorys prvku: polygon, nebo obdélník z pos, size [šířka, hloubka] a heading (šířka napříč heading)."""
    if 'polygon' in f:
        return f['polygon']
    c = f['pos']
    w, d = (f.get('size') or [1.0, 1.0])[:2]
    h = math.radians(90 - f.get('heading', 0))
    ex = (math.cos(h), math.sin(h))
    ey = (-math.sin(h), math.cos(h))
    return [[c[0] + sx * w / 2 * ex[0] + sy * d / 2 * ey[0], c[1] + sx * w / 2 * ex[1] + sy * d / 2 * ey[1]]
            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def park_polys(features, variant):
    return [f['polygon'] for f in features if f['kind'] == 'surface' and re.match(PARK_RE[variant], f['id'])]


def park_distances(park_polys, site_features, base):
    """Vrací dict: court (m), play (m), play_name, play_all {název: m}."""
    SF = {f['id']: f for f in site_features}
    court = next(p['rings'][0] for p in base['parcels'] if p['label'] == COURT_PARCEL)
    d_court = min(poly_dist(p, court) for p in park_polys)
    play_all = {}
    for fid, name in PLAY_AREAS:
        if fid in SF:
            play_all[name] = min(poly_dist(p, footprint(SF[fid])) for p in park_polys)
    play_name = min(play_all, key=play_all.get)
    return {'court': d_court, 'play': play_all[play_name], 'play_name': play_name, 'play_all': play_all}


def fmt_m(x):
    """≈ 4,2 m pod 10 m, jinak celé metry."""
    s = f'{x:.1f}' if x < 10 else f'{x:.0f}'
    return '≈ ' + s.replace('.', ',') + ' m'


def stat_texts(d):
    """Krátké hodnoty do meta.stats (stejné pro všechny varianty)."""
    return {'Vzdálenost parkoviště od sportovního hřiště': fmt_m(d['court']) + ' (k parcele 235/3)',
            'Vzdálenost parkoviště od dětského hřiště': fmt_m(d['play']) + f" ({d['play_name']})"}


def note_texts(d):
    """Definice a obě dílčí vzdálenosti do meta.notes."""
    parts = '; '.join(f'{n} {fmt_m(v)}' for n, v in d['play_all'].items())
    return [DEF_COURT, DEF_PLAY + f' Tato varianta: {parts}.']
