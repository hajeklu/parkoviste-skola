"""Překryvné obrázky prvků data/variantA.json přes lokální rastry výkresů (kontrola digitalizace).

python3 -I tools/varA_overlay.py            -> _work/varA/overlay_*.jpg
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = json.load(open(os.path.join(ROOT, '_work/local_raster.json')))
RES = R['res_m_per_px']
D = json.load(open(os.path.join(ROOT, 'data/variantA.json')))
# podzemní sítě současného stavu (site.json, zóny type utility) pro kontrolu proti výkresu C.1
UTIL = [f for f in json.load(open(os.path.join(ROOT, 'data/site.json')))['features']
        if f['kind'] == 'zone' and f.get('type') == 'utility']

COL = {
    'paving-perm-anthracite': (40, 40, 220), 'paving-perm-grey': (0, 170, 255), 'paving-perm-red': (255, 0, 200),
    'paving-anthracite-smooth': (120, 0, 255), 'paving-tactile-red': (255, 120, 0), 'paving-drive-anthracite': (0, 0, 120),
    'paving-sidewalk-grey': (0, 200, 120), 'paving-sidewalk-smooth': (255, 230, 0), 'grass': (0, 120, 0),
}


def to_px(p, box, k):
    return ((p[0] - box[0]) / RES * k, (box[3] - p[1]) / RES * k)


def render(src, box, out, k=1.0, kinds=None, fill=False, width=2, utils=False):
    x0, y0, x1, y1 = box
    c0, r0 = int(round((x0 - R['x0']) / RES)), int(round((R['y1'] - y1) / RES))
    c1, r1 = int(round((x1 - R['x0']) / RES)), int(round((R['y1'] - y0) / RES))
    im = Image.open(os.path.join(ROOT, '_work/%s_local.png' % src)).convert('RGB').crop((c0, r0, c1, r1))
    if k != 1.0:
        im = im.resize((int(im.width * k), int(im.height * k)), Image.LANCZOS)
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    T = lambda p: to_px(p, box, k)
    for f in UTIL if utils else []:
        c = (232, 25, 125) if f.get('utility') == 'power' else (160, 90, 216)
        pts = [T(p) for p in f['polygon']]
        d.polygon(pts, fill=c + (60,))
        d.line(pts + [pts[0]], fill=c + (255,), width=2)
        d.line([T(p) for p in f['line']], fill=c + (255,), width=1)
    for f in D['features']:
        kd = f['kind']
        if kinds and kd not in kinds:
            continue
        if kd == 'surface':
            c = COL.get(f['material'], (255, 255, 255))
            pts = [T(p) for p in f['polygon']]
            if fill:
                d.polygon(pts, fill=c + (70,))
            d.line(pts + [pts[0]], fill=c + (255,), width=width)
            for h in f.get('holes', []):
                hp = [T(p) for p in h]
                d.line(hp + [hp[0]], fill=c + (255,), width=1)
        elif kd == 'curb':
            pts = [T(p) for p in f['line']]
            hs = f.get('height', 0.12)
            hs = hs if isinstance(hs, list) else [hs] * len(pts)
            for i in range(len(pts) - 1):   # snížená obruba bíle, náběhový obrubník podle nižšího konce
                col = (255, 255, 255, 255) if min(hs[i], hs[i + 1]) <= 0.03 else (0, 0, 0, 255)
                d.line(pts[i:i + 2], fill=col, width=max(1, int(f['width'] / RES * k)))
        elif kd in ('railing', 'gate'):
            pts = [T(p) for p in f['line']]
            d.line(pts, fill=(0, 255, 255, 255) if kd == 'railing' else (255, 0, 0, 255), width=4)
        elif kd == 'sign':
            x, y = T(f['pos'])
            d.ellipse([x - 6, y - 6, x + 6, y + 6], fill=(255, 0, 0, 255))
            import math
            hx, hy = math.sin(math.radians(f['heading'])), -math.cos(math.radians(f['heading']))
            d.line([(x, y), (x + hx * 30, y + hy * 30)], fill=(255, 0, 0, 255), width=3)
            d.text((x + 8, y - 14), '/'.join(f['codes']), fill=(255, 0, 0, 255))
        elif kd == 'tree':
            x, y = T(f['pos']); r = f.get('crown_r', 1.2) / RES * k
            d.ellipse([x - r, y - r, x + r, y + r], outline=(0, 255, 0, 255), width=3)
        elif kd == 'marking':
            if 'lines' in f:
                for l in f['lines']:
                    d.line([T(p) for p in l], fill=(255, 0, 255, 255), width=2)
            elif 'line' in f:
                d.line([T(p) for p in f['line']], fill=(255, 0, 255, 255), width=int(f.get('width', 0.2) / RES * k) if f['type'] == 'zebra' else 2)
            elif 'pos' in f:
                x, y = T(f['pos'])
                d.text((x - 4, y - 6), f.get('text', f.get('symbol', '?')), fill=(255, 0, 255, 255))
                d.rectangle([x - 3, y - 3, x + 3, y + 3], outline=(255, 0, 255, 255))
        elif kd == 'zone':
            pts = [T(p) for p in f['polygon']]
            c = (255, 200, 0) if f['type'] == 'sight' else (255, 60, 0)
            d.line(pts + [pts[0]], fill=c + (255,), width=3)
        elif kd == 'clear':
            pts = [T(p) for p in f['polygon']]
            d.line(pts + [pts[0]], fill=(255, 255, 255, 220), width=2)
        elif kd in ('car', 'person', 'equipment', 'label'):
            x, y = T(f['pos'])
            c = {'car': (255, 128, 0), 'person': (0, 255, 255), 'equipment': (255, 255, 0), 'label': (255, 255, 255)}[kd]
            d.ellipse([x - 5, y - 5, x + 5, y + 5], outline=c + (255,), width=2)
            if kd == 'label':
                d.text((x + 6, y - 6), f['text'], fill=c + (255,))
    im = Image.alpha_composite(im.convert('RGBA'), ov).convert('RGB')
    im.save(os.path.join(ROOT, '_work/varA', out), quality=88)


if __name__ == '__main__':
    render('sit', (-20, -27, 58, 26), 'overlay_sit_all.jpg', 0.45)
    render('dz', (-20, -27, 58, 26), 'overlay_dz_all.jpg', 0.45)
    render('sit', (-18, -24, 8, 8), 'overlay_sit_parking.jpg', 0.8)
    render('sit', (-6, -24, 14, -6), 'overlay_sit_entrance.jpg', 1.3)
    render('sit', (4, -14, 24, 6), 'overlay_sit_kr.jpg', 1.2)
    render('sit', (18, -4, 34, 12), 'overlay_sit_crossing.jpg', 1.4)
    render('sit', (26, 4, 50, 24), 'overlay_sit_east.jpg', 1.0)
    render('dz', (-6, -24, 14, -6), 'overlay_dz_entrance.jpg', 1.3)
    render('dz', (18, -4, 34, 12), 'overlay_dz_crossing.jpg', 1.4)
    render('dz', (-80, -70, 75, 50), 'overlay_dz_zones.jpg', 0.25, kinds={'zone', 'sign'})
    render('ortho', (-20, -27, 58, 26), 'overlay_ortho_clear.jpg', 0.45, kinds={'clear', 'surface', 'tree'})
    render('sit', (-20, -27, 58, 26), 'overlay_sit_utils.jpg', 0.45, kinds={'surface', 'tree', 'equipment'}, utils=True)
    render('sit', (-6, -12, 34, 14), 'overlay_sit_utils_park.jpg', 0.8, kinds={'surface', 'tree', 'equipment'}, utils=True)
    render('sit', (26, 4, 50, 24), 'overlay_sit_eaststrip.jpg', 1.0, kinds={'surface', 'curb'})
    render('dz', (-80, -70, 100, 70), 'overlay_dz_v4.jpg', 0.25, kinds={'marking'})
    print('ok')
