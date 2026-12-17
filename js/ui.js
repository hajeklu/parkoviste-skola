// Uživatelské rozhraní: panel variant, srovnávací tabulka, porovnání, kamery, vrstvy, kvalita, načítání,
// okno „O vizualizaci“. Plus vlastní vrstva popisků (CSS2DObject) se zákrytem budovami a omezením hustoty.
import * as THREE from 'three';
import { STATES, PAIRS, SHORT } from './variants.js';

const VAR_NAMES = { '0': 'Současný stav', A: 'Varianta A – studie (12/2026)', B: 'Varianta B – u školy', C: 'Varianta C – za lípou' };
const LAYER_NAMES = {
  labels: 'Popisky',
  parcels: 'Hranice parcel',
  zones: 'Rozhledy, vlečné křivky a sítě',
  life: 'Auta a lidé',
};
const CAM_ORDER = ['ptaci', 'plan', 'frydlant', 'rasnice', 'prechod', 'vchod', 'hriste', 'parkoviste', 'chodec'];
// pořadí klíčů podle SPEC (meta.stats); případné další klíče z dat se přidají na konec
const STAT_KEYS = [
  'Stání pro zaměstnance', 'Stání K+R', 'Vzdálenost parkoviště od sportovního hřiště',
  'Vzdálenost parkoviště od dětského hřiště', 'Nové zpevněné plochy', 'Kácení stromů', 'Nová výsadba',
  'Přechod pro chodce', 'Zásobování', 'Zábor zahrady školy', 'Dotčené pozemky', 'Orientační cena',
];
const DEFAULT_META = {
  '0': { title: 'Současný stav', summary: 'Stávající uspořádání před školou: silnice III/2911, oplocení školy, vchod a zahrada.' },
  A: { title: 'Varianta A – studie', summary: 'Data varianty zatím nejsou k dispozici.' },
  C: { title: 'Varianta C – za lípou', summary: 'Data varianty zatím nejsou k dispozici.' },
  B: { title: 'Varianta B – alternativní návrh', summary: 'Data varianty zatím nejsou k dispozici.' },
};

// Česká typografie: nezlomitelná mezera za jednopísmennými předložkami a spojkami, mezi číslem
// a jednotkou, za ≈ ± ~ a v „č. p.“, „p. č.“, „mil. Kč“ (aby se na konci řádku neodtrhly).
const NB = '\u00a0';
export function typo(s) {
  if (typeof s !== 'string' || !s) return s;
  let t = s
    .replace(/([≈±~]) /g, '$1' + NB)
    // „varianta A“: písmeno varianty patří k předchozímu slovu, ne k následujícímu
    .replace(/(variant\p{L}*) ([ABC])(?![\p{L}\d])/giu, '$1' + NB + '$2')
    .replace(/(\d) (?=(?:m²|m³|m|cm|mm|km\/h|km|mil\.|tis\.|Kč|min|hod|h|%|°|ks|t)(?![\p{L}\d]))/gu, '$1' + NB)
    .replace(/(mil\.|tis\.) Kč/g, '$1' + NB + 'Kč');
  // dvakrát kvůli dvojicím jako „a v“ nebo „č. p.“ (shoda spotřebuje mezeru před další zkratkou)
  for (let i = 0; i < 2; i++) {
    t = t.replace(/(^|[\s(„–-])(č\.|p\.) (?=[\dpč])/g, '$1$2' + NB)
      .replace(/(^|[\s(„])(?<!variant\p{L}*\u00a0)([ksvzouaiKSVZOUAI]) /giu, '$1$2' + NB);
  }
  return t;
}

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = typo(v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(typo(String(c))));
  return el;
};

function metaOf(app, v) {
  const d = v === '0' ? app.data.site : app.data[v];
  const m = (d && d.meta) || {};
  return {
    title: m.title || DEFAULT_META[v].title,
    summary: m.summary || DEFAULT_META[v].summary,
    stats: m.stats || null,
    notes: Array.isArray(m.notes) ? m.notes : [],
  };
}

function statKeys(...stats) {
  const keys = [...STAT_KEYS];
  for (const s of stats) if (s) for (const k of Object.keys(s)) if (!keys.includes(k)) keys.push(k);
  return keys.filter((k) => stats.some((s) => s && s[k] !== undefined && s[k] !== ''));
}

const statVal = (m, k) => (m.stats && m.stats[k] !== undefined && m.stats[k] !== '' ? String(m.stats[k]) : '–');
const isEmptyVal = (s) => /^\s*[–-]/.test(s);

// legenda vrstvy „Rozhledy, vlečné křivky a sítě“ (barvy odpovídají js/builders/surface.js)
const ZONE_LEGEND = {
  sight: { color: '#ffd21f', text: 'rozhledové pole (pro 50 km/h)', order: 1 },
  swept: { color: '#ff5a1f', text: 'vlečná křivka vozidla', order: 2 },
  snow: { color: '#9fd3ff', text: 'místo na odhrnutý sníh', order: 3 },
  'parcel-highlight': { color: '#22b8ff', text: 'zvýrazněný pozemek', order: 4 },
  utility: { text: 'ochranné pásmo sítě', order: 5 },
};
const UTILITY_TEXT = { gas: 'plynovodní přípojka s ochranným pásmem', water: 'vodovodní přípojka s ochranným pásmem',
  power: 'elektrické vedení s ochranným pásmem', sewer: 'kanalizace s ochranným pásmem' };
// plošné zóny zobrazené ve stavu v (současný stav bez prvků, které varianta odstraňuje, + prvky varianty)
function zonesOf(app, v) {
  const isZone = (f) => f && f.kind === 'zone' && Array.isArray(f.polygon) && f.polygon.length >= 3;
  const hid = app.hiddenIn;
  const out = ((app.data.site && app.data.site.features) || [])
    .filter((f) => isZone(f) && !(hid && hid.has(f.id) && hid.get(f.id).has(v)));
  const d = v !== '0' && app.data[v];
  if (d) for (const f of d.features || []) if (isZone(f)) out.push(f);
  return out;
}

export function initUI(app, { show = true } = {}) {
  const root = document.getElementById('app');
  const panel = document.getElementById('panel');
  const loading = document.getElementById('loading');
  const bar = loading.querySelector('.bar > span');
  const status = loading.querySelector('.status');
  const about = document.getElementById('about');
  if (!show) document.body.classList.add('no-ui');
  if (app.isTouch) document.body.classList.add('touch');
  // telefon na výšku (panel dole) i na šířku (nízký displej, kompaktní panel vlevo): stejné meze jako css/style.css
  const narrowMQ = window.matchMedia ? window.matchMedia('(max-width: 720px), (max-height: 500px)') : null;
  const narrow = () => (narrowMQ ? narrowMQ.matches : (window.innerWidth <= 720 || window.innerHeight <= 500));

  // ---- panel ----
  const collapseBtn = h('button', { class: 'icon-btn collapse', 'aria-label': 'Sbalit panel', title: 'Sbalit panel' }, h('span', { class: 'chev' }));
  const head = h('div', { class: 'panel-head' },
    h('div', { class: 'brand' },
      h('div', { class: 'title', text: 'Parkoviště u ZŠ Krásný Les' }),
      h('div', { class: 'subtitle', text: '3D vizualizace návrhů k diskusi' })),
    collapseBtn);

  const segBtns = {};
  const seg = h('div', { class: 'seg variants', role: 'tablist', 'aria-label': 'Varianta' });
  for (const v of STATES) {
    const b = h('button', { role: 'tab', class: 'v-' + v, 'data-v': v, title: VAR_NAMES[v], 'aria-label': VAR_NAMES[v], onclick: () => { app.setCompare(false); app.setVariant(v); } },
      h('span', { class: 'dot' }), h('span', {}, v === '0' ? SHORT[v] : v,
        v === '0' ? null : h('span', { class: 'qualifier', text: SHORT[v].slice(1) })));
    segBtns[v] = b;
    seg.append(b);
  }
  const cmpButtons = PAIRS.map(pair => h('button', {
    class: 'btn cmp', 'data-pair': pair,
    onclick: () => {
      const on = !app.compare.active || app.compare.pair !== pair;
      if (on && narrow()) setCollapsed(true);
      app.setCompare(on, undefined, pair);
    },
  }, h('span', { class: 'cmp-ico pair-' + pair }), pair.split('').join('/')));
  const cmpBar = h('div', { class: 'cmp-bar', role: 'group', 'aria-label': 'Porovnání vedle sebe' },
    h('span', { text: 'Porovnat' }), cmpButtons);

  const info = h('section', { class: 'info', 'aria-live': 'polite' });
  const issuesBox = h('div', { class: 'issues', hidden: true });

  const camBtns = {};
  const cams = h('div', { class: 'cams' });
  for (const id of CAM_ORDER) {
    const p = app.presets[id];
    if (!p) continue;
    const b = h('button', {
      class: 'chip' + (p.walk ? ' walk' : ''),
      // na úzké obrazovce panel sbalit, jinak by vybraný pohled zůstal pod ním
      onclick: () => { if (narrow()) setCollapsed(true); app.setCamera(id, { instant: false }); },
    }, p.label);
    camBtns[id] = b;
    cams.append(b);
  }
  const eyeBtns = {};
  const eyeSeg = h('div', { class: 'seg small' });
  for (const [val, label] of [[1.2, 'Dítě 1,2 m'], [1.7, 'Dospělý 1,7 m']]) {
    const b = h('button', { onclick: () => app.setEye(val) }, label);
    eyeBtns[val] = b;
    eyeSeg.append(b);
  }
  const walkBox = h('div', { class: 'walk-opts', hidden: true },
    h('div', { class: 'row' }, h('span', { class: 'lbl-s', text: 'Výška očí' }), eyeSeg),
    h('p', { class: 'hint', text: app.isTouch
      ? 'Tažením prstu se rozhlížíte, tlačítky dole se pohybujete.'
      : 'W A S D nebo šipky – chůze, tažení myší – rozhlížení, Shift – rychleji, Esc – konec.' }));

  // srovnávací tabulka a poznámky (sbalitelné; na mobilu ve výchozím stavu sbalené)
  const statsBody = h('div', { class: 'det-body' });
  const statsSum = h('summary', {}, h('span', { text: 'Srovnání variant v číslech' }));
  const statsBox = h('details', { class: 'det stats-box', open: !narrow() }, statsSum, statsBody);
  const notesBody = h('div', { class: 'det-body' });
  const notesSum = h('summary', {}, h('span', { class: 'notes-title', text: 'Poznámky' }));
  const notesBox = h('details', { class: 'det notes-box' }, notesSum, notesBody);

  const layerInputs = {};
  const layers = h('div', { class: 'toggles' });
  const zoneLegend = h('div', { class: 'zone-legend', hidden: true });
  for (const [k, label] of Object.entries(LAYER_NAMES)) {
    const inp = h('input', { type: 'checkbox', onchange: (e) => app.setLayer(k, e.target.checked) });
    layerInputs[k] = inp;
    layers.append(h('label', { class: 'toggle' }, inp, h('span', { class: 'sw' }), h('span', { text: label })));
    if (k === 'zones') layers.append(zoneLegend);
  }

  const qBtns = {};
  const qSeg = h('div', { class: 'seg small', role: 'group', 'aria-label': 'Kvalita zobrazení' });
  for (const [q, label] of [['high', 'Vysoká'], ['low', 'Nízká']]) {
    const b = h('button', { onclick: () => app.setQuality(q, { user: true }) }, label);
    qBtns[q] = b;
    qSeg.append(b);
  }
  const qHint = h('p', { class: 'hint q-hint' });

  const openAbout = () => {
    if (!about) return;
    if (typeof about.showModal === 'function') { if (!about.open) about.showModal(); } else about.setAttribute('open', '');
  };
  const aboutBtn = h('button', { class: 'link-btn about-btn', onclick: openAbout }, 'O vizualizaci, zdroje a přesnost');

  const body = h('div', { class: 'panel-body' },
    seg, cmpBar, issuesBox, info,
    h('section', { class: 'block' }, h('h3', { text: 'Pohled' }), cams, walkBox,
      h('p', { class: 'hint focus-tip', text: app.isTouch
        ? 'Dvojím klepnutím přiblížíte vybrané místo.'
        : 'Dvojklikem přiblížíte vybrané místo a nastavíte střed otáčení.' })),
    statsBox, notesBox,
    h('section', { class: 'block' }, h('h3', { text: 'Zobrazit' }), layers),
    h('section', { class: 'block' }, h('div', { class: 'row' }, h('h3', { text: 'Kvalita zobrazení' }), qSeg), qHint),
    h('p', { class: 'help', text: app.isTouch
      ? 'Jedním prstem otáčíte nebo posouváte podle zvoleného nástroje. Dvěma prsty posouváte a přibližujete.'
      : 'Tažením otáčíte nebo posouváte podle zvoleného nástroje. Pravé tlačítko použije druhý nástroj. Kolečkem přiblížíte místo pod ukazatelem.' }),
    aboutBtn);
  panel.append(head, body);
  // Panel se posouvá jen tělem (.panel-body). Fokus prvku uvnitř (ťuknutí na přepínač, klávesa Tab) by v prohlížeči
  // bez overflow: clip posunul celý panel (overflow: hidden jde posunout skriptem) a hlavička by zmizela: vrátit.
  panel.addEventListener('scroll', () => { if (panel.scrollTop || panel.scrollLeft) { panel.scrollTop = 0; panel.scrollLeft = 0; } });
  if (app.isTouch || narrow()) panel.classList.add('collapsed');
  // změna velikosti panelu (rozbalené sekce, sbalení) mění volnou část obrazu a oblast bez popisků
  if (window.ResizeObserver) new ResizeObserver(() => app.onPanelLayout && app.onPanelLayout()).observe(panel);
  const setCollapsed = (on) => {
    panel.classList.toggle('collapsed', on);
    collapseBtn.setAttribute('aria-label', on ? 'Rozbalit panel' : 'Sbalit panel');
    collapseBtn.title = on ? 'Rozbalit panel' : 'Sbalit panel';
    app.onPanelLayout && app.onPanelLayout();
    app.layoutCompare && app.layoutCompare();
  };
  setCollapsed(panel.classList.contains('collapsed'));
  collapseBtn.addEventListener('click', () => setCollapsed(!panel.classList.contains('collapsed')));
  head.addEventListener('click', (e) => { if (panel.classList.contains('collapsed') && e.target !== collapseBtn && !collapseBtn.contains(e.target)) setCollapsed(false); });

  // ---- O vizualizaci ----
  if (about) {
    about.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => about.close()));
    // klik mimo obsah okna zavře
    about.addEventListener('click', (e) => { if (e.target === about) about.close(); });
  }
  document.querySelectorAll('[data-open-about]').forEach((b) => b.addEventListener('click', openAbout));
  if (location.hash === '#o-vizualizaci') setTimeout(openAbout, 0);

  // ---- oznámení ----
  const toastEl = h('div', { class: 'toast', role: 'status', hidden: true });
  root.append(toastEl);
  let toastTimer = 0;
  let toastKind = null;   // kdo oznámení ukázal (např. 'walk'), aby ho šlo skrýt i dřív
  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.hidden = true;
    toastKind = null;
  }
  function toast(msg, ms = 7000, kind = null) {
    if (!show) return;
    toastEl.textContent = typo(msg);
    toastEl.hidden = false;
    toastKind = kind;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms);
  }
  toastEl.addEventListener('click', hideToast);

  // ---- obsah informací ----
  const dot = (v) => h('span', { class: 'dot d-' + v, 'aria-hidden': 'true' });

  function tableAll(cur) {
    const m = Object.fromEntries(STATES.map(v => [v, metaOf(app, v)]));
    const keys = statKeys(...STATES.map(v => m[v].stats));
    if (!keys.length) return [h('p', { class: 'hint', text: 'Čísla variant zatím nejsou k dispozici.' })];
    const legend = h('div', { class: 'legend' }, STATES.map(v => h('span', {}, dot(v), SHORT[v])));
    const tbl = h('table', { class: 'cmp-all', 'aria-label': 'Srovnání současného stavu a variant A, B a C' });
    for (const k of keys) {
      const tb = h('tbody', {}, h('tr', { class: 'key' }, h('th', { colspan: '2', scope: 'colgroup', text: k })));
      for (const v of STATES) {
        const val = statVal(m[v], k);
        tb.append(h('tr', { class: 'r v-' + v + (v === cur ? ' cur' : '') + (isEmptyVal(val) ? ' empty' : '') },
          h('th', { scope: 'row', class: 'who' }, dot(v), v === '0' ? 'Dnes' : v),
          h('td', { text: val })));
      }
      tbl.append(tb);
    }
    return [legend, tbl];
  }

  // Vybraná dvojice se stejným pořadím jako obě poloviny scény.
  function table2([left, right]) {
    const m0 = metaOf(app, '0'), a = metaOf(app, left), b = metaOf(app, right);
    const keys = statKeys(m0.stats, a.stats, b.stats);
    if (!keys.length) return h('p', { class: 'hint', text: 'Čísla variant zatím nejsou k dispozici.' });
    const tbl = h('table', { class: 'cmp2' },
      h('thead', {}, h('tr', {}, h('th', { class: 'ca', scope: 'col' }, dot(left), SHORT[left]), h('th', { class: 'cb', scope: 'col' }, dot(right), SHORT[right]))));
    for (const k of keys) {
      const tb = h('tbody', {}, h('tr', { class: 'key' }, h('th', { colspan: '2', scope: 'colgroup', text: k })));
      tb.append(h('tr', { class: 'vals' }, h('td', { class: 'ca', text: statVal(a, k) }), h('td', { class: 'cb', text: statVal(b, k) })));
      const now = statVal(m0, k);
      if (!isEmptyVal(now)) tb.append(h('tr', { class: 'now' }, h('td', { colspan: '2' }, h('span', { class: 'now-l', text: 'Dnes: ' }), now)));
      tbl.append(tb);
    }
    return tbl;
  }

  function renderInfo() {
    info.textContent = '';
    statsBody.textContent = '';
    notesBody.textContent = '';
    const cmp = app.compare && app.compare.active;
    if (cmp) {
      const pair = app.compare.pair;
      const [left, right] = pair;
      const a = metaOf(app, left), b = metaOf(app, right);
      const name = left + ' a ' + right;
      info.append(h('h2', { class: 'v-cmp', text: 'Porovnání variant ' + name }));
      info.append(h('p', { class: 'hint cmp-hint', text: `Vlevo je varianta ${left}, vpravo ${right}. Dělicí čáru můžete posouvat. Dalším kliknutím na ${left}/${right} porovnání ukončíte.` }));
      info.append(h('div', { class: 'cmp-sum' },
        h('div', { class: 'ca' }, h('strong', { text: a.title }), h('p', { text: a.summary })),
        h('div', { class: 'cb' }, h('strong', { text: b.title }), h('p', { text: b.summary }))));
      statsSum.firstChild.textContent = 'Srovnání ' + name + ' v číslech';
      statsBody.append(table2(pair));
      notesSum.firstChild.textContent = `Poznámky k variantám ${name} (${a.notes.length + b.notes.length})`;
      const column = (v, m, cls) => h('div', { class: cls }, h('strong', { text: SHORT[v] }),
        m.notes.length ? h('ul', { class: 'notes' }, m.notes.map(n => h('li', { text: n }))) : h('p', { class: 'hint', text: 'Bez poznámek.' }));
      notesBody.append(h('div', { class: 'cmp-notes' }, column(left, a, 'ca'), column(right, b, 'cb')));
      notesBox.hidden = !(a.notes.length || b.notes.length);
      return;
    }
    const v = app.variant;
    const m = metaOf(app, v);
    info.append(h('h2', { class: 'v-' + v, text: m.title }));
    if (m.summary) info.append(h('p', { class: 'summary', text: m.summary }));
    statsSum.firstChild.textContent = 'Srovnání variant v číslech';
    statsBody.append(...tableAll(v));
    notesSum.firstChild.textContent = (v === '0' ? 'Poznámky k modelu současného stavu' : 'Poznámky k variantě ' + v) + ` (${m.notes.length})`;
    if (m.notes.length) notesBody.append(h('ul', { class: 'notes' }, m.notes.map((n) => h('li', { text: n }))));
    notesBox.hidden = !m.notes.length;
  }

  function refresh() {
    const cmp = app.compare && app.compare.active;
    for (const [v, b] of Object.entries(segBtns)) {
      const on = !cmp && app.variant === v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const b of cmpButtons) {
      const pair = b.dataset.pair;
      const on = cmp && app.compare.pair === pair;
      b.classList.toggle('on', !!on);
      b.setAttribute('aria-pressed', String(!!on));
      b.title = on ? 'Ukončit porovnání' : `Porovnat varianty ${pair[0]} a ${pair[1]} vedle sebe`;
      b.setAttribute('aria-label', b.title);
    }
    panel.dataset.pair = cmp ? app.compare.pair : '';
    root.classList.toggle('comparing', !!cmp);
    for (const [k, inp] of Object.entries(layerInputs)) inp.checked = !!app.layers[k];
    for (const [q, b] of Object.entries(qBtns)) {
      b.classList.toggle('on', app.quality === q);
      b.setAttribute('aria-pressed', app.quality === q ? 'true' : 'false');
    }
    const src = app.qualitySource;
    qHint.textContent = src === 'user' ? 'Vaše volba, zapamatovaná v tomto prohlížeči.'
      : src === 'session' ? 'Vaše volba platí do zavření stránky (na dotykovém zařízení se vysoká kvalita neukládá).'
      : src === 'url' ? 'Nastaveno odkazem (parametr q).'
        : (app.autoQuality && app.autoQuality.switched) ? 'Přepnuto automaticky na nízkou kvůli plynulosti.'
          : 'Zvoleno automaticky podle zařízení.';
    for (const [id, b] of Object.entries(camBtns)) b.classList.toggle('on', app.camId === id);
    const eye = app.walk ? app.walk.eye : 1.7;
    for (const [val, b] of Object.entries(eyeBtns)) b.classList.toggle('on', Math.abs(eye - val) < 0.01);
    if (app.issues && app.issues.length) {
      issuesBox.hidden = false;
      issuesBox.textContent = app.issues.join(' ');
    }
    document.body.dataset.variant = cmp ? 'cmp' : app.variant;
    renderInfo();
    renderZoneLegend(cmp);
    app.onPanelLayout && app.onPanelLayout();
    app.layoutCompare && app.layoutCompare();
  }

  // barva plochy tak, jak ji postavil builder (legenda pak sedí, i když se styl v builderu změní)
  const zoneColors = new Map();
  function builtColor(id) {
    if (!id || !app.featureRoot) return null;
    if (zoneColors.has(id)) return zoneColors.get(id);
    let c = null;
    app.featureRoot.traverse((o) => {
      if (c || !o.userData || o.userData.id !== id) return;
      o.traverse((q) => { if (!c && q.isMesh && q.material && q.material.color) c = '#' + q.material.color.getHexString(); });
    });
    zoneColors.set(id, c);
    return c;
  }

  // Legenda překryvných ploch (barvy z postavených objektů, náhradně podle js/builders/surface.js)
  function renderZoneLegend(cmp) {
    zoneLegend.textContent = '';
    zoneLegend.hidden = !app.layers.zones;
    if (!app.layers.zones) return;
    const states = cmp ? app.compare.pair : [app.variant];
    const types = new Map();
    for (const v of states) {
      for (const f of zonesOf(app, v)) {
        const st = ZONE_LEGEND[f.type] || { text: 'jiná vyznačená plocha', order: 9 };
        const text = (f.type === 'utility' && UTILITY_TEXT[f.utility]) || st.text;
        const color = builtColor(f.id) || st.color || f.color || '#7fd0ff';
        const key = text + color;
        if (!types.has(key)) types.set(key, { color, text, order: st.order, type: f.type });
      }
    }
    const list = [...types.values()].sort((a, b) => (a.order || 9) - (b.order || 9));
    for (const t of list) {
      zoneLegend.append(h('div', { class: 'zl-row' }, h('span', { class: 'zl-sw', style: `background:${t.color}` }), h('span', { text: t.text })));
    }
    if (!list.some((t) => t.type === 'sight' || t.type === 'swept')) {
      zoneLegend.append(h('p', { class: 'hint', text: states.includes('0')
        ? 'Současný stav má jen plynovodní přípojku; rozhledy a vlečné křivky jsou ve variantách A, B a C.'
        : 'Tato varianta rozhledová pole nemá.' }));
    }
  }

  // ---- režim chůze ----
  const walkHint = document.getElementById('walk-hint');
  let walkToastShown = false;
  function onWalk(on) {
    walkBox.hidden = !on;
    // klávesová nápověda na dotykovém zařízení nepatří (tam je oznámení a tlačítka chůze)
    walkHint.hidden = !on || !show || !!app.isTouch;
    document.body.classList.toggle('walking', on);
    // na telefonu zůstane jen sbalený panel s přepínačem variant, aby byla vidět scéna
    if (on && narrow()) setCollapsed(true);
    if (on && app.isTouch && !walkToastShown) {
      walkToastShown = true;
      toast('Tažením prstu se rozhlížíte, ▲ ▼ jdete (podržením zrychlíte), ✕ ukončí procházku.', 6000, 'walk');
    }
    // nápověda k chůzi po odchodu z procházky nepatří (jiná oznámení nechat doběhnout)
    if (!on && toastKind === 'walk') hideToast();
    refresh();
  }

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.defaultPrevented || (about && about.open)) return;
    if (e.key === 'Escape') {
      if (app.walk && app.walk.active) app.setCamera('ptaci', { instant: false });
      else if (app.compare && app.compare.active) app.setCompare(false);
    }
  });

  const pctEl = loading.querySelector('.pct');
  return {
    refresh,
    onWalk,
    toast,
    // skrýt oznámení daného druhu (např. 'ctx'), jiná nechat doběhnout
    hideToast: (kind) => { if (!kind || toastKind === kind) hideToast(); },
    setCollapsed,
    openAbout,
    onQuality: () => refresh(),
    progress(f, text) {
      const p = Math.round(Math.max(0, Math.min(1, f)) * 100);
      bar.style.width = p + '%';
      bar.parentElement.setAttribute('aria-valuenow', String(p));
      if (pctEl) pctEl.textContent = p + ' %';
      if (text) status.textContent = text;
    },
    hideLoading() {
      loading.classList.add('done');
      setTimeout(() => { loading.hidden = true; }, 700);
    },
    fatal(msg) {
      status.textContent = msg;
      loading.classList.add('error');
    },
  };
}

// ---------- popisky ----------
// Promítá CSS2DObject ze scény do HTML vrstvy. Na rozdělené obrazovce bere viditelnost podle
// varianty na dané straně. Popisky dál než userData.maxDist (výchozí 450 m) se skrývají.
// Zákryt: paprsek od kamery k popisku proti zjednodušeným hmotám budov (nejvýš ~4× za sekundu);
// zakrytý popisek varianty se ztlumí, ostatní zakryté se skryjí. V ptačích pohledech se omezí počet
// popisků současného stavu, přednost mají popisky aktivní varianty.
const KEY_SITE = /ZŠ Krásný Les|Sportovní hřiště|Dětské hřiště|Frýdlant|Řasnice/;
// parcely, kterých se návrhy týkají (tabulka „Dotčené pozemky“): jejich čísla neustupují ostatním
const KEY_PARCELS = new Set(['st. 285', '235/2', '235/3', '2180/1', '237/2', '2189/5', '2479']);
// popisky variant, o kterých se mezi návrhy rozhoduje (přechod, K+R, zásobování, vjezd): mají přednost před
// ostatními popisky varianty, aby je na telefonu nevytlačily drobnosti; vedlejší (vánoční strom, přesazená zeleň) ustoupí
const KEY_VARIANT = /přechod|lípa|K\+R|zásobování|vjezd|výjezd/i;
const MINOR_VARIANT = /vánoční|přesazen|rododendron/i;
const PARK_PRIO = -0.5;          // popisek parkoviště varianty (v porovnání smí přes dělicí čáru, zalomí se)
const OCC_INTERVAL = 240;        // ms mezi přepočty zákrytu při pohybu kamery
const BIRD_H = 24;               // kamera výš než 24 m nad terénem = ptačí pohled
// porovnání: popisek parkoviště varianty s kotvou nejvýš 24 px za dělicí čárou (plocha přesahuje přes čáru)
// patří ještě do své poloviny
const SPLIT_TOL = 24;
const WRAP_MIN = 96;             // užší zalomený popisek už není čitelný, skryje se

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}
function distToRing(x, y, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0], ay = ring[j][1], bx = ring[i][0], by = ring[i][1];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / ((dx * dx + dy * dy) || 1e-12)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

// Hmota budovy pro zákryt: stěny do výšky okapu, střecha jako komolý jehlan do výšky hřebene.
function occluderMesh(f, getH, mat) {
  let ring = f.footprint.map((p) => [p[0], p[1]]);
  if (ring.length > 3) {
    const a = ring[0], b = ring[ring.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) ring = ring.slice(0, -1);
  }
  if (ring.length < 3) return null;
  let cx = 0, cy = 0;
  for (const p of ring) { cx += p[0]; cy += p[1]; }
  cx /= ring.length; cy /= ring.length;
  let g0 = Number.isFinite(f.ground) ? f.ground : Infinity;
  if (!Number.isFinite(f.ground)) for (const p of [...ring, [cx, cy]]) g0 = Math.min(g0, getH(p[0], p[1]));
  if (!Number.isFinite(g0)) return null;
  const eave = Number.isFinite(f.eave) ? f.eave : 3;
  const ridge = Math.max(Number.isFinite(f.ridge) ? f.ridge : eave, eave);
  const k = ridge > eave + 0.3 ? 0.3 : 1;
  const n = ring.length;
  const pos = [];
  const V = (x, y, z) => pos.push(x, z, -y);
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const ia = [cx + (a[0] - cx) * k, cy + (a[1] - cy) * k], ib = [cx + (b[0] - cx) * k, cy + (b[1] - cy) * k];
    const z0 = g0 - 0.4, z1 = g0 + eave, z2 = g0 + ridge;
    // stěna
    V(a[0], a[1], z0); V(b[0], b[1], z0); V(b[0], b[1], z1);
    V(a[0], a[1], z0); V(b[0], b[1], z1); V(a[0], a[1], z1);
    // střecha
    V(a[0], a[1], z1); V(b[0], b[1], z1); V(ib[0], ib[1], z2);
    V(a[0], a[1], z1); V(ib[0], ib[1], z2); V(ia[0], ia[1], z2);
    // vrchol
    V(cx, cy, z2); V(ia[0], ia[1], z2); V(ib[0], ib[1], z2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  const m = new THREE.Mesh(g, mat);
  m.matrixAutoUpdate = false;
  m.updateMatrixWorld(true);
  return { mesh: m, ring, id: f.id, top: g0 + ridge };
}

export class LabelLayer {
  constructor(container) {
    this.el = container;
    this.items = [];
    this.w = 1; this.h = 1;
    this._v = new THREE.Vector3();
    this._c = new THREE.Vector3();
    this.occ = [];
    this.occFilter = null;
    this.ray = new THREE.Raycaster();
    this._hits = [];
    this._dir = new THREE.Vector3();
    this._occT = -1e9;
    this._occPos = new THREE.Vector3(1e9, 1e9, 1e9);
    this._occQuat = new THREE.Quaternion();
    this._q = new THREE.Quaternion();
    this.stats = { occluded: 0, shown: 0, checks: 0 };
  }
  setSize(w, h) { this.w = w; this.h = h; }
  setOccluders(features, getH, filter) {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.occ = [];
    for (const f of features || []) {
      if (!f || !Array.isArray(f.footprint) || f.footprint.length < 3) continue;
      const o = occluderMesh(f, getH, mat);
      if (o) this.occ.push(o);
    }
    this.occFilter = filter || null;
    for (const o of this.items) { delete o.userData._occ; delete o.userData._occIgnore; }
    this._occT = -1e9;
  }
  refresh(scene) {
    const items = [];
    scene.traverse((o) => { if (o.isCSS2DObject) items.push(o); });
    for (const o of this.items) if (!items.includes(o)) o.element.style.display = 'none';
    this.items = items;
    for (const o of items) {
      if (!o.element.className) o.element.className = 'lbl';
      if (o.element.parentNode !== this.el) this.el.appendChild(o.element);
      const pv = this._variantOf(o);
      if (pv) o.element.classList.add('lv', 'lv-' + pv);
    }
    this._occT = -1e9;
  }
  // varianta, do které popisek patří (podle skupiny variant-A / variant-B / variant-C), jinak null
  _variantOf(o) {
    if (o.userData._var !== undefined) return o.userData._var;
    let v = null;
    for (let q = o.parent; q; q = q.parent) if (q.name && q.name.startsWith('variant-')) { v = q.name.slice(8); break; }
    o.userData._var = v;
    return v;
  }
  // −0,5 = parkoviště varianty, −0,3 = klíčové prvky varianty (KEY_VARIANT), 0 = ostatní popisky varianty,
  // 0,3 = vedlejší popisky varianty (MINOR_VARIANT), 0,8 = související stavba varianty (mimo rozsah,
  // nesmí vytlačit hlavní prvky návrhu), 1 = hlavní popisek současného stavu, 1,5 = ostatní,
  // 1,6 = čísla dotčených parcel, 2 = ostatní čísla parcel
  _prio(o) {
    if (o.userData._prio !== undefined) return o.userData._prio;
    let p = 1.5;
    if (/\bparcel\b/.test(o.element.className)) p = KEY_PARCELS.has((o.element.textContent || '').trim()) ? 1.6 : 2;
    else if (this._variantOf(o)) {
      const t = o.element.textContent || '';
      if (this._related(o)) p = 0.8;
      else p = /^Parkoviště/.test(t) ? PARK_PRIO : KEY_VARIANT.test(t) ? -0.3 : MINOR_VARIANT.test(t) ? 0.3 : 0;
    } else if (KEY_SITE.test(o.element.textContent || '')) p = 1;
    o.userData._prio = p;
    return p;
  }
  // popisek patří prvku se status: "related" (související stavba)
  _related(o) {
    for (let q = o; q; q = q.parent) {
      if (q.userData && q.userData.status === 'related') return true;
      if (q.name && q.name.startsWith('variant-')) break;
    }
    return false;
  }
  // je popisek (světový bod wp) z kamery cam zakrytý budovou?
  _occluded(o, wp, cam) {
    if (!this.occ.length) return false;
    const d = wp.distanceTo(cam);
    if (d < 2) return false;
    let ign = o.userData._occIgnore;
    if (!ign) {
      // budova, ke které popisek patří (bod uvnitř půdorysu nebo do 1,5 m od něj), ho nezakrývá
      ign = new Set();
      const x = wp.x, y = -wp.z;
      this.occ.forEach((oc, i) => {
        const bb = oc.mesh.geometry.boundingBox;
        if (x < bb.min.x - 2 || x > bb.max.x + 2 || -y < bb.min.z - 2 || -y > bb.max.z + 2) return;
        if (inRing(x, y, oc.ring) || distToRing(x, y, oc.ring) < 1.5) ign.add(i);
      });
      o.userData._occIgnore = ign;
    }
    this._dir.subVectors(wp, cam).divideScalar(d);
    this.ray.set(cam, this._dir);
    this.ray.near = 0.3;
    this.ray.far = d - 0.6;
    const cx = cam.x, cy = -cam.z;
    for (let i = 0; i < this.occ.length; i++) {
      if (ign.has(i)) continue;
      const oc = this.occ[i];
      if (this.occFilter && !this.occFilter(oc.id)) continue;
      if (!this.ray.ray.intersectsSphere(oc.mesh.geometry.boundingSphere)) continue;
      // kamera uvnitř budovy (chodec u zdi apod.): tuto budovu vynechat
      if (cam.y < oc.top && inRing(cx, cy, oc.ring)) continue;
      this._hits.length = 0;
      oc.mesh.raycast(this.ray, this._hits);
      for (const hit of this._hits) if (hit.distance > this.ray.near && hit.distance < this.ray.far) return true;
    }
    return false;
  }
  update(scene, camera, cmp, opts = {}) {
    const { w, h } = this;
    camera.getWorldPosition(this._c);
    camera.getWorldQuaternion(this._q);
    const now = performance.now();
    const moved = this._c.distanceTo(this._occPos) > 0.03 || Math.abs(this._q.dot(this._occQuat)) < 0.99999;
    const jumped = this._c.distanceTo(this._occPos) > 4;
    const doOcc = this.occ.length && (jumped || (moved && now - this._occT > OCC_INTERVAL));
    if (doOcc) { this._occT = now; this._occPos.copy(this._c); this._occQuat.copy(this._q); }
    const bird = (opts.height || 0) > BIRD_H;
    const variant = opts.variant || '0';
    const cand = [];
    let checks = 0;
    for (const o of this.items) {
      const el = o.element;
      let show;
      o.getWorldPosition(this._v);
      const wp = this._v.clone();
      const dist = this._v.distanceTo(this._c);
      const maxD = (o.userData && o.userData.maxDist) || 450;
      this._v.project(camera);
      const inFront = this._v.z > -1 && this._v.z < 1;
      const x = (this._v.x * 0.5 + 0.5) * w, y = (-this._v.y * 0.5 + 0.5) * h;
      let side = null;
      if (!inFront || dist > maxD || x < -200 || x > w + 200 || y < -100 || y > h + 100) show = false;
      else if (cmp) {
        side = x < cmp.splitX ? cmp.pair[0] : cmp.pair[1];
        show = cmp.visible(o, side);
        if (!show && Math.abs(x - cmp.splitX) <= SPLIT_TOL) {
          const own = this._variantOf(o);
          if (own && cmp.pair.includes(own) && own !== side && this._prio(o) <= PARK_PRIO && cmp.visible(o, own)) { side = own; show = true; }
        }
      } else {
        show = true;
        let p = o;
        while (p) { if (!p.visible) { show = false; break; } p = p.parent; }
      }
      if (!show) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      if (this.occ.length && (doOcc || o.userData._occ === undefined)) {
        o.userData._occ = this._occluded(o, wp, this._c);
        checks++;
      }
      const prio = this._prio(o);
      // V dálkovém pohledu na telefonu ponecháme místo i samotnému modelu.
      if (bird && Math.min(w, h) <= 500 && o.userData.labelLayer === 'detail') {
        el.style.display = 'none';
        continue;
      }
      // popisek současného stavu těsně u kamery (např. hřiště, na kterém kamera stojí) by se promítl na cizí objekt
      if (prio > 0.5 && dist < 7) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      const occ = !!o.userData._occ;
      // zakryté popisky současného stavu a parcel se skryjí, zakryté popisky variant se ztlumí
      if (occ && prio > 0.5) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      cand.push({ o, el, x, y, dist, maxD, wp, prio: prio + (occ ? 3 : 0), occ, side });
    }
    // Popisky se nesmí překrývat: přednost mají popisky varianty, pak bližší. Stejný text
    // v blízkosti (prvek s popiskem + samostatný popisek) se ukáže jen jednou.
    cand.sort((a, b) => (a.prio - b.prio) || (a.dist - b.dist));
    const placed = [];
    const shownText = [];
    // ptačí pohled: méně popisků současného stavu (při zobrazené variantě jen hlavní)
    const caps = bird ? { 1: 5, 1.5: (variant === '0' && !cmp) ? 5 : 0 } : null;
    const used = { 1: 0, 1.5: 0 };
    const pad = bird ? 7 : 3;
    let z = 1000, nOcc = 0, nShown = 0;
    for (const c of cand) {
      const { o, el, x, y, dist, maxD } = c;
      const basePrio = c.prio - (c.occ ? 3 : 0);
      if (caps && caps[basePrio] !== undefined && used[basePrio] >= caps[basePrio]) { el.style.display = 'none'; continue; }
      const text = el.textContent;
      if (shownText.some((t) => t.text === text && t.wp.distanceTo(c.wp) < 40)) { el.style.display = 'none'; continue; }
      if (el.style.display === 'none') el.style.display = '';
      if (!o.userData._lw) { o.userData._lw = el.offsetWidth || 80; o.userData._lh = el.offsetHeight || 20; }
      let ew = o.userData._lw, eh = o.userData._lh;
      // porovnání na úzké obrazovce: popisek parkoviště varianty širší než jeho polovina se zalomí (šířka
      // po 8 px, ať se při tažení čáry neměří každý snímek); _lw/_lh zůstávají rozměry na jeden řádek
      let wrapW = 0;
      if (c.side && basePrio <= PARK_PRIO) {
        const half = c.side === cmp.pair[0] ? cmp.splitX : w - cmp.splitX;
        if (ew + 2 * pad > half - 8) wrapW = Math.floor((half - 8 - 2 * pad) / 8) * 8;
        if (wrapW && wrapW < WRAP_MIN) { el.style.display = 'none'; continue; }
      }
      if (wrapW !== (o.userData._wrapW || 0)) {
        el.classList.toggle('wrap', wrapW > 0);
        el.style.maxWidth = wrapW ? wrapW + 'px' : '';
        if (wrapW) {
          o.userData._ww = el.offsetWidth;
          o.userData._wh = el.offsetHeight;
          // slovo delší než povolená šířka by přetékalo z rámečku
          o.userData._wover = el.scrollWidth > el.clientWidth + 1;
        }
        o.userData._wrapW = wrapW;
      }
      if (wrapW) {
        if (o.userData._wover) { el.style.display = 'none'; continue; }
        ew = o.userData._ww; eh = o.userData._wh;
      }
      const cx = o.center ? o.center.x : 0.5, cy = o.center ? o.center.y : 0.5;
      const r = { l: x - cx * ew - pad, t: y - cy * eh - pad / 2, r: x - cx * ew + ew + pad, b: y - cy * eh + eh + pad / 2 };
      let dx = 0, dy = 0;
      // porovnání: popisek nesmí přesahovat přes dělicí čáru do druhé varianty; posune se na svou stranu.
      // Ostatní popisky o víc než 40 px ne (to by už ukazovaly jinam, a u čáry by jich bylo moc); popisek
      // parkoviště, o které v porovnání jde, se posune celý do své poloviny (kotva zůstane pod ním
      // nebo těsně u čáry).
      if (c.side) {
        const sx = cmp.splitX;
        if (c.side === cmp.pair[0] && r.r > sx - 4) dx = sx - 4 - r.r;
        else if (c.side === cmp.pair[1] && r.l < sx + 4) dx = sx + 4 - r.l;
        if (Math.abs(dx) > 40 && basePrio > PARK_PRIO) { el.style.display = 'none'; continue; }
      }
      // useknutý okrajem obrazovky: nečitelný. Popisky varianty (hlavní obsah) se při kotvě na obrazovce
      // přisunou dovnitř, ostatní se skryjí.
      const out = r.l + dx < 0 || r.t < 0 || r.r + dx > w || r.b > h;
      if (out) {
        if (basePrio > 0.5 || x < 0 || x > w || y < 0 || y > h || r.r - r.l > w || r.b - r.t > h) { el.style.display = 'none'; continue; }
        if (r.l + dx < 0) dx = -r.l; else if (r.r + dx > w) dx = w - r.r;
        if (r.t < 0) dy = -r.t; else if (r.b > h) dy = h - r.b;
        if (c.side && (c.side === cmp.pair[0] ? r.r + dx > cmp.splitX : r.l + dx < cmp.splitX)) { el.style.display = 'none'; continue; }
      }
      r.l += dx; r.r += dx; r.t += dy; r.b += dy;
      // pod panelem (desktop vlevo, mobil dole) by popisek nebyl vidět; překryv s už umístěným popiskem:
      // popisek zkusí o řádek výš nebo níž (kromě čísel ostatních parcel, těch je moc), jinak se skryje
      const bl = opts.block;
      const hit = (q) => q.l < r.r && r.l < q.r && q.t < r.b && r.t < q.b;
      const free = () => r.t >= 0 && r.b <= h && !(bl && hit(bl)) && !(opts.tools && hit(opts.tools)) && !placed.some(hit);
      let ok = free();
      if (!ok && basePrio < 2 && !c.occ) {
        const step = eh + pad;
        for (const s of [-step, step]) {
          r.t += s; r.b += s;
          if (free()) { dy += s; ok = true; break; }
          r.t -= s; r.b -= s;
        }
      }
      if (!ok) { el.style.display = 'none'; continue; }
      placed.push(r);
      shownText.push({ text, wp: c.wp });
      if (used[basePrio] !== undefined) used[basePrio]++;
      el.style.transform = `translate(${(-cx * 100).toFixed(0)}%, ${(-cy * 100).toFixed(0)}%) translate(${(x + dx).toFixed(1)}px, ${(y + dy).toFixed(1)}px)`;
      const fade = dist > maxD * 0.75 ? Math.max(0, (maxD - dist) / (maxD * 0.25)) : 1;
      el.style.opacity = c.occ ? String(0.42 * fade) : (fade < 1 ? String(fade) : '');
      el.classList.toggle('occ', c.occ);
      el.style.zIndex = String(c.occ ? z - 500 : z);
      z--;
      nShown++;
      if (c.occ) nOcc++;
    }
    this.stats = { occluded: nOcc, shown: nShown, checks, bird };
  }
}
