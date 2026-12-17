// Liniové prvky: obrubníky, ploty, zábradlí, brány, zdi.
import * as THREE from 'three';
import { getMaterial, makeCanvas, canvasTex, parseColor, isGalvanized } from '../materials.js';
import { H, M, Parts, box, cyl, cylBetween, boxBetween, extrudeAlong, pointsAlong, polyLength, pointAt, resample, DEG } from './util.js';

const zOk = (z) => Number.isFinite(z);
function groundY(x, y, z, off = 0) { return (zOk(z) ? z : H(x, y)) + off; }

// ------------------------------------------------------------------ obrubník
function roundedTopProfile(w, h, r, depth) {
  // pořadí: vpravo dole -> vpravo nahoře -> vlevo nahoře -> vlevo dole (s roste doleva)
  const P = [[-w / 2, -depth]];
  const arc = (cx, cy, a0, a1) => { for (let k = 0; k <= 3; k++) { const a = a0 + (a1 - a0) * k / 3; P.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  arc(-w / 2 + r, h - r, Math.PI, Math.PI / 2);
  arc(w / 2 - r, h - r, Math.PI / 2, 0);
  P.push([w / 2, -depth]);
  P.push([-w / 2, -depth]);
  return P;
}
export function buildCurb(f) {
  const line = f.line; if (!line || line.length < 2) return null;
  const w = f.width || 0.15;
  const r = w >= 0.15 ? 0.02 : w >= 0.1 ? 0.012 : 0.008;
  const hs = Array.isArray(f.height) ? f.height : null;
  const href = hs ? Math.max(...hs) : (f.height ?? 0.12);
  const base = f.base ?? 0.01; // výška nižší strany (vozovky) nad terénem
  const depth = 0.25 + (hs ? href - Math.min(...hs) : 0);
  const prof = roundedTopProfile(w, href, r, depth);
  // výška po délce (pole výšek ve vrcholech)
  const cum = [0]; for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const hAt = (s) => {
    if (!hs) return href;
    for (let i = 0; i + 1 < cum.length; i++) if (s <= cum[i + 1] + 1e-6) { const t = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1); return hs[i] + (hs[i + 1] - hs[i]) * Math.min(1, Math.max(0, t)); }
    return hs[hs.length - 1];
  };
  const geo = extrudeAlong(line, prof, (x, y, z, s) => groundY(x, y, z, base) + hAt(s) - href, { step: 0.5 });
  const mesh = new THREE.Mesh(geo, getMaterial(f.material === 'granite' ? 'concrete' : 'curb', f.material === 'granite' ? '#9a9890' : undefined));
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------ textury pletiva a panelů
let meshTexCache = {};
function wireTexture(kind) {
  if (meshTexCache[kind]) return meshTexCache[kind];
  let c, rep;
  if (kind === 'diamond') { // čtyřhranné pletivo 50 mm, drát s PVC ~3 mm
    const S = 512; c = makeCanvas(S, S); const g = c.getContext('2d');
    const n = 10; const d = S / n; // 10 ok na 0,5 m
    g.strokeStyle = '#fff'; g.lineWidth = 3.4; g.lineCap = 'round';
    for (let k = -n; k <= 2 * n; k++) {
      g.beginPath(); g.moveTo(k * d, 0); g.lineTo(k * d + S, S); g.stroke();
      g.beginPath(); g.moveTo(k * d, 0); g.lineTo(k * d - S, S); g.stroke();
    }
    rep = [0.5, 0.5];
  } else if (kind === 'net') { // záchytná síť: uzlovaná PP šňůra ~4 mm, oko 100 mm (dlaždice 0,5 m)
    const S = 512; c = makeCanvas(S, S); const g = c.getContext('2d');
    const n = 5, d = S / n;
    g.strokeStyle = '#fff'; g.lineWidth = 4.2; g.lineCap = 'round';
    for (let k = 0; k <= n; k++) {
      // mírně zvlněná vlákna
      g.beginPath(); for (let y = 0; y <= S; y += 16) { const x = k * d + Math.sin(y / S * Math.PI * 2 * n) * 1.6; y ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
      g.beginPath(); for (let x = 0; x <= S; x += 16) { const y = k * d + Math.sin(x / S * Math.PI * 2 * n + 1) * 1.6; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    }
    g.fillStyle = '#fff'; // uzly
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { g.beginPath(); g.arc(i * d, j * d, 5.5, 0, 6.28); g.fill(); }
    rep = [0.5, 0.5];
  } else { // svařovaný panel: svislé dráty po 50 mm, vodorovné po 200 mm (dvojité)
    const S = 512; c = makeCanvas(S, S); const g = c.getContext('2d');
    g.fillStyle = '#fff';
    const px = S / 0.4; // 0,4 m na dlaždici
    for (let k = 0; k < 8; k++) g.fillRect(k * 0.05 * px - 2.6, 0, 5.2, S);
    for (let k = 0; k < 2; k++) { g.fillRect(0, k * 0.2 * px - 2.6, S, 5.2); g.fillRect(0, k * 0.2 * px + 7, S, 4); }
    rep = [0.4, 0.4];
  }
  const t = canvasTex(c, { repeat: true }); t.repeat.set(1 / rep[0], 1 / rep[1]);
  meshTexCache[kind] = t;
  return t;
}
const wireMats = {};
function wireMaterial(kind, color) {
  const key = kind + color;
  if (wireMats[key]) return wireMats[key];
  const t = wireTexture(kind);
  const net = kind === 'net';
  const m = new THREE.MeshStandardMaterial({ color: parseColor(color, net ? 0x2c4f31 : 0x1d4d33), alphaMap: t, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide,
    roughness: net ? 0.85 : 0.55, metalness: net ? 0 : (isGalvanized(color) ? 0.6 : 0.2), depthWrite: false });
  wireMats[key] = m;
  return m;
}
// svislý pás podél lomené čáry (UV u = délka, v = výška)
function ribbonWall(pts, y0Fn, h0, h1, bends) {
  const path = resample(pts, 0.5);
  const P = [], U = [], I = [];
  // svislé řezy: profil od h0 do h1 s V-prolisy (bends = [výška středu prolisu])
  const prof = [h0];
  if (bends) for (const b of bends) prof.push(b - 0.05, b, b + 0.05);
  prof.push(h1);
  prof.sort((a, b) => a - b);
  let dist = 0;
  for (let i = 0; i < path.length; i++) {
    if (i > 0) dist += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    const p = path[i];
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const nx = -dy, ny = dx;
    const y0 = y0Fn(p[0], p[1], p[2]);
    for (const hh of prof) {
      const isB = bends && bends.some(bb => Math.abs(bb - hh) < 1e-6);
      const o = isB ? 0.035 : 0;
      P.push(p[0] + nx * o, y0 + hh, -(p[1] + ny * o)); U.push(dist, hh);
    }
  }
  const np = prof.length;
  for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k + 1 < np; k++) {
    const a = i * np + k, b = (i + 1) * np + k, c = (i + 1) * np + k + 1, d = i * np + k + 1;
    I.push(a, b, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ ploty
export function buildFence(f) {
  const line = f.line; if (!line || line.length < 2) return null;
  const type = f.type || 'mesh';
  const h = f.height ?? 1.5;
  const off = f.offset ?? 0;
  const yF = (x, y, z) => groundY(x, y, z, off);
  const parts = new Parts();
  const grp = new THREE.Group();
  const color = f.color || (type === 'wood' ? undefined : (type === 'bars' ? 'RAL7016' : 'RAL6005'));
  const metalKey = isGalvanized(f.color) ? 'galv' : 'powder';
  // sloupky mohou mít jinou barvu než výplň (post_color), např. červené sloupky a zelené pletivo
  const postKey = f.post_color ? 'post' : metalKey;
  const spacing = f.posts || (type === 'wood' ? 2.0 : 2.5);
  const posts = postsAlong(line, spacing);
  const withBase = type === 'concrete-base' || f.base;
  const baseH = withBase ? (typeof f.base === 'number' ? f.base : 0.2) : 0;

  if (type === 'net') {
    // záchytná síť u hřiště: ocelové sloupky Ø 76 mm, nosná lanka nahoře a dole, síť z PP šňůry
    const sp = f.posts || 3.0;
    const nposts = postsAlong(line, sp);
    for (const p of nposts) {
      const y0 = yF(p.x, p.y, p.z);
      parts.add(postKey, cyl(0.038, 0.038, h + 0.8, 12), M(p.x, y0 + (h + 0.8) / 2 - 0.8, -p.y));
      parts.add('plastic', cyl(0.041, 0.041, 0.03, 12), M(p.x, y0 + h + 0.015, -p.y));
      for (const ch of [0.12, h * 0.5, h - 0.08]) parts.add(postKey, cyl(0.044, 0.044, 0.04, 10), M(p.x, y0 + ch, -p.y));
    }
    for (const p of [nposts[0], nposts[nposts.length - 1]]) { // šikmé vzpěry na koncích
      const dir = p === nposts[0] ? 1 : -1;
      const a = new THREE.Vector3(p.x, yF(p.x, p.y, p.z) + h * 0.62, -p.y);
      const bx = p.x + p.dir[0] * dir * 1.6, by = p.y + p.dir[1] * dir * 1.6;
      const b = new THREE.Vector3(bx, H(bx, by) + off - 0.1, -by);
      const [g, m] = cylBetween(a, b, 0.03, 8); parts.add(postKey, g, m);
    }
    for (const wh of [0.06, h - 0.06]) {
      const path = resample(line, 1.0);
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i], b = path[i + 1];
        const [g, m] = cylBetween(new THREE.Vector3(a[0], yF(a[0], a[1], a[2]) + wh, -a[1]), new THREE.Vector3(b[0], yF(b[0], b[1], b[2]) + wh, -b[1]), 0.004, 4);
        parts.add('galv', g, m);
      }
    }
    const mg = ribbonWall(line, yF, 0.04, h - 0.04, null);
    const mm = new THREE.Mesh(mg, wireMaterial('net', f.color || '#2c4f31')); mm.castShadow = false; mm.receiveShadow = false; mm.renderOrder = 2;
    grp.add(mm);
  } else if (type === 'mesh' || type === 'concrete-base') {
    for (const p of posts) {
      const y0 = yF(p.x, p.y, p.z);
      parts.add(postKey, cyl(0.024, 0.024, h + 0.45, 10), M(p.x, y0 + (h + 0.45) / 2 - 0.45, -p.y));
      parts.add(postKey, cyl(0.028, 0.028, 0.03, 10), M(p.x, y0 + h + 0.015, -p.y));
    }
    // vzpěry na koncích a v lomech
    for (const p of [posts[0], posts[posts.length - 1]]) {
      const dir = p === posts[0] ? 1 : -1;
      const a = new THREE.Vector3(p.x, yF(p.x, p.y, p.z) + h * 0.66, -p.y);
      const bx = p.x + p.dir[0] * dir * 1.0, by = p.y + p.dir[1] * dir * 1.0;
      const b = new THREE.Vector3(bx, H(bx, by) + off - 0.1, -by);
      const [g, m] = cylBetween(a, b, 0.019, 8); parts.add(postKey, g, m);
    }
    // napínací dráty
    const wires = [0.1 + baseH, h * 0.5 + baseH / 2, h - 0.03];
    for (const wh of wires) {
      const path = resample(line, 1.0);
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i], b = path[i + 1];
        const [g, m] = cylBetween(new THREE.Vector3(a[0], yF(a[0], a[1], a[2]) + wh, -a[1]), new THREE.Vector3(b[0], yF(b[0], b[1], b[2]) + wh, -b[1]), 0.002, 4);
        parts.add(metalKey, g, m);
      }
    }
    const mg = ribbonWall(line, yF, baseH + 0.02, h, null);
    const mm = new THREE.Mesh(mg, wireMaterial('diamond', color)); mm.castShadow = false; mm.receiveShadow = false; mm.renderOrder = 2;
    grp.add(mm);
    if (withBase) addBaseBoards(parts, line, yF, baseH);
  } else if (type === 'panel') {
    for (const p of posts) {
      const y0 = yF(p.x, p.y, p.z); const ry = Math.atan2(p.dir[1], p.dir[0]);
      parts.add(postKey, box(0.06, h + 0.55, 0.04), M(p.x, y0 + (h + 0.55) / 2 - 0.5, -p.y, ry));
      parts.add('plastic', box(0.065, 0.012, 0.045), M(p.x, y0 + h + 0.05, -p.y, ry));
      for (const ch of [0.25, h * 0.5, h - 0.2]) parts.add(postKey, box(0.08, 0.04, 0.06), M(p.x, y0 + ch, -p.y, ry));
    }
    const bends = h > 1.2 ? [0.35, h - 0.45] : [0.35];
    const mg = ribbonWall(line, yF, baseH + 0.03, h, bends.map(b => b + baseH));
    const mm = new THREE.Mesh(mg, wireMaterial('panel', color)); mm.castShadow = false; mm.renderOrder = 2;
    grp.add(mm);
    if (withBase) addBaseBoards(parts, line, yF, baseH);
  } else if (type === 'wood') {
    for (const p of posts) {
      const y0 = yF(p.x, p.y, p.z); const ry = Math.atan2(p.dir[1], p.dir[0]);
      parts.add('woodpost', box(0.1, h + 0.1, 0.1), M(p.x, y0 + (h + 0.1) / 2 - 0.05, -p.y, ry));
    }
    // dvě vodorovné latě + laťky po 12 cm
    const L = polyLength(line);
    for (const rh of [0.25, h - 0.3]) {
      const path = resample(line, 50);
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i], b = path[i + 1];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]); const ry = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
        const yy = (yF(a[0], a[1], a[2]) + yF(b[0], b[1], b[2])) / 2;
        parts.add('wood', box(len, 0.08, 0.04), M(mid[0] + nx * 0.07, yy + rh, -(mid[1] + ny * 0.07), ry));
      }
    }
    for (let s = 0.06; s < L; s += 0.12) {
      const p = pointAt(line, s); const ry = Math.atan2(p.dir[1], p.dir[0]);
      const nx = -p.dir[1], ny = p.dir[0];
      const y0 = yF(p.x, p.y, p.z);
      parts.add('wood', box(0.08, h - 0.08, 0.02), M(p.x + nx * 0.1, y0 + 0.04 + (h - 0.08) / 2, -(p.y + ny * 0.1), ry));
    }
  } else if (type === 'bars') {
    railFill(parts, line, yF, h, { postW: 0.06, spacing, barStep: 0.12, bar: 0.02, rail: [0.04, 0.02], key: metalKey, postKey, bottom: 0.12 + baseH });
    if (withBase) addBaseBoards(parts, line, yF, baseH);
  }
  const mats = {
    galv: getMaterial('galvanized'), powder: getMaterial('powder', isGalvanized(color) ? undefined : color), plastic: getMaterial('plastic', '#1a1a1a'),
    wood: getMaterial('wood', f.color || '#a07850'), woodpost: getMaterial('wood', f.post_color || '#7a5a3a'), concrete: getMaterial('concrete'),
    post: f.post_color ? (isGalvanized(f.post_color) ? getMaterial('galvanized') : getMaterial('powder', f.post_color)) : null,
  };
  const solid = parts.build(k => mats[k]);
  grp.add(solid);
  return grp;
}
function addBaseBoards(parts, line, yF, bh) {
  const path = resample(line, 2.5);
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ry = Math.atan2(b[1] - a[1], b[0] - a[0]); const yy = Math.min(yF(a[0], a[1], a[2]), yF(b[0], b[1], b[2]));
    parts.add('concrete', box(len - 0.01, bh + 0.1, 0.05), M((a[0] + b[0]) / 2, yy + (bh - 0.1) / 2, -(a[1] + b[1]) / 2, ry));
  }
}
function postsAlong(line, spacing) {
  // sloupky ve vrcholech a mezi nimi po max. spacing
  const out = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / spacing - 1e-6));
    const dir = [(b[0] - a[0]) / (L || 1), (b[1] - a[1]) / (L || 1)];
    for (let k = 0; k < n; k++) { const t = k / n; out.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: (a[2] ?? NaN) + ((b[2] ?? NaN) - (a[2] ?? NaN)) * t, dir }); }
  }
  const l = line[line.length - 1], p = line[line.length - 2]; const L = Math.hypot(l[0] - p[0], l[1] - p[1]) || 1;
  out.push({ x: l[0], y: l[1], z: l[2] ?? NaN, dir: [(l[0] - p[0]) / L, (l[1] - p[1]) / L] });
  return out;
}

// rám se svislou výplní (zábradlí, plot z tyčí, výplň brány)
function railFill(parts, line, yF, h, o) {
  const posts = postsAlong(line, o.spacing);
  for (const p of posts) {
    const y0 = yF(p.x, p.y, p.z); const ry = Math.atan2(p.dir[1], p.dir[0]);
    const pk = o.postKey || o.key;
    if (o.round) parts.add(pk, cyl(o.postW / 2, o.postW / 2, h + 0.4, 12), M(p.x, y0 + (h + 0.4) / 2 - 0.4, -p.y));
    else parts.add(pk, box(o.postW, h + 0.4, o.postW), M(p.x, y0 + (h + 0.4) / 2 - 0.4, -p.y, ry));
    if (o.round) parts.add(pk, cyl(o.postW / 2 + 0.003, o.postW / 2 + 0.003, 0.012, 12), M(p.x, y0 + h + 0.006, -p.y));
    else parts.add(pk, box(o.postW + 0.006, 0.01, o.postW + 0.006), M(p.x, y0 + h + 0.005, -p.y, ry));
  }
  // vodorovné madlo / pásnice a svislé výplně po úsecích mezi sloupky
  for (let i = 0; i + 1 < posts.length; i++) {
    const a = posts[i], b = posts[i + 1];
    const ya = yF(a.x, a.y, a.z), yb = yF(b.x, b.y, b.z);
    const rails = o.rails || [h - o.rail[0] / 2, o.bottom];
    for (const rh of rails) {
      const A = new THREE.Vector3(a.x, ya + rh, -a.y), B = new THREE.Vector3(b.x, yb + rh, -b.y);
      if (o.pipe) { const [g, m] = cylBetween(A, B, o.pipe, 10); parts.add(o.key, g, m); }
      else { const [g, m] = boxBetween(A, B, o.rail[0], o.rail[1]); parts.add(o.key, g, m); }
    }
    if (o.barStep) {
      const len = Math.hypot(b.x - a.x, b.y - a.y); const n = Math.floor((len - o.postW) / o.barStep);
      const ry = Math.atan2(b.y - a.y, b.x - a.x);
      const top = rails[0] - (o.pipe ? 0 : o.rail[0] / 2), bot = rails[rails.length - 1] + (o.pipe ? 0 : o.rail[0] / 2);
      for (let k = 1; k <= n; k++) {
        const t = (o.postW / 2 + k * (len - o.postW) / (n + 1)) / len;
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, y0 = ya + (yb - ya) * t;
        const bh = top - bot;
        if (o.roundBars) parts.add(o.key, cyl(o.bar / 2, o.bar / 2, bh, 8, true), M(x, y0 + bot + bh / 2, -y));
        else parts.add(o.key, box(o.bar, bh, o.bar), M(x, y0 + bot + bh / 2, -y, ry));
      }
    }
  }
}

// ------------------------------------------------------------------ zábradlí
export function buildRailing(f) {
  const line = f.line; if (!line || line.length < 2) return null;
  const h = f.height ?? 1.1;
  const off = f.offset ?? 0.14;
  const yF = (x, y, z) => groundY(x, y, z, off);
  const parts = new Parts();
  const color = f.color || 'galvanized';
  const galv = isGalvanized(color);
  const key = galv ? 'galv' : 'powder';
  const postKey = f.post_color ? 'post' : key;
  if ((f.type || 'school') === 'pipe') {
    railFill(parts, line, yF, h, { postW: 0.06, spacing: 2.0, round: true, rails: [h - 0.03, h * 0.5], pipe: 0.024, key, postKey, bottom: 0.2 });
  } else {
    // školní zábradlí proti vybíhání: madlo trubka Ø48, pásnice 40×40, svislé výplně Ø16 po 110 mm
    railFill(parts, line, yF, h, { postW: 0.06, spacing: 2.0, round: false, rails: [h - 0.024, h - 0.12, 0.12], rail: [0.04, 0.04], key, postKey, barStep: 0.11, bar: 0.016, roundBars: true, bottom: 0.12 });
    // madlo
    const posts = postsAlong(line, 2.0);
    for (let i = 0; i + 1 < posts.length; i++) {
      const a = posts[i], b = posts[i + 1];
      const [g, m] = cylBetween(new THREE.Vector3(a.x, yF(a.x, a.y, a.z) + h, -a.y), new THREE.Vector3(b.x, yF(b.x, b.y, b.z) + h, -b.y), 0.024, 12);
      parts.add(key, g, m);
    }
  }
  const mats = { galv: getMaterial('galvanized'), powder: galv ? null : getMaterial('powder', color),
    post: f.post_color ? (isGalvanized(f.post_color) ? getMaterial('galvanized') : getMaterial('powder', f.post_color)) : null };
  return parts.build(k => mats[k]);
}

// ------------------------------------------------------------------ brány
export function buildGate(f) {
  const line = f.line; if (!line || line.length < 2) return null;
  const a = line[0], b = line[line.length - 1];
  const W = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir = [(b[0] - a[0]) / W, (b[1] - a[1]) / W];
  const nrm = [-dir[1], dir[0]]; // vlevo
  const h = f.height ?? 1.5;
  const type = f.type || 'swing-double';
  const open = Math.min(1, Math.max(0, f.open ?? 0));
  const off = f.offset ?? 0;
  const color = f.color || 'RAL6005';
  const galv = isGalvanized(color);
  const key = galv ? 'galv' : 'powder';
  const ya = groundY(a[0], a[1], a[2], off), yb = groundY(b[0], b[1], b[2], off);
  const y0 = Math.min(ya, yb);
  const parts = new Parts();
  const ry = Math.atan2(dir[1], dir[0]);
  const side = f.swing_side === -1 ? -1 : 1;
  // sloupky brány 100×100
  for (const p of [a, b]) {
    parts.add(key, box(0.1, h + 0.6, 0.1), M(p[0], y0 + (h + 0.6) / 2 - 0.45, -p[1], ry));
    parts.add(key, box(0.11, 0.01, 0.11), M(p[0], y0 + h + 0.155, -p[1], ry));
  }
  // křídlo: rám 60×40 + svislá výplň Ø20 po 110 mm (lokálně podél +X od 0 do len)
  const leaf = (len, hh, mat4) => {
    const lp = new Parts();
    const fr = 0.05;
    lp.add(key, box(len, fr, 0.04), M(len / 2, hh - fr / 2, 0));
    lp.add(key, box(len, fr, 0.04), M(len / 2, 0.06 + fr / 2, 0));
    lp.add(key, box(fr, hh - 0.06, 0.04), M(fr / 2, 0.06 + (hh - 0.06) / 2, 0));
    lp.add(key, box(fr, hh - 0.06, 0.04), M(len - fr / 2, 0.06 + (hh - 0.06) / 2, 0));
    const n = Math.floor((len - 2 * fr) / 0.11);
    for (let k = 1; k <= n; k++) lp.add(key, cyl(0.01, 0.01, hh - 0.06 - 2 * fr, 8, true), M(fr + k * (len - 2 * fr) / (n + 1), 0.06 + fr + (hh - 0.06 - 2 * fr) / 2, 0));
    for (const [k, arr] of lp.map) for (const g of arr) parts.add(k, g, mat4);
  };
  const leafH = h - 0.05;
  if (type === 'sliding') {
    const sd = f.slide_dir === -1 ? -1 : 1;
    const len = W * 1.4;
    const shift = open * W * sd;
    // křídlo začíná v a, přesahuje (protiváha) za b
    const ox = a[0] + dir[0] * shift, oy = a[1] + dir[1] * shift;
    const m4 = M(ox, y0 + 0.08, -oy, ry);
    leaf(len, leafH - 0.08, m4);
    // spodní nosník (pojezdový profil)
    parts.add(key, box(len, 0.1, 0.08), new THREE.Matrix4().multiplyMatrices(m4, M(len / 2, 0.0, 0)));
    // pojezdové vozíky a betonový základ za sloupkem b
    const cx = b[0] + dir[0] * W * 0.35, cy = b[1] + dir[1] * W * 0.35;
    parts.add('concrete', box(W * 0.6, 0.1, 0.3), M(cx, y0 - 0.03, -cy, ry));
    for (const t of [0.15, 0.5]) { const x = b[0] + dir[0] * W * t, y = b[1] + dir[1] * W * t; parts.add('dark', box(0.25, 0.12, 0.12), M(x, y0 + 0.0, -y, ry)); }
    if (f.electric) {
      const mx = b[0] + dir[0] * 0.45 + nrm[0] * 0.22, my = b[1] + dir[1] * 0.45 + nrm[1] * 0.22;
      parts.add('motor', box(0.3, 0.36, 0.2), M(mx, y0 + 0.18, -my, ry));
      parts.add('dark', box(0.3, 0.04, 0.22), M(mx, y0 + 0.36, -my, ry));
    }
  } else {
    const leaves = type === 'swing-single' ? [[a, 1, W]] : [[a, 1, W / 2], [b, -1, W / 2]];
    for (const [p, s, len] of leaves) {
      const ang = ry + (s > 0 ? 0 : Math.PI) + side * s * open * Math.PI / 2 * 0.95;
      const px = p[0] + dir[0] * s * 0.06, py = p[1] + dir[1] * s * 0.06;
      const m4 = M(px, y0 + 0.05, -py, ang);
      leaf(len - 0.08, leafH - 0.05, m4);
      // panty
      for (const hh of [0.25, leafH - 0.3]) parts.add('dark', cyl(0.018, 0.018, 0.12, 8), M(p[0] + dir[0] * s * 0.055, y0 + hh, -(p[1] + dir[1] * s * 0.055)));
      if (f.electric) {
        // lineární pohon mezi sloupkem a křídlem
        const ax = p[0] + nrm[0] * side * 0.12 + dir[0] * s * 0.02, ay = p[1] + nrm[1] * side * 0.12 + dir[1] * s * 0.02;
        const la = ang; const lx = px + Math.cos(la) * 0.75, ly = py + Math.sin(la) * 0.75;
        const A = new THREE.Vector3(ax, y0 + 0.5, -ay), B = new THREE.Vector3(lx + nrm[0] * side * 0.05, y0 + 0.5, -(ly + nrm[1] * side * 0.05));
        const [g, m] = boxBetween(A, B, 0.08, 0.09, 0); parts.add('motor', g, m);
      }
    }
  }
  if (f.electric) {
    // výstražný maják a fotobuňky
    parts.add('dark', cyl(0.05, 0.06, 0.06, 12), M(a[0], y0 + h + 0.19, -a[1]));
    parts.add('lamp', cyl(0.045, 0.05, 0.1, 12), M(a[0], y0 + h + 0.27, -a[1]));
    for (const p of [a, b]) parts.add('dark', box(0.06, 0.1, 0.035), M(p[0] + nrm[0] * 0.07, y0 + 0.5, -(p[1] + nrm[1] * 0.07), ry));
  }
  const mats = {
    galv: getMaterial('galvanized'), powder: galv ? null : getMaterial('powder', color), concrete: getMaterial('concrete'), dark: getMaterial('plastic', '#202224'),
    motor: getMaterial('plastic', '#d9d9d4'), lamp: new THREE.MeshStandardMaterial({ color: 0xff8a1a, emissive: 0x7a3300, roughness: 0.3, transparent: true, opacity: 0.9 }),
  };
  return parts.build(k => mats[k]);
}

// ------------------------------------------------------------------ zdi
export function buildWall(f) {
  const line = f.line; if (!line || line.length < 2) return null;
  const h = f.height ?? 1.0, w = f.width ?? 0.3;
  const matName = f.material || 'concrete';
  const stone = matName === 'stone';
  // lomová zídka má silnou betonovou krycí desku (0,12 m, přesah 0,05 m); horní hrana zůstává h + 0,06 m
  const capH = stone ? 0.12 : 0.06, capO = stone ? 0.05 : 0.03;
  const bodyTop = stone ? h + 0.06 - capH : h;
  const prof = [[-w / 2, -0.3], [-w / 2, bodyTop], [w / 2, bodyTop], [w / 2, -0.3], [-w / 2, -0.3]];
  const geo = extrudeAlong(line, prof, (x, y, z) => groundY(x, y, z, 0), { step: 1 });
  let mat;
  if (matName === 'plaster') mat = getMaterial('plaster', f.color || '#ddd6c6');
  else if (matName === 'brick') mat = getMaterial('matte', f.color || '#9b4b32');
  else if (stone) mat = getMaterial('stone-rubble', f.color || '#6e6359');
  else mat = getMaterial('concrete', f.color);
  const grp = new THREE.Group();
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; grp.add(m);
  // stříška / krycí deska
  const cw = w + 2 * capO;
  const cap = stone
    ? [[-cw / 2, bodyTop - 0.001], [-cw / 2, h + 0.05], [-cw / 2 + 0.012, h + 0.06], [cw / 2 - 0.012, h + 0.06], [cw / 2, h + 0.05], [cw / 2, bodyTop - 0.001], [-cw / 2, bodyTop - 0.001]]
    : [[-cw / 2, h - 0.001], [-cw / 2, h + 0.04], [0, h + 0.06], [cw / 2, h + 0.04], [cw / 2, h - 0.001], [-cw / 2, h - 0.001]];
  const cg = extrudeAlong(line, cap, (x, y, z) => groundY(x, y, z, 0), { step: 1 });
  const cm = new THREE.Mesh(cg, getMaterial('concrete', stone ? (f.cap_color || '#a39a92') : '#b9b6ae')); cm.castShadow = true; cm.receiveShadow = true; grp.add(cm);
  return grp;
}
