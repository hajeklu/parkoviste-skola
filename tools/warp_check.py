import json, numpy as np, cv2, sys
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
X0,Y0,X1,Y1=-680890,-955720,-680610,-955440
src, gj, out = sys.argv[1], sys.argv[2], sys.argv[3]
A=np.array(json.load(open(gj))['affine_px300_to_sjtsk'])
orth=cv2.imread('geo/ortho_4096.jpg'); N=orth.shape[0]; s=N/(X1-X0)
# geo->ortho px: x=(e-X0)*s, y=(Y1-n)*s ; compose with drawing px->geo
G=np.array([[s,0,-X0*s],[0,-s,Y1*s],[0,0,1]])
A3=np.vstack([A,[0,0,1]])
Mx=(G@A3)[:2]
d=cv2.imread(src)
w=cv2.warpAffine(d,Mx,(N,N),flags=cv2.INTER_AREA,borderValue=(255,255,255))
mask=(w.sum(axis=2)<740)
blend=orth.copy(); blend[mask]=(0.55*w[mask]+0.45*orth[mask]).astype(np.uint8)
P=json.load(open('geo/L5.json'))
for f in P['features']:
    for r in f['geometry']['rings']:
        pts=np.array([[(p[0]-X0)*s,(Y1-p[1])*s] for p in r],np.int32)
        cv2.polylines(blend,[pts],False,(255,255,0),2)
c=blend[1200:2900,1100:3000]
cv2.imwrite(out, cv2.resize(c,(1600,int(1600*c.shape[0]/c.shape[1]))), [cv2.IMWRITE_JPEG_QUALITY,88])
