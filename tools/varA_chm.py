"""Odhad počtu stromů v ploše stavby varianty A z modelu výšek vegetace (DMP 1G − DMR 5G).

python3 -I tools/varA_chm.py  -> vypíše vrcholy korun > 3 m uvnitř polygonu a-clear-works
"""
import json, os
import numpy as np
import cv2
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
dmr = np.array(Image.open(os.path.join(ROOT, '_work/geo/dmr5g.tif')), np.float32)
dmp = np.array(Image.open(os.path.join(ROOT, '_work/geo/dmp1g.tif')), np.float32)
dmr2 = cv2.resize(dmr, (560, 560), interpolation=cv2.INTER_LINEAR)
chm = dmp - dmr2                      # bbox lokálně x, y -140..140, řádek 0 = sever, 0,5 m/px
D = json.load(open(os.path.join(ROOT, 'data/variantA.json')))
works = next(f['polygon'] for f in D['features'] if f['id'] == 'a-clear-works')
mask = np.zeros_like(chm, np.uint8)
pts = np.array([[(x + 140) / 0.5, (140 - y) / 0.5] for x, y in works], np.int32)
cv2.fillPoly(mask, [pts], 1)
sm = cv2.GaussianBlur(chm, (0, 0), 1.2)
mx = cv2.dilate(sm, np.ones((7, 7), np.uint8))
peaks = (sm == mx) & (sm > 3.0) & (mask > 0)
ys, xs = np.nonzero(peaks)
for r, c in zip(ys, xs):
    print('vrchol koruny x=%.1f y=%.1f výška %.1f m' % (c * 0.5 - 140 + 0.25, 140 - r * 0.5 - 0.25, sm[r, c]))
print('pokryv > 2 m uvnitř plochy: %.0f m2' % (((chm > 2) & (mask > 0)).sum() * 0.25))
