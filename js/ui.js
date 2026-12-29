// Uživatelské rozhraní: panel variant, srovnávací tabulka, kamery, vrstvy, kvalita, načítání,
// okno „O vizualizaci“.
import { STATES, SHORT } from './variants.js';
import { createPhotos } from './fotky.js';

const VAR_NAMES = { '0': 'Současný stav', A: 'Varianta A – studie (12/2026)', B: 'Varianta B – u školy', C: 'Varianta C – za lípou' };
// druhý řádek velkého tlačítka varianty
const VAR_SUB = { '0': 'bez změn', A: 'studie', B: 'u školy', C: 'za lípou' };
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
  const preview = app.quality === 'lite';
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
      h('div', { class: 'subtitle', text: preview ? 'Rychlý náhled návrhů k diskusi' : '3D vizualizace návrhů k diskusi' })),
    collapseBtn);

  // velká tlačítka variant: písmeno (Dnes) a pod ním krátký popis
  const segBtns = {};
  const seg = h('div', { class: 'seg variants', role: 'tablist', 'aria-label': 'Varianta' });
  for (const v of STATES) {
    const b = h('button', { role: 'tab', class: 'v-' + v, 'data-v': v, title: VAR_NAMES[v], 'aria-label': VAR_NAMES[v], onclick: () => app.setVariant(v) },
      h('span', { class: 'v-main' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), v === '0' ? SHORT[v] : v),
      h('span', { class: 'v-sub', text: VAR_SUB[v] }));
    segBtns[v] = b;
    seg.append(b);
  }

  const info = h('section', { class: 'info', 'aria-live': 'polite' });
  const issuesBox = h('div', { class: 'issues', hidden: true });
  const photos = createPhotos(h);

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

  const quickView = h('button', { class: 'chip quick-view', onclick: () => {
    const url = new URL(location.href);
    url.searchParams.set('q', 'lite');
    location.href = url.href;
  } }, 'Rychlý náhled pro pomalejší zařízení');
  const body = h('div', { class: 'panel-body' },
    seg, issuesBox, info, photos.section,
    h('section', { class: 'block views' }, h('h3', { text: 'Pohled' }), cams, walkBox,
      h('p', { class: 'hint focus-tip', text: preview
        ? 'Pohled posunete tažením a přiblížíte kolečkem nebo tlačítkem +. Pro otáčení a další pohledy otevřete 3D.'
        : app.isTouch ? 'Dvojím klepnutím přiblížíte vybrané místo.'
        : 'Dvojklikem přiblížíte vybrané místo a nastavíte střed otáčení.' })),
    !preview && quickView,
    statsBox, notesBox,
    !preview && h('section', { class: 'block' }, h('h3', { text: 'Zobrazit' }), layers),
    !preview && h('section', { class: 'block' }, h('div', { class: 'row' }, h('h3', { text: 'Kvalita zobrazení' }), qSeg), qHint),
    !preview && h('p', { class: 'help', text: app.isTouch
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

  function renderInfo() {
    info.textContent = '';
    statsBody.textContent = '';
    notesBody.textContent = '';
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
    for (const [v, b] of Object.entries(segBtns)) {
      const on = app.variant === v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const [k, inp] of Object.entries(layerInputs)) inp.checked = !!app.layers[k];
    for (const [q, b] of Object.entries(qBtns)) {
      b.classList.toggle('on', app.quality === q);
      b.setAttribute('aria-pressed', app.quality === q ? 'true' : 'false');
    }
    // Na slabém zařízení je náhled po ruce hned pod kamerami.
    if (!preview) {
      const nearCameras = app.quality === 'low';
      if (nearCameras && quickView.nextElementSibling !== statsBox) statsBox.before(quickView);
      if (!nearCameras && qHint.nextElementSibling !== quickView) qHint.after(quickView);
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
    document.body.dataset.variant = app.variant;
    renderInfo();
    photos.refresh(app.variant);
    renderZoneLegend();
    app.onPanelLayout && app.onPanelLayout();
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
  function renderZoneLegend() {
    zoneLegend.textContent = '';
    zoneLegend.hidden = !app.layers.zones;
    if (!app.layers.zones) return;
    const states = [app.variant];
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
    if (e.key === 'Escape' && app.walk && app.walk.active) app.setCamera('ptaci', { instant: false });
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
