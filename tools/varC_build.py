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

# Vstup s posunutou brankou, zalomeným zábradlím a samostatnou plochou pro kola a čekání. Přechod pro chodce návrh
# nemá (obec ho zatím neplánuje), předprostor má u silnice běžnou obrubu.
surface('predprostor', path((-2.55, walk), (-.2, walk), (-.2, lip), (7, lip), (7, 2.15), (7, 3.3), (6.2, 4.15),
                            (5.4, 4.15), (5.4, 6), (-2.55, 6)), 'paving-sidewalk-smooth')
add('branka', 'gate', type='swing-double', height=1.45, open=.9, swing_side=1, color='#375746',
    line=path((-1.7, 6), (.1, 6)), note='Pěší branka se samozavíračem.')
for side, points in [('zapad', [(-2.55, 6), (-1.7, 6)]),
                     ('vychod', [(.1, 6), (7.35, 6), (7.35, 2.45), (9, 2.45), (9.5, 3.25),
                                 (12.7, 3.25), (13.35, 2.45), (14.36, 2.45)])]:
    add('plot-' + side, 'fence', type='panel', height=1.45, posts=2.4, color='#375746', line=path(*points))
add('zabradli', 'railing', type='school', height=1.05, color='galvanized',
    line=path((-1.6, 2.4), (-1.38, 2.4), (-.45, .8), (.2, .8)))
curb('ob-predprostor', (-.2, lip), (7, lip))
add('lavicka', 'equipment', type='bench', pos=xy(6.45, 3.0), heading=ROAD)
add('stojan', 'equipment', type='bike-rack', pos=xy(4.05, 5.45), size=[2.5, .6, .8], heading=ROAD)
person('vchod', -.85, 4.5, SCHOOL, 'child', '#e3a331')
label('branka', -.8, 6, 2.25, 'Branka pro pěší')
label('dvur', 16.3, 2.45, 2.2, 'Brána pro zásobování')
label('stromy', 34.8, 13.4, 9.5, 'Lípa zůstává')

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
add('v12c-vychod', 'marking', type='line-solid', color='yellow', width=.125, line=path((.1, -.42), (12.3, -.42)),
    note='V 12c zákaz zastavení od zálivu K+R ke sjezdu: auta nezastavují v jízdním pruhu před předprostorem.')
add('v12c-vyjezd', 'marking', type='line-solid', color='yellow', width=.125,
    line=path((19.5, -.43), (24.1, -.43)))

# Pěší cesta vede po straně u školy, za plotem zůstává dětský domeček i hřiště.
# U kmene ustupuje do úzkého pruhu zahrady, aby bylo více místa pro kořeny.
fence = [(18.36, 2.45), (23.55, 2.45), (23.55, 8), (24.65, 14), (24.75, 17.45),
         (25.45, 19.2), (25.35, 36.31)]
add('plot-ms', 'fence', type='mesh', height=1.5, posts=2.4, color='#3f5e3a', line=path(*fence))
# Osa jednosměrky. Vjezd a výjezd spojuje jediný kružnicový oblouk
# tečný k oběma přímkám. Úhly v půdorysu měříme od osy u proti směru hodin.
entry_u, entry_v = 62.5, 21
exit_u = 27.55
angle_in, angle_out = 180, 266
radius = 6.35
t0, t1 = map(math.radians, (angle_in, angle_out))
slope = math.cos(t1)/math.sin(t1)
cy = entry_v - radius
cx = exit_u + slope*(cy-radius*math.cos(t1)) - radius*math.sin(t1)
straight = entry_u - cx


def lane(a, h=0):
    """a podél příjezdu od vedlejší silnice, h kolmo doprava ke stáním."""
    return entry_u-a, entry_v+h


def bend(degree, offset=0):
    t = math.radians(degree)
    return cx+(radius+offset)*math.sin(t), cy-(radius+offset)*math.cos(t)


half, exit_half = 2.15, 1.95
exit_left = [(24.3, lip), (25.35, 1.65), (25.75, 4), (25.95, 8), (26.4, 14), (26.55, 17.45)]
exit_right = [(32, -.55), (30.15, 1.7), (29.8, 4), (30.05, 10), (30.32, 14), bend(angle_out, -exit_half)]
foot = [(18.95, lip), *exit_left, (24.85, 17.45), (24.75, 14),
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

# Šířky jsou kolmé k bokům aut. Čela i ústí řady jsou rovnoběžná s vjezdem.
angle = 60
beta = math.radians(angle)
width, length = 2.5, 5.1
depth = length*math.sin(beta) + width*math.cos(beta)
cuts = [0, 3.6] + [3.6 + i*width for i in range(1, 7)]
end = cuts[-1]
front = entry_u - 26.1  # čelo vyhrazeného stání u chodníku
heading = (EAST - angle_in + angle) % 360


def station(i, h):
    return front - i/math.sin(beta) + (h-depth)/math.tan(beta)


def stall(i, h):
    """i od krajní čáry ZTP napříč stáními, h od uličky kolmo k řadě."""
    return lane(station(i, h), half+h)


# Číslování od vjezdu, vyhrazené stání na konci u pěší trasy.
parked = {1: ('estate', '#7b8290'), 2: ('hatch', '#96382f'), 4: ('suv', '#294966'),
          5: ('sedan', '#dddeda'), 6: ('hatch', '#3f5361')}
centers = []
for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
    n = len(cuts)-1-i
    material = 'paving-anthracite-smooth' if i == 0 else 'paving-perm-grey'
    bay = path(stall(a, 0), stall(b, 0), stall(b, depth), stall(a, depth))
    surface(f'park-stani-{n}', bay, material, .03)
    paint(f'stani-{n}', 'stall-lines', polygon=bay, width=.1)
    center = (a+b)/2 + (.6 if i == 0 else 0)
    centers.append(center)
    # Doraz je kolmý k podélné ose vozidla.
    stop = depth/2 + 1.55*math.sin(beta)
    curb(f'doraz-{n}', *(stall(center+d, stop+d*math.cos(beta)) for d in (-.77, .77)),
         height=.135, width=.16)
    if n in parked:
        car(str(n), *stall(center, depth/2), heading, *parked[n])
paint('ztp', 'symbol', symbol='wheelchair', pos=xy(*stall(2.4, 2.55)), size=1.45, heading=heading)
paint('ztp-okraj', 'line-solid', line=path(stall(1.2, 0), stall(1.2, depth)), width=.1)
for i in range(6):
    paint(f'ztp-sraf-{i}', 'line-solid', line=path(stall(.07, i*.92+.1), stall(1.14, i*.92+1.01)), width=.09)
sign('ztp', *stall(2.4, depth+1.97), (heading+180) % 360, ['IP12', 'O1'])
label('parkoviste', *stall(9, depth), 2.65, 'Šikmá stání · 6 + 1 ZTP')

# Souvislý chodník podél plotu a čel aut. Snížený okraj u bočního pásu ZTP.
west = [exit_left[-1], (26.72, 18.8), (27.13, 20.25), (27.85, 21.75), stall(0, 0)]
walk_corner = (45.1, entry_v+half+depth)
walk_end = (walk_corner[0], walk_corner[1]+1.7)
walk_start = (25.55, walk_end[1])
surface('chodnik-park', path(*west, *(stall(i, depth) for i in cuts[:-1]), walk_corner,
                             walk_end, walk_start, (25.55, 19.2), (24.85, 17.45)),
        'paving-sidewalk-smooth', .05, ramp={'from': xy(26, 19.2), 'to': xy(26, 21.45),
                                           'offset_from': .14, 'offset_to': .05})
curb('ulicka-zapad', *west, height=[.12, .12, .09, .03, .02])
curb('okraj-chodniku', walk_start, walk_end, height=.075, width=.1)
person('od-auta', *stall(9.5, depth+.85), (EAST-angle_in) % 360, 'adult', '#9c3c39', .05)

# Vnitřní obruba opisuje soustředný oblouk a přechází do rovné uličky.
start = station(end, 0)
island = [bend(d, -half+(half-exit_half)*(d-angle_in)/(angle_out-angle_in))
          for d in range(angle_out, angle_in, -3)]
island += [bend(angle_in, -half), lane(start, -half)]
surface('park-ulicka', path(*west, *(stall(i, 0) for i in cuts[1:]), *reversed(island)), 'asphalt-new', .025)
curb('lem-ostrova', *island, height=.09)
curb('konec-rady', stall(end, 0), stall(end, depth), walk_corner, height=.08)

# Pokračování prašné cesty se odděluje vpravo a obchází čelo prvního místa.
# Jeho poloha podle ortofota je orientační, štěrková část se do dlažby nepočítá.
fork = [(52, 25.7), (54.6, 27.3)]
surface('prasna-cesta', path(*fork, (51.18, 29.16), (48.5, 31.32), (46.4, 33.02), (43, 34.45),
                             (39.9, 35.1), (37.8, 35.45), (33.4, 39.9), (30.1, 41.75),
                             (27.5, 43.25), (25.7, 44.4), (25.4, 43.57), (27, 41.55),
                             (31.7, 38.3), (35.4, 34.7), (37.4, 33.25), (41.35, 32.4),
                             (43.15, 31.95), (46, 30.48), (47.7, 29), (49.7, 27.42)), 'gravel', .018,
        note='U prvního stání je navržený posun cesty. Zaměřit břeh a ověřit průjezd k dalším pozemkům.')
outside = [stall(end, 0), (51.12, 24.3), *fork, (57.6, 24.9), (59.6, 23.8), (61.5, 23.15), (65.2, 23.45)]
inside = [island[-1], lane(6, -half), (58.5, 18.69), (60.1, 17.63), (61.4, 15.7)]
surface('prijezd', path(*outside, *reversed(inside)), 'paving-drive-anthracite', .025)
curb('prijezd-u-stromu', *inside, height=.07)
curb('prijezd-odboceni', *outside[:3], height=.07)
sign('park', 50.83, 24.8, (EAST-angle_in+180) % 360, ['IP12'], ip12_text='ZŠ a MŠ', text='Po–Pá 6–17 h')
label('vjezd', 59, 23.7, 2.5, 'Vjezd po opravené cestě')
label('pokracovani', 36.7, 35, 2.45, 'Prašná cesta pokračuje')


def arrow(key, u, v, degrees):
    t = math.radians(degrees)

    def at(l, w):
        return u+l*math.cos(t)-w*math.sin(t), v+l*math.sin(t)+w*math.cos(t)

    paint('sipka-'+key, 'line-solid', width=.24, lines=[
        path(at(-1.55, 0), at(1.34, 0)), path(at(.21, -.71), at(1.45, 0), at(.21, .71))])


arrow('vjezd', *lane(4.5), angle_in)
arrow('park', *lane(15.8), angle_in)
arrow('rada', *lane(24.2), angle_in)
arrow('oblouk', *bend(224), 224)
arrow('vyjezd', exit_u+6.35*slope, 6.35, angle_out)
add('snih', 'zone', type='snow', polygon=rect(38.2, 44.8, 14.45, 16.15))
for direction, side, delta in [('rasnice', -1.95, 50), ('frydlant', -5.24, -50)]:
    add('rozhled-vyjezd-'+direction, 'zone', type='sight',
        polygon=path((27.7, 2.8), (27.7, side), (27.7+delta, side)))


def paving(keys):
    return union_all([Polygon(features[k]['polygon']) for k in keys])


# Orientační obálka pohybu osobního vozu podle polohy zadní nápravy.
def body(u, v, t):
    return Polygon([xy(u+l*math.cos(t)-w*math.sin(t), v+l*math.sin(t)+w*math.cos(t))
                    for l, w in [(-1.05, -.925), (3.65, -.925), (3.65, .925), (-1.05, .925)]])


def envelope(poses):
    boxes = [body(*pose) for pose in poses]
    return union_all([a.union(b).convex_hull for a, b in zip(boxes, boxes[1:])])


poses = [(*lane(-1.1), t0)]
poses.extend((*bend(d), math.radians(d)) for d in range(angle_in, angle_out+1))
poses.append((exit_u+4.1*slope, 4.1, t1))
swept = envelope(poses)
add('prujezd', 'zone', type='swept', polygon=list(swept.simplify(.035).exterior.coords)[:-1],
    note='Orientační průjezd osobního auta 4,7 × 1,85 m po přímém příjezdu a jediným obloukem k výjezdu. Odbočení na silnice a parkování nejsou v ploše zahrnuté.')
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
assert len(park_polys) == 8 and parcels['237/2'].union(parcels['2189/5']).contains(park)
assert all(parcels['237/2'].contains(Polygon(features[f'park-stani-{i}']['polygon'])) for i in range(2, 8))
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

# Zkušební nájezd doprava z levé části uličky do každého stání. Předpoklad
# pro ostatní auta je parkování uprostřed místa, bez přesahu přes čáry.
def approach(i):
    start_h, r = -.85, 4.8
    # Zadní náprava je 1,3 m za středem karoserie 4,7 × 1,85 m.
    a = station(i, depth/2) - 1.3*math.cos(beta)
    h = half + depth/2 - 1.3*math.sin(beta)
    finish = (h-start_h-r*(1-math.cos(beta)))/math.sin(beta)
    assert finish > 0
    start_a = a - r*math.sin(beta) - finish*math.cos(beta)
    turn = [(*lane(start_a+r*math.sin(t), start_h+r*(1-math.cos(t))), t0-t)
            for t in map(math.radians, range(angle+1))]
    return [(*lane(start_a-1, start_h), t0), *turn, (*lane(a, h), t0-beta)]


routes = [approach(i) for i in centers]
vehicles = [body(*route[-1]) for route in routes]
maneuver_area = driving.union(park)
for idx, route in enumerate(routes):
    n = len(centers)-idx
    assert Polygon(features[f'park-stani-{n}']['polygon']).contains(vehicles[idx])
    motion = envelope(route)
    assert maneuver_area.contains(motion)
    assert all(motion.disjoint(v) for j, v in enumerate(vehicles) if j != idx)


# Plocha před novým oplocením, bez původní přístupové cesty a sjezdu do dvora.
forecourt = Polygon(path((-18.2, -.5), (24.3, -.5), (24.3, 2.45), (13.35, 2.45), (12.7, 3.25),
                     (9.5, 3.25), (9, 2.45), (7.35, 2.45), (7.35, 6), (-18.2, 6)))
edge = Polygon(path(*fence[1:-1], (25.6, 19.2), (25.6, 2.45)))
garden = parcels['235/2'].intersection(forecourt.union(edge))
garden_loss = garden.difference(Polygon(old_path).union(Polygon(present['sjezd-east']['polygon'])))
linden = present['tree-e448-n402']
clearance = paved.distance(Point(linden['pos'])) - linden['crown_r']


def sqm(geom):
    return f'≈ {round(geom.area / 5)*5} m²'


stats = {
    'Stání pro zaměstnance': '7 šikmých stání pod úhlem 60° (6 běžných a 1 ZTP)',
    'Stání K+R': '2 u školy, každé 7,6 × 2,45 m, návrh na 2 minuty',
    **metrics.stat_texts(distances),
    'Nové zpevněné plochy': f'{sqm(paved)} včetně předláždění (parkoviště {sqm(park)})',
    'Kácení stromů': '0 stromů. Lípa zůstává, oba rododendrony se přesadí.',
    'Nová výsadba': 'Živý plot u školy, plocha pod lípou zůstane zelená.',
    'Přechod pro chodce': 'ne – obec ho zatím neplánuje',
    'Zásobování': 'Vlastní bránou za chodníkem, mimo příchod dětí a pobyt na zahradě.',
    'Zábor zahrady školy': f'{sqm(garden_loss)} u vstupu a podél plotu, z toho {sqm(garden_loss.intersection(paved))} zpevněno. Stání a průjezd jsou mimo zahradu.',
    'Dotčené pozemky': '237/2, 2189/5 a 2479 u parkoviště a příjezdu. U školy 235/2, st. 285 a 2180/1.',
    'Orientační cena': 'Bez odhadu. Závisí na podloží cesty, odvodnění, ochraně kořenů a úpravách sjezdů.',
}
assert list(stats) == list(json.loads((DATA / 'variantA.json').read_text())['meta']['stats'])
notes = [
    f'Po odbočení z vedlejší silnice se jede asi {round(straight)} m rovně po prodloužené zpevněné cestě. '
    'Za lípou jsou vpravo šikmá stání. Jediný levý oblouk navazuje na přímý výjezd podél plotu školky. Bílé šipky ukazují směr jízdy.',
    'Do všech sedmi stání se najíždí předem pod úhlem 60°. Při odjezdu řidič vycouvá do jednosměrné uličky a pokračuje k výjezdu před školou. '
    'Pěší mají chodník podél čel aut, mimo prostor pro couvání.',
    'Lípa vpravo od školy se nekácí. Poloha a druh stromů jsou v modelu orientační. U výjezdu je mezi dlažbou a průmětem koruny lípy jen asi '
    f'{round(clearance*10)*10} cm. Polohu kmene, rozsah kořenů a ochranný prostor všech dotčených stromů musí v terénu určit arborista. Pokud výjezd zasáhne do kořenů, je třeba změnit trasu nebo ubrat stání.',
    'Chodník vede podél plotu k brance a kříží jen vjezd pro zásobování. Brána se proto posune za chodník. Vývěska a schránka se přemístí blíž ke škole. Kvůli chodníku se před domkem na hraní posune část plotu do zahrady.',
    'Ulička má v přímé části šířku 4,3 m. Šest běžných stání má šířku 2,5 m měřenou kolmo k boku auta. '
    'Poslední místo u chodníku je vyhrazené pro ZTP. Má šířku 3,6 m včetně bočního pásu 1,2 m. Je nutné ověřit sklony, obruby a návaznost na bezbariérový vstup.',
    'Oranžová plocha ve vrstvě rozhledů ukazuje průjezd auta 4,7 × 1,85 m při obsazených stáních. '
    'Nájezdy do stání jsme orientačně vyzkoušeli v půdorysu se stejně velkými auty uprostřed sousedních míst. '
    'Projektant musí prověřit parkování včetně vycouvání, napojení na obě silnice a průjezd techniky.',
    'Žlutá pole ukazují rozhled do 50 m. U výjezdu je nutné prověřit viditelnost přes stromy směrem ke křižovatce. S obcí, KSS LK a dopravní policií je třeba projednat obě napojení, jednosměrný provoz a návrh třicítky v době provozu školy.',
    f'Na parcelu 2189/5 zasahují u prvního stání asi {round(park.intersection(parcels["2189/5"]).area)} m² parkoviště. '
    'Nejdřív ověřit hranice, vlastníky a právo průjezdu na 237/2, 2189/5 a 2479. '
    'Pokračování prašné cesty se u prvního místa mírně posouvá k potoku. Trasa vychází z ortofota. Je třeba zaměřit břeh, ověřit průjezd k dalším pozemkům a vyřešit odvodnění i místo pro sníh mimo kořeny.',
    'Z Dolní Řasnice řidič zastaví v zálivu K+R. Dítě vystoupí pravými dveřmi na chodník. Z opačného směru záliv přímo přístupný není. Prověřit rozhled přes stojící auta a prostor pro manévrování.',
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
    summary='Po opravené prašné cestě se jede rovně až za lípu. Vpravo je sedm šikmých stání s nájezdem po směru jízdy. Jediná zatáčka vlevo vede k výjezdu před školou. K brance vede chodník, u školy zůstávají dvě místa K+R. Lípa zůstává, ochranu kořenů musí prověřit arborista.',
    stats=stats, notes=notes, cameras={
        'ptaci': dict(camera((6, -23, 80), (23, 14, 0), 47),
                      portrait=camera((-39, -5, 84), (22, 14, 0), 59)),
        'plan': dict(camera((24, 14.95, 108), (24, 15, 0), 40),
                     portrait=camera((21.95, 15, 108), (22, 15, 0), 56)),
        'parkoviste': dict(camera((22, 5, 53), (41, 16, 0), 49),
                           portrait=camera((-4, 9, 67), (39, 19, 0), 60)),
        'vchod': camera((2.35, -9.6, 1.65), (-.6, 7, 1.5), 65),
    })
out = dict(meta=meta, remove=remove, features=all_features)
(DATA / 'variantC.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print(f'{len(all_features)} prvků, {paved.area:.1f} m², parkoviště {park.area:.1f} m²')
print(distances)
print({k: round(paved.intersection(p).area, 1) for k, p in parcels.items()})
