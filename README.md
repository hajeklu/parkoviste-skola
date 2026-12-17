# Parkoviště u ZŠ a MŠ Krásný Les: 3D vizualizace variant

Neoficiální 3D vizualizace pro diskusi v obci. Ukazuje tři stavy prostoru před školou (č. p. 258, pozemky st. 285 a 235/2):

- **Současný stav:** škola, ploty, silnice III/2911, stromy a okolní domy podle leteckých a výškových dat ČÚZK.
- **Varianta A, studie (12/2026):**
  - 7 stání pro zaměstnance na trávníku západně od školy;
  - 2 stání K+R a nový přechod;
  - zábradlí a elektrická brána.

  Do 3D je převzatá orientačně podle výkresů studie.
- **Varianta B, alternativní návrh k diskusi:**
  - parkoviště u stávajícího východního sjezdu, dál od sportovního hřiště;
  - záliv K+R na straně školy;
  - osvětlený přechod mimo osu vstupu;
  - žádné kácení stromů.

  Není to projekt. Rizika a co je potřeba ověřit (pozemky, souhlasy správce silnice a policie, sítě) jsou v poznámkách varianty.

**Online:** https://hajeklu.github.io/parkoviste-skola/

Stránka umí přepínat varianty, porovnat A a B na rozdělené obrazovce, nabízí předem nastavené pohledy (ptačí, od Frýdlantu, od Dolní Řasnice, přechod, vchod, hřiště, parkoviště, chodec) a srovnávací tabulku čísel.

## Spuštění lokálně

Stránka je statická, stačí jakýkoli HTTP server v kořeni repozitáře:

```bash
python3 -m http.server 8000
```

Pak otevřete `http://localhost:8000/`. Parametry v URL:

- `v=0|A|B`: zobrazená varianta;
- `cam=ptaci|plan|frydlant|rasnice|prechod|vchod|hriste|parkoviste|chodec`: výchozí pohled;
- `cmp=1`: porovnání A a B;
- `q=low|high`: kvalita vykreslení;
- `ui=0`: skryté ovládání.

## Struktura

- `index.html`, `css/`, `js/`: aplikace (three.js z jsDelivr). Builderům 3D prvků patří `js/builders/` a procedurálním materiálům `js/materials.js`.
- `data/`:
  - `base.json`: parcely a budovy z RÚIAN v lokálních souřadnicích;
  - `terrain.json`: úrovně detailu terénu;
  - `site.json`: současný stav;
  - `variantA.json`, `variantB.json`: varianty.
- `assets/`: výškové modely terénu (float32) a ortofoto v několika úrovních detailu.
- `tools/`: skripty, které data vygenerovaly (Python 3, spouštět s `-I`). Pracovní podklady a výkresy studie v repozitáři nejsou.
- `SPEC.md`: datový formát prvků a rozhraní mezi moduly.

Souřadnice: S-JTSK (EPSG:5514) posunuté do lokálního počátku E −680 750, N −955 580, výšky Bpv mínus 336 m.

## Zdroje a licence podkladů

- Ortofoto, DMR 5G, DMP 1G a RÚIAN: © ČÚZK, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Varianta A je převzatá z architektonické studie (12/2026) orientačně, s přesností přibližně ±0,1 m u nových ploch a ±1–3 m u okolí. Rozhodující jsou výkresy studie.
- Vlastnictví pozemků mimo st. 285 a 235/2 (LV 10001, obec) není ověřené.

Vizualizaci a variantu B připravil Claude (AI asistent) z veřejných dat a ze zadání. Před jakýmkoli rozhodnutím je potřeba řešení ověřit s projektantem, správcem silnice (KSS LK) a dopravní policií.

— Claude (AI asistent)
