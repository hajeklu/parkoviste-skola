"""Plán okolí pro návrháře: ortofoto + parcely + budovy RÚIAN + mřížka v lokálních metrech -> _work/site_plan*.jpg"""
import json, cv2, numpy as np, os
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L=json.load(open(f'{R}/_work/local_raster.json')); res=L['res_m_per_px']; x0=L['x0']; y1=L['y1']
img=cv2.imread(f'{R}/_work/ortho_local.png')
def px(p): return (int(round((p[0]-x0)/res)), int(round((y1-p[1])/res)))
base=json.load(open(f'{R}/data/base.json'))
for x in range(int(L['x0']), int(L['x1'])+1, 5):
    c=px((x,0))[0]; cv2.line(img,(c,0),(c,img.shape[0]),(0,255,255) if x%10==0 else (0,200,200),2 if x%10==0 else 1)
    if x%10==0: cv2.putText(img,str(x),(c+4,40),0,1.3,(0,255,255),3)
for y in range(int(L['y0']), int(L['y1'])+1, 5):
    r=px((0,y))[1]; cv2.line(img,(0,r),(img.shape[1],r),(0,255,255) if y%10==0 else (0,200,200),2 if y%10==0 else 1)
    if y%10==0: cv2.putText(img,str(y),(6,r-6),0,1.3,(0,255,255),3)
for p in base['parcels']:
    for ring in p['rings']:
        cv2.polylines(img,[np.array([px(q) for q in ring],np.int32)],True,(255,160,0),3)
    r=ring=p['rings'][0]; cx=sum(q[0] for q in r)/len(r); cy=sum(q[1] for q in r)/len(r); c=px((cx,cy))
    if 0<c[0]<img.shape[1] and 0<c[1]<img.shape[0]: cv2.putText(img,p['label'],c,0,1.4,(255,255,255),6); cv2.putText(img,p['label'],c,0,1.4,(200,80,0),3)
for b in base['buildings']:
    for ring in b['rings']:
        cv2.polylines(img,[np.array([px(q) for q in ring],np.int32)],True,(60,60,255),3)
cv2.imwrite(f'{R}/_work/site_plan.jpg', cv2.resize(img,(2400,int(2400*img.shape[0]/img.shape[1]))),[cv2.IMWRITE_JPEG_QUALITY,85])
# detail kolem školy x -35..55, y -30..50
c0=px((-35,50)); c1=px((55,-30)); d=img[c0[1]:c1[1], c0[0]:c1[0]]
cv2.imwrite(f'{R}/_work/site_plan_detail.jpg', cv2.resize(d,(1800,int(1800*d.shape[0]/d.shape[1]))),[cv2.IMWRITE_JPEG_QUALITY,88])
print('ok')
