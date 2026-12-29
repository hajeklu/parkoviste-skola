// Procedurální PBR materiály generované v prohlížeči (bez stahování textur).
// Textury povrchů jsou mapované ve světových souřadnicích: 1 jednotka UV = 1 m.
// Každý materiál má albedo (sRGB), normálovou mapu z výškové mapy a ORM (R = AO, G = roughness, B = metalness).
import * as THREE from 'three';

let renderer = null;
let quality = 'high';
let maxAniso = 8;
const cache = new Map();

export function initMaterials(ctx = {}) {
  renderer = ctx.renderer || null;
  quality = ctx.quality === 'low' ? 'low' : 'high';
  try { maxAniso = renderer ? Math.min(quality === 'low' ? 4 : 16, renderer.capabilities.getMaxAnisotropy()) : 8; } catch (e) { maxAniso = 8; }
}
export function getQuality() { return quality; }

// ---------------------------------------------------------------- náhoda a šum
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  s = String(s);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// periodická hladká hodnotová mřížka (w×h px, pu×pv buněk na dlaždici)
function lattice(w, h, pu, pv, seed) {
  const rnd = mulberry32(seed * 7919 + pu * 31 + pv);
  const L = new Float32Array(pu * pv);
  for (let i = 0; i < L.length; i++) L[i] = rnd();
  const out = new Float32Array(w * h);
  const su = pu / w, sv = pv / h;
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) * sv; const yi = Math.floor(fy); const ty = fy - yi; const uy = ty * ty * (3 - 2 * ty);
    const y0 = (yi % pv) * pu, y1 = ((yi + 1) % pv) * pu;
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) * su; const xi = Math.floor(fx); const tx = fx - xi; const ux = tx * tx * (3 - 2 * tx);
      const x0 = xi % pu, x1 = (xi + 1) % pu;
      const a = L[y0 + x0], b = L[y0 + x1], c = L[y1 + x0], d = L[y1 + x1];
      out[y * w + x] = a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    }
  }
  return out;
}
const fieldCache = new Map();
// fBm v rozsahu ~0..1, periodický
export function fbm(w, h, pu, pv, oct, seed, gain = 0.5) {
  const key = [w, h, pu, pv, oct, seed, gain].join(',');
  if (fieldCache.has(key)) return fieldCache.get(key);
  const out = new Float32Array(w * h);
  let amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    const f = lattice(w, h, Math.min(w, pu << o), Math.min(h, pv << o), seed + o * 101);
    for (let i = 0; i < out.length; i++) out[i] += f[i] * amp;
    norm += amp; amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  fieldCache.set(key, out);
  return out;
}
function whiteNoise(n, seed) {
  const r = mulberry32(seed); const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = r();
  return a;
}

// ---------------------------------------------------------------- pole textury
class Field {
  constructor(w, h, tu, tv) {
    this.w = w; this.h = h; this.tu = tu; this.tv = tv || tu; // rozměr dlaždice v metrech
    this.H = new Float32Array(w * h);           // výška v metrech
    this.C = new Float32Array(w * h * 3);       // albedo sRGB 0..1
    this.R = new Float32Array(w * h).fill(0.85);// roughness
    this.AO = new Float32Array(w * h).fill(1);
    this.M = null;                              // metalness (volitelně)
    this.A = null;                              // alfa (volitelně)
  }
  px(m) { return m * this.w / this.tu; }
  setC(i, r, g, b) { this.C[i * 3] = r; this.C[i * 3 + 1] = g; this.C[i * 3 + 2] = b; }
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function to8(v) { v = v < 0 ? 0 : v > 1 ? 1 : v; return (v * 255 + 0.5) | 0; }

function dataTex(arr, w, h, srgb) {
  const t = new THREE.DataTexture(arr, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

// vytvoří trojici textur z pole; normal = gradient výšky (m) / velikost pixelu (m)
function fieldToTextures(f, { normalScale = 1, aoFromHeight = 0 } = {}) {
  const { w, h } = f;
  const n = w * h;
  // Nízká kvalita používá jen barvu (js/lite.js): normály a drsnost nepočítat ani nenahrávat do grafiky.
  if (quality === 'low') {
    const alb = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      alb[i * 4] = to8(f.C[i * 3]); alb[i * 4 + 1] = to8(f.C[i * 3 + 1]); alb[i * 4 + 2] = to8(f.C[i * 3 + 2]);
      alb[i * 4 + 3] = f.A ? to8(f.A[i]) : 255;
    }
    const map = dataTex(alb, w, h, true);
    map.repeat.set(1 / f.tu, 1 / f.tv);
    return { map, normalMap: null, ormMap: null };
  }
  const alb = new Uint8Array(n * 4), nor = new Uint8Array(n * 4), orm = new Uint8Array(n * 4);
  const psu = f.tu / w, psv = f.tv / h;
  const H = f.H;
  // jednoduchá AO z výšky: porovnání s rozmazaným okolím
  let blur = null;
  if (aoFromHeight > 0) blur = boxBlur(H, w, h, Math.max(1, Math.round(w / 256)));
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, yp = ((y + 1) % h) * w, yc = y * w;
    for (let x = 0; x < w; x++) {
      const i = yc + x;
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const dx = (H[yc + xp] - H[yc + xm]) / (2 * psu) * normalScale;
      const dy = (H[yp + x] - H[ym + x]) / (2 * psv) * normalScale;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      nor[i * 4] = to8((-dx * inv) * 0.5 + 0.5);
      nor[i * 4 + 1] = to8((-dy * inv) * 0.5 + 0.5);
      nor[i * 4 + 2] = to8(inv * 0.5 + 0.5);
      nor[i * 4 + 3] = 255;
      let ao = f.AO[i];
      if (blur) ao *= clamp01(1 + (H[i] - blur[i]) * aoFromHeight);
      alb[i * 4] = to8(f.C[i * 3]); alb[i * 4 + 1] = to8(f.C[i * 3 + 1]); alb[i * 4 + 2] = to8(f.C[i * 3 + 2]);
      alb[i * 4 + 3] = f.A ? to8(f.A[i]) : 255;
      orm[i * 4] = to8(ao); orm[i * 4 + 1] = to8(f.R[i]); orm[i * 4 + 2] = f.M ? to8(f.M[i]) : 0; orm[i * 4 + 3] = 255;
    }
  }
  const map = dataTex(alb, w, h, true), normalMap = dataTex(nor, w, h, false), ormMap = dataTex(orm, w, h, false);
  for (const t of [map, normalMap, ormMap]) t.repeat.set(1 / f.tu, 1 / f.tv);
  return { map, normalMap, ormMap };
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + ((x + w) % w)];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s * k;
      s += src[y * w + ((x + r + 1) % w)] - src[y * w + ((x - r + w) % w)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[((y + h) % h) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s * k;
      s += tmp[((y + r + 1) % h) * w + x] - tmp[((y - r + h) % h) * w + x];
    }
  }
  return out;
}

function texSize(base) { return quality === 'low' ? Math.max(128, base >> 1) : base; }

// ---------------------------------------------------------------- generátory povrchů
// kamenivo ve výplni spár (drť 2–4 mm) / písek
function fillJoints(f, kind, rnd, tone = 1) {
  const n = f.w * f.h;
  const wn = whiteNoise(n, 991);
  const g = fbm(f.w, f.h, 8, 8, 3, 77);
  const cell = Math.max(1, Math.round(f.px(kind === 'gravel' ? 0.004 : 0.0015)));
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const i = y * f.w + x;
    const ci = (Math.floor(y / cell) * 131 + Math.floor(x / cell) * 71) % n;
    const c = wn[ci];
    let r, gg, b, hh;
    if (kind === 'gravel') {
      const t = (0.33 + c * 0.32) * tone;
      r = t * 1.04; gg = t; b = t * 0.93; hh = -0.012 + c * 0.004;
    } else if (kind === 'sand') {
      const t = 0.5 + c * 0.15 + (g[i] - 0.5) * 0.1;
      r = t * 1.05; gg = t * 0.96; b = t * 0.82; hh = -0.004 + c * 0.0006;
    } else { // dark – tmavá spára s nečistotou
      const t = 0.16 + c * 0.08;
      r = t; gg = t * 0.98; b = t * 0.95; hh = -0.006;
    }
    f.H[i] = hh; f.setC(i, r, gg, b); f.R[i] = 0.95; f.AO[i] = 0.55;
  }
}

// vazby: vrací seznam obdélníků [x, y, w, h] v metrech (může přesahovat dlaždici – zabalí se)
function bondRects(tile, lw, lh, bond) {
  const out = [];
  if (bond === 'herringbone') {
    // 90° rybí kost z kamenů w × 2w; perioda dlaždice musí být násobek 4w
    const a = lh; const T = Math.round(tile / a);
    for (let m = -T; m <= T; m++) for (let k = -2 * T; k <= 2 * T; k++) {
      const hx = (k - 2 * m) * a, hy = (k + 2 * m) * a;
      if (hx > -3 * a && hx < tile + a && hy > -3 * a && hy < tile + a) out.push([hx, hy, 2 * a, a]);
      const vx = (k - 2 * m) * a, vy = (k + 2 * m + 1) * a;
      if (vx > -3 * a && vx < tile + a && vy > -3 * a && vy < tile + a) out.push([vx, vy, a, 2 * a]);
    }
    // odstranit duplicity po zabalení
    const seen = new Set(); const res = [];
    for (const r of out) {
      const kx = ((Math.round(r[0] / a) % T) + T) % T, ky = ((Math.round(r[1] / a) % T) + T) % T;
      const key = kx + ',' + ky + ',' + (r[2] > r[3] ? 'h' : 'v');
      if (!seen.has(key)) { seen.add(key); res.push([kx * a, ky * a, r[2], r[3]]); }
    }
    return res;
  }
  const rows = Math.round(tile / lh), cols = Math.round(tile / lw);
  for (let r = 0; r < rows; r++) {
    const off = bond === 'running' ? (r % 2) * lw * 0.5 : 0;
    for (let c = 0; c < cols; c++) out.push([c * lw + off, r * lh, lw, lh]);
  }
  return out;
}

function genPaving(o) {
  const size = texSize(o.size || 1024);
  const f = new Field(size, size, o.tile);
  const rnd = mulberry32(o.seed || 1);
  fillJoints(f, o.fill, rnd, o.fillTone ?? 1);
  const grain = fbm(size, size, 64, 64, 3, (o.seed || 1) + 5);
  const mott = fbm(size, size, 6, 6, 4, (o.seed || 1) + 9);
  const spk = whiteNoise(size * size, (o.seed || 1) + 13);
  const rects = bondRects(o.tile, o.lw, o.lh, o.bond);
  const ppm = size / o.tile;
  const jh = o.joint / 2;
  const bev = o.bevel || 0;
  const cr = Math.max(0.0015, bev);
  const base = o.color;
  for (const rc of rects) {
    const sx0 = rc[0] + jh, sy0 = rc[1] + jh, sw = rc[2] - o.joint, sh = rc[3] - o.joint;
    // jemná variabilita kamenů: jas, teplota, náklon, opotřebení
    let vb = 1 + (rnd() - 0.5) * 2 * o.vary;
    // kameny z různých výrobních šarží: část světlejší nebo tmavší (rozbije pravidelnou mřížku)
    if (o.mix && rnd() < o.mix) vb *= rnd() < 0.5 ? 0.86 : 1.13;
    const vt = (rnd() - 0.5) * 0.04;
    const tiltx = (rnd() - 0.5) * 0.0012, tilty = (rnd() - 0.5) * 0.0012, lift = (rnd() - 0.5) * 0.0015;
    const cr0 = base[0] * vb * (1 + vt), cg0 = base[1] * vb, cb0 = base[2] * vb * (1 - vt);
    const px0 = Math.floor(sx0 * ppm), px1 = Math.ceil((sx0 + sw) * ppm), py0 = Math.floor(sy0 * ppm), py1 = Math.ceil((sy0 + sh) * ppm);
    for (let py = py0; py < py1; py++) {
      const my = (py + 0.5) / ppm - sy0;
      if (my < 0 || my > sh) continue;
      const yy = ((py % size) + size) % size;
      for (let px = px0; px < px1; px++) {
        const mx = (px + 0.5) / ppm - sx0;
        if (mx < 0 || mx > sw) continue;
        const xx = ((px % size) + size) % size;
        const i = yy * size + xx;
        // vzdálenost k okraji se zaoblenými rohy
        const dx = Math.min(mx, sw - mx), dy = Math.min(my, sh - my);
        let d;
        if (dx < cr && dy < cr) d = cr - Math.hypot(cr - dx, cr - dy); else d = Math.min(dx, dy);
        if (d < 0) continue;
        let hgt = lift + (mx - sw / 2) * tiltx * 10 + (my - sh / 2) * tilty * 10;
        let edge = 0;
        if (bev > 0 && d < bev) { const t = d / bev; hgt -= bev * (1 - t) * (o.round ? (1 - t) : 1); edge = 1 - t; }
        else if (bev <= 0 && d < 0.001) { hgt -= 0.0006 * (1 - d / 0.001); edge = 0.5; }
        const gr = grain[i] - 0.5;
        hgt += gr * (o.rough || 0.0006);
        // výstupky reliéfní dlažby
        if (o.domes) {
          const { nx, ny, r, hh } = o.domes;
          const cx = (Math.floor(mx / (sw / nx)) + 0.5) * (sw / nx), cy = (Math.floor(my / (sh / ny)) + 0.5) * (sh / ny);
          const dd = Math.hypot(mx - cx, my - cy);
          if (dd < r) { const t = dd / r; hgt += hh * Math.sqrt(1 - t * t) * (t > 0.85 ? (1 - t) / 0.15 : 1); if (t > 0.85) edge = Math.max(edge, 0.3); }
        }
        f.H[i] = hgt;
        const s = spk[i];
        let k = 1 + gr * 0.18 + (mott[i] - 0.5) * 0.12;
        if (s > 0.985) k *= 0.72; else if (s < 0.012) k *= 1.22; // zrna kameniva
        k *= 1 - edge * (o.edgeDark || 0.18);
        f.setC(i, cr0 * k, cg0 * k, cb0 * k);
        f.R[i] = clamp01((o.roughness || 0.86) + gr * 0.12 + edge * 0.05);
        f.AO[i] = 1 - edge * 0.25;
      }
    }
  }
  return fieldToTextures(f, { normalScale: 1, aoFromHeight: 30 });
}

function genAsphalt(o) {
  const size = texSize(1024);
  const f = new Field(size, size, 2.0);
  const ppm = size / 2.0;
  const mott = fbm(size, size, 4, 4, 5, 21);
  const fine = fbm(size, size, 128, 128, 2, 23);
  const cellM = o.agg; // velikost buňky kameniva v m
  const cells = Math.round(2.0 / cellM);
  const rnd = mulberry32(o.seed || 3);
  const cx = new Float32Array(cells * cells), cy = new Float32Array(cells * cells), cr = new Float32Array(cells * cells), ct = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) { cx[i] = rnd(); cy[i] = rnd(); cr[i] = 0.25 + rnd() * 0.45; ct[i] = rnd(); }
  const csz = size / cells;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const gx = x / csz, gy = y / csz; const ix = Math.floor(gx), iy = Math.floor(gy);
      let best = 9, bt = 0, br = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const jx = ((ix + ox) % cells + cells) % cells, jy = ((iy + oy) % cells + cells) % cells;
        const j = jy * cells + jx;
        const dx = gx - (ix + ox + cx[j]), dy = gy - (iy + oy + cy[j]);
        const d = Math.sqrt(dx * dx + dy * dy) / cr[j];
        if (d < best) { best = d; bt = ct[j]; br = cr[j]; }
      }
      const m = (mott[i] - 0.5);
      let c, hgt, r;
      if (best < 1) { // kamínek
        const dome = Math.sqrt(1 - best * best);
        c = o.stone + (bt - 0.5) * o.stoneVar + m * 0.05;
        hgt = dome * br * cellM * 0.35;
        r = o.rStone;
      } else { // pojivo
        c = o.binder + (fine[i] - 0.5) * 0.05 + m * 0.06;
        hgt = -0.0004 + (fine[i] - 0.5) * 0.0006;
        r = o.rBinder;
      }
      const warm = o.warm || 0;
      f.setC(i, c * (1 + warm), c, c * (1 - warm));
      f.H[i] = hgt; f.R[i] = r + (fine[i] - 0.5) * 0.08;
    }
  }
  return fieldToTextures(f, { normalScale: 1.2, aoFromHeight: 60 });
}

// makro textura (16 m): RGB = násobič barvy (128 = 1.0), A = posun roughness (128 = 0)
function genMacro(kind) {
  const size = texSize(1024);
  const tile = 16;
  const arr = new Uint8Array(size * size * 4);
  const m1 = fbm(size, size, 3, 3, 5, 301), m2 = fbm(size, size, 12, 12, 3, 303);
  const mul = new Float32Array(size * size * 3).fill(1);
  const rgh = new Float32Array(size * size);
  const ppm = size / tile;
  const rnd = mulberry32(hashStr(kind));
  for (let i = 0; i < size * size; i++) {
    let v = 1 + (m1[i] - 0.5) * 0.16 + (m2[i] - 0.5) * 0.08;
    mul[i * 3] = v; mul[i * 3 + 1] = v; mul[i * 3 + 2] = v;
  }
  const paint = (x, y, k, rr) => {
    const xx = ((Math.round(x) % size) + size) % size, yy = ((Math.round(y) % size) + size) % size;
    const i = yy * size + xx; mul[i * 3] *= k; mul[i * 3 + 1] *= k; mul[i * 3 + 2] *= k; rgh[i] += rr;
  };
  if (kind === 'asphalt') {
    // záplaty – obdélníky s ostrou hranou a zalitým obvodem
    for (let p = 0; p < 4; p++) {
      const w = (1.2 + rnd() * 3) * ppm, h = (0.8 + rnd() * 2.2) * ppm, x0 = rnd() * size, y0 = rnd() * size;
      const k = rnd() < 0.5 ? 0.86 : 1.08;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const edge = x < 2 || y < 2 || x > w - 3 || y > h - 3;
        paint(x0 + x, y0 + y, edge ? 0.55 : k, edge ? -0.25 : -0.04);
      }
    }
    // zalité trhliny – meandrující čáry
    // (zálivka 3–5 cm, při 64 px/m tedy 2–3 px)
    for (let c = 0; c < 6; c++) {
      let x = rnd() * size, y = rnd() * size, a = rnd() * Math.PI * 2;
      const len = (1.5 + rnd() * 4.5) * ppm, wdt = rnd() < 0.5 ? 1 : 0;
      const step = 1;
      for (let s = 0; s < len; s += step) {
        a += (rnd() - 0.5) * 0.3 * step; x += Math.cos(a) * step; y += Math.sin(a) * step;
        for (let k = -wdt; k <= wdt; k++) paint(x - Math.sin(a) * k * 0.8, y + Math.cos(a) * k * 0.8, Math.abs(k) === wdt && wdt ? 0.78 : 0.6, -0.25);
      }
    }
    // olejové skvrny
    for (let s = 0; s < 5; s++) {
      const x0 = rnd() * size, y0 = rnd() * size, r = (0.2 + rnd() * 0.5) * ppm;
      for (let y = -r; y < r; y++) for (let x = -r; x < r; x++) {
        const d = Math.hypot(x, y) / r; if (d < 1) paint(x0 + x, y0 + y, 1 - 0.18 * (1 - d) * (0.6 + m2[0]), -0.1 * (1 - d));
      }
    }
  } else if (kind === 'grass') {
    const m3 = fbm(size, size, 6, 6, 4, 311);
    for (let i = 0; i < size * size; i++) {
      const dry = clamp01((m3[i] - 0.58) * 5); // suchá místa do žluta
      const cl = clamp01((m2[i] - 0.62) * 6); // jetel – tmavší a sytější
      mul[i * 3] *= 1 + dry * 0.25 - cl * 0.1; mul[i * 3 + 1] *= 1 + dry * 0.05 + cl * 0.02; mul[i * 3 + 2] *= 1 - dry * 0.15 - cl * 0.12;
    }
  } else if (kind === 'paving') {
    // usazená nečistota a vybledlá místa
    const m3 = fbm(size, size, 8, 8, 4, 321);
    for (let i = 0; i < size * size; i++) { const d = (m3[i] - 0.5) * 0.12; mul[i * 3] *= 1 + d; mul[i * 3 + 1] *= 1 + d; mul[i * 3 + 2] *= 1 + d * 1.1; }
  }
  for (let i = 0; i < size * size; i++) {
    arr[i * 4] = to8(mul[i * 3] * 0.5); arr[i * 4 + 1] = to8(mul[i * 3 + 1] * 0.5); arr[i * 4 + 2] = to8(mul[i * 3 + 2] * 0.5);
    arr[i * 4 + 3] = to8(0.5 + rgh[i]);
  }
  const t = dataTex(arr, size, size, false);
  return t;
}

function genGrass(o = {}) {
  const size = texSize(1024);
  const tile = 2.0;
  const f = new Field(size, size, tile);
  const ppm = size / tile;
  const rnd = mulberry32(o.seed || 41);
  const soil = fbm(size, size, 16, 16, 3, 43);
  for (let i = 0; i < size * size; i++) {
    const s = 0.2 + (soil[i] - 0.5) * 0.08;
    f.setC(i, s * 0.95, s * 0.9, s * 0.55); f.H[i] = -0.01; f.R[i] = 0.95; f.AO[i] = 0.6;
  }
  const n = Math.round((quality === 'low' ? 0.5 : 1) * 70000 * (o.density || 1));
  const base = o.color || [0.30, 0.42, 0.14];
  for (let b = 0; b < n; b++) {
    const x0 = rnd() * size, y0 = rnd() * size;
    const a = rnd() * Math.PI * 2;
    const len = (0.012 + rnd() * 0.03) * ppm;
    const v = rnd();
    let cr = base[0], cg = base[1], cb = base[2];
    if (v < 0.06) { cr = 0.52; cg = 0.48; cb = 0.25; }       // suché stéblo
    else { const k = 0.7 + rnd() * 0.55; cr *= k * (0.9 + rnd() * 0.2); cg *= k; cb *= k * (0.8 + rnd() * 0.4); }
    const steps = Math.ceil(len);
    const ca = Math.cos(a), sa = Math.sin(a);
    const hb = rnd() * 0.01;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = Math.round(x0 + ca * s), y = Math.round(y0 + sa * s);
      const xx = ((x % size) + size) % size, yy = ((y % size) + size) % size;
      const i = yy * size + xx;
      const hh = hb + t * 0.03;
      if (hh > f.H[i]) {
        f.H[i] = hh;
        const lit = 0.8 + t * 0.35;
        f.setC(i, cr * lit, cg * lit, cb * lit);
        f.R[i] = 0.8; f.AO[i] = 0.55 + t * 0.45;
      }
    }
  }
  return fieldToTextures(f, { normalScale: 0.35 });
}

function genGravel(o) {
  const size = texSize(1024);
  const tile = o.tile || 1.0;
  const f = new Field(size, size, tile);
  const ppm = size / tile;
  const rnd = mulberry32(o.seed || 61);
  for (let i = 0; i < size * size; i++) { f.H[i] = -0.02; f.setC(i, 0.2, 0.19, 0.17); f.R[i] = 0.95; f.AO[i] = 0.5; }
  const area = tile * tile;
  const rMin = o.rMin, rMax = o.rMax;
  const n = Math.round(area / (Math.PI * ((rMin + rMax) / 2) ** 2) * 2.4);
  const pal = o.palette;
  for (let s = 0; s < n; s++) {
    const cx = rnd() * size, cy = rnd() * size;
    const r = (rMin + rnd() * (rMax - rMin)) * ppm;
    const el = 0.6 + rnd() * 0.4, rot = rnd() * Math.PI;
    const ca = Math.cos(rot), sa = Math.sin(rot);
    const pc = pal[Math.floor(rnd() * pal.length)];
    const kb = 0.8 + rnd() * 0.4;
    const z0 = rnd() * 0.004;
    const facets = 5 + Math.floor(rnd() * 4), fph = rnd() * 6.28;
    const R = Math.ceil(r);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const u = (x * ca + y * sa) / r, v = (-x * sa + y * ca) / (r * el);
      const ang = Math.atan2(v, u);
      const lim = o.angular ? 1 - 0.18 * Math.abs(Math.sin(ang * facets / 2 + fph)) : 1;
      const d2 = (u * u + v * v) / (lim * lim);
      if (d2 >= 1) continue;
      const hh = z0 + Math.sqrt(1 - d2) * r / ppm * 0.6;
      const xx = ((Math.round(cx + x) % size) + size) % size, yy = ((Math.round(cy + y) % size) + size) % size;
      const i = yy * size + xx;
      if (hh <= f.H[i]) continue;
      f.H[i] = hh;
      const lit = 0.85 + (1 - d2) * 0.2;
      f.setC(i, pc[0] * kb * lit, pc[1] * kb * lit, pc[2] * kb * lit);
      f.R[i] = o.roughness || 0.8; f.AO[i] = 0.7 + (1 - d2) * 0.3;
    }
  }
  return fieldToTextures(f, { normalScale: 0.8 });
}

function genSand() {
  const size = texSize(512);
  const f = new Field(size, size, 1.0);
  const n = whiteNoise(size * size, 81);
  const m = fbm(size, size, 4, 4, 4, 83), rip = fbm(size, size, 24, 6, 2, 85);
  for (let i = 0; i < size * size; i++) {
    const t = 0.66 + (n[i] - 0.5) * 0.12 + (m[i] - 0.5) * 0.12;
    f.setC(i, t * 1.04, t * 0.92, t * 0.72);
    f.H[i] = (n[i] - 0.5) * 0.0008 + (rip[i] - 0.5) * 0.01 + (m[i] - 0.5) * 0.02;
    f.R[i] = 0.92;
  }
  return fieldToTextures(f, { normalScale: 1 });
}

function genConcrete(o = {}) {
  const size = texSize(1024);
  const tile = o.tile || 2.0;
  const f = new Field(size, size, tile);
  const n = whiteNoise(size * size, 91);
  const m = fbm(size, size, 5, 5, 5, 93), g = fbm(size, size, 96, 96, 2, 95);
  const base = o.color || [0.62, 0.61, 0.58];
  for (let i = 0; i < size * size; i++) {
    let k = 1 + (m[i] - 0.5) * 0.16 + (g[i] - 0.5) * 0.08;
    let hh = (g[i] - 0.5) * 0.0004 + (m[i] - 0.5) * 0.001;
    if (n[i] > 0.996) { k *= 0.55; hh -= 0.0008; } // póry
    else if (n[i] < 0.01) k *= 1.1;
    f.setC(i, base[0] * k, base[1] * k, base[2] * k);
    f.H[i] = hh; f.R[i] = 0.82 + (g[i] - 0.5) * 0.1;
  }
  if (o.joints) { // dilatační spáry obrubníku
    const jx = o.joints; // perioda v m po u
    const per = Math.round(size * jx / tile);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const d = Math.min(x % per, per - (x % per));
      if (d < 2) { const i = y * size + x; f.H[i] -= 0.004 * (2 - d) / 2; f.C[i * 3] *= 0.55; f.C[i * 3 + 1] *= 0.55; f.C[i * 3 + 2] *= 0.55; f.AO[i] = 0.6; }
    }
  }
  return fieldToTextures(f, { normalScale: 1 });
}

function genGranules(o) { // EPDM / umělý povrch hřiště
  const size = texSize(512);
  const f = new Field(size, size, 0.5);
  const n = whiteNoise(size * size, o.seed || 101);
  const m = fbm(size, size, 4, 4, 4, 103);
  const cell = 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const c = n[(Math.floor(y / cell) * 977 + Math.floor(x / cell) * 131) % (size * size)];
    const k = (0.82 + c * 0.3) * (1 + (m[i] - 0.5) * 0.15);
    const col = c > 0.94 && o.fleck ? o.fleck : o.color;
    f.setC(i, col[0] * k, col[1] * k, col[2] * k);
    f.H[i] = c * 0.0012; f.R[i] = o.roughness || 0.9;
  }
  return fieldToTextures(f, { normalScale: 1 });
}

function genTurf() {
  const size = texSize(512);
  const f = new Field(size, size, 0.5);
  const rnd = mulberry32(111);
  for (let i = 0; i < size * size; i++) { f.setC(i, 0.1, 0.16, 0.09); f.H[i] = 0; f.R[i] = 0.7; f.AO[i] = 0.6; }
  const ppm = size / 0.5;
  for (let b = 0; b < 40000 * (quality === 'low' ? 0.3 : 1); b++) {
    const x0 = rnd() * size, y0 = rnd() * size, a = rnd() * 6.28, len = (0.01 + rnd() * 0.015) * ppm;
    const k = 0.75 + rnd() * 0.4;
    for (let s = 0; s < len; s++) {
      const x = ((Math.round(x0 + Math.cos(a) * s) % size) + size) % size, y = ((Math.round(y0 + Math.sin(a) * s) % size) + size) % size;
      const i = y * size + x; const t = s / len;
      f.setC(i, 0.17 * k, 0.32 * k * (0.9 + t * 0.2), 0.15 * k); f.H[i] = 0.002 + t * 0.01; f.AO[i] = 0.7 + t * 0.3;
    }
  }
  return fieldToTextures(f, { normalScale: 0.4 });
}

function genBark() { // mulč
  const size = texSize(1024);
  const f = new Field(size, size, 1.0);
  const ppm = size;
  const rnd = mulberry32(121);
  for (let i = 0; i < size * size; i++) { f.setC(i, 0.12, 0.08, 0.05); f.H[i] = -0.02; f.R[i] = 0.95; f.AO[i] = 0.5; }
  const n = quality === 'low' ? 3000 : 6000;
  for (let c = 0; c < n; c++) {
    const cx = rnd() * size, cy = rnd() * size, L = (0.015 + rnd() * 0.035) * ppm, W = (0.006 + rnd() * 0.012) * ppm;
    const a = rnd() * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
    const tone = 0.22 + rnd() * 0.25, z0 = rnd() * 0.01;
    const R = Math.ceil(L);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const u = (x * ca + y * sa) / L, v = (-x * sa + y * ca) / W;
      if (Math.abs(u) > 1 || Math.abs(v) > 1) continue;
      const hh = z0 + (1 - v * v) * 0.004;
      const xx = ((Math.round(cx + x) % size) + size) % size, yy = ((Math.round(cy + y) % size) + size) % size;
      const i = yy * size + xx;
      if (hh <= f.H[i]) continue;
      f.H[i] = hh;
      const str = 0.9 + 0.1 * Math.sin(u * 30 + c);
      f.setC(i, tone * str * 1.0, tone * 0.66 * str, tone * 0.42 * str); f.R[i] = 0.9; f.AO[i] = 0.75 + (1 - Math.abs(v)) * 0.25;
    }
  }
  return fieldToTextures(f, { normalScale: 0.7 });
}

function genGrassPavers() {
  const size = texSize(1024);
  const tile = 2.4;
  const f = new Field(size, size, tile);
  const ppm = size / tile;
  const grass = genGrassField(size, tile);
  const g = fbm(size, size, 64, 64, 2, 131), m = fbm(size, size, 6, 6, 3, 133);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const mx = (x / ppm) % 0.6, my = (y / ppm) % 0.4;
    // 6 otvorů 2×3 v dlaždici 600×400, mezery mezi dlaždicemi
    const hx = mx % 0.2, hy = my % 0.2;
    const inHole = (Math.abs(hx - 0.1) < 0.06 && Math.abs(hy - 0.1) < 0.06) || Math.abs(mx) < 0.004 || Math.abs(my) < 0.004;
    if (inHole) {
      f.setC(i, grass.C[i * 3], grass.C[i * 3 + 1], grass.C[i * 3 + 2]); f.H[i] = -0.02 + grass.H[i]; f.R[i] = 0.9; f.AO[i] = 0.6;
    } else {
      const k = 0.58 * (1 + (g[i] - 0.5) * 0.15 + (m[i] - 0.5) * 0.15);
      const d = Math.min(Math.abs(Math.abs(hx - 0.1) - 0.06), Math.abs(Math.abs(hy - 0.1) - 0.06));
      f.setC(i, k, k * 0.98, k * 0.94); f.H[i] = -Math.max(0, 0.006 - d) * 1; f.R[i] = 0.86;
    }
  }
  return fieldToTextures(f, { normalScale: 1, aoFromHeight: 20 });
}
function genGrassField(size, tile) {
  const f = new Field(size, size, tile);
  const rnd = mulberry32(141);
  for (let i = 0; i < size * size; i++) { f.setC(i, 0.16, 0.14, 0.08); f.H[i] = 0; }
  const ppm = size / tile;
  for (let b = 0; b < 40000; b++) {
    const x0 = rnd() * size, y0 = rnd() * size, a = rnd() * 6.28, len = (0.01 + rnd() * 0.02) * ppm, k = 0.7 + rnd() * 0.5;
    for (let s = 0; s < len; s++) {
      const x = ((Math.round(x0 + Math.cos(a) * s) % size) + size) % size, y = ((Math.round(y0 + Math.sin(a) * s) % size) + size) % size;
      const i = y * size + x; f.setC(i, 0.28 * k, 0.4 * k, 0.13 * k); f.H[i] = 0.01 * s / len;
    }
  }
  return f;
}

// ---------------------------------------------------------------- shader: makro variabilita
let macroNoiseTex = null;
function getMacroNoise() {
  if (macroNoiseTex) return macroNoiseTex;
  const s = 256, arr = new Uint8Array(s * s * 4);
  const a = fbm(s, s, 4, 4, 5, 501), b = fbm(s, s, 9, 9, 4, 503);
  for (let i = 0; i < s * s; i++) { arr[i * 4] = to8(a[i]); arr[i * 4 + 1] = to8(b[i]); arr[i * 4 + 2] = 128; arr[i * 4 + 3] = 255; }
  macroNoiseTex = dataTex(arr, s, s, false);
  return macroNoiseTex;
}

// přidá do MeshStandardMaterial vzorkování makro textury (UV v metrech)
export function addMacro(mat, macroTex, { scale = 1 / 16, amount = 0.07, bigScale = 1 / 45 } = {}) {
  const noise = getMacroNoise();
  mat.userData.macro = true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.macroMap = { value: macroTex || noise };
    sh.uniforms.macroNoise = { value: noise };
    sh.uniforms.macroScale = { value: scale };
    sh.uniforms.macroBig = { value: bigScale };
    sh.uniforms.macroAmt = { value: amount };
    sh.uniforms.macroHas = { value: macroTex ? 1 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMacroUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMacroUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMacroUv;\nuniform sampler2D macroMap;\nuniform sampler2D macroNoise;\nuniform float macroScale;\nuniform float macroBig;\nuniform float macroAmt;\nuniform float macroHas;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 macS = texture2D(macroMap, vMacroUv * macroScale);
        vec2 macN = texture2D(macroNoise, vMacroUv * macroBig).rg;
        vec3 macMul = macroHas > 0.5 ? macS.rgb * 2.0 : vec3(1.0);
        macMul *= 1.0 + (macN.r - 0.5) * 2.0 * macroAmt + (macN.g - 0.5) * macroAmt;
        diffuseColor.rgb *= macMul;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (macroHas > 0.5) roughnessFactor = clamp(roughnessFactor + (macS.a - 0.5), 0.04, 1.0);`);
  };
  mat.customProgramCacheKey = () => 'macro1';
  return mat;
}

function stdFromTex(t, opt = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: t.map, normalMap: t.normalMap, roughnessMap: t.ormMap, aoMap: t.ormMap, aoMapIntensity: opt.ao ?? 1,
    roughness: opt.roughness ?? 1, metalness: opt.metalness ?? 0, color: opt.color || 0xffffff,
  });
  if (opt.metalness) m.metalnessMap = t.ormMap;
  m.normalScale.set(opt.normalScale ?? 1, opt.normalScale ?? 1);
  return m;
}

// ---------------------------------------------------------------- povrchy (API pro surface)
const PAVING = {
  'paving-perm-grey': { lw: 0.2, lh: 0.2, joint: 0.022, fill: 'gravel', fillTone: 0.85, mix: 0.18, bevel: 0.005, round: true, color: [0.6, 0.595, 0.575], vary: 0.07, bond: 'stack', seed: 11, tile: 2.0 },
  'paving-perm-anthracite': { lw: 0.2, lh: 0.2, joint: 0.01, fill: 'gravel', fillTone: 0.55, mix: 0.22, bevel: 0.005, round: true, color: [0.25, 0.25, 0.26], vary: 0.08, bond: 'stack', seed: 12, tile: 2.0 },
  'paving-anthracite-smooth': { lw: 0.2, lh: 0.2, joint: 0.004, fill: 'sand', bevel: 0.002, color: [0.27, 0.27, 0.28], vary: 0.05, mix: 0.15, bond: 'stack', seed: 13, tile: 2.0, roughness: 0.78, rough: 0.0002 },
  'paving-perm-red': { lw: 0.2, lh: 0.2, joint: 0.022, fill: 'gravel', fillTone: 0.85, mix: 0.18, bevel: 0.005, round: true, color: [0.55, 0.26, 0.21], vary: 0.07, bond: 'stack', seed: 14, tile: 2.0 },
  'paving-tactile-red': { lw: 0.2, lh: 0.1, joint: 0.004, fill: 'sand', bevel: 0.003, color: [0.6, 0.23, 0.18], vary: 0.06, bond: 'stack', seed: 15, tile: 2.0, domes: { nx: 4, ny: 2, r: 0.0125, hh: 0.005 } },
  'paving-drive-anthracite': { lw: 0.2, lh: 0.1, joint: 0.004, fill: 'sand', bevel: 0.004, color: [0.26, 0.26, 0.27], vary: 0.08, mix: 0.2, bond: 'herringbone', seed: 16, tile: 2.0 },
  'paving-sidewalk-grey': { lw: 0.2, lh: 0.1, joint: 0.004, fill: 'sand', bevel: 0.004, color: [0.6, 0.59, 0.57], vary: 0.07, mix: 0.15, bond: 'running', seed: 17, tile: 2.0 },
  'paving-sidewalk-smooth': { lw: 0.2, lh: 0.1, joint: 0.003, fill: 'sand', bevel: 0, color: [0.62, 0.61, 0.59], vary: 0.05, bond: 'running', seed: 18, tile: 2.0, roughness: 0.8, rough: 0.0003 },
};

// výchozí výška nad terénem a priorita (polygonOffset proti z-fightingu)
const SURF_DEF = {
  'asphalt': [0.01, 1], 'asphalt-new': [0.01, 2], 'concrete': [0.02, 3],
  'paving-perm-grey': [0.02, 4], 'paving-perm-anthracite': [0.02, 4], 'paving-anthracite-smooth': [0.02, 4], 'paving-perm-red': [0.02, 5],
  'paving-drive-anthracite': [0.02, 4], 'paving-tactile-red': [0.14, 6], 'paving-sidewalk-grey': [0.14, 4], 'paving-sidewalk-smooth': [0.14, 4],
  'grass': [0.03, 0], 'gravel': [0.03, 1], 'sand': [0.03, 1], 'court-red': [0.03, 2], 'court-green': [0.03, 2], 'bark': [0.03, 1], 'grass-pavers': [0.02, 2],
};
export const SURFACE_NAMES = Object.keys(SURF_DEF);

export function surfaceDefaults(name) {
  const d = SURF_DEF[name] || [0.02, 1];
  return { offset: d[0], priority: d[1] };
}

let macroTex = {};
function macro(kind) { return macroTex[kind] || (macroTex[kind] = genMacro(kind)); }

export function getSurfaceMaterial(name) {
  const key = 'surf:' + name;
  if (cache.has(key)) return cache.get(key);
  let top, sideColor = 0x8a8a86;
  if (PAVING[name]) {
    const p = PAVING[name];
    top = addMacro(stdFromTex(genPaving(p)), macro('paving'), { amount: 0.05, scale: 1 / 16 });
    const c = p.color; sideColor = new THREE.Color().setRGB(c[0] * 0.85, c[1] * 0.85, c[2] * 0.85, THREE.SRGBColorSpace);
  } else if (name === 'asphalt') {
    top = addMacro(stdFromTex(genAsphalt({ agg: 0.006, stone: 0.45, stoneVar: 0.15, binder: 0.32, rStone: 0.8, rBinder: 0.92, seed: 3, warm: 0.01 }), { normalScale: 1 }), macro('asphalt'), { amount: 0.06 });
    sideColor = 0x4a4a48;
  } else if (name === 'asphalt-new') {
    top = addMacro(stdFromTex(genAsphalt({ agg: 0.006, stone: 0.24, stoneVar: 0.1, binder: 0.13, rStone: 0.7, rBinder: 0.78, seed: 5 })), null, { amount: 0.035 });
    sideColor = 0x222222;
  } else if (name === 'grass') {
    top = addMacro(stdFromTex(genGrass(), { normalScale: 1 }), macro('grass'), { amount: 0.08, scale: 1 / 16 });
    sideColor = 0x3b3424;
  } else if (name === 'gravel') {
    top = addMacro(stdFromTex(genGravel({ rMin: 0.004, rMax: 0.009, angular: true, palette: [[0.55, 0.53, 0.5], [0.62, 0.58, 0.54], [0.45, 0.44, 0.43], [0.66, 0.6, 0.55], [0.5, 0.45, 0.42]] })), null, { amount: 0.05 });
    sideColor = 0x6d6860;
  } else if (name === 'sand') {
    top = addMacro(stdFromTex(genSand()), null, { amount: 0.05 });
    sideColor = 0x9d8a68;
  } else if (name === 'concrete') {
    top = addMacro(stdFromTex(genConcrete()), null, { amount: 0.06 });
    sideColor = 0x8d8b86;
  } else if (name === 'court-red') {
    top = addMacro(stdFromTex(genGranules({ color: [0.56, 0.21, 0.16], fleck: [0.4, 0.14, 0.11], seed: 101 })), null, { amount: 0.05 });
    sideColor = 0x6b2a20;
  } else if (name === 'court-green') {
    top = addMacro(stdFromTex(genTurf()), null, { amount: 0.05 });
    sideColor = 0x2a4a25;
  } else if (name === 'bark') {
    top = addMacro(stdFromTex(genBark()), null, { amount: 0.06 });
    sideColor = 0x3a2a1c;
  } else if (name === 'grass-pavers') {
    top = addMacro(stdFromTex(genGrassPavers()), null, { amount: 0.06 });
    sideColor = 0x8a8a86;
  } else {
    console.warn('Neznámý materiál povrchu', name);
    return getSurfaceMaterial('concrete');
  }
  const d = surfaceDefaults(name);
  top.polygonOffset = true; top.polygonOffsetFactor = -1 - d.priority * 0.5; top.polygonOffsetUnits = -2 - d.priority * 2;
  top.name = name;
  const side = new THREE.MeshStandardMaterial({ color: sideColor, roughness: 0.92 });
  side.name = name + '-side';
  const res = { top, side, ...d };
  cache.set(key, res);
  return res;
}

// ---------------------------------------------------------------- další sdílené materiály
// Barvy z dat: hex, RAL, vlastní názvy (galvanized, pozink…), CSS názvy. Neznámý text => výchozí barva
// bez varování THREE.Color (neplatný řetězec by THREE jen ohlásil a nechal černou).
const CSS_FN = /^(rgb|rgba|hsl|hsla)\(/i;
function colorOf(c, fallback) {
  if (c === undefined || c === null || c === '') return new THREE.Color(fallback);
  if (typeof c === 'number' || c.isColor) return new THREE.Color(c);
  if (Array.isArray(c)) return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  const s = String(c).trim();
  const key = s.toLowerCase();
  if (RAL[s.toUpperCase()]) return new THREE.Color(RAL[s.toUpperCase()]);
  const ral = s.toUpperCase().replace(/\s+/g, '');
  if (RAL[ral]) return new THREE.Color(RAL[ral]);
  if (NAMED[key] !== undefined) return new THREE.Color(NAMED[key]);
  if (/^#?[0-9a-f]{6}$/i.test(s) || /^#[0-9a-f]{3}$/i.test(s)) return new THREE.Color(s[0] === '#' ? s : '#' + s);
  if (CSS_FN.test(s) || THREE.Color.NAMES[key] !== undefined) return new THREE.Color(s);
  return new THREE.Color(fallback);
}
// je barva „pozinkovaná“ (materiál galvanized místo nátěru)?
export function isGalvanized(c) { return typeof c === 'string' && GALV_NAMES.has(c.trim().toLowerCase()); }
const GALV_NAMES = new Set(['galvanized', 'galvanised', 'pozink', 'zinc', 'zinek', 'pozinkovaná', 'pozinkovane', 'zn']);
export const RAL = {
  'RAL6005': 0x114232, 'RAL 6005': 0x114232, 'RAL7016': 0x383e42, 'RAL 7016': 0x383e42, 'RAL9005': 0x0e0e10, 'RAL 9005': 0x0e0e10,
  'RAL9010': 0xf1ede1, 'RAL 9010': 0xf1ede1, 'RAL8017': 0x45322e, 'RAL 8017': 0x45322e, 'RAL3000': 0xa72920, 'RAL 3000': 0xa72920,
  'RAL3020': 0xc1121c, 'RAL6029': 0x20603d, 'RAL6002': 0x325928, 'RAL6009': 0x27352a, 'RAL7035': 0xc5c7c4, 'RAL7040': 0x9da3a6,
  'RAL9006': 0xa1a1a0, 'RAL1023': 0xf0ca00, 'RAL5010': 0x0e4c8c, 'RAL8019': 0x3d3635,
};
const NAMED = {
  green: 0x1d4d33, 'dark-green': 0x114232, anthracite: 0x383e42, grey: 0x8a8d8f, gray: 0x8a8d8f, white: 0xf2f2ee, black: 0x151515,
  red: 0xb0261e, blue: 0x1f4f9a, yellow: 0xe2b21b, silver: 0xb8bcc0, brown: 0x5a3d28, orange: 0xd9661f, beige: 0xd8cbb0,
  galvanized: 0xa7adb0, galvanised: 0xa7adb0, pozink: 0xa7adb0, zinc: 0xa7adb0, zinek: 0xa7adb0, zn: 0xa7adb0,
  'pozinkovaná': 0xa7adb0, pozinkovane: 0xa7adb0, wood: 0x9c7650, 'dřevo': 0x9c7650, concrete: 0x9a9890, 'beton': 0x9a9890,
  'zelená': 0x1d4d33, 'červená': 0xb0261e, 'bílá': 0xf2f2ee, 'černá': 0x151515, 'šedá': 0x8a8d8f, antracit: 0x383e42,
  fluo: 0xc8e000, 'fluo-yellow-green': 0xc8e000,
};
export function parseColor(c, fallback = 0x888888) { return colorOf(c, fallback); }

let tGalv = null, tWood = null, tPlaster = null, tBarkTrunk = {}, tRoof = {};
function galvTex() {
  if (tGalv) return tGalv;
  const size = texSize(512);
  const f = new Field(size, size, 0.5);
  const rnd = mulberry32(201);
  const g = fbm(size, size, 6, 6, 4, 203);
  // pozinkování – „květy“ zinku: Voronoi skvrny s různým odstínem a drsností
  const cells = 40, cx = [], cy = [], ct = [];
  for (let i = 0; i < cells * cells; i++) { cx.push(rnd()); cy.push(rnd()); ct.push(rnd()); }
  const cs = size / cells;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const gx = x / cs, gy = y / cs, ix = Math.floor(gx), iy = Math.floor(gy);
    let best = 9, bt = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const jx = ((ix + ox) % cells + cells) % cells, jy = ((iy + oy) % cells + cells) % cells, j = jy * cells + jx;
      const d = Math.hypot(gx - (ix + ox + cx[j]), gy - (iy + oy + cy[j]));
      if (d < best) { best = d; bt = ct[j]; }
    }
    const k = 0.62 + bt * 0.14 + (g[i] - 0.5) * 0.12;
    f.setC(i, k * 0.98, k, k * 1.02);
    f.R[i] = 0.32 + bt * 0.3 + (g[i] - 0.5) * 0.15; f.H[i] = bt * 0.00002;
  }
  f.M = new Float32Array(size * size).fill(0.9);
  tGalv = fieldToTextures(f, { normalScale: 1 });
  return tGalv;
}
function woodTex() {
  if (tWood) return tWood;
  const w = texSize(512), h = texSize(512);
  const f = new Field(w, h, 0.5, 2.0); // u napříč (0,5 m), v podél vláken (2 m)
  const g = fbm(w, h, 24, 2, 4, 211), k2 = fbm(w, h, 64, 4, 2, 213), n = whiteNoise(w * h, 215);
  for (let i = 0; i < w * h; i++) {
    const ring = 0.5 + 0.5 * Math.sin((g[i] * 40 + k2[i] * 6));
    const t = 0.55 + ring * 0.12 + (n[i] - 0.5) * 0.04;
    f.setC(i, t, t * 0.8, t * 0.58); f.H[i] = ring * 0.0004 + (k2[i] - 0.5) * 0.0004; f.R[i] = 0.8;
  }
  tWood = fieldToTextures(f, { normalScale: 1 });
  return tWood;
}
function plasterTex() {
  if (tPlaster) return tPlaster;
  const size = texSize(1024);
  const f = new Field(size, size, 2.0);
  const n = whiteNoise(size * size, 221);
  const m = fbm(size, size, 4, 4, 5, 223), g = fbm(size, size, 200, 200, 1, 225);
  for (let i = 0; i < size * size; i++) {
    const k = 0.92 + (m[i] - 0.5) * 0.1 + (n[i] - 0.5) * 0.05;
    f.setC(i, k, k, k);
    f.H[i] = (g[i] - 0.5) * 0.0012 + (n[i] > 0.9 ? 0.0005 : 0); f.R[i] = 0.92;
  }
  tPlaster = fieldToTextures(f, { normalScale: 1 });
  return tPlaster;
}
// pásová rustika: omítka s vodorovnými spárami po 0,3 m (v = výška stěny v metrech, spára ve v = 0, 0,3, 0,6 …)
let tRustic = null;
function plasterRusticTex() {
  if (tRustic) return tRustic;
  const size = texSize(512);
  const f = new Field(size, size, 1.2, 1.2);
  const n = whiteNoise(size * size, 227);
  const m = fbm(size, size, 4, 4, 5, 223), g = fbm(size, size, 96, 96, 1, 229);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const v = (y + 0.5) / size * 1.2;
    const fv = v % 0.3, dv = Math.min(fv, 0.3 - fv); // vzdálenost od spáry (m)
    const groove = clamp01(1 - dv / 0.009);           // spára ~1,8 cm
    const bevel = clamp01(1 - dv / 0.03);              // zaoblená hrana pásu
    const k = (0.93 + (m[i] - 0.5) * 0.09 + (n[i] - 0.5) * 0.05) * (1 - groove * 0.09);
    f.setC(i, k, k, k);
    f.H[i] = -0.004 * groove * groove - 0.0018 * bevel * bevel + (g[i] - 0.5) * 0.001;
    f.R[i] = 0.92; f.AO[i] = 1 - groove * 0.22;
  }
  tRustic = fieldToTextures(f, { normalScale: 1 });
  return tRustic;
}
// lomové zdivo (tmavý kámen / břidlice): nepravidelné ploché kameny 0,15–0,4 m, světlá malta.
// Barva je zapečená v textuře (rozptyl ±15 % kolem `color`, malta #8c857b), u = délka, v = výška (m).
const tStone = new Map();
function stoneRubbleTex(color) {
  const key = colorOf(color, 0x6e6359).getHexString();
  if (tStone.has(key)) return tStone.get(key);
  const base = new THREE.Color('#' + key), mortar = new THREE.Color(0x8c857b);
  const bs = [base.r, base.g, base.b].map(c => Math.pow(c, 1 / 2.2)), ms = [mortar.r, mortar.g, mortar.b].map(c => Math.pow(c, 1 / 2.2));
  const tu = 1.6, tv = 1.2, gx = 8, gy = 10; // buňky ~0,2 × 0,12 m (ploché kameny ložené naplocho)
  const w = texSize(512), h = Math.round(w * tv / tu);
  const f = new Field(w, h, tu, tv);
  const rnd = mulberry32(281);
  const px = [], py = [], sid = [], tone = [], hue = [];
  for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
    px.push((i + 0.15 + rnd() * 0.7) * tu / gx); py.push((j + 0.2 + rnd() * 0.6) * tv / gy);
    sid.push(j * gx + i); tone.push(0.8 + rnd() * 0.35); hue.push((rnd() - 0.6) * 0.12);
  }
  // část sousedních buněk sloučit do delších kamenů (velikosti 0,15–0,4 m)
  for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i += 2) if (rnd() < 0.4) { const a = j * gx + i, b = j * gx + (i + 1) % gx; sid[b] = sid[a]; tone[b] = tone[a]; hue[b] = hue[a]; }
  const fb = fbm(w, h, 12, 9, 4, 283), fine = fbm(w, h, 64, 48, 2, 285), n = whiteNoise(w * h, 287);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const U = (x + 0.5) / w * tu, Vv = (y + 0.5) / h * tv;
    const ci = Math.floor(U / tu * gx), cj = Math.floor(Vv / tv * gy);
    let d1 = 9, d2 = 9, s1 = -1, k1 = -1;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const ii = ((ci + ox) % gx + gx) % gx, jj = ((cj + oy) % gy + gy) % gy, k = jj * gx + ii;
      // periodické zrcadlení bodu do okolí
      const qx = px[k] + Math.floor((ci + ox) / gx) * tu, qy = py[k] + Math.floor((cj + oy) / gy) * tv;
      const dx = (U - qx) * 0.75, dy = (Vv - qy) * 1.35; // anizotropie: kameny širší než vyšší
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { if (sid[k] !== s1) { d2 = d1; } d1 = d; s1 = sid[k]; k1 = k; }
      else if (d < d2 && sid[k] !== s1) d2 = d;
    }
    const edge = (d2 - d1) + (fb[i] - 0.5) * 0.025 + (fine[i] - 0.5) * 0.008; // vzdálenost ke spáře (zhruba m) + nepravidelný okraj
    const mort = clamp01(1 - (edge - 0.005) / 0.005);
    const dome = clamp01(edge / 0.035);
    const t = tone[k1] * (1 + (fb[i] - 0.5) * 0.18 + (n[i] - 0.5) * 0.06);
    const sr = bs[0] * t * (1 + hue[k1]), sg = bs[1] * t, sb = bs[2] * t * (1 - hue[k1]);
    const mk = 1 + (n[i] - 0.5) * 0.12;
    f.setC(i, sr + (ms[0] * mk - sr) * mort, sg + (ms[1] * mk - sg) * mort, sb + (ms[2] * mk - sb) * mort);
    f.H[i] = (1 - mort) * (0.006 + 0.012 * Math.sqrt(dome) + (fine[i] - 0.5) * 0.004) - mort * 0.004;
    f.R[i] = 0.82 + mort * 0.12; f.AO[i] = 1 - mort * 0.3;
  }
  const t = fieldToTextures(f, { normalScale: 1.2, aoFromHeight: 30 });
  tStone.set(key, t);
  return t;
}
// kůra kmene: u = obvod (1 m), v = délka (2 m)
export function trunkTex(kind) {
  if (tBarkTrunk[kind]) return tBarkTrunk[kind];
  const w = texSize(256), h = texSize(512);
  const f = new Field(w, h, 1.0, 2.0);
  const g = fbm(w, h, 12, 6, 4, 231 + kind.length), n = whiteNoise(w * h, 233);
  const st = fbm(w, h, 20, 3, 3, 235);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (kind === 'birch') {
      // bílá kůra s tmavými vodorovnými čočinkami a skvrnami
      const lent = Math.abs(Math.sin((y / h) * 2 * 140 + g[i] * 10)) > 0.985 && st[i] > 0.45;
      const blot = g[i] > 0.68;
      let k = 0.86 + (n[i] - 0.5) * 0.05;
      let r = k, gg = k * 0.98, b = k * 0.94;
      if (lent || blot) { r = gg = b = 0.12; }
      f.setC(i, r, gg, b); f.H[i] = lent ? -0.002 : 0; f.R[i] = lent ? 0.9 : 0.6;
    } else if (kind === 'larch') {
      // modřín: červenohnědá šupinatá borka, hluboké svislé trhliny mezi plátky
      const col = Math.sin(x / w * 2 * Math.PI * 7 + g[i] * 9);
      const plate = col * Math.sin(y / h * 2 * Math.PI * 14 + st[i] * 7);
      const fiss = Math.abs(col) < 0.16;
      const k = (fiss ? 0.17 : 0.3 + plate * 0.06) + (n[i] - 0.5) * 0.05;
      f.setC(i, k * 1.22, k * 0.9, k * 0.74); f.H[i] = fiss ? -0.006 : plate * 0.004; f.R[i] = 0.9;
    } else if (kind === 'spruce') {
      const plate = (Math.sin(x / w * 60 + g[i] * 8) * Math.sin(y / h * 90 + st[i] * 8));
      const k = 0.32 + plate * 0.06 + (n[i] - 0.5) * 0.04;
      f.setC(i, k * 1.2, k * 0.82, k * 0.62); f.H[i] = plate * 0.004; f.R[i] = 0.92;
    } else {
      // listnatý: svislé praskliny
      const ridge = Math.abs(Math.sin(x / w * 2 * Math.PI * 9 + g[i] * 7));
      const k = 0.24 + ridge * 0.12 + (n[i] - 0.5) * 0.04 + (st[i] - 0.5) * 0.06;
      f.setC(i, k * 1.02, k * 0.96, k * 0.88); f.H[i] = ridge * 0.008; f.R[i] = 0.94;
    }
  }
  tBarkTrunk[kind] = fieldToTextures(f, { normalScale: 1.2 });
  return tBarkTrunk[kind];
}
function roofTex(kind) {
  if (tRoof[kind]) return tRoof[kind];
  let f;
  if (kind === 'tiles') { // pálená taška: řady 0,33 m, šířka 0,3 m, vlna
    const size = texSize(512); f = new Field(size, size, 1.2, 1.32);
    const rnd = mulberry32(241); const n = whiteNoise(size * size, 243); const m = fbm(size, size, 4, 4, 3, 245);
    const cols = 4, rows = 4; const tv = []; for (let i = 0; i < cols * rows; i++) tv.push(0.85 + rnd() * 0.3);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x; const u = x / size * cols, v = y / size * rows;
      const ci = Math.floor(u), ri = Math.floor(v); const fu = u - ci, fv = v - ri;
      const wave = Math.sin(fu * Math.PI * 2) * 0.5 + 0.5;
      const hh = wave * 0.025 + fv * 0.015 - (fv < 0.08 ? 0.02 * (1 - fv / 0.08) : 0);
      const k = tv[(ri % rows) * cols + ci % cols] * (0.85 + wave * 0.2) * (1 + (n[i] - 0.5) * 0.06 + (m[i] - 0.5) * 0.12) * (fv < 0.08 ? 0.6 : 1);
      f.setC(i, k, k, k); f.H[i] = hh; f.R[i] = 0.7;
    }
  } else if (kind === 'metal') { // falcovaná krytina – drážky po 0,5 m
    const size = texSize(256); f = new Field(size, size, 1.0, 1.0);
    const m = fbm(size, size, 2, 8, 3, 251);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x; const u = (x / size) % 0.5 / 0.5;
      const seam = Math.max(0, 1 - Math.abs(u - 0.5) / 0.03);
      const k = 0.9 + (m[i] - 0.5) * 0.08; f.setC(i, k, k, k); f.H[i] = seam * 0.025; f.R[i] = 0.45;
    }
    f.M = new Float32Array(size * size).fill(0.35);
  } else if (kind === 'eternit') { // šablony 40×40 kladené na koso (kosočtverce)
    const size = texSize(512); f = new Field(size, size, 1.13, 1.13);
    const n = whiteNoise(size * size, 261); const m = fbm(size, size, 4, 4, 4, 263); const lich = fbm(size, size, 16, 16, 3, 265);
    const rnd = mulberry32(267); const tv = []; for (let i = 0; i < 64; i++) tv.push(0.88 + rnd() * 0.22);
    const d = 1.13 / 4; // úhlopříčka šablony
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x; const u = x / size * 1.13 / d, v = y / size * 1.13 / d;
      const a = u + v, b = u - v; const fa = a - Math.floor(a), fb = b - Math.floor(b);
      const id = ((Math.floor(a) & 7) * 8 + (Math.floor(b) & 7));
      const edge = Math.min(fa, 1 - fa, fb, 1 - fb);
      const lower = Math.min(fa, fb); // přesah – spodní hrana vrhá stín
      const hh = 0.008 * (1 - lower) - (edge < 0.03 ? 0.004 : 0);
      // albedo kolem 0,95 × barva z dat (dřív 0,5 – střechy vycházely asi 2× tmavší než na ortofotu)
      let k = 0.95 * tv[id] * (1 + (n[i] - 0.5) * 0.05 + (m[i] - 0.5) * 0.15);
      const moss = clamp01((lich[i] - 0.62) * 5);
      f.setC(i, k * (1 - moss * 0.1), k * (1 + moss * 0.15), k * (1 - moss * 0.2)); f.H[i] = hh; f.R[i] = 0.85; f.AO[i] = edge < 0.03 ? 0.7 : 1;
    }
  } else { // flat – asfaltový pás s posypem
    const size = texSize(256); f = new Field(size, size, 1.0, 1.0);
    const n = whiteNoise(size * size, 271); const m = fbm(size, size, 4, 4, 3, 273);
    for (let i = 0; i < size * size; i++) { const k = 0.85 + (n[i] - 0.5) * 0.25 + (m[i] - 0.5) * 0.1; f.setC(i, k, k, k); f.H[i] = n[i] * 0.001; f.R[i] = 0.9; }
  }
  tRoof[kind] = fieldToTextures(f, { normalScale: 1 });
  return tRoof[kind];
}

// curb: u = délka (perioda 1 m se spárou), v = obvod profilu
let tCurb = null;
function curbTex() {
  if (tCurb) return tCurb;
  tCurb = genConcrete({ tile: 1.0, joints: 1.0, color: [0.66, 0.65, 0.62] });
  return tCurb;
}

export function getMaterial(name, color) {
  const key = name + '|' + (color === undefined ? '' : String(color));
  if (cache.has(key)) return cache.get(key);
  let m;
  switch (name) {
    // žárový zinek: s plnou kovovostí byl bez silného odrazu okolí tmavě antracitový; poloviční kovovost (mapa 0,9 × 0,5)
    // a světlejší barva (mapa ≈ 0,69 × barva) dávají světle šedý tón ≈ #a7adb0 i ve stínu, lesk zůstává z mapy drsnosti
    case 'galvanized': { const t = galvTex(); m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.ormMap, metalnessMap: t.ormMap, metalness: 0.5, roughness: 0.95, color: 0xe6eaec }); break; }
    case 'powder': m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0x114232), roughness: 0.55, metalness: 0.15 }); break;
    case 'steel-dark': m = new THREE.MeshStandardMaterial({ color: 0x2b2d2f, roughness: 0.5, metalness: 0.6 }); break;
    case 'stainless': m = new THREE.MeshStandardMaterial({ color: 0xd8dadc, roughness: 0.25, metalness: 1 }); break;
    case 'curb': { const t = curbTex(); m = stdFromTex(t); break; }
    case 'concrete': { const t = genConcreteCached(); m = stdFromTex(t, { color: colorOf(color, 0xffffff) }); break; }
    case 'wood': { const t = woodTex(); m = stdFromTex(t, { color: colorOf(color, 0xffffff) }); break; }
    case 'plaster': { const t = plasterTex(); m = stdFromTex(t, { color: colorOf(color, 0xe8e2d2) }); break; }
    case 'plaster-rustic': { const t = plasterRusticTex(); m = stdFromTex(t, { color: colorOf(color, 0xe8e2d2) }); break; }
    case 'stone-rubble': { const t = stoneRubbleTex(color); m = stdFromTex(t); break; }
    case 'roof-tiles': case 'roof-metal': case 'roof-eternit': case 'roof-flat': {
      const kind = name.slice(5); const t = roofTex(kind);
      const def = { tiles: 0x9c4a30, metal: 0x4a4f52, eternit: 0x7a7c7c, flat: 0x4a4a4a }[kind];
      m = stdFromTex(t, { color: colorOf(color, def), metalness: kind === 'metal' ? 1 : 0 });
      if (kind === 'metal') m.metalnessMap = t.ormMap;
      break;
    }
    case 'glass': m = new THREE.MeshPhysicalMaterial({ color: 0x1d2a33, roughness: 0.04, metalness: 0.0, reflectivity: 0.9, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.4 }); break;
    case 'glass-car': m = new THREE.MeshPhysicalMaterial({ color: 0x0b1014, roughness: 0.05, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.2 }); break;
    case 'pvc': m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0xf4f4f0), roughness: 0.45 }); break;
    case 'sheet': m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0x6c6f71), roughness: 0.4, metalness: 0.6 }); break;
    // rub dopravní značky: matný šedý hliník (bez lesku, aby proti obloze nepůsobil tmavě)
    case 'sign-back': m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0xa4a7a9), roughness: 0.62, metalness: 0.15 }); break;
    case 'rubber': m = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.88 }); break;
    case 'plastic': m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0x202020), roughness: 0.6 }); break;
    case 'paint': m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0xffffff), roughness: 0.5 }); break;
    case 'matte': m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0x888888), roughness: 0.85 }); break;
    case 'car-paint': {
      const c = colorOf(color, 0x8a8f94);
      m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.1 });
      break;
    }
    case 'bark': { const t = trunkTex(color || 'deciduous'); m = stdFromTex(t); break; }
    case 'soil': m = new THREE.MeshStandardMaterial({ color: 0x3d3122, roughness: 1 }); break;
    default: m = new THREE.MeshStandardMaterial({ color: colorOf(color, 0x888888), roughness: 0.7 });
  }
  m.name = key;
  cache.set(key, m);
  return m;
}
let tConc = null;
function genConcreteCached() { return tConc || (tConc = genConcrete({ tile: 2.0 })); }

// ---------------------------------------------------------------- střechy: rozptyl ve stínu
// Plocha střechy odvrácená od slunce (nebo ve vrženém stínu) dostává z oblohy asi 1/5 světla osvětlené
// plochy. Fyzikálně to sedí, ale tónování Neutral (js/main.js) tmavé hodnoty pod 0,08 zhušťuje: tmavá
// krytina ve stínu (eternit, lineárně ~0,03) pak vyjde skoro černá (~0,006). Zesílit rozptýlené světlo
// celé scény nejde, vržené stíny by zesvětlaly proti fotkám místa a fasády na slunci by přesvětlily.
// Střechy proto tam, kam nesvítí slunce, dostanou doplňkový rozptyl: plný u tmavých krytin, u světlých
// (max. složka albeda nad 0,3) žádný, ty tónování nepotemní. Osvětlené plochy se nemění.
const ROOF_SHADE_FILL = 0.62;   // doplňkový rozptyl × albedo (pro srovnání: osvětlená vodorovná plocha ≈ 1,1 × albedo)
const ROOF_SUN_MARK = '#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )';
// za smyčkou slunce: kolik přímého slunce plocha dostává (0 = stín nebo odvrácená, 1 = kolmo na slunce)
const ROOF_SUN_CAPTURE = `
float roofSunVis = 0.0;
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  roofSunVis = saturate( dot( geometryNormal, directLight.direction ) )
    * max( directLight.color.r, max( directLight.color.g, directLight.color.b ) )
    / max( max( directionalLights[ 0 ].color.r, max( directionalLights[ 0 ].color.g, directionalLights[ 0 ].color.b ) ), 1e-6 );
#endif
`;
const ROOF_FILL_GLSL = `
{
  float roofMax = max( material.diffuseColor.r, max( material.diffuseColor.g, material.diffuseColor.b ) );
  float roofDark = clamp( ( 0.3 - roofMax ) / 0.2, 0.0, 1.0 );
  reflectedLight.indirectDiffuse += material.diffuseColor * ( ${ROOF_SHADE_FILL.toFixed(3)} * roofDark * ( 1.0 - smoothstep( 0.0, 0.5, roofSunVis ) ) );
}
#include <aomap_fragment>`;
// Omítky (plaster, plaster-rustic, i sloučené „plaster…·batch“): slabší doplňkový rozptyl ve stínu pro všechny
// odstíny, aby fasáda odvrácená od slunce nebo ve vrženém stínu nebyla po tónování špinavě tmavá. Osvětlená fasáda
// se nemění (na slunci zůstává ≈ #d8af78), doplněk mizí plynule s přímým sluncem.
const PLASTER_SHADE_FILL = 0.16;
const PLASTER_FILL_GLSL = `
{
  reflectedLight.indirectDiffuse += material.diffuseColor * ( ${PLASTER_SHADE_FILL.toFixed(3)} * ( 1.0 - smoothstep( 0.0, 0.5, roofSunVis ) ) );
}
#include <aomap_fragment>`;
let roofFillWarned = false;
function shadeFillCompile(fill) {
  return (sh) => {
    const lights = THREE.ShaderChunk.lights_fragment_begin;
    if (!lights.includes(ROOF_SUN_MARK) || !sh.fragmentShader.includes('#include <aomap_fragment>')) {
      if (!roofFillWarned) { roofFillWarned = true; console.warn('Rozptyl ve stínu pro střechy a omítky: neznámá verze shaderu three.js, vynechávám.'); }
      return;
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_fragment_begin>', lights.replace(ROOF_SUN_MARK, ROOF_SUN_CAPTURE + ROOF_SUN_MARK))
      .replace('#include <aomap_fragment>', fill);
  };
}
const roofShadeCompile = shadeFillCompile(ROOF_FILL_GLSL);
const plasterShadeCompile = shadeFillCompile(PLASTER_FILL_GLSL);

// Volá loader po sestavení vrstev. Až po sloučení geometrie (js/builders/batch.js), protože materiál
// s vlastním onBeforeCompile se slučovat nedá a sloučené kopie si onBeforeCompile nepřenesou.
// Najde materiály střech (název roof-…, i sloučené „roof-…·batch“) a doplní jim rozptyl ve stínu;
// stejně (slabší doplněk) i omítky (plaster…).
export function applyRoofShadeFill(root) {
  let n = 0;
  root.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial) || m.userData.roofShadeFill) continue;
      const nm = m.name || '';
      const roofM = /^roof-/.test(nm), plasterM = /^plaster/.test(nm);
      if (!roofM && !plasterM) continue;
      m.userData.roofShadeFill = true;
      m.onBeforeCompile = roofM ? roofShadeCompile : plasterShadeCompile;
      m.customProgramCacheKey = roofM ? () => 'roof-shade-fill' : () => 'plaster-shade-fill';
      m.needsUpdate = true;
      n++;
    }
  });
  return n;
}

// přímý přístup k texturám pro jiné moduly
export const textures = { trunkTex, galvTex, woodTex, plasterTex, plasterRusticTex, stoneRubbleTex, roofTex, curbTex, getMacroNoise };

// canvas pomocník (značky, listy, popisky)
export function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
export function canvasTex(canvas, { srgb = true, repeat = false, aniso = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso ? maxAniso : 1;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export function maxAnisotropy() { return maxAniso; }

// normálová mapa z canvasu výšek (šedá = výška)
export function normalFromCanvas(canvas, strength = 2) {
  const w = canvas.width, h = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  const H = (x, y) => src[((((y + h) % h) * w + ((x + w) % w)) * 4)] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    const i = ((h - 1 - y) * w + x) * 4; // DataTexture: řádek 0 = dole
    out[i] = to8(-dx * inv * 0.5 + 0.5); out[i + 1] = to8(dy * inv * 0.5 + 0.5); out[i + 2] = to8(inv * 0.5 + 0.5); out[i + 3] = 255;
  }
  return dataTex(out, w, h, false);
}
