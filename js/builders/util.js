// Sdílené geometrické pomůcky pro stavitele prvků.
// Lokální souřadnice dat: [x, y] (x východ, y sever), three.js: X = x, Y = výška, Z = -y.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DEG = Math.PI / 180;
export const state = { ctx: null };
export function H(x, y) {
  const g = state.ctx && state.ctx.getH;
  const v = g ? g(x, y) : 0;
  return Number.isFinite(v) ? v : 0;
}
// výška bodu: třetí složka = absolutní Y, jinak terén
export function baseY(p) { return (p.length > 2 && Number.isFinite(p[2])) ? p[2] : H(p[0], p[1]); }

// Náběh (ramp: {from, to, offset_from, offset_to}): offset nad terénem se lineárně mění podle průmětu bodu
// na úsečku from → to (před from platí offset_from, za to offset_to). Vrací funkci (x, y) -> offset,
// nebo null, když náběh chybí nebo je neplatný (pak platí konstantní offset prvku).
export function rampOffsetFn(ramp, fallback = 0) {
  if (!ramp || !Array.isArray(ramp.from) || !Array.isArray(ramp.to)) return null;
  const ax = +ramp.from[0], ay = +ramp.from[1], bx = +ramp.to[0], by = +ramp.to[1];
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  if (![ax, ay, bx, by].every(Number.isFinite) || L2 < 1e-6) return null;
  const o0 = Number.isFinite(ramp.offset_from) ? ramp.offset_from : fallback;
  const o1 = Number.isFinite(ramp.offset_to) ? ramp.offset_to : fallback;
  return (x, y) => {
    const t = ((x - ax) * dx + (y - ay) * dy) / L2;
    return o0 + (o1 - o0) * (t < 0 ? 0 : t > 1 ? 1 : t);
  };
}

export function headingToRotY(deg) { return -(deg || 0) * DEG; }
export function v3(x, y, Y) { return new THREE.Vector3(x, Y, -y); }

// matice: posun, rotace kolem Y (rad), další rotace X/Z, měřítko
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// ------------------------------------------------------------ skládání dílů podle materiálu
export class Parts {
  constructor() { this.map = new Map(); }
  add(key, geom, mat4) {
    let g = geom.index ? geom.toNonIndexed() : geom.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    if (mat4) g.applyMatrix4(mat4);
    if (!this.map.has(key)) this.map.set(key, []);
    this.map.get(key).push(g);
    return this;
  }
  geometry(key) {
    const arr = this.map.get(key);
    if (!arr || !arr.length) return null;
    const g = arr.length === 1 ? arr[0] : mergeGeometries(arr, false);
    return g;
  }
  // resolve(key) -> materiál; vrací Group
  build(resolve, { cast = true, receive = true } = {}) {
    const grp = new THREE.Group();
    for (const [key, arr] of this.map) {
      if (!arr.length) continue;
      const g = arr.length === 1 ? arr[0] : mergeGeometries(arr, false);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, resolve(key));
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      mesh.name = key;
      grp.add(mesh);
    }
    return grp;
  }
}

// primitiva (sdílené, nemodifikovat)
const prim = new Map();
export function box(w, h, d) {
  const k = 'b' + w + ',' + h + ',' + d;
  if (!prim.has(k)) { const g = new THREE.BoxGeometry(w, h, d); boxUV(g, w, h, d); prim.set(k, g); }
  return prim.get(k);
}
// UV boxu v metrech (kvůli texturám dřeva/betonu)
function boxUV(g, w, h, d) {
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const su = nx > 0.5 ? d : w, sv = ny > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
}
export function cyl(rt, rb, h, seg = 12, open = false) {
  const k = 'c' + rt + ',' + rb + ',' + h + ',' + seg + open;
  if (!prim.has(k)) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
    const uv = g.attributes.uv; const circ = Math.PI * (rt + rb);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * h);
    prim.set(k, g);
  }
  return prim.get(k);
}
export function sphere(r, ws = 12, hs = 8) {
  const k = 's' + r + ',' + ws + ',' + hs;
  if (!prim.has(k)) prim.set(k, new THREE.SphereGeometry(r, ws, hs));
  return prim.get(k);
}
export function capsule(r, len, cs = 4, rs = 10) {
  const k = 'k' + r + ',' + len + ',' + cs + ',' + rs;
  if (!prim.has(k)) prim.set(k, new THREE.CapsuleGeometry(r, len, cs, rs));
  return prim.get(k);
}
export function torus(R, r, rs = 8, ts = 24, arc = Math.PI * 2) {
  const k = 't' + R + ',' + r + ',' + rs + ',' + ts + ',' + arc;
  if (!prim.has(k)) prim.set(k, new THREE.TorusGeometry(R, r, rs, ts, arc));
  return prim.get(k);
}
// válec mezi dvěma body (THREE.Vector3)
const _up = new THREE.Vector3(0, 1, 0);
export function cylBetween(a, b, r, seg = 8, r2) {
  const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
  const g = cyl(r2 ?? r, r, L, seg, true);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, d.clone().normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  return [g, m];
}
// kvádr mezi dvěma body (profil w×h, osa d)
export function boxBetween(a, b, w, h, roll = 0) {
  const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
  const g = box(w, L, h);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, d.clone().normalize());
  if (roll) q.multiply(new THREE.Quaternion().setFromAxisAngle(_up, roll));
  const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  return [g, m];
}

// ------------------------------------------------------------ polygony
export function cleanRing(r) {
  const out = [];
  for (const p of r || []) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4) out.push(p);
  }
  if (out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4) out.pop(); }
  return out;
}
export function ringArea(r) {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
export function pointInRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if (((a[1] > y) !== (b[1] > y)) && (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])) c = !c;
  }
  return c;
}
export function pointInPoly(x, y, outer, holes = []) {
  if (!pointInRing(x, y, outer)) return false;
  for (const h of holes) if (pointInRing(x, y, h)) return false;
  return true;
}
export function centroid(r) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length]; const k = p[0] * q[1] - q[0] * p[1];
    a += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k;
  }
  if (Math.abs(a) < 1e-9) { let sx = 0, sy = 0; for (const p of r) { sx += p[0]; sy += p[1]; } return [sx / r.length, sy / r.length]; }
  return [cx / (3 * a), cy / (3 * a)];
}
export function longestEdgeAngle(r) {
  let best = 0, ang = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L > best) { best = L; ang = Math.atan2(q[1] - p[1], q[0] - p[0]); }
  }
  return ang;
}

// Sutherland–Hodgman vůči ose (axis 0 = x, 1 = y), keep: 1 = >= val, -1 = <= val
function clipAxis(poly, axis, val, keep) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const da = (a[axis] - val) * keep, db = (b[axis] - val) * keep;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      p[axis] = val;
      out.push(p);
    }
  }
  return out;
}

// Triangulace polygonu (s dírami) rozdělená na mřížku cell × cell (zarovnanou ve světě).
// Vrací { pos: [[x,y,z]...], idx: [...] } – z je interpolovaná třetí složka (NaN, když chybí).
export function gridTriangulate(outer, holes = [], cell = 0.5) {
  outer = cleanRing(outer); holes = holes.map(cleanRing).filter(h => h.length >= 3);
  if (outer.length < 3) return { pos: [], idx: [] };
  const contour = outer.map(p => new THREE.Vector2(p[0], p[1]));
  const hv = holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1])));
  const all = outer.concat(...holes);
  const tris = THREE.ShapeUtils.triangulateShape(contour, hv);
  const pos = [], idx = [], keyMap = new Map();
  const vid = (p) => {
    const k = Math.round(p[0] * 2e3) + '_' + Math.round(p[1] * 2e3);
    let i = keyMap.get(k);
    if (i === undefined) { i = pos.length; pos.push(p); keyMap.set(k, i); }
    return i;
  };
  for (const t of tris) {
    let A = all[t[0]], B = all[t[1]], C = all[t[2]];
    const z = (p) => (p.length > 2 && Number.isFinite(p[2])) ? p[2] : NaN;
    let tri = [[A[0], A[1], z(A)], [B[0], B[1], z(B)], [C[0], C[1], z(C)]];
    const area = (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[2][0] - tri[0][0]) * (tri[1][1] - tri[0][1]);
    if (Math.abs(area) < 1e-9) continue;
    if (area < 0) tri = [tri[0], tri[2], tri[1]];
    let ymin = Infinity, ymax = -Infinity;
    for (const p of tri) { ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1]); }
    const j0 = Math.floor(ymin / cell), j1 = Math.floor((ymax - 1e-9) / cell);
    for (let j = j0; j <= j1; j++) {
      let band = clipAxis(tri, 1, j * cell, 1); if (band.length < 3) continue;
      band = clipAxis(band, 1, (j + 1) * cell, -1); if (band.length < 3) continue;
      let xmin = Infinity, xmax = -Infinity;
      for (const p of band) { xmin = Math.min(xmin, p[0]); xmax = Math.max(xmax, p[0]); }
      const i0 = Math.floor(xmin / cell), i1 = Math.floor((xmax - 1e-9) / cell);
      for (let i = i0; i <= i1; i++) {
        let c = clipAxis(band, 0, i * cell, 1); if (c.length < 3) continue;
        c = clipAxis(c, 0, (i + 1) * cell, -1); if (c.length < 3) continue;
        const ids = c.map(vid);
        // odstranit opakování
        const u = []; for (const k of ids) if (u[u.length - 1] !== k) u.push(k);
        if (u.length > 1 && u[0] === u[u.length - 1]) u.pop();
        for (let k = 1; k + 1 < u.length; k++) {
          const a = pos[u[0]], b = pos[u[k]], d = pos[u[k + 1]];
          const ar = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
          if (ar > 1e-10) idx.push(u[0], u[k], u[k + 1]);
        }
      }
    }
  }
  return { pos, idx };
}

// body na hraně rozdělené průsečíky s mřížkou (pro boky desky bez spár)
export function subdivideEdge(a, b, cell) {
  const ts = [0, 1];
  for (const ax of [0, 1]) {
    const lo = Math.min(a[ax], b[ax]), hi = Math.max(a[ax], b[ax]);
    if (hi - lo < 1e-9) continue;
    for (let k = Math.ceil(lo / cell); k * cell <= hi; k++) {
      const t = (k * cell - a[ax]) / (b[ax] - a[ax]);
      if (t > 1e-6 && t < 1 - 1e-6) ts.push(t);
    }
  }
  ts.sort((p, q) => p - q);
  const za = (a.length > 2 && Number.isFinite(a[2])) ? a[2] : NaN, zb = (b.length > 2 && Number.isFinite(b[2])) ? b[2] : NaN;
  return ts.map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, za + (zb - za) * t]);
}

// Vytvoří geometrii povrchu sledujícího terén. yFn(x, y, z) -> Y; uvFn(x, y) -> [u, v]
export function drapedGeometry(outer, holes, { cell = 0.5, yFn, uvFn }) {
  const { pos, idx } = gridTriangulate(outer, holes, cell);
  const P = new Float32Array(pos.length * 3), U = new Float32Array(pos.length * 2);
  for (let i = 0; i < pos.length; i++) {
    const p = pos[i];
    P[i * 3] = p[0]; P[i * 3 + 1] = yFn(p[0], p[1], p[2]); P[i * 3 + 2] = -p[1];
    const uv = uvFn ? uvFn(p[0], p[1]) : [p[0], p[1]];
    U[i * 2] = uv[0]; U[i * 2 + 1] = uv[1];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setIndex(pos.length > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

// Boky desky: rings = [{ring, isHole}], topFn(x,y,z)->Y, botFn(x,y)->Y
export function skirtGeometry(rings, { cell = 0.5, topFn, botFn }) {
  const P = [], N = [], U = [], I = [];
  for (const { ring, isHole } of rings) {
    const r = cleanRing(ring); if (r.length < 3) continue;
    const ccw = ringArea(r) > 0;
    const outwardRight = (ccw && !isHole) || (!ccw && isHole);
    let dist = 0;
    for (let e = 0; e < r.length; e++) {
      const a = r[e], b = r[(e + 1) % r.length];
      const pts = subdivideEdge(a, b, cell);
      const dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1;
      let nx = dy / L, ny = -dx / L; if (!outwardRight) { nx = -nx; ny = -ny; }
      for (let k = 0; k + 1 < pts.length; k++) {
        const p = pts[k], q = pts[k + 1];
        const seg = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const pt = topFn(p[0], p[1], p[2]), qt = topFn(q[0], q[1], q[2]);
        const pb = botFn(p[0], p[1], pt), qb = botFn(q[0], q[1], qt);
        const base = P.length / 3;
        P.push(p[0], pt, -p[1], q[0], qt, -q[1], q[0], qb, -q[1], p[0], pb, -p[1]);
        for (let m = 0; m < 4; m++) N.push(nx, 0, -ny);
        U.push(dist, 0, dist + seg, 0, dist + seg, -(qt - qb), dist, -(pt - pb));
        dist += seg;
        // orientace: (q-p) × dolů = (az, 0, -ax); má mířit ven = (nx, 0, -ny)
        const ax = q[0] - p[0], az = -(q[1] - p[1]);
        const s = az * nx + (-ax) * (-ny);
        if (s > 0) I.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else I.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}

// ------------------------------------------------------------ lomené čáry
export function polyLength(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
// rovnoměrné body po délce lomené čáry (včetně vrcholů, max rozestup step)
export function resample(pts, step, keepVertices = true) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / step - 1e-6));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, lerpZ(a, b, k / n), i]);
  }
  const l = pts[pts.length - 1]; out.push([l[0], l[1], (l.length > 2 ? l[2] : NaN), pts.length - 2]);
  return out;
}
function lerpZ(a, b, t) { const za = a.length > 2 ? a[2] : NaN, zb = b.length > 2 ? b[2] : NaN; return za + (zb - za) * t; }
// body se stejným rozestupem (pro sloupky) – vrací [{x,y,t,dir:[dx,dy]}]
export function pointsAlong(pts, spacing) {
  const L = polyLength(pts);
  const n = Math.max(1, Math.round(L / spacing));
  const res = [];
  for (let k = 0; k <= n; k++) res.push(pointAt(pts, L * k / n));
  return res;
}
export function pointAt(pts, s) {
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + L >= s - 1e-9 || i === pts.length - 2) {
      const t = L > 0 ? Math.min(1, Math.max(0, (s - acc) / L)) : 0;
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: lerpZ(a, b, t), dir: [(b[0] - a[0]) / (L || 1), (b[1] - a[1]) / (L || 1)], seg: i, s };
    }
    acc += L;
  }
  const p = pts[0]; return { x: p[0], y: p[1], z: NaN, dir: [1, 0], seg: 0, s: 0 };
}
// odsazení lomené čáry o d (kladné = vlevo) s pokosem
export function offsetLine(pts, d) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let n1 = null, n2 = null;
    if (i > 0) { const dx = p[0] - a[0], dy = p[1] - a[1], L = Math.hypot(dx, dy) || 1; n1 = [-dy / L, dx / L]; }
    if (i < pts.length - 1) { const dx = b[0] - p[0], dy = b[1] - p[1], L = Math.hypot(dx, dy) || 1; n2 = [-dy / L, dx / L]; }
    let n = n1 && n2 ? [n1[0] + n2[0], n1[1] + n2[1]] : (n1 || n2);
    const nl = Math.hypot(n[0], n[1]) || 1; n = [n[0] / nl, n[1] / nl];
    let k = 1;
    if (n1 && n2) { const c = n[0] * n1[0] + n[1] * n1[1]; k = 1 / Math.max(0.3, c); }
    out.push([p[0] + n[0] * d * k, p[1] + n[1] * d * k, p.length > 2 ? p[2] : NaN]);
  }
  return out;
}

// Extruze profilu podél lomené čáry. profile: [[s, h], ...] (s = boční posun vlevo, h = výška nad základnou)
// baseFn(x, y, z) -> Y základny. Vrací BufferGeometry s UV: u = délka, v = obvod profilu.
export function extrudeAlong(pts, profile, baseFn, { closed = false, step = 0.5, capEnds = true } = {}) {
  const path = resample(pts, step);
  const P = [], U = [], I = [];
  const np = profile.length;
  // obvodová délka profilu
  const pv = [0]; for (let k = 1; k < np; k++) pv.push(pv[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  let dist = 0;
  const offs = profile.map(pr => offsetLine(path, pr[0]));
  for (let i = 0; i < path.length; i++) {
    if (i > 0) dist += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    const by = baseFn(path[i][0], path[i][1], path[i][2], dist);
    for (let k = 0; k < np; k++) {
      const o = offs[k][i];
      P.push(o[0], by + profile[k][1], -o[1]);
      U.push(dist, pv[k]);
    }
  }
  for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k + 1 < np; k++) {
    const a = i * np + k, b = (i + 1) * np + k, c = (i + 1) * np + k + 1, d = i * np + k + 1;
    I.push(a, b, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  let geo = g.toNonIndexed(); // ostré hrany profilu
  geo.computeVertexNormals();
  if (capEnds) {
    const caps = [];
    const total = polyLength(path);
    for (const [i, flip] of [[0, true], [path.length - 1, false]]) {
      const by = baseFn(path[i][0], path[i][1], path[i][2], i === 0 ? 0 : total);
      const ring = profile.map((pr, k) => { const o = offs[k][i]; return new THREE.Vector3(o[0], by + pr[1], -o[1]); });
      const cP = [], cI = [];
      for (const v of ring) cP.push(v.x, v.y, v.z);
      for (let k = 1; k + 1 < ring.length; k++) flip ? cI.push(0, k + 1, k) : cI.push(0, k, k + 1);
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cP, 3));
      cg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(ring.length * 2), 2)); cg.setIndex(cI);
      const ng = cg.toNonIndexed(); ng.computeVertexNormals(); caps.push(ng);
    }
    geo = mergeGeometries([geo, ...caps], false);
  }
  return geo;
}

export function seeded(seed) {
  let a = (typeof seed === 'number' ? seed : hashS(String(seed))) >>> 0;
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) >>> 0; a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35) >>> 0; a = (a ^ (a >>> 16)) >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashS(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export { mergeGeometries };

export function setShadows(obj, cast, receive) {
  obj.traverse(o => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
  return obj;
}
