// Slučování statické geometrie vrstvy podle materiálu (méně volání kreslení, stíny zůstávají).
//
// buildLayer postaví každý prvek zvlášť a pak zavolá batchLayer(group): sítě všech prvků se podle
// materiálu, nastavení stínů a buňky prostoru (kvůli ořezu pohledem) sloučí do několika velkých sítí.
// Materiály, které se liší jen barvou, se spojí do jednoho materiálu s barvou ve vrcholech.
// Kořenový objekt každého prvku ve skupině zůstává (userData.id, kind, popisky, nesloučitelné části)
// a jeho `visible` dál funguje: skrytí nebo odebrání prvku z rodiče vypne jeho trojúhelníky
// ve sloučených sítích (degenerované indexy), takže loader umí prvek skrýt podle id.
import * as THREE from 'three';

const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap', 'bumpMap', 'envMap',
  'lightMap', 'displacementMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'specularIntensityMap', 'specularColorMap',
  'transmissionMap', 'thicknessMap', 'sheenColorMap', 'sheenRoughnessMap', 'iridescenceMap', 'anisotropyMap', 'matcap', 'gradientMap'];
const NUM_KEYS = ['roughness', 'metalness', 'opacity', 'transparent', 'alphaTest', 'side', 'shadowSide', 'depthWrite', 'depthTest', 'colorWrite',
  'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'envMapIntensity', 'aoMapIntensity', 'flatShading', 'vertexColors',
  'alphaToCoverage', 'clearcoat', 'clearcoatRoughness', 'reflectivity', 'ior', 'sheen', 'transmission', 'thickness', 'blending',
  'premultipliedAlpha', 'toneMapped', 'fog', 'wireframe', 'emissiveIntensity', 'specularIntensity', 'bumpScale', 'lightMapIntensity',
  'displacementScale', 'iridescence', 'anisotropy', 'dithering', 'forceSinglePass'];
const BASE_COMPILE = THREE.Material.prototype.onBeforeCompile;
const BASE_RENDER = THREE.Object3D.prototype.onBeforeRender;

// klíč materiálu bez barvy (null = materiál nejde slučovat s jinými barvami)
function baseKey(m) {
  if (!m.isMeshStandardMaterial && !m.isMeshLambertMaterial && !m.isMeshBasicMaterial && !m.isMeshPhongMaterial) return null;
  if (m.onBeforeCompile !== BASE_COMPILE || m.userData.noCollapse || m.userData.macro) return null;
  const k = [m.type];
  for (const t of TEX_KEYS) { const v = m[t]; k.push(v && v.isTexture ? v.uuid : ''); }
  for (const t of NUM_KEYS) { const v = m[t]; k.push(v === undefined ? '' : String(v)); }
  if (m.emissive) k.push(m.emissive.getHexString());
  if (m.isMeshLambertMaterial) k.push(m.combine);
  if (m.normalScale) k.push(m.normalScale.x + ',' + m.normalScale.y);
  if (m.specularColor) k.push(m.specularColor.getHexString());
  if (m.sheenColor) k.push(m.sheenColor.getHexString());
  if (m.attenuationColor) k.push(m.attenuationColor.getHexString());
  return k.join('|');
}

const collapsed = new Map(); // baseKey -> sdílený materiál s barvou ve vrcholech
function collapsedMaterial(key, proto) {
  let m = collapsed.get(key);
  if (!m) {
    m = proto.clone();
    m.color.setRGB(1, 1, 1);
    m.vertexColors = true;
    m.name = (proto.name || proto.type) + '·batch';
    m.userData = { batchShared: true };
    collapsed.set(key, m);
  }
  return m;
}

function eligibleFeature(F) {
  const u = F.userData || {};
  if (u.noBatch || u.overlay || u.instanced || u.layerGroup) return false;
  if (u.status === 'related') return false; // poloprůhledné související stavby nechat samostatně
  if (u.kind === 'trees' || u.kind === 'zone' || u.kind === 'label') return false;
  return true;
}
function eligibleMesh(o, F) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh) return false;
  if (o.onBeforeRender !== BASE_RENDER || o.userData.noBatch) return false;
  if (o.morphTargetInfluences && o.morphTargetInfluences.length) return false;
  if (!o.geometry || !o.geometry.attributes.position) return false;
  for (let p = o; p && p !== F; p = p.parent) {
    if (p.userData && (p.userData.overlay || p.userData.noBatch)) return false;
    if (p.visible === false) return false;
  }
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  for (const m of mats) if (!m || m.isShaderMaterial || m.isRawShaderMaterial || m.isPointsMaterial || m.isLineBasicMaterial) return false;
  return true;
}

// rozdělí síť s polem materiálů na kusy {geo (neindexovaná), mat}
function pieces(mesh) {
  const g = mesh.geometry;
  if (!Array.isArray(mesh.material)) return [{ geo: g, mat: mesh.material }];
  const ni = g.index ? g.toNonIndexed() : g;
  const out = [];
  const groups = g.groups.length ? g.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
  for (const gr of groups) {
    const mat = mesh.material[gr.materialIndex]; if (!mat) continue;
    const start = gr.start, end = Math.min(ni.attributes.position.count, gr.start + gr.count);
    if (end <= start) continue;
    const sub = new THREE.BufferGeometry();
    for (const name of Object.keys(ni.attributes)) {
      const a = ni.attributes[name];
      sub.setAttribute(name, new THREE.BufferAttribute(a.array.slice(start * a.itemSize, end * a.itemSize), a.itemSize, a.normalized));
    }
    out.push({ geo: sub, mat });
  }
  return out;
}

const _box = new THREE.Box3(), _c = new THREE.Vector3(), _n3 = new THREE.Matrix3(), _v = new THREE.Vector3();

export function batchLayer(group, { cell = 80 } = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  let nIn = 0;
  for (const F of [...group.children]) {
    if (!eligibleFeature(F)) continue;
    const meshes = [];
    F.traverse(o => { if (eligibleMesh(o, F)) meshes.push(o); });
    if (!meshes.length) continue;
    // buňka podle středu prvku (prvek zůstane celý v jedné buňce)
    _box.makeEmpty();
    for (const m of meshes) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); _box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); }
    _box.getCenter(_c).applyMatrix4(inv);
    const cx = Math.floor(_c.x / cell), cz = Math.floor(_c.z / cell);
    for (const m of meshes) {
      const mw = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      for (const { geo, mat } of pieces(m)) {
        const bk = baseKey(mat);
        const key = [bk === null ? 'U' + mat.uuid : 'B' + bk, m.castShadow ? 1 : 0, m.receiveShadow ? 1 : 0, m.renderOrder, m.frustumCulled ? 1 : 0,
          m.customDepthMaterial ? m.customDepthMaterial.uuid : '', cx, cz].join('#');
        let b = buckets.get(key);
        if (!b) { b = { items: [], mats: new Set(), bk, proto: mat, cast: m.castShadow, receive: m.receiveShadow, order: m.renderOrder, culled: m.frustumCulled, depth: m.customDepthMaterial, name: m.name }; buckets.set(key, b); }
        b.items.push({ geo, mat, matrix: mw, feature: F });
        b.mats.add(mat);
        nIn++;
      }
      m.parent.remove(m);
    }
  }
  if (!buckets.size) return { meshes: 0, merged: 0 };
  const ranges = new Map(); // prvek -> [{index attr, orig, start, count}]
  const merged = [];
  for (const b of buckets.values()) {
    const shared = b.mats.size === 1 ? b.proto : (b.bk !== null ? collapsedMaterial(b.bk, b.proto) : b.proto);
    const needColor = !!shared.vertexColors;
    const bakeColor = shared !== b.proto || b.mats.size > 1; // barva materiálu do vrcholů
    let nv = 0, ni = 0;
    for (const it of b.items) { const p = it.geo.attributes.position.count; nv += p; ni += it.geo.index ? it.geo.index.count : p; }
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = needColor ? new Float32Array(nv * 3) : null;
    const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    const segs = [];
    for (const it of b.items) {
      const g = it.geo, pa = g.attributes.position, n = pa.count;
      let na = g.attributes.normal;
      if (!na) { g.computeVertexNormals(); na = g.attributes.normal; }
      const ua = g.attributes.uv, ca = g.attributes.color;
      _n3.getNormalMatrix(it.matrix);
      const e = it.matrix.elements;
      for (let i = 0; i < n; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        P[(vo + i) * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
        P[(vo + i) * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        P[(vo + i) * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        _v.set(na.getX(i), na.getY(i), na.getZ(i)).applyMatrix3(_n3).normalize();
        N[(vo + i) * 3] = _v.x; N[(vo + i) * 3 + 1] = _v.y; N[(vo + i) * 3 + 2] = _v.z;
        if (ua) { U[(vo + i) * 2] = ua.getX(i); U[(vo + i) * 2 + 1] = ua.getY(i); }
      }
      if (C) {
        const col = it.mat.color || { r: 1, g: 1, b: 1 };
        const kr = bakeColor ? col.r : 1, kg = bakeColor ? col.g : 1, kb = bakeColor ? col.b : 1;
        const useV = ca && it.mat.vertexColors;
        for (let i = 0; i < n; i++) {
          C[(vo + i) * 3] = kr * (useV ? ca.getX(i) : 1);
          C[(vo + i) * 3 + 1] = kg * (useV ? ca.getY(i) : 1);
          C[(vo + i) * 3 + 2] = kb * (useV ? ca.getZ(i) : 1);
        }
      }
      const i0 = io;
      // zrcadlící matice obrací orientaci trojúhelníků
      const flip = it.matrix.determinant() < 0;
      if (g.index) {
        const ix = g.index;
        for (let k = 0; k < ix.count; k += 3) {
          const a = ix.getX(k), bb = ix.getX(k + 1), c = ix.getX(k + 2);
          I[io++] = vo + a; I[io++] = vo + (flip ? c : bb); I[io++] = vo + (flip ? bb : c);
        }
      } else {
        for (let k = 0; k < n; k += 3) { I[io++] = vo + k; I[io++] = vo + k + (flip ? 2 : 1); I[io++] = vo + k + (flip ? 1 : 2); }
      }
      segs.push([it.feature, i0, io - i0]);
      vo += n;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    if (C) geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
    geo.setIndex(new THREE.BufferAttribute(I.subarray(0, io), 1));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, shared);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.receive; mesh.renderOrder = b.order; mesh.frustumCulled = b.culled;
    if (b.depth) mesh.customDepthMaterial = b.depth;
    mesh.name = 'batch:' + (b.name || shared.name || '');
    mesh.userData.batch = true;
    group.add(mesh);
    merged.push(mesh);
    const ia = geo.index;
    for (const [F, s, c] of segs) {
      if (!ranges.has(F)) ranges.set(F, []);
      ranges.get(F).push({ ia, s, c });
    }
  }
  // skrývání prvků: visible / odebrání z rodiče vypne jejich trojúhelníky
  for (const [F, list] of ranges) {
    let vis = F.visible, attached = true;
    const apply = () => {
      const on = vis && attached;
      for (const r of list) {
        const arr = r.ia.array;
        if (!r.orig) r.orig = arr.slice(r.s, r.s + r.c);
        if (on) arr.set(r.orig, r.s); else arr.fill(arr[r.s] = r.orig[0], r.s, r.s + r.c);
        r.ia.needsUpdate = true;
      }
    };
    Object.defineProperty(F, 'visible', { get: () => vis, set: (v) => { v = !!v; if (v !== vis) { vis = v; apply(); } }, configurable: true });
    F.addEventListener('removed', () => { attached = false; apply(); });
    F.addEventListener('added', () => { attached = true; apply(); });
    F.userData.batched = list.length;
  }
  return { meshes: merged.length, merged: nIn };
}
