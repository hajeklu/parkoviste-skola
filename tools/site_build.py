"""Sestaví data/site.json = současný stav místa (formát podle SPEC.md, lokální souřadnice).

python3 -I tools/site_build.py          (z kořene projektu; potřebuje _work/geo/*, _work/site/dl/* ze site_fetch.py)

Zdroje: RÚIAN (data/base.json, _work/site/dl/ruian_buildings_mid.json), DMR 5G + DMP 1G (výšky budov
a stromů), ortofoto ČÚZK (polohy, barvy střech, plochy), výkres C.1 studie (stávající oplocení, METEO,
TS, sjezd), panoramata Mapy.cz 2022 (_work/refs: barvy fasády, typ oplocení, meteostanice, značky).
Ručně odečtené prvky jsou v sekci MANUAL níže (souřadnice odečtené z ortofota v _work/site/ex_*.jpg)."""
import json, math, os, sys
import numpy as np
import cv2
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from site_common import (ROOT, WORK, SITE, E0, N0, H0, Raster, near_rasters, ortho_near, base, poly_mask,
                         poly_area, point_in_poly, r2, tif)
from site_road import road_iii_2911, snap_centerline
from site_trees import fill, ortho_on_grid, DECID, CONIF, BIRCH, SHRUB
import site_buildings as SB

OUT = os.path.join(ROOT, 'data', 'site.json')
SCHOOL_ZONE = (-60.0, 70.0, -50.0, 60.0)     # x0, x1, y0, y1: stromy jednotlivě
MODEL_R = 400.0                              # m od středu: dál model nesahá (stromy, budovy)
SPEC_STATS = ["Stání pro zaměstnance", "Stání K+R", "Vzdálenost parkoviště od sportovního hřiště",
              "Vzdálenost parkoviště od dětského hřiště", "Nové zpevněné plochy", "Kácení stromů", "Nová výsadba",
              "Přechod pro chodce", "Zásobování", "Zábor zahrady školy", "Dotčené pozemky", "Orientační cena"]

# ---------------------------------------------------------------------------------------------
# Rámec školy: osa hlavního křídla (u) a kolmice k SZ (v), počátek v J rohu půdorysu RÚIAN
S_O = np.array([7.98, 4.42])
S_D = np.array([30.08 - 7.98, 23.37 - 4.42]); S_D = S_D / np.linalg.norm(S_D)
S_N = np.array([-S_D[1], S_D[0]])


def suv(u, v):
    p = S_O + u * S_D + v * S_N
    return [round(float(p[0]), 2), round(float(p[1]), 2)]


def srect(u0, u1, v0, v1):
    return [suv(u0, v0), suv(u1, v0), suv(u1, v1), suv(u0, v1)]


# ---------------------------------------------------------------------------------------------
# MANUAL – prvky odečtené z ortofota / výkresu / panoramat
# barvy, okna a podlaží podle panoramat Mapy.cz (2022): uliční fasáda 8 os, štíty 3 osy
# historizující fasáda: vysoký sokl se sklepními okénky, bosáž, lizény, korunní římsa a pole pod okny patra
# (štuk lomeně bílý #E4DED6, pole šedobéžová #BBA892); okna 3 křídla + dělený nadsvětlík.
# Výšky builder počítá od `ground` budovy = nejnižší terén pod půdorysem (0,21); terén před uliční fasádou je
# o 0,2–0,4 m výš (u vchodu +0,40). Poměry z panoramat (výška dveří D od prahu k hornímu okraji nadsvětlíku):
# parapet přízemí 0,49 D, horní hrana oken přízemí = horní hrana dveří, okna patra 1,51–2,04 D, okap 2,5 D,
# sokl 0,27 D nad prahem; měřítko podle okapu modelu (žlab ≈ 8,9 m) → D ≈ 3,3 m. Práh 0,66 = asi 0,25 m nad
# terénem u dveří (2 nízké schody), přízemí 2,24–3,96, patro 5,66–7,38, sokl 1,5 (≈ 1,1 m nad terénem u vchodu).
SCHOOL_FACADE = {'color': '#d4ae7e', 'plinth_color': '#d9b8a6', 'plinth_h': 1.5,
                 'decor': {'color': '#E4DED6', 'panel': '#BBA892'}}
SCHOOL_WINDOWS = {'floors': 2, 'floor_h': 3.42, 'w': 1.6, 'h': 1.72, 'sill': 1.58, 'spacing': 3.6, 'frame': '#f4f3ef',
                  'mullions': 3, 'base': 0.66}
GARAGE_FACADE = {'color': '#e4a98a', 'plinth_color': '#9a8b80', 'plinth_h': 0.3}
# antracitová krytina ≈ #3E3F45 (panorama); eternit v materials.js má albedo 0,95, proto světlejší roof.color,
# aby stinná plocha valby nebyla skoro černá (osvětlená plocha vychází ≈ #626666)
SCHOOL_ROOF = '#5a5d62'

EXTRA_BUILDINGS = [   # budovy, které v RÚIAN nejsou (ortofoto + nDSM)
    dict(id='building-school-garage', name='Garáž a kůlna ZŠ',
         ring=[(-0.5, 34.9), (3.28, 38.18), (-0.39, 42.41), (-4.17, 39.13)], small=True, roof_color='#8a4a3a', facade=GARAGE_FACADE),
    dict(id='building-school-shed', name='Garáž a kůlna ZŠ – delší část',
         ring=[(3.28, 38.18), (10.75, 44.68), (7.47, 48.46), (0.0, 41.96)], small=True, roof_color='#8f5a4b', facade=GARAGE_FACADE,
         force=dict(type='gable')),
    dict(id='building-garden-hut', name='Altán / kůlna na zahradě ZŠ',
         ring=[(-11.6, 49.8), (-8.0, 51.9), (-9.1, 53.6), (-12.6, 51.5)], small=True, roof_color='#6b4a3a',
         force=dict(type='gable', eave=2.2, ridge=3.3)),
    dict(id='building-286-carport', name='Garáž / přístřešek u č. p. 286',
         ring=[(-33.96, 16.88), (-30.4, 18.5), (-24.8, 7.7), (-28.3, 6.0)], small=True, roof_color='#7f8385',
         force=dict(type='flat', eave=2.8, ridge=2.8)),
    dict(id='building-286-ext', name='Přístavba č. p. 286',
         ring=[(-39.1, 11.5), (-32.5, 12.6), (-31.5, 7.9), (-38.1, 6.7)], small=True, roof_color='#6f7376',
         force=dict(type='flat', eave=3.1, ridge=3.1)),
    dict(id='building-286-shed', name='Zahradní domek u č. p. 286',
         ring=[(-47.0, 9.5), (-43.8, 10.1), (-43.1, 6.8), (-46.3, 6.2)], small=True, roof_color='#8a6a55',
         force=dict(type='gable', eave=2.1, ridge=3.0)),
]

# DMP 1G (2009–2013) má stromy, které už na ortofotu nejsou (hřiště, trávník u silnice)
TREE_REMOVE = [
    [(4.0, -11.5), (13.5, -2.5), (11.0, 0.5), (2.5, -7.0)],                      # trávník SZ od silnice u rododendronu
    [(14.0, 47.0), (18.5, 57.5), (33.5, 47.5), (25.0, 37.5)],                    # dětské hřiště
    [(23.0, 33.0), (34.5, 33.0), (34.5, 41.5), (23.0, 41.5)],                    # trávník u domečku za školou
]
# vegetace na ortofotu, která v DMP chybí (novější): (x, y, výška, poloměr, druh)
TREE_ADD = [
    (38.8, 4.8, 9.0, 3.6, DECID),    # listnáč na louce JV od silnice
    (31.0, -0.4, 5.5, 1.8, DECID),   # mladý strom u silnice (panorama 2022)
]
SHRUB_ADD = [   # id, pos, výška, poloměr, druh
    ('shrub-rhododendron', (12.5, -2.75), 3.0, 2.2, 'rhododendron'),
    ('shrub-road-1', (22.2, 6.6), 3.4, 3.0, 'generic'),
    ('shrub-road-2', (17.8, 3.2), 2.8, 2.3, 'generic'),
    ('shrub-road-3', (14.9, 0.8), 2.2, 1.6, 'rhododendron'),
    ('shrub-verge-1', (23.3, -9.2), 3.0, 1.9, 'generic'),
]

MESH = '#3f5e3a'    # zelené poplastované pletivo
POSTS = '#c8453c'   # kulaté ocelové sloupky natřené červeně (panorama 2022)
# Plot a zídka podél přístupové cesty jsou rozdělené v bodě PATH_W_CUT (horní hrana severního nástupiště přechodu
# ve výkresu C.1 studie, tools/varA_util.loc2px: v = 2094 px), aby varianta A mohla odebrat jen jižní část.
PATH_W_CUT = (23.53, 7.84)
FENCES = [
    # id, body, typ, výška pletiva, posun nahoru (podezdívka), barva sloupků, poznámka
    ('fence-school-road-west', [(-5.2, -20.6), (25.25, 5.8)], 'mesh', 1.15, 0.4, POSTS,
     'Zelené pletivo na červených sloupcích na zídce z lomového kamene (výkres C.1, panorama 2022).'),
    ('fence-school-path-west-south', [(25.25, 5.8), (23.9, 7.4), PATH_W_CUT], 'mesh', 1.1, 0.4, POSTS,
     'Plot na nízké betonové zídce podél přístupové cesty, část u silnice.'),
    ('fence-school-path-west-north', [PATH_W_CUT, (18.5, 13.9)], 'mesh', 1.1, 0.4, POSTS,
     'Plot na nízké betonové zídce podél přístupové cesty, část u budovy.'),
    ('fence-school-path-east', [(22.4, 16.8), (29.3, 9.2)], 'mesh', 1.1, 0.4, POSTS,
     'Plot na nízké betonové zídce podél přístupové cesty.'),
    ('fence-school-road-east', [(29.3, 9.2), (38.12, 16.76)], 'concrete-base', 1.35, 0.0, POSTS,
     'Plot ZŠ podél silnice od vchodu po stávající sjezd, nízký betonový sokl.'),
    ('fence-school-ne', [(41.18, 19.34), (45.8, 23.2), (35.9, 36.3)], 'mesh', 1.4, 0.0, POSTS,
     'Oplocení zahrady MŠ na V straně (výkres C.1, sloupky podle panoramatu 2022).'),
    ('fence-school-sw', [(-29.7, 17.0), (-24.5, 11.5), (-15.8, -4.0), (-11.5, -10.5), (-5.2, -20.6)], 'mesh', 1.5, 0.0, None,
     'Oplocení zahrady ZŠ k sousedním pozemkům 235/1 a 236/3 (výkres C.1).'),
]
WALLS = [   # podezdívky plotu
    ('wall-school-road-west', [(-5.2, -20.6), (25.25, 5.8)], 0.4, 0.35, 'stone', '#6e6359'),
    ('wall-school-path-west-south', [(25.25, 5.8), (23.9, 7.4), PATH_W_CUT], 0.4, 0.3, 'concrete', '#a39a92'),
    ('wall-school-path-west-north', [PATH_W_CUT, (18.5, 13.9)], 0.4, 0.3, 'concrete', '#a39a92'),
    ('wall-school-path-east', [(22.4, 16.8), (29.3, 9.2)], 0.4, 0.3, 'concrete', '#a39a92'),
]

# místní komunikace v near bbox (osy odečtené z ortofota, šířka v m); III/2911 řeší site_road.py
LOCAL_ROADS = [
    ('road-local-north', 4.2, [(76.0, 49.0), (68.0, 58.6), (64.3, 65.7), (62.0, 75.7), (58.6, 90.0), (58.6, 105.7),
                               (57.0, 120.0), (54.0, 140.0)], 'Místní komunikace k severu'),
    ('road-local-south', 5.0, [(86.0, 50.5), (96.0, 44.0), (100.0, 36.0), (102.0, 25.0), (102.5, 10.0), (102.9, 0.0),
                               (103.6, -20.0), (105.0, -40.0), (107.0, -50.0), (110.0, -60.0), (112.0, -70.0),
                               (113.6, -80.0), (115.0, -90.0), (116.4, -100.0), (117.9, -110.0), (119.3, -120.0),
                               (122.0, -140.0)], 'Místní komunikace k jihu'),
    ('road-local-junction', None, [(69.0, 46.5), (73.6, 54.3), (80.0, 55.8), (88.0, 57.5), (96.0, 58.0), (103.0, 57.5),
                                   (103.5, 49.0), (100.0, 46.4), (97.5, 43.5), (92.0, 44.5), (84.0, 45.5), (76.0, 45.5)],
     None),
    ('road-local-drive-n', 3.5, [(99.5, 47.0), (100.5, 60.0), (101.0, 75.0), (101.0, 100.0)], None),
    ('road-local-w', 4.0, [(101.0, 9.0), (90.0, 8.5), (80.0, 6.5), (70.0, 3.5), (64.0, 0.0)], None),
    ('road-local-cul', 6.0, [(108.0, -57.5), (90.0, -58.0), (75.0, -59.0), (70.0, -62.0)], None),
    ('road-local-e', 4.0, [(117.5, -107.0), (130.0, -106.0), (140.0, -105.0)], None),
    ('road-local-nw', 4.0, [(-140.0, 97.1), (-120.0, 104.3), (-100.0, 112.1), (-80.0, 120.7), (-65.7, 126.4),
                            (-48.6, 133.6), (-31.0, 140.0)], None),
]


ALEJ_OFF = 12.0     # m od osy III/2911: pás stromořadí
# (střed x, y, poloměr výběru vrcholů, poloměr koruny): jedna koruna v ortofotu, v nDSM 3–4 vrcholy
CROWN_MERGE = [
    (-4.0, -15.6, 4.6, 5.0),     # listnáč u sjezdu k TS, který studie kácí kvůli rozhledu (tree-rozhled-west)
]


def dist_to_line(P, line):
    """Vzdálenost bodů P (n×2) od lomené čáry line (m×2)."""
    P = np.asarray(P, float); L = np.asarray(line, float)
    best = np.full(len(P), np.inf)
    for a, b in zip(L[:-1], L[1:]):
        d = b - a; l2 = max(float(d @ d), 1e-12)
        t = np.clip(((P - a) @ d) / l2, 0, 1)
        best = np.minimum(best, np.hypot(*(P - (a + t[:, None] * d)).T))
    return best


def pos_id(prefix, pos, used):
    """Stálé id podle polohy (decimetry od počátku): strom na [9.8, -7.2] -> tree-e098-s072.
    Nezávisí na pořadí ani na počtu ostatních prvků, takže se po přepočtu nepřečíslovává."""
    x, y = pos
    fid = f"{prefix}-{'e' if x >= 0 else 'w'}{round(abs(x) * 10):03d}-{'n' if y >= 0 else 's'}{round(abs(y) * 10):03d}"
    k, out = 1, fid
    while out in used:
        k += 1; out = f'{fid}-{k}'
    used.add(out)
    return out


def buffer_line(pts, w):
    P = np.asarray(pts, float)
    d = np.diff(P, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    nseg = np.c_[-d[:, 1], d[:, 0]]
    nv = np.r_[nseg[:1], nseg[:-1] + nseg[1:], nseg[-1:]]
    nv /= np.linalg.norm(nv, axis=1)[:, None]
    cosang = np.r_[1.0, np.sqrt((1 + np.sum(nseg[:-1] * nseg[1:], 1)) / 2), 1.0]   # cos polovičního úhlu lomu
    off = (w / 2) / np.maximum(cosang, 0.5)
    L = P + nv * off[:, None]; R = P - nv * off[:, None]
    return np.r_[L, R[::-1]]


# sportovní hřiště 235/3: červená plocha 17,7 × 8,9 m (ortofoto), branky na kratších stranách
COURT = [(-18.8, 14.8), (-13.1, 8.0), (0.3, 19.6), (-5.4, 26.4)]


def main():
    os.makedirs(SITE, exist_ok=True)
    feats = []
    dmr, dmr05, dmp, nd = near_rasters()
    R = ortho_near()
    B = base()

    # ---------------- silnice
    left, right, axis, ws, S, ok = road_iii_2911()
    road_poly = np.r_[left, right[::-1]]
    feats.append({'id': 'road-iii-2911', 'kind': 'surface', 'material': 'asphalt', 'polygon': r2(road_poly),
                  'thickness': 0.25, 'label': 'Silnice III/2911',
                  'note': f'Okraje asfaltu z ortofota, šířka {ws.min():.1f}–{ws.max():.1f} m (ve výkresu 5,5–6,4 m).'})

    for fid, w, pts, lab in LOCAL_ROADS:
        poly = pts if w is None else buffer_line(snap_centerline(pts, w, R), w)   # w None = plocha křižovatky
        f = {'id': fid, 'kind': 'surface', 'material': 'asphalt', 'polygon': r2(np.asarray(poly)),
             'offset': 0.012 if w is None else 0.015,
             'thickness': 0.2, 'note': 'Místní komunikace (osa z ortofota, šířka odhadnutá).'}
        if lab:
            f['label'] = lab
        feats.append(f)

    def road_at(x, y):
        d = np.hypot(axis[:, 0] - x, axis[:, 1] - y)
        i = int(np.argmin(d))
        return axis[i], i

    # ---------------- budovy near (RÚIAN)
    bmask = np.zeros(nd.a.shape, np.uint8)
    for bd in B['buildings']:
        ring = bd['rings'][0]
        c = np.mean(ring, 0)
        if np.abs(c).max() > 140:
            continue
        for rg in bd['rings']:
            bmask |= poly_mask(nd, rg, shrink=-1.0)
        if bd['cp'] == '258':
            continue
        small = bd['typ_kod'] == 3 or poly_area(ring) < 40 or bd['zpusob_vyuziti_kod'] in (18, 19)
        rp, _ = road_at(*c)
        name = f"č. p. {bd['cp']}" if bd['cp'] else None
        fs = SB.building_features(f"building-{bd['ruian_kod']}", ring, nd, dmr, R, name=name,
                                  floors_hint=bd['podlazi'] if not small else 1, small=small, road_pt=rp)
        if bd['cp'] == '286':     # oranžový dům u hřiště (panorama 2022)
            for f in fs:
                f['facade']['color'] = '#e2763c'
        feats += fs

    feats += school(nd, dmr, R)
    for eb in EXTRA_BUILDINGS:
        bmask |= poly_mask(nd, eb['ring'], shrink=-0.8)
        rp, _ = road_at(*np.mean(eb['ring'], 0))
        fs = SB.building_features(eb['id'], eb['ring'], nd, dmr, R, name=eb['name'], small=True, road_pt=rp)
        for f in fs:
            f['roof']['color'] = eb['roof_color']
            if 'facade' in eb:
                f['facade'] = dict(eb['facade'])
            if 'force' in eb:
                fo = eb['force']
                f['roof']['type'] = fo['type']
                f['eave'] = fo.get('eave', f['eave']); f['ridge'] = fo.get('ridge', max(f['ridge'], f['eave'] + 1.2))
                f['roof']['material'] = 'tiles'
                if fo['type'] == 'gable' and 'ridge_dir' not in f['roof']:
                    o, ea, eb_, La, Lb = SB.rect_frame(f['footprint'])
                    f['roof']['ridge_dir'] = r2(ea if La >= Lb else eb_, 3)
                f.pop('note', None)
                f['note'] = 'Není v RÚIAN ani v DMP 1G; půdorys z ortofota, výška odhadnutá.' if 'eave' in fo else \
                    'Není v RÚIAN; půdorys z ortofota, výška z DMP 1G.'
            if f['roof']['type'] == 'flat':
                f['roof']['material'] = 'flat'
        feats += fs

    # ---------------- plochy (ruční)
    surf = manual_surfaces()
    feats += surf

    # ---------------- stromy near
    orth05 = ortho_on_grid(R, nd)
    ex = bmask.copy()
    ex |= poly_mask(nd, road_poly.tolist(), shrink=0.3)
    for f in surf:
        if f['material'] in ('court-red', 'court-green', 'sand', 'asphalt', 'concrete', 'paving-sidewalk-grey', 'gravel'):
            ex |= poly_mask(nd, f['polygon'])
    T = fill(nd, orth05, ex)
    keep = np.ones(len(T), bool)
    for poly in TREE_REMOVE:
        keep &= ~point_in_poly(T[:, 0], T[:, 1], poly)
    T = T[keep]
    if TREE_ADD:
        T = np.r_[T, np.array(TREE_ADD, float)]
    # stromořadí podél III/2911 tvoří vzrostlé listnáče s tmavou kůrou (zřejmě jasany, refs 09–11, 21), ne břízy:
    # osluněná koruna nad asfaltem v ortofotu je světlá, proto se do ALEJ_OFF od osy silnice bříza nepřipouští
    near_road = dist_to_line(T[:, :2], axis) < ALEJ_OFF
    T[near_road & (T[:, 4] == BIRCH), 4] = DECID
    x0, x1, y0, y1 = SCHOOL_ZONE
    inz = (T[:, 0] > x0) & (T[:, 0] < x1) & (T[:, 1] > y0) & (T[:, 1] < y1)
    zone = T[inz]; bulk = T[~inz]
    # koruny, které nDSM rozdělí na víc vrcholů, ale ortofoto ukazuje jeden strom: sloučit na jeden strom
    for cx, cy, rad_m, cr in CROWN_MERGE:
        m = np.hypot(zone[:, 0] - cx, zone[:, 1] - cy) < rad_m
        if m.any():
            zone = np.r_[zone[~m], [[cx, cy, zone[m, 2].max(), cr, DECID]]]
    # strom ke kácení kvůli rozhledu u vjezdu na parkoviště A (výkres C.1, šipka popisku na [-3.3, -20.6]):
    # je to jedna koruna ≈ Ø 10 m nad trávníkem u sjezdu k TS (první sloučená koruna)
    d = np.hypot(zone[:, 0] - CROWN_MERGE[0][0], zone[:, 1] - CROWN_MERGE[0][1])
    rozhled = int(np.argmin(d))
    order = np.lexsort((zone[:, 1], zone[:, 0]))
    nt = ns = 0
    used = set()
    name = {DECID: 'deciduous', CONIF: 'conifer', BIRCH: 'birch'}
    for i in order:
        x, y, h, r, sp = zone[i]
        sp = int(sp)
        pos = [round(x, 1), round(y, 1)]
        if sp == SHRUB:
            ns += 1
            feats.append({'id': pos_id('shrub', pos, used), 'kind': 'shrub', 'pos': pos,
                          'height': round(h, 1), 'r': round(r, 1), 'species': 'generic'})
            continue
        nt += 1
        f = {'id': None, 'kind': 'tree', 'pos': pos, 'height': round(h, 1),
             'crown_r': round(r, 1), 'crown_base': round(h * {DECID: 0.32, CONIF: 0.12, BIRCH: 0.4}[sp], 1),
             'species': name[sp], 'seed': int(abs(x * 131 + y * 17)) % 997}
        if abs(x - 9.8) < 1.0 and abs(y + 7.2) < 1.0:
            f['id'] = 'tree-larch-road'
            f['species'] = 'larch'; f['height'] = max(round(h, 1), 14.0); f['crown_base'] = 2.0
            f['crown_r'] = max(f['crown_r'], 3.0)
            f['note'] = f'Modřín u plotu JZ od rododendronu, výška ≈ 14 m podle panoramatu 2022 (DMP 2009–2013: {h:.1f} m).'
        if i == rozhled:
            f['id'] = 'tree-rozhled-west'
            f['note'] = 'Strom, který studie navrhuje pokácet kvůli rozhledu u vjezdu na parkoviště A.'
        if f['id'] is None:
            f['id'] = pos_id('tree', pos, used)
        used.add(f['id'])
        feats.append(f)
    for sid, pos, h, r, spc in SHRUB_ADD:
        f = {'id': sid, 'kind': 'shrub', 'pos': list(pos), 'height': h, 'r': r, 'species': spc}
        if spc == 'rhododendron':
            f['flower'] = '#d4589a' if sid == 'shrub-rhododendron' else '#b0304f'
            f['note'] = 'Rododendron za plotem u silnice (ortofoto, panorama 2022).'
        feats.append(f)
    feats.append({'id': 'trees-near', 'kind': 'trees',
                  'items': [[round(x, 1), round(y, 1), round(h, 1), round(r, 1), int(s)] for x, y, h, r, s in bulk],
                  'note': 'Stromy z nDSM (DMP 1G − DMR 5G) ověřené ortofotem.'})
    print('stromy near: jednotlivě', nt, 'keře', ns, 'hromadně', len(bulk))

    # ---------------- střední zóna
    mid_trees, mid_buildings = mid_zone()
    # model je jen škola a blízké okolí: terén od 360 m mizí v oparu (js/terrain.js), dál nic nestojí
    mid_trees = [t for t in mid_trees if math.hypot(t[0], t[1]) <= MODEL_R]
    mid_buildings = [b for b in mid_buildings if math.hypot(*np.mean(np.array(b['footprint'], dtype=float).reshape(-1, 2), axis=0)) <= MODEL_R]
    feats.append({'id': 'trees-mid', 'kind': 'trees', 'items': mid_trees,
                  'note': 'Střední zóna 1,2 km: stromy z nDSM (1 m), v lese ředěné, okraje lesa zachované.'})
    feats += mid_buildings
    print('střední zóna: stromy', len(mid_trees), 'budovy', len(mid_buildings))

    # ---------------- ostatní ruční prvky
    feats += manual_misc(road_at, axis)
    feats += utilities()
    feats += court_features()
    for fid, pts, typ, h, off, pcol, note in FENCES:
        f = {'id': fid, 'kind': 'fence', 'line': [list(p) for p in pts], 'type': typ, 'height': h, 'posts': 2.7,
             'color': MESH, 'note': note}
        if pcol:
            f['post_color'] = pcol
        if off:
            f['offset'] = off
        feats.append(f)
    for fid, pts, h, w, mat, col in WALLS:
        feats.append({'id': fid, 'kind': 'wall', 'line': [list(p) for p in pts], 'height': h, 'width': w,
                      'material': mat, 'color': col})
    # vstup ke škole: branka tu v roce 2022 nebyla (panorama 2022), id drží místo pro varianty
    feats.append({'id': 'gate-school-entrance', 'kind': 'label', 'pos': [27.3, 7.5], 'text': 'Vstup ke škole (bez branky)',
                  'z': 2.2, 'layer': 'labels',
                  'note': 'Otevřený vstup z vozovky na přístupovou cestu (šíře ≈ 5 m mezi zídkami); branka tu není.'})
    feats.append({'id': 'gate-sjezd-east', 'kind': 'gate', 'line': [[38.12, 16.76], [41.18, 19.34]], 'type': 'swing-double',
                  'height': 1.5, 'open': 0.0, 'color': '#457754',
                  'note': 'Stávající zelená dvoukřídlá brána sjezdu na V straně (výkres C.1, panorama 2022).'})
    feats += labels()

    site = {'meta': meta(), 'features': feats}
    js = json.dumps(site, ensure_ascii=False, separators=(',', ':'))
    open(OUT, 'w').write(js)
    print('zapsáno', OUT, len(feats), 'prvků', round(len(js) / 1e6, 2), 'MB')
    return site


# ---------------------------------------------------------------------------------------------
def school(nd, dmr, R):
    """Škola č. p. 258 podle RÚIAN: hlavní křídlo s valbou, zadní (SZ) křídlo s valbou kolmo, plochá přístavba."""
    main = srect(0, 29.11, 0, 11.10)
    rf = SB.analyze_roof(main, nd, dmr)
    eave = float(np.clip(rf['eave'], 9.5, 10.0)); ridge = float(np.clip(rf['ridge'], 14.2, 14.6))
    ground = round(rf['ground'], 2)
    fs = [{'id': 'building-school-main', 'kind': 'building', 'name': 'Základní škola Krásný Les, č. p. 258',
           'footprint': main, 'eave': round(eave, 2), 'ridge': round(ridge, 2), 'ground': ground,
           'roof': {'type': 'hip', 'material': 'eternit', 'color': SCHOOL_ROOF, 'ridge_dir': r2(S_D, 3)},
           'facade': SCHOOL_FACADE, 'windows': SCHOOL_WINDOWS,
           # vstup v 5. ose od JZ: dvoukřídlé dřevěné dveře s osmibokými okénky, bez stříšky (panorama 2022)
           # práh = podlaha přízemí (windows.base); horní hrana nadsvětlíku v úrovni horní hrany oken přízemí
           'doors': [{'edge': 0, 't': 0.565, 'w': 1.6, 'h': 3.3, 'floor': 0.66, 'style': 'wood', 'color': '#5A2A20',
                      'canopy': False}],
           'note': f'Půdorys RÚIAN, výšky z DMP 1G (okap ≈ {eave:.1f} m, hřeben ≈ {ridge:.1f} m), 2 podlaží + suterén.'}]
    wing = srect(14.28, 18.77, 8.0, 17.6)
    rw = SB.analyze_roof(srect(14.28, 18.77, 11.6, 17.6), nd, dmr)
    w_ridge = float(np.clip(rw['ridge'], 12.0, ridge - 0.8))
    fs.append({'id': 'building-school-wing', 'kind': 'building', 'name': 'ZŠ – zadní (SZ) křídlo',
               'footprint': wing, 'eave': round(eave, 2), 'ridge': round(w_ridge, 2), 'ground': ground,
               'roof': {'type': 'hip', 'material': 'eternit', 'color': SCHOOL_ROOF, 'ridge_dir': r2(S_N, 3)},
               'facade': SCHOOL_FACADE, 'windows': dict(SCHOOL_WINDOWS, spacing=3.0)})
    ann = srect(12.86, 20.09, 17.6, 23.44)
    ra = SB.analyze_roof(ann, nd, dmr)
    a_h = float(np.clip(ra['eave'], 5.5, 7.5))
    fs.append({'id': 'building-school-annex', 'kind': 'building', 'name': 'ZŠ – plochá přístavba',
               'footprint': ann, 'eave': round(a_h, 2), 'ridge': round(a_h, 2), 'ground': ground,
               'roof': {'type': 'flat', 'material': 'flat', 'color': '#a3a5a2'},
               # novější přístavba: hladká omítka bez štukového dekoru, nižší sokl
               'facade': {k: v for k, v in SCHOOL_FACADE.items() if k != 'decor'} | {'plinth_h': 0.9},
               'windows': {'floors': 2, 'floor_h': round((a_h - 0.4) / 2, 2), 'w': 1.2, 'h': 1.5, 'sill': 1.0,
                           'spacing': 2.6, 'frame': '#f4f3ef'},
               'doors': [{'edge': 3, 't': 0.5, 'w': 1.2, 'h': 2.2}]})
    return fs


def manual_surfaces():
    F = []

    def s(fid, mat, poly, **kw):
        f = {'id': fid, 'kind': 'surface', 'material': mat, 'polygon': [[round(a, 2), round(b, 2)] for a, b in poly]}
        f.update(kw)
        F.append(f)

    # chodník ke vchodu: mezi podezdívkami (u 14,0–19,1), od fasády k okraji silnice
    s('path-school-entrance', 'asphalt', [suv(14.0, -0.2), suv(19.1, -0.2), suv(19.1, -10.45), suv(14.0, -10.45)],
      offset=0.05, thickness=0.2, label='Chodník ke vchodu do ZŠ', note='Stávající asfaltový chodník ke vchodu (i pro zásobování).')
    s('path-school-door', 'concrete', [suv(15.5, -1.3), suv(17.7, -1.3), suv(17.7, 0.0), suv(15.5, 0.0)],
      offset=0.3, thickness=0.45, note='Schod před vchodem.')
    s('yard-school', 'asphalt', [(-2.0, 33.0), (-0.5, 34.9), (3.1, 38.4), (10.8, 44.6), (12.6, 42.8), (20.5, 39.0),
                                 (27.6, 35.8), (25.57, 34.09), (22.9, 31.83), (15.0, 25.06), (11.23, 29.47),
                                 (11.15, 31.52), (7.98, 35.28), (2.48, 30.59)],
      offset=0.03, label='Dvůr za školou')
    s('drive-school-ne', 'concrete', [(30.08, 23.37), (22.9, 31.83), (25.57, 34.09), (32.75, 25.63)], offset=0.04,
      note='Betonový pás u SV štítu školy (příjezd na dvůr).')
    s('drive-sjezd-east-inner', 'asphalt', [(35.76, 18.69), (39.66, 21.99), (33.6, 26.2), (31.3, 23.4)], offset=0.03)
    s('sjezd-east', 'concrete', [(37.9, 16.0), (41.9, 19.4), (39.66, 21.99), (35.76, 18.69)], offset=0.03,
      label='Stávající sjezd', label_z=2.5, note='Stávající sjezd s bránou na V straně areálu.')
    s('playground-sand', 'sand', [(17.7, 56.8), (10.1, 50.6), (19.1, 38.9), (28.6, 44.4)], offset=0.04,
      label='Dětské hřiště', label_z=3.0)
    # betonový pás SZ od hřiště se dvěma zelenými kvádry
    a = np.array([-16.1, 22.1]); b = np.array([-3.7, 34.7]); dd = (b - a) / np.linalg.norm(b - a); nn = np.array([-dd[1], dd[0]])
    s('pad-court-nw', 'concrete', [a - 1.5 * nn, b - 1.5 * nn, b + 1.5 * nn, a + 1.5 * nn], offset=0.03)
    # soused 235/1: dvůr a příjezd, ulička 236/3 k TS (zámková dlažba na panoramatu)
    s('yard-235-1', 'concrete', [(-29.8, 6.5), (-27.5, 9.5), (-24.8, 10.0), (-21.5, 4.5), (-17.5, -1.5), (-14.6, -6.6),
                                 (-15.2, -9.8), (-22.0, -10.4), (-27.5, -10.0), (-29.6, -6.4)], offset=0.03)
    s('lane-236-3', 'paving-sidewalk-grey', [(-16.2, -10.0), (-13.2, -8.6), (-7.6, -17.2), (-4.6, -20.0), (-7.5, -23.3),
                                             (-11.8, -21.3)], offset=0.03, note='Ulička k sousedovi a k trafostanici.')
    # sportovní hřiště
    c = np.array(COURT)
    s('court-235-3', 'court-red', c, offset=0.04, label='Sportovní hřiště (p. č. 235/3)', label_z=3.0)
    cen = c.mean(0)
    ax = (c[3] - c[0]) / np.linalg.norm(c[3] - c[0])       # dlouhá osa JZ→SV
    bx = (c[1] - c[0]) / np.linalg.norm(c[1] - c[0])       # krátká osa SZ→JV
    hl, hw = np.linalg.norm(c[3] - c[0]) / 2, np.linalg.norm(c[1] - c[0]) / 2
    marg = [cen - (hl + 2.8) * ax - (hw + 2.4) * bx, cen - (hl + 2.8) * ax + (hw + 1.2) * bx,
            cen + (hl + 2.4) * ax + (hw + 1.2) * bx, cen + (hl + 2.4) * ax - (hw + 2.4) * bx]
    s('court-235-3-margin', 'court-green', marg, offset=0.03, holes=[[[round(p[0], 2), round(p[1], 2)] for p in c]],
      note='Zelený umělý povrch kolem hřiště.')
    return F


def court_features():
    F = []
    c = np.array(COURT)
    cen = c.mean(0)
    ax = (c[3] - c[0]) / np.linalg.norm(c[3] - c[0]); bx = (c[1] - c[0]) / np.linalg.norm(c[1] - c[0])
    hl, hw = np.linalg.norm(c[3] - c[0]) / 2, np.linalg.norm(c[1] - c[0]) / 2
    P = lambda a, b: [round(float(x), 2) for x in cen + a * ax + b * bx]
    i = 0.12
    F.append({'id': 'court-line-outline', 'kind': 'marking', 'type': 'line-solid', 'color': 'white', 'width': 0.06,
              'line': [P(-hl + i, -hw + i), P(-hl + i, hw - i), P(hl - i, hw - i), P(hl - i, -hw + i), P(-hl + i, -hw + i)]})
    F.append({'id': 'court-line-center', 'kind': 'marking', 'type': 'line-solid', 'color': 'white', 'width': 0.06,
              'line': [P(0, -hw + i), P(0, hw - i)]})
    circ = [P(1.5 * np.cos(t), 1.5 * np.sin(t)) for t in np.linspace(0, 2 * np.pi, 33)]
    F.append({'id': 'court-line-circle', 'kind': 'marking', 'type': 'line-solid', 'color': 'white', 'width': 0.06, 'line': circ})
    for k, sg in ((1, -1), (2, 1)):
        arc = [P(sg * (hl - 3.2) - sg * 1.8 * np.sin(t), 1.8 * np.cos(t)) for t in np.linspace(0, np.pi, 17)]
        F.append({'id': f'court-line-arc-{k}', 'kind': 'marking', 'type': 'line-solid', 'color': 'white', 'width': 0.06,
                  'line': [P(sg * (hl - i), 1.8)] + [P(sg * (hl - 3.2), 1.8)] + arc + [P(sg * (hl - i), -1.8)]})
    for k, (a0, b0, b1) in enumerate(((-(hl + 3.0), -(hw + 4.3), hw + 3.6), (hl + 2.4, -(hw + 1.8), hw + 1.8))):
        F.append({'id': f'fence-court-net-{"sw" if k == 0 else "ne"}', 'kind': 'fence', 'type': 'net', 'height': 4.5,
                  'posts': 3.0, 'color': '#2f5a3a', 'line': [P(a0, b0), P(a0, b1)],
                  'note': 'Vysoká zelená záchytná síť za brankou (panorama 2022, ortofoto).'})
    hd = float(np.degrees(np.arctan2(ax[0], ax[1])))
    F.append({'id': 'court-goal-sw', 'kind': 'equipment', 'type': 'goal', 'pos': P(-hl - 1.1, 0), 'heading': round(hd, 1),
              'size': [3.0, 1.0, 2.0], 'color': '#f4f4f4'})
    F.append({'id': 'court-goal-ne', 'kind': 'equipment', 'type': 'goal', 'pos': P(hl + 1.1, 0), 'heading': round(hd + 180, 1),
              'size': [3.0, 1.0, 2.0], 'color': '#f4f4f4'})
    F.append({'id': 'court-bench', 'kind': 'equipment', 'type': 'bench', 'pos': [-14.4, 22.1], 'heading': round(hd + 90, 1)})
    return F


def manual_misc(road_at, axis):
    F = []

    def e(fid, typ, pos, **kw):
        f = {'id': fid, 'kind': 'equipment', 'type': typ, 'pos': [round(pos[0], 2), round(pos[1], 2)]}
        f.update(kw)
        F.append(f)

    e('meteo-chmi', 'meteo', (1.4, -2.4), heading=49, label='Meteostanice ČHMÚ', label_z=3.6,
      note='Srážkoměr a čidla na sloupku (výkres C.1 „METEO CHMI“, ortofoto, panorama 2022).')
    e('ts-pole', 'pole-ts', (-15.8, -16.9), heading=49, size=[1.6, 1.6, 10.0], label='Trafostanice (TS)', label_z=11.0,
      note='Sloupová trafostanice LB_0574 „u školy“ (příhradový stožár, panorama 2022).')
    e('christmas-tree-spot', 'christmas-tree-spot', (30.0, 15.9), label='Místo pro vánoční stromek', label_z=2.5,
      note='Plocha pro vánoční stromek (ponechat; výkres C.1).')
    e('semafor-vchod', 'signal', (26.3, -4.5), heading=229,
      note='Zpomalovací semafor na JV krajnici naproti vchodu, světlo pro řidiče od Frýdlantu (stín na ortofotu, panorama 2022).')
    e('mailbox-sjezd', 'mailbox', (41.9, 19.0), heading=139, color='#f2c200', note='Žlutá schránka u brány sjezdu.')
    # venkovní vedení nn podél JV krajnice (refs 09, 23, 28–30): betonové sloupy po 35–47 m; paty sloupů z ortofota
    # (konec stínu míří k SZ, ±1 m; sloup u [60,9; 17,6] je pod korunou stromu, ±2 m). wires_to = id dalšího sloupu
    # na vedení (vodiče kreslí builders, pokud to umí; jinak vlastnost nevadí)
    NN = [('pole-nn-sw4', (-85.9, -111.3)), ('pole-nn-sw3', (-58.8, -87.8)), ('pole-nn-sw2', (-31.2, -63.2)),
          ('pole-nn-sw1', (0.5, -37.8)), ('pole-nn-1', (26.4, -14.6)), ('pole-nn-ne1', (60.9, 17.6)),
          ('pole-nn-ne2', (91.4, 37.5))]
    for k, (pid, pos) in enumerate(NN):
        kw = {'heading': 319, 'note': 'Betonový sloup venkovního vedení nn (ortofoto: stín sloupu, panorama 2022).'}
        if k + 1 < len(NN):
            kw['wires_to'] = [NN[k + 1][0]]
        e(pid, 'pole', pos, **kw)
    e('bin-school-1', 'bin', (25.7, 10.4), heading=319, color='#8a8f93')
    e('bin-school-2', 'bin', (26.4, 9.6), heading=319, color='#8a8f93')
    e('pingpong-1', 'table-tennis', (-12.1, 28.3), heading=49,
      note='Betonový stůl na stolní tenis (tyrkysová deska s bílými čarami, panorama 2022).')
    e('pingpong-2', 'table-tennis', (-6.5, 33.3), heading=49,
      note='Betonový stůl na stolní tenis (tyrkysová deska s bílými čarami, panorama 2022).')
    e('play-swing', 'swing', (13.8, 49.6), heading=139)
    e('play-slide', 'slide', (19.4, 50.6), heading=139)
    e('play-climber-1', 'climber', (17.6, 43.0), heading=139)
    e('play-climber-2', 'climber', (22.7, 46.2), heading=49)
    e('play-house', 'shed', (32.4, 37.6), heading=139, size=[2.2, 1.6, 1.8], color='#a8442f', note='Dětský domeček.')
    e('play-sandbox', 'sandbox', (30.3, 33.1), heading=139, size=[3.4, 3.4, 0.5], color='#5f8f6a',
      label='Pískoviště MŠ', label_z=1.2,
      note='Zakryté pískoviště v zahradě MŠ (zelená plachta). Od něj se měří vzdálenost parkoviště varianty B.')
    e('garden-bench-1', 'bench', (-9.6, 47.6), heading=139)
    e('garden-bench-2', 'bench', (-5.0, 48.4), heading=229)
    # trávník u křižovatky V od školy (panoramata 2022 06, 11, 12): vývěska hned za rohem plotu zahrady MŠ,
    # rozcestník a lavička uprostřed trávníku pod velkými listnáči; polohy odhadnuté z panoramat (±2 m)
    e('board-obec', 'board', (46.25, 25.1), heading=139,
      note='Dřevěná vývěska obce se stříškou u silnice, hned za rohem plotu zahrady MŠ (panorama 2022, poloha ±2 m).')
    e('signpost-krizovatka', 'signpost', (56.5, 40.5), heading=49,
      note='Dřevěný vyřezávaný rozcestník na trávníku u křižovatky (panorama 2022, poloha ±3 m).')
    e('bench-krizovatka', 'bench', (55.0, 38.8), heading=139,
      note='Lavička na trávníku u křižovatky (panorama 2022, poloha ±3 m).')
    # svislé dopravní značení: líc míří proti řidiči, natočení podle tečny osy silnice v nejbližším bodě
    def road_heading(pt):
        _, i = road_at(*pt)
        d = axis[min(i + 1, len(axis) - 1)] - axis[max(i - 1, 0)]
        return float(np.degrees(np.arctan2(d[0], d[1])) % 360)     # směr osy k SV (k Dolní Řasnici)

    def sign(fid, pos, face, codes, note, text=None, **kw):
        hd = road_heading(pos)
        hd = hd if face == 'ne' else (hd + 180) % 360
        f = {'id': fid, 'kind': 'sign', 'pos': [round(float(pos[0]), 2), round(float(pos[1]), 2)], 'heading': round(hd),
             'codes': codes, 'note': note}
        if text:
            f['text'] = text
        f.update(kw)
        F.append(f)

    def sign_at(near, side):   # bod na kolmici k ose silnice (side > 0 = k JV)
        p, i = road_at(*near)
        d = axis[min(i + 1, len(axis) - 1)] - axis[max(i - 1, 0)]; d = d / np.linalg.norm(d)
        return p + np.array([d[1], -d[0]]) * side

    # A 12a + B 20a + E 13 a A 12a + B 28: poloha podle výkresu C.2 (dopravní značení) studie, kde jsou šedě jako stávající
    sign('sign-a12-rasnice', (57.36, 33.48), 'ne', ['A12a', 'B20a (30)'],
         'Stávající A 12a Děti + B 20a 30 km/h + E 13 „6 – 16 hod“ pro řidiče od Dolní Řasnice (poloha podle výkresu C.2 studie).',
         text='6 – 16 hod')
    sign('sign-a12-frydlant', (0.87, -26.86), 'sw', ['A12a', 'B28'],
         'Stávající A 12a Děti + B 28 Zákaz zastavení pro řidiče od Frýdlantu (poloha podle výkresu C.2 studie).')
    # A 10 Světelné signály (výstraha před zpomalovacím semaforem) na reflexním žlutozeleném podkladu, panorama 2022 (±5 m)
    sign('sign-a10-frydlant', sign_at((-20.0, -41.0), 4.4), 'sw', ['A10'],
         'Stávající A 10 Světelné signály na reflexním žlutozeleném podkladu pro řidiče od Frýdlantu (panorama 2022, poloha ±5 m).',
         fluo=True)
    return F


def utilities():
    """Podzemní sítě, které ovlivňují varianty. Kreslí se jen jako překryvná zóna (přepínač zón): ochranné pásmo."""
    # plynovodní přípojka PE DN32 z výkresu C.1 studie (_work/pdf/sit_300.png, px (475, 977) -> (1860, 2030) -> (2575, 2033),
    # převod tools/varA_util.px2loc): od sousedního dvora 235/1 šikmo přes zahradu, pak souběžně se silnicí
    # ≈ 4,2 m za hranicí pozemku ke vstupní cestě, kde končí uzávěrem u potrubí PVC DN 80 (níže)
    gas = [(-28.45, -6.08), (8.29, -3.63), (19.75, 6.26)]
    band = buffer_line(gas, 2.0)       # ochranné pásmo NTL/STL přípojky 1 m na obě strany
    # potrubí PVC DN 80 z výkresu C.1 (svislá čárkovaná čára px (2573, 1752) -> (2587, 2830), popis „PVC DN 80“ ve vozovce,
    # jižně od silnice značka plynovodu „P“ jako u přípojky PE DN32, která se na ně napojuje uzávěrem u px (2560, 2033)):
    # od fasády školy přes zahradu, chodník a silnici k jihu; dál na jih výkres pokračuje, model končí za souvisejícím chodníkem
    pvc = [(15.81, 10.71), (31.02, -6.3)]
    # dva podzemní kabely nn z trafostanice („Trasa nn podz“, px V ≈ 1816–1870, ≈ 0,4 m od sebe) na východ pod dnešním
    # trávníkem k U ≈ 2470–2490 px, kde se stáčejí k budově školy; osa mezi kabely, pásmo 1 m od krajních kabelů
    nn = [(-16.69, -17.59), (-15.66, -18.77), (-8.15, -12.47), (-0.03, -5.69), (6.14, -0.52), (11.32, 3.85), (15.83, 7.7),
          (15.45, 8.13)]
    return [{'id': 'util-plyn-pe32', 'kind': 'zone', 'type': 'utility', 'color': '#a05ad8', 'utility': 'gas',
             'line': [list(p) for p in gas], 'polygon': r2(band),
             'note': 'Plynovodní přípojka PE DN32 s ochranným pásmem 1 m (poloha podle výkresu C.1 studie, ověřit vytyčením).'},
            {'id': 'util-plyn-pvc80', 'kind': 'zone', 'type': 'utility', 'color': '#a05ad8', 'utility': 'gas',
             'line': [list(p) for p in pvc], 'polygon': r2(buffer_line(pvc, 2.0)),
             'note': 'Potrubí PVC DN 80 od školy pod zahradou a silnicí k jihu, podle značky ve výkresu C.1 plynovod; ochranné '
                     'pásmo 1 m (poloha podle výkresu C.1 studie, orientačně, ověřit vytyčením).'},
            {'id': 'util-nn-ts', 'kind': 'zone', 'type': 'utility', 'color': '#e8197d', 'utility': 'power',
             'line': [list(p) for p in nn], 'polygon': r2(buffer_line(nn, 2.4)),
             'note': 'Dva podzemní kabely nn z trafostanice ke škole s ochranným pásmem 1 m (poloha podle výkresu C.1 studie, '
                     'orientačně, ověřit vytyčením).'}]


def labels():
    # popisky, které nepatří k jednomu prvku; prvky s vlastním popiskem mají vlastnost label (a label_z)
    L = [('label-school', (15.0, 18.0), 'ZŠ Krásný Les č. p. 258', 16.5),
         ('label-frydlant', (-40.0, -52.0), '← Frýdlant (III/2911)', 2.5),
         ('label-rasnice', (62.0, 32.0), 'Dolní Řasnice →', 2.5)]
    return [{'id': i, 'kind': 'label', 'pos': list(p), 'text': t, 'z': z, 'layer': 'labels'} for i, p, t, z in L]


def meta():
    st = {k: '–' for k in SPEC_STATS}
    st.update({"Stání pro zaměstnance": "– (parkoviště není)", "Stání K+R": "– (není)",
               "Přechod pro chodce": "není",
               "Zásobování": "přístupovou cestou ke vchodu (bez branky), stávající sjezd na V straně"})
    return {'title': 'Současný stav',
            'summary': ('Škola č. p. 258 stojí u silnice III/2911 mezi Frýdlantem a Dolní Řasnicí. Před školou je '
                        'oplocená předzahrádka s chodníkem ke vchodu, parkoviště ani přechod pro chodce tu nejsou. '
                        'Vedle školy je sportovní hřiště, za školou dvůr s garáží a dětské hřiště.'),
            'stats': st,
            'notes': ['Budovy: půdorysy RÚIAN, výšky z DMP 1G a DMR 5G (ČÚZK), barvy střech z ortofota, fasáda školy podle panoramat 2022.',
                      'Stromy: nDSM (DMP 1G − DMR 5G, skenování 2009–2013) ověřené novějším ortofotem; mladší zeleň je doplněná ručně a může chybět.',
                      'Oplocení, sjezd, meteostanice a trafostanice podle výkresu C.1 studie a ortofota.',
                      'Dopravní značky A 12a podle výkresu C.2 studie (stávající stav), A 10 a zpomalovací semafor podle panoramat 2022 (±5 m).',
                      'Sloupy venkovního vedení nn podle stínů v ortofotu (±1–2 m); plynovodní přípojka PE DN32, potrubí PVC DN 80 '
                      'a podzemní kabely nn z trafostanice podle výkresu C.1 studie, zobrazené jako ochranné pásmo 1 m ve vrstvě zón '
                      '(poloha neověřená vytyčením).',
                      'Vývěska, rozcestník a lavička na trávníku u křižovatky podle panoramat 2022, polohy orientační (±2–3 m).']}


# ---------------------------------------------------------------------------------------------
def mid_zone(budget=25000):
    DL = os.path.join(SITE, 'dl')
    dmr = Raster(tif(os.path.join(DL, 'dmr5g_mid.tif')) - H0, -600.0, 600.0, 1.0)
    dmp = Raster(tif(os.path.join(DL, 'dmp1g_mid.tif')) - H0, -600.0, 600.0, 1.0)
    nd = Raster((dmp.a - dmr.a).astype(np.float32), -600.0, 600.0, 1.0)
    om = cv2.imread(os.path.join(ROOT, 'assets', 'ortho_mid.jpg'))
    OM = Raster(om, -600.0, 600.0, 1200.0 / om.shape[0])
    orth = ortho_on_grid(OM, nd)
    gx, gy = nd.grid_xy()
    ex = ((np.abs(gx) < 140) & (np.abs(gy) < 140)).astype(np.uint8)
    feats = []
    data = json.load(open(os.path.join(DL, 'ruian_buildings_mid.json')))
    B = base()
    near_codes = {b['ruian_kod'] for b in B['buildings'] if np.abs(np.mean(b['rings'][0], 0)).max() <= 140}
    for f in data['features']:
        a = f['attributes']
        if a['kod'] in near_codes:
            continue
        ring = [[p[0] - E0, p[1] - N0] for p in f['geometry']['rings'][0]]
        if len(ring) > 3 and ring[0] == ring[-1]:
            ring = ring[:-1]
        c = np.mean(ring, 0)
        if np.abs(c).max() <= 140 or np.abs(c).max() > 600:
            continue
        for rg in f['geometry']['rings']:
            ex |= poly_mask(nd, [[p[0] - E0, p[1] - N0] for p in rg], shrink=-1.5)
        small = a.get('typstavebnihoobjektukod') == 3 or poly_area(ring) < 40
        fs = SB.building_features(f"building-mid-{a['kod']}", ring, nd, dmr, OM, floors_hint=a.get('pocetpodlazi') or 1,
                                  small=small, lod='mid')
        for g in fs:
            g['facade'] = SB.facade_for(g['id'], small)
            g['lod'] = 'mid'
        feats += fs
    T = fill(nd, orth, ex, min_h=3.0)
    # ředění v lese: okraje (do 7 m od kraje koruny) zůstanou, uvnitř náhodný výběr s větší korunou
    can = cv2.GaussianBlur(np.nan_to_num(nd.a), (0, 0), 1.0) > 3.0
    from scipy import ndimage as ndi
    edt = ndi.distance_transform_edt(can)
    c, r = nd.colrow(T[:, 0], T[:, 1])
    dist = edt[np.clip(np.round(r).astype(int), 0, nd.h - 1), np.clip(np.round(c).astype(int), 0, nd.w - 1)]
    edge = dist < 7
    n_edge = int(edge.sum())
    rng = np.random.default_rng(7)
    p = 1.0 if len(T) <= budget else max(0.05, (budget - n_edge) / max(1, (~edge).sum()))
    keep = edge | (rng.random(len(T)) < p)
    T = T[keep]
    grow = np.where(edge[keep], 1.0, min(1.0 / np.sqrt(p), 1.8))
    T[:, 3] *= grow
    if len(T) > budget:
        T = T[np.argsort(-T[:, 2])[:budget]]
    items = [[round(x, 1), round(y, 1), round(h, 1), round(r, 1), int(s)] for x, y, h, r, s in T]
    return items, feats


if __name__ == '__main__':
    main()
