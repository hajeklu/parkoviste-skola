// Budovy: stěny s otvory (okna s ostěním, rámy, parapety, odrazné sklo), sokl, dveře, střechy s přesahem,
// podbitím, okapy a svody. Obdélník (4 body) umí hip/gable/shed/pyramid/flat, jiný půdorys plochou střechu s atikou.
import * as THREE from 'three';
import { getMaterial, getQuality } from '../materials.js';
import { H, Parts, box, cyl, cleanRing, ringArea, DEG, extrudeAlong } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// matice stěny: lokální X = podél hrany, Y = nahoru, Z = ven
function wallMatrix(a, b, y0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  const ex = V(dx / L, 0, -dy / L), ey = V(0, 1, 0), ez = V(dy / L, 0, dx / L);
  const m = new THREE.Matrix4().makeBasis(ex, ey, ez); m.setPosition(a[0], y0, -a[1]);
  return { m, L };
}
function quad(parts, key, pts, m) {
  // pts: 4 × Vector3 v lokálu stěny, CCW při pohledu z viditelné strany
  const g = new THREE.BufferGeometry();
  const P = []; for (const i of [0, 1, 2, 0, 2, 3]) P.push(pts[i].x, pts[i].y, pts[i].z);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  // UV v metrech podle největších dvou rozměrů
  const U = []; for (const i of [0, 1, 2, 0, 2, 3]) U.push(pts[i].x + pts[i].z, pts[i].y + pts[i].z);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  parts.add(key, g, m);
}
function shapeGeom(outline, holes) {
  const s = new THREE.Shape(outline.map(p => new THREE.Vector2(p[0], p[1])));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1]))));
  return new THREE.ShapeGeometry(s, 4);
}

function windowAt(parts, m, u0, v0, w, h, o) {
  const d = o.depth; // hloubka ostění k rovině skla
  // ostění (viditelné zevnitř otvoru)
  quad(parts, 'reveal', [V(u0, v0, 0), V(u0, v0, -d), V(u0, v0 + h, -d), V(u0, v0 + h, 0)], m);           // levé, normála +X
  quad(parts, 'reveal', [V(u0 + w, v0, -d), V(u0 + w, v0, 0), V(u0 + w, v0 + h, 0), V(u0 + w, v0 + h, -d)], m); // pravé
  quad(parts, 'reveal', [V(u0, v0 + h, 0), V(u0, v0 + h, -d), V(u0 + w, v0 + h, -d), V(u0 + w, v0 + h, 0)], m); // nadpraží (normála dolů)
  quad(parts, 'reveal', [V(u0, v0, 0), V(u0 + w, v0, 0), V(u0 + w, v0, -d), V(u0, v0, -d)], m); // spodek
  // sklo
  const glass = new THREE.PlaneGeometry(w - 0.06, h - 0.06); glass.translate(u0 + w / 2, v0 + h / 2, -d - 0.02);
  parts.add(o.door ? 'doorGlass' : 'glass', glass, m);
  // rám
  const fw = o.frameW || 0.075, fz = -d + 0.0, fd = 0.07;
  const fb = (cx, cy, sx, sy) => { const g = box(sx, sy, fd); parts.add(o.door ? 'doorFrame' : 'frame', g, new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation(cx, cy, fz - fd / 2 + 0.01))); };
  fb(u0 + w / 2, v0 + fw / 2, w, fw); fb(u0 + w / 2, v0 + h - fw / 2, w, fw);
  fb(u0 + fw / 2, v0 + h / 2, fw, h); fb(u0 + w - fw / 2, v0 + h / 2, fw, h);
  // svislé příčky: počet křídel z windows.mullions (škola 3), jinak podle šířky; dělí i nadsvětlík
  const nm = Number.isFinite(o.mullions) ? Math.max(1, Math.round(o.mullions)) : (w > 1.05 ? (w > 2.2 ? 3 : 2) : 1);
  for (let k = 1; k < nm; k++) fb(u0 + w * k / nm, v0 + h / 2, fw * 1.2, h);
  if (h > 1.55 && !o.door) fb(u0 + w / 2, v0 + h * (Number.isFinite(o.mullions) ? 0.75 : 0.72), w, fw);
  if (o.door) { fb(u0 + w / 2, v0 + 0.32, w, 0.6); fb(u0 + w / 2, v0 + h * 0.75, w, fw); }
  // vnější parapet (plech)
  if (!o.door) {
    const s = box(w + 0.08, 0.025, 0.2); parts.add('sill', s, new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().compose(V(u0 + w / 2, v0 - 0.012, 0.02), new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.08), V(1, 1, 1))));
  }
}

// Zjednodušené okno pro nízkou kvalitu (telefon) u budov mimo školu: bez otvoru ve stěně a ostění, parapet jen dvě plochy.
// Rám je jeden obdélník těsně před fasádou, sklo a příčky o kousek před ním (≈ 10–14 trojúhelníků místo ≈ 110).
function flatWindow(parts, m, u0, v0, w, h, o) {
  const fw = o.frameW || 0.075, z = 0.015;
  const R = (key, a0, b0, a1, b1, zz) => quad(parts, key, [V(a0, b0, zz), V(a1, b0, zz), V(a1, b1, zz), V(a0, b1, zz)], m);
  R('frame', u0, v0, u0 + w, v0 + h, z);
  R('glass', u0 + fw, v0 + fw, u0 + w - fw, v0 + h - fw, z + 0.01);
  const nm = Number.isFinite(o.mullions) ? Math.max(1, Math.round(o.mullions)) : (w > 1.05 ? (w > 2.2 ? 3 : 2) : 1);
  for (let k = 1; k < nm; k++) { const uc = u0 + w * k / nm, hw = fw * 0.6; R('frame', uc - hw, v0 + fw, uc + hw, v0 + h - fw, z + 0.02); }
  if (h > 1.55) { const vc = v0 + h * (Number.isFinite(o.mullions) ? 0.75 : 0.72); R('frame', u0 + fw, vc - fw / 2, u0 + w - fw, vc + fw / 2, z + 0.02); }
  // parapet jen horní a čelní plocha (4 trojúhelníky)
  const s0 = u0 - 0.04, s1 = u0 + w + 0.04, sd = 0.12, st = 0.025;
  quad(parts, 'sill', [V(s0, v0, 0), V(s0, v0, sd), V(s1, v0, sd), V(s1, v0, 0)], m);
  quad(parts, 'sill', [V(s0, v0 - st, sd), V(s1, v0 - st, sd), V(s1, v0, sd), V(s0, v0, sd)], m);
}

// obdélník v rovině stěny s UV v metrech (u podél stěny, v výška) – navazuje na spáry rustiky
function quadUV(parts, key, pts, m, uvs) {
  const g = new THREE.BufferGeometry();
  const P = [], U = [];
  for (const i of [0, 1, 2, 0, 2, 3]) { P.push(pts[i].x, pts[i].y, pts[i].z); U.push(uvs[i][0], uvs[i][1]); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  parts.add(key, g, m);
}
// předsazená deska na stěně (lizéna, vlys, hlavice): líc + boky + horní a spodní plocha
function slab(parts, key, m, u0, u1, v0, v1, dz) {
  quadUV(parts, key, [V(u0, v0, dz), V(u1, v0, dz), V(u1, v1, dz), V(u0, v1, dz)], m, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  quadUV(parts, key, [V(u0, v0, 0), V(u0, v0, dz), V(u0, v1, dz), V(u0, v1, 0)], m, [[0, v0], [dz, v0], [dz, v1], [0, v1]]);
  quadUV(parts, key, [V(u1, v0, dz), V(u1, v0, 0), V(u1, v1, 0), V(u1, v1, dz)], m, [[dz, v0], [0, v0], [0, v1], [dz, v1]]);
  quadUV(parts, key, [V(u0, v1, dz), V(u1, v1, dz), V(u1, v1, 0), V(u0, v1, 0)], m, [[u0, 0], [u1, 0], [u1, dz], [u0, dz]]);
  quadUV(parts, key, [V(u0, v0, 0), V(u1, v0, 0), V(u1, v0, dz), V(u0, v0, dz)], m, [[u0, 0], [u1, 0], [u1, dz], [u0, dz]]);
}
// zapuštěné pole (otvor ve fasádě + ostění hloubky d + dno v barvě pole)
function recess(parts, m, u0, u1, v0, v1, d) {
  quadUV(parts, 'panel', [V(u0, v0, -d), V(u1, v0, -d), V(u1, v1, -d), V(u0, v1, -d)], m, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  quadUV(parts, 'reveal', [V(u0, v0, 0), V(u0, v0, -d), V(u0, v1, -d), V(u0, v1, 0)], m, [[0, v0], [d, v0], [d, v1], [0, v1]]);
  quadUV(parts, 'reveal', [V(u1, v0, -d), V(u1, v0, 0), V(u1, v1, 0), V(u1, v1, -d)], m, [[d, v0], [0, v0], [0, v1], [d, v1]]);
  quadUV(parts, 'reveal', [V(u0, v1, 0), V(u0, v1, -d), V(u1, v1, -d), V(u1, v1, 0)], m, [[u0, 0], [u0, d], [u1, d], [u1, 0]]);
  quadUV(parts, 'reveal', [V(u0, v0, 0), V(u1, v0, 0), V(u1, v0, -d), V(u0, v0, -d)], m, [[u0, 0], [u1, 0], [u1, d], [u0, d]]);
}
// sklepní okénko v soklu (sokl je předsazený o 2 cm): hluboké ostění, tmavé sklo, ocelová mříž
function cellarWindow(parts, m, u0, u1, v0, v1) {
  const z0 = 0.02, d = 0.28;
  quadUV(parts, 'plinth', [V(u0, v0, z0), V(u0, v0, -d), V(u0, v1, -d), V(u0, v1, z0)], m, [[0, v0], [d, v0], [d, v1], [0, v1]]);
  quadUV(parts, 'plinth', [V(u1, v0, -d), V(u1, v0, z0), V(u1, v1, z0), V(u1, v1, -d)], m, [[d, v0], [0, v0], [0, v1], [d, v1]]);
  quadUV(parts, 'plinth', [V(u0, v1, z0), V(u0, v1, -d), V(u1, v1, -d), V(u1, v1, z0)], m, [[u0, 0], [u0, d], [u1, d], [u1, 0]]);
  quadUV(parts, 'plinth', [V(u0, v0, z0), V(u1, v0, z0), V(u1, v0, -d), V(u0, v0, -d)], m, [[u0, 0], [u1, 0], [u1, d], [u0, d]]);
  quadUV(parts, 'cellar', [V(u0, v0, -d), V(u1, v0, -d), V(u1, v1, -d), V(u0, v1, -d)], m, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const T = (x, y, z) => new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation(x, y, z));
  const w = u1 - u0, h = v1 - v0;
  for (let k = 1; k <= 4; k++) parts.add('grille', box(0.016, h, 0.016), T(u0 + w * k / 5, v0 + h / 2, -0.03));
  parts.add('grille', box(w, 0.016, 0.016), T(u0 + w / 2, v0 + h * 0.5, -0.03));
  parts.add('grille', box(w, 0.04, 0.016), T(u0 + w / 2, v0 + 0.02, -0.03));
  parts.add('grille', box(w, 0.04, 0.016), T(u0 + w / 2, v1 - 0.02, -0.03));
}
// dřevěné dvoukřídlé dveře: plná křídla s kazetami, dvě osmiboká skla (Ø 0,3 m ve výšce 1,6 m), vějířový nadsvětlík
function woodDoor(parts, m, u0, v0, w, h, d, key) {
  quad(parts, 'reveal', [V(u0, v0, 0), V(u0, v0, -d), V(u0, v0 + h, -d), V(u0, v0 + h, 0)], m);
  quad(parts, 'reveal', [V(u0 + w, v0, -d), V(u0 + w, v0, 0), V(u0 + w, v0 + h, 0), V(u0 + w, v0 + h, -d)], m);
  quad(parts, 'reveal', [V(u0, v0 + h, 0), V(u0, v0 + h, -d), V(u0 + w, v0 + h, -d), V(u0 + w, v0 + h, 0)], m);
  const T = (x, y, z, rz = 0) => new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), rz), V(1, 1, 1)));
  const fz = -d + 0.05, fw = 0.08;          // zárubeň
  const tH = Math.min(0.62, h * 0.24);       // výška nadsvětlíku
  const vt = v0 + h - tH;                    // spodní hrana nadsvětlíku
  parts.add(key, box(fw, h, 0.1), T(u0 + fw / 2, v0 + h / 2, fz));
  parts.add(key, box(fw, h, 0.1), T(u0 + w - fw / 2, v0 + h / 2, fz));
  parts.add(key, box(w, fw, 0.1), T(u0 + w / 2, v0 + h - fw / 2, fz));
  parts.add(key, box(w, 0.12, 0.12), T(u0 + w / 2, vt, fz + 0.01)); // poutec
  // nadsvětlík: sklo + půlkruhový oblouk s paprsky
  const gw = w - 2 * fw, gh = tH - fw - 0.06;
  const glass = new THREE.PlaneGeometry(gw, gh); glass.translate(u0 + w / 2, vt + 0.06 + gh / 2, -d - 0.01);
  parts.add('doorGlass', glass, m);
  const R = Math.min(gw / 2 - 0.02, gh - 0.02), cx = u0 + w / 2, cy = vt + 0.06;
  parts.add(key, new THREE.TorusGeometry(R, 0.018, 4, 18, Math.PI), T(cx, cy, fz - 0.02));
  parts.add(key, new THREE.TorusGeometry(R * 0.32, 0.016, 4, 10, Math.PI), T(cx, cy, fz - 0.02));
  for (let k = -2; k <= 2; k++) { const an = k * Math.PI / 6; parts.add(key, box(0.025, R * 0.68, 0.03), T(cx - Math.sin(an) * R * 0.66, cy + Math.cos(an) * R * 0.66, fz - 0.02, an)); }
  // křídla
  const lw = (w - 2 * fw) / 2 - 0.004, lh = vt - 0.06 - v0, lz = -d + 0.035;
  for (const k of [0, 1]) {
    const cxl = u0 + fw + lw / 2 + k * (lw + 0.008);
    parts.add(key, box(lw, lh, 0.05), T(cxl, v0 + lh / 2, lz));
    // kazety: spodní obdélníková, nad oknem menší
    parts.add(key, box(lw - 0.16, lh * 0.34, 0.025), T(cxl, v0 + 0.1 + lh * 0.17, lz + 0.035));
    // okénka ve 2/3 výšky dveří (jako na škole), mezi spodní kazetou a okénky další kazeta
    const yo = Math.min(v0 + h * 0.66, v0 + lh - 0.28);
    if (vt - yo > 0.62) parts.add(key, box(lw - 0.16, Math.min(0.4, vt - yo - 0.42), 0.025), T(cxl, (yo + 0.24 + vt - 0.14) / 2, lz + 0.035));
    const k0 = v0 + 0.1 + lh * 0.34 + 0.12, k1 = yo - 0.19 - 0.12;
    if (k1 - k0 > 0.3) parts.add(key, box(lw - 0.16, k1 - k0, 0.025), T(cxl, (k0 + k1) / 2, lz + 0.035));
    // osmiboké okénko Ø 0,3 m s lištou
    const oct = new THREE.CircleGeometry(0.15, 8); oct.rotateZ(Math.PI / 8);
    parts.add('doorGlass', oct, T(cxl, yo, lz + 0.026));
    const ring = new THREE.RingGeometry(0.15, 0.19, 8); ring.rotateZ(Math.PI / 8);
    parts.add(key, ring, T(cxl, yo, lz + 0.034));
    parts.add('handle', box(0.03, 0.16, 0.03), T(k ? cxl - lw / 2 + 0.08 : cxl + lw / 2 - 0.08, v0 + 1.05, lz + 0.05));
  }
}
// korunní římsa: profil [předsazení, výška od horní hrany římsy] obtažený kolem půdorysu s pokosy v rozích.
// Výrazná římsa jako na škole: pás architrávu, podložní lišta, vyložená deska (korona) se zubořezem a horní lišta.
const CORNICE_PROF = [[0, -0.62], [0.03, -0.62], [0.03, -0.56], [0.05, -0.54], [0.05, -0.44], [0.08, -0.42], [0.08, -0.36], [0.12, -0.33],
  [0.15, -0.3], [0.15, -0.26], [0.3, -0.24], [0.3, -0.1], [0.33, -0.08], [0.33, -0.04], [0.28, 0], [0, 0]];
const CORNICE_H = 0.62;
// O kolik římsu spustit pod okap, aby celá ležela pod podhledem střechy (sklon k = převýšení / vodorovně,
// tloušťka střešní desky t kolmo na rovinu). Dřív horní lišta prorážela krytinu: z ptačího pohledu světlá linka na střeše.
function corniceDrop(k, t) {
  if (!(t > 0)) return 0;
  let m = -Infinity;
  for (const [sx, v] of CORNICE_PROF) m = Math.max(m, v + k * sx);
  return Math.max(0, m + t * Math.sqrt(1 + k * k) + 0.02);
}
// zubořez pod vyloženou deskou římsy (jen vysoká kvalita): kvádříky 7 × 8 × 10 cm po 16 cm, kus od rohů
function dentils(parts, ring, Ytop, key) {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
    const dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L, nx = dy, ny = -dx;
    const th = Math.atan2(dy, dx);
    for (let t = 0.35; t < L - 0.3; t += 0.16) {
      const x = a[0] + dx * t + nx * 0.2, y = a[1] + dy * t + ny * 0.2;
      parts.add(key, box(0.07, 0.08, 0.1), new THREE.Matrix4().makeRotationY(th).setPosition(x, Ytop - 0.28, -y));
    }
  }
}
function cornice(parts, ring, Ytop, key) {
  const prof = CORNICE_PROF;
  const n = ring.length;
  const nrm = []; // vnější normály hran (CCW půdorys)
  for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; nrm.push([(b[1] - a[1]) / L, -(b[0] - a[0]) / L]); }
  const mit = ring.map((p, i) => { const n1 = nrm[(i - 1 + n) % n], n2 = nrm[i]; const k = 1 / Math.max(0.3, 1 + n1[0] * n2[0] + n1[1] * n2[1]); return [(n1[0] + n2[0]) * k, (n1[1] + n2[1]) * k]; });
  const pv = [0]; for (let j = 1; j < prof.length; j++) pv.push(pv[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]));
  const P = [], U = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], ma = mit[i], mb = mit[(i + 1) % n];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const pt = (p, mm, j) => [p[0] + mm[0] * prof[j][0], Ytop + prof[j][1], -(p[1] + mm[1] * prof[j][0])];
    for (let j = 0; j + 1 < prof.length; j++) {
      const A = pt(a, ma, j), B = pt(b, mb, j), C = pt(b, mb, j + 1), D = pt(a, ma, j + 1);
      for (const [q, u, v] of [[A, acc, pv[j]], [B, acc + L, pv[j]], [C, acc + L, pv[j + 1]], [A, acc, pv[j]], [C, acc + L, pv[j + 1]], [D, acc, pv[j + 1]]]) { P.push(...q); U.push(u, v); }
    }
    acc += L;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  parts.add(key, g);
}

function roofFrame(ring, roof) {
  // obdélník: střed, osa hřebene A (delší strana nebo ridge_dir), polovina délky a, polovina šířky b
  const c = [(ring[0][0] + ring[1][0] + ring[2][0] + ring[3][0]) / 4, (ring[0][1] + ring[1][1] + ring[2][1] + ring[3][1]) / 4];
  const e0 = [ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]], e1 = [ring[2][0] - ring[1][0], ring[2][1] - ring[1][1]];
  const l0 = Math.hypot(...e0), l1 = Math.hypot(...e1);
  let A = l0 >= l1 ? [e0[0] / l0, e0[1] / l0] : [e1[0] / l1, e1[1] / l1];
  let a = Math.max(l0, l1) / 2, b = Math.min(l0, l1) / 2;
  if (roof && roof.ridge_dir) {
    const rd = roof.ridge_dir; const rl = Math.hypot(rd[0], rd[1]) || 1; const R = [rd[0] / rl, rd[1] / rl];
    const d0 = Math.abs(R[0] * e0[0] / l0 + R[1] * e0[1] / l0), d1 = Math.abs(R[0] * e1[0] / l1 + R[1] * e1[1] / l1);
    if (d0 >= d1) { A = [e0[0] / l0, e0[1] / l0]; a = l0 / 2; b = l1 / 2; } else { A = [e1[0] / l1, e1[1] / l1]; a = l1 / 2; b = l0 / 2; }
  }
  const B = [-A[1], A[0]];
  return { c, A, B, a, b };
}

export function buildBuilding(f) {
  let ring = cleanRing(f.footprint || f.polygon || []);
  if (ring.length < 3) return null;
  if (ringArea(ring) < 0) ring = ring.slice().reverse();
  const roof = f.roof || {};
  const rect = ring.length === 4;
  let rtype = roof.type || (rect ? 'hip' : 'flat');
  if (!rect && rtype !== 'flat') rtype = 'flat';
  // základna
  let y0 = f.ground;
  if (!Number.isFinite(y0)) {
    y0 = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      for (let t = 0; t <= 1; t += 0.25) y0 = Math.min(y0, H(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    }
  }
  const eave = f.eave ?? 6;
  const fac = f.facade || {};
  const win = f.windows || {};
  const base = win.base ?? fac.floor ?? 0.45; // podlaha přízemí nad terénem
  const plinthH = fac.plinth_h ?? Math.max(0.35, base + 0.05);
  const parts = new Parts();
  const fr = rect ? roofFrame(ring, roof) : null;
  const pitch = (roof.pitch ?? 35) * DEG;
  let ridge = f.ridge;
  if (rect && !Number.isFinite(ridge)) ridge = eave + (rtype === 'flat' ? 0 : rtype === 'shed' ? 2 * fr.b * Math.tan(pitch * 0.4) : fr.b * Math.tan(pitch));
  const over = roof.overhang ?? (rtype === 'flat' ? 0.05 : 0.5);
  const parapet = rtype === 'flat' ? (roof.parapet ?? 0.35) : 0;
  const doors = (f.doors || []).map(d => ({ ...d }));
  const decor = fac.decor || null; // { color, panel, basement, rustic }
  // nízká kvalita: okna budov mimo školu jen jako ploché obdélníky (škola, hlavní předmět pohledů, zůstává s ostěním)
  const low = getQuality() === 'low';
  const flatWin = low && !String(f.id || '').startsWith('building-school');
  // sklon střechy u okapu a spuštění korunní římsy pod podhled (střešní deska 0,22 m, viz roofPlane)
  const roofK = (rect && fr && rtype !== 'flat') ? (rtype === 'shed' ? (ridge - eave) / (2 * fr.b) : (ridge - eave) / fr.b) : 0;
  const cDrop = decor ? corniceDrop(roofK, rtype === 'flat' ? 0 : 0.22) : 0;
  const cTop = eave - CORNICE_H - cDrop; // spodní hrana korunní římsy (nad základnou)
  // ---------------------------------------------------------------- stěny
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const { m, L } = wallMatrix(a, b, y0);
    if (L < 0.05) continue;
    // tvar vršku stěny
    let top = [[L, eave + parapet], [0, eave + parapet]];
    if (rect && fr) {
      const dirx = (b[0] - a[0]) / L, diry = (b[1] - a[1]) / L;
      const alongA = Math.abs(dirx * fr.A[0] + diry * fr.A[1]) > 0.7;
      const mid = [(a[0] + b[0]) / 2 - fr.c[0], (a[1] + b[1]) / 2 - fr.c[1]];
      const sB = mid[0] * fr.B[0] + mid[1] * fr.B[1];
      if (rtype === 'gable' && !alongA) top = [[L, eave], [L / 2, ridge - 0.12], [0, eave]];
      if (rtype === 'shed') {
        if (alongA) { const hh = sB > 0 ? ridge : eave; top = [[L, hh], [0, hh]]; }
        else {
          // stoupá od −B k +B
          const pa = (a[0] - fr.c[0]) * fr.B[0] + (a[1] - fr.c[1]) * fr.B[1], pb = (b[0] - fr.c[0]) * fr.B[0] + (b[1] - fr.c[1]) * fr.B[1];
          const hAt = (s) => eave + (ridge - eave) * (s + fr.b) / (2 * fr.b);
          top = [[L, hAt(pb)], [0, hAt(pa)]];
        }
      }
    }
    // otvory
    const holes = [], plHoles = [];
    const myDoors = doors.filter(d => (d.edge ?? 0) === i);
    const doorRects = myDoors.map(d => {
      const w = d.w || 1.2, h = d.h || 2.3; const t = d.t ?? 0.5;
      const uc = t <= 1 ? t * L : t; const u0 = Math.max(0.1, Math.min(L - w - 0.1, uc - w / 2));
      const v0 = d.floor ?? base; return { u0, v0, w, h, d };
    });
    for (const dr of doorRects) {
      holes.push([[dr.u0, dr.v0], [dr.u0 + dr.w, dr.v0], [dr.u0 + dr.w, dr.v0 + dr.h], [dr.u0, dr.v0 + dr.h]]);
      if (dr.v0 < plinthH) plHoles.push([[dr.u0, Math.max(dr.v0, -0.29)], [dr.u0 + dr.w, Math.max(dr.v0, -0.29)], [dr.u0 + dr.w, plinthH - 0.001], [dr.u0, plinthH - 0.001]]);
      if (dr.d.style === 'wood') woodDoor(parts, m, dr.u0, dr.v0, dr.w, dr.h, 0.18, 'doorWood:' + (dr.d.color || '#5a2a20'));
      else windowAt(parts, m, dr.u0, dr.v0, dr.w, dr.h, { depth: 0.18, door: true });
      // schody / podesta
      if (dr.v0 > 0.12) {
        const steps = Math.ceil(dr.v0 / 0.16);
        for (let k = 0; k < steps; k++) {
          const hh = dr.v0 - k * dr.v0 / steps; const depth = 1.0 + k * 0.32;
          parts.add('concrete', box(dr.w + 0.8 + k * 0.2, hh + 0.2, depth), new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation(dr.u0 + dr.w / 2, hh / 2 - 0.1, depth / 2)));
        }
      }
      // stříška jen na výslovné přání dat (canopy: true); dřív se kreslila u každých dveří
      if (dr.d.canopy === true && dr.w >= 1.0) {
        parts.add('canopy', box(dr.w + 1.2, 0.14, 1.3), new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation(dr.u0 + dr.w / 2, dr.v0 + dr.h + 0.45, 0.65)));
        parts.add('sill', box(dr.w + 1.22, 0.06, 1.32), new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation(dr.u0 + dr.w / 2, dr.v0 + dr.h + 0.54, 0.65)));
      }
    }
    // okna
    const edgeOk = !win.edges || win.edges.includes(i);
    const placed = []; // { fl, k, uc, u0, v0 }
    let grid = null;   // osy oken této stěny { n, start, sp, ww, wh, fh, floors }
    if (win.floors !== 0 && edgeOk && L > 2.5) {
      const floors = win.floors ?? Math.max(1, Math.floor((eave - base) / 3.2));
      const fh = win.floor_h ?? 3.3, ww = win.w ?? 1.5, wh = win.h ?? 1.8, sill = win.sill ?? 0.9, sp = win.spacing ?? 2.6;
      const n = Math.max(0, Math.floor((L - 1.2 - ww) / sp) + 1);
      const start = (L - (n - 1) * sp) / 2;
      grid = { n, start, sp, ww, wh, fh, floors, sill };
      for (let fl = 0; fl < floors; fl++) {
        const v0 = base + fl * fh + sill;
        if (v0 + wh > (decor ? cTop - 0.05 : eave - 0.25)) continue;
        for (let k = 0; k < n; k++) {
          const uc = start + k * sp, u0 = uc - ww / 2;
          if (doorRects.some(dr => u0 < dr.u0 + dr.w + 0.3 && u0 + ww > dr.u0 - 0.3 && v0 < dr.v0 + dr.h + 0.6)) continue;
          if (flatWin) flatWindow(parts, m, u0, v0, ww, wh, { mullions: win.mullions });
          else {
            holes.push([[u0, v0], [u0 + ww, v0], [u0 + ww, v0 + wh], [u0, v0 + wh]]);
            windowAt(parts, m, u0, v0, ww, wh, { depth: 0.16, mullions: win.mullions });
          }
          placed.push({ fl, k, uc, u0, v0 });
        }
      }
    }
    // štukový dekor fasády (facade.decor): lizény, zapuštěná pole pod okny patra, vlysy nad okny, sklepní okénka
    if (decor && grid && grid.n > 0) {
      const { n, start, sp, ww, wh } = grid;
      const lw = 0.45, lz = 0.03;
      const axes = []; for (let k = 0; k < n; k++) axes.push(start + k * sp);
      const lesU = [0, L - lw]; // nárožní lizény
      if (sp - ww > lw + 0.25) for (let k = 0; k + 1 < n; k++) lesU.push((axes[k] + axes[k + 1]) / 2 - lw / 2);
      for (const u0 of lesU) {
        if (doorRects.some(dr => u0 < dr.u0 + dr.w + 0.05 && u0 + lw > dr.u0 - 0.05)) continue;
        slab(parts, 'facade', m, u0, u0 + lw, plinthH, cTop, lz);
        slab(parts, 'decor', m, u0 - 0.05, u0 + lw + 0.05, cTop - 0.14, cTop, lz + 0.03); // hlavice
        slab(parts, 'decor', m, u0 + 0.09, u0 + lw - 0.09, cTop - 0.95, cTop - 0.14, lz + 0.025); // visutý štuk
      }
      const byFl = new Map(); for (const p of placed) { if (!byFl.has(p.fl)) byFl.set(p.fl, new Map()); byFl.get(p.fl).set(p.k, p); }
      const flList = [...byFl.keys()].sort((x, y) => x - y);
      const topFl = flList[flList.length - 1];
      for (const p of placed) {
        // zapuštěné pole pod okny patra (vnoření 2 cm)
        if (p.fl > 0) {
          const below = byFl.get(p.fl - 1);
          const lowTop = below && below.get(p.k) ? below.get(p.k).v0 + wh : Math.max(...doorRects.filter(dr => Math.abs(dr.u0 + dr.w / 2 - p.uc) < ww).map(dr => dr.v0 + dr.h), p.v0 - grid.fh + wh);
          const gap = p.v0 - lowTop;
          const ph = Math.min(1.4, gap - 0.5);
          if (ph > 0.4) {
            const pu0 = p.u0 + 0.02, pu1 = p.u0 + ww - 0.02, pv1 = p.v0 - 0.14, pv0 = pv1 - ph;
            holes.push([[pu0, pv0], [pu1, pv0], [pu1, pv1], [pu0, pv1]]);
            recess(parts, m, pu0, pu1, pv0, pv1, 0.02);
          }
        }
        // vlys nad okny nejvyššího podlaží
        if (p.fl === topFl) {
          const g0 = p.v0 + wh + 0.06, g1 = cTop - 0.05;
          if (g1 - g0 > 0.2) slab(parts, 'decor', m, p.u0 + 0.05, p.u0 + ww - 0.05, g0 + Math.max(0, (g1 - g0 - 0.34) / 2), g1 - Math.max(0, (g1 - g0 - 0.34) / 2), 0.03);
        }
        // sklepní okénko s mříží v ose okna přízemí
        if (p.fl === 0 && decor.basement !== false) {
          const wx = a[0] + (b[0] - a[0]) * p.uc / L, wy = a[1] + (b[1] - a[1]) * p.uc / L;
          const tl = H(wx, wy) - y0; // terén u fasády (nad základnou)
          // sklepní okénko zhruba čtvercové (0,50 × 0,46 m) jako na škole
          const bv0 = Math.max(tl + 0.1, plinthH - 0.68), bv1 = bv0 + 0.46;
          if (bv1 <= plinthH - 0.07) {
            const bu0 = p.uc - 0.25, bu1 = p.uc + 0.25;
            plHoles.push([[bu0, bv0], [bu1, bv0], [bu1, bv1], [bu0, bv1]]);
            cellarWindow(parts, m, bu0, bu1, bv0, bv1);
          }
        }
      }
    }
    // horní stěna (od soklu)
    const outline = [[0, plinthH], [L, plinthH], ...top];
    parts.add('facade', shapeGeom(outline, holes.map(h => h.map(p => [p[0], Math.max(p[1], plinthH + 0.0005)])).filter(h => h[2][1] > plinthH + 0.01)), m);
    // sokl (o 2 cm předsazený)
    const pm = new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation(0, 0, 0.02));
    parts.add('plinth', shapeGeom([[-0.02, -0.3], [L + 0.02, -0.3], [L + 0.02, plinthH], [-0.02, plinthH]], plHoles), pm);
    // římsička soklu – přerušená u dveří, které soklem procházejí
    let spans = [[-0.02, L + 0.02]];
    for (const dr of doorRects) if (dr.v0 < plinthH) spans = spans.flatMap(([s0, s1]) => [[s0, Math.min(s1, dr.u0)], [Math.max(s0, dr.u0 + dr.w), s1]]).filter(([s0, s1]) => s1 - s0 > 0.02);
    for (const [s0, s1] of spans) parts.add('sill', box(s1 - s0, 0.02, 0.05), new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeTranslation((s0 + s1) / 2, plinthH, 0.0)));
  }
  // korunní římsa pod okapem (jen se štukovým dekorem)
  if (decor) {
    cornice(parts, ring, y0 + eave - cDrop, 'decor');
    if (!low) dentils(parts, ring, y0 + eave - cDrop, 'decor');
  }
  // ---------------------------------------------------------------- střecha
  const roofParts = new Parts();
  const Ye = y0 + eave;
  if (rect && rtype !== 'flat') {
    const { c, A, B } = fr; let a = fr.a, b = fr.b;
    const Yr = y0 + ridge;
    const P3 = (sa, sb, y) => V(c[0] + A[0] * sa + B[0] * sb, y, -(c[1] + A[1] * sa + B[1] * sb));
    const slope = rtype === 'shed' ? (Yr - Ye) / (2 * b) : (Yr - Ye) / b;
    const E = Ye - over * slope;
    const planes = [];
    const og = 0.35;
    if (rtype === 'gable') {
      planes.push([P3(-a - og, b + over, E), P3(a + og, b + over, E), P3(a + og, 0, Yr), P3(-a - og, 0, Yr)]);
      planes.push([P3(a + og, -b - over, E), P3(-a - og, -b - over, E), P3(-a - og, 0, Yr), P3(a + og, 0, Yr)]);
    } else if (rtype === 'hip' || rtype === 'pyramid') {
      const ra = rtype === 'pyramid' ? 0 : Math.max(0, a - b);
      const ao = a + over, bo = b + over;
      if (ra > 0.01) {
        planes.push([P3(-ao, bo, E), P3(ao, bo, E), P3(ra, 0, Yr), P3(-ra, 0, Yr)]);
        planes.push([P3(ao, -bo, E), P3(-ao, -bo, E), P3(-ra, 0, Yr), P3(ra, 0, Yr)]);
      } else {
        planes.push([P3(-ao, bo, E), P3(ao, bo, E), P3(0, 0, Yr)]);
        planes.push([P3(ao, -bo, E), P3(-ao, -bo, E), P3(0, 0, Yr)]);
      }
      planes.push([P3(ao, bo, E), P3(ao, -bo, E), P3(ra, 0, Yr)]);
      planes.push([P3(-ao, -bo, E), P3(-ao, bo, E), P3(-ra, 0, Yr)]);
    } else if (rtype === 'shed') {
      const Eh = Yr + over * slope;
      planes.push([P3(-a - og, -b - over, E), P3(a + og, -b - over, E), P3(a + og, b + over, Eh), P3(-a - og, b + over, Eh)].reverse());
    }
    for (const pl of planes) roofPlane(roofParts, pl, 0.22);
    // hřeben a nároží
    const capKey = 'ridge';
    const capR = 0.11;
    if (rtype === 'gable' || rtype === 'hip') {
      const ra = rtype === 'gable' ? a + og : Math.max(0, a - b);
      if (ra > 0.05) cylAlong(roofParts, capKey, P3(-ra, 0, Yr + 0.02), P3(ra, 0, Yr + 0.02), capR);
    }
    if (rtype === 'hip' || rtype === 'pyramid') {
      const ra = rtype === 'pyramid' ? 0 : Math.max(0, a - b);
      for (const [sa, sb] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) cylAlong(roofParts, capKey, P3(sa * (a + over), sb * (b + over), E + 0.02), P3(sa * ra, 0, Yr + 0.02), capR * 0.9);
    }
    // okapy a svody
    const gutters = [];
    if (rtype === 'gable') gutters.push([P3(-a - og, b + over + 0.06, E - 0.1), P3(a + og, b + over + 0.06, E - 0.1)], [P3(-a - og, -b - over - 0.06, E - 0.1), P3(a + og, -b - over - 0.06, E - 0.1)]);
    else if (rtype === 'shed') gutters.push([P3(-a - og, -b - over - 0.06, E - 0.1), P3(a + og, -b - over - 0.06, E - 0.1)]);
    else {
      const ao = a + over + 0.06, bo = b + over + 0.06;
      gutters.push([P3(-ao, bo, E - 0.1), P3(ao, bo, E - 0.1)], [P3(-ao, -bo, E - 0.1), P3(ao, -bo, E - 0.1)], [P3(ao, -bo, E - 0.1), P3(ao, bo, E - 0.1)], [P3(-ao, -bo, E - 0.1), P3(-ao, bo, E - 0.1)]);
    }
    for (const [g0, g1] of gutters) {
      const half = new THREE.CylinderGeometry(0.07, 0.07, g0.distanceTo(g1), 10, 1, false);
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), g1.clone().sub(g0).normalize());
      roofParts.add('gutter', half, new THREE.Matrix4().compose(g0.clone().add(g1).multiplyScalar(0.5), q, V(1, 1, 1)));
    }
    // svody v rozích půdorysu
    const dps = rtype === 'shed' ? [[-1, -1], [1, -1]] : rtype === 'gable' ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, -1], [1, 1]];
    for (const [sa, sb] of dps) {
      const x = sa * (a - 0.15), yb = sb * (b + 0.12);
      const top = P3(x, yb, E - 0.12), bot = P3(x, yb, y0 + 0.05);
      roofParts.add('gutter', cyl(0.05, 0.05, top.y - bot.y, 8, true), new THREE.Matrix4().makeTranslation(top.x, (top.y + bot.y) / 2, top.z));
      const elbow = P3(x, sb * (b + over + 0.06), E - 0.12);
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), elbow.clone().sub(top).normalize());
      roofParts.add('gutter', cyl(0.05, 0.05, elbow.distanceTo(top), 8, true), new THREE.Matrix4().compose(elbow.clone().add(top).multiplyScalar(0.5), q, V(1, 1, 1)));
    }
    // komíny
    for (const ch of roof.chimneys || []) {
      const hh = Yr + 0.9 - y0;
      parts.add('chimney', box(0.6, hh, 0.6), new THREE.Matrix4().makeTranslation(ch[0], y0 + hh / 2, -ch[1]));
      parts.add('sill', box(0.7, 0.06, 0.7), new THREE.Matrix4().makeTranslation(ch[0], y0 + hh + 0.03, -ch[1]));
    }
  } else {
    // plochá střecha: krytina v úrovni římsy, atika s oplechováním
    const s = new THREE.Shape(ring.map(p => new THREE.Vector2(p[0], p[1])));
    const g = new THREE.ShapeGeometry(s, 2); g.rotateX(-Math.PI / 2);
    g.translate(0, Ye + 0.05, 0);
    roofParts.add('roof', g);
    const capProf = [[-0.05, -0.12], [-0.05, 0.02], [0.32, 0.04], [0.32, -0.12], [-0.05, -0.12]];
    const closed = ring.concat([ring[0]]);
    const cap = extrudeAlong(closed, capProf.map(p => [p[0], p[1]]), () => Ye + parapet, { step: 2, capEnds: false });
    roofParts.add('gutter', cap);
    // vnitřní líc atiky
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const { m, L } = wallMatrix(a, b, y0);
      const inner = new THREE.PlaneGeometry(L, parapet); inner.rotateY(Math.PI); inner.translate(L / 2, eave + parapet / 2 + 0.025, -0.3);
      roofParts.add('facade', inner, m);
    }
  }
  const color = fac.color || '#e6dfcf';
  const mats = {
    facade: getMaterial(decor && decor.rustic !== false ? 'plaster-rustic' : 'plaster', color), reveal: getMaterial('plaster', color),
    decor: getMaterial('plaster', (decor && decor.color) || '#e4ded6'), panel: getMaterial('plaster', (decor && decor.panel) || '#bba892'),
    cellar: getMaterial('matte', '#15181a'), grille: getMaterial('steel-dark'), handle: getMaterial('sheet', '#b9a46a'), plinth: getMaterial('plaster', fac.plinth_color || '#8a8780'),
    glass: getMaterial('glass'), doorGlass: getMaterial('glass'), frame: getMaterial('pvc', win.frame || '#f4f4f0'), doorFrame: getMaterial('powder', (f.doors && f.doors[0] && f.doors[0].color) || 'RAL7016'),
    sill: getMaterial('sheet', '#7b7e80'), concrete: getMaterial('concrete'), canopy: getMaterial('plaster', '#f0f0ec'), chimney: getMaterial('matte', '#8a4a36'),
    roof: getMaterial('roof-' + (roof.material || (rtype === 'flat' ? 'flat' : 'tiles')), roof.color), soffit: decor && !roof.soffit ? getMaterial('plaster', decor.color || '#e4ded6') : getMaterial('wood', roof.soffit || '#c9a77c'),
    fascia: getMaterial('sheet', roof.fascia || '#4b4f52'), ridge: getMaterial('roof-' + (roof.material || 'tiles'), roof.color), gutter: getMaterial('sheet', roof.gutter || '#6b6f72'),
  };
  const grp = new THREE.Group();
  const walls = parts.build(k => mats[k] || (k.startsWith('doorWood:') ? getMaterial('paint', k.slice(9)) : getMaterial('matte')));
  const roofG = roofParts.build(k => mats[k]);
  grp.add(walls, roofG);
  // drobné části oken a dveří na nízké kvalitě stín nevrhají (stín otvoru dává stěna sama)
  const noCast = low ? LOW_NO_CAST : GLASS;
  grp.traverse(o => { if (o.isMesh) { o.castShadow = !noCast.has(o.name); o.receiveShadow = true; } });
  return grp;
}

const GLASS = new Set(['glass', 'doorGlass']);
const LOW_NO_CAST = new Set(['glass', 'doorGlass', 'frame', 'doorFrame', 'reveal', 'sill', 'grille', 'handle']);

function cylAlong(parts, key, a, b, r) {
  const d = b.clone().sub(a); const L = d.length(); if (L < 0.01) return;
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
  parts.add(key, cyl(r, r, L, 8, true), new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
}

// rovina střechy: horní plocha (krytina, UV: u po okapu, v po spádu), podhled, čelní prkna
function roofPlane(parts, pts, thick) {
  const n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0])).normalize();
  if (n.y < 0) { pts = pts.slice().reverse(); n.negate(); }
  const u = new THREE.Vector3().subVectors(pts[1], pts[0]); u.y = 0; u.normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize(); if (v.y < 0) v.negate();
  const o = pts[0];
  const p2 = pts.map(p => new THREE.Vector2(p.clone().sub(o).dot(u), p.clone().sub(o).dot(v)));
  const tris = THREE.ShapeUtils.triangulateShape(p2, []);
  const mk = (off, flip) => {
    const P = [], U = [];
    for (const t of tris) {
      const ids = flip ? [t[0], t[2], t[1]] : t;
      for (const i of ids) { const p = pts[i].clone().addScaledVector(n, off); P.push(p.x, p.y, p.z); U.push(p2[i].x, p2[i].y); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.computeVertexNormals();
    // zajistit správnou orientaci
    const nn = g.attributes.normal; if ((nn.getY(0) > 0) === flip) { g.index = null; const arr = g.attributes.position.array; for (let i = 0; i < arr.length; i += 9) for (let k = 0; k < 3; k++) { const t2 = arr[i + 3 + k]; arr[i + 3 + k] = arr[i + 6 + k]; arr[i + 6 + k] = t2; } const ua = g.attributes.uv.array; for (let i = 0; i < ua.length; i += 6) for (let k = 0; k < 2; k++) { const t2 = ua[i + 2 + k]; ua[i + 2 + k] = ua[i + 4 + k]; ua[i + 4 + k] = t2; } g.computeVertexNormals(); }
    return g;
  };
  parts.add('roof', mk(0, false));
  parts.add('soffit', mk(-thick, true));
  // čela
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const a2 = a.clone().addScaledVector(n, -thick), b2 = b.clone().addScaledVector(n, -thick);
    const g = new THREE.BufferGeometry();
    const P = [a, b, b2, a, b2, a2].flatMap(p => [p.x, p.y, p.z]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    const L = a.distanceTo(b);
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, L, 0, L, thick, 0, 0, L, thick, 0, thick], 2));
    g.computeVertexNormals();
    // normála ven ze středu roviny
    const ctr = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const nn = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, 0);
    if (nn.dot(mid.sub(ctr)) < 0) { const arr = g.attributes.position.array; for (let i2 = 0; i2 < arr.length; i2 += 9) for (let k = 0; k < 3; k++) { const t2 = arr[i2 + 3 + k]; arr[i2 + 3 + k] = arr[i2 + 6 + k]; arr[i2 + 6 + k] = t2; } g.computeVertexNormals(); }
    parts.add('fascia', g);
  }
}
