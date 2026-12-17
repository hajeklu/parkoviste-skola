// Kolize kamery: kamera (orbit, přelet i chůze) nesmí pod terén, do budov ani skrz pevné prvky.
//
// Svět kolizí = terén + konvexní tělesa z dat:
// - terén: getH(x, y) z js/terrain.js je přesně vykreslená síť (lineárně po trojúhelnících), proto se
//   výška nad zemí měří přímo z ní;
// - tělesa (soustava polorovin n·p ≤ d ve světových souřadnicích three.js): budovy (stěny po okap
//   + střecha s přesahem podle js/builders/building.js), zídky, ploty, zábradlí, zavřené brány,
//   auta a lidé (vrstva „Auta a lidé“), kmeny stromů, sloupy a vybavení. Koruny stromů a keře se
//   neřeší: kamera jimi smí projít (ne kmenem).
// Tělesa jsou v mřížce po 8 m; každé ví, ve kterých stavech (současný stav, A, B, C) je vidět.
//
// Orbit (OrbitControls): obal controls.update() po každém kroku (i z obsluhy událostí):
// - posun: cíl i kamera „jedou“ po terénu (cíl zůstává na povrchu, výška cíle nad zemí z předvolby
//   plynule klesá k nule podle ujeté vzdálenosti);
// - zoom (kolečko, pinch): kamera se po přímce zastaví 1,2 m nad zemí nebo 0,45 m před tělesem;
// - otáčení: kamera se u země zvedne po kouli kolem cíle (stejná vzdálenost a azimut), o tělesa klouže;
// - maximální sklon 88° od svislice (ze spoda se dívat nedá); předvolba z očí smí začít níž, sklon
//   se pak jen zmenšuje (rohatka), stejně jako minimální výška nad zemí.
// Chůze: kruh o poloměru 0,32 m klouže po tělesech, která sahají do výšky 0,3 m až výška očí.
import * as THREE from 'three';
import { STATES, VARIANTS, PAIRS } from './variants.js';

export const ORBIT_MIN_H = 1.2;      // m nad terénem
export const ORBIT_RADIUS = 0.45;    // m od tělesa
export const WALK_RADIUS = 0.32;     // m
const MAX_POLAR = THREE.MathUtils.degToRad(88);
const CELL = 8;
const ROOF_T = 0.3;                  // tloušťka krytiny + hřebenáč nad rovinou střechy

const STATE_BIT = Object.fromEntries(STATES.map((v, i) => [v, 1 << i]));
const ALL_STATES = (1 << STATES.length) - 1;
const PAIR_MASK = Object.fromEntries(PAIRS.map(k => [k, STATE_BIT[k[0]] | STATE_BIT[k[1]]]));

// ---------- geometrie ----------
function pip(x, y, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) ins = !ins;
  }
  return ins;
}
function hull(pts) {
  const p = pts.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-9) up.pop(); up.push(q); }
  lo.pop(); up.pop();
  return lo.concat(up);   // CCW
}
// boční roviny konvexního mnohoúhelníku (lokální x, y; CCW) → svět: n = (lx, 0, −ly), d = lx·x + ly·y
function sidePlanes(poly, out) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey);
    if (L < 1e-6) continue;
    const lx = ey / L, ly = -ex / L;
    out.push(lx, 0, -ly, lx * a[0] + ly * a[1]);
  }
  return out;
}
// rovina y + kx·x + ky·y ≤ c (lokální x, y) → normalizovaná světová rovina
function slopePlane(kx, ky, c, out) {
  const L = Math.hypot(kx, 1, ky);
  out.push(kx / L, 1 / L, -ky / L, c / L);
}
const circle = (x, y, r, n = 8) => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * 2 * Math.PI) * r * 1.08, y + Math.sin(i / n * 2 * Math.PI) * r * 1.08]);
const obox = (x, y, hdg, L, W) => {
  const h = THREE.MathUtils.degToRad(hdg || 0), d = [Math.sin(h), Math.cos(h)], q = [d[1], -d[0]];
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([s, t]) => [x + d[0] * L / 2 * s + q[0] * W / 2 * t, y + d[1] * L / 2 * s + q[1] * W / 2 * t]);
};

// Rozměry vybavení podle js/builders/equipment.js: [tvar, šířka (napříč heading), hloubka (podél heading), výška
// (size[2] / výchozí), přídavek k výšce, posun středu podél heading v násobcích hloubky (branka: síť je za sloupky)];
// c = válec (šířka = průměr), b = kvádr. Ramena sloupů VO zvlášť (ARM).
const EQUIP = {
  pole: ['c', 0.32, 0.32, 9, 0.1], lamp: ['c', 0.2, 0.2, 6, 0.2], signal: ['b', 0.62, 0.9, 3.5, 0.5], 'pole-ts': ['b', 2.0, 2.0, 10, 0.5],
  meteo: ['b', 1.5, 0.45, 2.5, 0.25], bin: ['c', 0.7, 0.7, 1.1, 0], mailbox: ['c', 0.5, 0.5, 1.6, 0], bollard: ['c', 0.2, 0.2, 0.9, 0.1],
  'table-tennis': ['b', 1.6, 2.8, 0.76, 0.05], bench: ['b', 1.8, 0.65, 0.85, 0], swing: ['b', 3.2, 1.8, 2.4, 0], slide: ['b', 3.2, 0.8, 2.2, 0],
  climber: ['b', 2.2, 2.2, 2.2, 0], sandbox: ['b', 3.4, 3.4, 0.5, 0], shed: ['b', 2.2, 1.6, 1.8, 0.4], goal: ['b', 3.1, 1.1, 2.0, 0.05, -0.45],
  basket: ['b', 1.9, 2.0, 3.05, 1.0], board: ['b', 1.8, 0.5, 2.2, 0.1], signpost: ['c', 1.4, 1.4, 2.5, 0.2], 'bike-rack': ['b', 2.0, 0.8, 0.8, 0],
  container: ['b', 1.2, 1.2, 1.3, 0],
};
// rameno svítidla VO směrem heading: [od, do (m podél heading), spodek a vršek pod vrcholem sloupu]
const ARM = { pole: [0, 1.65, -2.1, -1.3], lamp: [0, 1.45, -0.2, 0.2] };
const CAR = { hatch: [4.08, 1.78, 1.45], sedan: [4.68, 1.82, 1.45], estate: [4.7, 1.82, 1.5], suv: [4.5, 1.86, 1.7], van: [4.95, 1.95, 1.95] };

// ---------- svět kolizí ----------
export function createCollisionWorld({ getH }) {
  const solids = [];
  let grid = new Map();
  let stamp = 0;
  const S = { tests: 0 };

  function add(pl, opts) {
    const s = { pl: new Float64Array(pl), vis: opts.vis ?? ALL_STATES, life: !!opts.life, walk: opts.walk !== false, kind: opts.kind, id: opts.id,
      x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, y0: opts.y0, y1: opts.y1, mark: 0 };
    for (const [x, y] of opts.poly) {
      s.x0 = Math.min(s.x0, x); s.x1 = Math.max(s.x1, x);
      s.z0 = Math.min(s.z0, -y); s.z1 = Math.max(s.z1, -y);
    }
    solids.push(s);
    return s;
  }
  const minGround = (pts) => {
    let g = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      for (let t = 0; t <= 1; t += 0.25) g = Math.min(g, getH(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    }
    return g;
  };
  const maxGround = (pts) => {
    let g = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      for (let t = 0; t <= 1; t += 0.25) g = Math.max(g, getH(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    }
    return g;
  };
  // hranol: konvexní obal půdorysu × [y0, y1] (absolutní Y)
  function prism(poly, y0, y1, opts) {
    const h = hull(poly);
    if (h.length < 3 || !(y1 > y0)) return null;
    const pl = sidePlanes(h, []);
    pl.push(0, -1, 0, -y0, 0, 1, 0, y1);
    return add(pl, { ...opts, poly: h, y0, y1 });
  }
  // stojí na terénu: spodek pod nejnižším terénem, vršek nad nejvyšším + výška
  const standing = (poly, height, opts) => prism(poly, minGround(poly) - 0.3, maxGround(poly) + height, opts);

  function addBuilding(f, vis) {
    const fp = f.footprint;
    if (!Array.isArray(fp) || fp.length < 3) return;
    const roof = f.roof || {};
    const rect = fp.length === 4;
    let rtype = roof.type || (rect ? 'hip' : 'flat');
    if (!rect) rtype = 'flat';
    const y0 = Number.isFinite(f.ground) ? f.ground : minGround(fp);
    const eave = Number.isFinite(f.eave) ? f.eave : 6;
    const Ye = y0 + eave;
    const opts = { vis, kind: 'building', id: f.id };
    const parapet = rtype === 'flat' ? (roof.parapet ?? 0.35) : 0;
    prism(fp, y0 - 1.0, Ye + parapet + (rtype === 'flat' ? 0.1 : 0), opts);
    if (rtype === 'flat') return;
    // rámec střechy jako js/builders/building.js roofFrame()
    const c = [(fp[0][0] + fp[1][0] + fp[2][0] + fp[3][0]) / 4, (fp[0][1] + fp[1][1] + fp[2][1] + fp[3][1]) / 4];
    const e0 = [fp[1][0] - fp[0][0], fp[1][1] - fp[0][1]], e1 = [fp[2][0] - fp[1][0], fp[2][1] - fp[1][1]];
    const l0 = Math.hypot(...e0), l1 = Math.hypot(...e1);
    if (l0 < 0.1 || l1 < 0.1) return;
    let A = l0 >= l1 ? [e0[0] / l0, e0[1] / l0] : [e1[0] / l1, e1[1] / l1];
    let a = Math.max(l0, l1) / 2, b = Math.min(l0, l1) / 2;
    if (roof.ridge_dir) {
      const rd = roof.ridge_dir, rl = Math.hypot(rd[0], rd[1]) || 1, R = [rd[0] / rl, rd[1] / rl];
      const d0 = Math.abs(R[0] * e0[0] / l0 + R[1] * e0[1] / l0), d1 = Math.abs(R[0] * e1[0] / l1 + R[1] * e1[1] / l1);
      if (d0 >= d1) { A = [e0[0] / l0, e0[1] / l0]; a = l0 / 2; b = l1 / 2; } else { A = [e1[0] / l1, e1[1] / l1]; a = l1 / 2; b = l0 / 2; }
    }
    const B = [-A[1], A[0]];
    const pitch = (roof.pitch ?? 35) * Math.PI / 180;
    let ridge = f.ridge;
    if (!Number.isFinite(ridge)) ridge = eave + (rtype === 'shed' ? 2 * b * Math.tan(pitch * 0.4) : b * Math.tan(pitch));
    if (ridge <= eave + 0.05) return;
    const Yr = y0 + ridge;
    const over = roof.overhang ?? 0.5, og = 0.35;
    const slope = rtype === 'shed' ? (Yr - Ye) / (2 * b) : (Yr - Ye) / b;
    const E = Ye - over * slope;
    const ea = a + (rtype === 'gable' || rtype === 'shed' ? og : over), eb = b + over;
    const Ac = A[0] * c[0] + A[1] * c[1], Bc = B[0] * c[0] + B[1] * c[1];
    const pl = [];
    // boky: |A·(p−c)| ≤ ea, |B·(p−c)| ≤ eb
    pl.push(A[0], 0, -A[1], Ac + ea, -A[0], 0, A[1], -Ac + ea, B[0], 0, -B[1], Bc + eb, -B[0], 0, B[1], -Bc + eb);
    const top = Yr + ROOF_T;
    if (rtype === 'shed') {
      // y ≤ E + s·(B·(p−c) + eb)
      slopePlane(-slope * B[0], -slope * B[1], E + ROOF_T + slope * (eb - Bc), pl);
    } else {
      // dlouhé plochy: y ≤ Yr − s·|B·(p−c)|
      slopePlane(slope * B[0], slope * B[1], top + slope * Bc, pl);
      slopePlane(-slope * B[0], -slope * B[1], top - slope * Bc, pl);
      if (rtype === 'hip' || rtype === 'pyramid') {
        const ra = rtype === 'pyramid' ? 0 : Math.max(0, a - b);
        const sA = (Yr - E) / Math.max(0.1, a + over - ra);
        slopePlane(sA * A[0], sA * A[1], top + sA * (Ac + ra), pl);
        slopePlane(-sA * A[0], -sA * A[1], top + sA * (ra - Ac), pl);
      }
    }
    const yb = E - 0.3;
    pl.push(0, -1, 0, -yb);
    const P = (sa, sb) => [c[0] + A[0] * sa + B[0] * sb, c[1] + A[1] * sa + B[1] * sb];
    add(pl, { ...opts, poly: [P(ea, eb), P(-ea, eb), P(-ea, -eb), P(ea, -eb)], y0: yb, y1: top + (rtype === 'shed' ? slope * eb : 0) });
  }

  // čárové prvky po kouscích ≤ 4 m (sledují terén)
  function addLine(line, halfW, height, opts) {
    if (!Array.isArray(line)) return;
    for (let k = 0; k < line.length - 1; k++) {
      const a = line[k], b = line[k + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.02) continue;
      const n = Math.max(1, Math.ceil(L / 4));
      const t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], q = [-t[1] * halfW, t[0] * halfW];
      for (let i = 0; i < n; i++) {
        const p0 = [a[0] + (b[0] - a[0]) * i / n - t[0] * 0.03, a[1] + (b[1] - a[1]) * i / n - t[1] * 0.03];
        const p1 = [a[0] + (b[0] - a[0]) * (i + 1) / n + t[0] * 0.03, a[1] + (b[1] - a[1]) * (i + 1) / n + t[1] * 0.03];
        standing([[p0[0] + q[0], p0[1] + q[1]], [p1[0] + q[0], p1[1] + q[1]], [p1[0] - q[0], p1[1] - q[1]], [p0[0] - q[0], p0[1] - q[1]]], height, opts);
      }
    }
  }

  function addFeature(f, vis) {
    if (!f || f.status === 'related') return;
    const life = f.layer === 'life';
    const o = { vis, life, kind: f.kind, id: f.id };
    const num = (v, d) => (Number.isFinite(v) ? v : d);
    switch (f.kind) {
      case 'building': addBuilding(f, vis); break;
      case 'wall': addLine(f.line, Math.max(0.1, num(f.width, 0.3) / 2), num(f.height, 1) + (f.material === 'stone' ? 0.06 : 0), o); break;
      case 'fence': addLine(f.line, 0.06, num(f.height, 1.5) + 0.05, o); break;
      case 'railing': addLine(f.line, 0.06, num(f.height, 1.1) + 0.05, o); break;
      case 'gate': {
        // podle js/builders/linear.js buildGate: sloupky vždy, křídla v poloze podle `open`
        const L = f.line; if (!Array.isArray(L) || L.length < 2) break;
        const a = L[0], b = L[L.length - 1], W = Math.hypot(b[0] - a[0], b[1] - a[1]); if (W < 0.05) break;
        const dir = [(b[0] - a[0]) / W, (b[1] - a[1]) / W], h = num(f.height, 1.5);
        const open = Math.min(1, Math.max(0, num(f.open, 0))), side = f.swing_side === -1 ? -1 : 1;
        for (const p of [a, b]) standing(obox(p[0], p[1], 90 - Math.atan2(dir[1], dir[0]) * 180 / Math.PI, 0.14, 0.14), h + 0.2, o);
        if (f.type === 'sliding') {
          const sh = open * W * (f.slide_dir === -1 ? -1 : 1);
          addLine([[a[0] + dir[0] * sh, a[1] + dir[1] * sh], [a[0] + dir[0] * (sh + W * 1.4), a[1] + dir[1] * (sh + W * 1.4)]], 0.06, h, o);
        } else {
          const ry = Math.atan2(dir[1], dir[0]);
          const leaves = f.type === 'swing-single' ? [[a, 1, W]] : [[a, 1, W / 2], [b, -1, W / 2]];
          for (const [p, sg, len] of leaves) {
            const ang = ry + (sg > 0 ? 0 : Math.PI) + side * sg * open * Math.PI / 2 * 0.95;
            const px = p[0] + dir[0] * sg * 0.06, py = p[1] + dir[1] * sg * 0.06;
            addLine([[px, py], [px + Math.cos(ang) * (len - 0.08), py + Math.sin(ang) * (len - 0.08)]], 0.05, h + 0.05, o);
          }
        }
        break;
      }
      case 'car': {
        if (!Array.isArray(f.pos)) break;
        const d = CAR[f.type] || CAR.hatch;
        standing(obox(f.pos[0], f.pos[1], f.heading, d[0], d[1]), d[2], o);
        break;
      }
      case 'person': {
        if (!Array.isArray(f.pos)) break;
        standing(circle(f.pos[0], f.pos[1], f.age === 'child' ? 0.2 : 0.25, 6), f.age === 'child' ? 1.25 : 1.8, o);
        break;
      }
      case 'tree': {
        if (!Array.isArray(f.pos)) break;
        const h = num(f.height, 8), sp = f.species || 'deciduous';
        // nová výsadba: kůlový trojnožka kolem kmínku
        if (sp === 'young') { standing(circle(f.pos[0], f.pos[1], 0.45), Math.max(2.2, h * 0.45), { ...o, kind: 'trunk' }); break; }
        const r = Math.min(0.45, 0.012 * h + 0.03) * (sp === 'birch' ? 0.65 : 1);
        const cb = num(f.crown_base, h * (sp === 'conifer' || sp === 'larch' ? 0.15 : 0.3));
        const th = (sp === 'conifer' || sp === 'larch') ? h * 0.9 : cb + (h - cb) * 0.38;
        standing(circle(f.pos[0], f.pos[1], Math.max(0.06, r)), th, { ...o, kind: 'trunk' });
        // modřín má pod korunou pahýly suchých větví (od 1,2 m, až 0,6 m od kmene): kamera k nim jen na dosah
        if (sp === 'larch' && cb > 1.2) {
          const g0 = getH(f.pos[0], f.pos[1]);
          prism(circle(f.pos[0], f.pos[1], r + 0.62), g0 + 1.1, g0 + cb, { ...o, kind: 'trunk' });
        }
        break;
      }
      case 'trees': break;   // zvlášť (položky se ve variantách mažou jednotlivě)
      case 'equipment': {
        if (!Array.isArray(f.pos)) break;
        const e = EQUIP[f.type];
        if (!e) break;
        const sz = Array.isArray(f.size) ? f.size : [];
        const w = num(sz[0], e[1]), dd = num(sz[1], e[2]), h = num(sz[2], e[3]);
        const hr = THREE.MathUtils.degToRad(f.heading || 0), off = (e[5] || 0) * dd;
        const ex = f.pos[0] + Math.sin(hr) * off, ey = f.pos[1] + Math.cos(hr) * off;
        const poly = e[0] === 'c' ? circle(ex, ey, w / 2) : obox(ex, ey, f.heading, dd, w);
        standing(poly, h + e[4], { ...o, walk: h > 0.6 });
        const arm = ARM[f.type];
        if (arm && !(f.type === 'pole' && f.lamp === false)) {
          const hd = THREE.MathUtils.degToRad(f.heading || 0), d = [Math.sin(hd), Math.cos(hd)];
          const g0 = getH(f.pos[0], f.pos[1]), cx = f.pos[0] + d[0] * (arm[0] + arm[1]) / 2, cy = f.pos[1] + d[1] * (arm[0] + arm[1]) / 2;
          prism(obox(cx, cy, f.heading, arm[1] - arm[0], 0.36), g0 + h + arm[2], g0 + h + arm[3], { ...o, walk: false });
        }
        break;
      }
      case 'sign': {
        if (!Array.isArray(f.pos)) break;
        // sloupek a štíty nad sebou (~0,75 m na kód, dodatková tabulka 0,35 m)
        const codes = Array.isArray(f.codes) ? f.codes : [];
        const plates = codes.reduce((t, c) => t + (/^E/.test(String(c)) ? 0.35 : String(c) === 'IP12' ? 1.05 : 0.78), 0) + (f.text ? 0.35 : 0);
        standing(obox(f.pos[0], f.pos[1], f.heading, 0.2, 0.85), num(f.post_h, 2) + Math.max(0.8, plates) + 0.1, o);
        break;
      }
      default: break;
    }
  }

  function rebuildGrid() {
    grid = new Map();
    solids.forEach((s, idx) => {
      for (let i = Math.floor(s.x0 / CELL); i <= Math.floor(s.x1 / CELL); i++) {
        for (let j = Math.floor(s.z0 / CELL); j <= Math.floor(s.z1 / CELL); j++) {
          const k = i * 100003 + j;
          let a = grid.get(k);
          if (!a) grid.set(k, (a = []));
          a.push(idx);
        }
      }
    });
  }

  // tělesa v AABB (x0..x1, z0..z1) viditelná podle masky. Pozor: nafouknutý mnohostěn přesahuje AABB tělesa
  // v rozích víc než o r (u kvádru otočeného o 45° o r·√2), dotaz proto rozšiřuje QM.
  const QM = 2.1;
  const qbuf = [];
  function query(x0, z0, x1, z1, mask, lifeOn) {
    qbuf.length = 0;
    stamp++;
    const i0 = Math.floor(x0 / CELL), i1 = Math.floor(x1 / CELL), j0 = Math.floor(z0 / CELL), j1 = Math.floor(z1 / CELL);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4000) return qbuf;   // daleko nad scénou: nic blízkého
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const a = grid.get(i * 100003 + j);
        if (!a) continue;
        for (const idx of a) {
          const s = solids[idx];
          if (s.mark === stamp) continue;
          s.mark = stamp;
          if (!(s.vis & mask) || (s.life && !lifeOn)) continue;
          if (s.x1 < x0 || s.x0 > x1 || s.z1 < z0 || s.z0 > z1) continue;
          qbuf.push(s);
        }
      }
    }
    return qbuf;
  }

  // průchod úsečky a + t·d (t ∈ [0, 1]) tělesem nafouknutým o r; sides = jen svislé roviny (chůze)
  function sweepOne(s, ax, ay, az, dx, dy, dz, r, sides) {
    let tE = -Infinity, tX = Infinity, nE = -1;
    const pl = s.pl;
    for (let i = 0; i < pl.length; i += 4) {
      const nx = pl[i], ny = pl[i + 1], nz = pl[i + 2];
      if (sides && Math.abs(ny) > 0.3) continue;
      const dist = pl[i + 3] + r - (nx * ax + ny * ay + nz * az);
      const den = nx * dx + ny * dy + nz * dz;
      if (Math.abs(den) < 1e-12) { if (dist < 0) return null; continue; }
      const t = dist / den;
      if (den < 0) { if (t > tE) { tE = t; nE = i; } } else if (t < tX) tX = t;
      if (tE > tX) return null;
    }
    if (tX < 0 || tE > 1) return null;
    if (tE <= 0 || nE < 0) {
      // začátek uvnitř: mělce (dotyk po minulém klouzání) = náraz v t = 0 do nejbližší stěny, hluboko = inside
      const pen = penetration(s, ax, ay, az, r, sides);
      if (!pen) return null;
      if (pen.depth >= 0.02) return { t: 0, inside: true, s };
      // mělce: náraz, když pohyb míří do kterékoli stěny, které se bod dotýká (u rohu jich je víc), jinak nebránit
      let bd = -1e-12, bi = -1;
      for (let i = 0; i < pl.length; i += 4) {
        const nx = pl[i], ny = pl[i + 1], nz = pl[i + 2];
        if (sides && Math.abs(ny) > 0.3) continue;
        if (pl[i + 3] + r - (nx * ax + ny * ay + nz * az) > 0.02 + 1e-9) continue;
        const dn = nx * dx + ny * dy + nz * dz;
        if (dn < bd) { bd = dn; bi = i; }
      }
      return bi < 0 ? null : { t: 0, nx: pl[bi], ny: pl[bi + 1], nz: pl[bi + 2], s };
    }
    return { t: tE, nx: pl[nE], ny: pl[nE + 1], nz: pl[nE + 2], s };
  }
  // nejmenší vytlačení bodu z nafouknutého tělesa: { depth, nx, ny, nz } nebo null (bod je venku)
  function penetration(s, px, py, pz, r, sides) {
    let best = Infinity, bi = -1;
    const pl = s.pl;
    for (let i = 0; i < pl.length; i += 4) {
      if (sides && Math.abs(pl[i + 1]) > 0.3) continue;
      const dist = pl[i + 3] + r - (pl[i] * px + pl[i + 1] * py + pl[i + 2] * pz);
      if (dist <= 0) return null;
      if (dist < best) { best = dist; bi = i; }
    }
    return bi < 0 ? null : { depth: best, nx: pl[bi], ny: pl[bi + 1], nz: pl[bi + 2] };
  }

  const api = {
    solids,
    stats: S,
    // Postaví tělesa ze všech stavů. hiddenIn: id → Set(stav), kde je prvek současného stavu skrytý.
    build(data, hiddenIn) {
      solids.length = 0;
      const site = (data && data.site && Array.isArray(data.site.features)) ? data.site.features : [];
      const clears = {};
      for (const v of VARIANTS) {
        const d = data && data[v];
        clears[v] = ((d && d.features) || []).filter((f) => f && f.kind === 'clear' && Array.isArray(f.polygon) && f.polygon.length >= 3);
      }
      const visOf = (f) => {
        let vis = ALL_STATES;
        const h = f.id && hiddenIn && hiddenIn.get(f.id);
        if (h) for (const s of h) vis &= ~STATE_BIT[s];
        return vis;
      };
      for (const f of site) {
        if (!f) continue;
        if (f.kind === 'trees' && Array.isArray(f.items)) {
          const vis0 = visOf(f);
          for (const it of f.items) {
            if (!Array.isArray(it) || it[4] === 3) continue;            // keře bez kmene
            if (Math.abs(it[0]) > 650 || Math.abs(it[1]) > 650) continue;
            let vis = vis0;
            for (const v of VARIANTS) {
              if (clears[v].some((c) => (c.kinds || ['tree', 'shrub', 'trees']).includes('trees') && pip(it[0], it[1], c.polygon))) vis &= ~STATE_BIT[v];
            }
            if (!vis) continue;
            const h = it[2] || 8, r = Math.min(0.45, 0.012 * h + 0.03) * (it[4] === 2 ? 0.65 : 1);
            standing(circle(it[0], it[1], Math.max(0.08, r)), it[4] === 1 ? h * 0.9 : h * 0.45, { vis, kind: 'trunk', id: f.id });
          }
          continue;
        }
        const vis = visOf(f);
        if (vis) addFeature(f, vis);
      }
      for (const v of VARIANTS) {
        const d = data && data[v];
        for (const f of (d && d.features) || []) addFeature(f, STATE_BIT[v]);
      }
      rebuildGrid();
      return solids.length;
    },
    mask(state) { return state === 'cmp' ? PAIR_MASK.AB : (PAIR_MASK[state] || STATE_BIT[state] || 1); },
    // První zásah úsečky p0 → p1 (Vector3) do těles nafouknutých o r. { t, n } / { t: 0, inside } / null
    sweep(p0, p1, r, mask, lifeOn, sides = false, yLo = -Infinity, yHi = Infinity) {
      const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
      const m = r * QM + 0.01;
      const list = query(Math.min(p0.x, p1.x) - m, Math.min(p0.z, p1.z) - m, Math.max(p0.x, p1.x) + m, Math.max(p0.z, p1.z) + m, mask, lifeOn);
      let best = null;
      for (const s of list) {
        if (s.y1 < yLo || s.y0 > yHi) continue;
        if (sides && !s.walk) continue;
        S.tests++;
        const h = sweepOne(s, p0.x, p0.y, p0.z, dx, dy, dz, r, sides);
        if (!h) continue;
        if (h.inside) { if (!best || !best.inside) best = h; continue; }
        if (!best || (!best.inside && h.t < best.t)) best = h;
      }
      return best;
    },
    // Vytlačí bod p (Vector3, mění ho) ze všech těles; vrací velikost posunu.
    pushOut(p, r, mask, lifeOn, sides = false, yLo = -Infinity, yHi = Infinity, maxStep = Infinity) {
      let moved = 0;
      for (let it = 0; it < 4; it++) {
        const m = r * QM + 0.01;
        const list = query(p.x - m, p.z - m, p.x + m, p.z + m, mask, lifeOn);
        let worst = null;
        for (const s of list) {
          if (s.y1 < yLo || s.y0 > yHi) continue;
          if (sides && !s.walk) continue;
          const pen = penetration(s, p.x, p.y, p.z, r, sides);
          if (pen && (!worst || pen.depth > worst.depth)) worst = pen;
        }
        if (!worst) break;
        const k = Math.min(worst.depth + 1e-3, maxStep - moved);
        if (k <= 0) break;
        p.x += worst.nx * k; p.y += worst.ny * k; p.z += worst.nz * k;
        moved += k;
      }
      return moved;
    },
    // Přibližná vzdálenost bodu od nejbližšího tělesa (max. vzdálenost od rovin; spíš menší než skutečná);
    // Infinity, když do lim nic není.
    distance(p, mask, lifeOn, lim = 4) {
      const list = query(p.x - lim, p.z - lim, p.x + lim, p.z + lim, mask, lifeOn);
      let best = Infinity;
      for (const s of list) {
        let m = -Infinity;
        const pl = s.pl;
        for (let i = 0; i < pl.length; i += 4) {
          const d = pl[i] * p.x + pl[i + 1] * p.y + pl[i + 2] * p.z - pl[i + 3];
          if (d > m) m = d;
        }
        if (m < best && m < lim) best = Math.max(0, m);
      }
      return best;
    },
    // Nejvyšší vršek těles nad bodem (x, z) včetně okraje r (pro oblouk přeletu); −Infinity, když nic.
    topAt(x, z, r, mask, lifeOn) {
      const m = r * QM + 0.01;
      const list = query(x - m, z - m, x + m, z + m, mask, lifeOn);
      let top = -Infinity;
      for (const s of list) if (s.y1 > top) top = s.y1;
      return top;
    },
  };
  return api;
}

// ---------- strážce kamery (OrbitControls + přelety) ----------
export function createCamGuard({ camera, controls, world, getH, state }) {
  const g = (x, z) => getH(x, -z);
  const P0 = new THREE.Vector3(), T0 = new THREE.Vector3(), Praw = new THREE.Vector3(), Traw = new THREE.Vector3();
  const qW = new THREE.Vector3(), lastD = new THREE.Vector3(), dNow = new THREE.Vector3();
  let prevC = false;   // předchozí snímek kameru omezil (klouzání, vytlačení, podržení)
  // o kolik by bylo potřeba bod vytlačit (0 = volno)
  const penetration = (p, mask, life) => world.pushOut(qW.copy(p), ORBIT_RADIUS, mask, life);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), rem = new THREE.Vector3(), tmp = new THREE.Vector3();
  const st = { floor: ORBIT_MIN_H, tgtH: 0, lastKey: '', enabled: true, frames: 0, ms: 0, maxMs: 0, slow: 0, maxEv: '', events: {} };
  let frameEv = '';
  const ev = (k) => { st.events[k] = (st.events[k] || 0) + 1; frameEv += k + ' '; };

  const clearance = (p) => p.y - g(p.x, p.z);
  const key = () => { const s = state(); return world.mask(s.v) + ':' + (s.life ? 1 : 0); };

  // Kamera u země: otočit nahoru po kouli kolem cíle (stejná vzdálenost i azimut), aby byla floor nad terénem.
  function liftOnSphere(P, T, floor) {
    tmp.subVectors(P, T);
    const r = tmp.length();
    if (r < 1e-6) { P.y = g(P.x, P.z) + floor; return; }
    const sph = new THREE.Spherical().setFromVector3(tmp);
    const ok = (phi) => {
      const sp = Math.sin(phi) * r;
      const x = T.x + sp * Math.sin(sph.theta), z = T.z + sp * Math.cos(sph.theta), y = T.y + Math.cos(phi) * r;
      return y - g(x, z) - floor;
    };
    if (ok(0.02) < 0) { P.y = g(P.x, P.z) + floor; ev('liftVertical'); return; }
    let lo = 0.02, hi = sph.phi;
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(m) >= 0) lo = m; else hi = m; }
    sph.phi = lo;
    tmp.setFromSpherical(sph);
    P.copy(T).add(tmp);
  }

  // Úsečka p0 → p1: největší k ∈ [0, 1], kde je kamera ještě floor nad terénem.
  function terrainStop(p0, p1, floor) {
    const f = (k) => { tmp.lerpVectors(p0, p1, k); return clearance(tmp) - floor; };
    if (f(1) >= 0) return 1;
    if (f(0) < 0) return 0;
    let lo = 0, hi = 1;
    const N = 8;
    for (let i = 1; i <= N; i++) { if (f(i / N) < 0) { hi = i / N; break; } lo = i / N; }
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (f(m) >= 0) lo = m; else hi = m; }
    return lo;
  }

  // Klouzání p0 → p1 po tělesech (mění p1): po nárazu se zbytek pohybu promítne do roviny tělesa.
  // Ve vnitřním rohu (dvě roviny proti sobě, např. mezera mezi dvěma auty) jen podél hrany obou rovin,
  // jinak by kamera střídavě klouzala po jedné a druhé stěně tam a zpět.
  const cpt = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3(), crease = new THREE.Vector3();
  function slide(p0, p1, r, mask, life) {
    a.copy(p0); b.copy(p1);
    let hits = 0;
    for (let it = 0; it < 3; it++) {
      const h = world.sweep(a, b, r, mask, life);
      if (!h) { p1.copy(b); return it > 0; }
      if (h.inside) { p1.copy(b); return it > 0; }   // už uvnitř: řeší pushOut
      cpt.lerpVectors(a, b, Math.max(0, h.t - 1e-4));
      rem.subVectors(b, cpt);
      n2.set(h.nx, h.ny, h.nz);
      const dn = rem.dot(n2);
      if (dn < 0) rem.addScaledVector(n2, -dn);
      if (hits > 0 && rem.dot(n1) < -1e-9) {
        crease.crossVectors(n1, n2);
        const L = crease.length();
        if (L < 1e-6 || hits > 1) rem.set(0, 0, 0);
        else { crease.multiplyScalar(1 / L); const k = rem.dot(crease); rem.copy(crease).multiplyScalar(k); }
      }
      n1.copy(n2); hits++;
      a.copy(cpt);
      b.copy(cpt).add(rem);
      if (rem.lengthSq() < 1e-14) break;
    }
    p1.copy(a);
    return true;
  }

  function constrain(zoom, pan) {
    const P = camera.position, T = controls.target;
    const s = state();
    const mask = world.mask(s.v), life = s.life;
    let changed = false;
    // 1) cíl na povrchu: posun = kamera i cíl jedou po terénu, zoom = cíl dosedne na terén
    const dTx = T.x - T0.x, dTz = T.z - T0.z;
    const dT = Math.hypot(dTx, dTz);
    if (dT > 1e-7 && (pan || zoom)) {
      st.tgtH *= Math.exp(-dT / 3);
      const want = g(T.x, T.z) + st.tgtH;
      const dy = want - T.y;
      if (pan) P.y += dy;
      T.y = want;
      changed = true;
    }
    // 2) zoom: zastavit na přímce před tělesem nebo nad zemí
    if (zoom) {
      Praw.copy(P); Traw.copy(T);
      let k = 1;
      const h = world.sweep(P0, Praw, ORBIT_RADIUS, mask, life);
      if (h && !h.inside) k = Math.max(0, h.t - 1e-3);
      k = Math.min(k, terrainStop(P0, Praw, st.floor));
      if (k < 1) {
        P.lerpVectors(P0, Praw, k);
        T.lerpVectors(T0, Traw, k);
        if (dT > 1e-7) T.y = g(T.x, T.z) + st.tgtH;
        ev('zoomStop');
        changed = true;
      }
    } else if (P.distanceToSquared(P0) > 1e-12) {
      // 3) otáčení / posun: klouzat po tělesech
      Praw.copy(P);
      if (slide(P0, P, ORBIT_RADIUS, mask, life)) { ev('slide'); changed = true; }
    } else Praw.copy(P);
    let blocked = changed && P.distanceToSquared(Praw) > 1e-12;
    // 4) kdyby kamera už byla uvnitř (nová varianta, auta, automatizace): plynule ven
    if (world.pushOut(P, ORBIT_RADIUS, mask, life) > 0) {
      ev('pushOut'); changed = true; blocked = true;
      // zaklíněná mezi dvěma tělesy (vytlačení z jednoho vede do druhého): zůstat na poslední volné poloze
      if (penetration(P, mask, life) > 1e-4 && penetration(P0, mask, life) <= 1e-4) { P.copy(P0); ev('wedge'); }
    }
    // proti chvění v kouti: omezený pohyb, který by vracel předchozí omezený pohyb, se nepovolí (kamera stojí)
    dNow.subVectors(P, P0);
    if (blocked && prevC && dNow.dot(lastD) < 0 && dNow.lengthSq() < 0.0225 && penetration(P0, mask, life) <= 1e-4) {
      P.copy(P0); dNow.set(0, 0, 0); ev('hold'); changed = true;
    }
    prevC = blocked;
    if (dNow.lengthSq() > 1e-12) lastD.copy(dNow);
    // posun: když kameru zastaví těleso, zastaví se i cíl (pohled se při posunu neotáčí)
    if (pan && !zoom) {
      const cx = P.x - Praw.x, cz = P.z - Praw.z;
      if (cx * cx + cz * cz > 1e-12) { T.x += cx; T.z += cz; T.y = g(T.x, T.z) + st.tgtH; }
    }
    // 5) terén
    if (clearance(P) < st.floor - 1e-6) {
      liftOnSphere(P, T, st.floor);
      ev('lift');
      changed = true;
      // zvednutí po kouli nesmí skončit v tělese (např. pod převisem střechy): zůstat na poslední volné poloze
      if (penetration(P, mask, life) > 1e-4) {
        if (penetration(P0, mask, life) <= 1e-4 && clearance(P0) >= st.floor - 0.02) P.copy(P0);
        else { world.pushOut(P, ORBIT_RADIUS, mask, life); if (clearance(P) < st.floor) P.y = g(P.x, P.z) + st.floor; }
        ev('liftBlocked');
      }
    }
    // rohatky: minimální výška a sklon se jen zpřísňují k výchozím hodnotám
    st.floor = Math.min(ORBIT_MIN_H, Math.max(st.floor, clearance(P)));
    if (controls.maxPolarAngle > MAX_POLAR) {
      tmp.subVectors(P, T);
      const phi = Math.acos(THREE.MathUtils.clamp(tmp.y / (tmp.length() || 1), -1, 1));
      controls.maxPolarAngle = Math.max(MAX_POLAR, Math.min(controls.maxPolarAngle, phi + 0.005));
    }
    if (changed) camera.lookAt(T);
    return changed;
  }

  const raw = controls.update.bind(controls);
  // Dotyk: OrbitControls volá update() po každém pointermove zvlášť pro každý prst. Pinch a posun dvěma prsty
  // se tak rozpadnou na půlkroky tam a zpět (střed prstů, vzdálenost), které by se po krocích neodečetly:
  // omezení by zastavilo jen krok k zemi (kamera by ujížděla) a tlumení posunu by obraz rozkmitalo.
  // U dotyku se proto update() v obsluze události vynechá; OrbitControls vstupy jen sečte (_panOffset, _scale,
  // _sphericalDelta) a použije je i s omezením nejbližší volání ze smyčky snímků, ještě před vykreslením.
  const pend = { any: false };
  // Pinch: dotykové události chodí často řidčeji než snímky (pomalejší telefon, 120Hz displej) a OrbitControls
  // přiblížení netlumí, posun ano. Přiblížení z jedné události by skočilo naráz a tlumený posun by ho do další
  // události vracel (obraz cuká). Měřítko z dotyku se proto rozloží do několika snímků: za snímek se použije
  // PINCH_K ze zbytku (v logaritmu), zbytek počká. Zastavení zoomu u překážky zbytek zahodí.
  const PINCH_K = 0.35;
  let zRem = 1;
  const touchEvent = () => {
    const e = typeof window !== 'undefined' ? window.event : null;
    return !!e && (e.pointerType === 'touch' || (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent));
  };
  controls.update = function (dt) {
    if (!st.enabled) { zRem = 1; return raw(dt); }
    if (touchEvent()) { pend.any = true; return false; }
    const wasPend = pend.any;
    pend.any = false;
    if (controls._scale !== undefined) {
      if (wasPend && Math.abs(controls._scale - 1) > 1e-9) { zRem *= controls._scale; controls._scale = 1; }
      if (zRem !== 1) {
        const now = Math.abs(Math.log(zRem)) < 2e-3 ? zRem : Math.pow(zRem, PINCH_K);
        zRem /= now;
        if (Math.abs(zRem - 1) < 1e-9) zRem = 1;
        controls._scale *= now;
        if (controls.zoomToCursor) controls._performCursorZoom = true;
      }
    }
    // zoom jen při skutečné změně měřítka: posun dvěma prsty volá dolly s poměrem 1 a nastaví i _performCursorZoom
    const zoom = controls._scale !== undefined ? Math.abs(controls._scale - 1) > 1e-9 : false;
    const pan = !!(controls._panOffset && controls._panOffset.lengthSq() > 1e-14);
    P0.copy(camera.position); T0.copy(controls.target);
    const rawChanged = raw(dt);
    // OrbitControls hlásí změnu proti své poslední poloze (před naší korekcí): skutečný posun měřit tady
    const moved = rawChanged || wasPend || camera.position.distanceToSquared(P0) > 1e-12 || controls.target.distanceToSquared(T0) > 1e-12;
    const k = key();
    if (!moved && k === st.lastKey) { prevC = false; return false; }
    st.lastKey = k;
    frameEv = '';
    const t0 = performance.now();
    const changed = constrain(zoom, pan);
    if (zRem !== 1 && frameEv.includes('zoomStop')) zRem = 1;
    const ms = performance.now() - t0;
    st.frames++; st.ms += ms;
    if (ms > 0.5) st.slow++;
    if (ms > st.maxMs) { st.maxMs = ms; st.maxEv = frameEv.trim() || '-'; }
    if (changed && !moved) controls.dispatchEvent({ type: 'change' });
    return moved || changed;
  };

  const api = {
    get floor() { return st.floor; },
    get lastEvents() { return frameEv; },
    // Setrvačnost předchozího gesta nesmí posunout novou předvolbu nebo přerušit přelet.
    stopMotion() {
      pend.any = false; zRem = 1;
      controls._panOffset.set(0, 0, 0);
      controls._sphericalDelta.set(0, 0, 0);
      controls._scale = 1;
      controls._performCursorZoom = false;
    },
    // Kolečko a tlačítka se přičtou před společným krokem controls.update(dt).
    zoomBy(factor, cursor) {
      controls._scale *= factor;
      if (cursor) controls._updateZoomParameters(cursor.x, cursor.y);
    },
    // po předvolbě / přeletu: rohatky podle nové polohy
    reset() {
      const P = camera.position, T = controls.target;
      st.floor = Math.min(ORBIT_MIN_H, Math.max(0.05, clearance(P)));
      st.tgtH = THREE.MathUtils.clamp(T.y - g(T.x, T.z), 0, 60);
      tmp.subVectors(P, T);
      const phi = Math.acos(THREE.MathUtils.clamp(tmp.y / (tmp.length() || 1), -1, 1));
      controls.maxPolarAngle = Math.max(MAX_POLAR, phi + 0.005);
      st.lastKey = key();
      api.stopMotion();
      prevC = false; lastD.set(0, 0, 0);
    },
    // Cílová poloha předvolby / přeletu: ven z těles (aby se kamera na konci přeletu necukla).
    resolve(pos) {
      const s = state();
      return world.pushOut(pos, ORBIT_RADIUS, world.mask(s.v), s.life);
    },
    // Oblouk přeletu p0 → p1 (dráha = lerp + sin(πe)·arc nahoru): nad terénem a tělesy.
    flightArc(p0, p1, arc0, floor) {
      const s = state();
      const mask = world.mask(s.v);
      let arc = arc0;
      const N = Math.ceil(Math.min(120, 12 + p0.distanceTo(p1) / 3));
      for (let i = 1; i < N; i++) {
        const e = i / N;
        tmp.lerpVectors(p0, p1, e);
        let need = g(tmp.x, tmp.z) + floor;
        if (e > 0.06 && e < 0.94) {
          const top = world.topAt(tmp.x, tmp.z, ORBIT_RADIUS + 0.5, mask, s.life);
          if (top > -Infinity) need = Math.max(need, top + 1.5);
        }
        const req = need - tmp.y;
        if (req > 0) arc = Math.max(arc, req / Math.max(0.12, Math.sin(Math.PI * e)));
      }
      return Math.min(arc, 250);
    },
    // Pojistka během přeletu: terén a tělesa (klouzání z minulé polohy).
    guardFlight(prev, P, floor) {
      const s = state();
      let ch = false;
      if (slide(prev, P, ORBIT_RADIUS * 0.8, world.mask(s.v), s.life)) { ev('flightSlide'); ch = true; }
      const need = g(P.x, P.z) + floor;
      if (P.y < need) { P.y = need; ev('flightLift'); ch = true; }
      return ch;
    },
    stats() { return { frames: st.frames, avgMs: st.frames ? st.ms / st.frames : 0, maxMs: st.maxMs, slowFrames: st.slow, maxEv: st.maxEv, events: { ...st.events }, floor: st.floor, tgtH: st.tgtH, maxPolarDeg: THREE.MathUtils.radToDeg(controls.maxPolarAngle), solids: world.solids.length }; },
    resetStats() { st.frames = 0; st.ms = 0; st.maxMs = 0; st.slow = 0; st.maxEv = ''; st.events = {}; },
    set enabled(v) { st.enabled = !!v; },
    get enabled() { return st.enabled; },
  };
  return api;
}
