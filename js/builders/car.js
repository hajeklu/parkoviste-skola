// Osobní auta: karoserie loftovaná z příčných řezů (zaoblení, sklon oken, podběhy), kola s disky, světla, SPZ.
// Model: předek míří k −Z, vpravo +X, nahoru +Y; heading otáčí kolem Y.
import * as THREE from 'three';
import { getMaterial, makeCanvas, canvasTex, getQuality } from '../materials.js';
import { H, DEG, seeded } from './util.js';

// boční profil: horní obrys [x, z] (x od předního nárazníku), linie oken, rozvor, poloměr kola
const TYPES = {
  hatch: { L: 4.08, W: 1.78, wb: 2.6, fo: 0.82, R: 0.31, clr: 0.14, belt: [[1.2, 0.95], [3.9, 1.03]],
    top: [[0, 0.58], [0.08, 0.72], [0.4, 0.83], [0.95, 0.9], [1.27, 0.95], [1.95, 1.43], [2.4, 1.47], [3.45, 1.45], [3.85, 1.36], [4.02, 1.04], [4.08, 0.6]],
    ws: [1.3, 1.92], rw: [3.5, 3.96], side: [1.42, 3.7], bp: 2.42 },
  sedan: { L: 4.68, W: 1.82, wb: 2.74, fo: 0.9, R: 0.32, clr: 0.14, belt: [[1.4, 0.96], [4.0, 1.02]],
    top: [[0, 0.58], [0.08, 0.72], [0.45, 0.82], [1.05, 0.89], [1.42, 0.95], [2.15, 1.42], [2.6, 1.45], [3.25, 1.43], [3.88, 1.06], [4.5, 1.02], [4.64, 0.92], [4.68, 0.6]],
    ws: [1.46, 2.1], rw: [3.3, 3.85], side: [1.55, 3.55], bp: 2.6 },
  estate: { L: 4.7, W: 1.82, wb: 2.74, fo: 0.9, R: 0.32, clr: 0.14, belt: [[1.4, 0.96], [4.5, 1.03]],
    top: [[0, 0.58], [0.08, 0.72], [0.45, 0.82], [1.05, 0.89], [1.42, 0.95], [2.15, 1.44], [2.6, 1.48], [4.3, 1.45], [4.6, 1.34], [4.68, 1.0], [4.7, 0.6]],
    ws: [1.46, 2.1], rw: [4.35, 4.64], side: [1.55, 4.3], bp: 2.6 },
  suv: { L: 4.5, W: 1.86, wb: 2.68, fo: 0.88, R: 0.36, clr: 0.2, belt: [[1.35, 1.12], [4.1, 1.18]],
    top: [[0, 0.72], [0.1, 0.92], [0.5, 1.02], [1.0, 1.08], [1.35, 1.12], [2.0, 1.63], [2.5, 1.67], [3.95, 1.64], [4.35, 1.55], [4.47, 1.15], [4.5, 0.7]],
    ws: [1.4, 1.98], rw: [4.0, 4.4], side: [1.5, 4.05], bp: 2.5 },
  van: { L: 4.95, W: 1.95, wb: 3.0, fo: 0.92, R: 0.33, clr: 0.17, belt: [[0.75, 1.08], [4.9, 1.12]],
    top: [[0, 0.62], [0.1, 0.9], [0.45, 1.02], [0.75, 1.1], [1.45, 1.88], [1.8, 1.95], [4.85, 1.95], [4.95, 1.85], [4.95, 0.6]],
    ws: [0.8, 1.42], rw: [4.88, 4.93], side: [1.0, 2.6], bp: 1.75 },
};
const PALETTE = ['#a9adb1', '#b8bcc0', '#6f7478', '#4a4f55', '#3b3e42', '#ecece8', '#f1f1ee', '#e4e4e0', '#1b1c1e', '#141516', '#24324f', '#1e2a44', '#8f1d1d', '#2e4a35', '#5b4a3a', '#8a8d90'];

function interp(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (x <= b[0]) {
      // hladká interpolace (Catmull-Rom v y)
      const p0 = pts[Math.max(0, i - 1)], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const t = (x - a[0]) / ((b[0] - a[0]) || 1);
      const m1 = (b[1] - p0[1]) / ((b[0] - p0[0]) || 1) * (b[0] - a[0]) * 0.5, m2 = (p3[1] - a[1]) / ((p3[0] - a[0]) || 1) * (b[0] - a[0]) * 0.5;
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m2;
    }
  }
  return pts[pts.length - 1][1];
}

class Acc {
  constructor() { this.P = []; this.I = []; this.U = []; }
  tri(a, b, c, uv) { const n = this.P.length / 3; this.P.push(...a, ...b, ...c); this.U.push(...(uv || [0, 0, 1, 0, 1, 1])); this.I.push(n, n + 1, n + 2); }
  geom(g, m) {
    const gg = (g.index ? g.toNonIndexed() : g.clone()); if (m) gg.applyMatrix4(m);
    const p = gg.attributes.position, uv = gg.attributes.uv; const n = this.P.length / 3;
    for (let i = 0; i < p.count; i++) { this.P.push(p.getX(i), p.getY(i), p.getZ(i)); this.U.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); this.I.push(n + i); }
  }
}

const geoCache = new Map();
// vrací { body: BufferGeometry se skupinami [lak, sklo, plast], lamps: [přední, zadní, SPZ], T }
export function carGeometry(type) {
  if (geoCache.has(type)) return geoCache.get(type);
  const T = TYPES[type] || TYPES.hatch;
  const L = T.L, W = T.W;
  // stanice podél délky – hustší na koncích
  const st = [];
  const NS = 44;
  for (let i = 0; i <= NS; i++) { const u = i / NS; st.push(L * (0.5 - 0.5 * Math.cos(Math.PI * u))); }
  const axles = [T.fo, T.fo + T.wb];
  const Ra = T.R + 0.055;
  const hwAt = (x) => { const u = Math.abs(2 * x / L - 1); return W / 2 * Math.pow(Math.max(0, 1 - Math.pow(u, 7)), 1 / 7); };
  const bottomAt = (x) => {
    let b = T.clr + 0.04;
    if (x < 0.35) b += (0.35 - x) / 0.35 * 0.18; if (x > L - 0.35) b += (x - (L - 0.35)) / 0.35 * 0.16;
    for (const ax of axles) { const dx = x - ax; if (Math.abs(dx) < Ra) b = Math.max(b, T.R + Math.sqrt(Ra * Ra - dx * dx)); }
    return b;
  };
  const topAt = (x) => interp(T.top, x);
  const beltAt = (x) => Math.min(interp(T.belt, x), topAt(x));
  const rings = [];
  for (const x of st) {
    const hw = Math.max(0.0005, hwAt(x)), bot = Math.min(bottomAt(x), topAt(x) - 0.05), top = topAt(x), belt = Math.max(bot + 0.05, beltAt(x));
    const gh = Math.max(0, top - belt);
    const tf = Math.min(1, gh / 0.35);
    const tumble = 0.04 + 0.17 * tf;
    const k = [
      [hw * 0.95, bot],
      [hw, bot + (belt - bot) * 0.38],
      [hw * 0.985, belt - 0.025],
      [hw - 0.03, belt + 0.005],
      [Math.max(0.001, hw - tumble), belt + gh * 0.93],
      [Math.max(0.001, (hw - tumble) * 0.86), top],
      [0, top + 0.012 * tf],
    ];
    const ring = [];
    for (let j = 0; j < 7; j++) ring.push([-k[j][0], k[j][1]]);
    for (let j = 5; j >= 0; j--) ring.push([k[j][0], k[j][1]]);
    rings.push({ x, ring, hw, bot, top, belt, gh });
  }
  const paint = new Acc(), glass = new Acc(), trim = new Acc(), head = new Acc(), tail = new Acc(), plate = new Acc();
  const z = (x) => x - L / 2;
  const NR = rings[0].ring.length; // 13 bodů, 12 segmentů + dno
  for (let i = 0; i + 1 < rings.length; i++) {
    const A = rings[i], B = rings[i + 1];
    for (let j = 0; j < NR; j++) {
      const j2 = (j + 1) % NR;
      const a = [A.ring[j][0], A.ring[j][1], z(A.x)], b = [B.ring[j][0], B.ring[j][1], z(B.x)], c = [B.ring[j2][0], B.ring[j2][1], z(B.x)], d = [A.ring[j2][0], A.ring[j2][1], z(A.x)];
      const xm = (A.x + B.x) / 2, ym = (a[0] + b[0] + c[0] + d[0]) / 4, zm = (a[1] + b[1] + c[1] + d[1]) / 4;
      const hw = (A.hw + B.hw) / 2;
      let acc = paint;
      const seg = j; // 0..11 obvod, 12 = dno
      const gh = Math.min(A.gh, B.gh);
      if (seg === 12) acc = trim;
      else if ((seg === 3 || seg === 8) && gh > 0.12) {
        const inSide = xm > T.side[0] && xm < T.side[1];
        const bpil = Math.abs(xm - T.bp) < 0.06;
        acc = inSide && !bpil ? glass : (bpil ? trim : paint);
      } else if ((seg === 5 || seg === 6) && ((xm > T.ws[0] && xm < T.ws[1]) || (xm > T.rw[0] && xm < T.rw[1]))) acc = glass;
      else if ((seg === 4 || seg === 7) && ((xm > T.rw[0] && xm < T.rw[1]) && type === 'hatch')) acc = glass;
      // přední světla, maska, zadní světla, spodní plasty
      const front = xm < 0.32, rear = xm > L - 0.3;
      const hood = interp(T.top, 0.4);
      if (seg !== 12 && front && Math.abs(ym) > W * 0.22 && Math.abs(ym) < W * 0.47 && zm > hood - 0.17 && zm < hood - 0.03) acc = head;
      else if (seg !== 12 && front && Math.abs(ym) < W * 0.2 && zm > T.clr + 0.18 && zm < hood - 0.06) acc = trim;
      else if (seg !== 12 && (front || rear) && zm < T.clr + 0.16) acc = trim;
      else if (seg !== 12 && zm < T.clr + 0.12 && !front && !rear) acc = trim; // prahy
      acc.tri(a, b, c); acc.tri(a, c, d);
    }
  }
  // zrcátka, kliky, stěrače
  for (const s of [-1, 1]) {
    const x = T.ws[0] + 0.12; const r = rings.reduce((p, q) => Math.abs(q.x - x) < Math.abs(p.x - x) ? q : p);
    // pouzdro zrcátka (zploštělý elipsoid) na krátkém rameni u paty A-sloupku
    const mm = new THREE.Matrix4().compose(new THREE.Vector3(s * (r.hw + 0.085), r.belt + 0.075, z(x) + 0.02), new THREE.Quaternion(), new THREE.Vector3(0.075, 0.06, 0.1));
    paint.geom(new THREE.SphereGeometry(1, 10, 7), mm);
    trim.geom(new THREE.BoxGeometry(0.11, 0.03, 0.06), new THREE.Matrix4().makeTranslation(s * (r.hw + 0.0), r.belt + 0.045, z(x) + 0.03));
    for (const hx of [T.bp - 0.35, T.bp + 0.55]) {
      if (hx > T.side[1] + 0.2) continue;
      const rr = rings.reduce((p, q) => Math.abs(q.x - hx) < Math.abs(p.x - hx) ? q : p);
      trim.geom(new THREE.BoxGeometry(0.02, 0.03, 0.16), new THREE.Matrix4().makeTranslation(s * (rr.hw + 0.004), rr.belt - 0.07, z(hx)));
    }
  }
  // zadní svítilny: dva pruhy ~0,25 × 0,12 m v rozích zádě (přiléhají k povrchu karoserie, krátký přesah na bok)
  {
    const hW = W / 2;
    const zc = Math.min(beltAt(L - 0.15) - 0.1, interp(T.top, L - 0.15) - 0.16);
    const uOf = (x) => Math.abs(2 * x / L - 1);
    const ua = uOf(L - 0.1), ub = Math.pow(1 - Math.pow((hW - 0.26) / hW, 7), 1 / 7);
    // hustě navzorkovat obrys půdorysu a převzorkovat rovnoměrně po délce
    const dense = [];
    for (let k = 0; k <= 120; k++) { const u = ua + (ub - ua) * k / 120; dense.push([L / 2 * (1 + u), hW * Math.pow(Math.max(0, 1 - Math.pow(u, 7)), 1 / 7), u]); }
    const cum = [0]; for (let k = 1; k < dense.length; k++) cum.push(cum[k - 1] + Math.hypot(dense[k][0] - dense[k - 1][0], dense[k][1] - dense[k - 1][1]));
    const NSm = 12, smp = [];
    for (let k = 0, j = 0; k <= NSm; k++) { const sTarget = cum[cum.length - 1] * k / NSm; while (j < cum.length - 2 && cum[j + 1] < sTarget) j++; const t = (sTarget - cum[j]) / ((cum[j + 1] - cum[j]) || 1); smp.push(dense[j].map((v, q) => v + (dense[j + 1][q] - v) * t)); }
    for (const sd of [-1, 1]) {
      const col = smp.map(([x, y, u]) => {
        const nx = 7 * Math.pow(u, 6) * (2 / L), ny = 7 * Math.pow(y / hW, 6) / hW, nl = Math.hypot(nx, ny) || 1;
        const off = 0.006, yy = y * 0.992;
        const top = Math.min(zc + 0.06, interp(T.top, x) - 0.03, beltAt(x) - 0.015);
        return { x: x + nx / nl * off, y: yy + ny / nl * off, z0: zc - 0.06, z1: top };
      });
      for (let k = 0; k + 1 < col.length; k++) {
        const A = col[k], B = col[k + 1];
        if (A.z1 - A.z0 < 0.04 || B.z1 - B.z0 < 0.04) continue;
        const a = [sd * A.y, A.z0, z(A.x)], a2 = [sd * A.y, A.z1, z(A.x)], b = [sd * B.y, B.z0, z(B.x)], b2 = [sd * B.y, B.z1, z(B.x)];
        if (sd > 0) { tail.tri(a, a2, b); tail.tri(a2, b2, b); } else { tail.tri(a, b, a2); tail.tri(a2, b, b2); }
      }
    }
  }
  // SPZ vpředu a vzadu
  const plateW = 0.52, plateH = 0.11;
  for (const [x, dir] of [[0.012, -1], [L - 0.012, 1]]) {
    const r = rings.reduce((p, q) => Math.abs(q.x - x) < Math.abs(p.x - x) ? q : p);
    const zz = dir < 0 ? T.clr + 0.28 : (type === 'van' ? T.clr + 0.5 : r.belt - 0.32);
    const g = new THREE.PlaneGeometry(plateW, plateH); if (dir < 0) g.rotateY(Math.PI);
    plate.geom(g, new THREE.Matrix4().makeTranslation(0, Math.max(zz, T.clr + 0.22), z(x) + dir * 0.03));
  }
  const toGeo = (accs) => {
    const P = [], U = [], groups = []; let start = 0;
    for (const a of accs) { P.push(...a.P); U.push(...a.U); groups.push([start, a.P.length / 3]); start += a.P.length / 3; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    groups.forEach(([s, c], i) => g.addGroup(s, c, i));
    g.computeVertexNormals();
    return g;
  };
  // vyhlazené normály karoserie: sloučit vrcholy jen pro lak (sklo a plast ostře)
  const body = toGeo([paint, glass, trim]);
  smoothNormals(body, 0.6);
  const lamps = toGeo([head, tail, plate]);
  const res = { body, lamps, T };
  geoCache.set(type, res);
  return res;
}
// průměrování normál ve stejné pozici (s limitem úhlu) – hladký lak, ostré hrany zůstanou
function smoothNormals(g, cosLimit) {
  const p = g.attributes.position, n = g.attributes.normal; const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = Math.round(p.getX(i) * 1e4) + ',' + Math.round(p.getY(i) * 1e4) + ',' + Math.round(p.getZ(i) * 1e4);
    if (!map.has(k)) map.set(k, []); map.get(k).push(i);
  }
  const out = new Float32Array(n.array.length);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), s = new THREE.Vector3();
  for (const idx of map.values()) for (const i of idx) {
    a.fromBufferAttribute(n, i); s.set(0, 0, 0);
    for (const j of idx) { b.fromBufferAttribute(n, j); if (a.dot(b) > cosLimit) s.add(b); }
    s.normalize(); out[i * 3] = s.x; out[i * 3 + 1] = s.y; out[i * 3 + 2] = s.z;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

// kola: pneumatika (rotační profil) + disk s paprsky (textura)
let wheelGeo = null;
export function wheelGeometry() {
  if (wheelGeo) return wheelGeo;
  const R = 1, w = 0.66, rr = 0.68; // normalizováno na poloměr 1, šířka 205/R ≈ 0,66 R
  const prof = [];
  prof.push(new THREE.Vector2(rr * 0.98, -w / 2 + 0.02));
  prof.push(new THREE.Vector2(rr + 0.02, -w / 2));
  for (let k = 0; k <= 6; k++) { const a = -Math.PI / 2 + k / 6 * Math.PI / 2; prof.push(new THREE.Vector2(R - 0.12 + Math.cos(a) * 0.12, -w / 2 + 0.12 + Math.sin(a) * 0.12)); }
  for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI / 2; prof.push(new THREE.Vector2(R - 0.12 + Math.cos(a) * 0.12, w / 2 - 0.12 + Math.sin(a) * 0.12)); }
  prof.push(new THREE.Vector2(rr + 0.02, w / 2));
  prof.push(new THREE.Vector2(rr * 0.98, w / 2 - 0.02));
  const tire = new THREE.LatheGeometry(prof, 28);
  tire.rotateZ(Math.PI / 2); // osa kola = X
  // disk – vnější strana +X (zrcadlí se pro levou stranu měřítkem)
  const disc = new THREE.CircleGeometry(rr, 28); disc.rotateY(Math.PI / 2); disc.translate(w / 2 - 0.06, 0, 0);
  const inner = new THREE.CircleGeometry(rr, 20); inner.rotateY(-Math.PI / 2); inner.translate(-w / 2 + 0.05, 0, 0);
  wheelGeo = { tire, disc, inner };
  return wheelGeo;
}
let rimTex = null, plateTex = null;
function rimTexture() {
  if (rimTex) return rimTex;
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#1a1b1c'; g.fillRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2, R = S / 2;
  const grad = g.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
  grad.addColorStop(0, '#a9adb1'); grad.addColorStop(0.7, '#9a9ea2'); grad.addColorStop(1, '#7f8286'); // ráfek #9a9ea2 (dřív téměř bílý)
  g.fillStyle = grad; g.beginPath(); g.arc(cx, cy, R * 0.98, 0, 6.28); g.fill();
  g.fillStyle = '#16171a';
  for (let k = 0; k < 5; k++) { // otvory mezi paprsky
    const a0 = k / 5 * Math.PI * 2 + 0.2, a1 = a0 + Math.PI * 2 / 5 - 0.42;
    g.beginPath(); g.arc(cx, cy, R * 0.86, a0, a1); g.arc(cx, cy, R * 0.34, a1 - 0.08, a0 + 0.08, true); g.closePath(); g.fill();
  }
  g.fillStyle = '#8c9094'; g.beginPath(); g.arc(cx, cy, R * 0.2, 0, 6.28); g.fill();
  g.fillStyle = '#2a2b2d'; for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28; g.beginPath(); g.arc(cx + Math.cos(a) * R * 0.12, cy + Math.sin(a) * R * 0.12, R * 0.025, 0, 6.28); g.fill(); }
  rimTex = canvasTex(c);
  return rimTex;
}
// SPZ: atlas 4 × 8 různých značek (Liberecký kraj „L“, občas jiný kraj), stejný formát jako české RZ
const PLATE_COLS = 4, PLATE_ROWS = 8, PLATE_N = PLATE_COLS * PLATE_ROWS;
function plateText(r) {
  const reg = r() < 0.78 ? 'L' : 'LLUAHPSJ'[Math.floor(r() * 8)];
  const LET = 'ABCDEFHIJKLMNPRSTUVXYZ';
  const d = () => Math.floor(r() * 10);
  const second = r() < 0.45 ? LET[Math.floor(r() * LET.length)] : String(d());
  return `${1 + Math.floor(r() * 9)}${reg}${second} ${d()}${d()}${d()}${d()}`;
}
function plateTexture() {
  if (plateTex) return plateTex;
  const PW = 512, PH = 112;
  // nízká kvalita (telefon): poloviční rozlišení atlasu (1024 × 448 místo 2048 × 896, ≈ 2,4 MB místo 9,8 MB)
  const sc = getQuality() === 'low' ? 0.5 : 1;
  const c = makeCanvas(PW * PLATE_COLS * sc, PH * PLATE_ROWS * sc), g = c.getContext('2d');
  const r = seeded('spz-atlas');
  for (let k = 0; k < PLATE_N; k++) {
    const ox = (k % PLATE_COLS) * PW, oy = Math.floor(k / PLATE_COLS) * PH;
    g.save(); g.scale(sc, sc); g.translate(ox, oy);
    g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, PW, PH);
    g.fillStyle = '#123f99'; g.fillRect(0, 0, 50, PH);
    g.strokeStyle = '#222'; g.lineWidth = 4; g.strokeRect(2, 2, PW - 4, PH - 4);
    g.fillStyle = '#f3d21b'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28; g.beginPath(); g.arc(25 + Math.cos(a) * 14, 34 + Math.sin(a) * 14, 2.2, 0, 6.28); g.fill(); }
    g.fillStyle = '#fff'; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('CZ', 25, 92);
    g.fillStyle = '#111'; g.font = 'bold 84px "Arial Narrow", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(plateText(r), 285, 60);
    g.restore();
  }
  plateTex = canvasTex(c);
  return plateTex;
}
// index značky podle id auta (stabilní mezi načteními)
export function plateIndex(f) {
  if (Number.isInteger(f.plate_index)) return ((f.plate_index % PLATE_N) + PLATE_N) % PLATE_N;
  return Math.floor(seeded('spz|' + String(f.id || f.pos))() * PLATE_N);
}
// UV výřezu atlasu pro jednotlivé auto: přepočet UV skupiny SPZ v kopii geometrie světel
function lampsWithPlate(lamps, idx) {
  const g = lamps.clone();
  const grp = g.groups[2]; if (!grp) return g;
  const uv = g.attributes.uv;
  const col = idx % PLATE_COLS, row = Math.floor(idx / PLATE_COLS);
  for (let i = grp.start; i < grp.start + grp.count; i++) {
    uv.setXY(i, (uv.getX(i) + col) / PLATE_COLS, 1 - (row + 1 - uv.getY(i)) / PLATE_ROWS);
  }
  return g;
}
let lampMats = null;
export function lampMaterials() {
  if (lampMats) return lampMats;
  lampMats = [
    new THREE.MeshPhysicalMaterial({ color: 0xdfe6ea, roughness: 0.08, metalness: 0.6, clearcoat: 1, emissive: 0x222222 }),
    new THREE.MeshPhysicalMaterial({ color: 0x8a0c0c, roughness: 0.15, clearcoat: 1, emissive: 0x2a0000 }),
    new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.4 }),
  ];
  return lampMats;
}
// instancovaná auta: výřez atlasu SPZ podle instančního atributu aPlate
let lampMatsI = null;
function lampMaterialsInstanced() {
  if (lampMatsI) return lampMatsI;
  const base = lampMaterials();
  const pm = base[2].clone();
  pm.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPlate;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
{ float c = mod(aPlate, ${PLATE_COLS}.0), rw = floor(aPlate / ${PLATE_COLS}.0 + 0.001);
  vMapUv = vec2((vMapUv.x + c) / ${PLATE_COLS}.0, 1.0 - (rw + 1.0 - vMapUv.y) / ${PLATE_ROWS}.0); }
#endif`);
  };
  pm.customProgramCacheKey = () => 'plate-atlas';
  lampMatsI = [base[0], base[1], pm];
  return lampMatsI;
}
let bodyMatsShared = null;
// materiály karoserie pro instancování (barva přes instanceColor)
export function bodyMaterialsInstanced() {
  if (bodyMatsShared) return bodyMatsShared;
  bodyMatsShared = [getMaterial('car-paint', '#ffffff'), getMaterial('glass-car'), getMaterial('plastic', '#151618')];
  return bodyMatsShared;
}
export function rimMaterial() { return getMaterial('rim') || null; }
let rimMat = null;
export function rimMat_() {
  if (rimMat) return rimMat;
  rimMat = new THREE.MeshStandardMaterial({ map: rimTexture(), metalness: 0.8, roughness: 0.35 });
  return rimMat;
}

export function carColor(f) {
  if (f.color) return f.color;
  const r = seeded(String(f.id || f.pos));
  return PALETTE[Math.floor(r() * PALETTE.length)];
}
export function carPlacement(f) {
  const p = f.pos; const ground = (p.length > 2 && Number.isFinite(p[2])) ? p[2] : H(p[0], p[1]);
  return { x: p[0], y: ground, z: -p[1], ry: -(f.heading || 0) * DEG };
}
// lokální matice kol (vůči autu)
export function wheelMatrices(T) {
  const out = [];
  const xs = T.W / 2 - 0.13 - T.R * 0.33; // kola zapuštěná do podběhu (o 3 cm víc než dřív)
  for (const zc of [T.fo - T.L / 2, T.fo + T.wb - T.L / 2]) for (const s of [-1, 1]) {
    // levá kola otočená o 180° (ne zrcadlená – zachová orientaci ploch)
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s < 0 ? Math.PI : 0);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(s * xs, T.R, zc), q, new THREE.Vector3(T.R, T.R, T.R));
    out.push(m);
  }
  return out;
}

export function buildCar(f) {
  if (!f.pos) return null;
  const type = TYPES[f.type] ? f.type : 'hatch';
  const { body, lamps, T } = carGeometry(type);
  const grp = new THREE.Group();
  const paint = getMaterial('car-paint', carColor(f));
  const bm = new THREE.Mesh(body, [paint, getMaterial('glass-car'), getMaterial('plastic', '#151618')]);
  bm.castShadow = true; bm.receiveShadow = true; grp.add(bm);
  const lm = new THREE.Mesh(lampsWithPlate(lamps, plateIndex(f)), lampMaterials()); grp.add(lm);
  const wg = wheelGeometry();
  for (const m of wheelMatrices(T)) {
    const t = new THREE.Mesh(wg.tire, getMaterial('rubber')); t.applyMatrix4(m); t.castShadow = true; grp.add(t);
    const d = new THREE.Mesh(wg.disc, rimMat_()); d.applyMatrix4(m); grp.add(d);
    const ii = new THREE.Mesh(wg.inner, getMaterial('rubber')); ii.applyMatrix4(m); grp.add(ii);
  }
  const pl = carPlacement(f);
  grp.position.set(pl.x, pl.y, pl.z); grp.rotation.y = pl.ry;
  return grp;
}

// instancovaná auta pro buildLayer: vrací { group, proxies[] }
export function buildCarsInstanced(features) {
  const byType = new Map();
  for (const f of features) { const t = TYPES[f.type] ? f.type : 'hatch'; if (!byType.has(t)) byType.set(t, []); byType.get(t).push(f); }
  const group = new THREE.Group();
  const proxies = [];
  const wg = wheelGeometry();
  const nW = features.length * 4;
  const tires = new THREE.InstancedMesh(wg.tire, getMaterial('rubber'), nW);
  const discs = new THREE.InstancedMesh(wg.disc, rimMat_(), nW);
  const inners = new THREE.InstancedMesh(wg.inner, getMaterial('rubber'), nW);
  tires.castShadow = true;
  let wi = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const allMeshes = [];
  for (const [type, list] of byType) {
    const { body, lamps, T } = carGeometry(type);
    const bodyI = new THREE.InstancedMesh(body, bodyMaterialsInstanced(), list.length);
    const lampG = new THREE.BufferGeometry();
    for (const n of Object.keys(lamps.attributes)) lampG.setAttribute(n, lamps.attributes[n]);
    for (const gr of lamps.groups) lampG.addGroup(gr.start, gr.count, gr.materialIndex);
    const aPlate = new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1);
    lampG.setAttribute('aPlate', aPlate);
    // sousední auta dostanou různé značky: posun od hashe id, kolize se řeší dalším volným indexem
    const used = new Set();
    list.forEach((f, i) => { let k = plateIndex(f); for (let t = 0; t < PLATE_N && used.has(k); t++) k = (k + 1) % PLATE_N; used.add(k); if (used.size >= PLATE_N) used.clear(); aPlate.array[i] = k; });
    const lampI = new THREE.InstancedMesh(lampG, lampMaterialsInstanced(), list.length);
    bodyI.castShadow = true; bodyI.receiveShadow = true;
    bodyI.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
    const wm = wheelMatrices(T);
    list.forEach((f, i) => {
      const pl = carPlacement(f);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pl.ry);
      m.compose(new THREE.Vector3(pl.x, pl.y, pl.z), q, one);
      const carM = m.clone();
      bodyI.setMatrixAt(i, carM); lampI.setMatrixAt(i, carM);
      bodyI.setColorAt(i, new THREE.Color(carColor(f)));
      const wIdx = [];
      for (const w of wm) { const mm = carM.clone().multiply(w); tires.setMatrixAt(wi, mm); discs.setMatrixAt(wi, mm); inners.setMatrixAt(wi, mm); wIdx.push([wi, mm]); wi++; }
      // zástupný objekt: skrytí přes visible / odebrání z rodiče
      const proxy = new THREE.Object3D();
      proxy.position.set(pl.x, pl.y, pl.z);
      proxy.userData = { id: f.id, kind: 'car', instanced: true, layer: f.layer, note: f.note };
      const apply = (vis) => {
        bodyI.setMatrixAt(i, vis ? carM : zero); lampI.setMatrixAt(i, vis ? carM : zero);
        for (const [k, mm] of wIdx) { tires.setMatrixAt(k, vis ? mm : zero); discs.setMatrixAt(k, vis ? mm : zero); inners.setMatrixAt(k, vis ? mm : zero); }
        for (const im of [bodyI, lampI, tires, discs, inners]) im.instanceMatrix.needsUpdate = true;
      };
      let visible = true;
      Object.defineProperty(proxy, 'visible', { get: () => visible, set: (v) => { if (v !== visible) { visible = v; apply(v); } }, configurable: true });
      proxy.addEventListener('removed', () => apply(false));
      proxy.addEventListener('added', () => apply(visible));
      proxies.push(proxy);
    });
    bodyI.instanceColor.needsUpdate = true;
    bodyI.computeBoundingSphere(); lampI.computeBoundingSphere();
    group.add(bodyI, lampI);
    allMeshes.push(bodyI, lampI);
  }
  tires.count = discs.count = inners.count = wi;
  for (const im of [tires, discs, inners]) im.computeBoundingSphere();
  group.add(tires, discs, inners);
  return { group, proxies };
}
