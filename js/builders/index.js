// Registr stavitelů prvků (API pro loader). Viz SPEC.md „Rozhraní jádro ↔ builders“.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { initMaterials, getSurfaceMaterial, SURFACE_NAMES } from '../materials.js';
import { state, pointInRing, cleanRing, centroid, H } from './util.js';
import { buildSurface, buildMarking, buildZone } from './surface.js';
import { buildCurb, buildFence, buildRailing, buildGate, buildWall } from './linear.js';
import { buildSign } from './sign.js';
import { buildTree, buildTrees, buildShrub } from './vegetation.js';
import { buildCar, buildCarsInstanced } from './car.js';
import { buildPerson } from './person.js';
import { buildEquipment, buildPoleWires } from './equipment.js';
import { buildBuilding } from './building.js';
import { batchLayer } from './batch.js';
import { simplifyMaterials } from '../lite.js';
import { buildEdgeTufts } from './edges.js';

const BUILDERS = {
  surface: buildSurface, curb: buildCurb, fence: buildFence, railing: buildRailing, gate: buildGate, wall: buildWall,
  sign: buildSign, marking: buildMarking, tree: buildTree, trees: buildTrees, shrub: buildShrub, building: buildBuilding,
  equipment: buildEquipment, car: buildCar, person: buildPerson, zone: buildZone, label: buildLabel,
  clear: () => null,
};
export const KINDS = Object.keys(BUILDERS);

// ctx = { THREE, getH(x,y), scene, renderer, quality, sun, loadTexture }
export async function initBuilders(ctx) {
  state.ctx = ctx || {};
  initMaterials(state.ctx);
  // nejčastější povrchy připravit předem (generování textur trvá desítky ms)
  if (ctx && ctx.preload !== false) for (const n of ['asphalt', 'grass', 'paving-sidewalk-grey']) getSurfaceMaterial(n);
  await new Promise(r => setTimeout(r, 0));
}

export function buildFeature(feature, ctx) {
  if (ctx) state.ctx = ctx;
  if (!feature || !feature.kind) return null;
  const fn = BUILDERS[feature.kind];
  if (!fn) { console.warn('Neznámý druh prvku:', feature.kind, feature.id); return null; }
  let obj = null;
  try { obj = fn(feature); }
  catch (e) { console.error('Chyba při stavbě prvku', feature.id, feature.kind, e); return null; }
  if (!obj) return null;
  finalize(obj, feature);
  return obj;
}

// Asynchronní: velká vrstva se staví i několik sekund (první použití materiálu generuje textury), proto po prvcích
// volá ctx.onFeature() a čeká na ctx.yieldIfBusy(), aby jádro mohlo překreslit ukazatel průběhu.
export async function buildLayer(features, ctx) {
  if (ctx) state.ctx = ctx;
  const group = new THREE.Group();
  group.userData.layerGroup = true;
  const list = features || [];
  const onFeature = ctx && typeof ctx.onFeature === 'function' ? ctx.onFeature : null;
  const yieldIfBusy = ctx && typeof ctx.yieldIfBusy === 'function' ? ctx.yieldIfBusy : null;
  // auta instancovaně (zástupné objekty drží id; visible=false / odebrání skryje instanci)
  const cars = list.filter(f => f.kind === 'car' && f.pos && f.status !== 'related');
  const carSet = new Set();
  if (cars.length >= 3) {
    try {
      const { group: cg, proxies } = buildCarsInstanced(cars);
      cg.userData.instanced = 'cars';
      cg.userData.layer = cars.every(c => c.layer === 'life') ? 'life' : undefined;
      group.add(cg);
      for (const p of proxies) group.add(p);
      cars.forEach(c => carSet.add(c));
      if (onFeature) for (let i = 0; i < cars.length; i++) onFeature();
    } catch (e) { console.error('Chyba instancování aut', e); }
  }
  const built = new Map(); // prvek -> kořenový objekt
  for (const f of list) {
    if (carSet.has(f)) continue;
    const o = buildFeature(f);
    if (o) { group.add(o); built.set(f, o); }
    if (onFeature) onFeature();
    if (yieldIfBusy) { await yieldIfBusy(); state.ctx = ctx; }
  }
  // kabely venkovního vedení mezi sloupy (equipment „pole“ s wires_to)
  try { addPoleWires(list, built, ctx); }
  catch (e) { console.error('Kabely vedení nn se nepodařilo vytvořit', e); }
  // trsy trávy podél obrubníků a okrajů zpevněných ploch (ctx.edgeTufts === false je vypne)
  if (!(ctx && ctx.edgeTufts === false) && !(ctx && ctx.quality === 'low')) {
    try { const t = buildEdgeTufts(list, ctx); if (t) group.add(t); }
    catch (e) { console.error('Trsy trávy u obrubníků se nepodařilo vytvořit', e); }
  }
  // nízká kvalita: lehké materiály už před sloučením, spojí se jich pak víc do jednoho volání
  if (ctx && ctx.quality === 'low') simplifyMaterials(group, ctx.reflection);
  // statickou geometrii sloučit podle materiálu (prvky zůstávají jako skrývatelné kořeny s id)
  if (!(ctx && ctx.batch === false)) {
    try { group.userData.batch = batchLayer(group); }
    catch (e) { console.error('Slučování geometrie vrstvy selhalo', e); }
  }
  return group;
}

// Sloupy z dřív postavených vrstev (wires_to může mířit do jiné vrstvy, např. na sloup skrytý ve variantě)
// a kabely, které čekají na sloup z pozdější vrstvy. Kabel patří sloupu postavenému později, takže se skryje
// i se sloupem, který varianta odebrala.
const poleRegistry = new Map();  // id -> prvek
const pendingWires = new Map();  // id cílového sloupu -> [zdrojové prvky]
function addPoleWires(list, built, ctx) {
  const poles = list.filter(f => f && f.kind === 'equipment' && f.type === 'pole' && f.id && f.pos && f.status !== 'related');
  if (!poles.length) return;
  const here = new Map(poles.map(f => [f.id, f]));
  const attach = (owner, a, b) => {
    const obj = built.get(owner); if (!obj) return;
    const mesh = buildPoleWires(a, b, { quality: ctx && ctx.quality });
    if (!mesh) return;
    obj.updateMatrixWorld(true);
    mesh.geometry.applyMatrix4(new THREE.Matrix4().copy(obj.matrixWorld).invert()); // do lokálu sloupu
    obj.add(mesh);
  };
  for (const f of poles) {
    const targets = Array.isArray(f.wires_to) ? f.wires_to : (typeof f.wires_to === 'string' ? [f.wires_to] : []);
    for (const id of targets) {
      const t = here.get(id) || poleRegistry.get(id);
      if (t) attach(f, f, t);
      else { if (!pendingWires.has(id)) pendingWires.set(id, []); pendingWires.get(id).push(f); }
    }
    for (const src of pendingWires.get(f.id) || []) if (!here.has(src.id)) attach(f, src, f);
  }
  for (const f of poles) poleRegistry.set(f.id, f);
}

function finalize(obj, f) {
  obj.userData.id = f.id;
  obj.userData.kind = f.kind;
  if (f.layer) obj.userData.layer = f.layer;
  if (f.note) obj.userData.note = f.note;
  if (f.status) obj.userData.status = f.status;
  if (f.pos) obj.userData.pos = f.pos;
  if (f.id) obj.name = f.id;
  if (f.kind === 'zone') obj.userData.overlay = 'zones';
  if (f.kind === 'label') obj.userData.overlay = 'labels';
  if (f.status === 'related') ghost(obj, f);
  else if (f.label && f.kind !== 'label') {
    const p = labelPos(f);
    if (p) { const l = buildLabel({ pos: p, text: f.label, z: f.label_z ?? 1.5 }); l.userData.overlay = 'labels'; l.userData.attached = true; obj.add(toLocal(obj, l)); }
  }
}
function labelPos(f) {
  if (f.pos) return f.pos;
  if (f.polygon) return centroid(cleanRing(f.polygon));
  if (f.footprint) return centroid(cleanRing(f.footprint));
  if (f.line && f.line.length) return f.line[Math.floor(f.line.length / 2)];
  return null;
}
// popisek byl postaven ve světových souřadnicích – převést do lokálu rodiče
function toLocal(parent, child) {
  parent.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  child.position.applyMatrix4(inv);
  return child;
}

// související stavba mimo rozsah: poloprůhledně + popisek
const ghostMats = new WeakMap();
function ghost(obj, f) {
  obj.traverse(o => {
    if (!o.isMesh) return;
    const conv = (m) => {
      if (ghostMats.has(m)) return ghostMats.get(m);
      const g = m.clone(); g.transparent = true; g.opacity = 0.42; g.depthWrite = false;
      ghostMats.set(m, g); return g;
    };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    o.castShadow = false;
  });
  const p = labelPos(f);
  const txt = f.label || f.note || 'Související stavba';
  if (p) { const l = buildLabel({ pos: p, text: txt, z: 2 }); l.userData.overlay = 'labels'; l.userData.attached = true; obj.add(toLocal(obj, l)); }
}

export function buildLabel(f) {
  const p = f.pos; if (!p) return null;
  const div = document.createElement('div');
  div.className = 'label3d' + (f.layer ? ' label3d-' + f.layer : '');
  div.textContent = f.text || '';
  // výchozí vzhled (jádro může přepsat třídou .label3d)
  Object.assign(div.style, {
    font: '600 12px/1.25 system-ui, -apple-system, "Segoe UI", sans-serif', color: '#fff', background: 'rgba(20,24,28,0.72)',
    padding: '2px 7px', borderRadius: '4px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 1px 2px rgba(0,0,0,0.5)',
  });
  const o = new CSS2DObject(div);
  const ground = (p.length > 2 && Number.isFinite(p[2])) ? p[2] : H(p[0], p[1]);
  o.position.set(p[0], ground + (f.z ?? 2.5), -p[1]);
  o.userData.overlay = 'labels';
  if (f.layer) o.userData.labelLayer = f.layer;
  return o;
}

// Pomůcka pro „clear“ ve variantách: skryje prvky současného stavu daných druhů, jejichž bod leží v polygonu.
// root = skupina vrstvy (buildLayer); clears = pole prvků kind "clear". Vrací počet skrytých.
export function applyClears(root, clears) {
  let n = 0;
  const polys = (clears || []).map(c => ({ ring: cleanRing(c.polygon || []), kinds: c.kinds || ['tree', 'shrub', 'trees'] })).filter(c => c.ring.length >= 3);
  if (!polys.length) return 0;
  const inside = (x, y, kind) => polys.some(c => c.kinds.includes(kind) && pointInRing(x, y, c.ring));
  root.traverse(o => {
    const k = o.userData && o.userData.kind;
    if (k === 'trees' && o.userData.setHiddenWhere) {
      o.userData.setHiddenWhere((x, y) => inside(x, y, 'trees'));
    } else if (k && o.userData.pos && polys.some(c => c.kinds.includes(k))) {
      const p = o.userData.pos;
      if (inside(p[0], p[1], k)) { o.visible = false; n++; }
    }
  });
  return n;
}

export { SURFACE_NAMES };
