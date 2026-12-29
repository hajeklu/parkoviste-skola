// Terén: kruhový výřez kolem školy (data/terrain.json, vyrábí tools/orez.py). Pravidelná síť po 1 m;
// za vnitřním poloměrem `area.fade` terén plynule mizí v oparu a dál leží jen plochá „mlha“ v barvě oblohy
// u obzoru (hazeRing). Zbytek vesnice v modelu není, aby běžel i na slabších zařízeních.
//
// getH(x, y) vrací výšku terénu (three.js Y) přesně podle vykreslené sítě (lineárně po trojúhelnících
// v buňkách 1 m, uvnitř buňky ≈ bilineárně); mimo výřez výšku nejbližšího okraje.
import * as THREE from 'three';
import { SKY_GRADE_GLSL, bakedShadowLights } from './sky.js';

// teplý posun zeleně z ortofota (stejný v js/grass.js)
export const VEG_TINT = [1.18, 1.02, 0.66];
// Neposekaná louka JV od silnice (na fotkách z června vysoká suchá tráva, ≈ #a69058; ortofoto shora
// ukazuje zelenou): v osách silnice (js/main.js road(): s podél silnice, off kolmo, kladné ke škole)
// pás off −60 … −6 m, s −80 … 90 m. Terén ji z pohledu chodce tónuje do slámové, js/grass.js tu kreslí vyšší trsy.
export const MEADOW = { c: [9.97, -11.48], d: [0.755, 0.656], off: [-60, -6], s: [-80, 90] };
const f3 = (v) => v.toFixed(3);
// GLSL: váha louky v bodě lp (lokální m), měkké okraje
export const MEADOW_GLSL = `
float meadowW( vec2 lp ) {
  vec2 q = lp - vec2( ${f3(MEADOW.c[0])}, ${f3(MEADOW.c[1])} );
  vec2 d = vec2( ${f3(MEADOW.d[0])}, ${f3(MEADOW.d[1])} );
  float s = dot( q, d ), o = dot( q, vec2( - d.y, d.x ) );
  return smoothstep( ${f3(MEADOW.off[0])}, ${f3(MEADOW.off[0] + 4)}, o ) * ( 1.0 - smoothstep( ${f3(MEADOW.off[1] - 3)}, ${f3(MEADOW.off[1])}, o ) )
       * smoothstep( ${f3(MEADOW.s[0])}, ${f3(MEADOW.s[0] + 6)}, s ) * ( 1.0 - smoothstep( ${f3(MEADOW.s[1] - 6)}, ${f3(MEADOW.s[1])}, s ) );
}
`;

let grid = null;          // { x0, y0, x1, y1, res, nx, ny, h }

function lodHeight(L, x, y) {
  // výška na síti L (lineárně po trojúhelnících; diagonála z SV do JZ rohu buňky)
  let fx = (x - L.x0) / L.res;
  let fz = (L.y1 - y) / L.res;
  fx = Math.min(Math.max(fx, 0), L.nx - 1.000001);
  fz = Math.min(Math.max(fz, 0), L.ny - 1.000001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const nx = L.nx, h = L.h;
  const a = h[j * nx + i], b = h[j * nx + i + 1], c = h[(j + 1) * nx + i], d = h[(j + 1) * nx + i + 1];
  if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

export function getH(x, y) {
  return grid ? lodHeight(grid, x, y) : 0;
}

// Bilineární vzorek DEM (středy pixelů), mimo rozsah se drží okraje.
function demSample(dem, info, x, y) {
  const w = info.dem_w, hgt = info.dem_h;
  const res = (info.x1 - info.x0) / w;
  let fx = (x - info.x0) / res - 0.5;
  let fy = (info.y1 - y) / res - 0.5;
  fx = Math.min(Math.max(fx, 0), w - 1);
  fy = Math.min(Math.max(fy, 0), hgt - 1);
  const i = Math.min(Math.floor(fx), w - 2), j = Math.min(Math.floor(fy), hgt - 2);
  const u = fx - i, v = fy - j;
  const a = dem[j * w + i], b = dem[j * w + i + 1], c = dem[(j + 1) * w + i], d = dem[(j + 1) * w + i + 1];
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

// ---------- procedurální detailní textury (dlaždicové) ----------
function hash2(i, j, s) {
  let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x, y, period, seed) {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const p = period;
  const m = (k) => ((k % p) + p) % p;
  const a = hash2(m(i), m(j), seed), b = hash2(m(i + 1), m(j), seed);
  const c = hash2(m(i), m(j + 1), seed), d = hash2(m(i + 1), m(j + 1), seed);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

function fbm(x, y, basePeriod, octaves, seed, size) {
  let sum = 0, amp = 1, norm = 0, per = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x / size * per, y / size * per, per, seed + o * 17);
    norm += amp; amp *= 0.5; per *= 2;
  }
  return sum / norm;
}

function normalizeChannel(arr) {
  let mean = 0;
  for (let i = 0; i < arr.length; i++) mean += arr[i];
  mean /= arr.length;
  let v = 0;
  for (let i = 0; i < arr.length; i++) v += (arr[i] - mean) ** 2;
  const sd = Math.sqrt(v / arr.length) || 1;
  const out = new Uint8Array(arr.length);
  for (let i = 0; i < arr.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(128 + (arr[i] - mean) / sd * 42)));
  return out;
}

function makeDetailTextures(maxAniso) {
  const S = 256;
  const r = new Float32Array(S * S), g = new Float32Array(S * S), b = new Float32Array(S * S), a = new Float32Array(S * S);
  const hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      r[i] = fbm(x, y, 3, 4, 11, S);
      g[i] = fbm(x, y, 6, 4, 23, S);
      // trs trávy: vysokofrekvenční šum mírně protažený jedním směrem
      const blades = valueNoise(x / S * 96, y / S * 48, 96, 5) * 0.55 + valueNoise(x / S * 192, y / S * 128, 192, 7) * 0.45;
      b[i] = Math.pow(blades, 1.6);
      a[i] = valueNoise(x / S * 128, y / S * 128, 128, 31) * 0.6 + valueNoise(x / S * 64, y / S * 64, 64, 37) * 0.4;
      hgt[i] = valueNoise(x / S * 64, y / S * 32, 64, 41) * 0.6 + valueNoise(x / S * 128, y / S * 128, 128, 43) * 0.4;
    }
  }
  const R = normalizeChannel(r), G = normalizeChannel(g), B = normalizeChannel(b), A = normalizeChannel(a);
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { data[i * 4] = R[i]; data[i * 4 + 1] = G[i]; data[i * 4 + 2] = B[i]; data[i * 4 + 3] = A[i]; }
  const detail = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  // normálová mapa ze šumu výšek
  const nd = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const hx = hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x + S - 1) % S)];
      const hy = hgt[((y + 1) % S) * S + x] - hgt[((y + S - 1) % S) * S + x];
      const k = 6.0;
      let nx = -hx * k, nz = -hy * k, ny = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; nz /= l;
      const i = (y * S + x) * 4;
      nd[i] = Math.round((nx * 0.5 + 0.5) * 255);
      nd[i + 1] = Math.round((nz * 0.5 + 0.5) * 255);
      nd[i + 2] = 255; nd[i + 3] = 255;
    }
  }
  const normal = new THREE.DataTexture(nd, S, S, THREE.RGBAFormat);
  for (const t of [detail, normal]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = maxAniso;
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
  }
  return { detail, normal };
}

// ---------- shader ----------
const VERT_DECL = `
varying vec3 vTWorld;
`;
const FRAG_DECL = `
varying vec3 vTWorld;
uniform sampler2D tOrtho;
uniform vec4 uBox;
uniform sampler2D tDetail;
uniform sampler2D tDetailN;
uniform sampler2D tMask;
uniform float uMaskOn;
uniform vec3 uGrass;
uniform sampler2D tCanopy;
uniform float uCanOn;
uniform sampler2D tSky;
uniform float uSkyScale;
uniform float uSkySat;
uniform float uSkyGain;
uniform float uSkyPow;
uniform vec2 uCenter;
uniform vec2 uEdge;
uniform float uSat;
uniform float uGain;
uniform float uIndSpec;
float tBaked = 0.0;
float tGrass = 0.0;
float tFade = 0.0;
const vec3 VEG_TINT = vec3( ${VEG_TINT.map((v) => v.toFixed(3)).join(', ')} );
const vec3 LITTER = vec3( 0.047, 0.041, 0.024 );   // hrabanka ≈ #3d3a2b
const vec3 HAY = vec3( 0.25, 0.185, 0.07 );       // suchá louka z pohledu chodce
` + SKY_GRADE_GLSL + MEADOW_GLSL;

const FRAG_MAP = `
vec2 lp = vec2( vTWorld.x, - vTWorld.z );
vec2 tUv = ( lp - uBox.xy ) / ( uBox.zw - uBox.xy );
vec3 tCol = texture2D( tOrtho, tUv ).rgb;
float tLum = dot( tCol, vec3( 0.2126, 0.7152, 0.0722 ) );
// mírné doladění barev ortofota (snímek bývá plochý a zamlžený)
tCol = max( mix( vec3( tLum ), tCol, uSat ), 0.0 ) * uGain;
// zeleň má v ortofotu modrozelený posun (louka JV od silnice B ≈ R), na fotkách z června je teplá:
// posun k žluté u všeho, co je zelené (nezávisle na tGrass, které louku zachytí jen slabě)
{
  float veg = smoothstep( 0.34, 0.39, tCol.g / ( tCol.r + tCol.g + tCol.b + 1e-4 ) );
  tCol = mix( tCol, tCol * VEG_TINT, veg );
}
tLum = dot( tCol, vec3( 0.2126, 0.7152, 0.0722 ) );
// Koruny 3D stromů a jejich stíny (maska z dat, js/loader.js): tmavé místo ortofota je tam koruna nebo
// její upečený stín. Pod korunou hrabanka, ve stínu koruny na trávě tráva; stín pak dělá 3D strom
// (jinak by tu byla modrošedá plocha bez 3D stínů a šedé skvrny tam, kde se upečený stín nekryje se stromem).
float tCanW = 0.0;
{
  vec2 cs = uCanOn * texture2D( tCanopy, tUv ).rg;
  if ( cs.r + cs.g > 0.002 ) {
    float dark0 = 1.0 - smoothstep( 0.022, 0.075, tLum );
    // stín na trávě je do zelena, stín na asfaltu nebo střeše ne (ten zůstává upečený)
    float gD = smoothstep( 0.31, 0.35, tCol.g / ( tCol.r + tCol.g + tCol.b + 1e-4 ) );
    float wS = cs.g * gD * ( 1.0 - cs.r );
    tCol = mix( tCol, uGrass * VEG_TINT * 0.85, dark0 * wS );
    tCol = mix( tCol, LITTER, dark0 * cs.r );
    tCanW = max( cs.r, wS );
    tLum = dot( tCol, vec3( 0.2126, 0.7152, 0.0722 ) );
  }
}
float tGr = tCol.g / ( tCol.r + tCol.g + tCol.b + 1e-4 );
tGrass = smoothstep( 0.355, 0.425, tGr ) * smoothstep( 0.004, 0.02, tLum );
float tDist = length( vTWorld - cameraPosition );
tFade = 1.0 - smoothstep( 18.0, 150.0, tDist );
vec4 d1 = texture2D( tDetail, lp / 23.0 );
vec4 d3 = texture2D( tDetail, lp * 1.35 );
#ifdef LOW
vec4 d2 = d1, d4 = d3;   // nízká kvalita: poloviční počet čtení textur
#else
vec4 d2 = texture2D( tDetail, lp / 3.1 + 0.37 );
vec4 d4 = texture2D( tDetail, vec2( lp.x * 0.81 - lp.y * 0.59, lp.x * 0.59 + lp.y * 0.81 ) * 3.7 );
#endif
tCol *= 1.0 + ( d1.r - 0.5 ) * 0.22 * tGrass;
tCol *= 1.0 + ( d2.g - 0.5 ) * 0.32 * tGrass * ( 1.0 - smoothstep( 60.0, 260.0, tDist ) );
float fineG = ( d3.b - 0.5 ) * 0.45 + ( d4.b - 0.5 ) * 0.35;
float fineH = ( d3.a - 0.5 ) * 0.16 + ( d4.a - 0.5 ) * 0.12;
tCol *= 1.0 + mix( fineH, fineG, tGrass ) * tFade;
// louka JV od silnice: při pohledu skoro vodorovně jsou vidět suché vrcholy trávy, ne zelená spodní
// vrstva jako na ortofotu shora
{
  float mw = meadowW( lp ) * tGrass;
  if ( mw > 0.001 ) {
    float graze = 1.0 - smoothstep( 0.06, 0.5, - normalize( vTWorld - cameraPosition ).y );
    vec3 hay = HAY * ( 0.8 + 0.4 * d1.r ) * ( 0.85 + 0.3 * d2.g ) * ( 1.0 + fineG * 0.6 * tFade );
    tCol = mix( tCol, hay, mw * graze * 0.8 );
  }
}
{
  float m = uMaskOn * texture2D( tMask, tUv ).r;
  if ( m > 0.001 ) {
    vec3 g = uGrass * VEG_TINT * ( 0.84 + 0.32 * d1.r ) * ( 0.86 + 0.28 * d2.g );
    g = mix( g, g * vec3( 1.10, 1.04, 0.78 ), smoothstep( 0.55, 0.85, d2.r ) * 0.45 );
    g *= 1.0 + ( ( d3.b - 0.5 ) * 0.5 + ( d4.b - 0.5 ) * 0.35 ) * tFade;
    tCol = mix( tCol, g, m );
    tGrass = mix( tGrass, 1.0, m );
    tLum = mix( tLum, 1.0, m );
  }
}
// upečený stín v ortofotu: tam už 3D stín nepřidávat (jinak by vznikl dvojitý); pod korunami a v jejich
// stínu na trávě ale stín dělají 3D stromy
tBaked = ( 1.0 - smoothstep( 0.022, 0.075, tLum ) ) * ( 1.0 - tCanW );
// stíny ve snímku jsou modravé a tmavé; zblízka je mírně zesvětlit a ubrat modrou: na trávě
// k tmavě olivové (jako stín na louce na fotkách), jinde k neutrální šedé
{
  float bs = ( 1.0 - smoothstep( 0.02, 0.07, tLum ) ) * ( 1.0 - smoothstep( 80.0, 300.0, tDist ) ) * ( 1.0 - tCanW );
  float gS = smoothstep( 0.31, 0.35, tCol.g / ( tCol.r + tCol.g + tCol.b + 1e-4 ) );
  vec3 tone = mix( vec3( 0.97, 1.02, 0.94 ), vec3( 0.86, 1.12, 0.45 ), gS );
  tCol = mix( tCol, vec3( tLum ) * tone, bs * mix( 0.45, 0.8, gS ) ) * ( 1.0 + 0.3 * bs );
}
diffuseColor.rgb *= tCol;
`;

const FRAG_NORMAL = `
#include <normal_fragment_maps>
#ifndef LOW
{
  vec2 n1 = texture2D( tDetailN, lp * 1.1 ).rg * 2.0 - 1.0;
  vec2 n2 = texture2D( tDetailN, lp / 2.9 + 0.5 ).rg * 2.0 - 1.0;
  vec2 nn = n1 * 0.7 + n2 * 0.5;
  float k = tFade * mix( 0.18, 0.55, tGrass );
  vec3 dn = ( viewMatrix * vec4( nn.x, 0.0, nn.y, 0.0 ) ).xyz;
  normal = normalize( normal + dn * k );
}
#endif
`;

// Okraj výřezu: terén od uEdge.x do uEdge.y (m od středu) plynule zmizí v barvě oblohy u obzoru.
// Barva oparu se počítá jen v tomto pásu, zbytek plochy ji neplatí.
const FRAG_HAZE = `
#include <opaque_fragment>
{
  float hf = smoothstep( uEdge.x, uEdge.y, length( vTWorld.xz - uCenter ) );
  if ( hf > 0.0 ) {
    vec3 vd = normalize( vTWorld - cameraPosition );
    float el = asin( clamp( max( vd.y, 0.003 ), - 1.0, 1.0 ) );
    float az = atan( vd.x, - vd.z );
    vec3 hz = textureLod( tSky, vec2( fract( az / 6.2831853 ), 0.5 + el / 3.14159265 ), 0.0 ).rgb * uSkyScale;
    // stejná úprava jako viditelná obloha (js/sky.js tintSky), aby opar navazoval na obzor
    gl_FragColor.rgb = mix( gl_FragColor.rgb, skyGrade( hz, uSkySat, uSkyGain, uSkyPow ), hf );
  }
}
`;

function makeUniforms(o) {
  return {
    tOrtho: { value: o.ortho },
    uBox: { value: new THREE.Vector4(o.box.x0, o.box.y0, o.box.x1, o.box.y1) },
    tDetail: { value: o.detail },
    tDetailN: { value: o.detailN },
    tMask: { value: o.mask },
    uMaskOn: { value: 0 },
    uGrass: { value: new THREE.Color(0.06, 0.1, 0.03) },
    tCanopy: { value: o.mask },
    uCanOn: { value: 0 },
    tSky: { value: o.sky },
    uSkyScale: { value: o.skyScale },
    uSkySat: { value: o.skySat },
    uSkyGain: { value: o.skyGain },
    uSkyPow: { value: o.skyPow },
    uCenter: { value: new THREE.Vector2(o.area.center[0], -o.area.center[1]) },
    uEdge: { value: new THREE.Vector2(...o.area.fade) },
    uSat: { value: 1.08 },
    uGain: { value: 1.0 },
    uIndSpec: { value: 0.3 },
  };
}

// low: bez odlesků a s polovinou čtení textur (Lambert), jinak plný PBR materiál. Uniformy sdílejí oba.
function makeMaterial(uniforms, low) {
  const mat = low ? new THREE.MeshLambertMaterial({ color: 0xffffff })
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0.0 });
  mat.name = 'terrain-near';
  mat.userData.terrainUniforms = uniforms;
  mat.defines = mat.defines || {};
  if (low) mat.defines.LOW = '';
  const lights = bakedShadowLights('tBaked');
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERT_DECL + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n vTWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = FRAG_DECL + shader.fragmentShader
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <lights_fragment_begin>', lights)
      // Tráva a hlína nemají hladký lesk: odlesk oblohy při pohledu skoro vodorovně by tmavá místa
      // (upečené stíny) zbarvil do modrošeda. Odraz okolí proto jen zčásti.
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectSpecular *= uIndSpec;\n#include <aomap_fragment>')
      .replace('#include <opaque_fragment>', FRAG_HAZE);
  };
  mat.customProgramCacheKey = () => 'terrain|' + Object.keys(mat.defines).sort().join(',');
  return mat;
}

// ---------- geometrie ----------
function buildGrid(info, dem) {
  const res = (info.x1 - info.x0) / info.dem_w;
  const nx = info.dem_w + 1, ny = info.dem_h + 1;
  const h = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = demSample(dem, info, info.x0 + i * res, info.y1 - j * res);
  return { x0: info.x0, y0: info.y0, x1: info.x1, y1: info.y1, res, nx, ny, h };
}

// Síť jen z buněk, které zasahují do kruhu o poloměru `radius`; vrcholy mimo se vynechají.
function buildGeometry(L, [cx, cy], radius) {
  const { nx, ny, res, h } = L;
  const pos = [], nor = [], idx = [];
  const ids = new Int32Array(nx * ny).fill(-1);
  const n = new THREE.Vector3();
  const vertex = (i, j) => {
    const k = j * nx + i;
    if (ids[k] < 0) {
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, nx - 1), j0 = Math.max(j - 1, 0), j1 = Math.min(j + 1, ny - 1);
      n.set(-(h[j * nx + i1] - h[j * nx + i0]) / ((i1 - i0) * res), 1, -(h[j1 * nx + i] - h[j0 * nx + i]) / ((j1 - j0) * res)).normalize();   // +Z = jih
      ids[k] = pos.length / 3;
      pos.push(L.x0 + i * res, h[k], -(L.y1 - j * res));
      nor.push(n.x, n.y, n.z);
    }
    return ids[k];
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      // nejbližší bod buňky ke středu
      const x = L.x0 + i * res, y = L.y1 - j * res;
      if (Math.hypot(Math.max(x - cx, cx - x - res, 0), Math.max(cy - y, y - res - cy, 0)) > radius) continue;
      const a = vertex(i, j), b = vertex(i + 1, j), c = vertex(i, j + 1), d = vertex(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

// Průměrná barva trávy z ortofota (lineární), pro „přetrávnění“ ploch po odstraněných prvcích.
function estimateGrass(image, box) {
  try {
    const S = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const c2 = cv.getContext('2d', { willReadFrequently: true });
    c2.drawImage(image, 0, 0, S, S);
    const d = c2.getImageData(0, 0, S, S).data;
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    let r = 0, g = 0, b = 0, n = 0;
    const span = box.x1 - box.x0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const lx = box.x0 + (x + 0.5) / S * span, ly = box.y1 - (y + 0.5) / S * (box.y1 - box.y0);
      if (Math.abs(lx) > 90 || Math.abs(ly) > 90) continue;
      const i = (y * S + x) * 4;
      const R = lin(d[i]), G = lin(d[i + 1]), B = lin(d[i + 2]);
      const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      if (G / (R + G + B + 1e-4) > 0.42 && lum > 0.06 && lum < 0.35) { r += R; g += G; b += B; n++; }
    }
    if (n > 50) return new THREE.Color(r / n, g / n, b / n);
  } catch (e) { /* např. tainted canvas */ }
  return new THREE.Color(0.075, 0.13, 0.035);
}

// ---------- stahování s průběhem ----------
// Stáhne soubor po částech: onLen(bajtů) po hlavičkách (0 = neznámá velikost), onChunk(bajtů) po každé části.
async function fetchBytes(url, onLen, onChunk) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status + ' ' + url);
  // u komprimované odpovědi Content-Length neodpovídá rozbaleným bajtům, které čteme
  const enc = r.headers.get('Content-Encoding');
  onLen(enc && enc !== 'identity' ? 0 : (Number(r.headers.get('Content-Length')) || 0));
  if (!r.body || typeof r.body.getReader !== 'function') {
    const b = new Uint8Array(await r.arrayBuffer());
    onChunk(b.byteLength);
    return b;
  }
  const reader = r.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.byteLength;
    onChunk(value.byteLength);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

// Obrázek ze stažených bajtů (dekóduje se mimo hlavní vlákno); adresa blobu se uvolní po nahrání do GPU.
async function bytesToTexture(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  const tex = new THREE.Texture(img);
  tex.onUpdate = () => { URL.revokeObjectURL(url); tex.onUpdate = null; };
  tex.needsUpdate = true;
  return tex;
}

// ---------- veřejné API ----------

export async function createTerrain({ renderer, quality, skyTexture, skyScale = 1, skySat = 1, skyGain = 1, skyPow = 1, onProgress, baseUrl = '' }) {
  const info = await (await fetch(baseUrl + 'data/terrain.json')).json();
  const low = quality === 'low';
  const maxAniso = Math.min(low ? 4 : 16, renderer.capabilities.getMaxAnisotropy());
  const { detail, normal } = makeDetailTextures(maxAniso);
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;

  const near = info.near, area = info.area;

  // Výšky i letecký snímek se stahují najednou a průběh se hlásí podle stažených bajtů.
  const files = [
    { dem: true, url: baseUrl + near.dem, got: 0, len: 0, done: false },
    { dem: false, url: baseUrl + (low && near.ortho_low || near.ortho), got: 0, len: 0, done: false },
  ];
  const EST = 1e6;   // odhad velikosti souboru, dokud server nepošle Content-Length
  const mb = (b) => (b / 1e6).toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const report = () => {
    let got = 0, sum = 0, w = 0, wDone = 0;
    let known = true;
    for (const f of files) {
      const size = f.len || EST;
      const part = f.done ? 1 : (f.len ? Math.min(1, f.got / f.len) : 0);
      w += size; wDone += size * part;
      got += f.done && f.len ? f.len : f.got;
      if (f.len) sum += f.len; else known = false;
    }
    const all = known ? ' / ' + mb(sum) : '';
    onProgress && onProgress(0.92 * wDone / w, `Stahuji terén a ortofoto: ${mb(got)}${all} MB`);
  };
  const fetchFile = async (f, url) => {
    f.got = 0; f.len = 0;
    const bytes = await fetchBytes(url, (len) => { f.len = len; report(); }, (n) => { f.got += n; report(); });
    f.done = true;
    report();
    return bytes;
  };
  report();
  const [demBytes, ortho] = await Promise.all([
    fetchFile(files[0], files[0].url).catch(() => { throw new Error('Chybí DEM ' + near.dem); }),
    fetchFile(files[1], files[1].url).then(bytesToTexture),
  ]);
  ortho.colorSpace = THREE.SRGBColorSpace;
  ortho.wrapS = ortho.wrapT = THREE.ClampToEdgeWrapping;
  ortho.anisotropy = maxAniso;
  ortho.minFilter = THREE.LinearMipmapLinearFilter;
  ortho.generateMipmaps = true;
  onProgress && onProgress(0.95, 'Stavím terén…');

  grid = buildGrid(near, new Float32Array(demBytes.buffer, demBytes.byteOffset, demBytes.byteLength >> 2));

  const group = new THREE.Group();
  group.name = 'terrain';
  const uniforms = makeUniforms({
    ortho, box: near, area, detail, detailN: normal, mask: blank,
    sky: skyTexture || blank, skyScale, skySat, skyGain, skyPow,
  });
  const radius = area.fade[1];
  const mesh = new THREE.Mesh(buildGeometry(grid, area.center, radius), makeMaterial(uniforms, low));
  mesh.name = 'terrain-near';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.userData.kind = 'terrain';
  mesh.renderOrder = -10;
  group.add(mesh);

  // Plochý prstenec za okrajem terénu v barvě oblohy u obzoru, aby pod obzorem nebyla vidět
  // spodní polovina oblohy. Sdílí uniformy oblohy s terénem (setLook mění obojí).
  {
    let hMin = Infinity;
    for (let a = 0; a < 360; a += 2) {
      const r = THREE.MathUtils.degToRad(a);
      hMin = Math.min(hMin, getH(area.center[0] + Math.cos(r) * radius, area.center[1] + Math.sin(r) * radius));
    }
    const tu = uniforms;
    const ringMat = new THREE.ShaderMaterial({
      name: 'terrain-haze-ring',
      uniforms: { tSky: tu.tSky, uSkyScale: tu.uSkyScale, uSkySat: tu.uSkySat, uSkyGain: tu.uSkyGain, uSkyPow: tu.uSkyPow },
      vertexShader: `varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform sampler2D tSky; uniform float uSkyScale; uniform float uSkySat; uniform float uSkyGain; uniform float uSkyPow;
varying vec3 vW;
` + SKY_GRADE_GLSL + `
void main() {
  vec3 vd = normalize( vW - cameraPosition );
  float el = asin( clamp( max( vd.y, 0.003 ), - 1.0, 1.0 ) );
  float az = atan( vd.x, - vd.z );
  vec3 hz = texture2D( tSky, vec2( fract( az / 6.2831853 ), 0.5 + el / 3.14159265 ) ).rgb * uSkyScale;
  gl_FragColor = vec4( skyGrade( hz, uSkySat, uSkyGain, uSkyPow ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 1, 40000, 96, 1), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(area.center[0], hMin - 1.5, -area.center[1]);
    ring.updateMatrix();
    ring.matrixAutoUpdate = false;
    ring.name = 'terrain-haze-ring';
    ring.userData.kind = 'haze';
    ring.raycast = () => {};
    ring.renderOrder = -20;
    group.add(ring);
  }

  uniforms.uGrass.value.copy(estimateGrass(ortho.image, near));

  const MASK_SIZE = 1024;

  return {
    group,
    getH,
    info,
    area,
    // pro stébla trávy u kamery (js/grass.js)
    nearGrid: grid,
    nearOrtho: ortho,
    grassColor: uniforms.uGrass.value,
    // Maska „přetrávnění“: polygony (lokální souřadnice) → textura přes oblast near.
    makeMask(polygons) {
      if (!polygons || !polygons.length) return null;
      const cv = document.createElement('canvas');
      cv.width = cv.height = MASK_SIZE;
      const c2 = cv.getContext('2d');
      c2.fillStyle = '#000';
      c2.fillRect(0, 0, MASK_SIZE, MASK_SIZE);
      const sx = MASK_SIZE / (near.x1 - near.x0), sy = MASK_SIZE / (near.y1 - near.y0);
      c2.filter = 'blur(1.5px)';
      c2.fillStyle = '#fff';
      for (const poly of polygons) {
        if (!poly || poly.length < 3) continue;
        c2.beginPath();
        poly.forEach((p, i) => {
          const X = (p[0] - near.x0) * sx, Y = (near.y1 - p[1]) * sy;
          if (i) c2.lineTo(X, Y); else c2.moveTo(X, Y);
        });
        c2.closePath();
        c2.fill();
      }
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      return tex;
    },
    // Maska korun stromů: stromy [x, y, výška, poloměr koruny, spodek koruny]
    // v lokálních m → textura RG (R = koruna, G = její stín na zemi; slunce az. 135°, výška 45° jako ortofoto).
    makeCanopy(trees) {
      if (!trees || !trees.length) return null;
      const box = near;
      const S = low ? 512 : 1024;
      const cv = document.createElement('canvas');
      cv.width = cv.height = S;
      const c2 = cv.getContext('2d', { willReadFrequently: true });
      const sx = S / (box.x1 - box.x0), sy = S / (box.y1 - box.y0);
      const X = (x) => (x - box.x0) * sx, Y = (y) => (box.y1 - y) * sy;
      const out = (x, y, r) => x + r < box.x0 || x - r > box.x1 || y + r < box.y0 || y - r > box.y1;
      // stín míří od slunce: k SZ, délka = výška (slunce 45°)
      const sd = [-Math.SQRT1_2, Math.SQRT1_2];
      const cvB = document.createElement('canvas');
      cvB.width = cvB.height = S;
      const cB = cvB.getContext('2d', { willReadFrequently: true });
      const blur = `blur(${low ? 1 : 2}px)`;
      const pass = (shadow) => {
        c2.fillStyle = '#000';
        c2.fillRect(0, 0, S, S);
        c2.fillStyle = c2.strokeStyle = '#fff';
        c2.lineCap = 'round';
        c2.beginPath();
        for (const [x, y, h, r, cb] of trees) {
          if (!(r > 0) || out(x, y, r + (shadow ? h : 0))) continue;
          if (!shadow) {
            c2.moveTo(X(x) + r * sx, Y(y));
            c2.arc(X(x), Y(y), r * sx, 0, Math.PI * 2);
          } else {
            const a0 = Math.max(cb, 0), a1 = Math.max(h, a0 + 0.1);
            c2.lineWidth = 2 * r * sx;
            c2.beginPath();
            c2.moveTo(X(x + sd[0] * a0), Y(y + sd[1] * a0));
            c2.lineTo(X(x + sd[0] * a1), Y(y + sd[1] * a1));
            c2.stroke();
          }
        }
        if (!shadow) c2.fill();
        // měkký okraj jedním rozmazáním celého plátna
        cB.filter = 'none';
        cB.fillStyle = '#000';
        cB.fillRect(0, 0, S, S);
        cB.filter = blur;
        cB.drawImage(cv, 0, 0);
        return cB.getImageData(0, 0, S, S).data;
      };
      const crown = pass(false), shade = pass(true);
      // řádek 0 plátna je sever, v textuře je řádek 0 jih (uv.y = 0)
      const rg = new Uint8Array(S * S * 2);
      for (let j = 0; j < S; j++) {
        const src = (S - 1 - j) * S;
        for (let i = 0; i < S; i++) {
          rg[(j * S + i) * 2] = crown[(src + i) * 4];
          rg[(j * S + i) * 2 + 1] = shade[(src + i) * 4];
        }
      }
      const tex = new THREE.DataTexture(rg, S, S, THREE.RGFormat, THREE.UnsignedByteType);
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    },
    setCanopy(tex) {
      uniforms.tCanopy.value = tex || blank;
      uniforms.uCanOn.value = tex ? 1 : 0;
    },
    setMask(tex) {
      uniforms.tMask.value = tex || blank;
      uniforms.uMaskOn.value = tex ? 1 : 0;
    },
    // Za běhu se přepíná jen na nízkou; vysoká znamená nové načtení stránky (js/main.js setQuality).
    setQuality(q) {
      if (q !== 'low' || 'LOW' in mesh.material.defines) return;
      mesh.material.dispose();
      mesh.material = makeMaterial(uniforms, true);
    },
    setLook({ saturation, gain, skyScale, skySat, skyGain, skyPow, indSpec } = {}) {
      const values = { uSat: saturation, uGain: gain, uSkyScale: skyScale, uSkySat: skySat, uSkyGain: skyGain, uSkyPow: skyPow, uIndSpec: indSpec };
      for (const [k, v] of Object.entries(values)) if (v !== undefined) uniforms[k].value = v;
    },
  };
}
