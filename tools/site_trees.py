"""Stromy z nDSM (DMP 1G − DMR 5G) vyplněním korun: nejdřív lokální vrcholy, pak dosazení stromů
do zbytku koruny s rozestupem podle výšky (les je hustý, solitéry zůstanou solitéry).
DMP 1G je ze skenování 2009–2013, ortofoto je novější: strom se bere jen tam, kde ortofoto v jádru
koruny ukazuje zeleň nebo stín na zeleni (vykácené stromy na hřišti, nad silnicí apod. vypadnou).
Druh: podle barvy osvětlené části koruny v ortofotu (smrk tmavý modrozelený, bříza světlá)."""
import numpy as np
import cv2
from scipy import ndimage as ndi

DECID, CONIF, BIRCH, SHRUB = 0, 1, 2, 3
SPECIES_NAME = {DECID: 'deciduous', CONIF: 'conifer', BIRCH: 'birch', SHRUB: 'shrub'}


def ortho_on_grid(R, grid):
    """Ortofoto (BGR float) převzorkované do mřížky grid (Raster) – průměr přes buňku."""
    k = max(1, int(round(grid.res / R.res)))
    ob = cv2.blur(R.a.astype(np.float32), (k | 1, k | 1))
    gx, gy = grid.grid_xy()
    c, r = R.colrow(gx, gy)
    return np.stack([cv2.remap(ob[:, :, q], c.astype(np.float32), r.astype(np.float32), cv2.INTER_LINEAR)
                     for q in range(3)], 2)


def veg_mask(orth):
    B, G, Rr = orth[:, :, 0], orth[:, :, 1], orth[:, :, 2]
    exg = 2 * G - Rr - B
    lum = (B + G + Rr) / 3
    # zeleň, nebo stín na zeleni (tmavé, zelená převládá nad modrou – stín na asfaltu je modrošedý)
    return (exg > 10) | ((lum < 85) & (G > B * 1.04) & (G >= Rr) & (exg > 0))


SP_MAX = 11.0


def spacing(h):
    # rozestup vrcholů podle výšky: vzrostlý listnáč 20 m má korunu ≈ 10–12 m (fotky 11, 21, 41 v _work/refs),
    # při menším rozestupu se jedna velká koruna rozpadla na 3–4 úzké „topoly“
    return np.clip(0.42 * h + 1.5, 2.4, SP_MAX)


def fill(nd, orth, exclude=None, min_h=2.5, seed=1):
    """Vrací pole stromů [x, y, h, r, druh] (float)."""
    res = nd.res
    h = np.nan_to_num(nd.a.copy())
    if exclude is not None:
        h = np.where(exclude > 0, 0, h)
    hs = cv2.GaussianBlur(h, (0, 0), 0.6 / res)
    veg = veg_mask(orth)
    vegs = cv2.blur(veg.astype(np.float32), (3, 3)) > 0.45
    canopy = (hs > min_h) & vegs
    canopy = cv2.morphologyEx(canopy.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)).astype(bool)
    # poloměr koruny = vzdálenost k okraji koruny podle výšek (nDSM). Maska zeleně z ortofota je ve stínech a mezi
    # listy roztrhaná (medián vzdálenosti k okraji jen ≈ 2 m), koruny pak vycházely úzké jako topoly;
    # zeleň z ortofota (rozšířená o 2,5 m) jen ohraničí, kde koruna ještě je
    kv = max(1, int(round(2.5 / res)))
    crown = (hs > min_h) & cv2.dilate(vegs.astype(np.uint8), np.ones((2 * kv + 1, 2 * kv + 1), np.uint8)).astype(bool)
    edt = ndi.distance_transform_edt(crown) * res
    # vrcholy
    k = max(1, int(round(1.2 / res)))
    mx = ndi.maximum_filter(hs, size=2 * k + 1)
    peak = canopy & (hs >= mx - 1e-4)
    # „sukně“ vyhlazeného DMP kolem vysokých stromů nesmí rodit malé stromky
    k4 = int(round(4.0 / res))
    mx4 = ndi.maximum_filter(hs, size=2 * k4 + 1)
    cand = canopy & (peak | (hs >= 0.55 * mx4))
    rr, cc = np.nonzero(cand)
    order = np.lexsort((-hs[rr, cc], ~peak[rr, cc]))   # nejdřív vrcholy, pak podle výšky
    rr, cc = rr[order], cc[order]
    cell = 3.5
    grid = {}
    trees = []
    xs, ys = nd.xy(cc, rr)
    for x, y, r_, c_ in zip(xs, ys, rr, cc):
        H = float(hs[r_, c_])
        sp = float(spacing(H))
        gi, gj = int(np.floor(x / cell)), int(np.floor(y / cell))
        ok = True
        reach = int(np.ceil(SP_MAX / cell))
        for di in range(-reach, reach + 1):
            for dj in range(-reach, reach + 1):
                for (tx, ty, ts, tr) in grid.get((gi + di, gj + dj), ()):
                    d2 = (tx - x) ** 2 + (ty - y) ** 2
                    if d2 < (0.5 * (sp + ts)) ** 2 or d2 < (tr + 0.6) ** 2:
                        ok = False; break
                if not ok: break
            if not ok: break
        if not ok:
            continue
        rad = float(min(0.62 * sp, edt[r_, c_] + 0.9, 0.45 * H + 0.8))
        grid.setdefault((gi, gj), []).append((x, y, sp, rad))
        trees.append([x, y, H, max(rad, 0.9), r_, c_])
    # špičatost koruny v nDSM: jehličnany mají kuželový vrchol, listnáče zaoblenou korunu
    # (pokles výšky v 0,55 poloměru koruny vůči výšce stromu; samotná tmavost ortofota klame stínem)
    T = np.array([t[:4] for t in trees], float).reshape(-1, 4)
    peaked = np.zeros(len(T))
    if len(T):
        top = np.zeros(len(T))
        for dx in (-res, 0.0, res):
            for dy in (-res, 0.0, res):
                top = np.maximum(top, nd.sample(T[:, 0] + dx, T[:, 1] + dy))
        rad_ = np.clip(0.55 * T[:, 3], 1.2, 3.0)
        ring = np.median(np.stack([nd.sample(T[:, 0] + rad_ * np.cos(a), T[:, 1] + rad_ * np.sin(a))
                                   for a in np.linspace(0, 2 * np.pi, 16, endpoint=False)]), 0)
        peaked = np.nan_to_num((top - ring) / np.maximum(top, 1.0))
    # druh podle tvaru a ortofota (osvětlená polovina jádra koruny)
    B, G, Rr = orth[:, :, 0], orth[:, :, 1], orth[:, :, 2]
    lum = (B + G + Rr) / 3
    out = []
    for (x, y, H, rad, r_, c_), pk in zip(trees, peaked):
        k = max(1, int(round(0.5 * rad / res)))
        sl = (slice(max(0, r_ - k), r_ + k + 1), slice(max(0, c_ - k), c_ + k + 1))
        L = lum[sl]
        lit = L >= np.percentile(L, 60)
        b = float(B[sl][lit].mean()); g = float(G[sl][lit].mean()); r = float(Rr[sl][lit].mean())
        Lm = (b + g + r) / 3
        if H < 4.0 and rad < 1.9:
            sp = SHRUB
        elif H >= 5 and (pk > 0.18 or (pk > 0.12 and Lm < 84 and b > 0.92 * r)):
            sp = CONIF
        elif Lm > 122 and (g - r) < 40 and rad < 0.2 * H + 1.0:
            sp = BIRCH          # světlá koruna, ale jen úzká: široká osluněná koruna listnáče není bříza
        else:
            sp = DECID
        out.append([x, y, H, rad, sp])
    return np.array(out, float).reshape(-1, 5)
