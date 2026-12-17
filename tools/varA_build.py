"""Varianta A (architektonická studie 12/2026) -> data/variantA.json.

Geometrie je odečtená z výkresů architektonického řešení a dopravního značení v pixelech
rastru 300 dpi (_work/pdf/sit_300.png, U doprava = podél silnice k Dolní Řasnici, V dolů = od školy
k silnici). Měřítko 1:250 -> 1 px = 0,021167 m. Převod do lokálních souřadnic přes afinní registraci
_work/pdf/georef_sit.json (tools/varA_util.py). Hrany ploch = osy obrubníků, aby plochy navazovaly bez mezer.

Měření (červené čáry, výplně, kóty) jsou popsaná u konstant; ověření překryvem: tools/varA_overlay.py.
python3 -I tools/varA_build.py
"""
import json, math, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from varA_util import A, PX, W, px2loc, loc2px

# ---------------------------------------------------------------- pomocné funkce
def P(u, v):
    x, y = px2loc(u, v)
    return [round(float(x), 2), round(float(y), 2)]


def poly(pts):
    out = []
    for u, v in pts:
        p = P(u, v)
        if not out or abs(out[-1][0] - p[0]) + abs(out[-1][1] - p[1]) > 0.005:
            out.append(p)
    if len(out) > 2 and abs(out[0][0] - out[-1][0]) + abs(out[0][1] - out[-1][1]) < 0.005:
        out.pop()
    return out


def rect(u0, v0, u1, v1):
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


def arc(cu, cv, r, a0, a1, step=7.5):
    """Oblouk v pixelech výkresu (úhel 0 = +U, 90 = +V, tj. dolů)."""
    n = max(2, int(math.ceil(abs(a1 - a0) / step)) + 1)
    return [(cu + r * math.cos(math.radians(a)), cv + r * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n)]


def hdg(du, dv):
    """Azimut (0 = sever, po směru hod. ručiček) směru (du, dv) ve výkresu."""
    dx = A[0, 0] * du + A[0, 1] * dv
    dy = A[1, 0] * du + A[1, 1] * dv
    return round(math.degrees(math.atan2(dx, dy)) % 360, 1)


H_E = hdg(1, 0)    # podél silnice k Dolní Řasnici (SV)
H_W = hdg(-1, 0)   # podél silnice k Frýdlantu (JZ)
H_N = hdg(0, -1)   # kolmo od silnice ke škole (SZ)
H_S = hdg(0, 1)    # kolmo ke silnici (JV)


def ring_area(p):
    a = 0.0
    for i in range(len(p)):
        x1, y1 = p[i]; x2, y2 = p[(i + 1) % len(p)]
        a += x1 * y2 - x2 * y1
    return abs(a) / 2


# ---------------------------------------------------------------- změřené linie (px výkresu)
# parkoviště: osy obrubníků 150 mm (dvojitá červená čára) a vnější hrana zeleného pásu (nová hrana)
U_OUT_L, V_OUT_T, U_OUT_R = 1060.5, 1178.5, 1604.0     # vnější hrana zeleně (cca 0,4 m za obrubníkem)
U_CURB_L, V_CURB_T, U_CURB_R = 1081.0, 1199.0, 1584.0  # osy obrubníků 150 mm
U_AS = 1370.5                                          # hranice ulička / stání (obrubník 100 mm, zapuštěný)
V_ST1_B = 2090.0                                       # spodní hrana stání č. 1 (= horní hrana ostrůvku)
DIV = [1332.5 + 118.0 * k for k in range(6)]           # osy dělicích pruhů (rozteč 118 px = 2,50 m)
DIV_HW = 6.0                                           # polovina šířky dělicího pruhu (0,25 m)
R5_C, R5_R, R5_RO = (843.0, 2100.0), 238.0, 217.5      # oblouk R 5,00 vjezdu: osa obrubníku / vnější hrana zeleně
# silnice (vozovka beze změny), nová severní obruba
V_ROAD_N = 2292.5                                      # osa obrubníku podél silnice od ostrůvku po konec úprav
ROAD_CURB_ENTR = [(877, 2339), (900, 2339), (940, 2338), (980, 2337), (1020, 2335), (1060, 2332), (1100, 2329),
                  (1140, 2324.5), (1180, 2320.5), (1220, 2316.5), (1260, 2313), (1300, 2309), (1340, 2304.5),
                  (1380, 2301), (1420, 2297), (1450, 2294), (1465.5, 2293)]
ISL_C, ISL_R = (1465.5, 2198.5), 94.5                  # roh ostrůvku R 2,00 (osa obrubníku)
# esovitý náběh zálivu K+R č. 9 (od silnice nahoru k obrubníku chodníku), osa obrubníku
SC = [(1490, 2292.5), (1497, 2290), (1506.5, 2284), (1513, 2278), (1518, 2272), (1521.5, 2266), (1524.5, 2260),
      (1527, 2254), (1529.5, 2248), (1532.5, 2242), (1535, 2236), (1538, 2230), (1540.5, 2224), (1543, 2218),
      (1545.5, 2212), (1548.5, 2206), (1551, 2200), (1556.5, 2194), (1563, 2189), (1575, 2186)]
V_KR_T = 2186.0                                        # osa obrubníku mezi chodníkem a zálivy K+R
U_KR_DIV = (1873.0, 1883.0)                            # dělicí pruh mezi zálivy č. 9 a 8
# konec zálivu č. 8 (R 1,00), shora dolů
BD = [(2186, 2186), (2194, 2187), (2199, 2191), (2203.5, 2197), (2207.5, 2205), (2212, 2215), (2216.5, 2225),
      (2221, 2235), (2225.5, 2245), (2229.5, 2255), (2234.5, 2265), (2240.5, 2275), (2246, 2282), (2253, 2289),
      (2262, 2292.5)]
V_SW_T = 2094.0                                        # horní hrana chodníku (obrubník 50 mm u zeleně)
V_GR_O = 2083.5                                        # vnější hrana zeleného pásu nad chodníkem
U_GR_E = 2742.5                                        # konec zeleného pásu (stávající oplocení cesty ke vchodu)
# nástupiště přechodu (sever) a zásobovací vjezd
U_SIG = (2676.0, 2714.0)                               # signální pás 0,80 m
U_SM_L, U_SM_R = 2663.0, 2727.0                        # hladké pásy podél signálního pásu
V_TB = (2094.0, 2132.5)                                # horní varovný pás (hranice se sjezdem)
V_TB2 = 2147.0                                         # konec hladkého pásu pod horním varovným pásem
U_DRIVE = 2778.0                                       # začátek sjezdu (levý sloupek brány)
U_GATE = (2778.0, 2967.0)                              # brána 4,00 m
U_END = 2978.5                                         # východní hranice úprav u brány
V_SM_B = 2257.0                                        # hladký pás před varovným pásem
V_WB = 2269.5                                          # varovný pás u obruby (0,40 m)
U_WB0 = 2591.5                                         # začátek snížené obruby / varovného pásu
U_SM_B0 = 2582.0
V_RAIL = 2272.3
# zebra přechodu V 7a 3,00 m mezi vodicími čarami
U_ZEB, V_ZEB = 2695.0, (2307.5, 2567.5)
# vodicí čáry V 4 (bílé, dle obou výkresů studie)
V4_N = [[(80, 2347), (500, 2351), (840, 2354.5), (900, 2354.5), (980, 2352.5), (1020, 2350.5), (1060, 2347.5),
         (1100, 2344), (1140, 2340), (1180, 2336), (1220, 2332), (1260, 2328), (1300, 2324), (1340, 2320),
         (1380, 2316), (1420, 2312), (1460, 2308.5), (1500, 2307.5), (2610, 2307.5)],
        [(2775, 2307.5), (4890, 2307.5)]]
V4_S = [[(80, 2559.5), (500, 2564), (840, 2567), (2610, 2567.5)], [(2775, 2567.5), (4890, 2567.5)]]
# pás podél silnice východně od brány (0,62 m mezi novou obrubou a stávající hranou asfaltu)
V_EXIST = lambda u: 2252.5 + 0.01333 * (u - 3000.0)   # stávající hrana asfaltu (černá čára)
U_OLDSJ = (3548.0, 3762.0)                             # stávající sjezd s bránou (ponechán), snížená obruba
U_E_END = 4010.0                                       # konec nové obruby, R 0,50 na stávající hranu
# jižní nástupiště a související chodník dle ÚP
U_NECK = (2625.0, 2765.0)
V_S_EDGE = 2580.0                                      # jižní hrana vozovky
V_S_WB = 2605.5                                        # konec varovného pásu (0,40 m)
V_S_SM = 2618.0
U_S_SM = (2661.0, 2728.0)
REL_T = [(100, 2698.5), (300, 2700), (600, 2702), (900, 2705), (1200, 2707), (1500, 2710), (1800, 2712.5),
         (2100, 2715), (2400, 2717), (2661, 2717), (2728, 2717), (2900, 2717), (3200, 2717.5), (3600, 2718),
         (4000, 2717.5), (4400, 2716), (4800, 2712), (4880, 2711)]
REL_B = [(u, v + 0) for u, v in [(100, 2795.5), (300, 2797), (600, 2799), (900, 2801), (1200, 2804), (1500, 2807),
                                  (1800, 2809), (2100, 2812), (2400, 2814), (2661, 2814), (2728, 2814), (2900, 2814),
                                  (3200, 2814), (3600, 2814.5), (4000, 2814), (4400, 2813), (4800, 2809), (4880, 2808)]]

# ---------------------------------------------------------------- prvky
F = []


def add(f):
    F.append(f)
    return f


def surf(id_, pts, material, **kw):
    f = {'id': id_, 'kind': 'surface', 'material': material, 'polygon': poly(pts)}
    f.update(kw)
    return add(f)


def text_poly(pos, heading, h, w):
    """Obdélník nápisu: h ve směru heading (výška písmen), w napříč."""
    a = math.radians(heading)
    ux, uy = math.sin(a), math.cos(a)          # nahoru (heading)
    rx, ry = uy, -ux                           # vpravo
    return [[round(pos[0] + sx * rx * w / 2 + sy * ux * h / 2, 2), round(pos[1] + sx * ry * w / 2 + sy * uy * h / 2, 2)]
            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def curb(id_, pts, width, height, **kw):
    f = {'id': id_, 'kind': 'curb', 'line': poly(pts) if len(pts) > 2 else [P(*pts[0]), P(*pts[1])],
         'width': width, 'height': height}
    f.update(kw)
    return add(f)


# Náběhy (surface.ramp): offset se mění lineárně podél osy from → to, mimo úsečku zůstává krajní hodnota.
# Studie kreslí sníženou obrubu (+2 cm) s varovným a hladkým pásem, sklon náběhu neuvádí (předpoklad vizualizace).
# 0,03 = horní hrana snížené obruby (výška 0,02 nad vozovkou s offsetem 0,01).
CURB_LOW_TOP = 0.03


def ramp_v(u, v0, v1, o0, o1):
    """Náběh kolmo k silnici ve sloupci U výkresu: offset o0 na V = v0 -> o1 na V = v1."""
    return {'from': P(u, v0), 'to': P(u, v1), 'offset_from': o0, 'offset_to': o1}


def ramp_u(u0, u1, v, o0, o1):
    """Náběh podél silnice: offset o0 na U = u0 -> o1 na U = u1."""
    return {'from': P(u0, v), 'to': P(u1, v), 'offset_from': o0, 'offset_to': o1}


# --- parkoviště zaměstnanců -------------------------------------------------
isl_arc_aisle = arc(*ISL_C, ISL_R, 180, 100)
r5_aisle = arc(*R5_C, R5_R, 82, 0)
road_part = [p for p in reversed(ROAD_CURB_ENTR) if p[0] <= 1449]
surf('a-park-aisle', [(U_CURB_L, V_CURB_T), (U_AS, V_CURB_T), (U_AS, ISL_C[1])] + isl_arc_aisle + road_part + r5_aisle,
     'paving-perm-anthracite', note='Parkoviště – ulička 6,0 m a vjezd, vsakovací dlažba 200×200 antracit (spára 10 mm)')

stall_edges = [V_CURB_T]
for c in DIV:
    stall_edges += [c - DIV_HW, c + DIV_HW]
stall_edges.append(V_ST1_B)
# stall_edges: [top7, d0a, d0b, d1a, d1b, ..., d5a, d5b, bottom1]
for i in range(7):
    num = 7 - i
    v0, v1 = stall_edges[2 * i], stall_edges[2 * i + 1]
    if num == 1:
        surf('a-stall-1', rect(U_AS, v0, U_CURB_R, v1), 'paving-anthracite-smooth',
             note='Stání č. 1 vyhrazené pro osobu se zdravotním postižením, hladká dlažba antracit, 3,50 m')
    else:
        surf('a-stall-%d' % num, rect(U_AS, v0, U_CURB_R, v1), 'paving-perm-grey',
             note='Stání č. %d (2,50 × 4,50 m + 0,50 m přesah), vsakovací dlažba šedá' % num)
for k, c in enumerate(DIV):
    surf('a-stall-divider-%d' % (k + 1), rect(U_AS, c - DIV_HW, U_CURB_R, c + DIV_HW), 'paving-perm-red',
         note='Dělicí pruh stání, vsakovací dlažba červená')

green = ([(798, R5_C[1] + R5_RO), (R5_C[0], R5_C[1] + R5_RO)] + arc(*R5_C, R5_RO, 90, 0) +
         [(U_OUT_L, V_OUT_T), (U_OUT_R, V_OUT_T), (U_OUT_R, V_GR_O), (U_GR_E, V_GR_O), (U_GR_E, V_SW_T),
          (U_CURB_R, V_SW_T), (U_CURB_R, V_CURB_T), (U_CURB_L, V_CURB_T)] + arc(*R5_C, R5_R, 0, 90) +
         [(798, R5_C[1] + R5_R)])
surf('a-green-park', green, 'grass', note='Nový zelený pás kolem parkoviště a podél chodníku (městská zeleň)')

# --- chodník 2,0 m, ostrůvek u vjezdu, přístup ze stání č. 1 ---------------
ACC = (1416.0, 1633.0, 2127.0)          # hladká plocha přístupu ze stání č. 1 (snížená obruba)
ACC_T = (1428.5, 1620.5, 2095.5, 2113.5)  # varovný pás 0,40 m
sidewalk = ([(U_AS, V_ST1_B), (ACC[0], V_ST1_B), (ACC[0], ACC[2]), (ACC[1], ACC[2]), (ACC[1], V_SW_T),
             (U_SM_L, V_SW_T), (U_SM_L, V_SM_B), (U_SM_B0, V_SM_B), (U_SM_B0, V_WB), (U_WB0, V_WB),
             (U_WB0, V_ROAD_N)] + list(reversed(BD)) + [(1575, V_KR_T)] + list(reversed(SC))[1:] +
            [(ISL_C[0], 2293)] + arc(*ISL_C, ISL_R, 90, 180))
surf('a-sidewalk', sidewalk, 'paving-sidewalk-grey',
     note='Nový chodník 2,0 m podél školy a ostrůvek u vjezdu, betonová dlažba 200×100 šedá')
# náběh od snížené obruby stání č. 1 (V_ST1_B) na výšku chodníku na horní hraně hladké plochy (ACC[2])
RAMP_ACC = ramp_v((ACC[0] + ACC[1]) / 2, V_ST1_B, ACC[2], CURB_LOW_TOP, 0.14)
surf('a-access-st1', [(ACC[0], V_ST1_B), (U_CURB_R, V_ST1_B), (U_CURB_R, V_SW_T), (ACC[1], V_SW_T), (ACC[1], ACC[2]),
                      (ACC[0], ACC[2])], 'paving-sidewalk-smooth', offset=0.08, ramp=RAMP_ACC,
     holes=[poly(rect(ACC_T[0], ACC_T[2], ACC_T[1], ACC_T[3]))],
     note='Bezbariérový přístup ze stání č. 1 na chodník (snížená obruba), dlažba bez zkosených hran; '
          'sklon náběhu je předpoklad vizualizace')
surf('a-access-st1-tactile', rect(ACC_T[0], ACC_T[2], ACC_T[1], ACC_T[3]), 'paving-tactile-red', offset=0.04, ramp=RAMP_ACC,
     note='Varovný pás u snížené obruby')

# --- zálivy K+R -------------------------------------------------------------
surf('a-kr-9', [(1575, V_KR_T), (U_KR_DIV[0], V_KR_T), (U_KR_DIV[0], V_ROAD_N)] + SC[:-1], 'paving-perm-grey',
     note='Podélné stání K+R č. 9 (7,75 × 2,25 m), vsakovací dlažba šedá')
surf('a-kr-divider', rect(U_KR_DIV[0], V_KR_T, U_KR_DIV[1], V_ROAD_N), 'paving-perm-red', note='Dělicí pruh mezi zálivy K+R')
surf('a-kr-8', [(U_KR_DIV[1], V_KR_T)] + BD + [(U_KR_DIV[1], V_ROAD_N)], 'paving-perm-grey',
     note='Podélné stání K+R č. 8 (7,75 × 2,25 m), vsakovací dlažba šedá')

# --- nástupiště přechodu (sever) a zásobovací vjezd -------------------------
LO = 0.145   # o centimetr nad chodníkem: plochy leží i přes jižní konec stávající cesty ke vchodu
surf('a-cross-n-top-tactile', rect(U_SIG[1], V_TB[0], U_END, V_TB[1]), 'paving-tactile-red', offset=LO,
     note='Varovný pás na rozhraní pěší plochy a zásobovacího sjezdu')
surf('a-cross-n-cap', rect(U_SIG[0], V_TB[0], U_SIG[1], V_TB[1]), 'paving-sidewalk-smooth', offset=LO)
surf('a-cross-n-smooth-l', rect(U_SM_L, V_SW_T, U_SIG[0], V_SM_B), 'paving-sidewalk-smooth', offset=LO)
surf('a-cross-n-signal', rect(U_SIG[0], V_TB[1], U_SIG[1], V_SM_B), 'paving-tactile-red', offset=LO,
     note='Signální pás přechodu 0,80 m')
# náběh nástupiště: od snížené obruby (V_ROAD_N) přes varovný a hladký pás na výšku nástupiště (V_SM_B)
RAMP_N = ramp_v(U_ZEB, V_ROAD_N, V_SM_B, CURB_LOW_TOP, LO)
surf('a-cross-n-signal-low', rect(U_SIG[0], V_SM_B, U_SIG[1], V_WB), 'paving-tactile-red', offset=0.08, ramp=RAMP_N)
surf('a-cross-n-smooth-r', rect(U_SIG[1], V_TB[1], U_SM_R, V_SM_B), 'paving-sidewalk-smooth', offset=LO)
surf('a-cross-n-smooth-t', rect(U_SM_R, V_TB[1], U_END, V_TB2), 'paving-sidewalk-smooth', offset=LO)
surf('a-cross-n-walk', rect(U_SM_R, V_TB2, U_DRIVE, V_SM_B), 'paving-sidewalk-grey', offset=LO)
surf('a-supply-drive', rect(U_DRIVE, V_TB2, U_END, V_SM_B), 'paving-drive-anthracite', offset=LO,
     note='Zásobovací sjezd za elektrickou bránou, dlažba 200×100 antracit')
surf('a-cross-n-smooth-b1', rect(U_SM_B0, V_SM_B, U_SIG[0], V_WB), 'paving-sidewalk-smooth', offset=0.08, ramp=RAMP_N)
surf('a-cross-n-smooth-b2', rect(U_SIG[1], V_SM_B, U_END, V_WB), 'paving-sidewalk-smooth', offset=0.08, ramp=RAMP_N)
surf('a-cross-n-warning', rect(U_WB0, V_WB, U_END, V_ROAD_N), 'paving-tactile-red', offset=0.04, ramp=RAMP_N,
     note='Varovný pás 0,40 m podél snížené obruby přechodu a vjezdu; sklon náběhu je předpoklad vizualizace')

# --- pás podél silnice východně od brány (zúžení vozovky na ~6 m) -----------
# U ponechaného sjezdu je obruba snížená a ve výkresu jsou po obou stranách náběhové obrubníky (klíny ≈ 1,0 m = 48 px):
# pásy podél silnice v nich klesají z výšky chodníku na úroveň sjezdu, plocha před sjezdem stoupá jen mírně ke stávajícímu
# betonu sjezdu (offset 0,03 v site.json), aby vozidla nepřejížděla hrb.
U_TRANS = 48.0
OSJ_TOP = 0.05
RAMP_E1 = ramp_u(U_OLDSJ[0] - U_TRANS, U_OLDSJ[0], V_ROAD_N, 0.14, 0.04)
RAMP_E2 = ramp_u(U_OLDSJ[1] + U_TRANS, U_OLDSJ[1], V_ROAD_N, 0.14, 0.04)
RAMP_OSJ = ramp_v((U_OLDSJ[0] + U_OLDSJ[1]) / 2, V_ROAD_N, 2253.0, CURB_LOW_TOP, OSJ_TOP)
e1 = [(U_END, V_EXIST(U_END)), (U_OLDSJ[0], V_EXIST(U_OLDSJ[0])), (U_OLDSJ[0], V_ROAD_N), (U_END, V_ROAD_N)]
surf('a-strip-east-1', e1, 'paving-sidewalk-smooth', ramp=RAMP_E1,
     note='Zpevněný pás 0,6 m mezi novou obrubou a stávající hranou vozovky (vozovka zúžena na ~6 m)')
r05 = arc(U_E_END, V_ROAD_N - 23.6, 23.6, 90, 0, step=15)
e2 = [(U_OLDSJ[1], V_EXIST(U_OLDSJ[1])), (U_E_END + 23.6, V_EXIST(U_E_END + 23.6))] + list(reversed(r05)) + \
     [(U_OLDSJ[1], V_ROAD_N)]
surf('a-strip-east-2', e2, 'paving-sidewalk-smooth', ramp=RAMP_E2)
# Pruh mezi stávající hranou vozovky (V_EXIST) a stávajícím plotem studie neřeší. Plot v site.json je podle ortofota
# ≈ 0,2 m dál od silnice než ve výkresu (V ≈ 2225–2238 px), takže by za novým pásem zůstal ≈ 0,6 m široký pruh
# asfaltu ve výšce vozovky („příkop“). Vizualizace ho doplňuje dlažbou ve výšce pásu, 2 px pod plot (předpoklad);
# do výměr zpevněných ploch se nepočítá.
_SITE_F = {f['id']: f for f in json.load(open(W('data/site.json')))['features']}


def fence_v(fid, u, seg=0):
    (u1, v1), (u2, v2) = [loc2px(*p[:2]) for p in _SITE_F[fid]['line'][seg:seg + 2]]
    return float(v1 + (u - u1) * (v2 - v1) / (u2 - u1))


ASSUMED = set()   # plochy doplněné vizualizací mimo studii: nepočítají se do výměr ani ceny
U_E2_END = U_E_END + 23.6
eb1 = [(U_END, fence_v('fence-school-road-east', U_END) - 2), (U_OLDSJ[0], fence_v('fence-school-road-east', U_OLDSJ[0]) - 2),
       (U_OLDSJ[0], V_EXIST(U_OLDSJ[0])), (U_END, V_EXIST(U_END))]
eb2 = [(U_OLDSJ[1], fence_v('fence-school-ne', U_OLDSJ[1]) - 2), (U_E2_END, fence_v('fence-school-ne', U_E2_END) - 2),
       (U_E2_END, V_EXIST(U_E2_END)), (U_OLDSJ[1], V_EXIST(U_OLDSJ[1]))]
for id_, pts, rmp in (('a-strip-east-back-1', eb1, RAMP_E1), ('a-strip-east-back-2', eb2, RAMP_E2)):
    surf(id_, pts, 'paving-sidewalk-smooth', ramp=rmp,
         note='Pruh mezi novým pásem a stávajícím plotem: studie ho neřeší, ve vizualizaci doplněný ve výšce chodníku (předpoklad)')
    ASSUMED.add(id_)
surf('a-oldsjezd-smooth', rect(U_OLDSJ[0], 2253.0, U_OLDSJ[1], V_WB), 'paving-sidewalk-smooth', offset=0.08, ramp=RAMP_OSJ,
     note='Před ponechaným stávajícím sjezdem (sklon náběhu je předpoklad vizualizace)')
surf('a-oldsjezd-warning', rect(U_OLDSJ[0], V_WB, U_OLDSJ[1], V_ROAD_N), 'paving-tactile-red', offset=0.04, ramp=RAMP_OSJ,
     note='Varovný pás u snížené obruby stávajícího sjezdu')

# --- jižní nástupiště přechodu, dopojení na související chodník -------------
# Sníženo je jen u obruby (a-curb-crossing-s +2 cm). Varovný a hladký pás tvoří náběh od obruby na výšku navazujícího
# chodníku (výchozí offset dlažby 0,14, V_S_SM); vše dál má jednu výšku, aby nástupiště nebylo schodovitou deskou.
S_LO = 0.14
RAMP_S = ramp_v(U_ZEB, V_S_EDGE, V_S_SM, CURB_LOW_TOP, S_LO)
surf('a-cross-s-warning', rect(U_NECK[0], V_S_EDGE, U_NECK[1], V_S_WB), 'paving-tactile-red', offset=0.04, ramp=RAMP_S,
     note='Varovný pás jižního nástupiště; sklon náběhu je předpoklad vizualizace')
surf('a-cross-s-smooth-b1', rect(U_NECK[0], V_S_WB, U_SIG[0], V_S_SM), 'paving-sidewalk-smooth', offset=S_LO, ramp=RAMP_S)
surf('a-cross-s-smooth-b2', rect(U_SIG[1], V_S_WB, U_NECK[1], V_S_SM), 'paving-sidewalk-smooth', offset=S_LO, ramp=RAMP_S)
surf('a-cross-s-signal-low', rect(U_SIG[0], V_S_WB, U_SIG[1], V_S_SM), 'paving-tactile-red', offset=S_LO, ramp=RAMP_S)
surf('a-cross-s-walk-w', rect(U_NECK[0], V_S_SM, U_S_SM[0], 2717.0), 'paving-sidewalk-grey', offset=S_LO)
surf('a-cross-s-walk-e', rect(U_S_SM[1], V_S_SM, U_NECK[1], 2717.0), 'paving-sidewalk-grey', offset=S_LO)
surf('a-cross-s-smooth-l', rect(U_S_SM[0], V_S_SM, U_SIG[0], 2717.0), 'paving-sidewalk-smooth', offset=S_LO)
surf('a-cross-s-smooth-r', rect(U_SIG[1], V_S_SM, U_S_SM[1], 2717.0), 'paving-sidewalk-smooth', offset=S_LO)
surf('a-cross-s-signal', rect(U_SIG[0], V_S_SM, U_SIG[1], 2717.0), 'paving-tactile-red', offset=S_LO,
     note='Signální pás jižního nástupiště')
surf('a-cross-s-green-w', [(2625, 2581), (2582, 2624), (2582, 2655), (2625, 2697)], 'grass',
     note='Zelená plocha u nástupiště (dle výkresu)')
surf('a-cross-s-green-e', [(2765, 2581), (2808, 2624), (2808, 2655), (2765, 2697)], 'grass')
# související stavba (orientační poloha dle ÚP): jeden prvek = jeden automatický popisek; v místě nástupiště otvor,
# do něj pokračuje signální pás a hladké pásy přechodu (ve výkresu kreslené až k vnější hraně chodníku)
surf('a-related-sidewalk', REL_T + list(reversed(REL_B)), 'paving-sidewalk-grey', status='related',
     holes=[poly(rect(U_S_SM[0], 2717.0, U_S_SM[1], 2814.0))],
     label='Nový chodník dle ÚP (související stavba, orientačně)',
     note='Související stavba dle ÚP: nový chodník na jižní straně silnice, orientační poloha (není součástí studie)')
surf('a-cross-s-signal-2', rect(U_SIG[0], 2717.0, U_SIG[1], 2814.0), 'paving-tactile-red', offset=S_LO,
     note='Signální pás přechodu až k vnější hraně navazujícího chodníku')
surf('a-cross-s-smooth-l2', rect(U_S_SM[0], 2717.0, U_SIG[0], 2814.0), 'paving-sidewalk-smooth', offset=S_LO)
surf('a-cross-s-smooth-r2', rect(U_SIG[1], 2717.0, U_S_SM[1], 2814.0), 'paving-sidewalk-smooth', offset=S_LO)

# --- vozovka podle studie ---------------------------------------------------
# Asfalt současného stavu (site.json road-iii-2911) je obkreslený z ortofota; jižní okraj je pod korunami stromořadí
# a leží o 0,4–1,0 m severněji než okraj vozovky ve výkresu studie (zaměření). Aby vodicí čára V 4, zebra a jižní
# nástupiště ležely na asfaltu a vozovka měla šířku ze studie (≈ 6,1 m od nové obruby), doplňuje se pás asfaltu od
# jižního okraje dat (s přesahem 1 m dovnitř) po jižní okraj vozovky ze studie (≈ 0,26 m za V 4, od U 840 V 2580).
_ROAD = next(f for f in json.load(open(W('data/site.json')))['features'] if f['id'] == 'road-iii-2911')['polygon']
_RPX = np.array([loc2px(x, y) for x, y in _ROAD], float)


def road_edges_px(U):
    vs = []
    for i in range(len(_RPX)):
        (u1, v1), (u2, v2) = _RPX[i], _RPX[(i + 1) % len(_RPX)]
        if (u1 - U) * (u2 - U) <= 0 and u1 != u2:
            vs.append(v1 + (U - u1) / (u2 - u1) * (v2 - v1))
    vs = sorted(v for v in vs if 2100 < v < 2700)
    return vs[0], vs[-1]


def v_s_study(U):
    # jižní okraj vozovky ve výkresu C.1: černá čára 12,5 px (0,26 m) pod vodicí čarou V 4
    return float(np.interp(U, [p[0] for p in V4_S[0]], [p[1] for p in V4_S[0]])) + 12.5


U_RS = list(range(80, 4890, 70)) + [4890]
rs_s = [(u, v_s_study(u)) for u in U_RS]
rs_n = [(u, road_edges_px(u)[1] - 47.0) for u in U_RS]      # 1 m přesah do stávajícího asfaltu
surf('a-road-study', rs_n + list(reversed(rs_s)), 'asphalt', offset=0.012, thickness=0.2,
     note='Jižní okraj vozovky podle výkresu studie: asfalt současného stavu je obkreslený z ortofota pod korunami stromů '
          'a je tu o 0,4–1,0 m užší. Od nové obruby má vozovka ≈ 6,1 m jako ve studii.')

# ---------------------------------------------------------------- obrubníky
curb('a-curb-park', [(800, R5_C[1] + R5_R), (R5_C[0], R5_C[1] + R5_R)] + arc(*R5_C, R5_R, 90, 0) +
     [(U_CURB_L, V_CURB_T), (U_CURB_R, V_CURB_T), (U_CURB_R, V_ST1_B)], 0.15, 0.12, base=0.02,
     note='Betonový obrubník 150 mm kolem parkoviště, oblouk R 5,00 u vjezdu')
curb('a-curb-aisle-stalls', [(U_AS, V_CURB_T), (U_AS, V_ST1_B)], 0.10, 0.01, note='Obrubník 100 mm zapuštěný (ulička / stání)')
curb('a-curb-st1-w', [(U_AS, V_ST1_B), (ACC[0], V_ST1_B)], 0.15, 0.13)
curb('a-curb-st1-access', [(ACC[0], V_ST1_B), (U_CURB_R, V_ST1_B)], 0.15, 0.02, note='Snížený obrubník – přístup ze stání č. 1')
curb('a-curb-sidewalk-n', [(U_CURB_R, V_SW_T), (U_GR_E, V_SW_T)], 0.05, 0.12, base=0.03, note='Obrubník 50 mm chodník / zeleň')
curb('a-curb-island', [(U_AS, V_ST1_B), (U_AS, ISL_C[1])] + arc(*ISL_C, ISL_R, 180, 90) + [(1490, V_ROAD_N)], 0.15, 0.13,
     note='Obrubník ostrůvku, roh R 2,00')
curb('a-curb-entrance', ROAD_CURB_ENTR[:-2] + [(1450, 2294)], 0.15, 0.02, note='Snížený obrubník – vjezd na parkoviště (sklon 1:20)')
curb('a-curb-kr-back', SC + BD[1:] + [(U_WB0, V_ROAD_N)], 0.15, 0.13,
     note='Obrubník 150 mm mezi chodníkem a zálivy K+R a podél chodníku k přechodu')
curb('a-curb-kr-road', [(1490, V_ROAD_N), (2262, V_ROAD_N)], 0.10, 0.02, note='Obrubník 100 mm zálivů K+R (v úrovni vozovky)')
curb('a-curb-crossing-n', [(U_WB0, V_ROAD_N), (U_END, V_ROAD_N)], 0.15, 0.02, note='Snížená obruba přechodu a zásobovacího vjezdu')
# náběhové obrubníky ≈ 1,0 m před a za sníženou obrubou sjezdu (klíny ve výkresu); height jako pole = výška ve vrcholech
curb('a-curb-east-1', [(U_END, V_ROAD_N), (U_OLDSJ[0] - U_TRANS, V_ROAD_N), (U_OLDSJ[0], V_ROAD_N)], 0.15, [0.13, 0.13, 0.02],
     note='Obrubník 150 mm, před sjezdem náběhový obrubník na sníženou obrubu')
curb('a-curb-oldsjezd', [(U_OLDSJ[0], V_ROAD_N), (U_OLDSJ[1], V_ROAD_N)], 0.15, 0.02, note='Snížená obruba u stávajícího sjezdu')
_ce2 = poly([(U_OLDSJ[1], V_ROAD_N), (U_OLDSJ[1] + U_TRANS, V_ROAD_N)] + r05)
add({'id': 'a-curb-east-2', 'kind': 'curb', 'line': _ce2, 'width': 0.15, 'height': [0.02] + [0.13] * (len(_ce2) - 1),
     'note': 'Náběhový obrubník za sjezdem, konec nové obruby R 0,50 na stávající hranu vozovky'})
curb('a-curb-crossing-s', [(U_NECK[0], V_S_EDGE), (U_NECK[1], V_S_EDGE)], 0.15, 0.02, note='Snížená obruba jižního nástupiště')

# ---------------------------------------------------------------- zábradlí, brána
add({'id': 'a-railing-road', 'kind': 'railing', 'type': 'school', 'height': 1.1, 'color': 'galvanized',
     'line': [P(2256, V_RAIL), P(2639, V_RAIL)],
     'note': 'Zábradlí proti vybíhání dětí do silnice podél obruby od zálivů K+R k přechodu (dle výkresu architektonického řešení)'})
add({'id': 'a-railing-crossing', 'kind': 'railing', 'type': 'school', 'height': 1.1, 'color': 'galvanized', 'offset': LO,
     'line': [P(2658, 2201.5), P(2756, 2201.5)],
     'note': 'Zábradlí 2,0 m před nástupištěm přechodu – děti od vchodu nevyběhnou přímo do vozovky (dle výkresu architektonického řešení)'})
add({'id': 'a-gate-supply', 'kind': 'gate', 'type': 'swing-double', 'electric': True, 'open': 0, 'height': 1.2,
     'swing_side': 1, 'color': 'galvanized', 'offset': 0.04, 'line': [P(U_GATE[0], V_RAIL), P(U_GATE[1], V_RAIL)],
     'note': 'Elektricky ovládaná dvoukřídlá brána 4,00 m pro zásobování, zároveň zábradlí proti vybíhání dětí'})

# ---------------------------------------------------------------- vodorovné značení
add({'id': 'a-zebra', 'kind': 'marking', 'type': 'zebra', 'width': 3.0, 'stripe': 0.5,
     'line': [P(U_ZEB, V_ZEB[0]), P(U_ZEB, V_ZEB[1])], 'note': 'Přechod pro chodce V 7a, šířka 3,00 m'})
for side, L in (('n', V4_N), ('s', V4_S)):
    for k, l in enumerate(L):
        add({'id': 'a-v4-%s-%d' % (side, k + 1), 'kind': 'marking', 'type': 'line-solid', 'width': 0.125, 'color': 'white',
             'line': poly(l), 'note': 'Vodicí čára V 4 (dle výkresů studie; dnes na silnici není)'})

# Pokračování V 4 za okrajem výkresu (předpoklad): čáry by jinak končily uprostřed silnice. Mimo výkres leží jen asfalt
# současného stavu (site.json, z ortofota), jehož jižní okraj je o 0,2–0,8 m severněji než ve výkresu. Jižní čára proto
# během 12 m přejde na 0,25 m od jižního okraje asfaltu, severní drží šířku jízdního pásu ze studie (západ 4,5 m,
# východ 5,5 m). Na západě 35 m, na východě do 20 m a vždy aspoň 1 m před ústím místní komunikace k severu.
_RP = np.asarray(_ROAD, float)
assert len(_RP) % 2 == 0
_RL, _RR = _RP[:len(_RP) // 2], _RP[len(_RP) // 2:][::-1]      # levý (SZ) a pravý (JV) okraj, stejné stanice
_RC = (_RL + _RR) / 2
_RS = np.r_[0, np.cumsum(np.hypot(*np.diff(_RC, axis=0).T))]


def _road_frame(s):
    i = int(np.clip(np.searchsorted(_RS, s, side='right') - 1, 0, len(_RS) - 2))
    t = (s - _RS[i]) / (_RS[i + 1] - _RS[i])
    c = _RC[i] + (_RC[i + 1] - _RC[i]) * t
    d = (_RC[i + 1] - _RC[i]) / np.hypot(*(_RC[i + 1] - _RC[i]))
    n = np.array([d[1], -d[0]])                                    # doprava = k JV (jižní okraj)
    hw = np.hypot(*((_RR[i] + (_RR[i + 1] - _RR[i]) * t) - (_RL[i] + (_RL[i + 1] - _RL[i]) * t))) / 2
    return c, n, hw


def _road_proj(p):
    p = np.asarray(p, float)
    best = None
    for i in range(len(_RC) - 1):
        a, b = _RC[i], _RC[i + 1]
        dd = b - a
        t = float(np.clip(np.dot(p - a, dd) / np.dot(dd, dd), 0, 1))
        q = a + t * dd
        dist = float(np.hypot(*(p - q)))
        if best is None or dist < best[0]:
            n = np.array([dd[1], -dd[0]]) / np.hypot(*dd)
            best = (dist, _RS[i] + t * np.hypot(*dd), float(np.dot(p - q, n)))
    return best[1], best[2]


def _in_poly(pt, pg):
    x, y = pt; ins = False
    for i in range(len(pg)):
        x1, y1 = pg[i]; x2, y2 = pg[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            ins = not ins
    return ins


_MOUTH = [f['polygon'] for f in _SITE_F.values() if f['id'] in ('road-local-north', 'road-local-junction')]


def v4_ext(pn_px, ps_px, dir_px, sgn, length):
    """dir_px: směr čar studie na jejich konci (px); pokračování z něj plynule přejde na sledování silnice."""
    sN, latN0 = _road_proj(P(*pn_px))
    sS, latS0 = _road_proj(P(*ps_px))
    d0 = np.asarray(P(*dir_px[1]), float) - np.asarray(P(*dir_px[0]), float)
    d0 /= np.hypot(*d0)
    s0 = (sN + sS) / 2
    lane = latS0 - latN0
    out_n, out_s = [P(*pn_px)], [P(*ps_px)]
    stop_n = False
    for k in np.arange(1.5, length + 0.01, 1.5):
        s = s0 + sgn * k
        if s < _RS[0] + 1 or s > _RS[-1] - 1:
            break
        c, n, hw = _road_frame(s)
        t = min(1.0, k / 12.0); t = t * t * (3 - 2 * t)
        latS = (1 - t) * latS0 + t * (hw - 0.25)
        latN = latS - lane
        pn = c + n * latN; ps = c + n * latS
        b = min(1.0, k / 15.0); b = b * b * (3 - 2 * b)          # přechod z přímého pokračování na oblouk silnice
        pn = (1 - b) * (np.asarray(P(*pn_px), float) + d0 * k) + b * pn
        ps = (1 - b) * (np.asarray(P(*ps_px), float) + d0 * k) + b * ps
        # severní čára končí 1 m před ústím místní komunikace (zkouška 1 m dopředu)
        ahead = _road_frame(s + sgn * 1.0)
        if not stop_n and any(_in_poly(ahead[0] + ahead[1] * latN, m) for m in _MOUTH):
            stop_n = True
        if not stop_n:
            out_n.append([round(float(pn[0]), 2), round(float(pn[1]), 2)])
        out_s.append([round(float(ps[0]), 2), round(float(ps[1]), 2)])
    if sgn < 0:
        out_n.reverse(); out_s.reverse()
    return out_n, out_s


V4_EXT_NOTE = 'Vodicí čára V 4 za okrajem výkresu studie: pokračování po okraji stávající vozovky je předpoklad vizualizace'
for tag, (pn, ps), dpx, sgn, length in (('w', (V4_N[0][0], V4_S[0][0]), (V4_S[0][1], V4_S[0][0]), -1, 35.0),
                                       ('e', (V4_N[1][-1], V4_S[1][-1]), (V4_S[1][-2], V4_S[1][-1]), 1, 20.0)):
    ln, ls = v4_ext(pn, ps, dpx, sgn, length)
    for side, l in (('n', ln), ('s', ls)):
        if len(l) >= 2:
            add({'id': 'a-v4-%s-ext-%s' % (side, tag), 'kind': 'marking', 'type': 'line-solid', 'width': 0.125, 'color': 'white',
                 'line': l, 'note': V4_EXT_NOTE})
for id_, u in (('a-text-kr-9', 1719.0), ('a-text-kr-8', 2038.0)):
    add({'id': id_, 'kind': 'marking', 'type': 'text', 'text': 'K+R', 'color': 'white', 'pos': P(u, 2240.0),
         'polygon': text_poly(P(u, 2240.0), H_W, 1.0, 1.3),
         'heading': H_W, 'size': 1.0, 'text_width': 1.3, 'note': 'Nápis K+R (čitelný pro vozidla od Dolní Řasnice)'})
add({'id': 'a-symbol-wheelchair', 'kind': 'marking', 'type': 'symbol', 'symbol': 'wheelchair', 'color': 'white',
     'pos': P(1485.0, 2011.0), 'polygon': text_poly(P(1485.0, 2011.0), H_E, 1.0, 1.0),
     'heading': H_E, 'size': 1.0, 'note': 'Symbol vozíčkáře V 10f, stání č. 1'})
stall_mid = {7: (V_CURB_T + DIV[0] - DIV_HW) / 2}
for k in range(1, 6):
    stall_mid[7 - k] = (DIV[k - 1] + DIV[k]) / 2
stall_mid[1] = (DIV[5] + DIV_HW + V_ST1_B) / 2
# Čísla stání 1–7 (a 8, 9 u K+R) jsou ve výkresu jen červený popis kótování, ne vodorovné značení: nemalují se.

# ---------------------------------------------------------------- svislé značení (výkres dopravního značení)
SIGNS = [
    ('a-sign-ip12', (1605, 2042), H_W, ['IP12', 'O1'], None,
     'IP 12 Vyhrazené parkoviště se symbolem O 1 (vozíčkář) u stání č. 1'),
    ('a-sign-b1', (1415, 2200), H_S, ['B1'], 'MIMO ZÁSOBOVÁNÍ A ZAMĚSTNANCŮ ZŠ KRÁSNÝ LES',
     'B 1 Zákaz vjezdu všech vozidel + E 13 „Mimo zásobování a zaměstnanců ZŠ Krásný Les“ na vjezdu na parkoviště'),
    ('a-sign-a6b', (1482, 2248), H_E, ['A6b'], None,
     'A 6b Zúžená vozovka z jedné strany pro řidiče od Dolní Řasnice: upozornění na zúžení vozovky západně od vjezdu '
     '(z ≈ 6,1 m na stávajících ≈ 5,0 m; význam odvozený z výkresu C.1, studie ho nepopisuje)'),
    ('a-sign-kr', (2257, 2272), H_E, ['IP13e'], '2×',
     'IP 13e Parkoviště K+R (ve výkresu modrá čtvercová značka s nápisem K+R bez kódu) + dodatková tabulka „2×“ (E 1 Počet)'),
    ('a-sign-ip6-n', (2765, 2265), H_E, ['IP6'], None, 'IP 6 Přechod pro chodce (pro směr od Dolní Řasnice)'),
    ('a-sign-ip6-s', (2615, 2608), H_W, ['IP6'], None, 'IP 6 Přechod pro chodce (pro směr od Frýdlantu)'),
    # A 12a + B 20a „30“ + E 13 „6–16 hod.“ (px 4760, 2230) a A 12a + B 28 (px 875, 2627) jsou ve výkresu dopravního značení šedě
    # = stávající značky; jsou v site.json (sign-a12-rasnice, sign-a12-frydlant), proto se tu neopakují
]
for id_, (u, v), h, codes, text, note in SIGNS:
    f = {'id': id_, 'kind': 'sign', 'pos': P(u, v), 'heading': h, 'codes': codes, 'note': note}
    if text:
        f['text'] = text
    add(f)

# ---------------------------------------------------------------- osvětlení přechodu (zelené symboly ve výkresu)
LAMP_NOTE = ('Osvětlení přechodu (poloha dle výkresu); studie požaduje úpravu veřejného osvětlení včetně adaptačních zón, '
             'typ a výška svítidla ve vizualizaci jsou orientační')
add({'id': 'a-lamp-crossing-w', 'kind': 'equipment', 'type': 'lamp', 'pos': P(2583, 2638), 'heading': H_E, 'note': LAMP_NOTE})
add({'id': 'a-lamp-crossing-e', 'kind': 'equipment', 'type': 'lamp', 'pos': P(2805, 2638), 'heading': H_W, 'note': LAMP_NOTE})

# ---------------------------------------------------------------- nová výsadba stromů
TREES = [(1675.0, 1391.5), (990.5, 1628.5), (1675.5, 1628.5), (990.5, 1953.5),
         (1958.5, 1953.5), (2195.0, 1954.0), (2431.0, 1954.0), (2667.0, 1953.5)]
for i, (u, v) in enumerate(TREES):
    add({'id': 'a-tree-new-%d' % (i + 1), 'kind': 'tree', 'species': 'young', 'pos': P(u, v), 'height': 4.5,
         'crown_r': 1.2, 'crown_base': 2.0, 'seed': 101 + i, 'note': 'Nová výsadba stromu (dle výkresu)'})

# ---------------------------------------------------------------- zóny z výkresu dopravního značení
Z = json.load(open(W('_work/varA/zones_px.json')))
for i, p in enumerate(Z['sight']):
    add({'id': 'a-zone-sight-%d' % (i + 1), 'kind': 'zone', 'type': 'sight', 'polygon': poly(p),
         'note': 'Rozhledová pole dle výkresu dopravního značení: přechod 50 m a výjezd z parkoviště Dz 35 m pro Vn 50 km/h (sjednocení, '
                 'mimo rám výkresu oříznuto)'})
for i, p in enumerate(Z['swept']):
    add({'id': 'a-zone-swept-%d' % (i + 1), 'kind': 'zone', 'type': 'swept', 'polygon': poly(p),
         'note': 'Vlečné křivky osobního vozidla O1 (ČSN 2005) dle výkresu dopravního značení: výjezd ze stání a odbočení na silnici'})

# ---------------------------------------------------------------- clear (skrytí stávající zeleně, tráva místo ortofota)
works = ([(798, R5_C[1] + R5_R), (798, R5_C[1] + R5_RO), (R5_C[0], R5_C[1] + R5_RO)] + arc(*R5_C, R5_RO, 90, 0) +
         [(U_OUT_L, V_OUT_T), (U_OUT_R, V_OUT_T), (U_OUT_R, V_GR_O), (U_GR_E, V_GR_O), (U_GR_E, V_TB[0]),
          (U_END, V_TB[0]), (U_END, V_ROAD_N), (ISL_C[0], V_ROAD_N)] + list(reversed(ROAD_CURB_ENTR[:-1])) +
         [(R5_C[0], R5_C[1] + R5_R)])
add({'id': 'a-clear-works', 'kind': 'clear', 'polygon': poly(works), 'regrass': True,
     'note': 'Stávající stromy, keře a živý plot v ploše parkoviště, chodníku a zálivů'})
add({'id': 'a-clear-rhododendron', 'kind': 'clear', 'kinds': ['shrub'], 'regrass': True,
     'polygon': [[round(12.0 + 2.6 * math.cos(a), 2), round(-3.0 + 2.6 * math.sin(a), 2)] for a in np.linspace(0, 2 * math.pi, 13)[:-1]],
     'note': 'Rododendron u silnice (přesazení / vykácení dle studie)'})
# křížek kácení ve výkresu (px 920, 2270) a strom tree-rozhled-west v site.json leží 2,4 m od sebe: kruh pokryje obojí
tx, ty = px2loc(920, 2270)
SITE = json.load(open(W('data/site.json')))['features']
SID = {f['id']: f for f in SITE}
if 'tree-rozhled-west' in SID:
    sx, sy = SID['tree-rozhled-west']['pos'][:2]
    tx, ty = (tx + sx) / 2, (ty + sy) / 2
add({'id': 'a-clear-tree-rozhled', 'kind': 'clear', 'kinds': ['tree'], 'regrass': True,
     'polygon': [[round(float(tx) + 3.4 * math.cos(a), 2), round(float(ty) + 3.4 * math.sin(a), 2)] for a in np.linspace(0, 2 * math.pi, 17)[:-1]],
     'note': 'Kácení stromu – překážka v rozhledovém poli výjezdu (dle výkresu architektonického řešení)'})
add({'id': 'a-clear-hedge', 'kind': 'clear', 'kinds': ['shrub'], 'regrass': True,
     'polygon': poly(rect(U_OUT_R, 2030.0, U_GR_E, V_GR_O)),
     'note': 'Keře podél původního oplocení – zasahují do nového chodníku'})
add({'id': 'a-clear-cross-s', 'kind': 'clear', 'kinds': ['tree', 'shrub'], 'regrass': False,
     'polygon': poly([(U_NECK[0], V_S_EDGE), (U_NECK[1], V_S_EDGE), (2808, 2624), (2830, 2624), (2830, 2717),
                      (2560, 2717), (2560, 2624), (2582, 2624)]),
     'note': 'Náletová zeleň v místě jižního nástupiště přechodu a osvětlení'})

# ---------------------------------------------------------------- úpravy prvků současného stavu
# Oplocení a zídka podél cesty ke vchodu končí na horní hraně nástupiště (ve výkresu dál čárkovaně = odstranění).
# site.json je má v tomto bodě rozdělené (fence/wall-school-path-west-south a -north), varianta odebírá jen jižní části.
REPLACED = []
# odpadkový koš stojí na varovném pásu u brány: přesun o kus na cestu ke vchodu
if 'bin-school-2' in SID:
    b2 = dict(SID['bin-school-2'])
    bu, bv = loc2px(*b2['pos'][:2])
    if bv > V_TB[0] - 5:
        b2.update({'id': 'a-bin-school-2', 'pos': P(bu + 34, 2060.0), 'note': 'Koš přesunutý mimo zásobovací sjezd'})
        add(b2)
        REPLACED.append('bin-school-2')
# žlutá schránka stojí na ploše před ponechaným sjezdem: posun o 0,6 m na východ za hranu plochy, k plotu
if 'mailbox-sjezd' in SID:
    mb = dict(SID['mailbox-sjezd'])
    mb.update({'id': 'a-mailbox-sjezd', 'pos': P(3790.0, 2246.0),
               'note': 'Schránka posunutá z plochy před ponechaným sjezdem k plotu (studie ji neřeší)'})
    add(mb)
    REPLACED.append('mailbox-sjezd')

# ---------------------------------------------------------------- život
CARS = [(7, 'hatch', '#c9ccd0', H_E), (6, 'estate', '#2f3a4a', H_E), (4, 'suv', '#8a1c1c', H_W),
        (3, 'hatch', '#e8e8e4', H_E), (2, 'sedan', '#4d5a63', H_W)]
U_STALL_C = (U_AS + U_CURB_R) / 2 + 3
for n, typ, col, h in CARS:
    add({'id': 'a-car-stall-%d' % n, 'kind': 'car', 'layer': 'life', 'pos': P(U_STALL_C, stall_mid[n]), 'heading': h,
         'type': typ, 'color': col})
add({'id': 'a-car-kr', 'kind': 'car', 'layer': 'life', 'pos': P(2050.0, 2240.0), 'heading': H_W, 'type': 'estate',
     'color': '#f0f0ec', 'note': 'Rodič vysazuje dítě na K+R'})
add({'id': 'a-person-parent', 'kind': 'person', 'layer': 'life', 'age': 'adult', 'pose': 'stand', 'pos': P(2010.0, 2165.0),
     'heading': H_S, 'color': '#3b5b8c'})
add({'id': 'a-person-child-kr', 'kind': 'person', 'layer': 'life', 'age': 'child', 'pose': 'walk', 'pos': P(2075.0, 2150.0),
     'heading': H_E, 'color': '#e2463b', 'backpack': True, 'note': 'Dítě s batohem jde od K+R k přechodu / vchodu'})
add({'id': 'a-person-child-zebra', 'kind': 'person', 'layer': 'life', 'age': 'child', 'pose': 'walk', 'pos': P(2700.0, 2420.0),
     'heading': H_N, 'color': '#f2b632', 'backpack': True})
add({'id': 'a-person-child-s', 'kind': 'person', 'layer': 'life', 'age': 'child', 'pose': 'stand', 'pos': P(2690.0, 2640.0),
     'heading': H_N, 'color': '#2e8b57', 'backpack': True})
add({'id': 'a-person-child-walk', 'kind': 'person', 'layer': 'life', 'age': 'child', 'pose': 'walk', 'pos': P(2480.0, 2140.0),
     'heading': H_E, 'color': '#6a4fb3', 'backpack': True})

# ---------------------------------------------------------------- popisky
def label(id_, xy, text, z=3.0, local=False):
    pos = [round(xy[0], 2), round(xy[1], 2)] if local else P(*xy)
    add({'id': id_, 'kind': 'label', 'pos': pos, 'text': text, 'z': z})


label('a-label-parking', (1330, 1640), 'Parkoviště zaměstnanců (7 stání)', 3.5)
label('a-label-kr', (1880, 2240), 'K+R (2 stání)', 2.8)
label('a-label-crossing', (2695, 2440), 'Nový přechod 3 m, osvětlený', 3.0)
label('a-label-gate', (2872, 2200), 'Zábradlí + elektrická brána (zásobování)', 3.2)
label('a-label-sidewalk', (2330, 2140), 'Chodník 2,0 m místo plotu a zídky', 2.2)
label('a-label-entrance', (1180, 2230), 'Vjezd na parkoviště', 2.5)
label('a-label-tree-cut', (920, 2270), 'Kácení stromu (rozhled)', 3.5)
# další opatření studie (popisky jako u varianty B): výsadba, zákaz vjezdu, bezbariérový přístup. Osvětlení je v popisku
# přechodu a odstraněný plot v popisku chodníku; samostatné popisky svítidel a rododendronu by v ptačím pohledu (i na
# telefonu) vytlačily popisek brány a chodníku (jádro skrývá překrývající se popisky, bližší vyhrává).
label('a-label-trees-new', TREES[5], 'Nová výsadba (8 stromů)', 5.6)
label('a-label-b1', (1415, 2200), 'Zákaz vjezdu s výjimkou (B 1)', 3.4)
label('a-label-access-st1', (1525, 2110), 'Bezbariérový přístup ze stání 1', 1.4)
# poznámka ve výkresu C.1 „místo teoretické výhybny pro následující úsek směr Frýdlant“ (šipka na jižní okraj
# vozovky u U ≈ 1610); mimo rozsah studie, jen orientačně
label('a-label-vyhybna', (1610, 2640), 'Místo pro případnou výhybnu (dle studie, orientačně)', 2.2)

# ---------------------------------------------------------------- statistiky
base = json.load(open(W('data/base.json')))
parc = {p['label']: p['rings'] for p in base['parcels']}


def seg_dist(p, a, b):
    p, a, b = np.asarray(p, float), np.asarray(a, float), np.asarray(b, float)
    d = b - a
    t = np.clip(np.dot(p - a, d) / max(np.dot(d, d), 1e-12), 0, 1)
    return float(np.hypot(*(p - (a + t * d))))


def poly_dist(P1, P2):
    best = 1e9
    for X, Y in ((P1, P2), (P2, P1)):
        for p in X:
            for i in range(len(Y)):
                best = min(best, seg_dist(p, Y[i], Y[(i + 1) % len(Y)]))
    return best


park_poly = poly([(U_CURB_L, V_CURB_T), (U_CURB_R, V_CURB_T), (U_CURB_R, V_ST1_B), (U_AS, V_ST1_B), (U_AS, ISL_C[1])]
                 + isl_arc_aisle + road_part + r5_aisle)
# vzdálenosti od hřišť: stejná funkce a definice jako u varianty B (tools/site_metrics.py)
import site_metrics as SM
DIST = SM.park_distances(SM.park_polys(F, 'A'), SITE, base)
d_court, d_play = DIST['court'], DIST['play']

# rastrové průniky (5 cm) pro plochy, zábor zahrady a dotčené pozemky
import cv2
GRID = 0.05
X0, Y0, X1, Y1 = -30.0, -40.0, 80.0, 30.0
GW, GH = int((X1 - X0) / GRID), int((Y1 - Y0) / GRID)


def rast(rings):
    m = np.zeros((GH, GW), np.uint8)
    for r in rings:
        pts = np.array([[(x - X0) / GRID, (Y1 - y) / GRID] for x, y in r], np.float64)
        cv2.fillPoly(m, [np.round(pts * 8).astype(np.int32)], 1, lineType=cv2.LINE_8, shift=3)
    return m.astype(bool)


paved_mats = {'paving-perm-anthracite', 'paving-perm-grey', 'paving-perm-red', 'paving-anthracite-smooth',
              'paving-tactile-red', 'paving-drive-anthracite', 'paving-sidewalk-grey', 'paving-sidewalk-smooth'}
paved = np.zeros((GH, GW), bool)
green_m = np.zeros((GH, GW), bool)
for f in F:
    if f['kind'] != 'surface' or f.get('status') == 'related' or f['id'] in ASSUMED:
        continue
    m = rast([f['polygon']])
    if f['material'] in paved_mats:
        paved |= m
    elif f['material'] == 'grass':
        green_m |= m
A_PX = GRID * GRID
paved_area = paved.sum() * A_PX
park_area = rast([park_poly]).sum() * A_PX
works_m = paved | green_m
road_m = rast(parc['2180/1'])
touched = []
for lab, rings in parc.items():
    m = rast(rings)
    a = (m & works_m).sum() * A_PX
    if a > 0.5:
        touched.append((lab, a))
touched.sort(key=lambda t: -t[1])
garden = (rast(parc['235/2']) & works_m).sum() * A_PX
garden_paved = (rast(parc['235/2']) & paved).sum() * A_PX
yard = (rast(parc['st. 285']) & works_m).sum() * A_PX

# orientační cena (bez DPH, cenová úroveň 2026, hrubý odhad z výměr)
curb_len = sum(sum(math.hypot(f['line'][i + 1][0] - f['line'][i][0], f['line'][i + 1][1] - f['line'][i][1])
                   for i in range(len(f['line']) - 1)) for f in F if f['kind'] == 'curb')
cost = (paved_area * 2600 + green_m.sum() * A_PX * 250 + curb_len * 750 + 10.2 * 5500 + 190000 + 320000 + 90000
        + 8 * 7000)
cost_lo, cost_hi = cost * 1.15, cost * 1.5   # + zemní práce, odvodnění, přeložky, projekt a inženýring

def fnum(x, nd=0):
    s = ('{:,.%df}' % nd).format(x).replace(',', ' ').replace('.', ',')
    return s


# kácení: prvky site.json skryté v této variantě (remove + clear podle druhu)
# zídka z lomového kamene pod plotem u silnice by procházela novým chodníkem a zálivy K+R, proto se ruší s plotem
REMOVE = ['fence-school-road-west', 'wall-school-road-west', 'fence-school-path-west-south', 'wall-school-path-west-south',
          'shrub-rhododendron', 'tree-rozhled-west', 'gate-school-entrance'] + REPLACED


def pip(pt, pg):
    x, y = pt[0], pt[1]; ins = False
    for i in range(len(pg)):
        x1, y1 = pg[i]; x2, y2 = pg[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            ins = not ins
    return ins


CLEARS = [f for f in F if f['kind'] == 'clear']
cut_trees, cut_shrubs = [], []
for f in SITE:
    if f['kind'] == 'trees':
        for it in f.get('items', []):
            if any('trees' in c.get('kinds', ['tree', 'shrub', 'trees']) and pip(it, c['polygon']) for c in CLEARS):
                (cut_shrubs if len(it) > 4 and it[4] == 3 else cut_trees).append(('%s[]' % f['id'], it[2]))
        continue
    if f['kind'] not in ('tree', 'shrub') or 'pos' not in f:
        continue
    hidden = f['id'] in REMOVE or any(f['kind'] in c.get('kinds', ['tree', 'shrub', 'trees']) and pip(f['pos'], c['polygon'])
                                      for c in CLEARS)
    if hidden:
        (cut_trees if f['kind'] == 'tree' else cut_shrubs).append((f['id'], f.get('height', 0)))


def n_stromu(n):
    return '%d %s' % (n, 'strom' if n == 1 else ('stromy' if n < 5 else 'stromů'))


def joined(xs):
    return xs[0] if len(xs) == 1 else ', '.join(xs[:-1]) + ' a ' + xs[-1]


# stromy navíc proti studii: jeden prvek site.json = jedna koruna (rozdělené koruny slučuje tools/site_build.py)
FID = {f['id']: f for f in F}
extra = []        # s místem, do poznámky
extra_short = []  # bez místa, do krátké hodnoty statistik (≤ 90 znaků)
for tid, h in sorted(cut_trees, key=lambda t: -t[1]):
    if tid == 'tree-rozhled-west':
        continue
    if tid == 'tree-larch-road':
        extra.append('modřín ≈ %s m v zálivu K+R' % fnum(h))
        extra_short.append('modřín ≈ %s m' % fnum(h))
        continue
    pos = SID[tid]['pos'] if tid in SID else None
    where = ('u jižního nástupiště' if pos and pip(pos, FID['a-clear-cross-s']['polygon']) else
             'v ploše parkoviště a chodníku')
    extra.append('strom ≈ %s m %s' % (fnum(h, 1 if h < 10 else 0), where))
    extra_short.append('strom ≈ %s m' % fnum(h, 1 if h < 10 else 0))
n_other = len(extra)
cut_text = '1 strom + rododendron (dle studie)'
cut_note = None
if extra:
    cut_text += '; navíc %s (studie neuvádí)' % joined(extra_short)
    cut_note = ('Kácení: studie uvádí 1 strom kvůli rozhledu (jedna koruna ≈ Ø 10 m u sjezdu k trafostanici) a rododendron. '
                'Podle leteckých dat (DMP 1G a ortofoto) stojí v ploše stavby ještě %s, které by stavba odstranila také: %s'
                % (n_stromu(n_other), joined(extra)) +
                ('; dále %d keře u původního plotu.' % (len(cut_shrubs) - 1) if len(cut_shrubs) > 1 else '.'))

# pozemky s neověřeným vlastníkem (ZADANI.md): když na ně úpravy zasahují, je to podmínka (souhlas nebo výkup)
UNVERIFIED = ['235/1', '236/3', '237/1', '237/2', '238/1', '2189/5']


def parcel_parts(lab):
    m_par = rast(parc[lab])
    names = []
    for f in F:
        if (f['kind'] != 'surface' or f.get('status') == 'related' or f['id'] in ASSUMED
                or f['material'] not in paved_mats | {'grass'}):
            continue
        if (rast([f['polygon']]) & m_par).sum() * A_PX > 0.2:
            n = ('jižní nástupiště' if f['id'].startswith('a-cross-s') else 'parkoviště' if 'park' in f['id'] or 'stall' in f['id']
                 else 'chodník a zálivy K+R' if 'kr' in f['id'] or 'sidewalk' in f['id'] else 'okraj úprav')
            if n not in names:
                names.append(n)
    return ', '.join(names) or 'okraj úprav'


plots_ok = [l for l, a in touched if l not in UNVERIFIED]
plots_unv = [(l, a) for l, a in touched if l in UNVERIFIED]
plots_text = ', '.join(plots_ok)
plots_note = None
for l, a in plots_unv:
    plots_text += '; %s ≈ %s m² (souhlas vlastníka nebo výkup)' % (l, fnum(max(1, round(a))))
plots_text += '; u silnice souhlas KSS LK a PČR'
if plots_unv:
    plots_note = ('Pozemky: stavba zasahuje i na %s. Vlastník neověřen; podmínkou je jeho souhlas nebo výkup části pozemku.'
                  % joined(['%s ≈ %s m² (%s)' % (l, fnum(max(1, round(a))), parcel_parts(l)) for l, a in plots_unv]))

# stávající semafor v rozhledovém poli přechodu (studie ho nekreslí)
SEM_IN_SIGHT = 'semafor-vchod' in SID and any(pip(SID['semafor-vchod']['pos'], f['polygon']) for f in F
                                              if f['kind'] == 'zone' and f.get('type') == 'sight')

# ---------------------------------------------------------------- souvislosti, které studie neřeší (poznámky)
def line_dist(p, line):
    return min(seg_dist(p, line[i], line[i + 1]) for i in range(len(line) - 1))


def sample_line(line, step=0.1):
    out = []
    for i in range(len(line) - 1):
        a, b = np.asarray(line[i], float), np.asarray(line[i + 1], float)
        n = max(1, int(np.hypot(*(b - a)) / step))
        out += [a + (b - a) * k / n for k in range(n + 1)]
    return out


def under_parking(line):
    """Ulička a čísla stání, pod kterými vede osa sítě."""
    pts = sample_line(line)
    aisle = any(pip(q, FID['a-park-aisle']['polygon']) for q in pts)
    st = [n for n in range(1, 8) if any(pip(q, FID['a-stall-%d' % n]['polygon']) for q in pts)]
    return aisle, st


def stalls_txt(st):
    if not st:
        return ''
    if len(st) == 1:
        return 'stáním %d' % st[0]
    if st == list(range(st[0], st[-1] + 1)) and len(st) > 2:
        return 'stáními %d–%d' % (st[0], st[-1])
    return 'stáními ' + joined([str(n) for n in st])


def rng(vals, nd=1):
    lo, hi = fnum(min(vals), nd), fnum(max(vals), nd)
    return lo if lo == hi else '%s–%s' % (lo, hi)


N_TREES = {1: 'jeden nový strom', 2: 'dva nové stromy', 3: 'tři nové stromy', 4: 'čtyři nové stromy'}
L_PE = _SITE_F['util-plyn-pe32']['line']
L_PVC = _SITE_F['util-plyn-pvc80']['line']
L_NN = _SITE_F['util-nn-ts']['line']          # osa mezi dvěma kabely ≈ 0,4 m od sebe
NN_HALF = 0.2
pe_aisle, pe_st = under_parking(L_PE)
nn_aisle, nn_st = under_parking(L_NN)
assert pe_aisle and nn_aisle and pe_st and nn_st, (pe_st, nn_st)
TPOS = [FID['a-tree-new-%d' % (i + 1)]['pos'] for i in range(len(TREES))]
near_pe = [i for i, t in enumerate(TPOS) if line_dist(t, L_PE) < 2.0]
near_pvc = [i for i, t in enumerate(TPOS) if line_dist(t, L_PVC) < 2.5]
d_pe = [line_dist(TPOS[i], L_PE) for i in near_pe]
d_nn = [line_dist(TPOS[i], L_NN) - NN_HALF for i in near_pe]
d_pvc = [line_dist(TPOS[i], L_PVC) for i in near_pvc]
lamp_pvc = line_dist(FID['a-lamp-crossing-w']['pos'], L_PVC)
assert near_pe and 1 <= len(near_pe) <= 4 and lamp_pvc < 0.5, (near_pe, lamp_pvc)
util_note = ('Ověřit: sítě. Podle výkresu C.1 vede pod uličkou a %s parkoviště plynovodní přípojka PE DN 32 a pod uličkou '
             'a %s dva kabely nn z trafostanice ke škole; ochranu, přeložky ani chráničky studie neřeší. %s podél chodníku '
             'stojí ≈ %s m od osy přípojky (≈ %s m za ochranným pásmem 1 m) a ≈ %s m od kabelů nn. Od školy vede pod chodníkem '
             'a silnicí potrubí PVC DN 80 (podle značky ve výkresu plynovod)%s; západní svítidlo přechodu stojí ve výkresu '
             'přímo nad ním. Polohu sítí je potřeba ověřit vytyčením a se správci sítí.'
             % (stalls_txt(pe_st), stalls_txt(nn_st), N_TREES[len(near_pe)].capitalize(), rng(d_pe), rng([d - 1 for d in d_pe]),
                rng(d_nn), (': %s je od něj ≈ %s m' % (N_TREES[len(near_pvc)], rng(d_pvc))) if near_pvc else ''))

# stanice ČHMÚ vedle parkoviště (studie ji ponechává na místě)
_met = _SITE_F['meteo-chmi']['pos'][:2]
d_met_green = poly_dist([_met], FID['a-green-park']['polygon'])
d_met_park = min(poly_dist([_met], FID[k]['polygon']) for k in ['a-park-aisle'] + ['a-stall-%d' % n for n in range(1, 8)])
meteo_note = ('Ověřit: stanice ČHMÚ zůstává podle studie na místě, ≈ %s m od nového zeleného pásu a ≈ %s m od stání. Vliv '
              'parkujících aut a shrnutého sněhu na měření studie neřeší; zda stanice u parkoviště může zůstat, je potřeba '
              'projednat s ČHMÚ.' % (fnum(d_met_green, 1), fnum(d_met_park, 1)))

# zúžení vozovky západně od vjezdu (A 6b) a místo pro výhybnu
V_ROAD_N_OLD_W = 2340.0     # stávající severní okraj vozovky západně od vjezdu (černá čára ve výkresu, U 450–800)
w_new = (v_s_study(1600) - V_ROAD_N) * PX
w_old = (v_s_study(600) - V_ROAD_N_OLD_W) * PX
narrow_note = ('Západně od vjezdu se vozovka zužuje z ≈ %s m na stávajících ≈ %s m. Studie tu dává značku A 6b pro řidiče '
               'od Dolní Řasnice (význam odvozený z výkresu) a u jižního okraje vyznačuje místo pro případnou výhybnu směrem '
               'k Frýdlantu (mimo rozsah studie, orientačně).' % (fnum(w_new, 1), fnum(w_old, 1)))

# přechod: odsazení osy zebry od osy vchodu (dveře školy, path-school-door)
_door = np.mean(np.asarray(_SITE_F['path-school-door']['polygon'], float), axis=0)
cross_off = abs(float(loc2px(*_door)[0]) - U_ZEB) * PX
green_w = (U_CURB_L - U_OUT_L) * PX

stats = {
    'Stání pro zaměstnance': '7 (1 vyhrazené)',
    'Stání K+R': '2 (podélná, 7,75 × 2,25 m)',
    **SM.stat_texts(DIST),
    'Nové zpevněné plochy': '≈ %s m² (parkoviště ≈ %s m²)' % (fnum(round(paved_area, -1)), fnum(round(park_area, -1))),
    'Kácení stromů': cut_text,
    'Nová výsadba': '8 stromů',
    'Přechod pro chodce': 'nový, 3,0 m, ≈ %s m mimo osu vchodu, osvětlený, se zábradlím' % fnum(cross_off),
    'Zásobování': 'z vozovky el. bránou 4,0 m vedle přechodu',
    'Zábor zahrady školy': '≈ %s m² z p. č. 235/2 (z toho zpevněno ≈ %s m²)' % (fnum(round(garden, -1)), fnum(round(garden_paved, -1))),
    'Dotčené pozemky': plots_text,
    'Orientační cena': '≈ %s–%s mil. Kč bez DPH (odhad z výměr, studie cenu neuvádí)' % (fnum(cost_lo / 1e6, 1), fnum(cost_hi / 1e6, 1)),
}

meta = {
    'title': 'Varianta A – studie (12/2026)',
    'summary': ('Studie navrhuje samostatné parkoviště pro 7 zaměstnanců ZŠ (z toho 1 vyhrazené) na školní zahradě '
                'západně od budovy, se samostatným vjezdem ze silnice III/2911. Před školou vznikají dvě podélná stání K+R '
                'a nový chodník 2,0 m podél budovy; levá část oplocení a rododendron se odstraní. Nový přechod je posunutý '
                'mimo osu vchodu kvůli zásobování a doplněný zábradlím proti vybíhání dětí a elektrickou bránou pro zásobovací '
                'vjezd. Vozovka se nezužuje pod ~6 m asfaltu, aby se vozidla mohla vyhýbat.'),
    'stats': stats,
    'notes': [
        'Plus: kapacita 7 stání mimo vozovku, rodiče mají vyhrazená K+R stání u chodníku.',
        'Plus: nový přechod s nástupišti, signálními a varovnými pásy, zábradlím a osvětlením; rozhledy pro 50 km/h jsou ve studii doložené.',
        'Plus: zásobovací vjezd el. bránou vedle přechodu (kvůli němu studie posunula přechod mimo osu vchodu); vozovka '
        'zůstává široká ≈ 6 m.',
        'Minus (výhrada obce): parkoviště leží jen %s od hranice sportovního hřiště (p. č. 235/3), auta ze stání couvají '
        'a vyjíždějí v jeho bezprostřední blízkosti.' % SM.fmt_m(d_court),
        'Minus: zábor ≈ %s m² školní zahrady (p. č. 235/2), kácení zeleně a nový vjezd ze silnice vedle trafostanice.'
        % fnum(round(garden, -1)),
        'Minus: výjezd z parkoviště potřebuje kácení stromu kvůli rozhledu a zákaz vjezdu B 1 s výjimkou; úprava hrany silnice '
        '(zálivy K+R, nová obruba) vyžaduje souhlas kraje (KSS LK) a Policie ČR.',
        'Minus: zásobovací vozidlo za bránou (plocha hluboká jen ≈ %s m) pokračuje přes chodník a po cestě ke vchodu, '
        'kterou chodí děti.' % fnum((V_SM_B - V_TB2) * PX, 1),
    ] + (['Stávající zpomalovací semafor u jižního okraje silnice stojí v rozhledovém poli přechodu; studie ho nekreslí, '
          'musel by se přemístit.'] if SEM_IN_SIGHT else []) + [
        narrow_note,
        util_note,
        meteo_note,
        'Studie neřeší: nové oplocení. Plot a zídka podél silnice se odstraní a výkres nový plot nekreslí, takže zahrada '
        'školy i se sportovním hřištěm bude otevřená k novému chodníku a zálivům K+R; zábradlí odděluje od silnice jen '
        'chodník mezi K+R a přechodem.',
        'Studie neřeší: odvodnění. Parkoviště a zálivy K+R mají vsakovací dlažbu; vpusti, žlaby ani vsakovací objekty výkres '
        'nekreslí (ve vizualizaci nejsou). Vsakování navrhne a ověří projektant.',
        'Studie neřeší: sníh. Místo na shrnutý sníh z parkoviště, chodníku a K+R výkres neuvádí; kolem parkoviště je jen '
        'úzký zelený pás (≈ %s m), za ním trávník zahrady.' % fnum(green_w, 1),
        'Osvětlení přechodu: studie požaduje úpravu veřejného osvětlení včetně adaptačních zón. Vizualizace ukazuje jen dvě '
        'svítidla u jižního nástupiště v místě značek výkresu; typ a výška svítidel jsou orientační.',
        'Jde o studii (stupeň TST): prvky varianty A jsou převzaté z výkresů studie s přesností cca ±0,1 m. Vozovka, stromy '
        'a okolí jsou z ortofota, DMP a katastru (±1–3 m); jižní okraj vozovky je doplněný podle výkresu studie.',
        'Předpoklady vizualizace (studie je neuvádí): náběhy u snížených obrub (přechod, stání č. 1, ponechaný sjezd) jsou '
        'kreslené jako plynulý sklon přes varovný a hladký pás, skutečný sklon navrhne projektant podle vyhlášky 398/2009 Sb.; '
        'pruh ≈ 0,6 m mezi novým pásem u silnice a stávajícím plotem východně od brány je doplněný dlažbou ve výšce chodníku '
        '(plot je podle ortofota ≈ 0,2 m dál od silnice než ve výkresu; do výměr se nepočítá); vodicí čáry V 4 pokračují '
        'za okrajem výkresu po okraji stávající vozovky.',
        'Orientační cena je jen hrubý odhad z výměr (studie cenu neuvádí); výměry jsou orientační.',
    ] + ([cut_note] if cut_note else []) + ([plots_note] if plots_note else []) + SM.note_texts(DIST),
}

out = {'meta': meta,
       'remove': REMOVE,
       'features': F}
json.dump(out, open(W('data/variantA.json'), 'w'), ensure_ascii=False, indent=1)
print('features', len(F), {k: sum(1 for f in F if f['kind'] == k) for k in sorted({f['kind'] for f in F})})
print('headings E/W/N/S', H_E, H_W, H_N, H_S)
print('d_court %.2f d_play %.2f paved %.1f park %.1f green %.1f curb %.1f cost %.0f' %
      (d_court, d_play, paved_area, park_area, green_m.sum() * A_PX, curb_len, cost))
print('cut trees', cut_trees, 'shrubs', cut_shrubs)
print('touched', [(l, round(a, 1)) for l, a in touched], 'garden', round(garden, 1), 'yard', round(yard, 1))
for k, v in stats.items():
    print(' ', k, ':', v)
