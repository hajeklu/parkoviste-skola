// Trsy trávy podél obrubníků a okrajů zpevněných ploch (přechod trávník / dlažba, asfalt).
// Stébla trávníku (grass.js) končí na masce zpevněných ploch ostrou hranou; drobné trsy
// přes ni přepadají jako u skutečného obrubníku. Trs = tři zkřížené svislé karty s texturou stébel.
//
// Které místo je zpevněné, se zjišťuje až při prvním vykreslení vrstvy: to už jsou postavené
// všechny vrstvy, takže okraje současného stavu vidí i plochy, které loader staví zvlášť
// (prvky skryté ve variantě). Plochy vrstev bez obrubníků (současný stav) se pamatují
// globálně, plochy vrstvy s obrubníky (varianty) platí jen pro tu vrstvu.
import * as THREE from 'three';
import { makeCanvas, canvasTex } from '../materials.js';
import { H, seeded } from './util.js';

const BASE = []; // zpevněné polygony současného stavu { poly, box }
const STEP = 0.16; // rozestup trsů [m]

function boxOf(poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  return [x0, y0, x1, y1];
}
function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function pavedPolys(features) {
  const out = [];
  for (const f of features) {
    if (!f) continue;
    let p = null;
    if (f.kind === 'surface' && f.material !== 'grass' && Array.isArray(f.polygon) && f.polygon.length >= 3) p = f.polygon;
    else if (f.kind === 'building' && Array.isArray(f.footprint) && f.footprint.length >= 3) p = f.footprint;
    if (p) out.push({ poly: p, box: boxOf(p) });
  }
  return out;
}

let tuftGeo = null, tuftMat = null;
function tuftTexture() {
  const W = 256, Hh = 128, c = makeCanvas(W, Hh), g = c.getContext('2d');
  const r = seeded('trs-travy');
  g.clearRect(0, 0, W, Hh);
  for (let k = 0; k < 70; k++) {
    const x = 10 + r() * (W - 20), h = Hh * (0.35 + r() * 0.62), lean = (r() - 0.5) * 40, w = 2.2 + r() * 2.8;
    // barvy blízké stéblům trávníku (tmavší zelená, jen občas zažloutlé stéblo)
    const dry = r() < 0.08;
    g.fillStyle = dry ? `hsl(${55 + r() * 12}, ${30 + r() * 15}%, ${30 + r() * 10}%)` : `hsl(${82 + r() * 26}, ${38 + r() * 20}%, ${15 + r() * 13}%)`;
    g.beginPath(); g.moveTo(x - w, Hh); g.quadraticCurveTo(x + lean * 0.4, Hh - h * 0.6, x + lean, Hh - h); g.quadraticCurveTo(x + lean * 0.4 + w * 0.3, Hh - h * 0.6, x + w, Hh); g.closePath(); g.fill();
  }
  // tmavší pata trsu
  const gr = g.createLinearGradient(0, Hh * 0.6, 0, Hh);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(20,26,8,0.55)');
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = gr; g.fillRect(0, 0, W, Hh);
  return canvasTex(c);
}
function tuftAssets() {
  if (tuftGeo) return [tuftGeo, tuftMat];
  const P = [], N = [], U = [], I = [];
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI + 0.3, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5;
    const b = P.length / 3;
    P.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 1, -cz);
    // normály nahoru: trs je osvětlený jako trávník pod ním, z obou stran stejně
    for (let i = 0; i < 4; i++) N.push(0, 1, 0);
    U.push(0, 0, 1, 0, 1, 1, 0, 1);
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  tuftGeo = g;
  tuftMat = new THREE.MeshStandardMaterial({ map: tuftTexture(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.95, metalness: 0 });
  tuftMat.userData.noCollapse = true;
  return [tuftGeo, tuftMat];
}

// vrátí InstancedMesh s trsy pro vrstvu, nebo null (bez zpevněných okrajů a obrubníků)
export function buildEdgeTufts(features, ctx) {
  const local = pavedPolys(features);
  const curbs = features.filter(f => f && f.kind === 'curb' && Array.isArray(f.line) && f.line.length >= 2);
  if (!curbs.length) BASE.push(...local);
  // seznam hran: [ax, ay, bx, by, off, own]; own = polygon, jehož vnějšek hledáme
  const edges = [];
  let len = 0;
  for (const c of curbs) {
    const w = c.width || 0.15;
    for (let i = 0; i + 1 < c.line.length; i++) {
      const a = c.line[i], b = c.line[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      edges.push([a[0], a[1], b[0], b[1], w + 0.05, null]); len += 2 * L;
    }
  }
  for (const s of local) {
    if (s.poly.length > 200) continue;
    const p = s.poly;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      edges.push([a[0], a[1], b[0], b[1], 0.05, p]); len += L;
    }
  }
  if (!edges.length) return null;
  const cap = Math.ceil(len / STEP) + edges.length * 2 + 16;
  const [geo, mat] = tuftAssets();
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
  mesh.name = 'edge-tufts';
  mesh.userData.noBatch = true;
  let done = false;
  const generate = () => {
    done = true;
    const polys = local.concat(BASE.filter(b => !local.includes(b)));
    const paved = (x, y) => {
      for (const s of polys) { const b = s.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (inPoly(x, y, s.poly)) return true; }
      return false;
    };
    const r = seeded('trsy|' + edges.length + '|' + Math.round(len));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), yAx = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    let n = 0;
    const place = (x, y) => {
      if (n >= cap || paved(x, y)) return;
      const hgt = 0.045 + r() * 0.085, wid = 0.14 + r() * 0.14;
      q.setFromAxisAngle(yAx, r() * Math.PI);
      v.set(x, H(x, y) - 0.012, -y); sc.set(wid, hgt, wid);
      m.compose(v, q, sc); mesh.setMatrixAt(n, m);
      const t = r();
      col.setRGB(0.82 + t * 0.22, 0.86 + r() * 0.18, 0.8 + t * 0.15); mesh.setColorAt(n, col);
      n++;
    };
    for (const e of edges) {
      const [ax, ay, bx, by, off, own] = e;
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
      let sides = [1, -1];
      if (own) { // vnější strana vlastního polygonu
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        sides = [inPoly(mx + nx * 0.02, my + ny * 0.02, own) ? -1 : 1];
      }
      for (const sd of sides) {
        for (let s = r() * STEP; s < L; s += STEP * (0.7 + r() * 0.6)) {
          const t = s / L, o = sd * (off + r() * 0.05);
          place(ax + dx * t + nx * o, ay + dy * t + ny * o);
        }
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  };
  mesh.onBeforeRender = () => { if (!done) generate(); };
  mesh.userData.generate = () => { if (!done) generate(); };
  return mesh;
}
