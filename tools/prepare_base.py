"""Připraví sdílené podklady: lokální souřadnice, data/base.json, assets/ (ortofoto, DEM),
_work/ rastry výkresů převedené do lokálního rámce. Spouštět: python3 -I tools/prepare_base.py
(z kořene projektu)."""
import json, os, numpy as np, cv2
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W = os.path.join(ROOT, '_work')
G = os.path.join(W, 'geo')
E0, N0, H0 = -680750.0, -955580.0, 336.0   # S-JTSK (EPSG:5514) origin + Bpv base


def loc(p):
    return [round(p[0] - E0, 3), round(p[1] - N0, 3)]


# ---------- base.json --------------------------------------------------------
P = json.load(open(os.path.join(G, 'L5.json')))
B = json.load(open(os.path.join(G, 'L3.json')))
A = json.load(open(os.path.join(G, 'L1.json')))
parcels = []
for f in P['features']:
    a = f['attributes']
    lab = ('st. ' if a['druhcislovanikod'] == 1 else '') + a['cisloparcely']
    rings = [[loc(p) for p in r] for r in f['geometry']['rings']]
    xs = [p[0] for p in rings[0]]; ys = [p[1] for p in rings[0]]
    if max(xs) < -400 or min(xs) > 400 or max(ys) < -400 or min(ys) > 400:
        continue
    parcels.append({'label': lab, 'druh_pozemku_kod': a['druhpozemkukod'],
                    'zpusob_vyuziti_kod': a.get('zpusobyvyuzitipozemku'),
                    'vymera_m2': a['vymeraparcely'], 'rings': rings})
addr = {}
for f in A['features']:
    a = f['attributes']
    addr[a.get('stavebniobjekt')] = {'cp': a.get('cislodomovni'), 'pt': loc((f['geometry']['x'], f['geometry']['y']))}
buildings = []
for f in B['features']:
    a = f['attributes']
    ad = addr.get(a['kod'])
    buildings.append({'ruian_kod': a['kod'], 'cp': a.get('cisladomovni') or (ad or {}).get('cp'),
                      'typ_kod': a.get('typstavebnihoobjektukod'), 'zpusob_vyuziti_kod': a.get('zpusobvyuzitikod'),
                      'podlazi': a.get('pocetpodlazi'), 'zastavena_plocha': a.get('zastavenaplocha'),
                      'rings': [[loc(p) for p in r] for r in f['geometry']['rings']]})
base = {
    'crs': 'S-JTSK / Krovak East North (EPSG:5514), výšky Bpv',
    'origin': {'E': E0, 'N': N0, 'H': H0},
    'axes': 'local x = E - E0 (východ), local y = N - N0 (sever); three.js: X = x, Y = H - H0, Z = -y',
    'parcels': parcels, 'buildings': buildings,
}
json.dump(base, open(os.path.join(ROOT, 'data', 'base.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print('base.json', len(parcels), 'parcels', len(buildings), 'buildings')

# ---------- DEM + ortho LODs -> assets ----------------------------------------
LODS = {  # name: (bbox E0,N0,E1,N1 in S-JTSK, dem file, ortho file, ortho out size)
    'near': ((-680890, -955720, -680610, -955440), 'dmr5g.tif', 'ortho_4096.jpg', 4096),
    'mid': ((-681350, -956180, -680150, -954980), 'dmr_mid.tif', 'ortho_mid.jpg', 2048),
    'far': ((-686750, -961580, -674750, -949580), 'dmr_far.tif', 'ortho_far.jpg', 2048),
    'hor': ((-695750, -970580, -665750, -940580), 'dmr_hor.tif', 'ortho_hor.jpg', 1024),
}
meta = {}
for name, (bb, dem, ort, osz) in LODS.items():
    a = np.array(Image.open(os.path.join(G, dem)), dtype=np.float32)
    nod = a < -1000
    if nod.any():   # Polsko (mimo ČR) nemá DMR: dopočítat hladce z okolí
        lo, hi = a[~nod].min(), a[~nod].max()
        u8 = np.zeros(a.shape, np.uint16)
        u8[~nod] = ((a[~nod] - lo) / (hi - lo) * 65535).astype(np.uint16)
        f = cv2.inpaint(((u8 / 257).astype(np.uint8)), nod.astype(np.uint8), 15, cv2.INPAINT_TELEA).astype(np.float32)
        f = cv2.GaussianBlur(f, (0, 0), 6)
        a[nod] = lo + f[nod] / 255.0 * (hi - lo)
    (a - H0).astype('<f4').tofile(os.path.join(ROOT, 'assets', f'dem_{name}.bin'))
    im = Image.open(os.path.join(G, ort)).convert('RGB')
    o = np.array(im)
    white = (o.min(axis=2) > 245)
    if white.mean() > 0.01:  # vyplnit prázdné (Polsko) rozmazanou krajinou z okolí
        o2 = cv2.inpaint(o, white.astype(np.uint8), 25, cv2.INPAINT_TELEA)
        o2 = cv2.GaussianBlur(o2, (0, 0), 12)
        o[white] = o2[white]
        im = Image.fromarray(o)
    im = im.resize((osz, osz), Image.LANCZOS)
    im.save(os.path.join(ROOT, 'assets', f'ortho_{name}.jpg'), quality=86, optimize=True, progressive=True)
    if name == 'near':
        im.resize((2048, 2048), Image.LANCZOS).save(os.path.join(ROOT, 'assets', 'ortho_near_2k.jpg'), quality=86, optimize=True, progressive=True)
    meta[name] = {'x0': bb[0] - E0, 'y0': bb[1] - N0, 'x1': bb[2] - E0, 'y1': bb[3] - N0,
                  'dem': f'assets/dem_{name}.bin', 'dem_w': a.shape[1], 'dem_h': a.shape[0],
                  'dem_note': 'float32 LE, row 0 = sever (y1), hodnoty = H - H0, středy pixelů',
                  'ortho': f'assets/ortho_{name}.jpg'}
json.dump(meta, open(os.path.join(ROOT, 'data', 'terrain.json'), 'w'), indent=1)
print('terrain LODs', list(meta))

# ---------- výkresy a ortofoto v lokálním rámci (jen _work, nepublikovat) ------------
RES = 0.03                       # m / px
LX0, LX1, LY0, LY1 = -80.0, 75.0, -70.0, 50.0   # lokální výřez (x vých., y sever)
OW, OH = int((LX1 - LX0) / RES), int((LY1 - LY0) / RES)
# lokální px (c,r) -> lokální (x,y): x = LX0 + c*RES, y = LY1 - r*RES
L2loc = np.array([[RES, 0, LX0], [0, -RES, LY1], [0, 0, 1]])
loc2L = np.linalg.inv(L2loc)
for nm in ('sit', 'dz'):
    gj = json.load(open(os.path.join(W, 'pdf', f'georef_{nm}.json')))
    A2 = np.vstack([np.array(gj['affine_px300_to_sjtsk']), [0, 0, 1]])
    toLoc = np.array([[1, 0, -E0], [0, 1, -N0], [0, 0, 1]])
    M = (loc2L @ toLoc @ A2)[:2]
    d = cv2.imread(os.path.join(W, 'pdf', f'{nm}_300.png'))
    w = cv2.warpAffine(d, M, (OW, OH), flags=cv2.INTER_AREA, borderValue=(255, 255, 255))
    cv2.imwrite(os.path.join(W, f'{nm}_local.png'), w)
orth = cv2.imread(os.path.join(G, 'ortho_4096.jpg'))
s = 4096 / 280.0  # px/m, near bbox local x -140..140, y -140..140
Mo = np.array([[1 / (RES * s) * 0 + RES * s, 0, (LX0 + 140) * s], [0, RES * s, (140 - LY1) * s]])  # local px -> ortho px
w = cv2.warpAffine(orth, Mo, (OW, OH), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
cv2.imwrite(os.path.join(W, 'ortho_local.png'), w)
json.dump({'res_m_per_px': RES, 'x0': LX0, 'x1': LX1, 'y0': LY0, 'y1': LY1, 'width': OW, 'height': OH,
           'px_to_local': 'x = x0 + col*res ; y = y1 - row*res'},
          open(os.path.join(W, 'local_raster.json'), 'w'), indent=1)
print('local rasters', OW, OH)
