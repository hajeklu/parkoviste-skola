"""Varianta B (alternativní návrh) -> data/variantB.json.

python3 -I tools/varB_build.py            (z kořene projektu)
python3 -I tools/varB_build.py --plan     navíc kontrolní plán přes ortofoto do _work/integrace/data/B_plan*.jpg

Geometrie je zadaná v osách silnice III/2911: u vede podél silnice (kladně k Dolní Řasnici), v kolmo k ní
(kladně ke škole), počátek v ose vstupu na hranici pozemku; převod do lokálních souřadnic funkcí xy(u, v).
Zdůvodnění: poznámky varianty B v data/variantB.json. Prvky současného stavu bere z data/site.json (ploty, značky),
statistiky počítá nad data/base.json (parcely) a data/site.json."""
import sys, json, math, re, os
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import site_metrics as SM

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK_OUT = os.path.join(ROOT, '_work', 'integrace', 'data')

# ================================================================== osy silnice (u, v)
ANG = math.radians(41.0)
D = np.array([math.cos(ANG), math.sin(ANG)])
N = np.array([-math.sin(ANG), math.cos(ANG)])
O = np.array([27.35, 7.26])   # entrance axis at parcel boundary (approx.)

def uv(p):
    q = np.asarray(p, float) - O
    return float(q @ D), float(q @ N)

def xy(u, v):
    p = O + u * D + v * N
    return [round(float(p[0]), 3), round(float(p[1]), 3)]

def poly(uvs):
    return [xy(u, v) for u, v in uvs]

def heading_of(vec):
    # heading in degrees, 0 = north (+y), clockwise
    return (math.degrees(math.atan2(vec[0], vec[1])) + 360) % 360

H_ALONG = heading_of(D)          # facing +u (toward Rasnice) ~49
H_BACK = (H_ALONG + 180) % 360   # facing -u (toward Frydlant) ~229
H_TO_SCHOOL = heading_of(N)      # facing school ~319
H_TO_ROAD = (H_TO_SCHOOL + 180) % 360  # ~139

def cz(x, nd=1):
    return f'{x:.{nd}f}'.replace('.', ',')

def area(P):
    P = np.asarray(P, float); x, y = P[:, 0], P[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))

def seg_dist(p, a, b):
    p, a, b = map(lambda t: np.asarray(t, float), (p, a, b))
    ab = b - a; t = np.clip(np.dot(p - a, ab) / max(np.dot(ab, ab), 1e-12), 0, 1)
    return float(np.linalg.norm(p - (a + t * ab)))

def _segs(P, closed=True):
    n = len(P)
    return [(P[i], P[(i + 1) % n]) for i in range(n if closed else n - 1)]

def seg_seg(a, b, c, d):
    return min(seg_dist(a, c, d), seg_dist(b, c, d), seg_dist(c, a, b), seg_dist(d, a, b)) if not _inter(a, b, c, d) else 0.0

def _inter(a, b, c, d):
    def cr(o, p, q): return (p[0]-o[0])*(q[1]-o[1]) - (p[1]-o[1])*(q[0]-o[0])
    d1, d2, d3, d4 = cr(c, d, a), cr(c, d, b), cr(a, b, c), cr(a, b, d)
    return (d1 * d2 < 0) and (d3 * d4 < 0)

def inside(p, P):
    x, y = p; c = False; n = len(P)
    for i in range(n):
        x1, y1 = P[i]; x2, y2 = P[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c

def poly_dist(P, Q):
    if any(inside(p, Q) for p in P) or any(inside(q, P) for q in Q): return 0.0
    return min(seg_seg(a, b, c, d) for a, b in _segs(P) for c, d in _segs(Q))

def load_base():
    return json.load(open(ROOT + '/data/base.json'))

def parcel(label):
    for p in load_base()['parcels']:
        if p['label'] == label: return p['rings'][0]

# ================================================================== hrany vozovky
_site0 = json.load(open(ROOT + '/data/site.json'))
ROAD = next(f for f in _site0['features'] if f['id'] == 'road-iii-2911')['polygon']
RUV = [uv(p) for p in ROAD]
def edges_at(u):
    vs = []
    n = len(RUV)
    for i in range(n):
        (u1, v1), (u2, v2) = RUV[i], RUV[(i + 1) % n]
        if (u1 - u) * (u2 - u) <= 0 and u1 != u2:
            t = (u - u1) / (u2 - u1); vs.append(v1 + t * (v2 - v1))
    vs = sorted(v for v in vs if -15 < v < 6)
    return vs

# ================================================================== prvky

site = json.load(open(ROOT + '/data/site.json'))
SF = {f['id']: f for f in site['features']}
base = load_base()
PAR = {p['label']: p['rings'][0] for p in base['parcels']}

F = []
def add(**f):
    assert f['id'] not in {g['id'] for g in F}, f['id']
    F.append(f); return f
def P(*uvs): return poly(uvs)
def L(*uvs): return poly(uvs)
def R(u0, u1, v0, v1): return P((u0, v0), (u1, v0), (u1, v1), (u0, v1))
def pt(u, v): return xy(u, v)
HA, HB, HS, HR = round(H_ALONG, 1), round(H_BACK, 1), round(H_TO_SCHOOL, 1), round(H_TO_ROAD, 1)

def along_line(line_xy, v_cut=None, u_cut=None):
    """bod na lomené čáře (xy), kde v nebo u dosáhne hodnoty"""
    U = [uv(p) for p in line_xy]
    for (a, b) in zip(U, U[1:]):
        k = 1 if v_cut is not None else 0
        c = v_cut if v_cut is not None else u_cut
        if (a[k] - c) * (b[k] - c) <= 0 and a[k] != b[k]:
            t = (c - a[k]) / (b[k] - a[k])
            return xy(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
    raise ValueError('cut not found')

VN = -0.30                     # nová hrana vozovky na straně školy (obruba)
VS = round(edges_at(4)[0], 2)  # stávající jižní hrana u přechodu (≈ -6.89)
V_GATE = 6.0                   # linie nového plotu a branky (≥ 1 m za plynovou přípojkou)
CH_W = -18.2                   # západní konec chodníku a roh nového plotu = začátek zálivu: mimo kořenovou zónu modřínu

# ------------------------------------------------------------------ remove
remove = ['fence-school-road-west', 'wall-school-road-west', 'fence-school-path-west-south', 'fence-school-path-west-north',
          'wall-school-path-west-south', 'wall-school-path-west-north',
          'fence-school-path-east', 'wall-school-path-east', 'fence-school-road-east', 'gate-school-entrance',
          'gate-sjezd-east', 'fence-school-ne', 'sjezd-east', 'drive-sjezd-east-inner', 'christmas-tree-spot',
          'mailbox-sjezd', 'bin-school-1', 'bin-school-2', 'shrub-road-1', 'shrub-road-2',
          'shrub-road-3', 'shrub-rhododendron', 'sign-a12-rasnice', 'board-obec']

# ------------------------------------------------------------------ K+R a chodník západně od vstupu
KR_W, KR_E = -18.2, -2.6        # hrana vozovky
KR_TW, KR_TE = 1.5, 1.5         # náběhy
KR_D = 1.95                     # vnitřní hrana zálivu (hloubka 2,25 m)
KR_MID = -10.4
add(id='b-kr-zaliv', kind='surface', material='paving-anthracite-smooth', offset=0.02,
    polygon=P((KR_W, VN - 0.05), (KR_W + KR_TW, KR_D), (KR_E - KR_TE, KR_D), (KR_E, VN - 0.05)),
    note='Podélný záliv K+R hloubky 2,25 m: plná hloubka 12,6 m, náběhy 1,5 m. Bez couvání se do plné hloubky celé vejde 1 auto, druhé zastaví částečně v jízdním pruhu nebo zacouvá; délku ověří projektant vlečnými křivkami. Slouží autům jedoucím od Dolní Řasnice k Frýdlantu; dítě vystupuje pravými dveřmi rovnou na chodník.')
add(id='b-chodnik-zapad', kind='surface', material='paving-sidewalk-grey', offset=0.14,
    polygon=P((KR_W, VN), (KR_W + KR_TW, KR_D), (KR_E - KR_TE, KR_D), (KR_E, VN), (KR_E, 3.95), (CH_W, 3.95)),
    note='Chodník 2,0 m za zálivem K+R.')
add(id='b-zelen-plyn', kind='surface', material='grass', offset=0.03,
    polygon=R(CH_W, KR_E, 3.95, V_GATE - 0.05),
    note='Travnatý pás 2 m mezi chodníkem a novým plotem, bez sloupků plotu a bez stromů.')
add(id='b-clear-rododendron', kind='clear', kinds=['shrub'], regrass=True, polygon=R(-20.4, CH_W, 0.35, 4.6),
    note='Místo po přesazeném rododendronu za ponechaným plotem.')

# obruby zálivu a chodníku
add(id='b-ob-kr-najezd', kind='curb', width=0.15, height=0.02, line=L((KR_W, VN), (KR_W + KR_TW, KR_D)),
    note='Snížená obruba na západním náběhu zálivu – nájezd na chodník pro chodce a kočárky od Frýdlantu.')
add(id='b-ob-kr', kind='curb', width=0.15, height=0.12, line=L((KR_W + KR_TW, KR_D), (KR_E - KR_TE, KR_D), (KR_E, VN)),
    note='Silniční obrubník 150/250 mezi zálivem a chodníkem (převýšení 12 cm, dveře aut se otevřou nad ním).')

for i, (a, b) in enumerate([(KR_W, KR_MID), (KR_MID, KR_E)], 1):
    if i == 1:
        poly_ = P((a, VN), (a + KR_TW, KR_D), (b, KR_D), (b, VN))
    else:
        poly_ = P((a, VN), (a, KR_D), (b - KR_TE, KR_D), (b, VN))
    add(id=f'b-kr-stani-{i}', kind='marking', type='stall-lines', color='white', width=0.1, polygon=poly_)
    cu = (a + b) / 2
    add(id=f'b-kr-text-{i}', kind='marking', type='text', text='K+R', color='white', pos=pt(cu, 0.85), heading=HB,
        size=1.0, text_width=1.3, polygon=P((cu - 0.7, 0.35), (cu + 0.7, 0.35), (cu + 0.7, 1.35), (cu - 0.7, 1.35)),
        note='V 15 nápis K+R, čitelný pro auta od Dolní Řasnice')
add(id='b-v12c-zapad', kind='marking', type='line-solid', color='yellow', width=0.125, line=L((-34.0, VN - 0.12), (KR_W - 0.3, VN - 0.12)),
    note='V 12c zákaz zastavení za zálivem K+R (auta nestojí v jízdním pruhu u plotu).')

# ponechaný plot a zídka západně od rohu
def fstyle(f):
    """vzhled stávajícího plotu (výška, rozestup a barva sloupků, výplň, podezdívka) pro jeho zkrácenou kopii"""
    return {k: f[k] for k in ('height', 'posts', 'color', 'post_color', 'offset') if k in f}


fw = SF['fence-school-road-west']; ww = SF['wall-school-road-west']
cut_w = along_line(fw['line'], u_cut=CH_W)
add(id='b-plot-zapad-ponechany', kind='fence', type='mesh', **fstyle(fw),
    line=[fw['line'][0], cut_w], note='Stávající pletivo na kamenné podezdívce západně od nového chodníku zůstává (fence-school-road-west se ruší jako celek, proto je překreslen).')
add(id='b-zidka-zapad-ponechana', kind='wall', height=ww['height'], width=ww['width'], material='stone', color=ww['color'],
    line=[ww['line'][0], cut_w])

# nový plot za chodníkem a zeleným pásem nad plynem
add(id='b-plot-zapad-novy', kind='fence', type='panel', height=1.5, posts=2.5, color='#3f5e3a',
    line=L((CH_W, 0.35), (CH_W, V_GATE), (-2.55, V_GATE)),
    note='Nový plot ze svařovaných panelů 1,5 m na patkách.')
add(id='b-zivy-plot-zapad', kind='shrub', species='hedge', height=1.3, polygon=R(CH_W + 0.2, -2.8, V_GATE + 0.15, V_GATE + 0.85),
    note='Živý plot (habr / ptačí zob) za novým plotem – zeleň mezi chodníkem a okny školy, náhrada za keře u silnice.')
add(id='b-rododendron-maly', kind='shrub', species='rhododendron', pos=pt(-11.0, 8.4), height=2.2, r=1.4, flower='#b0304f',
    note='Menší rododendron přesazený z místa chodníku do předzahrádky.')
add(id='b-rododendron-velky', kind='shrub', species='rhododendron', pos=pt(-20.0, 12.6), height=3.0, r=2.2, flower='#d4589a',
    note='Velký rododendron přesazený (jaro / podzim, s balem) k západnímu štítu, ≥ 6 m od stanice ČHMÚ. Místo určí škola.')

# ------------------------------------------------------------------ předprostor, branka, zábradlí
add(id='b-predprostor', kind='surface', material='paving-sidewalk-smooth', offset=0.14,
    polygon=R(-2.55, 2.6, VN, V_GATE),
    note='Předprostor 5,1 × 6,3 m v místě dnešní vstupní cesty: rodiče a děti čekají mimo silnici, branka je 6 m od vozovky.')
# plot a zídka podél vstupní cesty jsou v site.json rozdělené (-south / -north); ruší se obě části a za brankou
# (v ≥ V_GATE) zůstává zkrácená kopie
pw = dict(SF['fence-school-path-west-north'], line=SF['fence-school-path-west-south']['line'] + SF['fence-school-path-west-north']['line'][1:])
wpw = dict(SF['wall-school-path-west-north'], line=SF['wall-school-path-west-south']['line'] + SF['wall-school-path-west-north']['line'][1:])
pe = SF['fence-school-path-east']; wpe = SF['wall-school-path-east']
cw = along_line(pw['line'], v_cut=V_GATE); ce = along_line(pe['line'], v_cut=V_GATE)
add(id='b-plot-cesta-zapad', kind='fence', type='mesh', **fstyle(pw),
    line=[cw, pw['line'][-1]], note='Plot podél vstupní cesty za brankou zůstává (zkrácený).')
add(id='b-zidka-cesta-zapad', kind='wall', height=wpw['height'], width=wpw['width'], material='concrete', color=wpw['color'], line=[cw, wpw['line'][-1]])
add(id='b-plot-cesta-vychod', kind='fence', type='mesh', **fstyle(pe),
    line=[pe['line'][0], ce], note='Plot podél vstupní cesty za brankou zůstává (zkrácený).')
add(id='b-zidka-cesta-vychod', kind='wall', height=wpe['height'], width=wpe['width'], material='concrete', color=wpe['color'], line=[wpe['line'][0], ce])
add(id='b-branka', kind='gate', type='swing-double', height=1.5, open=0.5, swing_side=1, color='#3f5e3a',
    line=L((-1.5, V_GATE), (1.5, V_GATE)),
    note='Branka 3,0 m (2 křídla), ráno otevřené jedno křídlo; samozavírač a pojistka ve výšce 1,5 m (MŠ). Bez pohonu – auta vstupní cestou nejezdí.')
add(id='b-branka-panel-z', kind='fence', type='panel', height=1.5, posts=1.1, color='#3f5e3a', line=L((-2.55, V_GATE), (-1.5, V_GATE)))
add(id='b-branka-panel-v', kind='fence', type='panel', height=1.5, posts=1.1, color='#3f5e3a', line=L((1.5, V_GATE), (2.6, V_GATE)))
V_RAIL = 0.75                  # zábradlí 1,05 m za obrubou: dítě čekající do 1 m od obruby je vidět z obou směrů
add(id='b-zabradli', kind='railing', type='school', height=1.1, color='galvanized', offset=0.0,
    line=L((-2.6, V_RAIL), (1.5, V_RAIL)),
    note='Zábradlí proti vybíhání (svislé pruty) 1,05 m za obrubou před brankou; děti z branky odbočí k přechodu nebo na chodník. Končí 0,5 m před přechodem a mimo rozhledová pole. Dítě stojící za zábradlím řidič při pohledu zešikma přes pruty nevidí, proto čekací místo je mezi zábradlím a obrubou.')
add(id='b-ob-predprostor', kind='curb', width=0.15, height=0.12, line=L((KR_E, VN), (2.0, VN)))

# ------------------------------------------------------------------ chodník východně, veřejná zeleň, sjezd
add(id='b-chodnik-vychod', kind='surface', material='paving-sidewalk-grey', offset=0.14,
    polygon=P((2.6, VN), (12.5, VN), (13.0, 1.7), (2.6, 1.7)),
    note='Chodník 2,0 m od předprostoru ke sjezdu parkoviště; cesta zaměstnanců z parkoviště ke brance (15–25 m).')
add(id='b-ob-vychod-1', kind='curb', width=0.15, height=0.12, line=L((6.0, VN), (12.5, VN)))
add(id='b-sjezd', kind='surface', material='paving-drive-anthracite', offset=0.08,
    polygon=P((12.5, VN), (19.5, VN), (19.0, 1.7), (13.0, 1.7)),
    note='Stávající sjezd rozšířený na 7 m u vozovky; chodník přes něj pokračuje ve sjezdové dlažbě, nájezdový obrubník 4 cm.')
add(id='b-ob-sjezd', kind='curb', width=0.15, height=0.04, line=L((12.5, VN), (19.5, VN)))
add(id='b-chodnik-vychod-2', kind='surface', material='paving-sidewalk-grey', offset=0.14,
    polygon=P((19.5, VN), (24.4, VN), (24.4, 1.7), (19.0, 1.7)),
    note='Chodník pokračuje za sjezd k hranici pozemku 237/2 (pro chodce od Dolní Řasnice); rozhledové pole výjezdu zůstává volné.')
add(id='b-ob-vychod-2', kind='curb', width=0.15, height=0.12, line=L((19.5, VN), (23.4, VN)))
add(id='b-ob-vychod-2-konec', kind='curb', width=0.15, height=0.02, line=L((23.4, VN), (24.4, VN)),
    note='Snížená obruba na konci chodníku – nájezd pro chodce od Dolní Řasnice.')
add(id='b-v12c-vychod', kind='marking', type='line-solid', color='yellow', width=0.125, line=L((6.3, VN - 0.12), (12.3, VN - 0.12)),
    note='V 12c zákaz zastavení mezi přechodem a sjezdem.')
add(id='b-v12c-vychod-2', kind='marking', type='line-solid', color='yellow', width=0.125, line=L((19.7, VN - 0.12), (36.0, -0.55)),
    note='V 12c zákaz zastavení v rozhledovém poli výjezdu.')

# veřejná zeleň a vybavení
add(id='b-vanocni-strom', kind='equipment', type='christmas-tree-spot', pos=pt(5.4, 4.0),
    note='Místo pro vánoční strom (nové pouzdro v zemi) na veřejném trávníku před školou, mimo plot – přístupné i o víkendu.')
add(id='b-lavicka', kind='equipment', type='bench', pos=pt(4.9, 2.35), heading=HR, note='Lavička pro čekající rodiče.')
add(id='b-stojan-kola', kind='equipment', type='bike-rack', pos=pt(3.4, 5.35), heading=HR)
add(id='b-schranka', kind='equipment', type='mailbox', pos=pt(3.1, 2.05), heading=HR, color='#f2c200',
    note='Žlutá poštovní schránka přesunutá od sjezdu k předprostoru.')
# vývěska obce stojí hned za rohem plotu zahrady MŠ, tedy v rozhledovém poli výjezdu doleva (b-rozhled-vyjezd-vlevo):
# posune se kolmo od silnice za rozhledovou přímku (u stejné, v = 3,0 m)
add(id='b-vyveska', kind='equipment', type='board', pos=pt(uv(SF['board-obec']['pos'])[0], 3.0), heading=HR,
    note='Vývěska obce posunutá o ≈ 2 m dál od silnice, aby nestála v rozhledovém poli výjezdu z parkoviště.')
add(id='b-popelnice-1', kind='equipment', type='bin', pos=pt(-2.05, 6.75), heading=HA, color='#8a8f93',
    note='Popelnice přesunuté z předprostoru za branku, k zídce vstupní cesty.')
add(id='b-popelnice-2', kind='equipment', type='bin', pos=pt(-2.05, 7.55), heading=HA, color='#8a8f93')
add(id='b-plot-predzahradka', kind='fence', type='panel', height=1.5, posts=2.5, color='#3f5e3a',
    line=L((2.6, V_GATE), (7.5, V_GATE), (7.5, 10.45)),
    note='Nový plot předzahrádky: odděluje oplocený trávník u okna od veřejného trávníku a od parkoviště.')

# ------------------------------------------------------------------ parkoviště zaměstnanců
add(id='b-park-ulicka', kind='surface', material='asphalt-new', offset=0.05,
    polygon=R(13.0, 19.0, 1.7, 10.6),
    note='Ulička 6,0 m pro kolmá stání 2,5 × 4,5 m + 0,5 m přesah (ČSN 73 6056); zároveň vjezd do dvora pro zásobování (příjezd požární techniky neověřen).')
add(id='b-park-stani-zapad', kind='surface', material='paving-perm-anthracite', offset=0.06,
    polygon=R(8.0, 13.0, 1.7, 7.7),
    note='Vsakovací dlažba antracit. Stání ZTP 3,5 × 5,0 m je nejblíž chodníku (manipulační pruh 1,2 m na straně chodníku, vyspádovaný k chodníku 8 cm na 1,2 m, se sníženou obrubou), za ním stání 2,5 × 5,0 m. Hlavní vstup do školy má schody, bezbariérový vstup návrh neřeší.')
add(id='b-park-stani-vychod', kind='surface', material='paving-perm-anthracite', offset=0.06,
    polygon=R(19.0, 23.5, 2.3, 9.8),
    note='Vsakovací dlažba antracit, spára 10 mm. Přesah 0,5 m do trávníku, 0,5–1,0 m od hranice pozemku 237/2. Na úzký pás trávníku za stáním se vejde jen menší vrstva sněhu, větší se odváží.')
add(id='b-ob-zarazka-zapad', kind='curb', width=0.1, height=0.1, line=L((8.5, 1.75), (8.5, 7.65)), note='Zarážka kol 0,5 m od čela stání.')
add(id='b-ob-zarazka-vychod', kind='curb', width=0.1, height=0.1, line=L((23.5, 2.35), (23.5, 9.75)), note='Zarážka kol, za ní přesah 0,5 m do trávníku.')
add(id='b-ob-ulicka-roh', kind='curb', width=0.15, height=0.12, line=L((13.0, 7.7), (13.0, 10.6)), note='Obruba chrání keře a roh budovy.')
MK_OFF = 0.072                 # značení na dlažbě stání (offset 0,06) musí ležet nad ní, výchozí 0,022 by se schovalo
for i, (a, b) in enumerate([(1.7, 5.2), (5.2, 7.7)], 1):
    add(id=f'b-park-vdz-z{i}', kind='marking', type='stall-lines', color='white', width=0.1, offset=MK_OFF, polygon=R(8.5, 13.0, a, b))
for i, (a, b) in enumerate([(2.3, 4.8), (4.8, 7.3), (7.3, 9.8)], 1):
    add(id=f'b-park-vdz-v{i}', kind='marking', type='stall-lines', color='white', width=0.1, offset=MK_OFF, polygon=R(19.0, 23.5, a, b))
add(id='b-park-ztp-symbol', kind='marking', type='symbol', symbol='wheelchair', color='white', pos=pt(10.75, 4.05), heading=HB, size=1.3, offset=MK_OFF,
    polygon=P((10.1, 3.4), (11.4, 3.4), (11.4, 4.7), (10.1, 4.7)), note='V 10f stání ZTP')
for i, uu in enumerate([9.3, 10.7, 12.1], 1):
    add(id=f'b-park-ztp-sraf-{i}', kind='marking', type='line-solid', color='white', width=0.1, offset=MK_OFF, line=L((uu - 0.6, 1.8), (uu + 0.6, 2.8)),
        note='Šrafovaný manipulační pruh 1,2 m vedle stání ZTP')
add(id='b-kere-fasada', kind='shrub', species='generic', height=0.8, polygon=R(8.6, 12.4, 8.3, 9.8),
    note='Nízké keře mezi stáním a okny (odstup aut od fasády ≥ 2,7 m); sníh se sem nedává.')
add(id='b-ob-ztp-snizena', kind='curb', width=0.15, height=0.02, line=L((8.5, 1.7), (10.0, 1.7)),
    note='Snížená obruba (0–2 cm) z manipulačního pruhu stání ZTP na chodník.')
add(id='b-brana-dvur', kind='gate', type='swing-double', height=1.5, open=0.0, color='#457754',
    line=L((12.7, 10.6), (16.7, 10.6)),
    note='Stávající zelená brána sjezdu (4,0 m) přesazená na konec uličky, běžně zavřená. Za ní vede příjezd do dvora podél zahrady MŠ (nově oddělené plotem); zásobování jen mimo pobyt dětí venku. Příjezd požární techniky neověřen.')
add(id='b-plot-ms', kind='fence', type='panel', height=1.5, posts=2.5, color='#3f5e3a', line=L((16.7, 10.6), (25.12, 10.6)),
    note='Nový plot zahrady MŠ za parkovištěm (panely 1,5 m), pískoviště zůstává ≈ 5 m za ním.')
add(id='b-zivy-plot-ms', kind='shrub', species='hedge', height=1.3, polygon=R(19.0, 24.6, 10.65, 11.2),
    note='Živý plot za plotem v zahradě MŠ – clona proti světlům a výfukům; mezi stáním a plotem zůstává místo na otevření dveří.')
# příjezd do dvora (stávající betonový pás u SV štítu) vede těsně kolem pískoviště: nový plot ho odděluje od zahrady MŠ,
# branka 1,2 m pro průchod ze dvora; napojení na plot dětského hřiště za v ≈ 27 ověřit na místě
add(id='b-plot-dvur-ms', kind='fence', type='panel', height=1.5, posts=2.5, color='#3f5e3a',
    line=L((16.7, 10.6), (16.7, 18.2)),
    note='Nový plot (panely 1,5 m) mezi příjezdem do dvora a zahradou MŠ s pískovištěm.')
add(id='b-plot-dvur-ms-2', kind='fence', type='panel', height=1.5, posts=2.5, color='#3f5e3a',
    line=L((16.7, 19.4), (16.7, 21.2), (19.1, 21.2), (15.9, 28.4)),
    note='Nový plot mezi dvorem a zahradou MŠ; napojení na oplocení dětského hřiště ověřit na místě.')
add(id='b-branka-ms', kind='gate', type='swing-single', height=1.5, open=0.0, color='#3f5e3a',
    line=L((16.7, 18.2), (16.7, 19.4)), note='Branka 1,2 m ze dvora do zahrady MŠ.')
fne = SF['fence-school-ne']
add(id='b-plot-ms-hranice', kind='fence', type='mesh', **fstyle(fne),
    line=[along_line(fne['line'][1:], v_cut=2.3), fne['line'][-1]],
    note='Stávající plot na hranici s 237/2 zůstává; úsek u silnice se ruší kvůli rozhledu z výjezdu.')
add(id='b-strom-ms', kind='tree', species='young', pos=pt(23.2, 13.7), height=4.0, crown_r=1.3, crown_base=1.6, seed=731,
    note='Nový strom (např. javor babyka) v zahradě MŠ – stín u pískoviště a clona parkoviště.')

# ------------------------------------------------------------------ přechod
CU0, CU1 = 2.0, 6.0
VB = -6.30                      # obruba vysazené čekací plochy na jižní straně
add(id='b-prechod', kind='marking', type='zebra', color='white', stripe=0.5, heading=HS,
    polygon=P((CU0, VN), (CU1, VN), (CU1, VB), (CU0, VB)),
    line=L(((CU0 + CU1) / 2, VN), ((CU0 + CU1) / 2, VB)), width=4.0,
    note='Přechod V 7a 4,0 × 6,0 m (u škol 4 m), osa 4 m od osy vstupu; vozovka zúžená vysazenou plochou na 6,0 m.')
vs0, vs1 = round(edges_at(0)[0], 2), round(edges_at(8)[0], 2)
add(id='b-prechod-jih', kind='surface', material='paving-sidewalk-grey', offset=0.14,
    polygon=P((0.0, vs0), (1.0, VB), (7.0, VB), (8.0, vs1), (5.5, -8.3), (0.0, -8.3)),
    note='Čekací plocha na jižní straně (pozemek silnice 2180/1) zkracuje přechod na 6,0 m; navazuje na chodník podle ÚP.')
add(id='b-ob-jih-1', kind='curb', width=0.15, height=0.12, line=L((0.0, vs0), (1.0, VB), (CU0, VB)))
add(id='b-ob-jih-prechod', kind='curb', width=0.15, height=0.02, line=L((CU0, VB), (CU1, VB)))
add(id='b-ob-jih-2', kind='curb', width=0.15, height=0.12, line=L((CU1, VB), (7.0, VB), (8.0, vs1)))
add(id='b-ob-sever-prechod', kind='curb', width=0.15, height=0.02, line=L((CU0, VN), (CU1, VN)))
add(id='b-hmat-varovny-s', kind='surface', material='paving-tactile-red', offset=0.15, thickness=0.05, polygon=R(CU0, CU1, VN, VN + 0.4),
    note='Varovný pás 0,4 m u snížené obruby, signální pás 0,8 m k vodicí linii (vyhl. 398/2009).')
add(id='b-hmat-signalni-s', kind='surface', material='paving-tactile-red', offset=0.15, thickness=0.05, polygon=R(3.6, 4.4, VN + 0.4, 1.7))
add(id='b-hmat-varovny-j', kind='surface', material='paving-tactile-red', offset=0.15, thickness=0.05, polygon=R(CU0, CU1, VB - 0.4, VB))
add(id='b-hmat-signalni-j', kind='surface', material='paving-tactile-red', offset=0.15, thickness=0.05, polygon=R(3.6, 4.4, -8.3, VB - 0.4))
add(id='b-lampa-sever', kind='equipment', type='lamp', pos=pt(7.6, 1.95), heading=HR,
    note='Osvětlení přechodu: asymetrické svítidlo před přechodem pro směr Frýdlant (TP 189).')
add(id='b-lampa-jih', kind='equipment', type='lamp', pos=pt(0.4, -7.8), heading=HS,
    note='Osvětlení přechodu: asymetrické svítidlo před přechodem pro směr Dolní Řasnice.')
add(id='b-chodnik-up-jih', kind='surface', material='paving-sidewalk-grey', offset=0.14, status='related',
    polygon=P((-30.0, -10.2), (3.0, -10.2), (3.0, -8.3), (5.0, -8.3), (5.0, -10.2), (40.0, -10.2), (40.0, -12.2), (-30.0, -12.2)),
    label='Chodník podle ÚP (samostatná stavba)',
    note='Chodník na jižní straně podle územního plánu (poloha jako ve variantě A) s napojením na čekací plochu přechodu – samostatná stavba, není součástí návrhu.')

# ------------------------------------------------------------------ dopravní značky
add(id='b-zn-kr', kind='sign', pos=pt(-4.0, 2.45), heading=HA, codes=['K+R'], text='Po–Pá 6–17 h|max. 10 min',
    note='IP 13e Parkoviště K+R + E 13, pro auta od Dolní Řasnice (záliv vpravo ve směru jízdy).')
add(id='b-zn-ip6-s', kind='sign', pos=pt(6.35, 1.85), heading=HA, codes=['IP6'], fluo=True,
    note='IP 6 Přechod pro chodce na reflexním žlutozeleném podkladu (u škol) pro směr od Dolní Řasnice.')
add(id='b-zn-ip6-j', kind='sign', pos=pt(1.6, -7.05), heading=HB, codes=['IP6'], fluo=True,
    note='IP 6 Přechod pro chodce na reflexním žlutozeleném podkladu (u škol) pro směr od Frýdlantu.')
add(id='b-zn-park', kind='sign', pos=pt(19.4, 2.1), heading=HR, codes=['IP12'], ip12_text='ZŠ a MŠ', text='Po–Pá 6–17 h',
    note='Vyhrazené parkoviště školy; mimo provoz školy volné pro akce obce (vánoční strom).')
add(id='b-zn-ztp', kind='sign', pos=pt(7.3, 4.45), heading=HA, codes=['IP12', 'O1'], post_h=1.6,
    note='IP 12 + O 1 u stání ZTP, 0,7 m před čelem stání (mimo dosah zaparkovaného auta).')
add(id='b-zn-b20a-frydlant', kind='sign', pos=pt(-57.6, -7.9), heading=HB, codes=['B20a-30'], text='6 – 17 hod',
    note='Nově: B 20a 30 km/h + E 13 i od Frýdlantu (dnes jen A 12a + B 28).')
sr = SF['sign-a12-rasnice']
add(id='b-zn-a12-rasnice', kind='sign', pos=sr['pos'], heading=sr['heading'], codes=sr['codes'], text='6 – 17 hod',
    note='Stávající A 12a + B 20a 30 od Dolní Řasnice; dodatková tabulka prodloužená do 17 h (konec družiny).')

# ------------------------------------------------------------------ odvodnění, sníh
# terén klesá od silnice ke škole: voda z uličky teče k bráně a k rohu budovy, ze zálivu k jeho západnímu konci
add(id='b-odvodneni-zlab', kind='surface', material='concrete', offset=0.056, thickness=0.06, polygon=R(13.0, 19.0, 9.25, 9.55),
    note='Liniový odvodňovací žlab 0,3 m s mříží přes uličku před bránou do dvora; zaústění do vsaku navrhne projektant (vsak neověřen).')
add(id='b-vpust-kr', kind='surface', material='concrete', offset=0.026, thickness=0.06, polygon=R(-17.15, -16.65, -0.3, 0.2),
    note='Uliční vpust na západním konci zálivu K+R (nejnižší místo); zaústění do vsaku navrhne projektant (vsak neověřen).')
# sníh z chodníku a předprostoru: veřejný trávník u přechodu mimo rozhledová pole, vánoční strom a vybavení
add(id='b-zone-snih', kind='zone', type='snow', color='#9fd3ff', polygon=R(2.9, 4.9, 2.7, 5.0),
    note='Místo na odhrnutý sníh z chodníku a předprostoru: veřejný trávník u přechodu mimo rozhledová pole a mimo místo vánočního stromu. Ne před bránu dvora a ne pod okna; při velké vrstvě odvoz.')

# ------------------------------------------------------------------ rozhledová pole
D50 = 50.0
lane_near = VN + (VS - VN) * 0.25   # osa pruhu u školy (jízda k Frýdlantu)
lane_far = VN + (VS - VN) * 0.75    # osa vzdáleného pruhu (jízda k Řasnici)
EYE = (14.9, VN + 2.5)
add(id='b-rozhled-vyjezd-vpravo', kind='zone', type='sight', polygon=P(EYE, (EYE[0], lane_far), (EYE[0] - D50, lane_far)),
    note='Rozhled z výjezdu parkoviště na auta od Frýdlantu: oko řidiče 2,5 m od hrany vozovky, 50 m pro 50 km/h.')
add(id='b-rozhled-vyjezd-vlevo', kind='zone', type='sight', polygon=P(EYE, (EYE[0], lane_near), (EYE[0] + D50, lane_near)),
    note='Rozhled z výjezdu parkoviště na auta od Dolní Řasnice: 50 m pro 50 km/h.')
PED = 0.5
for nm, ped, lane, du, cu in [('s-rasnice', (CU1, VN + PED), lane_near, +D50, CU1), ('j-rasnice', (CU1, VB - PED), lane_near, +D50, CU1),
                              ('s-frydlant', (CU0, VN + PED), lane_far, -D50, CU0), ('j-frydlant', (CU0, VB - PED), lane_far, -D50, CU0)]:
    add(id=f'b-rozhled-prechod-{nm}', kind='zone', type='sight', polygon=P(ped, (cu + du, lane), (cu, lane)),
        note='Rozhled řidiče na chodce čekajícího u přechodu (0,5 m za obrubou): 50 m pro 50 km/h, v době 30 km/h stačí 25 m.')

# ------------------------------------------------------------------ auta a lidé
cars = [('b-auto-v1', (21.25, 3.55), HA, 'estate', '#8a8f96'), ('b-auto-v2', (21.25, 6.05), HA, 'hatch', '#9b2335'),
        ('b-auto-v3', (21.25, 8.55), HA, 'suv', '#2f4d6e'), ('b-auto-z2', (10.75, 6.45), HB, 'hatch', '#d8d6cf'),
        ('b-auto-kr', (-7.0, 0.85), HB, 'estate', '#3c5a3e'), ('b-auto-silnice', (-9.0, lane_far), HA, 'sedan', '#b3352b')]
for cid, (u, v), h, t, c in cars:
    add(id=cid, kind='car', layer='life', pos=pt(u, v), heading=h, type=t, color=c)
people = [('b-osoba-rodic-kr', (-6.6, 2.5), HA, 'adult', 'stand', '#4a6b8a', False),
          ('b-osoba-dite-kr', (-4.6, 2.9), HA, 'child', 'walk', '#e2463b', True),
          ('b-osoba-dite-predprostor', (0.3, 3.6), HS, 'child', 'walk', '#f2b632', True),
          ('b-osoba-ucitel-prechod', (4.6, -3.0), HR, 'adult', 'walk', '#5b4a7a', False),
          ('b-osoba-dite-prechod-1', (3.7, -2.3), HR, 'child', 'walk', '#2e8b57', True),
          ('b-osoba-dite-prechod-2', (4.4, -1.6), HR, 'child', 'walk', '#6a4fb3', True),
          ('b-osoba-zamestnanec', (10.2, 0.75), HB, 'adult', 'walk', '#7a6a55', False)]
for pid, (u, v), h, age, pose, col, bp in people:
    f = dict(id=pid, kind='person', layer='life', age=age, pose=pose, pos=pt(u, v), heading=h, color=col)
    if bp: f['backpack'] = True
    add(**f)

# ------------------------------------------------------------------ popisky
labels = [('b-lb-parkoviste', (16.5, 6.0), 'Parkoviště zaměstnanců: 4 + 1 ZTP', 3.2),
          ('b-lb-kr', (-10.4, 0.9), 'K+R, max. 10 min', 2.6),
          ('b-lb-prechod', (4.0, -3.3), 'Přechod 4 m, osvětlený', 1.5),
          ('b-lb-predprostor', (0.0, 2.6), 'Předprostor a zábradlí', 2.3),
          ('b-lb-branka', (0.0, 6.0), 'Branka se samozavíračem', 2.8),
          ('b-lb-chodnik', (-13.0, 2.95), 'Chodník 2,0 m', 2.1),
          ('b-lb-plyn', (-13.0, 4.95), 'Zelený pás u plynovodu (bez sloupků)', 1.7),
          ('b-lb-dvur', (14.7, 10.6), 'Brána do dvora – zásobování', 2.8),
          ('b-lb-ms', (21.8, 10.4), 'Plot a živý plot – zahrada MŠ', 2.6),
          ('b-lb-vanoce', (5.4, 4.0), 'Místo pro vánoční strom', 2.0),
          ('b-lb-rododendron', (-20.0, 12.6), 'Přesazený rododendron', 3.6),
          ('b-lb-b20a', (-57.6, -7.9), 'Nově B 20a 30 km/h', 3.4),
          ('b-lb-ceka', (4.0, -7.6), 'Vysazená čekací plocha', 2.0)]
for lid, (u, v), t, z in labels:
    add(id=lid, kind='label', pos=pt(u, v), text=t, z=z)

# ------------------------------------------------------------------ statistiky
import cv2
def raster(polys, res=0.05, box=None):
    allp = [np.array(p) for p in polys]
    if box is None:
        xs = np.concatenate([p[:, 0] for p in allp]); ys = np.concatenate([p[:, 1] for p in allp])
        box = (xs.min() - 1, ys.min() - 1, xs.max() + 1, ys.max() + 1)
    x0, y0, x1, y1 = box
    W = int((x1 - x0) / res) + 1; H = int((y1 - y0) / res) + 1
    im = np.zeros((H, W), np.uint8)
    for p in polys:
        q = np.array([[(a - x0) / res, (b - y0) / res] for a, b in p], np.int32); cv2.fillPoly(im, [q], 1)
    return im
BOX = (-60, -60, 80, 80); RES = 0.05
def area_of(polys, *masks):
    m = raster(polys, RES, BOX)
    for mk in masks: m = m & raster(mk, RES, BOX)
    return float(m.sum()) * RES * RES
def area_minus(polys, minus):
    m = raster(polys, RES, BOX) & (1 - raster(minus, RES, BOX))
    return float(m.sum()) * RES * RES

fid0 = {f['id']: f for f in F}
surf = [f for f in F if f['kind'] == 'surface' and f.get('status') != 'related' and f['material'] not in ('grass',)]
hard = [f['polygon'] for f in surf]
park = [f for f in F if f['kind'] == 'surface' and re.search(r'park', f['id'])]
park_polys = [f['polygon'] for f in park]
existing_paved = [SF[i]['polygon'] for i in ['road-iii-2911', 'path-school-entrance', 'sjezd-east', 'drive-sjezd-east-inner', 'drive-school-ne']]
A_hard = area_of(hard)
A_new_green = area_minus(hard, existing_paved)
A_park = area_of(park_polys)
A_kr = area_of([F[[g['id'] for g in F].index('b-kr-zaliv')]['polygon']])
A_side = area_of([f['polygon'] for f in surf if re.search(r'chodnik|predprostor|prechod-jih|hmat', f['id'])])
A_sjezd = area_of([f['polygon'] for f in surf if f['id'] == 'b-sjezd'])
court = PAR['235/3']
# vzdálenosti od hřišť: stejná funkce a definice jako u varianty A (tools/site_metrics.py)
DIST = SM.park_distances(SM.park_polys(F, 'B'), site['features'], base)
d_court = DIST['court']
d_court_red = min(poly_dist(p, SF['court-235-3']['polygon']) for p in park_polys)
d_sand = DIST['play_all']['dětské hřiště za školou']
d_sbox = DIST['play_all']['pískoviště MŠ']
d_house = min(poly_dist(p, SM.footprint(SF['play-house'])) for p in park_polys)
d_kr_court = poly_dist(F[[g['id'] for g in F].index('b-kr-zaliv')]['polygon'], court)
# zábor zahrady: plochy za starým plotem (v ≥ 0,3), které jsou nově mimo oplocenou zahradu
taken = [R(CH_W, -2.55, 0.3, V_GATE), R(2.6, 7.5, 0.3, V_GATE), R(7.5, 13.0, 0.3, 10.45), R(13.0, 25.3, 0.3, 10.6)]
garden = [PAR['235/2'], PAR['st. 285']]
ex_paved_garden = [SF[i]['polygon'] for i in ['path-school-entrance', 'sjezd-east', 'drive-sjezd-east-inner']]
m_taken = raster(taken, RES, BOX) & (raster(garden, RES, BOX)) & (1 - raster(ex_paved_garden, RES, BOX))
A_taken = float(m_taken.sum()) * RES * RES
A_taken_paved = float((m_taken & raster(hard, RES, BOX)).sum()) * RES * RES
plots = {}
for lab, ring in PAR.items():
    a = area_of(hard + [f['polygon'] for f in F if f['kind'] == 'surface' and f.get('status') != 'related'], [ring])
    if a > 0.3: plots[lab] = round(a, 1)
trees_hit = [t['id'] for t in site['features'] if t['kind'] == 'tree' and any(inside(t['pos'], p) for p in hard)]
# rozhledová pole na cizích pozemcích (zůstanou volná jen po dohodě s vlastníkem); úzké průniky počítá jemný rastr
# s podpixelovými hranami (area_of v mřížce 5 cm s useknutými souřadnicemi tu chybuje o desítky procent)
def area_fine(polys, *masks, res=0.01):
    pts = np.concatenate([np.asarray(p, float)[:, :2] for p in polys])
    x0, y0 = pts.min(0) - 0.5; x1, y1 = pts.max(0) + 0.5
    W = int((x1 - x0) / res) + 2; H = int((y1 - y0) / res) + 2
    def rf(ps):
        im = np.zeros((H, W), np.uint8)
        for p in ps:
            q = np.round((np.asarray(p, float)[:, :2] - [x0, y0]) / res * 16).astype(np.int32)
            cv2.fillPoly(im, [q], 1, shift=4)
        return im
    m = rf(polys)
    for mk in masks: m &= rf(mk)
    return float(m.sum()) * res * res
OWN = ['235/2', 'st. 285', '2180/1']
SIGHT = [f['polygon'] for f in F if f['kind'] == 'zone' and f.get('type') == 'sight']
_sb = np.concatenate([np.asarray(p, float) for p in SIGHT]); _sb = (*_sb.min(0), *_sb.max(0))
ZONE_PLOTS = {}
for lab, ring in PAR.items():
    r = np.asarray(ring, float)[:, :2]
    if lab in OWN or r[:, 0].max() < _sb[0] or r[:, 0].min() > _sb[2] or r[:, 1].max() < _sb[1] or r[:, 1].min() > _sb[3]:
        continue
    a = area_fine(SIGHT, [ring]) - area_fine(SIGHT, [ring], [PAR['2180/1']])
    if a > 0.5:
        ZONE_PLOTS[lab] = a
vyv_on = [lab for lab, ring in PAR.items() if inside(fid0['b-vyveska']['pos'], ring)]
# krátká hodnota do statistik (≤ 90 znaků), plochy a podmínky jsou v poznámce Ověřit
PLOTS_TEXT = ', '.join(l for l in OWN if l in plots)
zl = sorted(ZONE_PLOTS, key=lambda l: -ZONE_PLOTS[l])
if zl:
    PLOTS_TEXT += '; rozhledové pole i na ' + ' a '.join(zl)
PLOTS_TEXT += '; u silnice souhlas KSS LK a PČR'
ZONE_TXT = ' a '.join('≈ %s m² do parcely %s%s' % (cz(ZONE_PLOTS[l], 0), l, ' (stojí na ní i vývěska)' if l in vyv_on else '') for l in zl)
# plynovodní přípojka (site.json util-plyn-pe32) a stromy u stavby: skutečné odstupy do textů
def line_poly_dist(line, P):
    return min(seg_seg(a, b, c, d) for a, b in zip(line, line[1:]) for c, d in _segs(P))
gas = SF['util-plyn-pe32']['line']
GAS_SIDE = line_poly_dist(gas, fid0['b-chodnik-zapad']['polygon'])
GAS_FENCE = min(seg_seg(a, b, c, d) for a, b in zip(gas, gas[1:]) for c, d in zip(fid0['b-plot-zapad-novy']['line'][1:], fid0['b-plot-zapad-novy']['line'][2:]))
def pt_poly(p, P):
    return 0.0 if inside(p, P) else min(seg_dist(p, a, b) for a, b in _segs(P))
larch = SF['tree-larch-road']
RZ_LARCH = larch.get('crown_r', 3.0) + 1.5        # kořenová zóna ČSN 83 9061: průmět koruny + 1,5 m
D_LARCH = min(pt_poly(larch['pos'], fid0[i]['polygon']) for i in ('b-chodnik-zapad', 'b-zelen-plyn', 'b-kr-zaliv'))
D_LARCH = min(D_LARCH, min(seg_dist(larch['pos'], a, b) for a, b in zip(fid0['b-plot-zapad-novy']['line'], fid0['b-plot-zapad-novy']['line'][1:])))
_cek = fid0['b-prechod-jih']['polygon']
_near = min((t for t in site['features'] if t['kind'] == 'tree'), key=lambda t: pt_poly(t['pos'], _cek))
D_E388 = pt_poly(_near['pos'], _cek)
LARCH_RZ_TXT = (f'na okraji jeho kořenové zóny (průmět koruny + 1,5 m ≈ {cz(RZ_LARCH, 1)} m)' if abs(D_LARCH - RZ_LARCH) < 0.5 else
                f'mimo jeho kořenovou zónu (≈ {cz(RZ_LARCH, 1)} m)' if D_LARCH > RZ_LARCH else f'v jeho kořenové zóně (≈ {cz(RZ_LARCH, 1)} m)')
fid0['b-chodnik-zapad']['note'] = (f'Chodník 2,0 m za zálivem K+R. Západní konec je na začátku zálivu, {cz(D_LARCH, 1)} m od modřínu, {LARCH_RZ_TXT}; '
                                   f'chodci od Frýdlantu vstupují přes sníženou obrubu náběhu. Okraj chodníku je {cz(GAS_SIDE, 2)} m od plynovodní přípojky, '
                                   'v jejím ochranném pásmu 1 m: souhlas provozovatele distribuční soustavy, ruční výkop.')
fid0['b-zelen-plyn']['note'] = (f'Travnatý pás 2 m mezi chodníkem a novým plotem, bez sloupků a bez stromů. Plynovodní přípojka PE DN32 vede podle výkresu C.1 '
                                f'při jeho jižním okraji ({cz(GAS_SIDE, 2)} m od chodníku), ne uprostřed; výkop ručně.')
fid0['b-plot-zapad-novy']['note'] = (f'Nový plot ze svařovaných panelů 1,5 m na patkách, {cz(GAS_FENCE, 1)} m od plynovodní přípojky; '
                                     'na západním rohu ji kříží, sloupky mimo osu potrubí.')
fid0['b-prechod-jih']['note'] = ('Čekací plocha na jižní straně (pozemek silnice 2180/1) zkracuje přechod na 6,0 m; navazuje na chodník podle ÚP. '
                                 f'Roh u stromu je seříznutý, ke kmeni {cz(D_E388, 1)} m (plocha leží pod korunou): výkop ručně, bez betonového lože, ochrana kořenů.')

# cena (bez DPH, orientační jednotkové ceny ±25 %)
def length(line): return sum(math.dist(a, b) for a, b in zip(line, line[1:]))
fid = {f['id']: f for f in F}
q_stani = area_of([fid['b-park-stani-zapad']['polygon'], fid['b-park-stani-vychod']['polygon']])
q_ulicka = area_of([fid['b-park-ulicka']['polygon']])
q_ulicka_old = area_of([fid['b-park-ulicka']['polygon']], [SF['drive-sjezd-east-inner']['polygon'], SF['sjezd-east']['polygon']])
q_sjezd = A_sjezd
q_chodnik = area_of([f['polygon'] for f in surf if re.search(r'chodnik|predprostor', f['id'])])
q_kr = A_kr
q_cek = area_of([fid['b-prechod-jih']['polygon']])
q_hmat = area_of([f['polygon'] for f in surf if 'hmat' in f['id']])
curbs = [f for f in F if f['kind'] == 'curb']
q_ob_sil = sum(length(f['line']) for f in curbs if f['width'] >= 0.15)
q_ob_park = sum(length(f['line']) for f in curbs if f['width'] < 0.15)
q_plot = sum(length(f['line']) for f in F if f['kind'] == 'fence' and f['type'] == 'panel')
q_zab = sum(length(f['line']) for f in F if f['kind'] == 'railing')
items = [
    ('Stání – vsakovací dlažba 80 mm vč. podkladu', q_stani, 'm²', 2500),
    ('Ulička – nový asfalt (rozšíření)', q_ulicka - q_ulicka_old, 'm²', 2300),
    ('Ulička – oprava a obrusná vrstva na stávající ploše', q_ulicka_old, 'm²', 700),
    ('Sjezd přes chodník – sjezdová dlažba', q_sjezd, 'm²', 2900),
    ('Chodníky a předprostor – dlažba 60 mm', q_chodnik, 'm²', 2200),
    ('Záliv K+R – dlažba 80 mm', q_kr, 'm²', 2900),
    ('Vysazená čekací plocha u přechodu', q_cek, 'm²', 2400),
    ('Varovné a signální pásy', q_hmat, 'm²', 2500),
    ('Obrubníky silniční a chodníkové', q_ob_sil, 'm', 750),
    ('Zarážky a parkové obruby', q_ob_park, 'm', 450),
    ('Ploty z panelů 1,5 m na patkách', q_plot, 'm', 2100),
    ('Zábradlí proti vybíhání', q_zab, 'm', 4800),
]
lump = [('Branka 3 m se samozavíračem', 45000), ('Branka 1,2 m ze dvora do zahrady MŠ', 15000), ('Přesazení brány sjezdu na konec uličky', 25000),
        ('Bourání plotů, zídek, betonu sjezdu; zkrácení zídek u cesty', 60000),
        ('Přesazení 2 rododendronů, popelnic, schránky a vývěsky, kácení 2 keřů', 35000),
        ('Odvodnění (vpusti, vsakovací pruh, přípojka)', 60000),
        ('Svislé a vodorovné DZ (K+R, IP 12, B 20a, IP 6, V 7a, V 12c, úprava E 13)', 75000),
        ('Osvětlení přechodu (2 stožáry, svítidla, kabel, připojení)', 220000),
        ('Živé ploty, keře, strom, pouzdro vánočního stromu, ohumusování', 45000),
        ('Vytyčení a ochrana sítí, ruční výkopy u plynu a kořenů', 30000)]
sub = sum(q * c for _, q, _, c in items) + sum(c for _, c in lump)
vrn = 0.06 * sub; proj = 180000; rez = 0.10 * (sub + vrn + proj)
total = sub + vrn + proj + rez

def r5(x): return int(round(x / 5.0) * 5)
CENA = f'{total / 1e6:.1f}'.replace('.', ',')

# varianta A pro srovnání v poznámkách (stejná funkce vzdálenosti; zábor, cena a přechod z jejích dat)
A_REF = {'court': '≈ 4,6 m', 'zabor': '360', 'cena': '2,2–2,9', 'cross': '≈ 6,1 m'}
try:
    va = json.load(open(ROOT + '/data/variantA.json'))
    _va = {f['id']: f for f in va['features']}
    _cn, _cs = _va['a-curb-crossing-n']['line'], _va['a-curb-crossing-s']['line']
    A_REF['cross'] = '≈ ' + cz(min(seg_dist(p, _cs[0], _cs[-1]) for p in _cn), 1) + ' m'

    A_REF['court'] = SM.fmt_m(SM.park_distances(SM.park_polys(va['features'], 'A'), site['features'], base)['court'])
    A_REF['zabor'] = re.search(r'≈\s*([\d ]+) m²', va['meta']['stats']['Zábor zahrady školy']).group(1).strip()
    A_REF['cena'] = re.search(r'≈\s*([\d,–-]+) mil', va['meta']['stats']['Orientační cena']).group(1)
except (OSError, KeyError, AttributeError):
    pass

def _long_side(P):
    xs = [uv(p) for p in P]
    us = [a for a, _ in xs]; vs = [b for _, b in xs]
    return max(max(us) - min(us), max(vs) - min(vs))
HEDGE_M = sum(_long_side(f['polygon']) for f in F if f['kind'] == 'shrub' and f.get('species') == 'hedge')
stats = {
    'Stání pro zaměstnance': '5 (4 + 1 vyhrazené ZTP)',
    'Stání K+R': '1–2 (záliv, plná hloubka 12,6 m; bez couvání se celé vejde 1 auto), max. 10 min',
    **SM.stat_texts(DIST),
    'Nové zpevněné plochy': f'≈ {r5(A_hard)} m² (parkoviště ≈ {r5(A_park)} m²)',
    'Kácení stromů': '0 stromů; odstraní se 2 keře u silnice, 2 rododendrony se přesadí',
    'Nová výsadba': f'1 strom, ≈ {HEDGE_M:.0f} m živého plotu, keře u fasády',
    'Přechod pro chodce': 'nový, 4,0 m, 4 m mimo osu vstupu, osvětlený, s vysazenou čekací plochou',
    'Zásobování': 'sjezdem a uličkou do dvora podél zahrady MŠ; ne v 7:15–8:15 a při pobytu dětí venku',
    'Zábor zahrady školy': f'≈ {r5(A_taken)} m² (pás u silnice, okraj zahrady MŠ), zpevněno ≈ {r5(A_taken_paved)} m²',
    'Dotčené pozemky': PLOTS_TEXT,
    'Orientační cena': f'≈ {CENA} mil. Kč bez DPH (odhad ±25 %)',
}

meta = {
    'title': 'Varianta B – alternativní návrh',
    'summary': ('Alternativní návrh k diskusi, ne projekt: rozměry, ceny a souhlasy úřadů by musel ověřit projektant. '
                'Parkoviště pro zaměstnance (4 stání + 1 ZTP) je u stávajícího sjezdu na východní straně školy, '
                f'{SM.fmt_m(d_court)} od sportovního hřiště a za budovou, takže trávník západně od školy zůstane dětem. '
                'Před školou je záliv K+R (bez couvání se do něj celé vejde 1 auto, druhé jen s couváním), za ním chodník 2 m '
                'a předprostor před novou brankou se zábradlím. '
                'Osvětlený přechod 4 m je 4 m od osy vstupu a vysazená čekací plocha u něj zúží vozovku na 6 m. '
                f'Nekácí se žádný strom, orientační cena je ≈ {CENA} mil. Kč bez DPH.'),
    'stats': stats,
    'notes': [
        f'Oproti A: parkoviště je {SM.fmt_m(d_court)} od sportovního hřiště (A {A_REF["court"]}) a vede k němu stávající sjezd, takže nevzniká nový vjezd u trafostanice a nekácí se kvůli rozhledu.',
        f'Oproti A: zahrada přijde o ≈ {r5(A_taken)} m² okrajů u silnice místo ≈ {A_REF["zabor"]} m² hlavního trávníku a orientační cena je ≈ {CENA} mil. místo {A_REF["cena"]} mil. Kč bez DPH.',
        'Oproti A: zásobování jezdí sjezdem do dvora, ne vstupem pro děti, takže není potřeba elektrická brána v místě, kudy chodí děti. '
        'Příjezd do dvora ale vede podél zahrady MŠ (nově oddělené plotem s brankou), proto zásobování jen mimo pobyt dětí venku.',
        f'Oproti A: přechod je širší (4 m místo 3 m), délka mezi obrubami je podobná (B 6,0 m, A {A_REF["cross"]}) a osvětlení mají obě varianty; '
        'branka je 6 m od silnice a zábradlí brání vyběhnout rovnou do vozovky.',
        f'Pískoviště MŠ je od stání {SM.fmt_m(d_sbox)}, odděluje ho nový plot 1,5 m a živý plot; dětské hřiště za školou je {SM.fmt_m(d_sand)} od parkoviště. '
        f'Odstup {SM.fmt_m(d_sbox)} stavbou zvětšit nejde; víc by dal jen přesun pískoviště a domečku v zahradě MŠ (po dohodě s MŠ).',
        f'Zpevněné plochy: parkoviště ≈ {r5(A_park)}, K+R ≈ {r5(A_kr)}, chodníky a předprostor ≈ {r5(A_side)}, sjezd ≈ {r5(A_sjezd)} m²; z toho ≈ {r5(A_new_green)} m² na dnešní zeleni. Západní trávník a hřiště zůstávají beze změny.',
        'Bez nového vjezdu: parkoviště používá stávající sjezd rozšířený na 7 m; výjezd má rozhled 50 m na obě strany (oko řidiče 2,5 m od vozovky). Vývěska obce u rohu plotu MŠ se kvůli tomu posune o ≈ 2 m dál od silnice.',
        'Ověřit: vlastnictví a hranice pozemků 235/2, st. 285 a 237/2 geodetem (stání končí 0,5–1 m od hranice s 237/2); okraj silnice 2180/1 patří kraji. '
        f'Rozhledové pole výjezdu zasahuje {ZONE_TXT}; vlastníci neověřeni. Pole zůstane volné jen po dohodě s vlastníkem (souhlas nebo věcné břemeno).',
        'Ověřit: souhlas kraje a správce silnice (KSS LK) se zálivem, přechodem a sjezdem; stanovisko DI PČR k přechodu, K+R a B 20a. Kdyby DI PČR přechod bez chodníku na jižní straně nepovolila, staví se jen čekací plocha a přechod přijde s chodníkem podle ÚP.',
        f'Ověřit: sítě – vytyčit plynovou přípojku PE DN32: podle výkresu C.1 vede ≈ {cz(GAS_SIDE, 2)} m od okraje chodníku, okraj chodníku je tedy v jejím ochranném pásmu 1 m '
        f'(souhlas provozovatele distribuční soustavy, ruční výkop); nový plot je ≈ {cz(GAS_FENCE, 1)} m od ní. Dále kabely nn podél silnice, '
        'betonovou šachtu v zahradě MŠ (≈ 1 m za novým plotem parkoviště) a kanalizaci.',
        'Ověřit: stanice ČHMÚ zůstává na místě beze změny; ČHMÚ jen informovat o stavbě (přesazený rododendron je ≥ 6 m od srážkoměru).',
        'Ověřit: kapacitu K+R jedno ráno sčítáním aut (7:00–8:00). Plná hloubka zálivu je 12,6 m: bez couvání se do ní celé vejde 1 auto, druhé zastaví '
        'částečně v jízdním pruhu nebo zacouvá. Pro 2 plná stání by bylo potřeba ≥ 15,2 m plné hloubky, to by znamenalo zásah do kořenů modřínu nebo do předprostoru; '
        'délku ověří projektant vlečnými křivkami. Když se záliv často zaplní, pomůže posunout začátek MŠ a ZŠ o 10–15 min.',
        '6. stání pro zaměstnance se nevejde bez zhoršení odstupů od fasády nebo od pískoviště MŠ; kdyby ho škola potřebovala, nabízí se jen podélné stání ve dvoře (ověřit otáčení dodávky).',
        'Odvodnění: terén klesá od silnice ke škole, proto liniový žlab přes uličku před bránou do dvora a vpust na západním konci zálivu K+R; vsak navrhne projektant (neověřen).',
        'Sníh: z chodníku a předprostoru na veřejný trávník u přechodu (mimo rozhledová pole a místo vánočního stromu); z parkoviště jen menší vrstva na úzký pás trávníku za východní řadou stání. Ne před bránu dvora a ne pod okna; při velké vrstvě odvoz.',
        f'Stromy: západní konec chodníku a roh nového plotu jsou {cz(D_LARCH, 1)} m od modřínu, {LARCH_RZ_TXT}; čekací plocha u přechodu je '
        f'{cz(D_E388, 1)} m od stromu na jižní straně a leží pod jeho korunou. V kořenových zónách ruční výkop bez betonového lože.',
        'Geometrie je v přesnosti ±0,3 m nad katastrální mapou a ortofotem; ceny jsou orientační (±25 %), bez DPH, výkupů a přeložek sítí.',
    ] + SM.note_texts(DIST),
    'cameras': {'parkoviste': {'pos': [*pt(10.0, -14.0), 15.0], 'target': [*pt(17.0, 5.5), 0.0], 'fov': 50,
                               'note': 'Parkoviště varianty B je u východního sjezdu; výchozí parkingPreset by stál za střechou školy.'}},
}
out = {'meta': meta, 'remove': remove, 'features': F}
OUT_DATA = out
json.dump(out, open(ROOT + '/data/variantB.json', 'w'), ensure_ascii=False, indent=1)

# ------------------------------------------------------------------ kontrola
print('features', len(F), 'ids unique', len({f['id'] for f in F}) == len(F))
print('remove missing in site:', [r for r in remove if r not in SF])
print('dist 235/3 %.1f court %.1f sand %.1f sandbox %.1f playhouse %.1f; K+R to 235/3 %.1f' % (d_court, d_court_red, d_sand, d_sbox, d_house, d_kr_court))
print('hard %.0f park %.0f kr %.0f side %.0f sjezd %.0f new-on-green %.0f taken %.0f taken-paved %.0f' % (A_hard, A_park, A_kr, A_side, A_sjezd, A_new_green, A_taken, A_taken_paved))
print('plots', plots)
print('trees inside hard', trees_hit)
print('meteo inside hard', any(inside(SF['meteo-chmi']['pos'], p) for p in hard))
blds = [f['footprint'] for f in site['features'] if f['kind'] == 'building']
print('min dist hard->buildings', min(poly_dist(p, b) for p in hard for b in blds))
for nm, q, un, c in items: print(f'  {nm}: {q:.1f} {un} x {c} = {q * c / 1000:.0f} tis.')
for nm, c in lump: print(f'  {nm}: {c / 1000:.0f} tis.')
print('sub %.0f vrn %.0f proj %.0f rez %.0f total %.0f' % (sub, vrn, proj, rez, total))
os.makedirs(WORK_OUT, exist_ok=True)
json.dump({'items': [(n, round(q, 1), u, c) for n, q, u, c in items], 'lump': lump, 'sub': sub, 'vrn': vrn, 'proj': proj, 'rez': rez, 'total': total,
           'd_court': d_court, 'd_court_red': d_court_red, 'd_sand': d_sand, 'd_sbox': d_sbox, 'd_house': d_house, 'd_kr_court': d_kr_court,
           'A_hard': A_hard, 'A_park': A_park, 'A_kr': A_kr, 'A_side': A_side, 'A_sjezd': A_sjezd, 'A_new_green': A_new_green,
           'A_taken': A_taken, 'A_taken_paved': A_taken_paved, 'plots': plots}, open(os.path.join(WORK_OUT, 'varB_stats.json'), 'w'), ensure_ascii=False, indent=1)

# ================================================================== kontrolní plán přes ortofoto (--plan)
if '--plan' in sys.argv:
    import cv2
    from PIL import Image, ImageDraw, ImageFont
    FONT = '/System/Library/Fonts/Supplemental/Arial.ttf'; FONTB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
    MAT = {'paving-anthracite-smooth': (70, 72, 78), 'paving-sidewalk-grey': (196, 196, 190), 'paving-sidewalk-smooth': (214, 210, 200),
           'paving-drive-anthracite': (90, 92, 98), 'asphalt-new': (60, 62, 66), 'paving-perm-anthracite': (84, 88, 96),
           'paving-tactile-red': (190, 60, 50), 'grass': (110, 160, 80)}

    def render(u0, u1, v0, v1, ppm, out, title, detail=False):
        W = int((u1 - u0) * ppm); H = int((v1 - v0) * ppm)
        img = cv2.imread(ROOT + '/_work/ortho_local.png')
        LR = json.load(open(ROOT + '/_work/local_raster.json')); RES = LR['res_m_per_px']; X0 = LR['x0']; Y1 = LR['y1']
        B = OUT_DATA
        uu, vv = np.meshgrid(u0 + (np.arange(W) + 0.5) / ppm, v1 - (np.arange(H) + 0.5) / ppm)
        X = O[0] + uu * D[0] + vv * N[0]; Y = O[1] + uu * D[1] + vv * N[1]
        bg = cv2.remap(img, ((X - X0) / RES).astype(np.float32), ((Y1 - Y) / RES).astype(np.float32), cv2.INTER_LINEAR)
        bg = cv2.cvtColor(bg, cv2.COLOR_BGR2RGB).astype(np.float32)
        grey = bg.mean(axis=2, keepdims=True)
        bg = (0.55 * bg + 0.45 * grey) * 0.85 + 20
        im = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8)).convert('RGBA')
        ov = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
        def px(p):
            u, v = uv(p); return ((u - u0) * ppm, (v1 - v) * ppm)
        def pxs(P): return [px(p) for p in P]
        fs = int(max(11, ppm * 0.42)); f = ImageFont.truetype(FONT, fs); fb = ImageFont.truetype(FONTB, int(fs * 1.15)); fsm = ImageFont.truetype(FONT, int(fs * 0.8))
        # parcely
        for p in base['parcels']:
            ring = p['rings'][0]; Q = pxs(ring)
            d.line(Q + [Q[0]], fill=(255, 225, 60, 200), width=2)
        # odstraněné prvky současného stavu – červeně čárkovaně
        for rid in B['remove']:
            g = SF.get(rid)
            if not g: continue
            line = g.get('line') or g.get('polygon')
            if line and g['kind'] in ('fence', 'wall', 'gate'):
                Q = pxs(line)
                for a, b in zip(Q, Q[1:]):
                    n = max(1, int(math.dist(a, b) / 10))
                    for k in range(0, n, 2):
                        t0, t1 = k / n, min(1, (k + 1) / n)
                        d.line([(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0), (a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1)], fill=(230, 40, 40, 230), width=3)
            if g['kind'] == 'shrub' and 'pos' in g:
                x, y = px(g['pos']); r = g.get('r', 1) * ppm
                d.ellipse([x - r, y - r, x + r, y + r], outline=(230, 40, 40, 230), width=2)
                d.line([x - r * 0.6, y - r * 0.6, x + r * 0.6, y + r * 0.6], fill=(230, 40, 40, 230), width=2)
                d.line([x - r * 0.6, y + r * 0.6, x + r * 0.6, y - r * 0.6], fill=(230, 40, 40, 230), width=2)
        # stávající stromy
        for t in site['features']:
            if t['kind'] == 'tree':
                x, y = px(t['pos']); r = t.get('crown_r', 2) * ppm
                d.ellipse([x - r, y - r, x + r, y + r], outline=(40, 120, 40, 160), width=2)
                d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=(40, 90, 30, 230))
        # rozhledová pole
        for g in B['features']:
            if g['kind'] == 'zone':
                Q = pxs(g['polygon']); d.polygon(Q, fill=(255, 150, 0, 38), outline=(255, 140, 0, 170))
        # plochy
        order = ['grass', 'asphalt-new', 'paving-drive-anthracite', 'paving-anthracite-smooth', 'paving-perm-anthracite', 'paving-sidewalk-grey', 'paving-sidewalk-smooth', 'paving-tactile-red']
        surfs = sorted([g for g in B['features'] if g['kind'] == 'surface'], key=lambda g: order.index(g['material']) if g['material'] in order else 0)
        for g in surfs:
            Q = pxs(g['polygon']); c = MAT.get(g['material'], (150, 150, 150))
            if g.get('status') == 'related':
                d.polygon(Q, fill=c + (60,), outline=(255, 255, 255, 150))
            else:
                d.polygon(Q, fill=c + (215,), outline=(20, 20, 20, 220))
        # značení
        for g in B['features']:
            if g['kind'] != 'marking': continue
            col = (255, 255, 255, 240) if g.get('color', 'white') == 'white' else (250, 210, 0, 240)
            if g['type'] == 'zebra':
                P = [uv(p) for p in g['polygon']]; ua, ub = min(p[0] for p in P), max(p[0] for p in P); va, vb = min(p[1] for p in P), max(p[1] for p in P)
                v = vb - 0.25
                while v > va:
                    Q = pxs([xy(ua, v), xy(ub, v), xy(ub, max(va, v - 0.5)), xy(ua, max(va, v - 0.5))]); d.polygon(Q, fill=col); v -= 1.0
            elif g['type'] in ('stall-lines',):
                Q = pxs(g['polygon']); d.line(Q + [Q[0]], fill=col, width=max(1, int(ppm * 0.1)))
            elif g['type'] in ('line-solid',):
                Q = pxs(g['line']); d.line(Q, fill=col, width=max(2, int(ppm * 0.125)))
            elif g['type'] == 'text':
                x, y = px(g['pos']); d.text((x, y), g['text'], fill=col, font=fsm, anchor='mm')
            elif g['type'] == 'symbol':
                x, y = px(g['pos']); d.text((x, y), '♿', fill=col, font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Unicode.ttf', fs), anchor='mm')
        # obruby
        for g in B['features']:
            if g['kind'] == 'curb':
                Q = pxs(g['line']); low = g.get('height', 0.12) <= 0.05
                d.line(Q, fill=(255, 120, 200, 255) if low else (25, 25, 25, 255), width=3)
        # zeleň nová
        for g in B['features']:
            if g['kind'] == 'shrub':
                if 'polygon' in g:
                    Q = pxs(g['polygon']); d.polygon(Q, fill=(40, 140, 50, 200), outline=(20, 80, 20, 255))
                else:
                    x, y = px(g['pos']); r = g.get('r', 1) * ppm
                    d.ellipse([x - r, y - r, x + r, y + r], fill=(200, 80, 150, 170), outline=(120, 30, 90, 255), width=2)
            if g['kind'] == 'tree':
                x, y = px(g['pos']); r = g.get('crown_r', 1.5) * ppm
                d.ellipse([x - r, y - r, x + r, y + r], fill=(60, 170, 60, 170), outline=(20, 90, 20, 255), width=2)
        # ploty, zídky, brány, zábradlí
        for g in B['features']:
            if g['kind'] == 'wall':
                d.line(pxs(g['line']), fill=(120, 110, 100, 255), width=4)
        for g in B['features']:
            if g['kind'] == 'fence':
                col = (20, 110, 40, 255) if g['type'] == 'panel' else (60, 90, 60, 255)
                d.line(pxs(g['line']), fill=col, width=4 if g['type'] == 'panel' else 3)
            if g['kind'] == 'gate':
                Q = pxs(g['line']); d.line(Q, fill=(0, 200, 255, 255), width=6)
            if g['kind'] == 'railing':
                d.line(pxs(g['line']), fill=(230, 30, 30, 255), width=6)
        # vybavení a značky
        for g in B['features']:
            if g['kind'] == 'equipment':
                x, y = px(g['pos']); r = 5
                col = {'lamp': (255, 230, 0, 255), 'christmas-tree-spot': (0, 120, 0, 255), 'mailbox': (240, 200, 0, 255)}.get(g['type'], (240, 240, 240, 255))
                d.rectangle([x - r, y - r, x + r, y + r], fill=col, outline=(0, 0, 0, 255))
            if g['kind'] == 'sign':
                x, y = px(g['pos']); r = 6
                d.ellipse([x - r, y - r, x + r, y + r], fill=(30, 80, 220, 255), outline=(255, 255, 255, 255), width=2)
                h = math.radians(g['heading']); hv = (math.sin(h), math.cos(h))
                du = hv[0] * D[0] + hv[1] * D[1]; dv = hv[0] * N[0] + hv[1] * N[1]
                d.line([x, y, x + du * 18, y - dv * 18], fill=(30, 80, 220, 255), width=3)
                txt = ' + '.join(g['codes']) + (' + E13' if g.get('text') else '')
                d.text((x + 8, y + 6), txt, fill=(20, 40, 160, 255), font=fsm, stroke_width=2, stroke_fill=(255, 255, 255, 230))
        # auta
        for g in B['features']:
            if g['kind'] == 'car':
                u, v = uv(g['pos']); h = math.radians(g['heading']); hv = (math.sin(h), math.cos(h))
                du, dv = hv[0] * D[0] + hv[1] * D[1], hv[0] * N[0] + hv[1] * N[1]
                ax, ay = du, dv; bx, by = -dv, du
                corners = [(u + sx * 2.2 * ax + sy * 0.9 * bx, v + sx * 2.2 * ay + sy * 0.9 * by) for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
                Q = [((cu - u0) * ppm, (v1 - cv) * ppm) for cu, cv in corners]
                d.polygon(Q, fill=(250, 250, 255, 120), outline=(0, 0, 0, 200))
        im = Image.alpha_composite(im, ov); d = ImageDraw.Draw(im)
        # popisky
        for g in B['features']:
            if g['kind'] == 'label':
                x, y = px(g['pos'])
                if 0 < x < W and 0 < y < H:
                    d.text((x, y - 14), g['text'], fill=(0, 0, 0, 255), font=f, anchor='mm', stroke_width=3, stroke_fill=(255, 255, 255, 235))
        for p in base['parcels']:
            ring = p['rings'][0]; cu = np.mean([uv(q)[0] for q in ring]); cv = np.mean([uv(q)[1] for q in ring])
            lab = p['label']; pos = {'235/2': (-28, 18), 'st. 285': (2, 16), '2180/1': (-40, -3.4), '237/2': (31, 12), '235/3': (-20, 28)}.get(lab, (cu, cv))
            x, y = (pos[0] - u0) * ppm, (v1 - pos[1]) * ppm
            if 20 < x < W - 20 and 20 < y < H - 20:
                d.text((x, y), lab, fill=(255, 225, 60, 255), font=fsm, anchor='mm', stroke_width=2, stroke_fill=(0, 0, 0, 200))
        # rozměrové kóty (detail)
        def dim(a, b, txt, off=(0, 0)):
            A = ((a[0] - u0) * ppm, (v1 - a[1]) * ppm); Bp = ((b[0] - u0) * ppm, (v1 - b[1]) * ppm)
            d.line([A, Bp], fill=(255, 255, 255, 255), width=2)
            for P in (A, Bp): d.ellipse([P[0] - 3, P[1] - 3, P[0] + 3, P[1] + 3], fill=(255, 255, 255, 255))
            d.text(((A[0] + Bp[0]) / 2 + off[0], (A[1] + Bp[1]) / 2 + off[1]), txt, fill=(255, 255, 255, 255), font=fsm, anchor='mm', stroke_width=3, stroke_fill=(0, 0, 0, 230))
        if detail:
            dim((-18.2, -1.3), (-2.6, -1.3), 'záliv K+R 15,6 m (plná hloubka 12,6 m + náběhy 1,5 m)', (0, 12))
            dim((-6.0, -0.3), (-6.0, 1.95), '2,25', (22, 0))
            dim((-8.0, 1.95), (-8.0, 3.95), '2,0', (18, 0))
            dim((2.0, -7.0 + 0.2), (6.0, -7.0 + 0.2), '4,0', (0, 12))
            dim((7.6, -0.3), (7.6, -6.3), '6,0', (18, 0))
            dim((13.0, 11.6), (19.0, 11.6), 'ulička 6,0', (0, -12))
            dim((19.0, 11.0), (23.5, 11.0), '4,5', (0, -12))
            dim((-2.55, 6.8), (2.6, 6.8), 'branka 3,0 m v plotu', (0, -12))
            dim((-1.9, -0.3), (-1.9, 6.0), '6,3', (-18, 0))
        # titulek, legenda, měřítko
        d.rectangle([0, 0, W, int(fs * 2.2)], fill=(255, 255, 255, 230))
        d.text((12, int(fs * 1.1)), title, fill=(0, 0, 0, 255), font=fb, anchor='lm')
        leg = [((70, 72, 78), 'záliv K+R'), ((84, 88, 96), 'stání (vsakovací dlažba)'), ((60, 62, 66), 'ulička (asfalt)'), ((196, 196, 190), 'chodník / předprostor'),
               ((190, 60, 50), 'hmatové pásy'), ((20, 110, 40), 'nový plot'), ((230, 30, 30), 'zábradlí'), ((0, 200, 255), 'branka / brána'),
               ((255, 150, 0), 'rozhledová pole 50 m'), ((230, 40, 40), 'ruší se (čárkovaně)'), ((255, 225, 60), 'hranice pozemků'), ((255, 120, 200), 'snížená obruba')]
        lx, ly = 12, int(fs * 2.2) + 14
        d.rectangle([lx - 6, ly - 8, lx + 2 * 260 * fs / 16 + 10, ly + (len(leg) // 2) * (fs + 6) + 4], fill=(255, 255, 255, 220))
        for i, (c, t) in enumerate(leg):
            cx = lx + (i % 2) * 260 * fs / 16; cy = ly + (i // 2) * (fs + 6)
            d.rectangle([cx, cy, cx + fs * 1.4, cy + fs * 0.9], fill=c + (255,), outline=(0, 0, 0, 255))
            d.text((cx + fs * 1.8, cy + fs * 0.45), t, fill=(0, 0, 0, 255), font=fsm, anchor='lm')
        sb = 10 if not detail else 5
        sx, sy = W - 30 - sb * ppm, H - 30
        d.rectangle([sx - 10, sy - fs * 1.6, W - 10, H - 8], fill=(255, 255, 255, 220))
        d.line([sx, sy, sx + sb * ppm, sy], fill=(0, 0, 0, 255), width=4)
        d.text((sx + sb * ppm / 2, sy - fs * 0.8), f'{sb} m', fill=(0, 0, 0, 255), font=fsm, anchor='mm')
        # sever
        nu, nv = (0 * D[0] + 1 * D[1]), (0 * N[0] + 1 * N[1])
        cx, cy = W - 50, int(fs * 2.2) + 45
        d.ellipse([cx - 28, cy - 28, cx + 28, cy + 28], fill=(255, 255, 255, 220))
        d.line([cx, cy, cx + nu * 24, cy - nv * 24], fill=(0, 0, 0, 255), width=4)
        d.text((cx + nu * 34, cy - nv * 34), 'S', fill=(0, 0, 0, 255), font=fb, anchor='mm')
        im.convert('RGB').save(out, quality=90)
        print('saved', out, im.size)


    os.makedirs(WORK_OUT, exist_ok=True)
    render(-64, 46, -13, 30, 18, os.path.join(WORK_OUT, 'B_plan.jpg'), 'Varianta B – alternativní návrh (kontrolní plán přes ortofoto, silnice III/2911 vodorovně)')
    render(-22, 27, -10, 14, 40, os.path.join(WORK_OUT, 'B_plan_detail.jpg'), 'Varianta B – detail vstupu, K+R, přechodu a parkoviště', detail=True)
