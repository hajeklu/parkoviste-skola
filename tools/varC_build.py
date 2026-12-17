"""Varianta C – jednosměrný průjezd za lípou. Spuštění: python3 -I tools/varC_build.py (shapely 2).

Stejné osy jako v B. Od vstupu roste u k Dolní Řasnici, v ke škole.
Plochy a odstupy jsou půdorysné. Sklony, sítě a rozhledy vyžadují zaměření.
"""
import json
import math
from pathlib import Path
import sys

from shapely import Point, Polygon, union_all

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import site_metrics as metrics

DATA = ROOT / 'data'
base = json.loads((DATA / 'base.json').read_text())
site = json.loads((DATA / 'site.json').read_text())['features']
present = {f['id']: f for f in site}
common = {f['id'][2:]: f for f in json.loads((DATA / 'variantB.json').read_text())['features']}
parcels = {p['label']: Polygon(p['rings'][0], p['rings'][1:]) for p in base['parcels']
           if p['label'] in ('235/2', 'st. 285', '2180/1', '237/2', '2189/5', '2479')}
features = {}
cos, sin = math.cos(math.radians(41)), math.sin(math.radians(41))
EAST, WEST, SCHOOL, ROAD = 49, 229, 319, 139


def xy(u, v):
    return [round(27.35 + u*cos - v*sin, 3), round(7.26 + u*sin + v*cos, 3)]


def path(*points):
    return [xy(*p) for p in points]


def rect(x0, x1, y0, y1):
    return path((x0, y0), (x1, y0), (x1, y1), (x0, y1))


def add(key, kind, **props):
    assert key not in features and 'c-' + key not in present
    features[key] = dict(id='c-' + key, kind=kind, **props)


def reuse(*keys):
    for key in keys:
        f = common[key]
        add(key, **{k: v for k, v in f.items() if k != 'id'})


def surface(key, polygon, material='paving-sidewalk-grey', offset=.14, **props):
    add(key, 'surface', material=material, offset=offset, polygon=polygon, **props)


def curb(key, *points, height=.12, width=.15):
    add(key, 'curb', width=width, height=height, line=path(*points))


def paint(key, kind, **props):
    add(key, 'marking', type=kind, color='white', offset=.04, **props)


def label(key, u, v, z, text):
    detail = key in ('branka', 'dvur', 'spojka', 'pokracovani')
    add('lb-' + key, 'label', pos=xy(u, v), z=z, text=text, **({'layer': 'detail'} if detail else {}))


def sign(key, u, v, heading, codes, **props):
    add('zn-' + key, 'sign', pos=xy(u, v), heading=heading, codes=codes, **props)


def person(key, u, v, heading, age, color, offset=.14):
    add('osoba-' + key, 'person', layer='life', pos=xy(u, v), heading=heading, age=age,
        pose='walk', color=color, offset=offset)


def car(key, u, v, heading, model, color):
    add('auto-' + key, 'car', layer='life', type=model, pos=xy(u, v), heading=heading, color=color)


# Hlavní vstup a záliv zůstávají na straně školy. U sjezdu pokračuje nový chodník.
remove = [
    'fence-school-road-west', 'wall-school-road-west', 'fence-school-road-east', 'gate-school-entrance',
    'fence-school-path-west-south', 'fence-school-path-west-north', 'wall-school-path-west-south',
    'wall-school-path-west-north', 'fence-school-path-east', 'wall-school-path-east',
    'bin-school-1', 'bin-school-2', 'shrub-road-1', 'shrub-road-2', 'shrub-road-3', 'shrub-rhododendron',
    'sign-a12-rasnice', 'path-school-entrance', 'gate-sjezd-east', 'fence-school-ne',
    'board-obec', 'mailbox-sjezd', 'sjezd-east',
]
reuse('plot-zapad-ponechany', 'zidka-zapad-ponechana', 'plot-zapad-novy', 'zivy-plot-zapad',
      'rododendron-maly', 'rododendron-velky', 'clear-rododendron', 'plot-cesta-zapad', 'zidka-cesta-zapad',
      'plot-cesta-vychod', 'zidka-cesta-vychod', 'popelnice-1', 'popelnice-2', 'v12c-zapad',
      'zn-a12-rasnice', 'zn-b20a-frydlant')

# Původní chodník o 5 cm nad terénem by protínal náběh i pruh K+R. Zachovat
# jeho zadní část a u branky plynule navázat na novou dlažbu.
old_path = present['path-school-entrance']['polygon']
surface('puvodni-cesta', [old_path[0], old_path[1], xy(2.6, 6), xy(-2.55, 6)], 'asphalt', .05,
        ramp={'from': xy(0, 6), 'to': xy(0, 7.8), 'offset_from': .14, 'offset_to': .05})

# K+R. Záliv pokračuje do levé části původní široké vstupní cesty, zásobování má vlastní bránu.
lip, back, walk = -.30, 2.15, 4.15
bay = [(-18.2, lip), (-16.8, back), (-1.6, back), (-.2, lip)]
surface('kr-zaliv', path(*bay), 'paving-anthracite-smooth', .022)
surface('chodnik-kr', path(*bay, (-.2, walk), (-18.2, walk)))
surface('travnik-plyn', rect(-18.2, -2.55, walk, 6), 'grass', .03)
curb('kr-zapad', *bay[:2], height=[.02, .12])
curb('kr-hrana', *bay[1:])
for i, a in enumerate((-16.8, -9.2), 1):
    paint('kr-stani-' + str(i), 'stall-lines', polygon=rect(a, a+7.6, lip, back), width=.1)
    paint('kr-napis-' + str(i), 'text', pos=xy(a+3.8, .93), text='K+R', heading=WEST, size=1.1, text_width=1.45)
sign('kr', -3.2, 5.55, EAST, ['K+R'], text='Po–Pá 6–17 h|max. 2 min')
car('kr', -13.6, .99, WEST, 'estate', '#376557')
person('rodic', -12.8, 2.8, EAST, 'adult', '#3c5788')
person('skolak', -10.6, 3.2, EAST, 'child', '#ce4d33')
label('kr', -10.6, .8, 3.5, '2× K+R u chodníku')

# Vstup s posunutou brankou, zalomeným zábradlím a samostatnou plochou pro kola a čekání.
surface('predprostor', path((-2.55, walk), (-.2, walk), (-.2, lip), (.5, lip), (.5, 1.8),
                            (3.5, 1.8), (3.5, lip), (7, lip), (7, 2.15), (7, 3.3), (6.2, 4.15),
                            (5.4, 4.15), (5.4, 6), (-2.55, 6)), 'paving-sidewalk-smooth')
add('branka', 'gate', type='swing-double', height=1.45, open=.9, swing_side=1, color='#375746',
    line=path((-1.7, 6), (.1, 6)), note='Pěší branka se samozavíračem mimo osu přechodu.')
for side, points in [('zapad', [(-2.55, 6), (-1.7, 6)]),
                     ('vychod', [(.1, 6), (7.35, 6), (7.35, 2.45), (9, 2.45), (9.5, 3.25),
                                 (12.7, 3.25), (13.35, 2.45), (14.36, 2.45)])]:
    add('plot-' + side, 'fence', type='panel', height=1.45, posts=2.4, color='#375746', line=path(*points))
add('zabradli', 'railing', type='school', height=1.05, color='galvanized',
    line=path((-1.6, 2.4), (-1.38, 2.4), (-.45, .8), (.2, .8)))
curb('ob-predprostor-z', (-.2, lip), (.5, lip), height=[.12, .02])
curb('ob-predprostor-v', (3.5, lip), (4.6, lip), (7, lip), height=[.02, .12, .12])
add('lavicka', 'equipment', type='bench', pos=xy(6.45, 3.0), heading=ROAD)
add('stojan', 'equipment', type='bike-rack', pos=xy(4.05, 5.45), size=[2.5, .6, .8], heading=ROAD)
person('vchod', -.85, 4.5, SCHOOL, 'child', '#e3a331')
label('branka', -.8, 6, 2.25, 'Branka pro pěší')
label('dvur', 16.3, 2.45, 2.2, 'Brána pro zásobování')
label('stromy', 34.8, 13.4, 9.5, 'Lípa zůstává')

# Přechod mezi stromy. Stejný náběh na dlažbě i hmatových prvcích každého nástupiště.
south = -6.35
paint('prechod', 'zebra', width=3, stripe=.5, heading=SCHOOL, line=path((2, lip), (2, south)),
      polygon=rect(.5, 3.5, south, lip))
for side, edge, end in [('sever', lip, 1.8), ('jih', south, -8.45)]:
    dy = .4 if end > edge else -.4
    ramp = {'from': xy(2, edge+dy), 'to': xy(2, end), 'offset_from': .03, 'offset_to': .14}
    tactile = dict(ramp, offset_from=.043, offset_to=.153)
    pad = rect(.5, 3.5, edge, end)
    surface('najezd-' + side, pad, ramp=ramp)
    curb('snizena-' + side, (.5, edge), (3.5, edge), height=.02)
    for name, poly in [('varovny', rect(.5, 3.5, edge, edge+dy)), ('signalni', rect(1.6, 2.4, edge+dy, end))]:
        surface(name + '-' + side, poly, 'paving-tactile-red', .153, thickness=.04, ramp=tactile)
# Zkosené boky jižního vysazení. Jihozápadní roh ustupuje menšímu stromu.
for key, u, outward in [('zapad', .5, -1), ('vychod', 3.5, 1)]:
    a, b = u+.28*outward, u+(.6 if outward > 0 else 1.25)*outward
    side = [(u, south), (a, south), (b, -6.92), (u, -8.45)]
    surface('roh-' + key, path(*side), ramp=features['najezd-jih']['ramp'])
    curb('ob-roh-' + key, *side[:3], height=.02)
sign('ip6-s', 4.12, .46, EAST, ['IP6'], fluo=True)
sign('ip6-j', -.21, -6.98, WEST, ['IP6'], fluo=True)
for name, u, v, h in [('sever', 5.35, .58, ROAD), ('jih', .1, -8.45, SCHOOL)]:
    add('lampa-' + name, 'equipment', type='lamp', pos=xy(u, v), heading=h)
person('prechod', 1.65, -3.5, SCHOOL, 'adult', '#835070', .015)
label('prechod', 2, -3.4, 1.95, 'Osvětlený přechod')

# Chodník ke škole kříží jen původní zásobovací sjezd. Brána je až za chodníkem.
surface('chodnik-vychod', rect(7, 13.7, lip, 2.15), ramp={
    'from': xy(12, 0), 'to': xy(13.7, 0), 'offset_from': .14, 'offset_to': .085})
surface('plocha-vyveska', path((9, 2.15), (13.35, 2.15), (12.65, 3.15), (9.6, 3.15)))
add('vyveska', 'equipment', type='board', pos=xy(10.65, 2.82), heading=ROAD)
add('schranka', 'equipment', type='mailbox', pos=xy(12.25, 2.79), heading=ROAD, color='#f2c200')
surface('sjezd-dvur', [xy(13.7, lip), xy(18.95, lip), xy(18.95, 2.15),
                       *present['sjezd-east']['polygon'][2:], xy(13.7, 2.15)],
        'paving-drive-anthracite', .085, ramp={
            'from': xy(16, 2.15), 'to': xy(16, 3.04), 'offset_from': .085, 'offset_to': .03})
curb('ulice-1', (7, lip), (12, lip), (13.7, lip), height=[.12, .12, .045])
curb('ob-dvur', (13.7, lip), (18.95, lip), height=.045)
curb('ulice-2', (18.95, lip), (20.65, lip), (24.3, lip), height=[.045, .12, .12])
add('brana-dvur', 'gate', type='swing-double', height=1.5, open=0, color='#457754',
    line=path((14.36, 2.45), (18.36, 2.45)))
reuse('v12c-vychod')
add('v12c-vyjezd', 'marking', type='line-solid', color='yellow', width=.125,
    line=path((19.5, -.43), (24.1, -.43)))

# Pěší cesta vede po straně u školy, za plotem zůstává dětský domeček i hřiště.
# U kmene ustupuje do úzkého pruhu zahrady, aby bylo více místa pro kořeny.
fence = [(18.36, 2.45), (23.55, 2.45), (23.55, 8), (25.05, 14), (25.05, 17),
         (25.45, 19.2), (25.35, 36.31)]
add('plot-ms', 'fence', type='mesh', height=1.5, posts=2.4, color='#3f5e3a', line=path(*fence))
exit_left = [(24.3, lip), (25.35, 1.65), (25.75, 4), (25.75, 8), (27, 14), (27, 17), (27.45, 19.2)]
exit_right = [(32, -.55), (30.15, 1.7), (29.55, 4), (29.55, 10), (30.3, 14),
              (30.78, 16), (31.4, 18), (32.35, 19.2)]
foot = [(18.95, lip), *exit_left, (25.55, 19.2), (25.15, 17), (25.15, 14),
        (23.65, 8), (23.65, 2.15), (18.95, 2.15)]
surface('chodnik-ms', path(*foot), ramp={'from': xy(18.95, 0), 'to': xy(20.65, 0),
                                         'offset_from': .085, 'offset_to': .14})
surface('vyjezd', path(*exit_left, *reversed(exit_right)), 'paving-drive-anthracite', .025)
curb('vyjezd-pesi', *exit_left)
curb('vyjezd-lipa', *exit_right, height=[.02] + [.09]*(len(exit_right)-1))
sign('zakaz-vjezdu', 31.2, 1.7, ROAD, ['B2'])
sign('prednost', 25.47, 4.1, SCHOOL, ['P4'])
label('vyjezd', 27.8, 1.8, 2, 'Výjezd u školy')
label('spojka', 24.9, 11.6, 1.3, 'Pěšky k brance')
person('pesky', 24.75, 9, ROAD, 'adult', '#347891')
person('u-skoly', 10.1, 1.1, WEST, 'adult', '#bd5d3b')

# Natočená řada kopíruje volný prostor mezi skupinou stromů a prašnou cestou.
# a roste podél řady směrem k příjezdu, h od uličky k čelu auta.
tilt = 13
ca, sa = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))


def row(a, h):
    return 27.55 + a*ca + h*sa, 27 - a*sa + h*ca


def strip(a, b, low, high):
    return path(row(a, low), row(b, low), row(b, high), row(a, high))


depth = 5.25
cuts = [0, 3.6] + [3.6 + i*2.55 for i in range(1, 7)]
end = cuts[-1]
# Číslování od vjezdu, vyhrazené stání na konci u pěší trasy.
parked = {1: ('estate', '#7b8290'), 2: ('hatch', '#96382f'), 4: ('suv', '#294966'),
          5: ('sedan', '#dddeda'), 6: ('hatch', '#3f5361')}
for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
    n = len(cuts)-1-i
    material = 'paving-anthracite-smooth' if i == 0 else 'paving-perm-grey'
    bay = strip(a, b, 0, depth)
    surface(f'park-stani-{n}', bay, material, .03)
    paint(f'stani-{n}', 'stall-lines', polygon=bay, width=.1)
    center = (a+b)/2 + (.6 if i == 0 else 0)
    curb(f'doraz-{n}', row(center-.77, 4.43), row(center+.77, 4.43), height=.135, width=.16)
    if n in parked:
        car(str(n), *row(center, 2.58), SCHOOL+tilt, *parked[n])
paint('ztp', 'symbol', symbol='wheelchair', pos=xy(*row(2.4, 2.1)), size=1.45, heading=SCHOOL+tilt)
paint('ztp-okraj', 'line-solid', line=path(row(1.2, 0), row(1.2, depth)), width=.1)
for i in range(5):
    paint(f'ztp-sraf-{i}', 'line-solid', line=path(row(.07, i+.1), row(1.14, i+1.06)), width=.09)
sign('ztp', *row(2.6, 7.35), ROAD+tilt, ['IP12', 'O1'])
label('parkoviste', *row(8.7, 5.45), 2.65, 'Parkoviště · 6 + 1 ZTP')
# Chodník kolem čel vozů od nejvzdálenějšího stání, bez obruby u ZTP.
west = [(27.45, 19.2), (27.45, 26.55), row(0, 0)]
surface('chodnik-park', path(*west, row(0, depth), row(17.4, depth), row(17.4, 7.05),
                             row(0, 7.05), (25.55, 34.05), (25.55, 19.2)),
        'paving-sidewalk-smooth', .05, ramp={'from': xy(26, 19.2), 'to': xy(26, 21.45),
                                           'offset_from': .14, 'offset_to': .05})
curb('ulicka-zapad', west[0], (27.45, 21.45), *west[1:], height=[.12, .03, .03, .02])
curb('okraj-chodniku', row(0, 7.05), row(17.4, 7.05), height=.075, width=.1)
person('od-auta', *row(9.5, 6.09), WEST+tilt, 'adult', '#9c3c39', .05)
# Ulička průjezdná i při obsazení všech stání. Na západě přechází do samostatného výjezdu.
island = [exit_right[-1], (33.65, 19.49), (35.4, 19.1), row(12, -6), row(end, -6)]
surface('park-ulicka', path(*west, row(end, 0), *reversed(island)), 'asphalt-new', .025)
curb('lem-ostrova', *island, height=.09)
curb('konec-rady', row(end, 0), row(end, depth), height=.08)

# Prvních asi 10 m větve od místní silnice obnovit. Dál původní stopa pokračuje
# za řadou aut. Modeluje se jen viditelná část podle ortofota, bez započtení do obnovy.
fork = [(53, 25.5), (55.35, 28.1)]
surface('prasna-cesta', path(*fork, (52.1, 30), (49, 30.95), (46.4, 32.5), (43, 34.25),
                             (39.9, 35.1), (37.8, 35.45), (33.4, 39.9), (30.1, 41.75),
                             (27.5, 43.25), (25.7, 44.4), (25.4, 43.57), (27, 41.55),
                             (31.7, 38.3), (35.4, 34.7), (37.4, 33.25), (41.35, 32.4),
                             (46.6, 30.08), (49.3, 28.15)), 'gravel', .018,
        note='Pokračování cesty bez stavebních úprav. Průchod a průjezd k dalším pozemkům ověřit.')
outside = [row(end, 0), (47.85, 22.42), (49.1, 22.85), (50.5, 24), (51.8, 24.78), *fork,
           (59.5, 24.35), (61.3, 23), (62.55, 22.55), (64.65, 22.75)]
inside = [row(end, -6), (47, 16.55), (48.5, 16.63), (50.18, 17.12), (51.7, 18.46),
          (53.5, 19.9), (54.65, 20.42), (55.9, 20.51), (57.1, 20.16), (58.45, 19.13),
          (59.95, 17.52), (61.1, 15.55)]
surface('prijezd', path(*outside, *reversed(inside)), 'paving-drive-anthracite', .025)
curb('prijezd-u-stromu', *inside, height=.07)
curb('prijezd-odboceni', *outside[:6], height=.07)
sign('park', 50.1, 24.45, EAST+32, ['IP12'], ip12_text='ZŠ a MŠ', text='Po–Pá 6–17 h')
label('vjezd', 59.05, 24.7, 2.5, 'Vjezd po opravené cestě')
label('pokracovani', 36.7, 35, 2.45, 'Prašná cesta pokračuje')


def arrow(key, u, v, degrees):
    t = math.radians(degrees)

    def at(l, w):
        return u+l*math.cos(t)-w*math.sin(t), v+l*math.sin(t)+w*math.cos(t)

    paint('sipka-'+key, 'line-solid', width=.24, lines=[
        path(at(-1.55, 0), at(1.34, 0)), path(at(.21, -.71), at(1.45, 0), at(.21, .71))])


arrow('vjezd', 58.9, 21.67, 144)
arrow('odbocka', 51.3, 20.98, 221)
arrow('park', *row(12.2, -3), 180-tilt)
arrow('oblouk', 30.85, 20.48, 224)
arrow('vyjezd', 27.65, 6.35, 270)
add('snih', 'zone', type='snow', polygon=rect(38.2, 44.8, 14.45, 16.15))
for direction, x, lane, delta in [('rasnice', 3.5, -1.95, 50), ('frydlant', .5, -5.24, -50)]:
    for side, v in [('sever', lip+.5), ('jih', south-.5)]:
        add('rozhled-'+direction+'-'+side, 'zone', type='sight',
            polygon=path((x, v), (x, lane), (x+delta, lane)))
    add('rozhled-vyjezd-'+direction, 'zone', type='sight',
        polygon=path((27.7, 2.8), (27.7, lane), (27.7+delta, lane)))


def paving(keys):
    return union_all([Polygon(features[k]['polygon']) for k in keys])


# Stopa zadní nápravy. Dva protisměrné oblouky odbočky, přímá ulička,
# oblouk okolo stromu a dorovnání před napojením na hlavní silnici.
poses = []


def arc(u, v, r, start, end):
    t = math.radians(start)
    step = 1 if r > 0 else -1
    for degree in range(start, end+step, step):
        a = math.radians(degree)
        poses.append((u+r*(math.sin(a)-math.sin(t)), v-r*(math.cos(a)-math.cos(t)), a))


poses.append((62.5, 18.47, math.radians(140)))
arc(59.25, 21.2, 5.6, 140, 224)
arc(*poses[-1][:2], -5.6, 224, 180-tilt)
u, v, t = poses[-1]
first = 35.4+6.1*math.sin(t)
arc(first, v+(u-first)*sa/ca, 6.1, 180-tilt, 256)
u, v, t = poses[-1]
arc(u+(11-v)/math.tan(t), 11, 7, 256, 270)
poses.append((poses[-1][0], 4.1, math.radians(270)))
boxes = [Polygon([xy(u+l*math.cos(t)-w*math.sin(t), v+l*math.sin(t)+w*math.cos(t))
                  for l, w in [(-1.05, -.925), (3.65, -.925), (3.65, .925), (-1.05, .925)]])
         for u, v, t in poses]
swept = union_all([a.union(b).convex_hull for a, b in zip(boxes, boxes[1:])])
add('prujezd', 'zone', type='swept', polygon=list(swept.simplify(.035).exterior.coords)[:-1],
    note='Orientační průjezd osobního auta 4,7 × 1,85 m od odbočky po hranici silnice. Bez odbočení na silnice a parkovacích manévrů.')
driving = paving(['prijezd', 'park-ulicka', 'vyjezd'])
all_features = list(features.values())
paved = paving(k for k, f in features.items() if f['kind'] == 'surface' and
               f['material'] not in ('grass', 'gravel') and k != 'puvodni-cesta')
park_polys = metrics.park_polys(all_features, 'C')
park = union_all([Polygon(p) for p in park_polys])
distances = metrics.park_distances(park_polys, site, base)

# Kontroly nad stejnými polygony, které se vykreslí. Rezerva v půdorysu není
# vymezením kořenové zóny ani náhradou dopravního posouzení.
assert all(present[k]['kind'] not in ('tree', 'trees') for k in remove)
assert all(f['kinds'] == ['shrub'] for f in all_features if f['kind'] == 'clear')
assert all(Polygon(f['polygon']).is_valid for f in all_features if 'polygon' in f)
assert len(park_polys) == 8 and parcels['237/2'].buffer(.1).contains(park)
assert paved.difference(union_all(list(parcels.values()))).area < .01
assert not any(paved.intersects(Polygon(f['footprint'])) for f in site if f['kind'] == 'building')
assert driving.union(Polygon(present['road-local-north']['polygon'])).contains(swept.buffer(.3))
footway = paving(['chodnik-park', 'chodnik-ms', 'sjezd-dvur', 'chodnik-vychod', 'predprostor'])
assert footway.geom_type == 'Polygon' and driving.intersection(footway).area < .001
assert driving.intersection(parcels['235/2']).area < .01
assert driving.intersects(Polygon(present['road-iii-2911']['polygon']))
assert all(driving.disjoint(Point(f['pos'])) for f in features.values() if f['kind'] == 'sign')
assert swept.disjoint(paving(k for k in features if k.startswith('park-stani-')))
track = paving(['prasna-cesta'])
assert paved.intersection(track).area < .001
assert all(track.distance(Point(f['pos'])) > .75 for f in site if f['kind'] == 'tree')
assert all(track.distance(Point(p[:2])) > .75 for f in site if f['kind'] == 'trees' for p in f['items'])
for key in ('playground-sand', 'play-sandbox', 'play-house'):
    assert paved.disjoint(Polygon(metrics.footprint(present[key])))
for f in site:
    if f['kind'] == 'tree':
        assert paved.distance(Point(f['pos'])) > f['crown_r'], f['id']
    if f['kind'] == 'trees':
        assert all(paved.distance(Point(p[:2])) > p[3] for p in f['items'])

# Plocha před novým oplocením, bez původní přístupové cesty a sjezdu do dvora.
front = Polygon(path((-18.2, -.5), (24.3, -.5), (24.3, 2.45), (13.35, 2.45), (12.7, 3.25),
                     (9.5, 3.25), (9, 2.45), (7.35, 2.45), (7.35, 6), (-18.2, 6)))
edge = Polygon(path(*fence[1:-1], (25.6, 19.2), (25.6, 2.45)))
garden = parcels['235/2'].intersection(front.union(edge))
garden_loss = garden.difference(Polygon(old_path).union(Polygon(present['sjezd-east']['polygon'])))
linden = present['tree-e448-n402']
clearance = paved.distance(Point(linden['pos'])) - linden['crown_r']


def sqm(geom):
    return f'≈ {round(geom.area / 5)*5} m²'


stats = {
    'Stání pro zaměstnance': '7 (6 běžných a 1 vyhrazené ZTP)',
    'Stání K+R': '2 u školy, každé 7,6 × 2,45 m, návrh na 2 minuty',
    **metrics.stat_texts(distances),
    'Nové zpevněné plochy': f'{sqm(paved)} včetně předláždění (parkoviště {sqm(park)})',
    'Kácení stromů': '0 stromů. Lípa zůstává, oba rododendrony se přesadí.',
    'Nová výsadba': 'Živý plot u školy, plocha pod lípou zůstane zelená.',
    'Přechod pro chodce': 'Osvětlený, šířka 3 m, délka asi 6 m, osa 2 m od vstupu',
    'Zásobování': 'Vlastní bránou za chodníkem, mimo příchod dětí a pobyt na zahradě.',
    'Zábor zahrady školy': f'{sqm(garden_loss)} u vstupu a podél plotu, z toho {sqm(garden_loss.intersection(paved))} zpevněno. Stání a průjezd jsou mimo zahradu.',
    'Dotčené pozemky': '237/2, 2189/5 a 2479 u parkoviště a příjezdu. U školy 235/2, st. 285 a 2180/1.',
    'Orientační cena': 'Bez odhadu. Závisí na podloží cesty, odvodnění, ochraně kořenů a úpravách sjezdů.',
}
assert list(stats) == list(json.loads((DATA / 'variantA.json').read_text())['meta']['stats'])
notes = [
    'Od křižovatky se jede po vedlejší silnici a z ní na prašnou cestu. Opravil by se jen její začátek, zhruba 10 m. Před pokračováním cesty odbočí auta vlevo na parkoviště a vyjedou podél plotu na silnici před školou. Bílé šipky ukazují směr jízdy.',
    'Lípa vpravo od školy se nekácí. Poloha a druh stromů jsou v modelu orientační. U výjezdu je mezi dlažbou a průmětem koruny jen asi '
    f'{round(clearance*10)*10} cm. Polohu kmene, rozsah kořenů a ochranný prostor všech dotčených stromů musí v terénu určit arborista. Pokud výjezd zasáhne do kořenů, je třeba změnit trasu nebo ubrat stání.',
    'Zaměstnanci jdou podél čel aut a plotu přímo k brance. Cestou kříží jen vjezd pro zásobování. Brána se proto posune za chodník. Vývěska a schránka se přemístí blíž ke škole. Kvůli chodníku se před domkem na hraní posune část plotu do zahrady.',
    'Na straně k dětskému hřišti vede mezi auty a plotem chodník. Nejbližší místo je vyhrazené pro ZTP. Má 3,6 × 5,25 m včetně bočního pásu 1,2 m. Ostatní místa mají 2,55 × 5,25 m. Před projektem zaměřit sklony, obruby a návaznost na bezbariérový vstup.',
    'Při plném parkovišti může auto projet bez otáčení. Oranžová plocha ve vrstvě rozhledů ukazuje průjezd vozu 4,7 × 1,85 m mezi silnicemi. Odbočení ze silnice a na silnici, parkovací manévry, provoz na pokračující cestě i průjezd techniky je třeba ověřit zvlášť.',
    'Žlutá pole ukazují rozhled do 50 m. U výjezdu je nutné prověřit viditelnost přes stromy směrem ke křižovatce. S obcí, KSS LK a dopravní policií je třeba projednat obě napojení, jednosměrný provoz, přechod a návrh třicítky v době provozu školy.',
    'Nejdřív ověřit hranice, vlastníky a právo průjezdu na 237/2, 2189/5 a 2479. Stopa prašné cesty je odhadnutá z ortofota. Její pokračování musí zůstat přístupné. Je třeba zaměřit břeh potoka a navrhnout odvodnění i místo pro sníh mimo kořeny.',
    'Z Dolní Řasnice řidič mine přechod a zastaví v zálivu K+R. Dítě vystoupí pravými dveřmi na chodník. Z opačného směru záliv přímo přístupný není. Prověřit rozhled přes stojící auta, prostor pro manévrování a návaznost přechodu na cestu na druhé straně silnice.',
    'U vstupu se přesadí rododendrony a odstraní dva malé keře. Před výkopy vytyčit plyn a kabely. Plocha dlažby zahrnuje i obnovu stávajících povrchů. Nezpevněné pokračování prašné cesty do ní nepočítáme.',
    'Od nejbližšího okraje stání nebo uličky, bez příjezdu, výjezdu a zálivu K+R, '
    f'je to k parcele sportovního hřiště {metrics.fmt_m(distances["court"])}, k pískovišti MŠ '
    f'{metrics.fmt_m(distances["play_all"]["pískoviště MŠ"])} a k dětskému hřišti za školou '
    f'{metrics.fmt_m(distances["play_all"]["dětské hřiště za školou"])}.',
]


def camera(pos, target, fov):
    return dict(pos=[*xy(*pos[:2]), pos[2]], target=[*xy(*target[:2]), target[2]], fov=fov)


meta = dict(
    title='Varianta C – za lípou',
    summary='Z vedlejší silnice se vjíždí po opraveném začátku prašné cesty. Za lípou je sedm stání pro zaměstnance. Auta vyjíždějí podél plotu školky na silnici před školou. K brance vede chodník a u školy zůstávají dvě místa K+R. Lípa zůstává, trasu výjezdu musí prověřit arborista.',
    stats=stats, notes=notes, cameras={
        'ptaci': dict(camera((6, -23, 80), (23, 14, 0), 47),
                      portrait=camera((-39, -5, 84), (22, 14, 0), 59)),
        'plan': dict(camera((24, 14.95, 108), (24, 15, 0), 40),
                     portrait=camera((21.95, 15, 108), (22, 15, 0), 56)),
        'parkoviste': dict(camera((22, 5, 53), (41, 16, 0), 49),
                           portrait=camera((-3, 7, 67), (39, 17, 0), 60)),
        'vchod': camera((2.35, -9.6, 1.65), (-.6, 7, 1.5), 65),
    })
out = dict(meta=meta, remove=remove, features=all_features)
(DATA / 'variantC.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print(f'{len(all_features)} prvků, {paved.area:.1f} m², parkoviště {park.area:.1f} m²')
print(distances)
print({k: round(paved.intersection(p).area, 1) for k, p in parcels.items()})
