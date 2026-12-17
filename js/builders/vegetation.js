// Stromy a keře: procedurální větvení (kmen, větve) + shluky listů z alfa karet s kreslenou texturou.
// Hromadné stromy (kind "trees") jsou instancované: blízko detailní šablony, dál „chomáče“ (low-poly koruny).
import * as THREE from 'three';
import { getMaterial, makeCanvas, canvasTex, mulberry32, textures, getQuality, getSurfaceMaterial } from '../materials.js';
import { H, seeded, DEG, cleanRing, pointInRing, ringArea, centroid, mergeGeometries, state } from './util.js';

// ====================================================================== textury listů (atlas 2×2)
function hsl(h, s, l, a = 1) { return `hsla(${h},${s}%,${l}%,${a})`; }
function rr(r, a, b) { return a + (b - a) * r(); }

function drawLeaf(g, x, y, len, wid, ang, col, dark, r, shape = 'ovate') {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.fillStyle = col;
  g.beginPath(); g.moveTo(0, 0);
  if (shape === 'long') { g.bezierCurveTo(len * 0.2, -wid, len * 0.8, -wid, len, 0); g.bezierCurveTo(len * 0.8, wid, len * 0.2, wid, 0, 0); }
  else if (shape === 'tri') { g.bezierCurveTo(len * 0.05, -wid * 1.1, len * 0.5, -wid * 0.9, len, 0); g.bezierCurveTo(len * 0.5, wid * 0.9, len * 0.05, wid * 1.1, 0, 0); }
  else { g.bezierCurveTo(len * 0.15, -wid * 1.05, len * 0.7, -wid * 0.95, len, 0); g.bezierCurveTo(len * 0.7, wid * 0.95, len * 0.15, wid * 1.05, 0, 0); }
  g.fill();
  // stinná polovina listu
  g.fillStyle = dark;
  g.beginPath(); g.moveTo(0, 0);
  if (shape === 'long') g.bezierCurveTo(len * 0.2, wid, len * 0.8, wid, len, 0);
  else g.bezierCurveTo(len * 0.15, wid * 1.05, len * 0.7, wid * 0.95, len, 0);
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(20,30,10,0.35)'; g.lineWidth = Math.max(0.8, wid * 0.09);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.92, 0); g.stroke();
  g.restore();
}

const PAL = {
  deciduous: { h: [76, 104], s: [34, 52], l: [17, 34], len: [30, 44], wr: 0.42, n: 210, shape: 'ovate' },
  young: { h: [80, 98], s: [40, 55], l: [24, 38], len: [26, 36], wr: 0.42, n: 170, shape: 'ovate' },
  fruit: { h: [78, 96], s: [24, 38], l: [22, 34], len: [30, 40], wr: 0.45, n: 190, shape: 'ovate' },
  birch: { h: [68, 84], s: [42, 58], l: [26, 40], len: [18, 24], wr: 0.62, n: 260, shape: 'tri' },
  hedge: { h: [84, 100], s: [36, 52], l: [18, 30], len: [16, 22], wr: 0.5, n: 520, shape: 'ovate' },
  generic: { h: [80, 100], s: [30, 46], l: [18, 32], len: [22, 30], wr: 0.45, n: 330, shape: 'ovate' },
  rhododendron: { h: [98, 120], s: [22, 38], l: [9, 18], len: [58, 80], wr: 0.44, n: 0, shape: 'ovate' },
};

const atlasCache = new Map();
function foliageAtlas(kind, flower) {
  const key = kind + '|' + (flower || '');
  if (atlasCache.has(key)) return atlasCache.get(key);
  const S = getQuality() === 'low' ? 256 : 512;
  const c = makeCanvas(S * 2, S * 2), g = c.getContext('2d');
  const r = mulberry32(atlasCache.size * 97 + kind.length * 13 + 5);
  const k = S / 512;
  for (let q = 0; q < 4; q++) {
    const ox = (q % 2) * S, oy = Math.floor(q / 2) * S;
    g.save(); g.beginPath(); g.rect(ox + 2, oy + 2, S - 4, S - 4); g.clip();
    if (kind === 'conifer') drawSpruceBranch(g, ox, oy, S, r);
    else if (kind === 'larch') drawLarchBranch(g, ox, oy, S, r);
    else if (kind === 'rhododendron') drawRhodo(g, ox, oy, S, r, flower && q < 2 ? flower : null);
    else if (kind === 'birch') drawBirch(g, ox, oy, S, r);
    else drawBroadleaf(g, ox, oy, S, r, PAL[kind] || PAL.deciduous, kind === 'hedge');
    g.restore();
  }
  const t = canvasTex(c);
  t.premultiplyAlpha = false;
  atlasCache.set(key, t);
  return t;
}
function drawBroadleaf(g, ox, oy, S, r, P, dense) {
  const cx = ox + S / 2, cy = oy + S / 2, k = S / 512;
  // větvičky
  const twigs = [];
  const nt = dense ? 0 : 5;
  for (let i = 0; i < nt; i++) {
    const a = i / nt * Math.PI * 2 + r() * 0.8;
    const L = S * rr(r, 0.28, 0.42);
    const pts = [[cx + Math.cos(a) * S * 0.05, cy + Math.sin(a) * S * 0.05]];
    let x = pts[0][0], y = pts[0][1], aa = a;
    for (let s = 0; s < 6; s++) { aa += (r() - 0.5) * 0.5; x += Math.cos(aa) * L / 6; y += Math.sin(aa) * L / 6; pts.push([x, y]); }
    twigs.push(pts);
    g.strokeStyle = 'rgba(70,52,34,1)'; g.lineCap = 'round';
    for (let s = 1; s < pts.length; s++) { g.lineWidth = (4 - s * 0.5) * k; g.beginPath(); g.moveTo(pts[s - 1][0], pts[s - 1][1]); g.lineTo(pts[s][0], pts[s][1]); g.stroke(); }
  }
  const n = Math.round(P.n * (dense ? 1 : 1.35));
  const leaves = [];
  for (let i = 0; i < n; i++) {
    let x, y, a;
    if (twigs.length && r() < 0.75) {
      const t = twigs[Math.floor(r() * twigs.length)]; const s = 1 + Math.floor(r() * (t.length - 1));
      const p = t[s], q = t[s - 1]; const ta = Math.atan2(p[1] - q[1], p[0] - q[0]);
      x = p[0] + (r() - 0.5) * 8 * k; y = p[1] + (r() - 0.5) * 8 * k;
      a = ta + (r() < 0.5 ? 1 : -1) * rr(r, 0.5, 1.2);
    } else {
      // náhodně v kruhu (hustší uprostřed)
      const rad = Math.sqrt(r()) * S * (dense ? 0.47 : 0.45), an = r() * Math.PI * 2;
      x = cx + Math.cos(an) * rad; y = cy + Math.sin(an) * rad;
      a = an + (r() - 0.5) * 1.6;
    }
    const len = rr(r, P.len[0], P.len[1]) * k * (dense ? 1 : 1.15);
    // listy ven z kruhu ořízneme měkce – vynechat
    if (Math.hypot(x + Math.cos(a) * len - cx, y + Math.sin(a) * len - cy) > S * 0.49) continue;
    const hh = rr(r, P.h[0], P.h[1]), ss = rr(r, P.s[0], P.s[1]), ll = rr(r, P.l[0], P.l[1]);
    leaves.push([x, y, len, len * P.wr * rr(r, 0.85, 1.15), a, hh, ss, ll]);
  }
  leaves.sort((p, q) => p[7] - q[7]); // tmavší (vnitřní) dřív
  for (const L of leaves) drawLeaf(g, L[0], L[1], L[2], L[3] / 2, L[4], hsl(L[5], L[6], L[7] + 6), hsl(L[5] + 4, L[6], L[7]), r, P.shape);
}
function drawBirch(g, ox, oy, S, r) {
  const k = S / 512, P = PAL.birch;
  const strands = 7;
  for (let i = 0; i < strands; i++) {
    let x = ox + S * (0.15 + 0.7 * i / (strands - 1)) + (r() - 0.5) * 30 * k, y = oy + S * 0.06;
    let a = Math.PI / 2 + (r() - 0.5) * 0.6;
    const pts = [[x, y]];
    const L = S * rr(r, 0.7, 0.9);
    for (let s = 0; s < 14; s++) { a += (r() - 0.5) * 0.25; x += Math.cos(a) * L / 14; y += Math.sin(a) * L / 14; pts.push([x, y]); }
    g.strokeStyle = 'rgba(60,45,35,1)'; g.lineWidth = 1.6 * k; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts) g.lineTo(p[0], p[1]); g.stroke();
    for (let s = 1; s < pts.length; s++) {
      for (let m = 0; m < 3; m++) {
        const p = pts[s]; const side = (s + m) % 2 ? 1 : -1;
        const len = rr(r, P.len[0], P.len[1]) * k;
        drawLeaf(g, p[0], p[1], len, len * P.wr / 2, Math.PI / 2 + side * rr(r, 0.4, 1.1), hsl(rr(r, P.h[0], P.h[1]), rr(r, P.s[0], P.s[1]), rr(r, P.l[0], P.l[1]) + 6), hsl(rr(r, P.h[0], P.h[1]), 50, rr(r, P.l[0], P.l[1])), r, 'tri');
      }
    }
  }
}
function drawSpruceBranch(g, ox, oy, S, r) {
  const k = S / 512;
  const x0 = ox + 8 * k, y0 = oy + S / 2, x1 = ox + S - 10 * k;
  const axis = (t) => [x0 + (x1 - x0) * t, y0 + Math.sin(t * 3) * 6 * k];
  const needles = (ax, ay, bx, by, wid, dens) => {
    const L = Math.hypot(bx - ax, by - ay); const n = Math.round(L / (2.2 * k) * dens);
    const a = Math.atan2(by - ay, bx - ax);
    for (let i = 0; i < n; i++) {
      const t = i / n; const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      const w = wid * (1 - t * 0.6);
      for (const sd of [-1, 1]) {
        const na = a + sd * rr(r, 0.6, 1.25);
        const ll = w * rr(r, 0.6, 1.0);
        g.strokeStyle = hsl(rr(r, 108, 132), rr(r, 18, 34), rr(r, 12, 27));
        g.lineWidth = 1.5 * k;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(na) * ll, y + Math.sin(na) * ll); g.stroke();
      }
    }
  };
  // boční větvičky
  const side = [];
  for (let t = 0.06; t < 0.95; t += rr(r, 0.06, 0.1)) {
    const [ax, ay] = axis(t);
    const lenMax = S * 0.36 * (1 - t * 0.75);
    for (const sd of [-1, 1]) {
      const a = sd * rr(r, 0.55, 0.9);
      const L = lenMax * rr(r, 0.7, 1.0);
      side.push([ax, ay, ax + Math.cos(a) * L, ay + Math.sin(a) * L]);
    }
  }
  g.strokeStyle = '#4a3424'; g.lineCap = 'round';
  g.lineWidth = 5 * k; g.beginPath(); g.moveTo(x0, y0); for (let t = 0; t <= 1; t += 0.05) { const p = axis(t); g.lineTo(p[0], p[1]); } g.stroke();
  for (const s of side) { g.lineWidth = 2.5 * k; g.beginPath(); g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); g.stroke(); }
  for (const s of side) needles(s[0], s[1], s[2], s[3], 16 * k, 1);
  for (let t = 0; t < 1; t += 0.02) { const a = axis(t), b = axis(t + 0.02); needles(a[0], a[1], b[0], b[1], 18 * k, 1); }
}
// modřín: převislé větvičky hustě obsypané chomáčky měkkého světle zeleného jehličí (#8fb35a); mezi větvičkami
// zůstávají mezery, takže koruna je průhledná, ale zelená (tenké čáry by se mipmapami ztratily)
function drawLarchBranch(g, ox, oy, S, r) {
  const k = S / 512;
  const x0 = ox + 8 * k, y0 = oy + S * 0.28, x1 = ox + S - 10 * k;
  const axis = (t) => [x0 + (x1 - x0) * t, y0 + t * t * S * 0.12];
  const tuft = (x, y, sc) => {
    const n = 11 + Math.floor(r() * 6), a0 = r() * 6.28;
    g.fillStyle = hsl(rr(r, 80, 92), rr(r, 26, 36), rr(r, 24, 32));
    g.beginPath(); g.arc(x, y, 3.2 * k * sc, 0, 6.28); g.fill();
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * 6.28 + rr(r, -0.2, 0.2), L = rr(r, 10, 18) * k * sc;
      g.strokeStyle = hsl(rr(r, 76, 94), rr(r, 28, 40), rr(r, 32, 47));
      g.lineWidth = 2.2 * k;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L * 0.85); g.stroke();
    }
  };
  g.lineCap = 'round';
  g.strokeStyle = '#5e4636'; g.lineWidth = 3.6 * k;
  g.beginPath(); for (let t = 0; t <= 1.0001; t += 0.05) { const p = axis(t); t === 0 ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1]); } g.stroke();
  const twigs = [];
  for (let t = 0.04; t < 0.96; t += rr(r, 0.06, 0.1)) {
    const [ax, ay] = axis(t);
    const L = S * rr(r, 0.24, 0.46) * (1 - t * 0.3);
    const a = Math.PI / 2 - rr(r, 0.15, 0.7);
    const bx = ax + Math.cos(a) * L * 0.5, by = ay + Math.sin(a) * L * 0.5;
    const ex = bx + Math.cos(a + 0.3) * L * 0.5, ey = by + Math.sin(a + 0.3) * L * 0.5;
    twigs.push([ax, ay, bx, by, ex, ey]);
    if (r() < 0.55) { const a2 = -rr(r, 0.25, 0.8), L2 = L * rr(r, 0.3, 0.5); twigs.push([ax, ay, ax + Math.cos(a2) * L2 * 0.5, ay + Math.sin(a2) * L2 * 0.5, ax + Math.cos(a2 + 0.3) * L2, ay + Math.sin(a2 + 0.3) * L2]); }
  }
  g.strokeStyle = '#6e5240';
  for (const [ax, ay, bx, by, ex, ey] of twigs) { g.lineWidth = 2 * k; g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(bx, by, ex, ey); g.stroke(); }
  for (const [ax, ay, bx, by, ex, ey] of twigs) {
    const len = Math.hypot(ex - ax, ey - ay), n = Math.max(4, Math.round(len / (13 * k)));
    for (let i = 1; i <= n; i++) {
      const t = i / n, it = 1 - t;
      const x = it * it * ax + 2 * it * t * bx + t * t * ex, y = it * it * ay + 2 * it * t * by + t * t * ey;
      if (r() < 0.72) tuft(x + rr(r, -3, 3) * k, y + rr(r, -3, 3) * k, 1.0 - t * 0.3);
    }
  }
  for (let t = 0.03; t < 1; t += rr(r, 0.045, 0.08)) { const p = axis(t); tuft(p[0], p[1] + rr(r, -4, 4) * k, 0.95); }
}
function drawRhodo(g, ox, oy, S, r, flower) {
  // růžice velkých kožovitých listů na koncích větviček, květenství jako kulovité hrozny
  const k = S / 512, P = PAL.rhododendron;
  const centers = [];
  for (let i = 0; i < 17; i++) {
    const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * S * 0.36;
    centers.push([ox + S / 2 + Math.cos(a) * rad, oy + S / 2 + Math.sin(a) * rad]);
  }
  centers.sort((p, q) => p[1] - q[1]);
  for (const [cx, cy] of centers) {
    const n = 8 + Math.floor(r() * 4); const a0 = r() * 6.28;
    for (let j = 0; j < n; j++) {
      const len = rr(r, P.len[0], P.len[1]) * k;
      const ll = rr(r, P.l[0], P.l[1]);
      drawLeaf(g, cx + (r() - 0.5) * 10 * k, cy + (r() - 0.5) * 10 * k, len, len * P.wr / 2, a0 + j / n * 6.28 + (r() - 0.5) * 0.5, hsl(rr(r, P.h[0], P.h[1]), rr(r, P.s[0], P.s[1]), ll + 10), hsl(rr(r, P.h[0], P.h[1]), 34, ll + 2), r, 'ovate');
    }
  }
  if (flower) {
    const fc = new THREE.Color(flower); const hslc = {}; fc.getHSL(hslc);
    const H0 = hslc.h * 360, S0 = Math.min(62, Math.max(30, hslc.s * 80)), L0 = Math.min(66, Math.max(40, hslc.l * 100 + 8));
    for (const [cx, cy] of centers) {
      if (r() < 0.45) continue;
      const nf = 10 + Math.floor(r() * 6), tr = rr(r, 22, 30) * k;
      for (let j = 0; j < nf; j++) {
        const a = r() * 6.28, d = Math.sqrt(r()) * tr;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, fr = rr(r, 8, 11) * k;
        g.fillStyle = hsl(H0 + rr(r, -5, 5), S0, L0 + rr(r, -10, 6));
        g.beginPath();
        for (let p = 0; p < 5; p++) { const pa = p / 5 * 6.28 + a; g.ellipse(x + Math.cos(pa) * fr * 0.4, y + Math.sin(pa) * fr * 0.4, fr * 0.55, fr * 0.45, pa, 0, 6.28); }
        g.fill();
        g.fillStyle = hsl(H0 + 8, S0, L0 - 20); g.beginPath(); g.arc(x, y, fr * 0.18, 0, 6.28); g.fill();
      }
    }
  }
}

// ====================================================================== materiály
const foliageMats = new Map();
export function foliageMaterial(kind, flower) {
  const key = kind + '|' + (flower || '');
  if (foliageMats.has(key)) return foliageMats.get(key);
  const m = new THREE.MeshStandardMaterial({
    map: foliageAtlas(kind, flower), alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true,
    roughness: kind === 'rhododendron' ? 0.55 : 0.86, metalness: 0, envMapIntensity: 0.7,
  });
  // stejná normála pro obě strany karty (koruna se stínuje jako objem)
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.06;');
  };
  m.customProgramCacheKey = () => 'foliage1';
  m.shadowSide = THREE.DoubleSide;
  foliageMats.set(key, m);
  return m;
}
function barkMaterial(kind) { return getMaterial('bark', kind === 'birch' ? 'birch' : kind === 'conifer' ? 'spruce' : kind === 'larch' ? 'larch' : 'deciduous'); }

// ---------------------------------------------------------------- prolnutí LOD (dither)
// Instance blízko hranice detailu se kreslí detailně i billboardem; atribut aFade (0..1 = podíl detailu)
// vybere podle šumu v obrazovce, který pixel patří kterému (bez průhlednosti a třídění).
// keep = 'below': pixel zůstane, když šum < aFade (detail); 'above': když šum >= aFade (billboard).
const DITHER_GLSL = 'fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))';
export function addFade(sh, keep) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
  const test = keep === 'below' ? 'if (vFade < 0.999 && _dn >= vFade) discard;' : 'if (vFade > 0.001 && _dn < vFade) discard;';
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vFade;')
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n{ float _dn = ${DITHER_GLSL}; ${test} }`);
}
const fadeMats = new Map();
// kopie materiálu pro instancované stromy s prolínáním (originál zůstává pro jednotlivé stromy a keře)
function fadeMaterial(base, key) {
  if (fadeMats.has(key)) return fadeMats.get(key);
  const m = base.clone();
  const prev = base.onBeforeCompile, prevKey = base.customProgramCacheKey ? base.customProgramCacheKey() : '';
  m.onBeforeCompile = (sh, r) => { if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev.call(m, sh, r); addFade(sh, 'below'); };
  m.customProgramCacheKey = () => prevKey + '|fade-below';
  m.userData = { ...base.userData, noCollapse: true };
  fadeMats.set(key, m);
  return m;
}
function fadeDepthMaterial(map, alphaTest, key) {
  if (fadeMats.has('d:' + key)) return fadeMats.get('d:' + key);
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest });
  m.onBeforeCompile = (sh) => addFade(sh, 'below');
  m.customProgramCacheKey = () => 'depth-fade-below';
  fadeMats.set('d:' + key, m);
  return m;
}

// ====================================================================== akumulátor geometrie
class Acc {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  get n() { return this.P.length / 3; }
  geometry(color = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setIndex(this.I);
    g.computeBoundingSphere();
    return g;
  }
}
const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
// trubka po bodech s poloměry (paralelní přenos rámce)
function tube(acc, pts, rads, seg) {
  const base = acc.n;
  let prevN = null; let v = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    _t.subVectors(b, a).normalize();
    if (!prevN) { _n.set(1, 0, 0); if (Math.abs(_t.x) > 0.9) _n.set(0, 0, 1); _n.sub(_t.clone().multiplyScalar(_n.dot(_t))).normalize(); }
    else { _n.copy(prevN).sub(_t.clone().multiplyScalar(prevN.dot(_t))).normalize(); }
    prevN = _n.clone();
    _b.crossVectors(_t, _n);
    if (i > 0) v += pts[i].distanceTo(pts[i - 1]);
    const r = rads[i];
    const circ = Math.max(0.15, 2 * Math.PI * r);
    for (let k = 0; k <= seg; k++) {
      const an = k / seg * Math.PI * 2;
      _d.copy(_n).multiplyScalar(Math.cos(an)).addScaledVector(_b, Math.sin(an));
      acc.P.push(pts[i].x + _d.x * r, pts[i].y + _d.y * r, pts[i].z + _d.z * r);
      acc.N.push(_d.x, _d.y, _d.z);
      acc.U.push(k / seg * circ, v);
      acc.C.push(1, 1, 1);
    }
  }
  const ring = seg + 1;
  // pořadí vrcholů tak, aby líc trojúhelníků mířil ven (dřív mířil dovnitř: z FrontSide materiálu byla vidět
  // vnitřní strana odvrácené stěny s normálami ven a kmen se stínoval obráceně)
  for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k < seg; k++) {
    const a = base + i * ring + k, b = a + ring, c = b + 1, d = a + 1;
    acc.I.push(a, d, b, b, d, c);
  }
}
// karta: střed, normála, natočení v rovině, velikost, kvadrant atlasu, barva/AO, normála pro světlo
const _u = new THREE.Vector3(), _w = new THREE.Vector3();
function card(acc, c, nrm, rot, sx, sy, q, col, lightN, anchor = 'center') {
  // základní báze roviny karty
  _u.set(0, 1, 0); if (Math.abs(nrm.y) > 0.95) _u.set(1, 0, 0);
  _w.crossVectors(_u, nrm).normalize(); _u.crossVectors(nrm, _w).normalize();
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const ax = _w.clone().multiplyScalar(cr).addScaledVector(_u, sr), ay = _w.clone().multiplyScalar(-sr).addScaledVector(_u, cr);
  const u0 = (q % 2) * 0.5, v0 = 0.5 - Math.floor(q / 2) * 0.5;
  const base = acc.n;
  const corners = anchor === 'left' ? [[0, -0.5], [1, -0.5], [1, 0.5], [0, 0.5]] : [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let k = 0; k < 4; k++) {
    const [px, py] = corners[k];
    acc.P.push(c.x + ax.x * px * sx + ay.x * py * sy, c.y + ax.y * px * sx + ay.y * py * sy, c.z + ax.z * px * sx + ay.z * py * sy);
    acc.N.push(lightN.x, lightN.y, lightN.z);
    acc.U.push(u0 + uvs[k][0] * 0.5, v0 + uvs[k][1] * 0.5);
    acc.C.push(col[0], col[1], col[2]);
  }
  acc.I.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

// ====================================================================== generátor listnatého stromu
function randDir(r) { const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z); return new THREE.Vector3(s * Math.cos(a), z, s * Math.sin(a)); }

// kořenový náběh kmene: rotační plocha od −0,15 m do hf, poloměr = kmen × (1 + 0,6 × (1 − y/hf)² × lalok(θ))
function rootFlare(acc, c, rAt, hf, r, seg) {
  const nl = 5 + Math.floor(r() * 2), ph = r() * Math.PI * 2;
  const amp = []; for (let i = 0; i < nl; i++) amp.push(rr(r, 0.65, 1.0));
  const lobe = (th) => {
    const u = ((th - ph) / (Math.PI * 2) * nl % nl + nl) % nl, i = Math.floor(u), fr = u - i;
    const c2 = 0.5 + 0.5 * Math.cos(fr * Math.PI * 2);
    return Math.pow(c2, 1.5) * (fr < 0.5 ? amp[i] : amp[(i + 1) % nl]);
  };
  const R = (th, y) => rAt(y) * (1.012 + 0.6 * Math.pow(1 - Math.min(1, Math.max(0, y / hf)), 2) * lobe(th));
  // stejná parametrizace jako tube(): úhel od +X, bod (cos, −sin), u = úhel × obvod v dané výšce, v = výška
  const P = (th, y) => { const rr2 = R(th, y); return new THREE.Vector3(c.x + Math.cos(th) * rr2, y, c.z - Math.sin(th) * rr2); };
  const ys = [-0.15, 0, 0.05, 0.12, 0.21, 0.32, 0.45].filter(y => y < hf - 0.02).concat([hf]);
  const base = acc.n;
  const T = new THREE.Vector3(), U = new THREE.Vector3(), N = new THREE.Vector3();
  for (const y of ys) {
    const circ = Math.max(0.15, 2 * Math.PI * rAt(y));
    for (let k = 0; k <= seg; k++) {
      const th = k / seg * Math.PI * 2, p = P(th, y);
      T.subVectors(P(th + 0.01, y), P(th - 0.01, y)); U.subVectors(P(th, y + 0.01), P(th, y - 0.01));
      N.crossVectors(T, U).normalize();
      if (N.x * (p.x - c.x) + N.z * (p.z - c.z) < 0) N.negate();
      acc.P.push(p.x, p.y, p.z); acc.N.push(N.x, N.y, N.z); acc.U.push(k / seg * circ, y); acc.C.push(1, 1, 1);
    }
  }
  const ring = seg + 1;
  for (let j = 0; j + 1 < ys.length; j++) for (let k = 0; k < seg; k++) {
    const a = base + j * ring + k, b = a + ring, c2 = b + 1, d = a + 1;
    acc.I.push(a, d, b, b, d, c2);
  }
}

export function genBroadleaf(o) {
  const r = seeded(o.seed || 1);
  const kind = o.kind || 'deciduous';
  const h = o.h, cb = Math.min(o.cb, h * 0.8), ch = h - cb;
  const cr = o.cr, ry = ch / 2, cy = cb + ry;
  const center = new THREE.Vector3(0, cy, 0);
  const low = o.low;
  // lite (jednotlivé stromy na nízké kvalitě): méně segmentů kůry a bez větviček ke shlukům listí; listí i náhoda jako u plné kvality
  const lite = low || o.lite;
  // laloky koruny
  const lobes = []; const nl = 5 + Math.floor(r() * 4);
  for (let i = 0; i < nl; i++) { const d = randDir(r); d.y = Math.abs(d.y) * 0.7 + 0.1; d.normalize(); lobes.push([d, rr(r, 0.1, 0.28)]); }
  const env = (dir) => { let s = 0.9; for (const [d, w] of lobes) s += w * Math.pow(Math.max(0, dir.dot(d)), 3); return s; };
  const shell = (dir, f) => new THREE.Vector3(dir.x * cr * f, cy + dir.y * ry * f, dir.z * cr * f);
  const wood = new Acc(), leaf = new Acc();
  const r0 = o.trunkR || Math.min(0.45, 0.012 * h + 0.03) * (kind === 'birch' ? 0.65 : kind === 'young' ? 0.25 : 1);
  // kmen
  const lean = new THREE.Vector3(rr(r, -1, 1), 0, rr(r, -1, 1)).multiplyScalar(kind === 'birch' ? 0.05 * h : 0.015 * h);
  const trunkTop = cb + ch * (kind === 'birch' || kind === 'young' ? 0.78 : kind === 'fruit' ? 0.12 : 0.38);
  const tp = [], trd = [];
  const nseg = 8;
  for (let i = 0; i <= nseg; i++) {
    const t = i / nseg; const y = trunkTop * t;
    tp.push(new THREE.Vector3(lean.x * t * t + Math.sin(t * 5 + r()) * 0.02 * h * 0.1, y, lean.z * t * t));
    trd.push(r0 * (1 - t * 0.45) * (t < 0.08 ? 1.25 - t * 3 : 1));
  }
  tube(wood, tp, trd, lite ? 6 : 9);
  // kořenový náběh: jedna uzavřená rotační plocha s 5–6 laloky (u země až 1,6× poloměr kmene), kůra a UV jako kmen
  if (!low && kind !== 'young') {
    const segH = trunkTop / nseg;
    const rAt = (y) => { const f = Math.max(0, y) / segH; const i = Math.min(nseg - 1, Math.floor(f)); return trd[i] + (trd[i + 1] - trd[i]) * (f - i); };
    rootFlare(wood, tp[0], rAt, Math.min(0.6, trunkTop * 0.5), r, lite ? 10 : 18);
  }
  // hlavní větve
  const limbs = [];
  const nLimb = kind === 'fruit' ? 4 : kind === 'birch' ? 6 : kind === 'young' ? 5 : 5;
  for (let i = 0; i < nLimb; i++) {
    const t = nLimb === 1 ? 1 : i / (nLimb - 1);
    const sy = kind === 'fruit' ? trunkTop : cb * 0.95 + (trunkTop - cb * 0.95) * t;
    const start = new THREE.Vector3(lean.x * (sy / trunkTop) ** 2, sy, lean.z * (sy / trunkTop) ** 2);
    const az = i / nLimb * Math.PI * 2 + rr(r, -0.4, 0.4);
    const el = (kind === 'birch' ? rr(r, 58, 75) : kind === 'fruit' ? rr(r, 25, 45) : kind === 'young' ? rr(r, 45, 65) : rr(r, 35, 62)) * DEG;
    const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    // průsečík s obálkou (0.78)
    const f = 0.78;
    const A = (dir.x / cr) ** 2 + (dir.y / ry) ** 2 + (dir.z / cr) ** 2;
    const B = 2 * (start.x * dir.x / cr ** 2 + (start.y - cy) * dir.y / ry ** 2 + start.z * dir.z / cr ** 2);
    const C = (start.x / cr) ** 2 + ((start.y - cy) / ry) ** 2 + (start.z / cr) ** 2 - f * f;
    const disc = B * B - 4 * A * C;
    const L = disc > 0 ? Math.max(0.3, (-B + Math.sqrt(disc)) / (2 * A)) : cr * 0.6;
    const end = start.clone().addScaledVector(dir, L);
    const mid = start.clone().addScaledVector(dir, L * 0.5); mid.y += L * 0.08; mid.x += rr(r, -1, 1) * L * 0.08; mid.z += rr(r, -1, 1) * L * 0.08;
    const pts = [start, start.clone().lerp(mid, 0.5), mid, mid.clone().lerp(end, 0.5), end];
    const lr = r0 * (kind === 'birch' ? 0.4 : 0.55);
    tube(wood, pts, [lr, lr * 0.8, lr * 0.6, lr * 0.42, lr * 0.25], lite ? 4 : 6);
    limbs.push({ pts, dir, lr });
  }
  // vrcholový výhon
  if (kind !== 'fruit') {
    const tt = tp[tp.length - 1];
    const top = new THREE.Vector3(tt.x + rr(r, -0.3, 0.3), cb + ch * 0.92, tt.z + rr(r, -0.3, 0.3));
    tube(wood, [tt, tt.clone().lerp(top, 0.5), top], [trd[trd.length - 1], trd[trd.length - 1] * 0.5, 0.01], lite ? 4 : 6);
    limbs.push({ pts: [tt, tt.clone().lerp(top, 0.5), top], dir: new THREE.Vector3(0, 1, 0), lr: trd[trd.length - 1] * 0.6 });
  }
  // shluky listí
  const shellArea = 4 * Math.PI * ((cr * cr + 2 * cr * ry) / 3);
  const cs = o.cardSize || Math.max(0.35, Math.min(1.3, (kind === 'birch' ? 0.28 : 0.34) * Math.max(cr, ry * 0.8)));
  const dens = (o.density || (kind === 'birch' ? 3.4 : kind === 'young' ? 2.6 : kind === 'fruit' ? 4.2 : 5.2)) * (low ? 0.75 : 1);
  const nCards = Math.max(12, Math.round(dens * shellArea / (cs * cs)));
  const perClump = kind === 'young' ? 3 : 7;
  const nClump = Math.max(4, Math.round(nCards / perClump));
  const dirs = [];
  for (let i = 0; i < nClump; i++) {
    let d = randDir(r);
    if (d.y < -0.55 && r() < 0.7) d.y = -d.y * 0.5; // méně listí zespodu
    d.normalize();
    const f = env(d) * rr(r, 0.7, 0.95);
    const cpos = shell(d, f);
    dirs.push([d, cpos]);
    // větvička z nejbližší hlavní větve
    let best = null, bd = -9;
    for (const L of limbs) { const ld = L.pts[L.pts.length - 1].clone().sub(center).normalize(); const s = ld.dot(d); if (s > bd) { bd = s; best = L; } }
    if (best && !low) {
      const sIdx = 1 + Math.floor(r() * (best.pts.length - 2));
      if (!lite) {
        const s0 = best.pts[sIdx].clone();
        const e = s0.clone().lerp(cpos, 0.9);
        const m = s0.clone().lerp(e, 0.5); m.y += 0.1 * cs;
        tube(wood, [s0, m, e], [best.lr * 0.35, best.lr * 0.2, 0.008], 4);
      }
    }
  }
  const tint = o.tint || [1, 1, 1];
  for (const [d, cpos] of dirs) {
    const ct = [tint[0] * rr(r, 0.88, 1.08), tint[1] * rr(r, 0.9, 1.08), tint[2] * rr(r, 0.85, 1.1)];
    for (let k = 0; k < perClump; k++) {
      const p = cpos.clone().add(randDir(r).multiplyScalar(cs * 0.45 * r()));
      const rel = new THREE.Vector3((p.x) / cr, (p.y - cy) / ry, p.z / cr);
      const radial = Math.min(1.2, rel.length());
      const out = rel.clone().normalize(); out.y += 0.25; out.normalize();
      let nrm = out.clone().multiplyScalar(0.7).add(randDir(r).multiplyScalar(0.9)).normalize();
      if (kind === 'birch') { nrm.y *= 0.3; nrm.normalize(); }
      const ao = 0.5 + 0.5 * Math.min(1, radial * radial) * (0.78 + 0.22 * Math.min(1, (p.y - cb) / ch * 1.6));
      const sz = cs * rr(r, 0.8, 1.2);
      card(leaf, p, nrm, r() * Math.PI * 2, sz, sz, Math.floor(r() * 4), [ao * ct[0], ao * ct[1], ao * ct[2]], out);
    }
  }
  // vnitřní výplň (tmavší)
  const nIn = Math.round(nCards * (kind === 'birch' ? 0.1 : 0.22));
  for (let i = 0; i < nIn; i++) {
    const d = randDir(r); const p = shell(d, rr(r, 0.35, 0.65));
    const out = d.clone(); out.y += 0.2; out.normalize();
    card(leaf, p, randDir(r), r() * 6.28, cs, cs, Math.floor(r() * 4), [0.42 * tint[0], 0.45 * tint[1], 0.42 * tint[2]], out);
  }
  // ovoce (jen jako tečky v textuře by nestačily – malé koule)
  const res = { wood: wood.geometry(false), leaves: leaf.geometry(true), kind };
  return res;
}

// ====================================================================== smrk
export function genConifer(o) {
  const r = seeded(o.seed || 1);
  const h = o.h, cb = Math.max(0.3, Math.min(o.cb ?? h * 0.12, h * 0.6)), cr = o.cr || h * 0.2;
  const low = o.low;
  const wood = new Acc(), leaf = new Acc();
  const r0 = Math.min(0.4, 0.011 * h + 0.04);
  const tp = [], trd = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; tp.push(new THREE.Vector3(Math.sin(t * 4 + r()) * 0.03, h * t, Math.cos(t * 3) * 0.03)); trd.push(r0 * (1 - t * 0.97) * (t < 0.05 ? 1.2 : 1)); }
  tube(wood, tp, trd, low ? 6 : 8);
  // suché větvičky pod korunou
  if (!low) for (let y = 0.8; y < cb; y += 0.35) for (let k = 0; k < 3; k++) {
    const a = r() * 6.28, L = rr(r, 0.3, 0.9);
    tube(wood, [new THREE.Vector3(0, y, 0), new THREE.Vector3(Math.cos(a) * L, y - L * 0.25, Math.sin(a) * L)], [0.015, 0.004], 3);
  }
  const step = low ? 0.6 : 0.42;
  const tint = o.tint || [1, 1, 1];
  for (let y = cb; y < h - 0.2; y += step * rr(r, 0.8, 1.2)) {
    const t = (y - cb) / (h - cb);
    const L = cr * Math.pow(1 - t, 0.95) * rr(r, 0.85, 1.1) + 0.25;
    const nb = low ? 6 : 7 + Math.floor(r() * 3);
    const a0 = r() * 6.28;
    for (let i = 0; i < nb; i++) {
      const az = a0 + i / nb * Math.PI * 2 + rr(r, -0.25, 0.25);
      const droop = (t < 0.5 ? rr(r, -22, -8) : rr(r, -5, 15)) * DEG;
      const dir = new THREE.Vector3(Math.cos(droop) * Math.cos(az), Math.sin(droop), Math.cos(droop) * Math.sin(az));
      const s0 = new THREE.Vector3(0, y, 0);
      // větev končí uvnitř jehličí a sleduje průvěs karty (dřív trčela za kartu jako holý prut)
      if (!low && L > 0.6) {
        const Lc = L * 1.05, at = (fr) => s0.clone().addScaledVector(dir, fr * Lc).add(new THREE.Vector3(0, -fr * fr * Lc * 0.12, 0));
        tube(wood, [s0, at(0.3), at(0.62)], [Math.min(0.04, r0 * 0.25 * (1 - t) + 0.01), Math.min(0.025, r0 * 0.14 * (1 - t) + 0.007), 0.005], 3);
      }
      const ao = 0.45 + 0.55 * Math.min(1, t * 0.6 + 0.4);
      const col = [ao * tint[0] * rr(r, 0.9, 1.05), ao * tint[1] * rr(r, 0.92, 1.05), ao * tint[2] * rr(r, 0.9, 1.08)];
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      // vodorovná karta (větev shora) + šikmá (silueta z boku)
      const up = new THREE.Vector3().crossVectors(side, dir).normalize(); if (up.y < 0) up.negate();
      const out = new THREE.Vector3(dir.x, 0.35, dir.z).normalize();
      const W = L * 0.72;
      const q = Math.floor(r() * 4);
      cardAlong(leaf, s0, dir, up, L * 1.05, W, q, col, out);
      const tilt = up.clone().applyAxisAngle(dir, rr(r, 0.9, 1.3) * (r() < 0.5 ? 1 : -1));
      cardAlong(leaf, s0, dir, tilt, L * 1.0, W * 0.85, (q + 1) % 4, col.map(c => c * 0.92), out);
    }
  }
  // špička
  cardAlong(leaf, new THREE.Vector3(0, h - 1.0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 1.1, 0.45, 0, [1, 1, 1], new THREE.Vector3(0, 1, 0));
  cardAlong(leaf, new THREE.Vector3(0, h - 1.0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), 1.1, 0.45, 1, [1, 1, 1], new THREE.Vector3(0, 1, 0));
  return { wood: wood.geometry(false), leaves: leaf.geometry(true), kind: 'conifer' };
}
// ====================================================================== modřín
// Řídká světlá koruna: rovný kmen až do špičky, méně větví (≈ 0,4× smrku) skloněných o 10–20° dolů s převisem
// na konci, na nich vodorovné a převislé karty s chomáčky jehličí – korunou je vidět.
export function genLarch(o) {
  const r = seeded(o.seed || 1);
  const h = o.h, cb = Math.max(0.5, Math.min(o.cb ?? h * 0.15, h * 0.6)), cr = o.cr || h * 0.22;
  const low = o.low;
  const wood = new Acc(), leaf = new Acc();
  const r0 = Math.min(0.35, 0.011 * h + 0.04);
  const tp = [], trd = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; tp.push(new THREE.Vector3(Math.sin(t * 3 + 0.4) * 0.06 * t, h * t, Math.cos(t * 2.5) * 0.04 * t)); trd.push(r0 * (1 - t * 0.95) * (t < 0.05 ? 1.2 : 1)); }
  tube(wood, tp, trd, low ? 6 : 8);
  const trunkAt = (y) => { const f = Math.min(10, Math.max(0, y / h * 10)); const i = Math.min(9, Math.floor(f)); return tp[i].clone().lerp(tp[i + 1], f - i); };
  // pahýly suchých větví pod korunou
  if (!low) for (let y = 1.2; y < cb; y += 0.5) if (r() < 0.6) {
    const a = r() * 6.28, L = rr(r, 0.2, 0.6), s0 = trunkAt(y);
    tube(wood, [s0, s0.clone().add(new THREE.Vector3(Math.cos(a) * L, -L * 0.2, Math.sin(a) * L))], [0.018, 0.005], 3);
  }
  const tint = o.tint || [1, 1, 1];
  const step = low ? 0.8 : 0.58;
  for (let y = cb; y < h - 0.5; y += step * rr(r, 0.8, 1.25)) {
    const t = (y - cb) / (h - cb);
    const nb = 3 + Math.floor(r() * 3);
    const a0 = r() * 6.28;
    for (let i = 0; i < nb; i++) {
      const L = cr * Math.pow(1 - t, 0.85) * rr(r, 0.7, 1.1) + 0.3;
      const az = a0 + i / nb * Math.PI * 2 + rr(r, -0.5, 0.5);
      const pitch = (t > 0.75 ? rr(r, -5, 12) : -rr(r, 10, 20)) * DEG;
      const dir = new THREE.Vector3(Math.cos(pitch) * Math.cos(az), Math.sin(pitch), Math.cos(pitch) * Math.sin(az));
      const s0 = trunkAt(y);
      // osa větve s převisem na konci
      const at = (fr) => s0.clone().addScaledVector(dir, fr * L).add(new THREE.Vector3(0, -Math.pow(fr, 2.5) * L * 0.22, 0));
      if (!low) tube(wood, [s0, at(0.3), at(0.55), at(0.78)], [Math.min(0.035, r0 * 0.2 * (1 - t) + 0.01), Math.min(0.022, r0 * 0.12 * (1 - t) + 0.007), 0.006, 0.003], 3);
      const ao = 0.72 + 0.28 * Math.min(1, t * 0.6 + 0.4);
      const col = [ao * tint[0] * rr(r, 0.92, 1.06), ao * tint[1] * rr(r, 0.94, 1.06), ao * tint[2] * rr(r, 0.9, 1.08)];
      const out = new THREE.Vector3(dir.x, 0.35, dir.z).normalize();
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      // vodorovná karta podél větve (pohled shora a zdola)
      const up = new THREE.Vector3().crossVectors(side, dir).normalize(); if (up.y < 0) up.negate();
      const q = Math.floor(r() * 4);
      cardAlong(leaf, at(0.06), at(1).sub(at(0.06)).normalize(), up.clone().applyAxisAngle(dir, rr(r, -0.35, 0.35)), L * 1.0, L * 0.7, q, col, out);
      if (r() < 0.5) cardAlong(leaf, at(0.2), at(1).sub(at(0.2)).normalize(), up.clone().applyAxisAngle(dir, rr(r, 0.9, 1.3) * (r() < 0.5 ? 1 : -1)), L * 0.75, L * 0.45, (q + 2) % 4, col.map(c => c * 0.93), out);
      // převislé větvičky pod větví (svislá karta, osa míří dolů a ven)
      if (L > 0.9 && r() < 0.65) {
        const pm = at(rr(r, 0.45, 0.75));
        // rovina karty: svisle dolů × podél větve (normála = vodorovná kolmice k větvi)
        const dn = new THREE.Vector3(dir.x * 0.15, -1, dir.z * 0.15).normalize();
        cardAlong(leaf, pm, dn, side, Math.min(1.5, L * 0.5), L * 0.6, (q + 1) % 4, col.map(c => c * 0.95), out);
      }
    }
  }
  // špička
  cardAlong(leaf, new THREE.Vector3(tp[10].x, h - 0.9, tp[10].z), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 1.0, 0.5, 0, [1, 1, 1], new THREE.Vector3(0, 1, 0));
  cardAlong(leaf, new THREE.Vector3(tp[10].x, h - 0.9, tp[10].z), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), 1.0, 0.5, 1, [1, 1, 1], new THREE.Vector3(0, 1, 0));
  return { wood: wood.geometry(false), leaves: leaf.geometry(true), kind: 'larch' };
}
// karta ukotvená levým okrajem v s0, osa dir, normála nrm
function cardAlong(acc, s0, dir, nrm, L, W, q, col, lightN) {
  const side = new THREE.Vector3().crossVectors(nrm, dir).normalize();
  const u0 = (q % 2) * 0.5, v0 = 0.5 - Math.floor(q / 2) * 0.5;
  const base = acc.n;
  const pts = [[0, -0.5], [1, -0.5], [1, 0.5], [0, 0.5]];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let k = 0; k < 4; k++) {
    const p = s0.clone().addScaledVector(dir, pts[k][0] * L).addScaledVector(side, pts[k][1] * W);
    // mírný průvěs ke špičce
    p.y -= pts[k][0] * pts[k][0] * L * 0.12;
    acc.P.push(p.x, p.y, p.z); acc.N.push(lightN.x, lightN.y, lightN.z);
    acc.U.push(u0 + uvs[k][0] * 0.5, v0 + uvs[k][1] * 0.5); acc.C.push(col[0], col[1], col[2]);
  }
  acc.I.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

// ====================================================================== keř (polokoule z karet)
export function genShrub(o) {
  const r = seeded(o.seed || 1);
  const h = o.h, rad = o.r;
  const leaf = new Acc(), wood = new Acc();
  const cy = h * 0.42, ry = h * 0.58;
  const cs = o.cardSize || Math.max(0.28, Math.min(0.7, rad * 0.45));
  const area = 2 * Math.PI * ((rad * rad + 2 * rad * ry) / 3) * 1.2;
  const n = Math.max(10, Math.round((o.density || 5.5) * area / (cs * cs)));
  for (let i = 0; i < 5; i++) { const a = r() * 6.28; tube(wood, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * rad * 0.5, h * 0.6, Math.sin(a) * rad * 0.5)], [0.025, 0.008], 4); }
  const lobes = []; for (let i = 0; i < 5; i++) { const d = randDir(r); d.y = Math.abs(d.y); lobes.push([d.normalize(), rr(r, 0.08, 0.2)]); }
  for (let i = 0; i < n; i++) {
    const d = randDir(r); if (d.y < -0.2) d.y = -d.y * 0.3; d.normalize();
    let e = 0.92; for (const [ld, w] of lobes) e += w * Math.pow(Math.max(0, d.dot(ld)), 3);
    const f = e * rr(r, 0.78, 1.04);
    const p = new THREE.Vector3(d.x * rad * f, Math.max(0.08, cy + d.y * ry * f), d.z * rad * f);
    const out = d.clone(); out.y += 0.3; out.normalize();
    const nrm = out.clone().multiplyScalar(0.8).add(randDir(r).multiplyScalar(0.6)).normalize();
    const ao = 0.55 + 0.45 * Math.min(1, p.y / h * 1.4);
    card(leaf, p, nrm, r() * 6.28, cs * rr(r, 0.85, 1.15), cs * rr(r, 0.85, 1.15), Math.floor(r() * 4), [ao, ao, ao], out);
  }
  // vnitřní výplň z tmavších karet (místo neprůhledného jádra, které bylo zblízka vidět jako koule)
  const nIn = Math.round(n * (o.inner ?? 0));
  for (let i = 0; i < nIn; i++) {
    const d = randDir(r); if (d.y < -0.1) d.y = -d.y * 0.4; d.normalize();
    const f = rr(r, 0.3, 0.72);
    const p = new THREE.Vector3(d.x * rad * f, Math.max(0.12, cy + d.y * ry * f), d.z * rad * f);
    const out = d.clone(); out.y += 0.35; out.normalize();
    const ao = rr(r, 0.36, 0.5) * (0.8 + 0.2 * Math.min(1, p.y / h * 1.5));
    card(leaf, p, randDir(r), r() * 6.28, cs * rr(r, 0.9, 1.2), cs * rr(r, 0.9, 1.2), Math.floor(r() * 4), [ao, ao * 1.02, ao], out);
  }
  // větve od země k vnitřní výplni
  if (o.inner) for (let i = 0; i < 4; i++) {
    const a = r() * 6.28, L = rad * rr(r, 0.35, 0.6);
    const m = new THREE.Vector3(Math.cos(a) * L * 0.4, h * 0.25, Math.sin(a) * L * 0.4), e = new THREE.Vector3(Math.cos(a) * L, h * rr(r, 0.45, 0.65), Math.sin(a) * L);
    tube(wood, [new THREE.Vector3(Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04), m, e], [0.035, 0.025, 0.01], 5);
  }
  return { wood: wood.geometry(false), leaves: leaf.geometry(true) };
}

// ====================================================================== stavba jednotlivých prvků
const SPECIES_CODE = ['deciduous', 'conifer', 'birch', 'shrub'];
function speciesOf(f) { return f.species || 'deciduous'; }

export function buildTree(f) {
  const pos = f.pos; if (!pos) return null;
  const sp = speciesOf(f);
  const h = f.height || (sp === 'young' ? 3 : 12);
  const seed = f.seed ?? hashId(f.id || (pos[0] * 1000 + pos[1]));
  let gen;
  const grp = new THREE.Group();
  const ground = (pos.length > 2 && Number.isFinite(pos[2])) ? pos[2] : H(pos[0], pos[1]);
  if (sp === 'conifer') {
    gen = genConifer({ h, cr: f.crown_r || h * 0.2, cb: f.crown_base ?? h * 0.1, seed });
  } else if (sp === 'larch') {
    gen = genLarch({ h, cr: f.crown_r || h * 0.22, cb: f.crown_base ?? h * 0.15, seed, tint: f.tint });
  } else {
    const kind = sp === 'young' ? 'young' : sp === 'birch' ? 'birch' : sp === 'fruit' ? 'fruit' : 'deciduous';
    const cr = f.crown_r || (kind === 'young' ? 0.7 : kind === 'birch' ? h * 0.2 : kind === 'fruit' ? h * 0.45 : h * 0.33);
    const cb = f.crown_base ?? (kind === 'young' ? h * 0.6 : kind === 'fruit' ? Math.min(1.4, h * 0.3) : kind === 'birch' ? h * 0.35 : h * 0.3);
    gen = genBroadleaf({ h, cr, cb, seed, kind, tint: f.tint, lite: getQuality() === 'low' });
  }
  const leafKind = sp === 'conifer' ? 'conifer' : sp === 'larch' ? 'larch' : sp === 'birch' ? 'birch' : sp === 'fruit' ? 'fruit' : sp === 'young' ? 'young' : 'deciduous';
  const w = new THREE.Mesh(gen.wood, barkMaterial(sp)); w.castShadow = true; w.receiveShadow = true;
  const l = new THREE.Mesh(gen.leaves, foliageMaterial(leafKind)); l.castShadow = true; l.receiveShadow = true;
  grp.add(w, l);
  if (sp === 'young') grp.add(youngExtras(seed));
  if (sp === 'fruit' && f.fruits !== false) grp.add(fruits(gen.leaves, seed));
  grp.position.set(pos[0], ground, -pos[1]);
  grp.rotation.y = (seed % 628) / 100;
  return grp;
}
function hashId(s) { s = String(s); let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// kůly, úvazky a kruh mulče u mladého stromu
function youngExtras(seed) {
  const r = seeded(seed + 7);
  const grp = new THREE.Group();
  const wood = getMaterial('wood', '#b08a5c');
  const geos = [];
  const R = 0.32, Hs = 2.0;
  const ang0 = r() * 6.28;
  const tops = [];
  for (let i = 0; i < 3; i++) {
    const a = ang0 + i * Math.PI * 2 / 3;
    const g = new THREE.CylinderGeometry(0.035, 0.035, Hs + 0.5, 8); g.translate(Math.cos(a) * R, (Hs + 0.5) / 2 - 0.5, Math.sin(a) * R);
    geos.push(g); tops.push([Math.cos(a) * R, Math.sin(a) * R]);
  }
  // příčky (půlkulatina) a úvazky
  for (let i = 0; i < 3; i++) {
    const a = tops[i], b = tops[(i + 1) % 3]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const y of [Hs - 0.15, 0.35]) {
      const g = new THREE.BoxGeometry(L + 0.1, 0.05, 0.03); g.rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0])); g.translate((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2); geos.push(g);
    }
    const tie = new THREE.BoxGeometry(R, 0.03, 0.012); tie.translate(R / 2, 0, 0); tie.rotateY(-Math.atan2(a[1], a[0])); tie.translate(0, 1.2, 0); geos.push(tie);
  }
  const m = new THREE.Mesh(mergeGeometries(geos.map(g => g.index ? g.toNonIndexed() : g)), wood); m.castShadow = true; m.receiveShadow = true; grp.add(m);
  const jute = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 10), getMaterial('matte', '#a58a5a')); jute.position.y = 1.2; grp.add(jute);
  // mulč
  const mulch = new THREE.Mesh(new THREE.CircleGeometry(0.62, 28), getSurfaceMaterial('bark').top);
  mulch.rotation.x = -Math.PI / 2; mulch.position.y = 0.035;
  const uv = mulch.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.24, uv.getY(i) * 1.24);
  mulch.receiveShadow = true; grp.add(mulch);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.03, 4, 32), getMaterial('soil')); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.02; rim.scale.z = 0.6; grp.add(rim);
  return grp;
}
function fruits(leafGeo, seed) {
  const r = seeded(seed + 3);
  const pos = leafGeo.attributes.position; const n = Math.min(40, Math.floor(pos.count / 24));
  const g = new THREE.SphereGeometry(0.04, 6, 5);
  const m = new THREE.InstancedMesh(g, getMaterial('paint', '#b8342a'), n);
  const mat = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { const k = Math.floor(r() * pos.count); mat.makeTranslation(pos.getX(k), pos.getY(k) - 0.05, pos.getZ(k)); m.setMatrixAt(i, mat); }
  m.castShadow = false;
  return m;
}

export function buildShrub(f) {
  const sp = f.species || 'generic';
  const seed = f.seed ?? hashId(f.id || 'shrub');
  if (f.polygon && (sp === 'hedge' || f.polygon.length >= 3)) return buildHedge(f, seed);
  const pos = f.pos; if (!pos) return null;
  const h = f.height || (sp === 'rhododendron' ? 1.8 : 1.2);
  const rad = f.r || h * 0.8;
  const gen = genShrub({ h, r: rad, seed, cardSize: sp === 'rhododendron' ? Math.min(0.75, Math.max(0.4, rad * 0.32)) : undefined, density: sp === 'rhododendron' ? 6.5 : 5.5, inner: 0.45 });
  const kind = sp === 'rhododendron' ? 'rhododendron' : sp === 'hedge' ? 'hedge' : 'generic';
  const grp = new THREE.Group();
  const l = new THREE.Mesh(gen.leaves, foliageMaterial(kind, sp === 'rhododendron' ? (f.flower || null) : null)); l.castShadow = true; l.receiveShadow = true;
  const w = new THREE.Mesh(gen.wood, barkMaterial('deciduous')); w.castShadow = true;
  grp.add(w, l);
  const ground = (pos.length > 2 && Number.isFinite(pos[2])) ? pos[2] : H(pos[0], pos[1]);
  grp.position.set(pos[0], ground, -pos[1]);
  grp.rotation.y = (seed % 628) / 100;
  return grp;
}

function buildHedge(f, seed) {
  const ring = cleanRing(f.polygon);
  if (ring.length < 3) return null;
  const h = f.height || 1.4;
  const r = seeded(seed);
  let gmin = Infinity; for (const p of ring) gmin = Math.min(gmin, H(p[0], p[1]));
  const shape = new THREE.Shape(ring.map(p => new THREE.Vector2(p[0], p[1])));
  const ext = new THREE.ExtrudeGeometry(shape, { depth: h * 0.92, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 });
  ext.rotateX(-Math.PI / 2); ext.translate(0, -0.05, 0);
  const coreMat = hedgeCoreMaterial();
  const grp = new THREE.Group();
  const core = new THREE.Mesh(ext, coreMat); core.castShadow = true; core.receiveShadow = true; grp.add(core);
  // karty po povrchu
  const leaf = new Acc();
  const cs = 0.36;
  const area = Math.abs(ringArea(ring));
  let per = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  const nTop = Math.round(area * 50), nSide = Math.round(per * h * 44);
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of ring) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
  for (let i = 0, tries = 0; i < nTop && tries < nTop * 8; tries++) {
    const x = rr(r, minx, maxx), y = rr(r, miny, maxy);
    if (!pointInRing(x, y, ring)) continue; i++;
    const p = new THREE.Vector3(x, h * 0.95 + rr(r, 0, 0.08), -y);
    const nrm = new THREE.Vector3(rr(r, -0.5, 0.5), 1, rr(r, -0.5, 0.5)).normalize();
    const ao = rr(r, 0.85, 1.05);
    card(leaf, p, nrm, r() * 6.28, cs, cs, Math.floor(r() * 4), [ao, ao, ao], new THREE.Vector3(0, 1, 0));
  }
  const ccw = ringArea(ring) > 0;
  for (let i = 0; i < nSide; i++) {
    let s = r() * per; let e = 0;
    for (; e < ring.length; e++) { const a = ring[e], b = ring[(e + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (s <= L) break; s -= L; }
    const a = ring[e % ring.length], b = ring[(e + 1) % ring.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = s / L; const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    let nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L; if (!ccw) { nx = -nx; ny = -ny; }
    const yy = rr(r, 0.1, h * 0.95);
    const dep = rr(r, -0.02, 0.09);
    const p = new THREE.Vector3(x + nx * dep, yy, -(y + ny * dep));
    const out = new THREE.Vector3(nx, 0.15, -ny).normalize();
    const nrm = out.clone().add(new THREE.Vector3(rr(r, -0.5, 0.5), rr(r, -0.5, 0.5), rr(r, -0.5, 0.5))).normalize();
    const ao = 0.6 + 0.4 * yy / h;
    card(leaf, p, nrm, r() * 6.28, cs, cs, Math.floor(r() * 4), [ao, ao, ao], out);
  }
  const lm = new THREE.Mesh(leaf.geometry(true), foliageMaterial('hedge')); lm.castShadow = true; lm.receiveShadow = true;
  grp.add(lm);
  grp.position.y = gmin;
  return grp;
}

// ====================================================================== hromadné stromy (instancování + LOD)
const templateCache = new Map();
function templatesFor(code) {
  if (templateCache.has(code)) return templateCache.get(code);
  const low = getQuality() === 'low';
  const out = [];
  const n = low ? 2 : 3;
  for (let i = 0; i < n; i++) {
    let gen, H0, R0, CB;
    if (code === 1) { H0 = 18; R0 = 3.6; CB = 1.5; gen = genConifer({ h: H0, cr: R0, cb: CB, seed: 1000 + i, low: true }); }
    else if (code === 2) { H0 = 14; R0 = 3; CB = 4.5; gen = genBroadleaf({ h: H0, cr: R0, cb: CB, seed: 2000 + i, kind: 'birch', low: true }); }
    else if (code === 3) { H0 = 3; R0 = 1.6; CB = 0; gen = genShrub({ h: H0, r: R0, seed: 3000 + i, density: 2.4 }); }
    else { H0 = 14; R0 = 4.5; CB = 3.5; gen = genBroadleaf({ h: H0, cr: R0, cb: CB, seed: 4000 + i, kind: 'deciduous', low: true }); }
    out.push({ gen, H0, R0, CB });
  }
  templateCache.set(code, out);
  return out;
}
// „chomáč“ – hrudkovitá koruna pro vzdálené stromy
const blobCache = new Map();
function blobGeometry(code, detail) {
  const key = code + ':' + detail;
  if (blobCache.has(key)) return blobCache.get(key);
  const r = seeded(77 + code * 13 + detail);
  let g;
  if (code === 1) {
    // smrk: vrstvené kužely se zubatým okrajem (výška 0..1, poloměr 1 u základny)
    const geos = []; const tiers = detail ? 5 : 3;
    for (let t = 0; t < tiers; t++) {
      const y0 = t / tiers * 0.82, y1 = Math.min(1, y0 + 0.42);
      const rad = 1 - t / tiers * 0.85;
      const c = new THREE.ConeGeometry(rad, y1 - y0, detail ? 9 : 6, 1, true);
      const p = c.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { const s = 1 + (r() - 0.5) * 0.35; p.setX(i, p.getX(i) * s); p.setZ(i, p.getZ(i) * s); p.setY(i, p.getY(i) - r() * 0.04); }
      c.translate(0, y0 + (y1 - y0) / 2, 0);
      geos.push(c.index ? c.toNonIndexed() : c);
    }
    g = mergeGeometries(geos); g.computeVertexNormals();
  } else {
    g = new THREE.IcosahedronGeometry(1, detail ? 2 : 1);
    const p = g.attributes.position; const lob = []; for (let i = 0; i < 7; i++) lob.push(randDir(r));
    const v = new THREE.Vector3();
    // deformace stejná pro sdílené vrcholy (podle pozice)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      let s = 0.82; for (const d of lob) s += 0.13 * Math.pow(Math.max(0, v.dot(d)), 2);
      s += Math.sin(v.x * 9.1) * Math.sin(v.y * 7.3) * Math.sin(v.z * 8.7) * 0.07;
      if (v.y < -0.3) s *= 0.9;
      p.setXYZ(i, v.x * s, v.y * s, v.z * s);
    }
    if (g.index) g = g.toNonIndexed();
    g.computeVertexNormals();
    // hrudkovité normály: posun do stran pro „chomáčovité“ stínování
    const n = g.attributes.normal, pp = g.attributes.position;
    for (let i = 0; i < n.count; i++) {
      v.fromBufferAttribute(pp, i).normalize();
      const nn = new THREE.Vector3().fromBufferAttribute(n, i).lerp(v, 0.55).normalize();
      n.setXYZ(i, nn.x, nn.y, nn.z);
    }
  }
  // AO do barvy vrcholu (spodek tmavší)
  const p = g.attributes.position; const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = code === 1 ? p.getY(i) : (p.getY(i) + 1) / 2;
    const a = 0.55 + 0.45 * Math.min(1, Math.max(0, y * 1.3));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = a;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // UV pro texturu listí (sférické)
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); uv[i * 2] = (Math.atan2(z, x) / (2 * Math.PI) + 0.5) * 3; uv[i * 2 + 1] = y * 1.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  blobCache.set(key, g);
  return g;
}
let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const S = 256; const c = makeCanvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#2b3a1c'; g.fillRect(0, 0, S, S);
  const r = mulberry32(55);
  for (let i = 0; i < 1400; i++) {
    const x = r() * S, y = r() * S, l = 4 + r() * 6;
    drawLeaf(g, x, y, l, l * 0.22, r() * 6.28, hsl(80 + r() * 25, 30 + r() * 20, 18 + r() * 18), hsl(85, 35, 14 + r() * 8), r);
  }
  blobTex = canvasTex(c, { repeat: true });
  return blobTex;
}
const blobMats = {};
const coreMats = {};
let hedgeCore = null;
function hedgeCoreMaterial() {
  if (hedgeCore) return hedgeCore;
  const t = blobTexture().clone(); t.repeat.set(2, 2); t.needsUpdate = true;
  hedgeCore = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, color: 0xc8d4b4, envMapIntensity: 0.6 });
  return hedgeCore;
}
function shrubCoreMaterial(dark) {
  const k = dark ? 1 : 0;
  return coreMats[k] || (coreMats[k] = new THREE.MeshStandardMaterial({ map: blobTexture(), vertexColors: true, roughness: 0.9, color: dark ? 0x5c6a52 : 0x8a9a74, envMapIntensity: 0.6 }));
}
function blobMaterial(code) {
  if (blobMats[code]) return blobMats[code];
  const m = new THREE.MeshStandardMaterial({ map: blobTexture(), vertexColors: true, roughness: 0.85, color: code === 1 ? 0x6f8a78 : code === 2 ? 0xd8e6b0 : 0xffffff });
  blobMats[code] = m;
  return m;
}

// ====================================================================== impostory
// Detailní šablony se jednou vykreslí z boku do atlasu (albedo s AO). Vzdálené stromy jsou pak
// billboardy natočené ke kameře (osa svislá, při pohledu shora se mírně sklopí), stínují se
// jako objem (normála z tvaru koruny) a vrhají stín z billboardu natočeného ke slunci.
const IMP_ALPHA = 0.45;
const impUniforms = { uCam: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(0.5, 0.7, 0.5) }, uTileSize: { value: new THREE.Vector2(1, 1) },
  uTopOff: { value: new THREE.Vector2(0, 0) }, uTopSize: { value: new THREE.Vector2(1, 1) } };
let impostor = null;
function leafKindOf(c) { return c === 1 ? 'conifer' : c === 2 ? 'birch' : c === 3 ? 'generic' : 'deciduous'; }
function barkKindOf(c) { return c === 1 ? 'conifer' : c === 2 ? 'birch' : 'deciduous'; }

function bakeImpostors(renderer) {
  if (impostor) return impostor;
  const low = getQuality() === 'low';
  const nT = templatesFor(0).length;
  const cols = 4, rows = nT;
  const tw = low ? 128 : 256, th = tw * 2, rh = th + tw; // řádek: boční pohled tw×th + pohled shora tw×tw
  const rt = new THREE.WebGLRenderTarget(cols * tw, rows * rh, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true,
  });
  rt.texture.anisotropy = 4;
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  cam.position.set(0, 0, 60); cam.lookAt(0, 0, 0);
  const camTop = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 300);
  camTop.position.set(0, 120, 0); camTop.up.set(0, 0, -1); camTop.lookAt(0, 0, 0);
  const basicCache = new Map();
  const basic = (m) => {
    if (!basicCache.has(m)) basicCache.set(m, new THREE.MeshBasicMaterial({ map: m.map, color: m.color, vertexColors: m.vertexColors, alphaTest: m.alphaTest, side: m.side }));
    return basicCache.get(m);
  };
  const prevRT = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  const prevAuto = renderer.autoClear, prevSM = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x1e2a16, 0);
  renderer.clear(true, true, true);
  renderer.autoClear = false;
  const frames = [];
  const bb = new THREE.Box3(), bb2 = new THREE.Box3();
  for (let c = 0; c < 4; c++) {
    const tl = templatesFor(c);
    frames[c] = [];
    for (let i = 0; i < nT; i++) {
      const T = tl[i % tl.length];
      const w = new THREE.Mesh(T.gen.wood, basic(barkMaterial(barkKindOf(c))));
      const l = new THREE.Mesh(T.gen.leaves, basic(foliageMaterial(leafKindOf(c))));
      scene.add(w, l);
      T.gen.leaves.computeBoundingBox(); T.gen.wood.computeBoundingBox();
      bb.copy(T.gen.leaves.boundingBox); bb2.copy(T.gen.wood.boundingBox); if (!bb2.isEmpty()) bb.union(bb2);
      const halfW = Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z) * 1.03;
      const y0 = Math.min(bb.min.y, 0) - 0.05, y1 = bb.max.y + 0.05;
      const Hh = Math.max(y1 - y0, 4 * halfW), W = Hh / 2;
      cam.left = -W / 2; cam.right = W / 2; cam.bottom = y0; cam.top = y0 + Hh; cam.updateProjectionMatrix();
      rt.viewport.set(c * tw, i * rh, tw, th); rt.scissor.set(c * tw, i * rh, tw, th); rt.scissorTest = true;
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      camTop.left = -W / 2; camTop.right = W / 2; camTop.bottom = -W / 2; camTop.top = W / 2; camTop.updateProjectionMatrix();
      rt.viewport.set(c * tw, i * rh + th, tw, tw); rt.scissor.set(c * tw, i * rh + th, tw, tw);
      renderer.setRenderTarget(rt);
      renderer.render(scene, camTop);
      scene.remove(w, l);
      frames[c][i] = { W, Hh, y0, u: c / cols, v: i * rh / (rows * rh), top: (bb.max.y - y0) / Hh };
    }
  }
  rt.scissorTest = false; rt.viewport.set(0, 0, cols * tw, rows * rh); rt.scissor.set(0, 0, cols * tw, rows * rh);
  renderer.setRenderTarget(prevRT);
  renderer.setClearColor(prevColor, prevAlpha);
  renderer.autoClear = prevAuto; renderer.shadowMap.enabled = prevSM;
  for (const m of basicCache.values()) m.dispose();
  impUniforms.uTileSize.value.set(1 / cols, th / (rows * rh));
  impUniforms.uTopOff.value.set(0, th / (rows * rh));
  impUniforms.uTopSize.value.set(1 / cols, tw / (rows * rh));
  const aa = !!(renderer.getContext().getContextAttributes() || {}).antialias;
  const mat = new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: IMP_ALPHA, roughness: 0.9, metalness: 0, envMapIntensity: 0.8, alphaToCoverage: aa, color: 0xe4e4e4 });
  patchImpostor(mat, false);
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: rt.texture, alphaTest: IMP_ALPHA });
  patchImpostor(depth, true);
  impostor = { rt, frames, mat, depth };
  return impostor;
}
function patchImpostor(m, sunFacing) {
  m.onBeforeCompile = (sh) => {
    addFade(sh, 'above');
    for (const k of ['uCam', 'uSun', 'uTileSize', 'uTopOff', 'uTopSize']) sh.uniforms[k] = impUniforms[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform vec3 uCam; uniform vec3 uSun; uniform vec2 uTileSize; uniform vec2 uTopOff; uniform vec2 uTopSize;
attribute vec3 aTile;
varying vec3 vBR; varying vec3 vBU; varying vec3 vBF; varying vec2 vQ; varying float vTop;`)
      .replace('#include <begin_vertex>', `
vec3 iP = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
float iW = instanceMatrix[0][0]; float iH = instanceMatrix[1][1];
${sunFacing ? `
vec3 F = vec3(uSun.x, 0.0, uSun.z);
if (dot(F, F) < 1e-6) F = vec3(0.0, 0.0, 1.0);
F = normalize(F); vec3 U = vec3(0.0, 1.0, 0.0); float pc = 0.0; float isTop = 0.0;` : `
vec3 tc = uCam - iP;
vec3 F = vec3(tc.x, 0.0, tc.z);
if (dot(F, F) < 1e-6) F = vec3(0.0, 0.0, 1.0);
F = normalize(F);
// sklopení ke kameře: z boku málo (kmen stojí na zemi), shora skoro úplně a kolem středu koruny
float se = clamp(tc.y / max(length(tc), 1e-3), 0.0, 1.0);
float st = smoothstep(0.5, 0.97, se);
float t = asin(se) * mix(0.55, 0.97, st);
float pc = 0.55 * st;
float isTop = se > 0.88 ? 1.0 : 0.0;
vec3 U = vec3(0.0, cos(t), 0.0) - F * sin(t);
vec3 Fh = F;
F = F * cos(t) + vec3(0.0, sin(t), 0.0);`}
vec3 R = normalize(cross(U, F));
vec3 dd = R * (position.x * iW) + U * ((position.y - pc) * iH) + vec3(0.0, pc * iH, 0.0);
${sunFacing ? '' : `
if (isTop > 0.5) {
  // pohled shora: vodorovný čtverec v úrovni horní části koruny s texturou z pohledu shora
  R = normalize(vec3(Fh.z, 0.0, -Fh.x)); U = -Fh; F = vec3(0.0, 1.0, 0.0);
  dd = R * (position.x * iW) + U * ((position.y - 0.5) * iW) + vec3(0.0, aTile.z * 0.8 * iH, 0.0);
}`}
vec3 transformed = vec3(dd.x / iW, dd.y / iH, dd.z);
vBR = R; vBU = U; vBF = F; vQ = position.xy; vTop = isTop;`)
      // stín přijímaný billboardem: bod posunutý ke slunci o půl šířky koruny, aby karta nestínila sama sebe
      .replace('#include <shadowmap_vertex>', `
#ifdef USE_SHADOWMAP
vec4 _wpSave = worldPosition;
worldPosition.xyz += normalize(uSun) * iW * 0.55;
#endif
#include <shadowmap_vertex>
#ifdef USE_SHADOWMAP
worldPosition = _wpSave;
#endif`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
vMapUv = aTile.xy + uv * uTileSize;
${sunFacing ? '' : 'if (vTop > 0.5) vMapUv = aTile.xy + uTopOff + uv * uTopSize;'}
#endif`);
    if (!sunFacing) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vBR; varying vec3 vBU; varying vec3 vBF; varying vec2 vQ; varying float vTop;`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
{
  vec3 nW;
  if (vTop > 0.5) {
    float qx = vQ.x * 2.0; float qy = (vQ.y - 0.5) * 2.0;
    float qz = sqrt(max(0.0, 1.0 - 0.6 * (qx * qx + qy * qy)));
    nW = normalize(vBR * qx * 0.6 + vBU * qy * 0.6 + vBF * (qz + 0.3));
  } else {
    float qx = vQ.x * 2.0; float qy = (vQ.y - 0.55) * 2.0;
    float qz = sqrt(max(0.0, 1.0 - qx * qx - 0.5 * qy * qy));
    nW = normalize(vBR * qx * 0.8 + vBU * (qy * 0.35 + 0.4) + vBF * (qz + 0.2));
  }
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`);
    }
  };
  m.customProgramCacheKey = () => 'impostor2-' + (sunFacing ? 'sun' : 'cam');
}

// trees: items [x, y, výška, poloměr, druh]
export function buildTrees(f) {
  const items = f.items || [];
  const grp = new THREE.Group();
  if (!items.length) return grp;
  const low = getQuality() === 'low';
  const NEAR = f.lod_near || (low ? 45 : 80), MID = f.lod_mid || 380;
  const renderer = state.ctx && state.ctx.renderer;
  let imp = null;
  if (renderer && f.impostors !== false) {
    try { imp = bakeImpostors(renderer); } catch (e) { console.warn('Impostory stromů se nepodařilo připravit, použiji zjednodušené koruny', e); imp = null; }
  }
  const N = items.length;
  const tx = new Float32Array(N), ty = new Float32Array(N), tz = new Float32Array(N);
  const code = new Uint8Array(N), tpl = new Uint8Array(N), hidden = new Uint8Array(N);
  const mDet = new Float32Array(N * 16), mFar = new Float32Array(N * 16), mTrunk = new Float32Array(N * 16);
  const tiles = new Float32Array(N * 3);
  const colors = new Float32Array(N * 3);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q0 = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);
  const counts = {};
  for (let i = 0; i < N; i++) {
    const it = items[i];
    const x = it[0], y = it[1], h = Math.max(1, it[2] || 10), cr = Math.max(0.5, it[3] || h * 0.3), c = Math.min(3, Math.max(0, it[4] | 0));
    const gY = H(x, y);
    tx[i] = x; ty[i] = gY; tz[i] = -y; code[i] = c;
    const r = seeded(i * 7919 + Math.round(x * 13 + y * 7));
    const tl = templatesFor(c); const ti = Math.floor(r() * tl.length); tpl[i] = ti;
    const T = tl[ti];
    const sx = cr / T.R0, sy = h / T.H0;
    q.setFromAxisAngle(yAxis, r() * Math.PI * 2);
    p.set(x, gY, -y); s.set(sx, sy, sx);
    m4.compose(p, q, s); m4.toArray(mDet, i * 16);
    if (imp) {
      const fr = imp.frames[c][ti % imp.frames[c].length];
      p.set(x, gY + fr.y0 * sy, -y); s.set(fr.W * sx, fr.Hh * sy, 1);
      m4.compose(p, q0, s); m4.toArray(mFar, i * 16);
      tiles[i * 3] = fr.u; tiles[i * 3 + 1] = fr.v; tiles[i * 3 + 2] = fr.top;
    } else {
      const cbFrac = c === 1 ? 0.08 : c === 2 ? 0.33 : c === 3 ? 0 : 0.27;
      const cb = h * cbFrac, chh = h - cb;
      if (c === 1) { p.set(x, gY + cb, -y); s.set(cr, chh, cr); }
      else { p.set(x, gY + cb + chh / 2, -y); s.set(cr, chh / 2, cr); }
      m4.compose(p, q, s); m4.toArray(mFar, i * 16);
      const tr = c === 3 ? 0 : Math.min(0.4, 0.012 * h + 0.03) * (c === 2 ? 0.7 : 1);
      p.set(x, gY, -y); s.set(tr, cb + chh * 0.3, tr);
      m4.compose(p, q, s); m4.toArray(mTrunk, i * 16);
    }
    const k = 0.84 + r() * 0.26;
    colors[i * 3] = k * (0.94 + r() * 0.12); colors[i * 3 + 1] = k; colors[i * 3 + 2] = k * (0.9 + r() * 0.15);
    const key = c + ':' + ti; counts[key] = (counts[key] || 0) + 1; counts['b' + c] = (counts['b' + c] || 0) + 1;
  }
  // detailní šablony (blízko)
  const det = {};
  // geometrie šablony sdílí atributy, ale každá síť má vlastní instanční atribut aFade
  const withFade = (src, fade) => {
    const g = new THREE.BufferGeometry();
    for (const n of Object.keys(src.attributes)) g.setAttribute(n, src.attributes[n]);
    g.setIndex(src.index); g.boundingSphere = src.boundingSphere; g.boundingBox = src.boundingBox;
    g.setAttribute('aFade', fade);
    return g;
  };
  for (const key of Object.keys(counts)) {
    if (key[0] === 'b') continue;
    const [c, ti] = key.split(':').map(Number);
    const T = templatesFor(c)[ti];
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(counts[key]).fill(1), 1); fade.setUsage(THREE.DynamicDrawUsage);
    const fm = foliageMaterial(leafKindOf(c));
    const w = new THREE.InstancedMesh(withFade(T.gen.wood, fade), fadeMaterial(barkMaterial(barkKindOf(c)), 'bark:' + barkKindOf(c)), counts[key]);
    const l = new THREE.InstancedMesh(withFade(T.gen.leaves, fade), fadeMaterial(fm, 'leaf:' + leafKindOf(c)), counts[key]);
    l.customDepthMaterial = fadeDepthMaterial(fm.map, fm.alphaTest, leafKindOf(c));
    w.customDepthMaterial = fadeDepthMaterial(null, 0, 'wood');
    l.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(counts[key] * 3), 3);
    for (const im of [w, l]) { im.castShadow = true; im.receiveShadow = true; im.count = 0; im.frustumCulled = false; grp.add(im); }
    det[key] = [w, l, fade];
  }
  // vzdálené: impostory (jeden mesh) nebo zjednodušené koruny
  let impMesh = null; const blobs = {}, blobsFar = {}; let trunkMesh = null;
  if (imp) {
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
    const aTile = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); aTile.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTile', aTile);
    const aFadeI = new THREE.InstancedBufferAttribute(new Float32Array(N), 1); aFadeI.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFade', aFadeI);
    impMesh = new THREE.InstancedMesh(g, imp.mat, N);
    impMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    impMesh.customDepthMaterial = imp.depth;
    impMesh.castShadow = true; impMesh.receiveShadow = true; impMesh.count = 0; impMesh.frustumCulled = false;
    impMesh.userData.impostors = true;
    grp.add(impMesh);
  } else {
    const trunkGeo = new THREE.CylinderGeometry(0.7, 1, 1, 5, 1, true); trunkGeo.translate(0, 0.5, 0);
    trunkMesh = new THREE.InstancedMesh(trunkGeo, barkMaterial('deciduous'), N);
    trunkMesh.castShadow = true; trunkMesh.count = 0; trunkMesh.frustumCulled = false;
    grp.add(trunkMesh);
    for (const key of Object.keys(counts)) {
      if (key[0] !== 'b') continue;
      const c = Number(key.slice(1));
      const mk = (detail) => {
        const im = new THREE.InstancedMesh(blobGeometry(c, detail), blobMaterial(c), counts[key]);
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(counts[key] * 3), 3);
        im.castShadow = detail === 1; im.receiveShadow = detail === 1; im.count = 0; im.frustumCulled = false;
        return im;
      };
      blobs[c] = mk(1); blobsFar[c] = mk(0);
      grp.add(blobs[c], blobsFar[c]);
    }
  }
  // aktualizace LOD podle kamery
  let lastX = Infinity, lastZ = Infinity, lastY = Infinity, dirty = true;
  const near2 = NEAR * NEAR, mid2 = MID * MID;
  // pásmo prolnutí detail ↔ billboard (dither), jen s impostory
  const BAND = imp ? Math.max(6, NEAR * 0.16) : 0;
  const in2 = (NEAR - BAND) ** 2, out2 = (NEAR + BAND) ** 2;
  const fin = (im, n) => {
    im.count = n; im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, n * 16); im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) { im.instanceColor.clearUpdateRanges(); im.instanceColor.addUpdateRange(0, n * 3); im.instanceColor.needsUpdate = true; }
  };
  const update = (cam) => {
    const cx = cam.position.x, cz = cam.position.z, cy = cam.position.y;
    impUniforms.uCam.value.copy(cam.position);
    const sun = state.ctx && state.ctx.sun; if (sun && sun.isVector3) impUniforms.uSun.value.copy(sun);
    if (!dirty && Math.abs(cx - lastX) + Math.abs(cz - lastZ) + Math.abs(cy - lastY) < (BAND ? 1.5 : 4)) return;
    dirty = false; lastX = cx; lastZ = cz; lastY = cy;
    const cntD = {}, cntB = {}, cntF = {}; let cntT = 0, cntI = 0;
    for (const k in det) cntD[k] = 0;
    for (const c in blobs) { cntB[c] = 0; cntF[c] = 0; }
    // výška kamery zvyšuje hranici detailu (z ptačí perspektivy listy nejsou rozlišitelné)
    const hb = Math.max(0, cy - 40);
    const aTile = impMesh ? impMesh.geometry.attributes.aTile : null;
    const aFadeI = impMesh ? impMesh.geometry.attributes.aFade : null;
    for (let i = 0; i < N; i++) {
      if (hidden[i]) continue;
      const dx = tx[i] - cx, dz = tz[i] - cz; const d2 = dx * dx + dz * dz + hb * hb;
      const c = code[i];
      // podíl detailu: 1 blízko, 0 daleko, mezi tím plynule (smoothstep)
      let fd = 1;
      if (BAND && d2 > in2) { if (d2 >= out2) fd = 0; else { const t = (NEAR + BAND - Math.sqrt(d2)) / (2 * BAND); fd = t * t * (3 - 2 * t); } }
      if (BAND ? fd > 0.001 : d2 < near2) {
        const key = c + ':' + tpl[i]; const [w, l, fade] = det[key]; const j = cntD[key]++;
        w.instanceMatrix.array.set(mDet.subarray(i * 16, i * 16 + 16), j * 16);
        l.instanceMatrix.array.set(mDet.subarray(i * 16, i * 16 + 16), j * 16);
        l.instanceColor.array.set(colors.subarray(i * 3, i * 3 + 3), j * 3);
        fade.array[j] = fd;
      }
      if (impMesh) {
        if (BAND ? fd < 0.999 : d2 >= near2) {
          const j = cntI++;
          impMesh.instanceMatrix.array.set(mFar.subarray(i * 16, i * 16 + 16), j * 16);
          impMesh.instanceColor.array.set(colors.subarray(i * 3, i * 3 + 3), j * 3);
          aTile.array[j * 3] = tiles[i * 3]; aTile.array[j * 3 + 1] = tiles[i * 3 + 1]; aTile.array[j * 3 + 2] = tiles[i * 3 + 2];
          aFadeI.array[j] = fd;
        }
      } else if (d2 >= near2) {
        const far = d2 > mid2;
        const im = far ? blobsFar[c] : blobs[c]; const j = far ? cntF[c]++ : cntB[c]++;
        im.instanceMatrix.array.set(mFar.subarray(i * 16, i * 16 + 16), j * 16);
        im.instanceColor.array.set(colors.subarray(i * 3, i * 3 + 3), j * 3);
        if (c !== 3 && !far) { trunkMesh.instanceMatrix.array.set(mTrunk.subarray(i * 16, i * 16 + 16), cntT * 16); cntT++; }
      }
    }
    for (const k in det) {
      fin(det[k][0], cntD[k]); fin(det[k][1], cntD[k]);
      const fa = det[k][2]; fa.clearUpdateRanges(); fa.addUpdateRange(0, cntD[k]); fa.needsUpdate = true;
    }
    if (impMesh) {
      fin(impMesh, cntI);
      aTile.clearUpdateRanges(); aTile.addUpdateRange(0, cntI * 3); aTile.needsUpdate = true;
      aFadeI.clearUpdateRanges(); aFadeI.addUpdateRange(0, cntI); aFadeI.needsUpdate = true;
    } else {
      for (const c in blobs) { fin(blobs[c], cntB[c]); fin(blobsFar[c], cntF[c]); }
      fin(trunkMesh, cntT);
    }
  };
  // spouštěč: neviditelný trojúhelník bez ořezu, jehož onBeforeRender dostane hlavní kameru
  const trig = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
  trig.frustumCulled = false; trig.renderOrder = -1000;
  trig.onBeforeRender = (renderer, scene, camera) => { if (camera) update(camera); };
  grp.add(trig);
  grp.userData.items = items;
  grp.userData.updateLOD = (camera) => { dirty = true; update(camera); };
  // skrytí položek (např. „clear“ ve variantě): fn(x, y, druh, index) -> true = skrýt
  grp.userData.setHiddenWhere = (fn) => { for (let i = 0; i < N; i++) hidden[i] = fn ? (fn(items[i][0], items[i][1], items[i][4] | 0, i) ? 1 : 0) : 0; dirty = true; };
  grp.userData.setItemVisible = (i, vis) => { hidden[i] = vis ? 0 : 1; dirty = true; };
  return grp;
}
