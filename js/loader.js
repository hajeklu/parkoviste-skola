// Načtení dat (base, site, varianty podle VARIANTS), sestavení vrstev přes js/builders/index.js
// a přepínání variant bez znovunačtení (předpřipravené skupiny + maska terénu).
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { applyRoofShadeFill } from './materials.js';

import { STATES, VARIANTS } from './variants.js';
const DEFAULT_CLEAR_KINDS = ['tree', 'shrub', 'trees'];

// ---------- geometrie ----------
function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > p[1]) !== (yj > p[1])) && (p[0] < (xj - xi) * (p[1] - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    a += f; cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = poly.length;
    return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

function repPoint(f) {
  if (Array.isArray(f.pos)) return f.pos;
  const poly = f.polygon || f.footprint;
  if (Array.isArray(poly) && poly.length) return centroid(poly);
  if (Array.isArray(f.line) && f.line.length) {
    const a = f.line[0], b = f.line[f.line.length - 1];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  return null;
}

function polygonArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(a) / 2;
}

// ---------- načítání ----------
async function fetchJSON(url, required) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
    return await r.json();
  } catch (e) {
    if (required) throw new Error('Nepodařilo se načíst ' + url + ': ' + e.message);
    console.warn('Chybí nebo je vadný soubor ' + url + ' (' + e.message + ')');
    return null;
  }
}

function makeTextureLoader(renderer) {
  const loader = new THREE.TextureLoader();
  const cache = new Map();
  const aniso = renderer.capabilities.getMaxAnisotropy();
  return (url, opts = {}) => {
    const key = url + '|' + (opts.srgb === false ? 'lin' : 'srgb');
    if (cache.has(key)) return cache.get(key);
    const tex = loader.load(url, undefined, undefined, () => console.warn('Textura se nenačetla: ' + url));
    tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = aniso;
    cache.set(key, tex);
    return tex;
  };
}

// ---------- hranice parcel ----------
const PARCEL_FOCUS = [15, 5];   // okolí vstupu do školy

// nejbližší bod obvodu k bodu q: { p, d, n } (n = jednotková normála úseku)
function nearestOnRing(ring, q) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    if (L2 < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2));
    const p = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!best || d < best.d) { const L = Math.sqrt(L2); best = { p, d, n: [-dy / L, dx / L] }; }
  }
  return best;
}

function buildParcels(base, getH) {
  const group = new THREE.Group();
  group.name = 'parcels';
  group.userData.overlay = 'parcels';
  if (!base || !base.parcels) return group;
  const SCHOOL = new Set(['st. 285', '235/2', '235/3']);
  const segsN = [], segsS = [];
  const LIM = 260;
  const step = 1.5;
  const lift = 0.22;
  for (const p of base.parcels) {
    const ring0 = p.rings && p.rings[0];
    if (!ring0) continue;
    const xs = ring0.map((q) => q[0]), ys = ring0.map((q) => q[1]);
    if (Math.max(...xs) < -LIM || Math.min(...xs) > LIM || Math.max(...ys) < -LIM || Math.min(...ys) > LIM) continue;
    const target = SCHOOL.has(p.label) ? segsS : segsN;
    for (const ring of p.rings) {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i], b = ring[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.ceil(len / step));
        for (let k = 0; k < n; k++) {
          const t0 = k / n, t1 = (k + 1) / n;
          const x0 = a[0] + (b[0] - a[0]) * t0, y0 = a[1] + (b[1] - a[1]) * t0;
          const x1 = a[0] + (b[0] - a[0]) * t1, y1 = a[1] + (b[1] - a[1]) * t1;
          target.push(x0, getH(x0, y0) + lift, -y0, x1, getH(x1, y1) + lift, -y1);
        }
      }
    }
    // číslo parcely (jen v okolí školy, aby nebyl chaos)
    const c = centroid(ring0);
    // dlouhé parcely (silnice 2180/1) mají těžiště daleko: popisek do bodu obvodu nejblíž ke škole,
    // 3 m dovnitř parcely
    let edgePt = null;
    if (p.label && Math.hypot(c[0] - 5, c[1] - 5) >= 95) {
      const near = nearestOnRing(ring0, PARCEL_FOCUS);
      if (near && near.d < 60) {
        for (const sgn of [1, -1]) {
          const q = [near.p[0] + near.n[0] * 3 * sgn, near.p[1] + near.n[1] * 3 * sgn];
          if (pointInPolygon(q, ring0)) { edgePt = q; break; }
        }
      }
    }
    if ((edgePt || Math.hypot(c[0] - 5, c[1] - 5) < 95) && p.label) {
      const area = polygonArea(ring0);
      if (area < 20) continue;
      let pt = edgePt || c;
      if (!edgePt && !pointInPolygon(pt, ring0)) {
        // těžiště mimo (nekonvexní parcela): vezmi střed nejdelší vnitřní úsečky ve směru x
        let best = null;
        const ymid = (Math.min(...ys) + Math.max(...ys)) / 2;
        const xsI = [];
        for (let i = 0; i < ring0.length - 1; i++) {
          const a = ring0[i], b = ring0[i + 1];
          if ((a[1] > ymid) !== (b[1] > ymid)) xsI.push(a[0] + (ymid - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
        }
        xsI.sort((u, v) => u - v);
        for (let i = 0; i + 1 < xsI.length; i += 2) if (!best || xsI[i + 1] - xsI[i] > best[1] - best[0]) best = [xsI[i], xsI[i + 1]];
        if (best) pt = [(best[0] + best[1]) / 2, ymid];
      }
      const el = document.createElement('div');
      el.className = 'lbl parcel' + (SCHOOL.has(p.label) ? ' school' : '');
      el.textContent = p.label;
      const o = new CSS2DObject(el);
      o.position.set(pt[0], getH(pt[0], pt[1]) + 0.6, -pt[1]);
      o.userData.overlay = 'parcels';
      o.userData.maxDist = 220;
      group.add(o);
    }
  }
  const mk = (arr, color, width, opacity, depthTest) => {
    if (!arr.length) return null;
    const g = new LineSegmentsGeometry();
    g.setPositions(arr);
    const m = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthTest, depthWrite: false, worldUnits: false });
    const l = new LineSegments2(g, m);
    l.computeLineDistances && l.computeLineDistances();
    l.renderOrder = depthTest ? 5 : 6;
    l.frustumCulled = false;
    return l;
  };
  for (const [arr, col, w] of [[segsN, 0xfff3c4, 1.6], [segsS, 0xffb02e, 2.6]]) {
    const solid = mk(arr, col, w, 0.95, true);
    const ghost = mk(arr, col, w * 0.8, 0.28, false);
    if (solid) group.add(solid);
    if (ghost) group.add(ghost);
  }
  return group;
}

// ---------- hlavní funkce ----------
export async function loadScene(app, { onProgress: report = () => {}, stub = false, dataDir = 'data/' } = {}) {
  const { renderer, scene, camera, getH } = app;
  const dd = dataDir.endsWith('/') ? dataDir : dataDir + '/';
  // Stavba scény běží synchronně po velkých krocích; po každém kroku krátce pustit prohlížeč,
  // aby se překreslil ukazatel průběhu (na pozadí neběží requestAnimationFrame, proto i časovač).
  const tm = (app.timing = app.timing || {});
  let tPrev = performance.now();
  let stepName = 'data';
  const onProgress = async (f, label) => {
    const now = performance.now();
    tm['build_' + stepName] = Math.round(now - tPrev);
    tPrev = now;
    stepName = label.replace(/[^a-zA-Z0-9áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]+/g, '_').replace(/_+$/, '');
    report(f, label);
    await new Promise((r) => { const t = setTimeout(r, 30); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); });
  };
  await onProgress(0.02, 'Načítám data…');
  const [base, site, ...variants] = await Promise.all([
    fetchJSON(dd + 'base.json', false).then((b) => b || fetchJSON('data/base.json', false)),
    fetchJSON(dd + 'site.json', false),
    ...VARIANTS.map(v => fetchJSON(dd + 'variant' + v + '.json', false)),
  ]);
  const varData = Object.fromEntries(VARIANTS.map((v, i) => [v, variants[i]]));
  app.data = { base, site, ...varData };
  const issues = [];

  await onProgress(0.1, 'Načítám stavitele prvků…');
  let B = null;
  try {
    B = await import(stub ? '../_work/stub-builders.js' : './builders/index.js');
  } catch (e) {
    console.error('Moduly pro stavbu prvků se nepodařilo načíst', e);
    issues.push('Prvky scény se nepodařilo sestavit (chybí js/builders).');
  }

  const ctx = {
    THREE, getH, scene, renderer, camera,
    quality: app.quality,
    sun: app.sky.sunDir.clone(),
    loadTexture: makeTextureLoader(renderer),
    env: scene.environment,
  };
  app.builderCtx = ctx;

  if (B && B.initBuilders) {
    try { await B.initBuilders(ctx); } catch (e) { console.error('initBuilders selhal', e); issues.push('Inicializace materiálů selhala.'); }
  }

  const failed = [];
  async function buildList(list, label) {
    const group = new THREE.Group();
    group.name = label;
    if (!B || !list.length) return group;
    const add = (o) => { if (o) group.add(o); };
    if (B.buildLayer) {
      try {
        add(await B.buildLayer(list, ctx));
        return group;
      } catch (e) {
        console.error(`buildLayer selhal pro „${label}“, zkouším prvky jednotlivě`, e);
      }
    }
    for (const f of list) {
      try {
        const o = B.buildLayer ? await B.buildLayer([f], ctx) : await B.buildFeature(f, ctx);
        add(o);
      } catch (e) {
        failed.push(f.id || f.kind);
        console.error(`Prvek ${f.id || '?'} (${f.kind}) se nepodařilo sestavit`, e);
      }
    }
    return group;
  }

  const root = new THREE.Group();
  root.name = 'features';
  const lifeGroups = [];
  const siteFeatures = (site && Array.isArray(site.features)) ? site.features.filter((f) => f && f.kind !== 'clear') : [];

  // co která varianta skrývá ze současného stavu
  const hiddenIn = new Map();      // id → Set(variant)
  const treesFiltered = Object.fromEntries(VARIANTS.map(v => [v, []]));
  const partialTrees = new Map();  // id → Set(variant)
  for (const v of VARIANTS) {
    const d = varData[v];
    if (!d) continue;
    const rem = new Set(d.remove || []);
    const clears = (d.features || []).filter((f) => f.kind === 'clear' && Array.isArray(f.polygon) && f.polygon.length >= 3);
    for (const f of siteFeatures) {
      const id = f.id;
      let hide = id && rem.has(id);
      if (!hide && clears.length) {
        if (f.kind === 'trees' && Array.isArray(f.items)) {
          const relevant = clears.filter((c) => (c.kinds || DEFAULT_CLEAR_KINDS).includes('trees'));
          if (relevant.length) {
            const keep = f.items.filter((it) => !relevant.some((c) => pointInPolygon(it, c.polygon)));
            if (keep.length < f.items.length) {
              if (!partialTrees.has(id)) partialTrees.set(id, new Set());
              partialTrees.get(id).add(v);
              if (keep.length) treesFiltered[v].push({ ...f, id: (id || 'trees') + '@' + v, items: keep });
            }
          }
        } else {
          const p = repPoint(f);
          if (p) hide = clears.some((c) => (c.kinds || DEFAULT_CLEAR_KINDS).includes(f.kind) && pointInPolygon(p, c.polygon));
        }
      }
      if (hide) {
        if (!hiddenIn.has(id)) hiddenIn.set(id, new Set());
        hiddenIn.get(id).add(v);
      }
    }
  }

  const isDyn = (f) => hiddenIn.has(f.id) || partialTrees.has(f.id);
  const isLife = (f) => f.layer === 'life';
  const showInFor = (f) => {
    const hid = new Set([...(hiddenIn.get(f.id) || []), ...(partialTrees.get(f.id) || [])]);
    return STATES.filter((s) => !hid.has(s));
  };

  // ---- současný stav ----
  await onProgress(0.2, 'Stavím současný stav…');
  const siteRoot = new THREE.Group();
  siteRoot.name = 'site';
  const siteStatic = await buildList(siteFeatures.filter((f) => !isDyn(f) && !isLife(f)), 'site-static');
  siteRoot.add(siteStatic);
  const siteLife = new THREE.Group();
  siteLife.name = 'site-life';
  siteLife.add(await buildList(siteFeatures.filter((f) => !isDyn(f) && isLife(f)), 'site-life-static'));
  siteRoot.add(siteLife);
  lifeGroups.push(siteLife);
  const dynWrappers = [];
  const dyn = siteFeatures.filter(isDyn);
  for (let i = 0; i < dyn.length; i++) {
    const f = dyn[i];
    const w = await buildList([f], 'dyn:' + (f.id || i));
    w.userData.showIn = showInFor(f);
    w.userData.featureId = f.id;
    (isLife(f) ? siteLife : siteRoot).add(w);
    dynWrappers.push(w);
  }
  root.add(siteRoot);

  // ---- varianty ----
  const varGroups = {};
  const masks = { '0': null };
  let k = 0;
  for (const v of VARIANTS) {
    k++;
    await onProgress(0.3 + 0.6 * k / VARIANTS.length, `Stavím variantu ${v}…`);
    const g = new THREE.Group();
    g.name = 'variant-' + v;
    g.userData.showIn = [v];
    const d = varData[v];
    if (d) {
      const feats = (d.features || []).filter((f) => f && f.kind !== 'clear');
      g.add(await buildList(feats.filter((f) => !isLife(f)), v + '-static'));
      if (treesFiltered[v].length) g.add(await buildList(treesFiltered[v], v + '-trees-kept'));
      const life = new THREE.Group();
      life.name = v + '-life';
      life.add(await buildList(feats.filter(isLife), v + '-life-static'));
      g.add(life);
      lifeGroups.push(life);
      const regrass = (d.features || []).filter((f) => f && f.kind === 'clear' && f.regrass && Array.isArray(f.polygon)).map((f) => f.polygon);
      masks[v] = app.terrain ? app.terrain.makeMask(regrass) : null;
    }
    g.visible = false;
    varGroups[v] = g;
    root.add(g);
  }

  // zpevněné plochy a budovy každého stavu: tam u kamery nekreslit stébla trávy
  const pavedMasks = {};
  if (app.terrain && app.grass) {
    const pavedOf = (f) => {
      if (!f) return null;
      if (f.kind === 'surface' && f.material !== 'grass' && Array.isArray(f.polygon)) return f.polygon;
      if (f.kind === 'building' && Array.isArray(f.footprint)) return f.footprint;
      return null;
    };
    for (const s of STATES) {
      const polys = [];
      for (const f of siteFeatures) {
        if (hiddenIn.has(f.id) && hiddenIn.get(f.id).has(s)) continue;
        const p = pavedOf(f);
        if (p) polys.push(p);
      }
      const d = varData[s];
      if (d) for (const f of d.features || []) { const p = pavedOf(f); if (p) polys.push(p); }
      pavedMasks[s] = app.terrain.makeMask(polys);
    }
  }

  // Koruny stromů pro terén: pod nimi hrabanka a stíny 3D korun místo tmavého ortofota (js/terrain.js).
  // Pro blízké okolí zvlášť pro každý stav (varianty některé stromy kácí nebo sázejí), pro širší okolí jednou.
  const canopyNear = {};
  if (app.terrain && app.terrain.makeCanopy) {
    // [x, y, výška, poloměr koruny, spodek koruny]
    const circ = (f, out) => {
      if (!f) return;
      if (f.kind === 'tree' && Array.isArray(f.pos)) {
        const h = Number(f.height) || 8;
        const r = Number.isFinite(f.crown_r) ? f.crown_r : Math.max(1, h * 0.3);
        out.push([f.pos[0], f.pos[1], h, r * 0.9, Number.isFinite(f.crown_base) ? f.crown_base : h * 0.3]);
      } else if (f.kind === 'trees' && Array.isArray(f.items)) {
        for (const it of f.items) {
          if (Array.isArray(it) && Number.isFinite(it[3])) out.push([it[0], it[1], it[2], it[3] * 0.9, it[4] === 1 ? it[2] * 0.1 : it[2] * 0.3]);
        }
      }
    };
    try {
      const all = [];
      for (const f of siteFeatures) circ(f, all);
      app.terrain.setCanopy('mid', app.terrain.makeCanopy(all, 'mid'));
      for (const s of STATES) {
        const out = [];
        for (const f of siteFeatures) {
          if (f.kind !== 'tree' && f.kind !== 'trees') continue;
          if (hiddenIn.has(f.id) && hiddenIn.get(f.id).has(s)) continue;
          if (partialTrees.has(f.id) && partialTrees.get(f.id).has(s)) {
            circ(treesFiltered[s].find((t) => t.id === (f.id || 'trees') + '@' + s), out);
            continue;
          }
          circ(f, out);
        }
        const d = varData[s];
        if (d) for (const f of d.features || []) if (f && f.status !== 'related') circ(f, out);
        canopyNear[s] = app.terrain.makeCanopy(out, 'near');
      }
    } catch (e) {
      console.error('Masku korun stromů pro terén se nepodařilo připravit', e);
    }
  }

  const parcels = buildParcels(base, getH);
  root.add(parcels);
  scene.add(root);
  // tmavé střechy ve stínu: doplňkový rozptyl (js/materials.js), až na hotové (sloučené) materiály
  try { applyRoofShadeFill(root); } catch (e) { console.error('Rozptyl ve stínu pro střechy se nepodařilo nastavit', e); }

  // značky pro popisky a vrstvy
  root.traverse((o) => {
    if (o.isMesh || o.isInstancedMesh) o.frustumCulled = o.frustumCulled !== false;
  });

  if (failed.length) issues.push(`Některé prvky se nepodařilo sestavit (${failed.length}).`);
  app.issues = issues;

  // ---- přepínání ----
  function applyLayers() {
    const L = app.layers;
    root.traverse((o) => {
      const ov = o.userData && o.userData.overlay;
      if (ov === 'zones') o.visible = !!L.zones;
      else if (ov === 'labels') o.visible = !!L.labels;
      else if (ov === 'parcels') o.visible = !!L.parcels;
    });
    for (const g of lifeGroups) g.visible = !!L.life;
  }

  function applyVariant(v) {
    for (const w of dynWrappers) w.visible = w.userData.showIn.includes(v);
    for (const x of VARIANTS) varGroups[x].visible = x === v;
    if (app.terrain) app.terrain.setMask(masks[v] || null);
    if (app.terrain && app.terrain.setCanopy) app.terrain.setCanopy('near', canopyNear[v] || null);
    if (app.grass) {
      app.grass.setRegrass(masks[v] || null);
      app.grass.setPaved(pavedMasks[v] || null);
    }
  }

  // Viditelnost objektu v dané variantě bez ohledu na aktuální stav scény (pro popisky v porovnání).
  function visibleIn(obj, v) {
    let o = obj;
    while (o) {
      const s = o.userData && o.userData.showIn;
      if (s) { if (!s.includes(v)) return false; }
      else if (o.visible === false) return false;
      o = o.parent;
    }
    return true;
  }

  app.applyVariant = applyVariant;
  app.visibleIn = visibleIn;
  app.hiddenIn = hiddenIn;
  app.setVariant = (v) => {
    v = String(v).toUpperCase();
    if (v === 'SITE' || v === 'S' || v === '') v = '0';
    if (!STATES.includes(v)) { console.warn('Neznámá varianta', v); return false; }
    app.variant = v;
    applyVariant(v);
    app.ui && app.ui.refresh();
    app.requestRender(3);
    // kamera navázaná na variantu (parkoviště, přechod …) přeletí na předvolbu nové varianty
    app.refreshCamera && app.refreshCamera();
    app.onStateChange && app.onStateChange();
    return true;
  };
  app.setLayer = (name, on) => {
    if (!(name in app.layers)) { console.warn('Neznámá vrstva', name); return false; }
    app.layers[name] = on === undefined ? !app.layers[name] : !!on;
    applyLayers();
    app.ui && app.ui.refresh();
    app.labels && app.labels.refresh(scene);
    app.requestRender(3);
    return true;
  };
  app.featureRoot = root;
  app.groups = { site: siteRoot, variants: varGroups, parcels, lifeGroups, dynWrappers };

  applyLayers();
  applyVariant(app.variant || '0');
  await onProgress(1, 'Scéna sestavena');
  return root;
}
