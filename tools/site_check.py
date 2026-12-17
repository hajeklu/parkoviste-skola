"""Kontrolní obrázky data/site.json nad ortofotem -> _work/site/check_*.jpg

python3 -I tools/site_check.py"""
import json, os, sys
import numpy as np
import cv2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from site_common import ROOT, SITE, Raster, ortho_near

COL = {'asphalt': (90, 90, 90), 'concrete': (200, 200, 200), 'sand': (80, 200, 240), 'court-red': (40, 60, 220),
       'court-green': (60, 160, 60), 'paving-sidewalk-grey': (170, 170, 150), 'gravel': (150, 170, 190)}
SPC = [(0, 220, 0), (0, 90, 0), (200, 255, 200), (0, 200, 255)]


def draw(site, R, x0, x1, y0, y1, ppm, out, grid=5, detail=True):
    W, H = int((x1 - x0) * ppm), int((y1 - y0) * ppm)
    # výřez ortofota
    sx = (x1 - x0) / W
    M = np.array([[sx / R.res, 0, (x0 - R.x0) / R.res - 0.5 + 0.5 * sx / R.res],
                  [0, sx / R.res, (R.y1 - y1) / R.res - 0.5 + 0.5 * sx / R.res]], np.float32)
    img = cv2.warpAffine(R.a, M, (W, H), flags=cv2.INTER_AREA | cv2.WARP_INVERSE_MAP)
    img = (img * 0.8).astype(np.uint8)
    ov = img.copy()

    def P(p):
        return np.array([[(q[0] - x0) * ppm, (y1 - q[1]) * ppm] for q in p], np.int32)

    lw = max(1, int(ppm / 8))
    for f in site['features']:
        k = f['kind']
        if k == 'surface':
            c = COL.get(f['material'], (255, 0, 255))
            cv2.fillPoly(ov, [P(f['polygon'])], c)
            cv2.polylines(img, [P(f['polygon'])], True, c, lw)
        elif k == 'building':
            fp = P(f['footprint'])
            cv2.polylines(img, [fp], True, (0, 0, 255) if f.get('lod') != 'mid' else (0, 120, 255), lw + 1)
            if detail and ppm >= 6:
                c = fp.mean(0).astype(int)
                t = f"{f['roof']['type'][0]}{f['eave']:.0f}/{f['ridge']:.0f}"
                cv2.putText(img, t, (c[0] - 20, c[1]), 0, 0.4, (255, 255, 255), 1)
                if 'ridge_dir' in f['roof']:
                    d = np.array(f['roof']['ridge_dir']) * 4 * ppm
                    cv2.line(img, tuple(int(v) for v in c - d * [1, -1]), tuple(int(v) for v in c + d * [1, -1]), (0, 255, 255), lw)
        elif k == 'tree':
            c = P([f['pos']])[0]
            sp = {'deciduous': 0, 'conifer': 1, 'birch': 2}.get(f.get('species', 'deciduous'), 0)
            cv2.circle(img, tuple(c), int(f['crown_r'] * ppm), SPC[sp], lw)
            if f['id'] == 'tree-rozhled-west':
                cv2.circle(img, tuple(c), int(f['crown_r'] * ppm) + 4, (0, 0, 255), lw + 1)
        elif k == 'shrub':
            c = P([f['pos']])[0]
            col = (200, 80, 255) if f.get('species') == 'rhododendron' else SPC[3]
            cv2.circle(img, tuple(c), int(f['r'] * ppm), col, lw)
        elif k == 'trees':
            for x, y, h, r, s in f['items']:
                if x0 - 8 < x < x1 + 8 and y0 - 8 < y < y1 + 8:
                    c = P([(x, y)])[0]
                    cv2.circle(img, tuple(c), max(1, int(r * ppm)), SPC[s], max(1, lw - 1))
        elif k in ('fence', 'marking'):
            col = (255, 255, 0) if k == 'fence' else (255, 255, 255)
            cv2.polylines(img, [P(f['line'])], False, col, lw)
        elif k == 'gate':
            cv2.polylines(img, [P(f['line'])], False, (0, 128, 255), lw + 2)
        elif k in ('equipment', 'sign'):
            c = P([f['pos']])[0]
            cv2.drawMarker(img, tuple(c), (255, 0, 255) if k == 'equipment' else (0, 255, 255), cv2.MARKER_TILTED_CROSS,
                           max(6, int(ppm)), lw)
            if detail and ppm >= 6:
                cv2.putText(img, f.get('type', 'sign'), (c[0] + 5, c[1] - 3), 0, 0.35, (255, 255, 255), 1)
    img = cv2.addWeighted(ov, 0.35, img, 0.65, 0)
    if grid:
        for gx in np.arange(np.ceil(x0 / grid) * grid, x1, grid):
            c = int((gx - x0) * ppm)
            cv2.line(img, (c, 0), (c, H), (0, 200, 255), 1)
            cv2.putText(img, f'{gx:.0f}', (c + 2, 12), 0, 0.4, (0, 255, 255), 1)
        for gy in np.arange(np.ceil(y0 / grid) * grid, y1, grid):
            r = int((y1 - gy) * ppm)
            cv2.line(img, (0, r), (W, r), (0, 200, 255), 1)
            cv2.putText(img, f'{gy:.0f}', (2, r - 2), 0, 0.4, (0, 255, 255), 1)
    cv2.imwrite(os.path.join(SITE, out), img, [cv2.IMWRITE_JPEG_QUALITY, 85])


def main():
    site = json.load(open(os.path.join(ROOT, 'data', 'site.json')))
    R = ortho_near()
    draw(site, R, -140, 140, -140, 140, 4.5, 'check_near.jpg', grid=20)
    draw(site, R, -62, 72, -52, 62, 10, 'check_school.jpg', grid=10)
    draw(site, R, -25, 50, -25, 30, 16, 'check_school_detail.jpg', grid=5)
    draw(site, R, -25, 50, 20, 60, 16, 'check_yard.jpg', grid=5)
    om = cv2.imread(os.path.join(ROOT, 'assets', 'ortho_mid.jpg'))
    OM = Raster(om, -600.0, 600.0, 1200.0 / om.shape[0])
    draw(site, OM, -600, 600, -600, 600, 1.4, 'check_mid.jpg', grid=100, detail=False)
    draw(site, OM, -300, 0, -320, -20, 3.5, 'check_mid_detail.jpg', grid=50, detail=False)
    print('ok')


if __name__ == '__main__':
    main()
