"""Silnice III/2911 v near bboxu: okraje asfaltu z ortofota (index zeleně ExG napříč profilem),
vedené podél SZ hranice parcely 2180/1 (RÚIAN). Zakryté úseky (koruny stromů) se dopočítají
interpolací a vyhlazením. Výstup: polygon vozovky + osa (lokální souřadnice).
Použití: from site_road import road_iii_2911"""
import numpy as np
import cv2
from site_common import ortho_near

# SZ hranice parcely 2180/1 (lokální m), od JZ (Frýdlant) k SV (křižovatka u Dolní Řasnice)
PARCEL_NW = np.array([(-150.0, -145.0), (-118.7, -117.5), (-76.6, -80.7), (-17.8, -31.4), (-4.8, -20.5), (21.1, 1.4),
                      (29.1, 8.4), (37.6, 16.0), (42.0, 19.8), (45.8, 23.2), (58.6, 34.0), (84.2, 53.7)])


class Polyline:
    def __init__(self, pts):
        self.p = np.asarray(pts, float)
        self.seg = np.diff(self.p, axis=0)
        self.L = np.hypot(*self.seg.T)
        self.cum = np.r_[0, np.cumsum(self.L)]
        self.length = self.cum[-1]

    def at(self, s):
        i = int(np.clip(np.searchsorted(self.cum, s, side='right') - 1, 0, len(self.L) - 1))
        t = (s - self.cum[i]) / self.L[i]
        d = self.seg[i] / self.L[i]
        return self.p[i] + self.seg[i] * t, d, np.array([d[1], -d[0]])   # bod, směr, normála (doprava = JV)


def _runs(mask):
    out = []; start = None
    for i, v in enumerate(mask):
        if v and start is None:
            start = i
        if not v and start is not None:
            out.append((start, i - 1)); start = None
    if start is not None:
        out.append((start, len(mask) - 1))
    return out


def measure(step=1.5, s_from=0.0, s_to=None, offs=np.arange(-5, 14.01, 0.25)):
    R = ortho_near()
    img = R.a.astype(np.float32)
    # vyhlazená osa parcely (zaoblené lomy, ať normály neskáčou)
    base = Polyline(PARCEL_NW)
    ss = np.arange(0, base.length, 1.0)
    pts = np.array([base.at(s)[0] for s in ss])
    k = 15
    sm = np.array([pts[max(0, i - k):i + k + 1].mean(0) for i in range(len(pts))])
    sm[:k] = pts[:k]; sm[-k:] = pts[-k:]
    line = Polyline(sm)
    s_to = line.length if s_to is None else s_to
    rows = []
    for s in np.arange(s_from, s_to, step):
        p, d, n = line.at(s)
        P = p[None, :] + offs[:, None] * n[None, :]
        c, r = R.colrow(P[:, 0], P[:, 1])
        if c.min() < 0 or c.max() > R.w - 2 or r.min() < 0 or r.max() > R.h - 2:
            continue
        bgr = np.stack([cv2.remap(img[:, :, q], c.astype(np.float32)[None, :], r.astype(np.float32)[None, :],
                                  cv2.INTER_LINEAR)[0] for q in range(3)], 1)
        exg = 2 * bgr[:, 1] - bgr[:, 0] - bgr[:, 2]
        nongreen = exg < 15
        nongreen = np.convolve(nongreen.astype(float), np.ones(3) / 3, 'same') > 0.5
        rows.append((s, p, n, [(offs[a], offs[b]) for a, b in _runs(nongreen)]))
    return line, rows


def road_iii_2911():
    """Vrátí (polygon, osa, šířky) silnice v near bboxu."""
    line, rows = measure()
    S = np.array([r[0] for r in rows])
    lo = np.full(len(rows), np.nan); hi = np.full(len(rows), np.nan)
    prior_c, prior_w = 3.5, 7.0
    for i, (s, p, n, runs) in enumerate(rows):
        best = None
        for a, b in runs:
            w = b - a
            if w < 3.0:
                continue
            ov = min(b, prior_c + prior_w / 2) - max(a, prior_c - prior_w / 2)
            if ov <= 1.5:
                continue
            if best is None or ov > best[0]:
                best = (ov, a, b)
        if best is None:
            continue
        a, b = best[1], best[2]
        if b - a > 8.5:      # sjezd / dvůr / křižovatka: drž předchozí okraj, který sedí líp
            if abs(a - (prior_c - prior_w / 2)) < abs(b - (prior_c + prior_w / 2)):
                b = a + prior_w
            else:
                a = b - prior_w
        if b - a < 5.0:      # část vozovky zakrytá korunou
            continue
        lo[i], hi[i] = a, b
        prior_c, prior_w = 0.7 * prior_c + 0.3 * (a + b) / 2, 0.7 * prior_w + 0.3 * (b - a)
    ok = ~np.isnan(lo)
    c = (lo + hi) / 2; w = hi - lo
    # robustní vyhlazení: medián 9 stanic z platných, interpolace mezer, gauss
    def smooth(v, med=9, sig=4.0):
        vv = v.copy()
        idx = np.where(ok)[0]
        m = np.array([np.median(v[idx[max(0, j - med // 2):j + med // 2 + 1]]) for j in range(len(idx))])
        vv = np.interp(S, S[idx], m)
        k = np.arange(-12, 13); g = np.exp(-0.5 * (k / sig) ** 2); g /= g.sum()
        pad = np.r_[np.full(12, vv[0]), vv, np.full(12, vv[-1])]
        return np.convolve(pad, g, 'valid')
    cs = smooth(c); ws = np.clip(smooth(w), 5.4, 7.4)
    left = []; right = []; axis = []
    for i, (s, p, n, _) in enumerate(rows):
        left.append(p + n * (cs[i] - ws[i] / 2)); right.append(p + n * (cs[i] + ws[i] / 2)); axis.append(p + n * cs[i])
    return np.array(left), np.array(right), np.array(axis), ws, S, ok


def snap_centerline(pts, width, R=None, step=2.0, search=5.0):
    """Doladí ručně odečtenou osu místní komunikace na střed nezelené (asfaltové) stopy v ortofotu.
    Úseky ve stínu/pod korunami (bez jasné stopy) převezmou posun od sousedů. Vrací body osy po `step` m."""
    R = R or ortho_near()
    img = R.a.astype(np.float32)
    line = Polyline(pts)
    ss = np.r_[np.arange(0, line.length, step), line.length - 1e-6]
    offs = np.arange(-search - width, search + width + 0.01, 0.2)
    shift = np.full(len(ss), np.nan)
    base = []
    for i, s in enumerate(ss):
        p, d, n = line.at(s)
        base.append((p, n))
        P = p[None, :] + offs[:, None] * n[None, :]
        c, r = R.colrow(P[:, 0], P[:, 1])
        if c.min() < 0 or c.max() > R.w - 2 or r.min() < 0 or r.max() > R.h - 2:
            continue
        bgr = np.stack([cv2.remap(img[:, :, q], c.astype(np.float32)[None, :], r.astype(np.float32)[None, :],
                                  cv2.INTER_LINEAR)[0] for q in range(3)], 1)
        b, g, rr = bgr.T
        exg = 2 * g - rr - b
        lum = bgr.mean(1)
        road = (np.convolve(exg, np.ones(5) / 5, 'same') < 12) & (lum > 95)
        best = None
        for a, e in _runs(road):
            L = (e - a) * 0.2
            if L < 0.6 * width or L > 2.2 * width:
                continue
            mid = (offs[a] + offs[e]) / 2
            if abs(mid) <= search and (best is None or abs(mid) < abs(best)):
                best = mid
        if best is not None:
            shift[i] = best
    ok = ~np.isnan(shift)
    if ok.sum() == 0:
        return np.asarray(pts, float)
    sh = np.interp(np.arange(len(ss)), np.nonzero(ok)[0], shift[ok])
    k = 3
    sh = np.array([np.median(sh[max(0, i - k):i + k + 1]) for i in range(len(sh))])
    sh = np.convolve(np.pad(sh, 2, mode='edge'), np.ones(5) / 5, 'valid')
    return np.array([p + n * o for (p, n), o in zip(base, sh)])
