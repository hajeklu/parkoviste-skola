"""Varianta C – parkování na louce naproti škole. Spuštění: python3 -I tools/varC_build.py (shapely 2).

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
           if p['label'] in ('235/2', '2180/1', '238/1')}
features = {}
cos, sin = math.cos(math.radians(41)), math.sin(math.radians(41))
EAST, WEST, SCHOOL, MEADOW = 49, 229, 319, 139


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
    detail = key in ('branka', 'dvur', 'spojka', 'vjezd')
    add('lb-' + key, 'label', pos=xy(u, v), z=z, text=text, **({'layer': 'detail'} if detail else {}))


def sign(key, u, v, heading, codes, **props):
    add('zn-' + key, 'sign', pos=xy(u, v), heading=heading, codes=codes, **props)


def person(key, u, v, heading, age, color, offset=.14):
    add('osoba-' + key, 'person', layer='life', pos=xy(u, v), heading=heading, age=age,
        pose='walk', color=color, offset=offset)


def car(key, u, v, heading, model, color):
    add('auto-' + key, 'car', layer='life', type=model, pos=xy(u, v), heading=heading, color=color)


# Východní sjezd včetně brány, okolí lípy i plocha vánočního stromu zůstávají.
remove = [
    'fence-school-road-west', 'wall-school-road-west', 'fence-school-road-east', 'gate-school-entrance',
    'fence-school-path-west-south', 'fence-school-path-west-north', 'wall-school-path-west-south',
    'wall-school-path-west-north', 'fence-school-path-east', 'wall-school-path-east',
    'bin-school-1', 'bin-school-2', 'shrub-road-1', 'shrub-road-2', 'shrub-road-3', 'shrub-rhododendron',
    'sign-a12-rasnice', 'path-school-entrance',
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
                            (3.5, 1.8), (3.5, lip), (7, lip), (7, 3.3), (6.2, 4.15),
                            (5.4, 4.15), (5.4, 6), (-2.55, 6)), 'paving-sidewalk-smooth')
add('branka', 'gate', type='swing-double', height=1.45, open=.9, swing_side=1, color='#375746',
    line=path((-1.7, 6), (.1, 6)), note='Pěší branka se samozavíračem mimo osu přechodu.')
for side, points in [('zapad', [(-2.55, 6), (-1.7, 6)]),
                     ('vychod', [(.1, 6), (7.5, 6), (7.5, 3.1), (7.5, .15), (14.36, .1)])]:
    add('plot-' + side, 'fence', type='panel', height=1.45, posts=2.4, color='#375746', line=path(*points))
add('zabradli', 'railing', type='school', height=1.05, color='galvanized',
    line=path((-1.6, 2.4), (-1.38, 2.4), (-.45, .8), (.2, .8)))
curb('ob-predprostor-z', (-.2, lip), (.5, lip), height=[.12, .02])
curb('ob-predprostor-v', (3.5, lip), (4.6, lip), (7, lip), height=[.02, .12, .12])
add('lavicka', 'equipment', type='bench', pos=xy(6.45, 2.35), heading=WEST)
add('stojan', 'equipment', type='bike-rack', pos=xy(4.05, 5.45), size=[2.5, .6, .8], heading=MEADOW)
person('vchod', -.85, 4.5, SCHOOL, 'child', '#e3a331')
label('branka', -.8, 6, 2.25, 'Branka pro pěší')
label('dvur', 16.3, .15, 2.2, 'Brána pro zásobování')
label('stromy', 34.8, 13.4, 5.5, 'Lípa zůstává')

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
for name, u, v, h in [('sever', 5.35, .58, MEADOW), ('jih', .1, -8.45, SCHOOL)]:
    add('lampa-' + name, 'equipment', type='lamp', pos=xy(u, v), heading=h)
person('prechod', 1.65, -3.5, SCHOOL, 'adult', '#835070', .015)
label('prechod', 2, -3.4, 1.95, 'Osvětlený přechod')

# Jedna řada. Ze všech míst pěšky podél čel aut. Ke vjezdu ani přes uličku se nechodí.
cuts = [-7.4, -4.75, -2.1, .55, 4.15, 6.8, 9.45, 12.1]
start, end = cuts[0], cuts[-1]
surface('spojka', path((.5, -8.45), (3.5, -8.45), (2.65, -9.5), (2.65, -15.8),
                       (.45, -15.8), (.45, -9.5)), 'paving-sidewalk-smooth',
        ramp={'from': xy(2, -8.45), 'to': xy(2, -15.8), 'offset_from': .14, 'offset_to': .05})
surface('chodnik-park', rect(start, end, -18, -15.8), 'paving-sidewalk-smooth', .05)
label('spojka', 1.55, -12.45, 1.5, 'Pěší cesta mimo vjezd')
person('pesky', 1.8, -11.55, SCHOOL, 'adult', '#347891', .09)
person('od-auta', -3.4, -16.9, EAST, 'adult', '#9c3c39', .05)
# Ulička a příjezd tvoří L. Za posledním místem zbývá 2,1 m na manévrování.
surface('park-ulicka', path((-9.5, -29.6), (19.65, -29.6), (19.65, -23.3),
                            (12.1, -23.3), (-9.5, -23.3)), 'asphalt-new', .025)
surface('sjezd', path((11.5, -6.85), (21.5, -6.82), (19.65, -9.8), (19.65, -23.3),
                      (12.1, -23.3), (13.35, -20.6), (13.35, -9.8)), 'paving-drive-anthracite', .025)
curb('sjezd-z', (11.5, -6.85), (13.35, -9.8), (13.35, -20.6), (12.1, -23.3), height=[.02, .10, .10, .04])
curb('sjezd-v', (21.5, -6.82), (19.65, -9.8), (19.65, -29.6), height=[.02, .1, .1])
curb('ulicka', (19.65, -29.6), (-9.5, -29.6), (-9.5, -23.3), (start, -23.3), (start, -18), height=.08)
curb('konec-rady', (end, -18), (end, -23.3), height=.08)
paint('osa-sjezdu', 'line-dashed', line=path((16.5, -8), (16.5, -19.5)), dash=1.5, gap=1, width=.12)
sign('park', 12.55, -12.7, SCHOOL, ['IP12'], ip12_text='ZŠ a MŠ', text='Po–Pá 6–17 h')
label('vjezd', 16.5, -12.5, 1.5, 'Vjezd na parkoviště')
label('parkoviste', 2.4, -27, 1.5, 'Parkoviště 6 + 1 ZTP')
parked = {1: ('estate', '#7b8290'), 2: ('hatch', '#96382f'), 3: ('suv', '#294966'),
          5: ('sedan', '#dddeda'), 7: ('hatch', '#3f5361')}
for i, (a, b) in enumerate(zip(cuts, cuts[1:]), 1):
    reserved = i == 4
    material = 'paving-anthracite-smooth' if reserved else 'paving-perm-grey'
    surface(f'park-stani-{i}', rect(a, b, -23.3, -18), material, .03)
    paint(f'stani-{i}', 'stall-lines', polygon=rect(a, b, -23.3, -18), width=.1)
    center = (a+b)/2 + (.6 if reserved else 0)
    # Nízká zarážka pro kola mimo manipulační pás. Chodník zůstává v celé šířce.
    curb(f'doraz-{i}', (center-.8, -18.84), (center+.8, -18.84), height=.135, width=.16)
    if i in parked:
        car(str(i), center, -20.7, SCHOOL, *parked[i])
paint('ztp', 'symbol', symbol='wheelchair', pos=xy(2.94, -21.2), size=1.45, heading=SCHOOL)
sign('ztp', 3.8, -15.45, MEADOW, ['IP12', 'O1'])
paint('ztp-okraj', 'line-solid', line=path((1.75, -18), (1.75, -23.3)), width=.1)
for i in range(5):
    v = -23.15+i
    paint(f'ztp-sraf-{i}', 'line-solid', line=path((.6, v), (1.7, v+.95)), width=.09)
# Místo pro vodu a sníh mimo komunikační plochy.
for i, (u, v) in enumerate([(-10.2, -20.3), (-7.5, -32.4), (2.5, -32.4), (12.5, -32.4), (22.5, -24)]):
    add(f'strom-{i}', 'tree', species='young', height=4.4, crown_r=1.55, crown_base=2.1, pos=xy(u, v), seed=86+i)
for i, (a, b) in enumerate([(-7.3, -.35), (3.65, 11.6)]):
    add(f'lem-{i}', 'shrub', species='hedge', height=.65, polygon=rect(a, b, -15.25, -14.45))
add('snih', 'zone', type='snow', polygon=rect(-13, -9.7, -29.5, -23.5))
# Zorná pole jsou schémata ve stejném rozsahu jako v B. Rozhled je nutné ověřit v terénu.
for direction, x, lane, delta in [('rasnice', 3.5, -1.95, 50), ('frydlant', .5, -5.24, -50)]:
    for side, v in [('sever', lip+.5), ('jih', south-.5)]:
        add('rozhled-' + direction + '-' + side, 'zone', type='sight',
            polygon=path((x, v), (x, lane), (x+delta, lane)))
    add('rozhled-vyjezd-' + direction, 'zone', type='sight',
        polygon=path((17.8, -9.35), (17.8, lane), (17.8+delta, lane)))


def paving(keys):
    return union_all([Polygon(features[k]['polygon']) for k in keys])


# Orientační obálka pohybu auta. V každém kroku známe polohu zadní nápravy a úhel
# od směru k louce. Rozvor 2,75 m, přední převis 0,9 m, zadní 1,05 m.
def envelope(poses):
    boxes = []
    for u, v, t in poses:
        boxes.append(Polygon([xy(u+s*math.cos(t)-l*math.sin(t), v-s*math.sin(t)-l*math.cos(t))
                              for s, l in [(-.925, -1.05), (.925, -1.05), (.925, 3.65), (-.925, 3.65)]]))
    return union_all([a.union(b).convex_hull for a, b in zip(boxes, boxes[1:])])


def turn_around():
    # Je-li plno, řidič v zalomení uličky popojede, zacouvá a vyjede přídí.
    # Pro manévr potřebuje oba pruhy sjezdu, žádné prázdné stání.
    poses = [(17.92, -21.65, 0)]
    for angle, steer in [(84, 1), (132, -1), (180, 1)]:
        u, v, t0 = poses[-1]
        r = 4.6 * steer
        for deg in range(round(math.degrees(t0))+1, angle+1):
            t = math.radians(deg)
            poses.append((u+r*(math.cos(t)-math.cos(t0)), v-r*(math.sin(t)-math.sin(t0)), t))
    return envelope(poses)


swept = turn_around()
driving = paving(['sjezd', 'park-ulicka'])
assert driving.contains(swept.buffer(.4))
add('otoceni', 'zone', type='swept', polygon=list(swept.simplify(.035).exterior.coords)[:-1],
    note='Otočení s jedním couváním v prázdné uličce. Osobní vůz 4,7 × 1,85 m, poloměr dráhy zadní nápravy 4,6 m.')

# Kontroly nad finálním seznamem. K+R, chodník a sjezd se do odstupů parkoviště stejně jako u A a B nepočítají.
all_features = list(features.values())
assert all(present[k]['kind'] not in ('tree', 'trees') for k in remove)
assert all(f['kinds'] == ['shrub'] for f in all_features if f['kind'] == 'clear')
assert all(Polygon(f['polygon']).is_valid for f in all_features if 'polygon' in f)
paved = paving(k for k, f in features.items()
               if f['kind'] == 'surface' and f['material'] != 'grass' and k != 'puvodni-cesta')
park_polys = metrics.park_polys(all_features, 'C')
assert len(park_polys) == 8
assert driving.disjoint(paving(['chodnik-park', 'spojka', 'najezd-jih']))
park = union_all([Polygon(p) for p in park_polys])
assert parcels['238/1'].contains(park)
assert paved.difference(union_all(list(parcels.values()))).area < .01
assert not any(paved.intersects(Polygon(f['footprint'])) for f in site if f['kind'] == 'building')
for f in site:
    if f['kind'] == 'tree':
        assert paved.distance(Point(f['pos'])) > f['crown_r'], f['id']
    if f['kind'] == 'trees':
        assert not any(paved.intersects(Point(p[:2])) for p in f['items'])
distances = metrics.park_distances(park_polys, site, base)
garden = parcels['235/2'].intersection(Polygon(rect(-18.2, 7.5, -.5, 6)))
garden_loss = garden.difference(Polygon(old_path))
def sqm(geom):
    return f'≈ {round(geom.area / 5)*5} m²'


stats = {
    'Stání pro zaměstnance': '7 (6 běžných a 1 vyhrazené ZTP)',
    'Stání K+R': '2 u školy, každé 7,6 × 2,45 m, návrh na 2 minuty',
    **metrics.stat_texts(distances),
    'Nové zpevněné plochy': f'{sqm(paved)} včetně předláždění (parkoviště {sqm(park)})',
    'Kácení stromů': '0 stromů. Lípa zůstává, oba rododendrony se přesadí.',
    'Nová výsadba': '5 stromů u parkoviště a živé ploty u chodníku a školy',
    'Přechod pro chodce': 'Osvětlený, šířka 3 m, délka asi 6 m, osa 2 m od vstupu',
    'Zásobování': 'Stávající bránou vpravo do dvora, když děti nepřicházejí ani nejsou na zahradě',
    'Zábor zahrady školy': f'{sqm(garden_loss)} před školou, z toho {sqm(garden_loss.intersection(paved))} zpevněno. Parkoviště leží celé mimo zahradu.',
    'Dotčené pozemky': f'235/2, 2180/1 a 238/1. Na louce 238/1 je {sqm(paved.intersection(parcels["238/1"]))} zpevněných ploch.',
    'Orientační cena': 'Zatím bez odhadu. Záleží na ceně pozemku, terénních úpravách, sjezdu a odvodnění.',
}
assert list(stats) == list(json.loads((DATA / 'variantA.json').read_text())['meta']['stats'])
notes = [
    'Stejně jako ve studii A se vejde sedm aut. Parkování zabere méně školní zahrady než u A i B, potřebuje ale největší zpevněnou plochu ze všech tří návrhů. Zahrada u pískoviště zůstává za dnešním plotem.',
    'Podmínkou je dohoda o využití části louky 238/1. Vlastníka nemáme ověřeného. Obec by před objednáním projektu měla prověřit také územní plán, ochranu zemědělské půdy a možnost nového sjezdu.',
    'Nevýhodou je každodenní přecházení zaměstnanců. Parkoviště by se otevřelo až s hotovým přechodem, osvětlením a chodníkem. Bez dohody o pozemku nebo bez přechodu doporučujeme dál prověřovat B.',
    'Při příjezdu od Dolní Řasnice řidič nejdřív mine přechod a pak zastaví u školy. Dítě vystoupí pravými dveřmi na dvoumetrový chodník. Z opačného směru záliv přímo přístupný není. Před rozhodnutím je třeba ráno spočítat příjezdy z obou směrů a dobu stání.',
    'Na K+R připadá 15,2 m v plné hloubce a dva náběhy po 1,4 m. Prostor vzniká posunem branky a využitím části vstupní cesty. Projektant musí prověřit vjezd i odjezd s obsazeným sousedním místem a rozhled přes stojící auta.',
    'Zaměstnanci mají u čel vozů chodník široký 2,2 m. Vyhrazené místo 3,6 × 5,3 m s bočním pruhem 1,2 m je proti pěší cestě. Běžná místa měří 2,65 × 5,3 m. Ulička má 6,3 m. Na přístupové trase je nutné zaměřit převýšení a vyřešit sklony, obruby i vstup do školy.',
    'Nový sjezd leží naproti stávajícímu zásobovacímu vjezdu. S KSS LK a dopravní policií je třeba posoudit jejich souběh, průjezdnost, přechod a návrh třicítky v době provozu školy. Dodávky mají do dvora jezdit mimo ranní špičku a pobyt dětí na zahradě.',
    'Oranžová plocha ve vrstvě rozhledů ukazuje otočení auta dlouhého 4,7 m při obsazených stáních. Řidič v rohu jednou couvá a potřebuje volnou celou šířku uličky. Žlutá pole znázorňují rozhled do 50 m. Manévry i viditelnost přes stromy musí prověřit dopravní projektant.',
    'Lípa vpravo od školy se nekácí. Na této straně zůstávají dnešní vjezd, trávník i vývěska. Druh jednotlivých stromů není v datech spolehlivě určen. U modřínu a mezi dvěma stromy u přechodu musí arborista před výkopy vymezit prostor pro kořeny. Při kolizi se upraví návrh.',
    'Před školou se přesadí oba rododendrony a odstraní dva menší keře. Vytyčit je třeba plyn u chodníku, kabely u silnice i nadzemní vedení nad příjezdem. Novou výsadbu umístit mimo vedení.',
    'Prověřit vsak na louce a zachycení vody před silnicí. Pro sníh je vyznačený pás na slepém konci uličky. Zpevněná plocha zahrnuje i obnovu dnešního předprostoru, plocha potřebná na louce bude kvůli zeleni a svahům větší.',
    'Vzdálenosti měříme od nejbližšího okraje stání nebo uličky, bez sjezdu a zálivu K+R. '
    f'K parcele sportovního hřiště je to {metrics.fmt_m(distances["court"])}, k pískovišti MŠ '
    f'{metrics.fmt_m(distances["play"])} a k dětskému hřišti za školou '
    f'{metrics.fmt_m(distances["play_all"]["dětské hřiště za školou"])}.',
]
def camera(pos, target, fov):
    return dict(pos=[*xy(*pos[:2]), pos[2]], target=[*xy(*target[:2]), target[2]], fov=fov)


meta = dict(
    title='Varianta C – parkoviště naproti škole',
    summary='Na louce naproti škole je sedm stání pro zaměstnance, z toho jedno vyhrazené. Lípa vpravo od školy i zahrada školky zůstávají beze změny. Ze dvou stání K+R děti vystoupí přímo na chodník u školy. Zaměstnanci jdou po samostatné cestě k osvětlenému přechodu. Podmínkou je dohoda s vlastníkem parcely 238/1 a schválení sjezdu i přechodu.',
    stats=stats, notes=notes, cameras={
        'ptaci': dict(camera((-21, -71, 61), (0, 0, 0), 46),
                      portrait=camera((-3, -59, 89), (4, -5, 0), 60)),
        'plan': dict(camera((0, 2.95, 112), (0, 3, 0), 39),
                     portrait=camera((1, 2.95, 120), (1, 3, 0), 55)),
        'parkoviste': dict(camera((21, -48, 23), (4.5, -19, 0), 48),
                           portrait=camera((11, -56, 55), (5, -14, 0), 59)),
        'vchod': camera((2.35, -9.6, 1.65), (-.6, 7, 1.5), 65),
    })
out = dict(meta=meta, remove=remove, features=all_features)
(DATA / 'variantC.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print(f'{len(all_features)} prvků, {paved.area:.1f} m², parkoviště {park.area:.1f} m²')
print(distances)
print({k: round(paved.intersection(p).area, 1) for k, p in parcels.items()})
