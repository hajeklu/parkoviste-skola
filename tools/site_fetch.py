"""Stáhne podklady pro střední zónu (LOD mid, 1,2 km) do _work/site/dl/:
DMP 1G a DMR 5G (1 m, 1200×1200, F32 TIFF) a budovy RÚIAN (vrstva 3) v bboxu.
python3 -I tools/site_fetch.py  (z kořene projektu)"""
import json, os, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, '_work', 'site', 'dl')
BBOX = (-681350, -956180, -680150, -954980)   # E0, N0, E1, N1 (S-JTSK)
UA = {'User-Agent': 'parkoviste-vizualizace/1.0'}


def get(url, path, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=180) as r:
                data = r.read()
            open(path, 'wb').write(data)
            return data
        except Exception as e:
            print('chyba', e, 'pokus', i + 1, file=sys.stderr)
            time.sleep(3 + 5 * i)
    raise SystemExit('nepodařilo se stáhnout ' + url)


def image(service, name):
    p = os.path.join(OUT, name)
    if os.path.exists(p) and os.path.getsize(p) > 100000:
        print('mám', name); return
    q = {'bbox': ','.join(map(str, BBOX)), 'bboxSR': 5514, 'imageSR': 5514, 'size': '1200,1200',
         'format': 'tiff', 'pixelType': 'F32', 'interpolation': 'RSP_BilinearInterpolation',
         'compression': 'None', 'f': 'image'}
    url = f'https://ags.cuzk.gov.cz/arcgis2/rest/services/{service}/ImageServer/exportImage?' + urllib.parse.urlencode(q)
    d = get(url, p)
    print(name, len(d), 'B')


def buildings():
    p = os.path.join(OUT, 'ruian_buildings_mid.json')
    if os.path.exists(p):
        print('mám budovy'); return
    feats = []
    off = 0
    while True:
        q = {'geometry': ','.join(map(str, BBOX)), 'geometryType': 'esriGeometryEnvelope', 'inSR': 5514,
             'spatialRel': 'esriSpatialRelIntersects', 'outFields': 'kod,cisladomovni,typstavebnihoobjektukod,zpusobvyuzitikod,pocetpodlazi,zastavenaplocha',
             'returnGeometry': 'true', 'outSR': 5514, 'f': 'json', 'resultOffset': off, 'resultRecordCount': 1000}
        url = 'https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer/3/query?' + urllib.parse.urlencode(q)
        d = json.loads(get(url, p + '.part'))
        if 'error' in d:
            raise SystemExit(json.dumps(d['error']))
        fs = d.get('features', [])
        feats += fs
        print('budovy', off, len(fs))
        if not d.get('exceededTransferLimit') or not fs:
            break
        off += len(fs)
    os.remove(p + '.part')
    json.dump({'features': feats}, open(p, 'w'))
    print('budovy celkem', len(feats))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    image('dmp1g', 'dmp1g_mid.tif')
    image('dmr5g', 'dmr5g_mid.tif')
    buildings()
