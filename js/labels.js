import * as THREE from 'three';

// ---------- popisky ----------
// Promítá CSS2DObject ze scény do HTML vrstvy. Popisky dál než userData.maxDist (výchozí 450 m) se skrývají.
// Zákryt: paprsek od kamery k popisku proti zjednodušeným hmotám budov (nejvýš ~4× za sekundu);
// zakrytý popisek varianty se ztlumí, ostatní zakryté se skryjí. V ptačích pohledech se omezí počet
// popisků současného stavu, přednost mají popisky aktivní varianty.
const KEY_SITE = /ZŠ Krásný Les|Sportovní hřiště|Dětské hřiště|Frýdlant|Řasnice/;
// parcely, kterých se návrhy týkají (tabulka „Dotčené pozemky“): jejich čísla neustupují ostatním
const KEY_PARCELS = new Set(['st. 285', '235/2', '235/3', '2180/1', '237/2', '2189/5', '2479']);
// popisky variant, o kterých se mezi návrhy rozhoduje (K+R, zásobování, vjezd): mají přednost před
// ostatními popisky varianty, aby je na telefonu nevytlačily drobnosti; vedlejší (vánoční strom, přesazená zeleň) ustoupí
const KEY_VARIANT = /lípa|K\+R|zásobování|vjezd|výjezd/i;
const MINOR_VARIANT = /vánoční|přesazen|rododendron/i;
const PARK_PRIO = -0.5;          // popisek parkoviště varianty (má přednost před ostatními)
const OCC_INTERVAL = 240;        // ms mezi přepočty zákrytu při pohybu kamery
const BIRD_H = 24;               // kamera výš než 24 m nad terénem = ptačí pohled

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}
function distToRing(x, y, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0], ay = ring[j][1], bx = ring[i][0], by = ring[i][1];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / ((dx * dx + dy * dy) || 1e-12)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

// Hmota budovy pro zákryt: stěny do výšky okapu, střecha jako komolý jehlan do výšky hřebene.
function occluderMesh(f, getH, mat) {
  let ring = f.footprint.map((p) => [p[0], p[1]]);
  if (ring.length > 3) {
    const a = ring[0], b = ring[ring.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) ring = ring.slice(0, -1);
  }
  if (ring.length < 3) return null;
  let cx = 0, cy = 0;
  for (const p of ring) { cx += p[0]; cy += p[1]; }
  cx /= ring.length; cy /= ring.length;
  let g0 = Number.isFinite(f.ground) ? f.ground : Infinity;
  if (!Number.isFinite(f.ground)) for (const p of [...ring, [cx, cy]]) g0 = Math.min(g0, getH(p[0], p[1]));
  if (!Number.isFinite(g0)) return null;
  const eave = Number.isFinite(f.eave) ? f.eave : 3;
  const ridge = Math.max(Number.isFinite(f.ridge) ? f.ridge : eave, eave);
  const k = ridge > eave + 0.3 ? 0.3 : 1;
  const n = ring.length;
  const pos = [];
  const V = (x, y, z) => pos.push(x, z, -y);
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const ia = [cx + (a[0] - cx) * k, cy + (a[1] - cy) * k], ib = [cx + (b[0] - cx) * k, cy + (b[1] - cy) * k];
    const z0 = g0 - 0.4, z1 = g0 + eave, z2 = g0 + ridge;
    // stěna
    V(a[0], a[1], z0); V(b[0], b[1], z0); V(b[0], b[1], z1);
    V(a[0], a[1], z0); V(b[0], b[1], z1); V(a[0], a[1], z1);
    // střecha
    V(a[0], a[1], z1); V(b[0], b[1], z1); V(ib[0], ib[1], z2);
    V(a[0], a[1], z1); V(ib[0], ib[1], z2); V(ia[0], ia[1], z2);
    // vrchol
    V(cx, cy, z2); V(ia[0], ia[1], z2); V(ib[0], ib[1], z2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  const m = new THREE.Mesh(g, mat);
  m.matrixAutoUpdate = false;
  m.updateMatrixWorld(true);
  return { mesh: m, ring, id: f.id, top: g0 + ridge };
}

export class LabelLayer {
  constructor(container) {
    this.el = container;
    this.items = [];
    this.w = 1; this.h = 1;
    this._v = new THREE.Vector3();
    this._c = new THREE.Vector3();
    this.occ = [];
    this.occFilter = null;
    this.ray = new THREE.Raycaster();
    this._hits = [];
    this._dir = new THREE.Vector3();
    this._occT = -1e9;
    this._occPos = new THREE.Vector3(1e9, 1e9, 1e9);
    this._occQuat = new THREE.Quaternion();
    this._q = new THREE.Quaternion();
    this.stats = { occluded: 0, shown: 0, checks: 0 };
  }
  setSize(w, h) { this.w = w; this.h = h; }
  setOccluders(features, getH, filter) {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.occ = [];
    for (const f of features || []) {
      if (!f || !Array.isArray(f.footprint) || f.footprint.length < 3) continue;
      const o = occluderMesh(f, getH, mat);
      if (o) this.occ.push(o);
    }
    this.occFilter = filter || null;
    for (const o of this.items) { delete o.userData._occ; delete o.userData._occIgnore; }
    this._occT = -1e9;
  }
  refresh(scene) {
    const items = [];
    scene.traverse((o) => { if (o.isCSS2DObject) items.push(o); });
    for (const o of this.items) if (!items.includes(o)) o.element.style.display = 'none';
    this.items = items;
    for (const o of items) {
      if (!o.element.className) o.element.className = 'lbl';
      if (o.element.parentNode !== this.el) this.el.appendChild(o.element);
      const pv = this._variantOf(o);
      if (pv) o.element.classList.add('lv', 'lv-' + pv);
    }
    this._occT = -1e9;
  }
  // varianta, do které popisek patří (podle skupiny variant-A / variant-B / variant-C), jinak null
  _variantOf(o) {
    if (o.userData._var !== undefined) return o.userData._var;
    let v = null;
    for (let q = o.parent; q; q = q.parent) if (q.name && q.name.startsWith('variant-')) { v = q.name.slice(8); break; }
    o.userData._var = v;
    return v;
  }
  // −0,5 = parkoviště varianty, −0,3 = klíčové prvky varianty (KEY_VARIANT), 0 = ostatní popisky varianty,
  // 0,3 = vedlejší popisky varianty (MINOR_VARIANT), 0,8 = související stavba varianty (mimo rozsah,
  // nesmí vytlačit hlavní prvky návrhu), 1 = hlavní popisek současného stavu, 1,5 = ostatní,
  // 1,6 = čísla dotčených parcel, 2 = ostatní čísla parcel
  _prio(o) {
    if (o.userData._prio !== undefined) return o.userData._prio;
    let p = 1.5;
    if (/\bparcel\b/.test(o.element.className)) p = KEY_PARCELS.has((o.element.textContent || '').trim()) ? 1.6 : 2;
    else if (this._variantOf(o)) {
      const t = o.element.textContent || '';
      if (this._related(o)) p = 0.8;
      else p = /^Parkoviště/.test(t) ? PARK_PRIO : KEY_VARIANT.test(t) ? -0.3 : MINOR_VARIANT.test(t) ? 0.3 : 0;
    } else if (KEY_SITE.test(o.element.textContent || '')) p = 1;
    o.userData._prio = p;
    return p;
  }
  // popisek patří prvku se status: "related" (související stavba)
  _related(o) {
    for (let q = o; q; q = q.parent) {
      if (q.userData && q.userData.status === 'related') return true;
      if (q.name && q.name.startsWith('variant-')) break;
    }
    return false;
  }
  // je popisek (světový bod wp) z kamery cam zakrytý budovou?
  _occluded(o, wp, cam) {
    if (!this.occ.length) return false;
    const d = wp.distanceTo(cam);
    if (d < 2) return false;
    let ign = o.userData._occIgnore;
    if (!ign) {
      // budova, ke které popisek patří (bod uvnitř půdorysu nebo do 1,5 m od něj), ho nezakrývá
      ign = new Set();
      const x = wp.x, y = -wp.z;
      this.occ.forEach((oc, i) => {
        const bb = oc.mesh.geometry.boundingBox;
        if (x < bb.min.x - 2 || x > bb.max.x + 2 || -y < bb.min.z - 2 || -y > bb.max.z + 2) return;
        if (inRing(x, y, oc.ring) || distToRing(x, y, oc.ring) < 1.5) ign.add(i);
      });
      o.userData._occIgnore = ign;
    }
    this._dir.subVectors(wp, cam).divideScalar(d);
    this.ray.set(cam, this._dir);
    this.ray.near = 0.3;
    this.ray.far = d - 0.6;
    const cx = cam.x, cy = -cam.z;
    for (let i = 0; i < this.occ.length; i++) {
      if (ign.has(i)) continue;
      const oc = this.occ[i];
      if (this.occFilter && !this.occFilter(oc.id)) continue;
      if (!this.ray.ray.intersectsSphere(oc.mesh.geometry.boundingSphere)) continue;
      // kamera uvnitř budovy (chodec u zdi apod.): tuto budovu vynechat
      if (cam.y < oc.top && inRing(cx, cy, oc.ring)) continue;
      this._hits.length = 0;
      oc.mesh.raycast(this.ray, this._hits);
      for (const hit of this._hits) if (hit.distance > this.ray.near && hit.distance < this.ray.far) return true;
    }
    return false;
  }
  update(scene, camera, opts = {}) {
    const { w, h } = this;
    camera.getWorldPosition(this._c);
    camera.getWorldQuaternion(this._q);
    const now = performance.now();
    const moved = this._c.distanceTo(this._occPos) > 0.03 || Math.abs(this._q.dot(this._occQuat)) < 0.99999;
    const jumped = this._c.distanceTo(this._occPos) > 4;
    const doOcc = this.occ.length && (jumped || (moved && now - this._occT > OCC_INTERVAL));
    if (doOcc) { this._occT = now; this._occPos.copy(this._c); this._occQuat.copy(this._q); }
    const bird = (opts.height || 0) > BIRD_H;
    const variant = opts.variant || '0';
    const cand = [];
    let checks = 0;
    for (const o of this.items) {
      const el = o.element;
      let show;
      o.getWorldPosition(this._v);
      const wp = this._v.clone();
      const dist = this._v.distanceTo(this._c);
      const maxD = (o.userData && o.userData.maxDist) || 450;
      this._v.project(camera);
      const inFront = this._v.z > -1 && this._v.z < 1;
      const x = (this._v.x * 0.5 + 0.5) * w, y = (-this._v.y * 0.5 + 0.5) * h;
      if (!inFront || dist > maxD || x < -200 || x > w + 200 || y < -100 || y > h + 100) show = false;
      else {
        show = true;
        let p = o;
        while (p) { if (!p.visible) { show = false; break; } p = p.parent; }
      }
      if (!show) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      if (this.occ.length && (doOcc || o.userData._occ === undefined)) {
        o.userData._occ = this._occluded(o, wp, this._c);
        checks++;
      }
      const prio = this._prio(o);
      // V dálkovém pohledu na telefonu ponecháme místo i samotnému modelu.
      if (bird && Math.min(w, h) <= 500 && o.userData.labelLayer === 'detail') {
        el.style.display = 'none';
        continue;
      }
      // popisek současného stavu těsně u kamery (např. hřiště, na kterém kamera stojí) by se promítl na cizí objekt
      if (prio > 0.5 && dist < 7) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      const occ = !!o.userData._occ;
      // zakryté popisky současného stavu a parcel se skryjí, zakryté popisky variant se ztlumí
      if (occ && prio > 0.5) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      cand.push({ o, el, x, y, dist, maxD, wp, prio: prio + (occ ? 3 : 0), occ });
    }
    // Popisky se nesmí překrývat: přednost mají popisky varianty, pak bližší. Stejný text
    // v blízkosti (prvek s popiskem + samostatný popisek) se ukáže jen jednou.
    cand.sort((a, b) => (a.prio - b.prio) || (a.dist - b.dist));
    const placed = [];
    const shownText = [];
    // ptačí pohled: méně popisků současného stavu (při zobrazené variantě jen hlavní)
    const caps = bird ? { 1: 5, 1.5: variant === '0' ? 5 : 0 } : null;
    const used = { 1: 0, 1.5: 0 };
    const pad = bird ? 7 : 3;
    let z = 1000, nOcc = 0, nShown = 0;
    for (const c of cand) {
      const { o, el, x, y, dist, maxD } = c;
      const basePrio = c.prio - (c.occ ? 3 : 0);
      if (caps && caps[basePrio] !== undefined && used[basePrio] >= caps[basePrio]) { el.style.display = 'none'; continue; }
      const text = el.textContent;
      if (shownText.some((t) => t.text === text && t.wp.distanceTo(c.wp) < 40)) { el.style.display = 'none'; continue; }
      if (el.style.display === 'none') el.style.display = '';
      if (!o.userData._lw) { o.userData._lw = el.offsetWidth || 80; o.userData._lh = el.offsetHeight || 20; }
      const ew = o.userData._lw, eh = o.userData._lh;
      const cx = o.center ? o.center.x : 0.5, cy = o.center ? o.center.y : 0.5;
      const r = { l: x - cx * ew - pad, t: y - cy * eh - pad / 2, r: x - cx * ew + ew + pad, b: y - cy * eh + eh + pad / 2 };
      let dx = 0, dy = 0;
      // useknutý okrajem obrazovky: nečitelný. Popisky varianty (hlavní obsah) se při kotvě na obrazovce
      // přisunou dovnitř, ostatní se skryjí.
      const out = r.l + dx < 0 || r.t < 0 || r.r + dx > w || r.b > h;
      if (out) {
        if (basePrio > 0.5 || x < 0 || x > w || y < 0 || y > h || r.r - r.l > w || r.b - r.t > h) { el.style.display = 'none'; continue; }
        if (r.l + dx < 0) dx = -r.l; else if (r.r + dx > w) dx = w - r.r;
        if (r.t < 0) dy = -r.t; else if (r.b > h) dy = h - r.b;
      }
      r.l += dx; r.r += dx; r.t += dy; r.b += dy;
      // pod panelem (desktop vlevo, mobil dole) by popisek nebyl vidět; překryv s už umístěným popiskem:
      // popisek zkusí o řádek výš nebo níž (kromě čísel ostatních parcel, těch je moc), jinak se skryje
      const bl = opts.block;
      const hit = (q) => q.l < r.r && r.l < q.r && q.t < r.b && r.t < q.b;
      const free = () => r.t >= 0 && r.b <= h && !(bl && hit(bl)) && !(opts.tools && hit(opts.tools)) && !placed.some(hit);
      let ok = free();
      if (!ok && basePrio < 2 && !c.occ) {
        const step = eh + pad;
        for (const s of [-step, step]) {
          r.t += s; r.b += s;
          if (free()) { dy += s; ok = true; break; }
          r.t -= s; r.b -= s;
        }
      }
      if (!ok) { el.style.display = 'none'; continue; }
      placed.push(r);
      shownText.push({ text, wp: c.wp });
      if (used[basePrio] !== undefined) used[basePrio]++;
      el.style.transform = `translate(${(-cx * 100).toFixed(0)}%, ${(-cy * 100).toFixed(0)}%) translate(${(x + dx).toFixed(1)}px, ${(y + dy).toFixed(1)}px)`;
      const fade = dist > maxD * 0.75 ? Math.max(0, (maxD - dist) / (maxD * 0.25)) : 1;
      el.style.opacity = c.occ ? String(0.42 * fade) : (fade < 1 ? String(fade) : '');
      el.classList.toggle('occ', c.occ);
      el.style.zIndex = String(c.occ ? z - 500 : z);
      z--;
      nShown++;
      if (c.occ) nOcc++;
    }
    this.stats = { occluded: nOcc, shown: nShown, checks, bird };
  }
}
