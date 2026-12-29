// Lehké materiály pro nízkou kvalitu: místo fyzikálního výpočtu odlesků (několik čtení textur na pixel)
// jen barva, slunce a světlo oblohy. Sklo a lak aut dostanou levný odraz oblohy.
// Úpravy shaderů z původních materiálů (onBeforeCompile) se přenášejí.
import * as THREE from 'three';

const KEEP = ['name', 'map', 'alphaMap', 'emissiveMap', 'emissiveIntensity', 'opacity', 'transparent', 'alphaTest', 'alphaToCoverage',
  'side', 'shadowSide', 'depthWrite', 'depthTest', 'colorWrite', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits',
  'vertexColors', 'flatShading', 'toneMapped', 'visible'];
const DROPPED = ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'];
const cache = new WeakMap();

function lite(m, reflection) {
  if (!m || !m.isMeshStandardMaterial) return m;
  let l = cache.get(m);
  if (l) return l;
  l = new THREE.MeshLambertMaterial();
  for (const k of KEEP) l[k] = m[k];
  l.color.copy(m.color);
  l.emissive.copy(m.emissive);
  l.userData = { ...m.userData };
  if (Object.hasOwn(m, 'onBeforeCompile')) l.onBeforeCompile = m.onBeforeCompile;
  if (Object.hasOwn(m, 'customProgramCacheKey')) l.customProgramCacheKey = m.customProgramCacheKey;
  if (m.clearcoat > 0 && reflection) {
    l.envMap = reflection;
    l.combine = THREE.MixOperation;
    l.reflectivity = m.metalness > 0.3 ? 0.04 : 0.12;   // lak : sklo
  }
  cache.set(m, l);
  return l;
}

// Vymění materiály všech sítí pod `root`. Mapy, které už nic nepoužije, uvolní z grafické paměti.
export function simplifyMaterials(root, reflection) {
  root.traverse((o) => {
    if (!o.material) return;
    const old = [].concat(o.material);
    if (!old.some((m) => m.isMeshStandardMaterial)) return;
    for (const m of old) for (const k of DROPPED) if (m[k]) m[k].dispose();
    o.material = Array.isArray(o.material) ? old.map((m) => lite(m, reflection)) : lite(o.material, reflection);
  });
}
