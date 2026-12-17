"""Budovy pro site.json: půdorysy RÚIAN rozdělené na obdélníky, výšky a tvar střechy z nDSM
(DMP 1G − DMR 5G), barva střechy z ortofota. Škola č. p. 258 se skládá ručně (viz school())."""
import hashlib
import numpy as np
import cv2
from site_common import poly_area, point_in_poly, r2

FACADES = ['#f1ece1', '#efe6cf', '#e9dcc0', '#f3efe6', '#e6dfd2', '#ede3c4', '#ddd6c8', '#f0e4d0', '#e8e2d6']


def _hash(s):
    return int(hashlib.md5(str(s).encode()).hexdigest()[:8], 16)


def dominant_angle(ring):
    p = np.asarray(ring, float)
    e = np.roll(p, -1, 0) - p
    L = np.hypot(*e.T)
    ang = np.arctan2(e[:, 1], e[:, 0]) % (np.pi / 2)
    # vážený kruhový průměr na periodě 90°
    z = np.sum(L * np.exp(4j * ang))
    return (np.angle(z) / 4) % (np.pi / 2)


def to_uv(p, th):
    c, s = np.cos(th), np.sin(th)
    p = np.asarray(p, float)
    return np.stack([p[..., 0] * c + p[..., 1] * s, -p[..., 0] * s + p[..., 1] * c], -1)


def from_uv(q, th):
    c, s = np.cos(th), np.sin(th)
    q = np.asarray(q, float)
    return np.stack([q[..., 0] * c - q[..., 1] * s, q[..., 0] * s + q[..., 1] * c], -1)


def _merge_vals(v, tol=0.45):
    v = sorted(v)
    out = [v[0]]
    for x in v[1:]:
        if x - out[-1] > tol:
            out.append(x)
        else:
            out[-1] = (out[-1] + x) / 2
    return np.array(out)


def rectangles(ring, min_area=3.0):
    """Rozdělí (téměř) pravoúhlý polygon na obdélníky. Vrací list polygonů (4 body, CCW) v x,y."""
    th = dominant_angle(ring)
    q = to_uv(ring, th)
    # je polygon pravoúhlý? (hrany ±8° od os)
    e = np.roll(q, -1, 0) - q
    L = np.hypot(*e.T)
    ang = np.degrees(np.arctan2(np.abs(e[:, 1]), np.abs(e[:, 0])))
    dev = np.minimum(ang, 90 - ang)
    rect_ok = np.sum(L[dev > 8]) < 0.12 * np.sum(L)
    if not rect_ok or len(ring) <= 5:
        # minimální opsaný obdélník
        (cx, cy), (w, h), a = cv2.minAreaRect(np.asarray(ring, np.float32))
        box = cv2.boxPoints(((cx, cy), (w, h), a))
        return [_ccw(box.tolist())]
    us = _merge_vals(q[:, 0]); vs = _merge_vals(q[:, 1])
    nu, nv = len(us) - 1, len(vs) - 1
    inside = np.zeros((nu, nv), bool)
    for i in range(nu):
        for j in range(nv):
            cu, cv_ = (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2
            inside[i, j] = point_in_poly(np.array(cu), np.array(cv_), q)
    rects = []
    left = inside.copy()
    while left.any():
        best = None
        for i0 in range(nu):
            for j0 in range(nv):
                if not left[i0, j0]:
                    continue
                for i1 in range(i0, nu):
                    if not inside[i1, j0]:
                        break
                    for j1 in range(j0, nv):
                        if not inside[i0:i1 + 1, j1].all():
                            break
                        a = (us[i1 + 1] - us[i0]) * (vs[j1 + 1] - vs[j0])
                        gain = left[i0:i1 + 1, j0:j1 + 1].sum()
                        sc = a * (0.3 + 0.7 * gain / ((i1 - i0 + 1) * (j1 - j0 + 1)))
                        if best is None or sc > best[0]:
                            best = (sc, i0, i1, j0, j1)
        _, i0, i1, j0, j1 = best
        left[i0:i1 + 1, j0:j1 + 1] = False
        u0, u1, v0, v1 = us[i0], us[i1 + 1], vs[j0], vs[j1 + 1]
        if (u1 - u0) * (v1 - v0) >= min_area:
            rects.append(from_uv(np.array([[u0, v0], [u1, v0], [u1, v1], [u0, v1]]), th).tolist())
    return rects


def _ccw(p):
    p = np.asarray(p, float)
    a = np.dot(p[:, 0], np.roll(p[:, 1], -1)) - np.dot(p[:, 1], np.roll(p[:, 0], -1))
    return (p if a > 0 else p[::-1]).tolist()


def rect_frame(rect):
    p = np.asarray(rect, float)
    a = p[1] - p[0]; b = p[3] - p[0]
    La, Lb = np.linalg.norm(a), np.linalg.norm(b)
    return p[0], a / La, b / Lb, La, Lb


def analyze_roof(rect, nd, dmr, ortho_sample=None, default_floors=1):
    """Odhad střechy obdélníku z nDSM. Vrací dict(type, eave, ridge, ridge_dir, ground, ok)."""
    o, ea, eb, La, Lb = rect_frame(rect)
    if La < Lb:   # osa a = delší strana
        o, ea, eb, La, Lb = o + ea * La, eb, -ea, Lb, La
    m = 0.55
    ua = np.arange(m, La - m + 1e-6, 0.5); vb = np.arange(m, Lb - m + 1e-6, 0.5)
    if len(ua) < 2 or len(vb) < 2:
        ua = np.linspace(0.25 * La, 0.75 * La, 3); vb = np.linspace(0.25 * Lb, 0.75 * Lb, 3)
    U, V = np.meshgrid(ua, vb)
    P = o[None, None, :] + U[..., None] * ea + V[..., None] * eb
    h = nd.sample(P[..., 0], P[..., 1]).ravel()
    # terén: minimum DMR pod půdorysem (rohy + vnitřek)
    pts = np.r_[np.asarray(rect), P.reshape(-1, 2)]
    t = dmr.sample(pts[:, 0], pts[:, 1])
    ground = float(t.min()); tmean = dmr.sample(P[..., 0], P[..., 1]).ravel()
    h = h + (tmean - ground)        # výška nad nejnižším terénem
    U = U.ravel(); V = V.ravel()
    db = Lb / 2 - np.abs(V - Lb / 2)          # vzdálenost od podélné hrany
    da = La / 2 - np.abs(U - La / 2)          # od štítové hrany
    med = float(np.median(h))
    res = {'ground': ground, 'La': La, 'Lb': Lb, 'axis': ea}
    if med < 1.2 or np.percentile(h, 90) < 2.0:
        # budova v DMP chybí (novější): výchozí tvar
        eave = 0.5 + 2.8 * max(1, default_floors)
        res.update(type='gable', eave=eave, ridge=eave + np.tan(np.radians(38)) * Lb / 2, ok=False)
        return res
    best = ('flat', float(np.median(h)), 0.0, float(np.sqrt(np.mean((h - np.median(h)) ** 2))))
    cands = []
    for name in ('gable', 'gable_b', 'hip'):
        L_c = Lb if name != 'gable_b' else La
        for c in np.arange(L_c / 2 - 1.5, L_c / 2 + 1.51, 0.25):
            if name == 'gable':
                x = np.abs(V - c)
            elif name == 'gable_b':
                x = np.abs(U - c)
            else:
                x = np.maximum(np.abs(V - c), np.abs(U - La / 2) - (La - Lb) / 2)
            A = np.stack([np.ones(len(h)), -x], 1)
            coef, *_ = np.linalg.lstsq(A, h, rcond=None)
            rm = float(np.sqrt(np.mean((h - A @ coef) ** 2)))
            cands.append((rm, name, float(coef[0]), float(coef[1])))
    flat_rmse = best[3]
    best_r = flat_rmse
    for rm, name, R, s in cands:
        if s <= 0.15:
            continue
        pen = {'gable': 0.0, 'hip': 0.06, 'gable_b': 0.1}[name]
        if rm + pen < best_r and rm + pen < flat_rmse * 0.8:
            best, best_r = (name, R, s, rm), rm + pen
    name, R, s, _ = best
    if name == 'flat':
        top = float(np.percentile(h, 60))
        res.update(type='flat', eave=top, ridge=top, ok=True)
        return res
    pitch = float(np.clip(np.degrees(np.arctan(s)), 18, 52))
    s = np.tan(np.radians(pitch))
    run = Lb / 2 if name in ('gable', 'hip') else La / 2
    ridge = min(R, float(np.percentile(h, 97)) + 0.4)
    eave = ridge - s * run
    rdir = ea if name in ('gable', 'hip') else eb
    res.update(type='hip' if name == 'hip' else 'gable', eave=float(eave), ridge=float(ridge), ok=True, ridge_dir=rdir)
    return res


def roof_color(rect, orth, shrink=1.0):
    """Medián barvy světlejší poloviny střechy v ortofotu (Raster BGR)."""
    o, ea, eb, La, Lb = rect_frame(rect)
    s = min(shrink, 0.3 * min(La, Lb))
    ua = np.linspace(s, La - s, max(3, int(La / 0.3))); vb = np.linspace(s, Lb - s, max(3, int(Lb / 0.3)))
    U, V = np.meshgrid(ua, vb)
    P = o + U[..., None] * ea + V[..., None] * eb
    c, r = orth.colrow(P[..., 0].ravel(), P[..., 1].ravel())
    ok = (c >= 0) & (c < orth.w - 1) & (r >= 0) & (r < orth.h - 1)
    if ok.sum() < 3:
        return None, None
    px = orth.a[r[ok].astype(int), c[ok].astype(int)].astype(float)  # BGR
    lum = px.mean(1)
    sel = px[lum >= np.percentile(lum, 45)]
    b, g, rr = np.median(sel, 0)
    # ortofoto je světlejší a méně syté než skutečnost: lehce ztmavit a dosytit
    def adj(v, m):
        return float(np.clip(m + (v - m) * 1.25, 0, 255) * 0.86)
    mean = (b + g + rr) / 3
    b, g, rr = adj(b, mean), adj(g, mean), adj(rr, mean)
    col = '#%02x%02x%02x' % (int(rr), int(g), int(b))
    if rr > g + 18 and rr > b + 25:
        mat = 'tiles'
    elif max(rr, g, b) - min(rr, g, b) < 14:
        mat = 'eternit' if mean < 150 else 'metal'
    else:
        mat = 'metal' if g > rr else 'tiles'
    return col, mat


def facade_for(key, small=False):
    if small:
        return {'color': ['#cfc6b6', '#b9ad99', '#d8d0c2', '#a89a84'][_hash(key) % 4], 'plinth_color': '#8b8478', 'plinth_h': 0.25}
    return {'color': FACADES[_hash(key) % len(FACADES)], 'plinth_color': ['#9a948a', '#8c857a', '#a39a8b'][_hash(key) % 3],
            'plinth_h': 0.45}


def door_edge(rect, target):
    """Index hrany obdélníku, jejíž vnější normála míří nejvíc k bodu target."""
    p = np.asarray(rect, float)
    c = p.mean(0)
    best = (-9, 0)
    for i in range(4):
        a, b = p[i], p[(i + 1) % 4]
        mid = (a + b) / 2
        n = mid - c; n /= np.linalg.norm(n) + 1e-9
        t = np.asarray(target, float) - c; t /= np.linalg.norm(t) + 1e-9
        sc = float(n @ t) + 0.15 * np.linalg.norm(b - a) / 10
        if sc > best[0]:
            best = (sc, i)
    return best[1]


def building_features(fid, ring, nd, dmr, orth, name=None, floors_hint=None, small=False, road_pt=None,
                      lod='near', cp=None):
    """Prvky kind=building pro jeden půdorys (rozdělený na obdélníky)."""
    rects = rectangles(ring)
    rects.sort(key=lambda r: -poly_area(r))
    feats = []
    for k, rect in enumerate(rects):
        rect = _ccw(rect)
        A = poly_area(rect)
        rf = analyze_roof(rect, nd, dmr, default_floors=floors_hint or 1)
        col, mat = roof_color(rect, orth) if orth is not None else (None, None)
        eave = float(np.clip(rf['eave'], 2.1, 16))
        ridge = float(max(rf['ridge'], eave))
        typ = rf['type']
        if A < 12 or (k > 0 and A < 25 and typ != 'flat'):
            # malé přístavky: pultová / plochá
            typ = 'flat' if ridge - eave < 0.6 else 'shed'
        if typ in ('gable', 'hip') and ridge - eave < 0.7:
            typ = 'flat'
        if typ == 'flat':
            ridge = eave
        f = {'id': f'{fid}' if len(rects) == 1 else f'{fid}-{k + 1}', 'kind': 'building',
             'footprint': r2(rect), 'eave': round(eave, 2), 'ridge': round(ridge, 2), 'ground': round(rf['ground'], 2),
             'roof': {'type': typ, 'material': 'flat' if typ == 'flat' else (mat or 'tiles'), 'color': col or '#6b625a'}}
        if typ in ('gable', 'hip', 'shed') and 'ridge_dir' in rf:
            f['roof']['ridge_dir'] = r2(rf['ridge_dir'], 3)
        if lod == 'near':
            f['facade'] = facade_for(fid, small)
            if not small and A >= 25:
                fl = int(np.clip(round((eave - 0.3) / 2.9), 1, 4))
                f['windows'] = {'floors': fl, 'floor_h': round(float(np.clip((eave - 0.3) / fl, 2.6, 3.3)), 2), 'w': 1.15,
                                'h': 1.35, 'sill': 0.9, 'spacing': 3.1, 'frame': '#f4f4f2'}
                if k == 0 and road_pt is not None:
                    f['doors'] = [{'edge': door_edge(rect, road_pt), 't': 0.5, 'w': 1.0, 'h': 2.15}]
            elif small and k == 0 and road_pt is not None:
                f['doors'] = [{'edge': door_edge(rect, road_pt), 't': 0.5, 'w': 2.4 if A > 15 else 0.9, 'h': 2.1}]
        if name and k == 0:
            f['name'] = name
        if not rf.get('ok', True):
            f['note'] = 'Budova chybí v DMP 1G (novější), výška odhadnutá.'
        feats.append(f)
    return feats
