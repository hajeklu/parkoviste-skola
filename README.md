# Parkoviště u ZŠ a MŠ Krásný Les: 3D vizualizace variant

Neoficiální 3D vizualizace pro diskusi v obci. Ukazuje čtyři stavy prostoru před školou (č. p. 258, pozemky st. 285 a 235/2):

- **Současný stav:** škola, ploty, silnice III/2911, stromy a nejbližší domy podle leteckých a výškových dat ČÚZK. Model končí asi 90 m od školy, dál mizí v oparu.
- **Varianta A, studie (12/2026):**
  - 7 stání pro zaměstnance na trávníku západně od školy;
  - 2 stání K+R;
  - zábradlí a elektrická brána.

  Do 3D je převzatá orientačně podle výkresů studie.
- **Varianta B, alternativní návrh k diskusi:**
  - parkoviště u stávajícího východního sjezdu, dál od sportovního hřiště;
  - vlevo od vstupu zůstává původní plot a zeleň u silnice;
  - žádné kácení stromů.

  Není to projekt. Rizika a co je potřeba ověřit (pozemky, souhlasy správce silnice a policie, sítě) jsou v poznámkách varianty.

- **[Varianta C, parkoviště za lípou](https://hajeklu.github.io/parkoviste-skola/?v=C&cam=parkoviste)** má přímý jednosměrný příjezd po opravené a prodloužené cestě. Vpravo se parkuje předem pod úhlem 60° na šesti běžných místech a jednom vyhrazeném. Po vycouvání do uličky řidič pokračuje jediným levým obloukem k výjezdu před školou podél plotu školky. Pěší jdou k brance po chodníku. Vlevo od vstupu zůstává původní plot a zeleň u silnice. Návrh zachovává všechny stromy. U prvního stání zasahuje parkoviště na parcelu 2189/5 a pokračování prašné cesty se mírně posouvá k potoku. Je nutné zaměřit břeh, ověřit přístup k dalším pozemkům, kořeny lípy a rozhled při výjezdu.

Přechod pro chodce žádná varianta neukazuje, obec ho zatím neplánuje. Studie A ho navrhuje, ve vizualizaci je vynechaný.

[Otevřít vizualizaci](https://hajeklu.github.io/parkoviste-skola/)

Stránka přepíná varianty velkými tlačítky Dnes / A / B / C, nabízí předem nastavené pohledy (ptačí, od Frýdlantu, od Dolní Řasnice, dítě u silnice, vchod, hřiště, parkoviště, chodec) a srovnávací tabulku čísel.

## Pomalejší počítače

Nízká kvalita (na telefonech a slabších počítačích se zapne sama) má jednoduché materiály bez vržených stínů a při pohybu dočasně sníží rozlišení, když zařízení nestíhá. Přepnutí na vysokou kvalitu stránku znovu načte a vrátí stejný pohled.

[Rychlý náhled](https://hajeklu.github.io/parkoviste-skola/?q=lite) používá předem vykreslené snímky. Přepnete mezi všemi čtyřmi variantami, ptačím pohledem, plánem a detailem. Plán při změně varianty zachová polohu i přiblížení. Tlačítko **3D** načte interaktivní model v nízké kvalitě, pokud zařízení podporuje WebGL 2.

Při rozpoznání softwarového vykreslování nebo nedostupnosti WebGL 2 se náhled otevře automaticky. V interaktivním modelu je odkaz na náhled také při načítání a v panelu. Pro volné otáčení, chůzi a přepínání vrstev použijte 3D.

## Ovládání kamery

- Dvojklikem nebo dvojím klepnutím přiblížíte vybrané místo. Kamera se pak otáčí kolem něj.
- Tažením myší nebo jedním prstem ve výchozím nastavení **posouváte** pohled. Pro otáčení vyberte na horní liště **Otáčet**. Pravé tlačítko myši dočasně použije druhý nástroj.
- Kolečko přiblíží místo pod kurzorem. Na telefonu roztáhněte dva prsty nebo použijte tlačítka **+** a **−**.
- **2D / 3D** mění náklon nad vybraným bodem. V pohledu shora se jedním prstem posouvá plán. **Domeček** vrátí ptačí pohled na celou školu. Přelet kdykoliv přerušíte dotykem či tažením v modelu.
- Šipky posouvají pohled, se Shiftem jej otáčejí a naklánějí. Home vrací ptačí pohled. Klávesy při procházce slouží dál k chůzi. Další nápověda je pod otazníkem na liště.

## Spuštění lokálně

Stránka je statická, stačí jakýkoli HTTP server v kořeni repozitáře:

```bash
python3 -m http.server 8000
```

Pak otevřete `http://localhost:8000/`. Parametry v URL:

- `v=0|A|B|C`: zobrazená varianta;
- `cam=ptaci|plan|frydlant|rasnice|prechod|vchod|hriste|parkoviste|chodec`: výchozí pohled;
- starší odkazy s `cmp=` (porovnání na rozdělené obrazovce, zrušené 12/2026) otevřou jen variantu z `v=`;
- `lay=labels` zapne popisky, které jsou při běžném otevření skryté. Přepínají se i v panelu **Zobrazit → Popisky**.
- `q=lite` otevře rychlý náhled, `q=low` a `q=high` určí kvalitu 3D.
- `ui=0`: skryté ovládání.

## Struktura

- `index.html`, `css/`, `js/`: aplikace (three.js z jsDelivr). Builderům 3D prvků patří `js/builders/` a procedurálním materiálům `js/materials.js`.
- `data/`:
  - `base.json`: parcely a budovy z RÚIAN v lokálních souřadnicích;
  - `terrain.json`: rozsah terénu a výřezu;
  - `site.json`: současný stav;
  - `variantA.json`, `variantB.json` a `variantC.json` obsahují jednotlivé návrhy.
- `assets/`: výškový model terénu (float32) a ortofoto pro vysokou a nízkou kvalitu.
- `assets/fotky/`: fotorealistické pohledy variant (vždy plná velikost, `-m` pro telefon a `-s` náhled). Popisky a pořadí jsou v `js/fotky.js`.
- `tools/`: skripty, které data vygenerovaly (Python 3, spouštět s `-I`). Po `prepare_base.py` a `site_build.py` vždy spustit `orez.py`, který model ořízne na školu a nejbližší okolí. Pracovní podklady a výkresy studie v repozitáři nejsou.
- `SPEC.md`: datový formát prvků a rozhraní mezi moduly.

Souřadnice: S-JTSK (EPSG:5514) posunuté do lokálního počátku E −680 750, N −955 580, výšky Bpv mínus 336 m.

## Obnovení rychlých náhledů

Po úpravě dat nebo vzhledu modelu spusťte nad místním webem `node tools/previews.cjs http://localhost:8000/` (vyžaduje Node.js s balíčkem Playwright a Chrome). Skript uloží tři pohledy na každý stav do `assets/preview/`. Web načítá vždy jen zvolený snímek.

## Obnovení fotorealistických pohledů

Po změně návrhu varianty přestanou obrázky v `assets/fotky/` odpovídat modelu a je potřeba je spočítat znovu. Skripty pro výpočet nejsou součástí webu, jsou v místní pracovní složce `_work/foto/`.

## Kontrola varianty C

`python3 -I tools/varC_build.py` s knihovnou Shapely 2 znovu sestaví `data/variantC.json`. Skript přebírá vybrané společné prvky z B, počítá plochy a odstupy a kontroluje polohu stání vůči parcelám, stromům a budovám. V půdorysu zkouší i dopředný nájezd auta 4,7 × 1,85 m do každého stání za předpokladu, že na sousedních místech stojí stejně velká auta uprostřed. Oranžová plocha ve vrstvě rozhledů ukazuje modelový průjezd osobního auta od odbočky na prašnou cestu po výjezd u školy. Výpočty nenahrazují dopravní ani arboristický posudek.

## Zdroje a licence podkladů

- Ortofoto, DMR 5G, DMP 1G a RÚIAN: © ČÚZK, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Varianta A je převzatá z architektonické studie (12/2026) orientačně, s přesností přibližně ±0,1 m u nových ploch a ±1–3 m u okolí. Rozhodující jsou výkresy studie.
- Vlastnictví pozemků mimo st. 285 a 235/2 (LV 10001, obec) není ověřené.

Původní vizualizaci a variantu B připravil Claude z veřejných dat a ze zadání. Variantu C doplnil Codex (GPT-6). Před jakýmkoli rozhodnutím je potřeba řešení ověřit s projektantem, správcem silnice (KSS LK) a dopravní policií.
