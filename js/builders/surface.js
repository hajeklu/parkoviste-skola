// Povrchy (desky sledující terén), vodorovné značení (dekály) a překryvné zóny.
import * as THREE from 'three';
import { getSurfaceMaterial, surfaceDefaults, makeCanvas, canvasTex, mulberry32, getMaterial, getQuality } from '../materials.js';
import { H, drapedGeometry, skirtGeometry, cleanRing, ringArea, longestEdgeAngle, centroid, offsetLine, polyLength, pointAt, gridTriangulate, DEG, mergeGeometries, rampOffsetFn } from './util.js';

function zOf(p) { return (p && p.length > 2 && Number.isFinite(p[2])) ? p[2] : NaN; }

export function buildSurface(f) {
  const outer = cleanRing(f.polygon || []);
  if (outer.length < 3) return null;
  const holes = (f.holes || []).map(cleanRing).filter(h => h.length >= 3);
  const mat = getSurfaceMaterial(f.material || 'concrete');
  const offset = f.offset ?? mat.offset;
  const hasZ = outer.every(p => Number.isFinite(zOf(p)));
  // náběh (ramp): offset se mění podél osy from → to; desku, boky i spodní hranu boků počítá z téhož offsetu
  const ramp = rampOffsetFn(f.ramp, offset);
  const yTop = ramp
    ? (x, y, z) => ((hasZ && Number.isFinite(z)) ? z : H(x, y)) + ramp(x, y)
    : (x, y, z) => (hasZ && Number.isFinite(z)) ? z + (f.offset ?? 0) : H(x, y) + offset;
  // vzor dlažby zarovnaný s nejdelší hranou (lze přepsat pattern_angle ve stupních od východu)
  const ang = f.pattern_angle !== undefined ? f.pattern_angle * DEG : longestEdgeAngle(outer);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const uvFn = (x, y) => [x * ca + y * sa, -x * sa + y * ca];
  const area = Math.abs(ringArea(outer));
  let cell = f.cell || (area > 40000 ? 2 : area > 12000 ? 1 : 0.5);
  if (ramp) cell = Math.min(cell, area < 60 ? 0.25 : 0.5); // sklon musí být vidět i na krátkém náběhu
  const top = drapedGeometry(outer, holes, { cell, yFn: yTop, uvFn });
  const grp = new THREE.Group();
  const mTop = new THREE.Mesh(top, mat.top);
  mTop.receiveShadow = true;
  mTop.castShadow = false;
  grp.add(mTop);
  const thick = f.thickness ?? 0.15;
  const rings = [{ ring: outer, isHole: false }, ...holes.map(h => ({ ring: h, isHole: true }))];
  const side = skirtGeometry(rings, {
    cell, topFn: yTop,
    botFn: (x, y, yt) => Math.min(yt - thick, H(x, y) - 0.08),
  });
  const mSide = new THREE.Mesh(side, mat.side);
  mSide.receiveShadow = true; mSide.castShadow = Math.max(offset, f.ramp ? (f.ramp.offset_from ?? 0) : 0, f.ramp ? (f.ramp.offset_to ?? 0) : 0) > 0.08;
  grp.add(mSide);
  grp.userData.surfaceTopY = yTop;
  return grp;
}

// ------------------------------------------------------------------ vodorovné značení
let paintMats = {};
function paintMaterial(color) {
  const key = color || 'white';
  if (paintMats[key]) return paintMats[key];
  const asphalt = getSurfaceMaterial('asphalt-new').top;
  // jemné opotřebení barvy – kamenivo prosvítá
  const s = 256, c = makeCanvas(s, s), g = c.getContext('2d');
  const base = key === 'yellow' ? [232, 184, 32] : [236, 236, 230];
  const img = g.createImageData(s, s); const r = mulberry32(7);
  for (let i = 0; i < s * s; i++) {
    const n = r(); const k = n > 0.97 ? 0.62 : n > 0.9 ? 0.86 : 0.97 + r() * 0.03;
    img.data[i * 4] = base[0] * k; img.data[i * 4 + 1] = base[1] * k; img.data[i * 4 + 2] = base[2] * k; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = canvasTex(c, { repeat: true }); t.repeat.set(1 / 0.5, 1 / 0.5);
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.62, normalMap: asphalt.normalMap, color: 0xffffff });
  m.normalScale.set(0.7, 0.7);
  m.polygonOffset = true; m.polygonOffsetFactor = -6; m.polygonOffsetUnits = -24;
  paintMats[key] = m;
  return m;
}

// pruhy: rozdělí polygon na pásy kolmé na směr dir (rad), perioda, šířka pásu
function bandPolys(outer, ang, period, width) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const toR = (p) => [p[0] * ca + p[1] * sa, -p[0] * sa + p[1] * ca, zOf(p)];
  const fromR = (p) => [p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca, p[2]];
  const r = outer.map(toR);
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (const p of r) { umin = Math.min(umin, p[0]); umax = Math.max(umax, p[0]); vmin = Math.min(vmin, p[1]); vmax = Math.max(vmax, p[1]); }
  const L = umax - umin;
  const n = Math.max(1, Math.floor((L + (period - width)) / period));
  const used = n * period - (period - width);
  const u0 = umin + (L - used) / 2;
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = u0 + k * period, b = a + width;
    // průnik obdélníku pásu s polygonem (pro konvexní přechody stačí ořez S-H)
    let poly = r.map(p => [p[0], p[1], p[2]]);
    poly = clip(poly, 0, a, 1); if (poly.length < 3) continue;
    poly = clip(poly, 0, b, -1); if (poly.length < 3) continue;
    out.push(poly.map(fromR));
  }
  return out;
}
function clip(poly, axis, val, keep) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = (a[axis] - val) * keep, db = (b[axis] - val) * keep;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
  }
  return out;
}
function ribbon(pts, w) {
  const l = offsetLine(pts, w / 2), r = offsetLine(pts, -w / 2);
  return l.concat(r.reverse());
}
function dashes(pts, dash, gap) {
  const L = polyLength(pts); const out = [];
  for (let s = 0; s < L - 1e-6; s += dash + gap) {
    const e = Math.min(L, s + dash);
    const seg = [];
    const a = pointAt(pts, s); seg.push([a.x, a.y, a.z]);
    // vložit vrcholy mezi s a e
    let acc = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const sl = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (acc + sl > s && acc + sl < e) seg.push(pts[i + 1]);
      acc += sl;
    }
    const b = pointAt(pts, e); seg.push([b.x, b.y, b.z]);
    out.push(seg);
  }
  return out;
}

// Nápisy a symboly vodorovného značení se kreslí do společného atlasu (stránka plátna pro každou barvu):
// jedna textura a jeden materiál pro všechny nápisy, takže se po sloučení vrstvy kreslí jedním voláním.
// Rozlišení podle skutečné velikosti nápisu (vysoká kvalita ≈ 384 px/m, nízká ≈ 240 px/m, nápis nejvýš
// 384 / 224 px na výšku). Stránka má pevnou velikost (WebGL ji po nahrání nezvětší); když se zaplní, přibude další.
const decalCache = new Map();   // klíč nápisu -> výřez atlasu { mat, u0, v0, u1, v1 }
const atlasPages = new Map();   // barva -> [stránka]
const ATLAS_PAD = 12;
function atlasCfg() {
  const low = getQuality() === 'low';
  return { W: 1024, H: low ? 512 : 1024, dens: low ? 240 : 384, maxH: low ? 224 : 384, minH: low ? 64 : 96 };
}
function newAtlasPage(color) {
  const { W, H } = atlasCfg();
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  const tex = canvasTex(c);
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: false, alphaTest: 0.45, roughness: 0.6 });
  mat.polygonOffset = true; mat.polygonOffsetFactor = -6; mat.polygonOffsetUnits = -24;
  mat.name = 'marking-decal-' + (color || 'white');
  return { c, g, tex, mat, W, H, x: ATLAS_PAD, y: ATLAS_PAD, rowH: 0 };
}
// wM × hM = rozměr nápisu v metrech; draw(g, x, y, w, h) kreslí do výřezu plátna
function atlasSlot(key, color, wM, hM, draw) {
  if (decalCache.has(key)) return decalCache.get(key);
  const cfg = atlasCfg();
  let hp = Math.round(Math.min(cfg.maxH, Math.max(cfg.minH, hM * cfg.dens)));
  let wp = Math.round(hp * wM / hM);
  const maxW = cfg.W - 2 * ATLAS_PAD;
  if (wp > maxW) { hp = Math.round(hp * maxW / wp); wp = maxW; }
  const list = atlasPages.get(color) || []; atlasPages.set(color, list);
  let pg = list[list.length - 1];
  const fits = (q) => {
    if (q.x + wp + ATLAS_PAD > q.W) { q.x = ATLAS_PAD; q.y += q.rowH + ATLAS_PAD; q.rowH = 0; }
    return q.y + hp + ATLAS_PAD <= q.H;
  };
  if (!pg || !fits(pg)) { pg = newAtlasPage(color); list.push(pg); }
  const x = pg.x, y = pg.y;
  pg.g.save(); pg.g.beginPath(); pg.g.rect(x, y, wp, hp); pg.g.clip();
  pg.g.fillStyle = color === 'yellow' ? '#e8b820' : '#f2f2ec'; pg.g.strokeStyle = pg.g.fillStyle;
  draw(pg.g, x, y, wp, hp);
  pg.g.restore();
  wearAlpha(pg.g, x, y, wp, hp);
  pg.x += wp + ATLAS_PAD; pg.rowH = Math.max(pg.rowH, hp);
  pg.tex.needsUpdate = true;
  // CanvasTexture má flipY: řádek 0 plátna = v 1
  const slot = { mat: pg.mat, u0: x / pg.W, u1: (x + wp) / pg.W, v0: 1 - (y + hp) / pg.H, v1: 1 - y / pg.H };
  decalCache.set(key, slot);
  return slot;
}
function textDecal(text, color, wM, hM) {
  // písmo silničního značení: úzké, vysoké; roztažené na výřez
  return atlasSlot('T' + text + '|' + color + '|' + wM.toFixed(3) + 'x' + hM.toFixed(3), color, wM, hM, (g, x, y, W, Hh) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.translate(x + W / 2, y + Hh / 2);
    const fs = 200;
    g.font = `bold ${fs}px "DIN Alternate", "Arial Narrow", Arial, sans-serif`;
    const tw = g.measureText(text).width;
    g.scale(W * 0.94 / tw, Hh * 0.9 / (fs * 0.74));
    g.fillText(text, 0, fs * 0.04);
  });
}
function wearAlpha(g, x, y, W, Hh) {
  const img = g.getImageData(x, y, W, Hh); const r = mulberry32(3);
  for (let i = 0; i < W * Hh; i++) if (img.data[i * 4 + 3] > 0 && r() > 0.985) img.data[i * 4 + 3] *= 0.4;
  g.putImageData(img, x, y);
}
function wheelchairDecal(color, sizeM) {
  return atlasSlot('W|' + color + '|' + sizeM.toFixed(3), color, sizeM, sizeM, (g, x, y, W, Hh) => drawWheelchair(g, x + W / 2, y + Hh / 2, Math.min(W, Hh) * 0.92));
}
// mezinárodní symbol přístupnosti (ISA), vyplněný; cx, cy střed, s velikost
export function drawWheelchair(g, cx, cy, s) {
  const u = s / 100;
  g.save(); g.translate(cx - 50 * u, cy - 50 * u);
  g.lineCap = 'round'; g.lineJoin = 'round';
  // hlava
  g.beginPath(); g.arc(40 * u, 12 * u, 8.5 * u, 0, Math.PI * 2); g.fill();
  // trup + stehno + bérec
  g.lineWidth = 10 * u;
  g.beginPath(); g.moveTo(37 * u, 27 * u); g.lineTo(40 * u, 56 * u); g.lineTo(66 * u, 56 * u); g.lineTo(76 * u, 82 * u); g.stroke();
  // paže
  g.lineWidth = 7 * u;
  g.beginPath(); g.moveTo(39 * u, 38 * u); g.lineTo(58 * u, 38 * u); g.stroke();
  // chodidlo
  g.beginPath(); g.moveTo(76 * u, 82 * u); g.lineTo(86 * u, 79 * u); g.stroke();
  // kolo (kružnice s mezerou nahoře vpravo, kudy vychází stehno)
  g.lineWidth = 7.5 * u;
  g.beginPath(); g.arc(42 * u, 66 * u, 25 * u, -0.08 * Math.PI, 1.55 * Math.PI, false); g.stroke();
  g.restore();
}

function rectPoly(cx, cy, ang, w, h) { // w podél ang, h kolmo
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  return pts.map(([u, v]) => [cx + u * ca - v * sa, cy + u * sa + v * ca]);
}

export function buildMarking(f) {
  const color = f.color || 'white';
  const off = f.offset ?? 0.022;
  // značení na náběhu (ramp jako u surface, offset_from/offset_to už včetně výšky nad povrchem)
  const ramp = rampOffsetFn(f.ramp, off);
  const yFn = ramp ? (x, y, z) => (Number.isFinite(z) ? z : H(x, y)) + ramp(x, y) : (x, y, z) => (Number.isFinite(z) ? z : H(x, y)) + off;
  const polys = [];
  const type = f.type || 'line-solid';
  let decal = null;
  if (type === 'zebra') {
    if (f.polygon) {
      const outer = cleanRing(f.polygon);
      const ang = f.heading !== undefined ? (90 - f.heading) * DEG : longestEdgeAngle(outer);
      polys.push(...bandPolys(outer, ang, 1.0, f.stripe || 0.5));
    } else if (f.line) {
      const a = f.line[0], b = f.line[f.line.length - 1];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), W = f.width || 3;
      polys.push(...bandPolys(rectPoly((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ang, L, W), ang, 1.0, f.stripe || 0.5));
    }
  } else if (type === 'line-solid' || type === 'stall-lines') {
    const w = f.width || (type === 'stall-lines' ? 0.1 : 0.125);
    const lines = f.lines || (f.line ? [f.line] : []);
    if (f.polygon) { const r = cleanRing(f.polygon); lines.push(r.concat([r[0]])); }
    for (const l of lines) if (l.length >= 2) polys.push(ribbon(l, w));
  } else if (type === 'line-dashed') {
    const w = f.width || 0.125;
    const lines = f.lines || (f.line ? [f.line] : []);
    for (const l of lines) for (const d of dashes(l, f.dash || 3, f.gap || 6)) if (d.length >= 2) polys.push(ribbon(d, w));
  } else if (type === 'text' || type === 'symbol') {
    let cx, cy, ang, w, h;
    if (f.polygon) {
      const r = cleanRing(f.polygon); [cx, cy] = centroid(r);
      ang = f.heading !== undefined ? (90 - f.heading) * DEG : longestEdgeAngle(r);
    } else { const p = f.pos || (f.line && f.line[0]) || [0, 0]; cx = p[0]; cy = p[1]; ang = (90 - (f.heading || 0)) * DEG; }
    if (type === 'text') {
      const txt = f.text || 'K+R';
      h = f.size || 1.4; // výška písmen ve směru heading
      w = f.text_width || Math.max(0.5, h * 0.42 * txt.length * 0.62);
      decal = textDecal(txt, color, w, h);
    } else {
      h = w = f.size || 1.3;
      decal = wheelchairDecal(color, h);
    }
    // obdélník: osa „nahoru“ textu = ang
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const corner = (u, v) => [cx + v * ca + u * sa, cy + v * sa - u * ca]; // u vpravo (kolmo), v nahoru (ve směru ang)
    const poly = [corner(-w / 2, -h / 2), corner(w / 2, -h / 2), corner(w / 2, h / 2), corner(-w / 2, h / 2)];
    // UV do výřezu atlasu (0–1 v nápisu → u0..u1, v0..v1)
    const du = decal.u1 - decal.u0, dv = decal.v1 - decal.v0;
    const uvFn = (x, y) => { const dx = x - cx, dy = y - cy; const v = dx * ca + dy * sa, u = dx * sa - dy * ca;
      const uu = Math.min(1, Math.max(0, u / w + 0.5)), vv = Math.min(1, Math.max(0, v / h + 0.5));
      return [decal.u0 + uu * du, decal.v0 + vv * dv]; };
    const g = drapedGeometry(poly, [], { cell: 0.5, yFn, uvFn });
    const mesh = new THREE.Mesh(g, decal.mat); mesh.receiveShadow = true;
    return mesh;
  }
  if (!polys.length) return null;
  const geoms = polys.map(p => drapedGeometry(p, [], { cell: 0.5, yFn, uvFn: (x, y) => [x, y] }));
  const g = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
  const mesh = new THREE.Mesh(g, paintMaterial(color));
  mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------ zóny (překryv)
const ZONE_STYLE = {
  sight: { color: 0xffd21f, opacity: 0.3, line: 0xffb000 },
  swept: { color: 0xff5a1f, opacity: 0.32, line: 0xff3b00 },
  'parcel-highlight': { color: 0x22b8ff, opacity: 0.22, line: 0x0090ff },
};
const zoneMats = {};
export function buildZone(f) {
  const outer = cleanRing(f.polygon || []);
  if (outer.length < 3) return null;
  const st = ZONE_STYLE[f.type] || { color: f.color ? new THREE.Color(f.color).getHex() : 0x7fd0ff, opacity: 0.25, line: 0x3aa0ff };
  const key = f.type + ':' + st.color;
  if (!zoneMats[key]) {
    const m = new THREE.MeshBasicMaterial({ color: st.color, transparent: true, opacity: st.opacity, depthWrite: false, side: THREE.DoubleSide });
    m.polygonOffset = true; m.polygonOffsetFactor = -8; m.polygonOffsetUnits = -40;
    const lm = new THREE.LineBasicMaterial({ color: st.line, transparent: true, opacity: 0.9, depthWrite: false });
    zoneMats[key] = [m, lm];
  }
  const [m, lm] = zoneMats[key];
  const off = f.offset ?? 0.17;
  const g = drapedGeometry(outer, (f.holes || []).map(cleanRing), { cell: 1, yFn: (x, y) => H(x, y) + off, uvFn: (x, y) => [x, y] });
  const grp = new THREE.Group();
  const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 5; grp.add(mesh);
  const pts = [];
  const ring = outer.concat([outer[0]]);
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = ring[i], b = ring[i + 1]; const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1));
    for (let k = 0; k < n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n; pts.push(new THREE.Vector3(x, H(x, y) + off + 0.01, -y)); }
  }
  pts.push(pts[0].clone());
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lm); line.renderOrder = 6; grp.add(line);
  grp.traverse(o => { o.castShadow = false; o.receiveShadow = false; });
  return grp;
}
