// Svislé dopravní značky (vyhláška 294/2015 Sb.) – grafika kreslená na canvas.
// Sloupek: pozinkovaná trubka Ø 60 mm s plastovým víčkem, značky na objímkách, rub šedý hliník s lemem.
import * as THREE from 'three';
import { getMaterial, makeCanvas, canvasTex } from '../materials.js';
import { H, M, Parts, cyl, box, DEG } from './util.js';
import { drawWheelchair } from './surface.js';

const RED = '#c1121c', BLUE = '#0a4f8f', WHITE = '#f7f7f4', BLACK = '#111214', GREY_SIGN = '#8d9093';
const FONT = '"DIN Alternate", "DIN 1451", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';

// normalizace kódu: „IP 12“ -> „IP12“, „B 20a (30)“ -> „B20A“ + param 30, „K+R“ -> IP13E
function parseCode(c) {
  const raw = String(c).trim();
  if (/^k\s*\+\s*r$/i.test(raw)) return { code: 'IP13E', param: null };
  const m = raw.toUpperCase().replace(/\s+/g, '').match(/^([A-Z]+\d+[A-Z]?)(?:[(\-:_]?(\d+)\)?)?$/);
  if (!m) return { code: raw.toUpperCase().replace(/\s+/g, ''), param: null };
  return { code: m[1], param: m[2] ? Number(m[2]) : null };
}

// rozměry (m) – základní velikost dle TP 65
function signSize(code, opts) {
  const s = opts.size;
  if (/^A/.test(code) || code === 'P4') return { shape: code === 'P4' ? 'tri-down' : 'tri', w: s || 0.9, h: (s || 0.9) * Math.sqrt(3) / 2 };
  if (code === 'P6') return { shape: 'oct', w: s || 0.7, h: s || 0.7 };
  if (/^B/.test(code)) return { shape: 'circle', w: s || 0.7, h: s || 0.7 };
  if (code === 'IP12') return { shape: 'rect', w: s || 0.7, h: (s || 0.7) * 1.4 };
  if (code === 'IP25A' || code === 'IP25B') return { shape: 'rect', w: s || 0.8, h: (s || 0.8) * 1.25 };
  if (code === 'E13' || code === 'TEXT') return { shape: 'rect', w: opts.w || 0.7, h: opts.h || 0.3 };
  if (code === 'O1') return { shape: 'rect', w: 0.35, h: 0.35 };
  if (/^E/.test(code)) return { shape: 'rect', w: opts.w || 0.7, h: 0.25 };
  if (/^IP/.test(code)) return { shape: 'rect', w: s || 0.7, h: s || 0.7 };
  return { shape: 'rect', w: s || 0.6, h: s || 0.6 };
}

// ---------------------------------------------------------------- kreslení piktogramů (box 100×100)
function line(g, pts, w) { g.lineWidth = w; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke(); }
function pedestrian(g) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.arc(53, 13, 7.5, 0, Math.PI * 2); g.fill();
  line(g, [[51, 25], [47, 53]], 12);           // trup
  line(g, [[47, 52], [58, 68], [68, 84]], 8.5); // přední noha
  line(g, [[46, 53], [40, 70], [29, 83]], 8.5); // zadní noha
  line(g, [[51, 28], [61, 40], [66, 50]], 6);   // ruka vpředu
  line(g, [[49, 29], [40, 40], [34, 49]], 6);   // ruka vzadu
  line(g, [[68, 84], [74, 84]], 6); line(g, [[29, 83], [26, 88]], 6);
}
function child(g, sx, sy, s, skirt) {
  g.save(); g.translate(sx, sy); g.scale(s, s);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.arc(0, -40, 8, 0, Math.PI * 2); g.fill();
  if (skirt) { g.beginPath(); g.moveTo(-5, -30); g.lineTo(5, -30); g.lineTo(13, 2); g.lineTo(-13, 2); g.closePath(); g.fill(); }
  else line(g, [[0, -30], [-2, 0]], 12);
  line(g, [[-1, -1], [10, 14], [16, 30]], 7.5);
  line(g, [[-2, 0], [-10, 16], [-20, 27]], 7.5);
  line(g, [[0, -26], [-12, -14], [-18, -4]], 5.5);
  line(g, [[1, -26], [12, -16], [18, -8]], 5.5);
  g.restore();
}
function children(g) {
  child(g, 38, 52, 0.9, true);
  child(g, 64, 60, 0.7, false);
  g.lineWidth = 5; g.beginPath(); g.moveTo(54, 45); g.lineTo(53, 52); g.stroke();
}
// A 10 Světelné signály: černá skříň návěstidla se třemi světly (červená, žlutá, zelená)
function trafficLight(g) {
  g.save();
  g.fillStyle = BLACK; roundRect(g, 33, 2, 34, 96, 7); g.fill();
  const cols = ['#d3201b', '#f4b400', '#1f9a4a'];
  for (let i = 0; i < 3; i++) { g.fillStyle = cols[i]; g.beginPath(); g.arc(50, 18 + i * 32, 11.5, 0, Math.PI * 2); g.fill(); }
  g.restore();
}
function zebraBars(g, x0, y0, x1, y1, n) {
  const w = (x1 - x0) / (2 * n - 1);
  for (let i = 0; i < n; i++) g.fillRect(x0 + i * 2 * w, y0, w, y1 - y0);
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function triPath(g, cx, top, side, r, down = false) {
  const h = side * Math.sqrt(3) / 2;
  const pts = down ? [[cx - side / 2, top], [cx + side / 2, top], [cx, top + h]] : [[cx, top], [cx + side / 2, top + h], [cx - side / 2, top + h]];
  g.beginPath();
  for (let i = 0; i < 3; i++) {
    const p = pts[i], n = pts[(i + 1) % 3], pr = pts[(i + 2) % 3];
    const m = [(p[0] + n[0]) / 2, (p[1] + n[1]) / 2];
    if (i === 0) g.moveTo((pr[0] + p[0]) / 2, (pr[1] + p[1]) / 2);
    g.arcTo(p[0], p[1], m[0], m[1], r);
  }
  g.closePath();
}
function fitText(g, text, x, y, maxW, maxH, weight = 'bold') {
  let fs = maxH;
  g.font = `${weight} ${fs}px ${FONT}`;
  const w = g.measureText(text).width;
  if (w > maxW) { fs *= maxW / w; g.font = `${weight} ${fs}px ${FONT}`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, x, y + fs * 0.05);
}

// vykreslí značku do canvasu S×(S*aspect); vrací canvas
function drawSign(code, param, size, text) {
  const px = 640; // px na metr
  const W = Math.round(size.w * px), Hh = Math.round(size.h * px);
  const c = makeCanvas(W, Hh), g = c.getContext('2d');
  g.clearRect(0, 0, W, Hh);
  const S = Math.min(W, Hh);
  if (size.shape === 'circle') {
    const r = S / 2;
    g.fillStyle = WHITE; g.beginPath(); g.arc(W / 2, Hh / 2, r, 0, Math.PI * 2); g.fill();
    const ring = r * 0.2, rim = r * 0.025;
    const inner = (code === 'B28' || code === 'B29') ? BLUE : WHITE;
    g.fillStyle = RED; g.beginPath(); g.arc(W / 2, Hh / 2, r - rim, 0, Math.PI * 2); g.fill();
    g.fillStyle = inner; g.beginPath(); g.arc(W / 2, Hh / 2, r - rim - ring, 0, Math.PI * 2); g.fill();
    g.save(); g.beginPath(); g.arc(W / 2, Hh / 2, r - rim - ring * 0.5, 0, Math.PI * 2); g.clip();
    if (code === 'B28' || code === 'B29') {
      g.strokeStyle = RED; g.lineWidth = ring * 0.95; g.lineCap = 'butt';
      const d = r;
      g.beginPath(); g.moveTo(W / 2 - d, Hh / 2 - d); g.lineTo(W / 2 + d, Hh / 2 + d); g.stroke();
      if (code === 'B28') { g.beginPath(); g.moveTo(W / 2 + d, Hh / 2 - d); g.lineTo(W / 2 - d, Hh / 2 + d); g.stroke(); }
    } else if (code === 'B20A') {
      g.fillStyle = BLACK; fitText(g, String(param || 30), W / 2, Hh / 2, r * 1.15, r * 0.95);
    } else if (code === 'B2') {
      g.fillStyle = RED; g.beginPath(); g.arc(W / 2, Hh / 2, r - rim, 0, Math.PI * 2); g.fill();
      g.fillStyle = WHITE; g.fillRect(W / 2 - r * 0.62, Hh / 2 - r * 0.15, r * 1.24, r * 0.3);
    } else if (code !== 'B1') {
      g.fillStyle = BLACK; fitText(g, code, W / 2, Hh / 2, r * 1.1, r * 0.5);
    }
    g.restore();
  } else if (size.shape === 'tri' || size.shape === 'tri-down') {
    const down = size.shape === 'tri-down';
    const side = W, h = side * Math.sqrt(3) / 2;
    g.fillStyle = WHITE; triPath(g, W / 2, 0, side, side * 0.06, down); g.fill();
    const rim = side * 0.012, bord = side * 0.085;
    // vnitřní trojúhelníky (zmenšené podle těžiště)
    const shrink = (d) => { const s2 = side - 2 * Math.sqrt(3) * d; return s2; };
    const s1 = shrink(rim), s2 = shrink(rim + bord);
    const cy = down ? h / 3 : h * 2 / 3;
    const topOf = (s) => down ? cy - (s * Math.sqrt(3) / 2) / 3 : cy - (s * Math.sqrt(3) / 2) * 2 / 3;
    g.fillStyle = RED; triPath(g, W / 2, topOf(s1), s1, side * 0.05, down); g.fill();
    g.fillStyle = WHITE; triPath(g, W / 2, topOf(s2), s2, side * 0.02, down); g.fill();
    if (!down) {
      // piktogram ve spodních 2/3 trojúhelníku
      const box = s2 * 0.5; const bx = W / 2 - box / 2, by = topOf(s2) + s2 * Math.sqrt(3) / 2 * 0.36;
      g.save(); g.translate(bx, by); g.scale(box / 100, box / 100); g.fillStyle = BLACK; g.strokeStyle = BLACK;
      if (code === 'A11') { g.scale(0.85, 0.85); g.translate(8, -4); pedestrian(g); zebraBars(g, -6, 92, 110, 104, 5); }
      else if (code === 'A12A') children(g);
      else if (code === 'A10') trafficLight(g);
      else if (code === 'A6B') { g.lineWidth = 10; g.beginPath(); g.moveTo(25, 100); g.lineTo(25, 0); g.stroke(); g.beginPath(); g.moveTo(75, 100); g.lineTo(75, 60); g.lineTo(55, 35); g.lineTo(55, 0); g.stroke(); }
      else { fitText(g, code, 50, 60, 90, 40); }
      g.restore();
    }
  } else if (size.shape === 'oct') {
    g.fillStyle = WHITE; octPath(g, W / 2, Hh / 2, S / 2); g.fill();
    g.fillStyle = RED; octPath(g, W / 2, Hh / 2, S / 2 * 0.95); g.fill();
    g.strokeStyle = WHITE; g.lineWidth = S * 0.02; octPath(g, W / 2, Hh / 2, S / 2 * 0.9); g.stroke();
    g.fillStyle = WHITE; fitText(g, 'STOP', W / 2, Hh / 2, S * 0.75, S * 0.35);
  } else {
    // obdélníkové značky
    const r = Math.min(W, Hh) * 0.06;
    if (/^IP/.test(code) && code !== 'IP25A' && code !== 'IP25B') {
      g.fillStyle = WHITE; roundRect(g, 0, 0, W, Hh, r); g.fill();
      const rim = Math.min(W, Hh) * 0.025;
      g.fillStyle = BLUE; roundRect(g, rim, rim, W - 2 * rim, Hh - 2 * rim, r * 0.7); g.fill();
      if (code === 'IP6') {
        const side = W * 0.84; g.fillStyle = WHITE; triPath(g, W / 2, Hh * 0.06, side, side * 0.06); g.fill();
        g.save(); const b = side * 0.5; g.translate(W / 2 - b / 2 - b * 0.02, Hh * 0.06 + side * 0.86 * 0.33); g.scale(b / 100, b / 100);
        g.fillStyle = BLACK; g.strokeStyle = BLACK; pedestrian(g); zebraBars(g, -14, 92, 114, 104, 5); g.restore();
      } else if (code === 'IP11A' || code === 'IP11B' || code === 'IP11C') {
        g.fillStyle = WHITE; fitText(g, 'P', W / 2, Hh / 2, W * 0.7, Hh * 0.78);
      } else if (code === 'IP12') {
        g.fillStyle = WHITE; fitText(g, 'P', W / 2, Hh * 0.27, W * 0.6, Hh * 0.42);
        g.fillStyle = WHITE; roundRect(g, W * 0.12, Hh * 0.52, W * 0.76, Hh * 0.4, r * 0.5); g.fill();
        g.fillStyle = BLACK; g.strokeStyle = BLACK;
        if (text === 'O1' || !text) drawWheelchair(g, W / 2, Hh * 0.72, Hh * 0.34);
        else fitText(g, text, W / 2, Hh * 0.72, W * 0.66, Hh * 0.2);
      } else if (code === 'IP13E') {
        g.fillStyle = WHITE; roundRect(g, W * 0.13, Hh * 0.22, W * 0.74, Hh * 0.56, r * 0.8); g.fill();
        g.fillStyle = BLACK; fitText(g, 'K+R', W / 2, Hh / 2, W * 0.64, Hh * 0.36);
      } else if (code === 'IP13D') {
        g.fillStyle = WHITE; fitText(g, 'P+R', W / 2, Hh / 2, W * 0.8, Hh * 0.4);
      } else {
        g.fillStyle = WHITE; fitText(g, code, W / 2, Hh / 2, W * 0.8, Hh * 0.3);
      }
    } else if (code === 'IP25A' || code === 'IP25B') {
      const grey = code === 'IP25B';
      g.fillStyle = WHITE; roundRect(g, 0, 0, W, Hh, r); g.fill();
      g.strokeStyle = grey ? GREY_SIGN : BLACK; g.lineWidth = W * 0.018; roundRect(g, W * 0.03, W * 0.03, W * 0.94, Hh - W * 0.06, r * 0.7); g.stroke();
      g.fillStyle = grey ? GREY_SIGN : BLACK; fitText(g, 'ZÓNA', W / 2, Hh * 0.17, W * 0.8, Hh * 0.16);
      const cr = W * 0.36; const cx = W / 2, cy = Hh * 0.6;
      g.fillStyle = grey ? '#d6d6d6' : RED; g.beginPath(); g.arc(cx, cy, cr, 0, Math.PI * 2); g.fill();
      g.fillStyle = WHITE; g.beginPath(); g.arc(cx, cy, cr * 0.8, 0, Math.PI * 2); g.fill();
      g.fillStyle = grey ? GREY_SIGN : BLACK; fitText(g, String(param || 30), cx, cy, cr * 1.2, cr * 0.95);
      if (grey) { g.strokeStyle = '#2a2a2a'; g.lineWidth = W * 0.05; g.beginPath(); g.moveTo(W * 0.1, Hh * 0.92); g.lineTo(W * 0.9, Hh * 0.08); g.stroke(); }
    } else if (code === 'O1') {
      g.fillStyle = WHITE; roundRect(g, 0, 0, W, Hh, r); g.fill();
      g.strokeStyle = BLACK; g.lineWidth = W * 0.03; roundRect(g, W * 0.04, Hh * 0.04, W * 0.92, Hh * 0.92, r * 0.6); g.stroke();
      g.fillStyle = BLACK; g.strokeStyle = BLACK; drawWheelchair(g, W / 2, Hh / 2, Hh * 0.8);
    } else {
      // E 13 a neznámé – bílá tabulka s černým rámečkem a textem
      g.fillStyle = WHITE; roundRect(g, 0, 0, W, Hh, r); g.fill();
      g.strokeStyle = BLACK; g.lineWidth = Math.min(W, Hh) * 0.035; const m = Math.min(W, Hh) * 0.05;
      roundRect(g, m, m, W - 2 * m, Hh - 2 * m, r * 0.6); g.stroke();
      g.fillStyle = BLACK;
      const lines = String(text || code).toUpperCase().split(/\n|\|/);
      const lh = (Hh - 4 * m) / lines.length;
      lines.forEach((t, i) => fitText(g, t.trim(), W / 2, 2 * m + lh * (i + 0.5), W - 5 * m, lh * 0.78));
    }
  }
  return c;
}
function octPath(g, cx, cy, r) {
  g.beginPath();
  for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.closePath();
}

// ---------------------------------------------------------------- geometrie štítu
function shapeOf(size) {
  const s = new THREE.Shape(); const w = size.w, h = size.h;
  if (size.shape === 'circle') { s.absarc(0, 0, w / 2, 0, Math.PI * 2, false); return s; }
  if (size.shape === 'oct') { for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; const x = Math.cos(a) * w / 2, y = Math.sin(a) * w / 2; i ? s.lineTo(x, y) : s.moveTo(x, y); } s.closePath(); return s; }
  if (size.shape === 'tri' || size.shape === 'tri-down') {
    const down = size.shape === 'tri-down'; const r = w * 0.06;
    const P = down ? [[-w / 2, h / 2], [w / 2, h / 2], [0, -h / 2]] : [[0, h / 2], [-w / 2, -h / 2], [w / 2, -h / 2]];
    // zaoblené rohy
    const pts = [];
    for (let i = 0; i < 3; i++) {
      const p = P[i], pr = P[(i + 2) % 3], nx = P[(i + 1) % 3];
      const a = Math.atan2(pr[1] - p[1], pr[0] - p[0]), b = Math.atan2(nx[1] - p[1], nx[0] - p[0]);
      const half = Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) / 2;
      const d = r / Math.tan(half);
      const p1 = [p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d], p2 = [p[0] + Math.cos(b) * d, p[1] + Math.sin(b) * d];
      pts.push(p1, p, p2);
    }
    s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < 3; i++) { const p1 = pts[i * 3], c = pts[i * 3 + 1], p2 = pts[i * 3 + 2]; if (i) s.lineTo(p1[0], p1[1]); s.quadraticCurveTo(c[0], c[1], p2[0], p2[1]); }
    s.closePath();
    return s;
  }
  const r = Math.min(w, h) * 0.06;
  s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

// žlutozelený fluorescenční podklad (u škol: A 10, A 12a, IP 6) – okraj kolem značky
const FLUO = '#c9e41c', FLUO_M = 0.08;
function fluoSize(size) {
  const tri = size.shape === 'tri' || size.shape === 'tri-down';
  return { shape: 'rect', w: size.w + 2 * FLUO_M, h: size.h + 2 * FLUO_M + (tri ? 0.02 : 0), inner: size };
}
function drawFluo(code, param, outer, text) {
  const px = 640;
  const W = Math.round(outer.w * px), Hh = Math.round(outer.h * px);
  const c = makeCanvas(W, Hh), g = c.getContext('2d');
  const r = Math.min(W, Hh) * 0.06;
  g.fillStyle = FLUO; roundRect(g, 0, 0, W, Hh, r); g.fill();
  g.strokeStyle = 'rgba(70,80,0,0.35)'; g.lineWidth = 3; roundRect(g, 2, 2, W - 4, Hh - 4, r); g.stroke();
  const inner = drawSign(code, param, outer.inner, text);
  g.drawImage(inner, Math.round((W - inner.width) / 2), Math.round((Hh - inner.height) / 2));
  return c;
}

const plateCache = new Map();
function plate(code, param, size, text, fluo) {
  const key = [code, param, size.w, size.h, text, fluo ? 'F' : ''].join('|');
  if (plateCache.has(key)) return plateCache.get(key);
  const shape = shapeOf(size);
  const front = new THREE.ShapeGeometry(shape, 12);
  const uv = front.attributes.uv, pos = front.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / size.w + 0.5, pos.getY(i) / size.h + 0.5);
  front.translate(0, 0, 0.002);
  const back = new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 12 });
  back.translate(0, 0, -0.022);
  const tex = canvasTex(fluo ? drawFluo(code, param, size, text) : drawSign(code, param, size, text));
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.0, transparent: false, alphaTest: 0.5 });
  if (fluo) { mat.emissiveMap = tex; mat.emissive = new THREE.Color(0x2a2a2a); } // retroreflexní fluorescenční fólie působí ve dne jasněji
  const res = { front, back, mat };
  plateCache.set(key, res);
  return res;
}

export function buildSign(f) {
  const pos = f.pos; if (!pos) return null;
  const codes = (f.codes || []).map(parseCode);
  // IP 12 + O1 = jedna značka se symbolem; IP 25a s číslem rychlosti
  const items = [];
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i];
    if (c.code === 'IP12' && codes[i + 1] && codes[i + 1].code === 'O1') { items.push({ code: 'IP12', param: null, text: 'O1' }); i++; continue; }
    if (c.code === 'IP12') { items.push({ code: 'IP12', param: null, text: f.ip12_text || 'O1' }); continue; }
    items.push({ code: c.code, param: c.param ?? (c.code === 'B20A' || c.code === 'IP25A' || c.code === 'IP25B' ? (f.speed || 30) : null), text: null });
  }
  // fluo: true = všechny značky prvku na žlutozeleném podkladu; pole kódů = jen vybrané (např. ["A12a"])
  const fluoSet = Array.isArray(f.fluo) ? new Set(f.fluo.map(c => parseCode(c).code)) : null;
  for (const it of items) it.fluo = it.code !== 'E13' && (fluoSet ? fluoSet.has(it.code) : !!f.fluo);
  if (f.text) items.push({ code: 'E13', param: null, text: f.text });
  const ground = (pos.length > 2 && Number.isFinite(pos[2])) ? pos[2] : H(pos[0], pos[1]);
  const postH = f.post_h ?? 2.0;
  // rozměry a skládání shora dolů, spodní hrana nejnižší tabule v postH
  const sizes = items.map(it => {
    if (it.code === 'E13') {
      const lines = String(it.text).split(/\n|\|/).length;
      const maxLen = Math.max(...String(it.text).split(/\n|\|/).map(s => s.length));
      return signSize('E13', { w: Math.min(1.0, Math.max(0.5, 0.06 * maxLen + 0.12)), h: 0.12 + lines * 0.13 });
    }
    const sz = signSize(it.code, { size: f.size });
    return it.fluo ? fluoSize(sz) : sz;
  });
  const gap = 0.05;
  const total = sizes.reduce((s, z) => s + z.h, 0) + gap * Math.max(0, sizes.length - 1);
  const grp = new THREE.Group();
  const parts = new Parts();
  const postTop = postH + total + 0.04;
  parts.add('galv', cyl(0.03, 0.03, postTop + 0.6, 12), M(0, (postTop + 0.6) / 2 - 0.6, 0));
  parts.add('cap', cyl(0.033, 0.033, 0.025, 12), M(0, postTop + 0.012, 0));
  parts.add('cap', cyl(0.025, 0.033, 0.012, 12), M(0, postTop + 0.031, 0));
  let y = postH + total;
  const backMat = getMaterial('sign-back');
  for (let i = 0; i < items.length; i++) {
    const it = items[i], sz = sizes[i];
    const cy = y - sz.h / 2;
    const p = plate(it.code, it.param, sz, it.text, it.fluo);
    const fm = new THREE.Mesh(p.front, p.mat); fm.position.set(0, cy, 0.055); fm.castShadow = true; fm.receiveShadow = true;
    const bm = new THREE.Mesh(p.back, backMat); bm.position.set(0, cy, 0.055); bm.castShadow = true; bm.receiveShadow = true;
    grp.add(fm, bm);
    // objímky: pás kolem sloupku + držák k rubu
    const clampYs = sz.h > 0.4 ? [cy - sz.h * 0.3, cy + sz.h * 0.3] : [cy];
    for (const cyy of clampYs) {
      parts.add('galv', cyl(0.036, 0.036, 0.03, 12, true), M(0, cyy, 0));
      parts.add('galv', box(0.05, 0.03, 0.03), M(0, cyy, 0.035));
      parts.add('galv', box(Math.min(sz.w * 0.8, 0.5), 0.025, 0.006), M(0, cyy, 0.03));
    }
    y -= sz.h + gap;
  }
  const solid = parts.build(k => k === 'galv' ? getMaterial('galvanized') : getMaterial('plastic', '#3a3d40'));
  grp.add(solid);
  grp.position.set(pos[0], ground, -pos[1]);
  grp.rotation.y = Math.PI - (f.heading || 0) * DEG;
  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return grp;
}

// pro testy: vrací canvas grafiky značky
export function signCanvas(code, text) { const c = parseCode(code); return drawSign(c.code, c.param ?? 30, signSize(c.code, {}), text); }
