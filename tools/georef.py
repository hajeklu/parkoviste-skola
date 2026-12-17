import json, numpy as np, cv2
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
PX=0.0254/300*250  # m per px at 300 dpi, 1:250
def bluemask(path):
    a=np.array(Image.open(path).convert('RGB')).astype(np.int16)
    r,g,b=a[...,0],a[...,1],a[...,2]
    return ((b>180)&(r<90)&(g>60)&(g<200)&(b-g>60)).astype(np.uint8)
def lines():
    P=json.load(open('geo/L5.json'))
    segs=[]
    for f in P['features']:
        for r in f['geometry']['rings']:
            for i in range(len(r)-1):
                a,b=r[i],r[i+1]
                if all(abs(p[0]+680750)<75 and abs(p[1]+955575)<60 for p in (a,b)): segs.append((a,b))
    return np.array(segs)  # N,2,2
def register(path, th_lo, th_hi, out):
    M=bluemask(path)
    F=6; h,w=M.shape; M=M[:h//F*F,:w//F*F].reshape(h//F,F,w//F,F).max(axis=(1,3)).astype(np.float32)
    M=cv2.GaussianBlur(M,(0,0),1.2)
    s=PX*F
    S=lines()
    H,Wd=M.shape
    best=None
    def score(th):
        c,sn=np.cos(th),np.sin(th)
        e=S[...,0]; n=S[...,1]
        u=(c*e+sn*n)/s; v=-(-sn*e+c*n)/s
        u0=u.min(); v0=v.min()
        u-=u0; v-=v0
        CW=int(u.max())+2; CH=int(v.max())+2
        L=np.zeros((CH,CW),np.float32)
        for i in range(len(S)):
            cv2.line(L,(int(round(u[i,0])),int(round(v[i,0]))),(int(round(u[i,1])),int(round(v[i,1]))),1.0,1)
        # correlate: find shift (du,dv) so that L[v,u] matches M[v+dv,u+du]
        PH=CH+H; PW=CW+Wd
        FL=np.fft.rfft2(L,(PH,PW)); FM=np.fft.rfft2(M,(PH,PW))
        C=np.fft.irfft2(FM*np.conj(FL),(PH,PW))
        idx=np.unravel_index(np.argmax(C),C.shape)
        dv,du=idx
        if dv>PH//2: dv-=PH
        if du>PW//2: du-=PW
        return C[idx], du, dv, u0, v0
    res=[]
    for th in np.arange(th_lo,th_hi,0.5):
        sc,du,dv,u0,v0=score(np.radians(th)); res.append((sc,th,du,dv,u0,v0))
    res.sort(reverse=True); print('coarse',res[:3])
    th0=res[0][1]; res2=[]
    for th in np.arange(th0-0.5,th0+0.5,0.05):
        sc,du,dv,u0,v0=score(np.radians(th)); res2.append((sc,th,du,dv,u0,v0))
    res2.sort(reverse=True); sc,th,du,dv,u0,v0=res2[0]; print('fine',res2[:3])
    # drawing pixel (full res) U,V  -> geo: u_rot = U/F - du + u0 ; v_rot = V/F - dv + v0 ; e,n = R(th) (u_rot*s, -v_rot*s)
    t=np.radians(th); c,sn=np.cos(t),np.sin(t)
    def d2g(U,V):
        ur=(U/F-du+u0)*s; vr=-(V/F-dv+v0)*s
        return (c*ur - sn*vr, sn*ur + c*vr)
    # affine: geo = A @ [U,V,1]
    p0=d2g(0,0); px=d2g(1,0); py=d2g(0,1)
    A=[[px[0]-p0[0], py[0]-p0[0], p0[0]],[px[1]-p0[1], py[1]-p0[1], p0[1]]]
    json.dump({'theta_deg':th,'m_per_px':PX,'affine_px300_to_sjtsk':A,'score':float(sc)}, open(out,'w'), indent=1)
    print(out, A)
import sys
register(sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4])
