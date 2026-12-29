# SPEC – 3D vizualizace parkoviště u ZŠ Krásný Les

Statický web (GitHub Pages, bez buildu): three.js **0.187.0** z jsDelivr přes import map
(`three` → `https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js`,
`three/addons/` → `https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/`). Žádné další CDN,
žádné externí fonty. UI a texty česky. Cíl: **co nejrealističtější** pohled na místo (ne schéma).

## Souřadnice a jednotky

- Zdroj: S-JTSK EPSG:5514 (E, N záporné), výšky Bpv. Počátek `E0=-680750, N0=-955580, H0=336.0`.
- **Lokální souřadnice v datech:** `[x, y]` v metrech, `x = E - E0` (východ), `y = N - N0` (sever).
  Volitelně třetí složka `z` = absolutní výška nad H0 (jinak se plocha „pokládá“ na terén).
- **three.js:** `X = x`, `Y = výška - H0`, `Z = -y`. Sever je −Z.
- Silnice III/2911 vede od JZ k SV, osa svírá ~41° s východem (směr ≈ vektor `[0.755, 0.656]`);
  Frýdlant je na JZ (vlevo dole), Dolní Řasnice na SV. Škola č. p. 258 stojí SZ od silnice, střed ~ `[10, 20]`.
  Sportovní hřiště (p. č. 235/3, červený povrch) ~ `[-11, 14]`, dětské hřiště s pískovištěm ~ `[22, 45]`.
- Úhly (`heading`) ve stupních: 0 = sever (+y), 90 = východ (+x), po směru hodinových ručiček.

## Soubory a vlastnictví (kdo co píše)

```
index.html, css/style.css           jádro (core)
js/main.js      renderer, scéna, světla, obloha, kamera, ovládání, postprocessing, smyčka
js/terrain.js   terén z data/terrain.json (jedna mřížka, kruhový výřez), export getH(x,y)
js/sky.js       obloha, slunce, stíny a světlo oblohy pro obě kvality
js/lite.js      jednoduché materiály pro nízkou kvalitu
js/loader.js    načte data/*.json, staví vrstvy přes builders/index.js, přepínání variant
js/start.js     výběr interaktivního modelu nebo náhledu
js/preview.js   rychlý náhled snímků bez WebGL
js/labels.js    promítání a viditelnost popisků 3D modelu
js/ui.js        panel, přepínač variant, kamery, přepínače vrstev, srovnání, texty
js/fotky.js     fotorealistické pohledy: náhledy v panelu a prohlížení přes celou obrazovku
js/materials.js procedurální PBR materiály (builders)
js/builders/*.js stavitelé prvků podle `kind` (builders); index.js = registr
data/base.json      parcely, budovy RÚIAN (hotovo, tools/prepare_base.py)
data/terrain.json   rozsah terénu a výřezu (tools/orez.py)
data/site.json      současný stav (site)
data/variantA.json  varianta A podle studie (variantA)
data/variantB.json  varianta B, parkoviště u východního sjezdu
data/variantC.json  varianta C, jedna zatáčka a šikmá stání za lípou (60°)
js/variants.js      pořadí stavů a krátké názvy
assets/fotky/       předem spočítané fotorealistické pohledy variant A, B a C
assets/             ortofoto a DEM (hotovo); případné další generované textury
tools/              python skripty (prepare_base.py, site_build.py, orez.py …)
_work/              pracovní podklady, NEPUBLIKUJE SE (je v .gitignore): výkresy, PDF rendery, screenshoty
```

Každá část se upravuje **jen ve svých souborech**. Sdílené rozhraní je popsané níž; jeho změnu je potřeba
navrhnout vlastníkovi souboru, ne přepsat cizí soubor.

## Terén (`js/terrain.js`)

- `data/terrain.json`: `area` (`center`, `fade`: vzdálenosti, mezi kterými terén zmizí v oparu) a `near` s `x0,y0,x1,y1`
  (lokální m), `dem` (float32 LE, řádek 0 = sever, hodnoty `H - H0`, středy pixelů), `dem_w`, `dem_h`, `ortho` (3072 px)
  a `ortho_low` (1536 px, nízká kvalita); JPEG pokrývá přesně bbox.
- Model je jen škola, parkoviště a nejbližší okolí: kruh kolem bodu (18, 12), do 84 m plný, do 104 m se rozplyne
  v oparu (barva oblohy u obzoru), za okrajem leží plochý prstenec stejné barvy. Prvky `site.json` končí v 86 m. Velikost
  výřezu drží `tools/orez.py` (terén i prvky). Kamera i procházka zůstávají do 66 m od středu, vzdálenost max. 170 m.
- `getH(x, y)` vrací výšku terénu (three.js Y) bilineárně z DEM.
- Ortofoto je z léta, dopoledne: stíny míří k SZ. **Slunce ve scéně: azimut ~135° (JV), výška ~45°**, aby
  sedělo s upečenými stíny v ortofotu. Na blízko přidat procedurální detail (tráva, šum), aby ortofoto
  nepůsobilo rozmazaně z pohledu chodce.

## Datový formát prvků (site.json, variantA.json, variantB.json, variantC.json)

```json
{ "meta": { "title": "…", "summary": "…", "stats": { "…": "…" }, "notes": ["…"] },
  "remove": ["id-prvku-ze-site.json", "…"],
  "features": [ { "id": "unikatni-id", "kind": "surface", "...": "..." } ] }
```

`remove` (jen ve variantách) skryje prvky současného stavu podle `id`. Variantní prvky se kreslí nad site.
Vše v lokálních metrech. Polygon = pole bodů bez opakování prvního bodu, CCW i CW povoleno.

### `kind` a vlastnosti

| kind | povinné | volitelné |
|---|---|---|
| `surface` | `polygon`, `material` | `holes`, `offset` (m nad terénem, výchozí podle materiálu), `thickness` (výchozí 0.15), `label` |
| `curb` | `line`, `width` (0.05/0.10/0.15) | `height` (převýšení nad nižší stranou, výchozí 0.12; 0.02 = snížený obrubník), `material` |
| `fence` | `line`, `type` (`mesh` pletivo, `panel` svařované panely, `wood` laťky, `bars` kovové tyče, `concrete-base`) | `height` (výchozí 1.5), `posts` rozestup |
| `railing` | `line` | `height` (1.1), `type` (`school` zábradlí proti vybíhání, `pipe`) , `color` |
| `gate` | `line` (2 body = šířka) , `type` (`swing-double`, `swing-single`, `sliding`) | `height`, `open` 0–1, `electric` true |
| `wall` | `line`, `height` | `width`, `material` |
| `sign` | `pos`, `heading` (kam míří líc značky = proti řidiči), `codes` (např. `["IP6"]`, `["IP12","O1"]`) | `post_h` (výchozí 2.0 spodní hrana), `text` pro dodatkovou tabulku |
| `marking` | `type` (`zebra`, `line-solid`, `line-dashed`, `stall-lines`, `text`, `symbol`), `line` nebo `polygon` | `width`, `color` (`white`/`yellow`), `text` (např. "K+R"), `symbol` (`wheelchair`), `heading` |
| `tree` | `pos`, `height` | `crown_r`, `crown_base`, `species` (`deciduous` výchozí, `conifer`, `birch`, `fruit`, `young` nová výsadba), `seed` |
| `shrub` | `pos` nebo `polygon` | `height`, `r`, `species` (`rhododendron`, `hedge`, `generic`), `flower` barva |
| `building` | `footprint`, `eave` (m nad terénem) | `ridge`, `ground` (abs. Y; jinak min. terén pod půdorysem), `roof` `{type: hip/gable/flat/shed/pyramid, material: tiles/metal/eternit/flat, color, ridge_dir: [dx,dy]}`, `facade` `{color, plinth_color, plinth_h, decor}`, `windows` `{floors, floor_h, w, h, sill, spacing, frame, base, mullions}` (okno podlaží i: spodní hrana `base + i·floor_h + sill`), `doors` `[{edge, t, w, h, floor, style, color, canopy}]` (`floor` = práh, výchozí `windows.base`), `name`. Výšky soklu, oken, dveří i `eave` se měří od `ground`, ne od terénu u dané stěny. Hip/gable jen pro obdélník (4 body); složité budovy rozdělit na víc obdélníků. |
| `equipment` | `type`, `pos` | `heading`, `size` `[w,d,h]`, `color`. Typy: `basket` koš, `goal` branka, `swing`, `slide`, `climber`, `sandbox`, `bench`, `bin`, `container` (kontejner/šachta), `meteo` (stanice ČHMÚ, srážkoměr na sloupku), `pole-ts` (sloupová trafostanice), `pole` (sloup nn/VO), `lamp` (veřejné osvětlení), `bollard`, `bike-rack`, `mailbox`, `christmas-tree-spot`, `shed` |
| `car` | `pos`, `heading` | `color`, `type` (`hatch`, `sedan`, `estate`, `suv`, `van`) |
| `person` | `pos` | `heading`, `age` (`child`, `adult`), `color`, `pose` (`walk`, `stand`) |
| `zone` | `polygon`, `type` | (`sight` rozhledový trojúhelník, `swept` vlečná křivka, `parcel-highlight`) – kreslí se jen jako průhledná překryvná vrstva při zapnutém přepínači |
| `label` | `pos`, `text` | `z`, `layer` – popisek ve 3D, zobrazený přepínačem „Popisky“ |
| `trees` | `items`: pole `[x, y, výška, poloměr_koruny, druh]`, druh 0 = listnatý, 1 = jehličnatý, 2 = bříza, 3 = keř | hromadné stromy (stovky až tisíce, instancovat; vzdálené levněji) |
| `clear` | `polygon` | `kinds` (výchozí `["tree","shrub","trees"]`), `regrass` (true = terén uvnitř namalovat procedurální trávou místo ortofota) – jen ve variantách: skryje prvky současného stavu daných druhů, jejichž bod leží v polygonu |

Společné volitelné vlastnosti každého prvku: `status: "related"` (související stavba mimo rozsah, kreslit poloprůhledně
a popsat), `layer: "life"` (auta, lidé – přepínač „Auta a lidé“), `note` (text do popisku/tooltipu).

### Pevná ID v site.json (na ně odkazují varianty přes `remove`)

`road-iii-2911` (stávající vozovka), `fence-school-road-west` (oplocení ZŠ podél silnice západně od vchodu),
`fence-school-road-east` (oplocení ZŠ podél silnice východně od vchodu po stávající sjezd), `gate-school-entrance`
(stávající branka u vchodu), `path-school-entrance` (stávající přístupový chodník ke vchodu), `shrub-rhododendron`
(velký rododendron u silnice), `tree-rozhled-west` (strom ke kácení kvůli rozhledu u vjezdu na parkoviště A),
`christmas-tree-spot`, `meteo-chmi` (stanice ČHMÚ), `ts-pole` (trafostanice), `court-235-3` (povrch sportovního hřiště),
`sjezd-east` (stávající sjezd s oplocením/bránou na V straně), `building-school-*` (části školy č. p. 258).

### Statistiky variant (`meta.stats`, stejné klíče a pořadí ve všech souborech kvůli srovnání)

`"Stání pro zaměstnance"`, `"Stání K+R"`, `"Vzdálenost parkoviště od sportovního hřiště"`, `"Vzdálenost parkoviště od dětského hřiště"`,
`"Nové zpevněné plochy"`, `"Kácení stromů"`, `"Nová výsadba"`, `"Přechod pro chodce"`, `"Zásobování"`, `"Zábor zahrady školy"`,
`"Dotčené pozemky"`, `"Orientační cena"`. Hodnoty jako krátké texty („7 (1 vyhrazené)“, „≈ 3 m“, „≈ 520 m²“).

### Předvolby kamer (`cam=`)

`ptaci`, `plan`, `frydlant`, `rasnice`, `prechod`, `vchod`, `hriste`, `parkoviste`, `chodec`.

### Materiály (`material` u `surface`, názvy jsou API `js/materials.js`)

`asphalt` (stávající vozovka), `asphalt-new`, `paving-perm-grey` (vsakovací dlažba 200×200 šedá, spára <30 mm se štěrkem),
`paving-perm-anthracite` (vsakovací 200×200 antracit, spára 10 mm), `paving-anthracite-smooth` (200×200 antracit hladká),
`paving-perm-red` (vsakovací 200×200 červená, dělicí pruhy stání), `paving-tactile-red` (reliéfní 200×100 červená,
signální/varovné pásy), `paving-drive-anthracite` (sjezd 200×100 antracit), `paving-sidewalk-grey` (chodník 200×100 šedá),
`paving-sidewalk-smooth` (200×100 šedá bez zkosených hran), `grass` (městská zeleň), `gravel`, `sand`, `concrete`,
`court-red` (umělý povrch hřiště), `court-green`, `bark` (mulč pod stromy), `grass-pavers` (zatravňovací dlaždice).
Textury mapovat ve **světových souřadnicích 1 jednotka = 1 m** (formát dlažby musí sedět s realitou).
Výchozí `offset`: vozovky 0.01, parkoviště 0.02, chodníky 0.14 (12 cm nad vozovkou), zeleň 0.03.

## Rozhraní jádro ↔ builders

```js
// js/builders/index.js
export async function initBuilders(ctx)            // jednou: materiály, sdílené geometrie
export function buildFeature(feature, ctx)          // vrací THREE.Object3D (nebo null) pro jeden prvek
export async function buildLayer(features, ctx)     // Promise<THREE.Group>; instancuje stromy, auta apod.
// ctx = { THREE, getH(x,y), scene, renderer, quality: 'high'|'low', sun: THREE.Vector3 (směr ke slunci), loadTexture(url),
//         onFeature(), yieldIfBusy() }   // poslední dvě jen při načítání: počítadlo prvků a pauza na překreslení
```
`buildLayer` je asynchronní: po každém prvku zavolá `ctx.onFeature()` a počká na `ctx.yieldIfBusy()`, která po ~120 ms
práce pustí prohlížeč překreslit ukazatel průběhu. Jádro hotové skupiny hned předává k překladu shaderů na pozadí
(`renderer.compile`, s `KHR_parallel_shader_compile` souběžně se stavbou dalších skupin).
Každý objekt: `castShadow`/`receiveShadow` nastavené rozumně, `userData.id = feature.id`, `userData.kind`.
`zone` a `label` vracejí objekty s `userData.overlay = 'zones' | 'labels'` (jádro je přepíná).
Plochy (`surface`) musí sledovat terén: rozdělit na síť ~0,5 m a výšku brát z `getH` + `offset`; boky desky viditelné.

## Aplikace (jádro)

- Přepínač: čtyři velká tlačítka **Dnes | A | B | C** s popisem pod písmenem (bez změn, studie, u školy, za lípou);
  vybraná varianta má plnou barvu. Porovnání na rozdělené obrazovce bylo zrušené (12/2026), staré odkazy s `cmp=`
  otevřou jen variantu z `v=`.
- Přechody pro chodce žádná varianta nezobrazuje (obec je zatím neplánuje); ve variantě A je vynechaný i přechod ze studie.
- Kamery (předvolby): ptačí pohled, shora (plán), řidič od Frýdlantu, řidič od Dolní Řasnice, dítě u silnice (`prechod`),
  od vchodu do školy, ze sportovního hřiště směrem k parkovišti, chodec (WASD/šipky, výška oka 1,2 m dítě / 1,7 m dospělý).
  Ptačí pohled má na úzkém displeji na výšku vlastní polohu (`portrait`), aby byl vidět vchod; u variant A a B se posune k jejich parkovišti.
- Interaktivní kamera (`js/navigation.js`) používá pro výběr bodu po dvojkliku či dvojím klepnutí výškový model a nejbližší zásah pevného tělesa. Přepnutí 2D/3D zachovává střed a azimut, předvolba Shora na panelu vrací plán celého areálu. Po otevření stránky, výběru předvolby i přepnutí 2D/3D je výchozím nástrojem posun myší nebo jedním prstem. Domeček a Home vrací ptačí pohled aktivní varianty. Lišta a značka středu jsou při chůzi a pro `ui=0` skryté.
- Kolečko a tlačítka přiblížení používají společné tlumení v čase a stejnou kontrolu kolizí jako dotyk. Při výběru předvolby se předchozí pohyb zahodí. Dotyk, stisk tlačítka myši nebo kolečko během přeletu vrátí ovládání uživateli v aktuálním místě. Při `prefers-reduced-motion: reduce` jsou přechody okamžité.
- Přepínače vrstev: popisky, hranice parcel (z base.json), rozhledy, vlečné křivky a sítě (`zone`), auta a lidé.
- Panel varianty: `meta.title`, `meta.summary`, `meta.stats` (tabulka), `meta.notes`.
- Interaktivní režim má vysokou kvalitu `high` se stíny a AO nebo nízkou `low` bez dynamických stínů s limitem 1,1 milionu pixelů. Podporuje automatickou i ruční volbu.
- Rychlý náhled `q=lite` se otevře i při chybějícím WebGL 2 nebo rozpoznání softwarové grafiky. Nabízí tři pohledy na každý stav, posun, zoom, srovnávací tabulku a poznámky. Při změnách geometrie se snímky obnoví pomocí `tools/previews.cjs`.
- Patička: „Neoficiální vizualizace pro diskusi. Podklady © ČÚZK (ortofoto, DMR 5G, DMP 1G, RÚIAN), CC BY 4.0.
  Varianta A převzata z architektonické studie (12/2026) orientačně.“
- **Automatizace (pro screenshoty):** URL parametry `?v=0|A|B|C&cam=<id>&ui=0&q=high|low`;
  `window.__app = { ready, setVariant(v), setCamera(id), look(pos[3], target[3], fov), setLayer(name,on) }`;
  `window.__ready = true` až po načtení dat a zahřívacích snímcích (10 ve vysoké a 3 v nízké kvalitě) nebo po načtení rychlého náhledu. Chyby do `console.error`.
- **Kamera a kolize (`js/camguard.js`, jádro).** Kamera se nedostane pod terén, do budov ani skrz pevné prvky:
  - Terén: `getH()` je přesně vykreslená síť (ověřeno raycastem, rozdíl pod 1e-9 m), výška nad zemí se měří z ní.
  - Tělesa se staví z dat po načtení (`collision.build(app.data, app.hiddenIn)`) jako konvexní mnohostěny: budovy (stěny
    po okap + střecha s přesahem podle `roof`), zídky, ploty, zábradlí, brány (sloupky a křídla v poloze podle `open`), auta
    a lidé (jen se zapnutou vrstvou „Auta a lidé“), kmeny stromů včetně hromadných `trees` (u modřínu i pásmo pahýlů pod
    korunou), kůly nové výsadby, sloupy s ramenem svítidla VO, značky (sloupek se štíty) a vybavení podle `type` (branka
    včetně sítě za sloupky). Koruny stromů a keře se neřeší, kamera jimi projde. Každé těleso ví, ve kterém stavu je vidět
    (`remove`, `clear`, prvky variant).
  - Orbit: kamera je nejníž 1,2 m nad terénem a nejblíž 0,45 m od tělesa. Zoom (kolečko, pinch) se po přímce zastaví; otáčení
    u země kameru zvedne po kouli kolem cíle (vzdálenost se nemění); o tělesa kamera klouže. Posun vede cíl i kameru po terénu,
    cíl zůstává na povrchu (výška cíle z předvolby plynule klesá k nule). Sklon nejvýš 88° od svislice; předvolba z očí smí
    začít níž (řidič od Frýdlantu 91°), sklon i minimální výška se pak jen zpřísňují zpět k mezím. Obal `controls.update()`
    platí i pro volání z obsluhy událostí OrbitControls. U dotyku se `update()` v obsluze události vynechá: OrbitControls
    vstupy obou prstů jen sečte a použije je (i s omezením) až smyčka snímků, jinak se pinch a posun dvěma prsty rozpadnou
    na půlkroky tam a zpět a obraz kmitá. Přiblížení z pinche se rozloží do několika snímků (za snímek 35 % zbývajícího
    měřítka), protože dotykové události chodí často řidčeji než snímky a netlumené přiblížení by se s tlumeným posunem
    přetahovalo; zastavení zoomu u překážky zbytek zahodí. Když kameru při posunu zastaví těleso, zastaví se i cíl.
    Zvednutí nad terén nesmí skončit v tělese. Ve vnitřním rohu (mezera mezi auty, kout budovy) kamera klouže jen podél
    hrany, a kdyby se omezený pohyb vracel, stojí.
  - Přelety mezi předvolbami: oblouk se zvětší tak, aby dráha vedla nad terénem a nad tělesy (vršek + 1,5 m); cílová poloha
    se předem vysune z těles, aby se kamera na konci necukla.
  - Chůze: chodec je kruh o poloměru 0,32 m a klouže po tělesech, která sahají do výšky 0,3 m až výška očí (vybavení nižší
    než 0,6 m ne); ve vnitřním rohu se zastaví. Po změně varianty nebo vrstvy aut a lidí se z nově viditelného prvku vysune.
  - Near rovina: `min(0,22 × výška nad terénem, 0,45 × vzdálenost k nejbližšímu tělesu / k)`, kde k je poměr vzdálenosti
    rohu near roviny ke středu (podle `fov` a poměru stran); omezená na 0,07–12 m.
  - Kontrola: `__app.camGuard.stats()` (snímky, průměrný a nejdelší čas kolizí v ms, počet snímků nad 0,5 ms, události
    `lift`, `liftBlocked`, `zoomStop`, `slide`, `pushOut`, `wedge`, `hold`, `flightSlide`), `__app.collision` (`sweep`, `pushOut`, `distance`,
    `solids`). Chodec dostává svět přes `walk.setWorld(collision, stav)` (dřív `setBlockers` s půdorysy budov).
  - Nový druh pevného prvku (`kind`, typ `equipment`) potřebuje tvar v `js/camguard.js` (tabulka `EQUIP`), jinak jím kamera projde.

Předvolba kamery v datech `meta.cameras[id]` může kromě `pos`, `target` a `fov` obsahovat i odpovídající objekt `portrait` pro úzké obrazovky. Popisek s `layer: "detail"` se na telefonu z výšky skryje.

## Ověřování

`python3 -I tools/shot.py --url 'index.html?v=A&cam=ptaci&ui=0' --out _work/shots/a.png` spustí vlastní
dočasný HTTP server nad kořenem projektu, headless Chrome s GPU (Metal), počká na `window.__ready`,
uloží screenshot a vypíše chyby z konzole. Vestavěný prohlížeč v aplikaci WebGL neumí; nepoužívat ho.
Nespouštět dlouhodobě běžící servery.

## Doplněk – nové prvky (vlna 2)

Rozšíření datového formátu a chování builders. Starší data platí beze změny.

### Nové typy `equipment` (vlastnosti `pos`, `heading`; předek = směr `heading`)

| type | popis | volitelné |
|---|---|---|
| `signal` | zpomalovací semafor: sloup 3,5 m, skříň řízení, černý štít se žlutým okrajem, jedno oranžové světlo s clonou, radar nad hlavou | `light`: `amber` (výchozí, svítí oranžově), `red`, `off` |
| `table-tennis` | betonový stůl na stolní tenis 2,74 × 1,525 m, výška 0,76 m, betonová síťka, tyrkysová deska s bílými čarami | `color` (barva desky) |
| `board` | dřevěná vývěska ~1,6 × 1,0 m se stříškou na dvou sloupcích, korková plocha s listy (líc ke `heading`) | – |
| `signpost` | dřevěný rozcestník se 2–3 šipkami | `arrows`: `[{ "text": "Frýdlant", "dir": 90 }, …]` nebo pole textů; `dir` = směr šipky ve stupních vůči `heading` (+ doprava). Bez `arrows` tři šipky bez textu |

### `fence`

- `type: "net"` – zelená záchytná síť (oko 100 mm) na ocelových sloupcích Ø 76 mm, nosná lanka nahoře a dole,
  šikmé vzpěry na koncích. Výška z `height` (typicky 4–5 m), rozestup sloupků `posts` (výchozí 3,0 m), `color` = barva sítě.
- `post_color` (hex nebo RAL, `galvanized`) – barva sloupků a vzpěr u `fence` (`mesh`, `panel`, `bars`, `concrete-base`, `net`; u `wood` barva sloupků)
  a u `railing`. `color` zůstává barvou výplně (pletiva, panelů, madel a výplně zábradlí).
- Pojmenované barvy (`galvanized`/`pozink`/`zinc`, `wood`, `concrete`, české názvy, `fluo`) se převádějí tabulkou v `materials.js`;
  neznámý název = výchozí barva prvku, bez varování three.js.

### `sign`

- Nový kód `A10` (Světelné signály) se symbolem.
- `fluo: true` – žlutozelený fluorescenční podklad kolem značky (u škol: `A10`, `A12a`, `IP6`). Pole kódů (např. `["A12a"]`)
  = podklad jen u vybraných značek prvku. Dodatková tabulka `E13` podklad nedostává.
- Rub značek je matný šedý hliník.

### Vykreslování (bez změny dat)

- `buildLayer` slučuje statickou geometrii vrstvy podle materiálu (buňky 80 m; barevné varianty téhož materiálu přes barvy vrcholů).
  Kořen každého prvku zůstává v grupě s `userData.id`; `visible = false` nebo odebrání z rodiče skryje jeho část sloučené geometrie.
  Nesloučí se: stromy, auta (instancovaná), `zone`, `label`, prvky se `status: "related"`. `ctx.batch = false` slučování vypne.
- `buildLayer` přidává trsy trávy podél obrubníků a okrajů zpevněných ploch (jen kvalita `high`; `ctx.edgeTufts = false` je vypne).
- Hromadné stromy (`trees`): přechod detail ↔ billboard (~80 m, kvalita `low` ~45 m) se prolíná rastrem v pásmu ±13 m (`low` ±7 m);
  billboardy přijímají stíny. Jednotlivé `tree` jsou vždy detailní.
- Auta mají různé SPZ (atlas 32 značek, výběr podle `id`; volitelně `plate_index`). Postavy: různé barvy pleti, účesy a oblečení;
  volitelně `sex` (`m`/`f`), `backpack: false` u dítěte.

## Doplněk – builders (kolo 1)

Nové volitelné vlastnosti a změny vzhledu. Data bez nových vlastností se vykreslí jako dřív, pokud není uvedeno jinak.

### `building`

- `windows.mullions` – počet křídel okna (celé číslo ≥ 1); nadsvětlík je dělený stejně a jeho příčka je v 0,75 výšky okna.
  Bez vlastnosti platí dřívější pravidlo podle šířky (1 / 2 / 3 křídla).
- `doors[].style: "wood"` – dvoukřídlé plné dřevěné dveře v barvě `doors[].color` (výchozí `#5a2a20`): kazety, dvě osmiúhelníková
  okénka Ø 0,3 m ve výšce 1,6 m, kliky, nadsvětlík s půlkruhovým paprskovým motivem. Jiný nebo žádný `style` = prosklené dveře jako dřív.
- `doors[].canopy: true` – stříška nad dveřmi. **Změna:** dřív se kreslila u všech dveří, teď jen při `canopy: true`.
- `facade.decor` `{color, panel, basement, rustic}` – historizující fasáda:
  - korunní římsa 0,5 m pod okapem s vyložením 0,25 m v barvě `color` (výchozí `#e4ded6`), pod ní vlys nad okny horního podlaží;
  - lizény šířky 0,45 m s reliéfem 0,03 m v nárožích a mezi okenními osami (vynechá se, kde by zasáhla do dveří);
  - zapuštěná pole (hloubka 0,02 m, barva `panel`, výchozí `#bba892`) pod okny vyšších podlaží;
  - fasádní plocha materiálem `plaster-rustic` (bosáž, vodorovné spáry po 0,3 m); `rustic: false` = hladká omítka;
  - sklepní okénka 0,6 × 0,4 m s mřížkou v soklu v osách oken přízemí; `basement: false` je vypne.
  Okna, která by zasáhla do římsy, se při `decor` vynechají. Pro výšku oken přízemí slouží dál `windows.base` (podlaha přízemí nad `ground`, tj. nad nejnižším terénem pod půdorysem).
- Eternitová krytina (`roof.material: "eternit"`) má světlejší texturu (albedo 0,95 místo 0,5); tmavost určuje `roof.color`.

### Materiály (`js/materials.js`)

- `plaster-rustic` – omítka s vodorovnými bosážními spárami po 0,3 m, barva podle prvku.
- `stone-rubble` – lomový kámen: nepravidelné ploché kameny 0,15–0,4 m, malta `#8c857b`, výšková mapa 1–2 cm, barevný rozptyl ±15 %,
  UV v metrech; barva prvku je zapečená v textuře (pro každou barvu vlastní textura).
- `applyRoofShadeFill(root)` – materiály `roof-*` (i sloučené) dostanou doplňkový rozptyl jen tam, kam nesvítí slunce (vlastní i vržený stín), aby tmavé krytiny ve stínu po tónování nezčernaly; osvětlené plochy se nemění. Volá ji `js/loader.js` po sloučení geometrie.

### `wall`

- `material: "stone"` – zeď z lomového kamene (`stone-rubble`) s krycí deskou 0,12 m přesahující 0,05 m na obě strany;
  barva desky `cap_color` (výchozí `#a39a92`). Horní hrana zdi zůstává na `height` + 0,06 m. Ostatní materiály beze změny.

### `equipment`

- `pole-ts`: `style: "lattice"` (**nový výchozí vzhled**) – příhradový stožár ze 4 nohou L 80, půdorys 1,2 × 1,2 m dole a 0,5 × 0,5 m nahoře,
  diagonály po 1 m, barva `#b8b09a`; plošina s transformátorem ve 4 m, rozvaděč `#6f7a6a` uvnitř konstrukce u paty, konzola VN
  s izolátory, odpojovač. Výška z `size[2]` (výchozí 10 m). `style: "portal"` = dřívější dva betonové sloupy.
- `meteo` – nový vzhled bez oplocení a budky: sloupek Ø 0,1 × 2,5 m v `#2f4a36`, rameno 1,2 m ve 2,2 m se dvěma bílými válci
  Ø 0,25 × 0,35 m na koncích, skříňka 0,30 × 0,40 × 0,15 m (`#d8d8d2`) ve výšce 1,4 m, patka.

### `tree`

- `species: "larch"` – modřín: rovný kmen až do špičky, červenohnědá šupinatá kůra, přesleny větví po ~0,6 m skloněné −10 až −20°
  s převislými konci, světle zelené jehličí (`#8fb35a`), koruna řidší než u smrku (asi 0,4×). Platí `crown_r` (výchozí 0,22 × výška)
  a `crown_base` (výchozí 0,15 × výška).
- Jehličnany (`conifer`): větve končí uvnitř karet s jehličím (nepřečnívají).
- Kořenové náběhy listnáčů: jedna uzavřená plocha s 5–6 laloky (u země ×1,6 poloměru kmene, do výšky max. 0,6 m), kůra a UV jako kmen.
  Trubky větví a kmene mají opravené pořadí vrcholů (líc ven).

### Auta a postavy (bez změny dat)

- Auta: zadní světla 0,25 × 0,12 m v rozích zádě, ráfky `#9a9ea2` (metalness 0,8, roughness 0,35), kola zapuštěná o 3 cm hlouběji do podběhů.
- Postavy: dlaně (koule r 0,045 m, dítě 0,035 m), zúžený pas, při chůzi mírně pokrčené lokty, ústa a tváře. Náhodný výběr vzhledu podle `id` se nemění.

## Doplněk – builders (kolo 2)

### `equipment` `pole` – venkovní vedení nn

- **Změna vzhledu:** betonový sloup (výška `size[2]`, výchozí 9 m) už nemá konzolu s keramickými izolátory. Nesou ho dva izolované
  závěsné kabely jako na panoramatech 2022 (`_work/refs/29_…`, `31_…`): horní Ø 32 mm 0,45 m pod vrcholem, dolní Ø 24 mm 1,1 m
  pod vrcholem, v nosných svorkách 0,17 m od osy sloupu na straně odvrácené od `heading`.
- `heading` sloupu = směr výložníku svítidla VO (k silnici), kolmo na vedení; vedení vede po lokální ose ±X.
- `lamp: false` – sloup bez svítidla VO (výchozí se svítidlem jako dřív).
- `wires_to` – pole `id` sousedních sloupů (nebo jedno `id` jako text). Mezi uchyceními se kreslí oba kabely s parabolickým
  průvěsem uprostřed rozpětí `wire_sag` × vodorovné rozpětí (výchozí `wire_sag` 0,015); kabely nevrhají ani nepřijímají stín
  a rozpětí nad 200 m se nekreslí. Stačí jeden směr (A → B); opačný odkaz by kabel nakreslil dvakrát.
- Kabel je součástí kořene sloupu (slučuje se s ním, skryje se s ním). Ve stejné vrstvě patří sloupu s `wires_to`; když cíl
  leží v jiné vrstvě (např. sloup skrytý ve variantě, který loader staví zvlášť), patří tomu ze dvou sloupů, který se staví později.
  Odkaz na neexistující `id` se tiše ignoruje.

## Doplněk – builders (vlna 4)

Data bez nových vlastností se vykreslí jako dřív, pokud není uvedeno jinak.

### `surface` a `marking` – náběh (`ramp`)

- `ramp: { "from": [x, y], "to": [x, y], "offset_from": 0.03, "offset_to": 0.14 }` – offset nad terénem (nebo nad třetí složkou
  vrcholů) se mění lineárně podle kolmého průmětu bodu na úsečku `from → to`, oříznuto na 0–1: před `from` platí `offset_from`,
  za `to` platí `offset_to`. Nahrazuje `offset`; chybějící `offset_from` / `offset_to` = `offset` prvku (nebo výchozí podle materiálu).
- Horní plocha, boky desky i jejich spodní hrana se počítají z téhož offsetu. Síť náběhu má krok nejvýš 0,5 m (plochy pod 60 m² 0,25 m).
- Sousední plochy jednoho nástupiště mají mít stejný `ramp` (stejné `from`, `to` a offsety), pak na sebe navazují bez schodu.
  Obrubník podél boku náběhu: `curb.height` jako pole výšek ve vrcholech.
- `marking` (např. symbol na náběhu) bere stejný `ramp`; offsety pak zahrnují i výšku značení nad povrchem.

### Materiály

- `galvanized`: kovovost 0,5 (× mapa 0,9) místo 1, světlejší barva. Tón ≈ `#a7adb0` i bez silného odrazu okolí (dřív tmavý antracit).
  Týká se všech pozinkovaných prvků: ploty, zábradlí, brány, sloupky značek a svítidel.
- `applyRoofShadeFill(root)` nově doplňuje rozptyl ve stínu i omítkám (`plaster…`, i sloučeným): 0,16 × albedo jen tam, kam nesvítí
  slunce. Osvětlená fasáda se nemění (škola na slunci ≈ `#deb47c` před i po).

### `building` s `facade.decor`

- Korunní římsa je výraznější: výška 0,62 m, vyložení 0,33 m (architráv, podložní lišta, vyložená deska, horní lišta), na vysoké
  kvalitě se zubořezem (kvádříky 7 × 8 × 10 cm po 16 cm). Celá leží pod podhledem střechy: spustí se pod okap o tolik, kolik
  vyžaduje sklon střechy a tloušťka střešní desky (u školy ≈ 0,58 m). Lizény, vlys a horní mez oken horního podlaží se posouvají
  s ní. Dřív horní lišta prorážela krytinu (z ptačího pohledu světlá linka na střeše).
- Podhled střechy je omítnutý v barvě `decor.color` (dřív dřevo), pokud data neuvádějí `roof.soffit`.
- Sklepní okénka 0,50 × 0,46 m (dřív 0,6 × 0,4).
- `doors[].style: "wood"`: osmiboká okénka ve 0,66 výšky dveří (dřív 1,6 m nad prahem), mezi spodní kazetou a okénky další kazeta.

### Nápisy a symboly značení

- `marking` typu `text` a `symbol` se kreslí do společného atlasu pro každou barvu (jeden materiál `marking-decal-<barva>`,
  po sloučení vrstvy jedno volání kreslení). Rozlišení podle velikosti nápisu: vysoká kvalita ≈ 384 px/m (nejvýš 384 px na výšku),
  stránka 1024 × 1024; nízká ≈ 240 px/m (nejvýš 224 px), stránka 1024 × 512. Když se stránka zaplní, přibude další.

### Nízká kvalita (`quality: 'low'`)

- Budovy mimo školu (`id` nezačíná `building-school`): okna bez otvoru ve stěně a ostění; rám, sklo a příčky jsou ploché obdélníky
  1,5–3,5 cm před fasádou, parapet dvě plochy. Okna, parapety, ostění, dveřní rámy, mříže a kliky nevrhají stín (všechny budovy).
  Škola má okna s ostěním jako na vysoké kvalitě, jen bez zubořezu.
- Jednotlivé listnaté stromy (`tree`): kmen 6 segmentů, větve 4, bez větviček ke shlukům listí, kořenový náběh 10 segmentů.
  Listí i rozmístění jako na vysoké kvalitě.
- Atlas SPZ 1024 × 448 (dřív 2048 × 896).
- Materiály: `js/lite.js` převede všechny `MeshStandardMaterial` na `MeshLambertMaterial` (bez normál, drsnosti a AO), terén
  počítá světlo stejně. Místo odrazové mapy oblohy světlo z oblohy dodá `LightProbe`, lak a sklo mají slabý odraz.
  Tráva a vržené stíny nejsou.
- Rozlišení: během pohybu kamery se sníží (nejvýš na polovinu), když snímky trvají přes 26 ms; po zastavení se dokreslí ostrý.
- Geometrie se staví podle kvality při načtení. Přepnutí z vysoké na nízkou proběhne za běhu (budovy ani stromy se
  nepřestaví), z nízké na vysokou se stránka načte znovu a vrátí variantu, vrstvy, panel i pohled.

### Stíny ve vysoké kvalitě

- Jedna mapa stínů 4096 × 4096 pro celý výřez. Překreslí se jen při změně varianty, vrstvy nebo kvality
  (`app.refreshShadows()`), pohyb kamery nic nepřepočítává. Kdo za běhu hýbe tělesem, musí `refreshShadows()` zavolat.
