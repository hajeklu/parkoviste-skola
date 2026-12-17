// Jádro aplikace: renderer, scéna, světla, kamera, ovládání, postprocessing, smyčka, automatizace.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createSky } from './sky.js';
import { createTerrain, getH } from './terrain.js';
import { createGrass } from './grass.js';
import { loadScene, prefetchScene, warmSurfaceMaterials } from './loader.js';
import { initUI, LabelLayer } from './ui.js';
import { VARIANTS, PAIRS } from './variants.js';
import { createCompare } from './compare.js';
import { createNavigation } from './navigation.js';
import { createWalk } from './walk.js';
import { createCollisionWorld, createCamGuard, ORBIT_MIN_H } from './camguard.js';

const P = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches;
const isSmall = Math.min(window.innerWidth, window.innerHeight) < 600;
const showUI = P.get('ui') !== '0';
const T0 = performance.now();
window.__appStarted = true;
// hláška o starém prohlížeči z index.html (bez HTMLScriptElement.supports) neplatí, když se modul přesto spustil
(() => { const l = document.getElementById('loading'); if (l && l.classList.contains('error')) { l.classList.remove('error'); const st = l.querySelector('.status'); if (st) st.textContent = 'Načítám…'; } })();

// Kvalita: parametr q > ruční volba uložená v prohlížeči > odhad podle zařízení (a po startu rychlý test plynulosti).
const QKEY = 'parkoviste-skola:quality';
const readStored = () => { try { return localStorage.getItem(QKEY); } catch (e) { return null; } };
let qSource = 'auto';
let quality;
// Telefon a tablet: vysoká kvalita potřebuje ~0,5 GB grafické paměti (ortofoto 4096², stíny, AO). Ruční volba se proto
// na dotykovém nebo malém zařízení neukládá (platí do zavření stránky) a dříve uložená se nepoužije: jinak by každá
// další návštěva startovala ve vysoké kvalitě a při nedostatku paměti by záložka padala opakovaně.
const mobileDevice = isTouch || isSmall;
const forgetStoredHigh = () => { try { if (localStorage.getItem(QKEY) === 'high') localStorage.removeItem(QKEY); } catch (e) { /* soukromý režim */ } };
if (['high', 'low'].includes(P.get('q'))) { quality = P.get('q'); qSource = 'url'; }
else if (readStored() === 'low' || (readStored() === 'high' && !mobileDevice)) { quality = readStored(); qSource = 'stored'; }
else {
  if (readStored() === 'high') forgetStoredHigh();
  quality = mobileDevice ? 'low' : 'high';
}

window.__ready = false;

// Parametr data= smí ukazovat jen na adresář uvnitř webu (jinak by šlo pod hlavičkou stránky ukázat
// cizí data); stub= (pracovní stavitelé) jen při lokálním vývoji.
const LOCAL_HOST = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);
function safeDataDir(v) {
  if (!v) return 'data/';
  if (/^[a-z0-9_-]+(\/[a-z0-9_-]+)*\/?$/i.test(v)) return v;
  console.warn('Parametr data= musí být adresář uvnitř webu (např. data/), použiji data/.');
  return 'data/';
}

// ---------- souřadnice ----------
const toWorld = (x, y, h) => new THREE.Vector3(x, h, -y);
const ground = (x, y) => getH(x, y);

// ---------- předvolby kamer ----------
// Silnice III/2911: osa ≈ c(s) = [9.97, -11.48] + s · [0.755, 0.656] (z ortofota), s roste k Dolní Řasnici.
// off = kolmá vzdálenost od osy, kladná směrem ke škole. Pro orientaci (s, off):
// vchod do školy (dveře) ≈ (25,4; 13,2), průčelí školy s 8,9–38,1 na off 13,2, zadní líc off 24,3,
// sportovní hřiště s −4,6…13,1 / off 29,8…38,7, hrana asfaltu u školy off ≈ 2,5.
const RD = [0.755, 0.656], RN = [-0.656, 0.755];
const road = (s, off = 0) => [9.97 + s * RD[0] + off * RN[0], -11.48 + s * RD[1] + off * RN[1]];
const R = (s, off, z) => [...road(s, off), z];
const S_DOOR = 25.4;             // osa vstupu do školy
const fwd = (p, dir, d) => [p[0] + dir[0] * d, p[1] + dir[1] * d];
const r2 = (a) => a.map((v) => Math.round(v * 100) / 100);

// Pořadí, ve kterém se kamera pro aktivní variantu hledá (viz resolvePreset):
// 1. data varianty meta.cameras[id] = { pos, target, fov } (lokální souřadnice jako __app.look),
// 2. byVariant v předvolbě (jádro), 3. dynamický výpočet z prvků varianty, 4. pevná předvolba.
const PRESETS = {
  // od jihu přes louku: průčelí školy, hřiště, obě místa pro parkoviště, předprostor a přechod
  ptaci: {
    label: 'Ptačí pohled', pos: R(-10, -45, 48), target: R(18, 16, 0), fov: 45,
    // na výšku (mobil): podél osy silnice od JZ, škola a obě místa pro parkoviště vyplní obraz
    portrait: { pos: [-29.2, -24.3, 70], target: [11, 9, 0], fov: 60, fit: false },
  },
  plan: { label: 'Shora (plán)', pos: [6, 4.97, 165], target: [6, 5, 0], fov: 38 },
  // osa asfaltu leží ~0,8 m jihovýchodně od přímky road(); pravý jízdní pruh je ±1,6 m od osy.
  // Řidič stojí ~64 m před vstupem, aby značky u krajnice nezakrývaly výhled.
  frydlant: (() => {
    const p = road(-38, -2.4);
    return { label: 'Řidič od Frýdlantu', pos: [...p, 1.2], target: [...fwd(p, RD, 60), 1.0], fov: 55, eye: true };
  })(),
  rasnice: (() => {
    const p = road(73.7, 0.85);
    return { label: 'Řidič od Dolní Řasnice', pos: [...p, 1.2], target: [...fwd(p, [-RD[0], -RD[1]], 60), 1.0], fov: 55, eye: true };
  })(),
  // dítě na hraně chodníku u přechodu, dívá se přes vozovku (ve variantě s přechodem se poloha bere z jeho
  // značení; dnes přechod není, děti přecházejí v ústí vstupní cesty)
  prechod: {
    label: 'Z přechodu (dítě)', pos: R(S_DOOR, 3.4, 1.2), target: R(S_DOOR + 3, -9, 0.3), fov: 64, eye: true, dynamic: 'crossing',
    // v porovnání A/B: z protější krajnice mezi oběma přechody (A ~4 m vlevo, B ~4 m vpravo od osy vstupu)
    byVariant: { cmp: { pos: R(24.6, -8.8, 1.2), target: R(24.6, 6, 0.6), fov: 68 } },
  },
  // pohled na vstup do školy z protější krajnice: vozovka, přechod, předprostor, branka a dveře
  vchod: { label: 'Vstup do školy', pos: R(35, -5.6, 1.65), target: R(S_DOOR, 12.5, 1.6), fov: 58, eye: true },
  // ze severozápadní strany hřiště směrem k parkovišti varianty; parkoviště B je za budovou školy
  // a z hřiště ho vidět není, pohled proto míří na budovu, za kterou leží (popisek je ztlumený)
  hriste: {
    label: 'Ze sportovního hřiště', pos: [-14, 18, 1.65], target: [-3, -6, 0.6], fov: 62, eye: true,
    byVariant: { B: { pos: [-14, 18, 1.65], target: R(41, 9, 1.0), fov: 66 } },
  },
  // dnes parkoviště není: přehled obou míst, kde ho varianty navrhují (trávník Z od školy, sjezd na V)
  parkoviste: { label: 'Parkoviště', pos: R(18, -26, 18), target: R(18, 14, 0), fov: 60, dynamic: 'parking' },
  // chodec jde po levém okraji silnice (proti směru jízdy), plot zahrady je hned vedle
  chodec: (() => {
    const p = road(-12, 1.4);
    return { label: 'Chodec (procházka)', walk: true, pos: p, heading: 49, eye: 1.7, fov: 65 };
  })(),
};

// ---------- renderer ----------
const canvas = document.getElementById('c');
function earlyFatal(msg) {
  const el = document.getElementById('loading');
  if (!el) return;
  el.classList.add('error');
  const st = el.querySelector('.status');
  if (st) st.textContent = msg;
}
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
} catch (e) {
  earlyFatal('Prohlížeč nebo zařízení nepodporuje WebGL 2, bez kterého se 3D pohled nedá zobrazit. Zkuste aktuální Chrome, Firefox, Safari nebo Edge.');
  throw e;
}
// Softwarové vykreslování (bez GPU) zvládne jen nízkou kvalitu.
const gpuName = (() => {
  try {
    const gl = renderer.getContext();
    const ext = /firefox/i.test(navigator.userAgent) ? null : gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch (e) { return ''; }
})();
const softwareGL = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpuName);
if (qSource === 'auto' && softwareGL) quality = 'low';
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Neutral (Khronos PBR Neutral) drží sytost světlých omítek a trávy; ACES je proti fotkám místa odbarvoval.
// Jas scény se ladí intenzitou světel (js/sky.js, LOOK.calib), expozice zůstává 1.
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setClearColor(0xbfd3e6, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.3, 60000);
camera.position.copy(toWorld(-46, -88, 58));

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.52;
controls.screenSpacePanning = false;
controls.zoomToCursor = true;
controls.minDistance = 1.5;
controls.maxDistance = 320;   // model je jen škola a blízké okolí (terén za ~0,4 km mizí v oparu)
// ze spoda se dívat nedá (88° od svislice); předvolby z očí smí začít níž (js/camguard.js, rohatka)
controls.maxPolarAngle = THREE.MathUtils.degToRad(88);
controls.rotateSpeed = isTouch ? 0.43 : 0.5;
controls.panSpeed = 1;
controls.target.copy(toWorld(5, 6, 0));

// Kamera zůstává u školy: střed otáčení se drží v kruhu AREA_R kolem areálu a kamera se při
// posunu za okraj posune s ním. Obaluje controls.update() dřív než kolize, ty se tak řeší až po něm.
const AREA_C = toWorld(12, 6, 0), AREA_R = 170;
{
  const upd = controls.update.bind(controls);
  const d = new THREE.Vector3();
  controls.update = function (dt) {
    const r = upd(dt);
    d.set(controls.target.x - AREA_C.x, 0, controls.target.z - AREA_C.z);
    const L = d.length();
    if (L <= AREA_R) return r;
    d.multiplyScalar(1 - AREA_R / L);
    controls.target.sub(d);
    camera.position.sub(d);
    return true;
  };
}

// Kolize kamery s terénem a pevnými prvky (js/camguard.js): obaluje controls.update(), tělesa se doplní
// po načtení dat. Stav pro viditelnost těles: varianta (v porovnání obě vybrané varianty) a vrstva aut a lidí.
const collision = createCollisionWorld({ getH });
const camState = () => ({ v: (compare && compare.active) ? compare.pair : (app ? app.variant : '0'), life: !!(app && app.layers.life) });
const guard = createCamGuard({ camera, controls, world: collision, getH, state: camState });

let dirty = 3;
let idleTimer = 0;
let holdFrames = false;   // true: po přepnutí kvality se čeká na shadery (app.setQuality)
const requestRender = (n = 2) => { dirty = Math.max(dirty, n); };
controls.addEventListener('change', () => requestRender());
// Uživatel pohnul kamerou: předvolba se pak při změně varianty sama nepřepíná.
let camTouched = false;
let navigation = null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- postprocessing ----------
let pixelRatio = 1;
let sceneRT = null, postRT = null, gtao = null, outputPass = null;

function disposePost() {
  for (const o of [sceneRT, postRT]) if (o) { if (o.depthTexture) o.depthTexture.dispose(); o.dispose(); }
  if (gtao) gtao.dispose();
  if (outputPass) outputPass.dispose();
  sceneRT = postRT = gtao = outputPass = null;
}

function setupPost() {
  disposePost();
  if (quality !== 'high') return;
  const w = Math.max(1, Math.floor(canvas.clientWidth * pixelRatio));
  const h = Math.max(1, Math.floor(canvas.clientHeight * pixelRatio));
  const depth = new THREE.DepthTexture(w, h);
  depth.type = THREE.UnsignedIntType;
  sceneRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth, stencilBuffer: false });
  postRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false });
  gtao = new GTAOPass(scene, camera, Math.ceil(w / 2), Math.ceil(h / 2), { depthTexture: depth });
  gtao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 2.0, scale: 1.0, samples: 12, distanceFallOff: 1.0, screenSpaceRadius: false });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
  gtao.blendIntensity = 0.9;
  // AO jen v okolí školy: na vzdáleném terénu by hloubka z bufferu dělala pruhy
  gtao.setSceneClipBox(new THREE.Box3(new THREE.Vector3(-300, -80, -300), new THREE.Vector3(300, 150, 300)));
  outputPass = new OutputPass();
  outputPass.renderToScreen = true;
}

function resize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  pixelRatio = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  applyViewOffset();
  setupPost();
  if (app.labels) app.labels.setSize(w, h);
  requestRender();
  // otočení telefonu při chůzi: zorný úhel podle nového poměru stran (na výšku širší, na šířku jako předvolba)
  const wp = app.camId && PRESETS[app.camId];
  if (walk.active && wp && wp.walk) {
    camera.fov = fitAspect(wp).fov;
    camera.updateProjectionMatrix();
  }
  // otočení telefonu: předvolba na výšku / na šířku (jen když s kamerou uživatel nehýbal)
  if (app.refreshCamera) app.refreshCamera();
}

// Rozbalený panel zakrývá část obrazu: optický střed kamery se posune do volné části (setViewOffset), aby cíl
// předvolby nebyl pod panelem. Panel vlevo (desktop, telefon na šířku): střed vpravo od panelu. Panel dole přes
// celou šířku (telefon na výšku): střed nad panel; měřítko obrazu se nemění (camera.zoom vyrovná vyšší virtuální
// snímek). Posun se mění plynule (stepViewOffset ve smyčce). Obdélník panelu dostane i vrstva popisků
// (popisky pod panelem se skryjí).
const viewAspect = () => (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight);
const viewOff = { p: 0, q: 0, tp: 0, tq: 0 };   // p = šířka panelu vlevo, q = výška panelu dole (px); t* = cíl
function panelRectNow() {
  const el = document.getElementById('panel');
  if (!showUI || !el || el.offsetParent === null) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  const c = canvas.getBoundingClientRect();   // souřadnice vrstvy popisků = plátno
  return { el, l: r.left - c.left, t: r.top - c.top, r: r.right - c.left, b: r.bottom - c.top };
}
function applyViewOffset() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  const pr = panelRectNow();
  app.toolsRect = navigation?.bounds();
  app.panelRect = pr ? { l: pr.l, t: pr.t, r: pr.r, b: pr.b } : null;
  const open = pr && !pr.el.classList.contains('collapsed');
  const side = open && pr.l < w * 0.15 && pr.t < h * 0.3 && pr.r < w * 0.6 && pr.b - pr.t > h * 0.4;
  const bottom = open && !side && pr.l < w * 0.1 && pr.r > w * 0.9 && pr.t > h * 0.25 && pr.t < h * 0.85;
  viewOff.tp = side ? Math.round(pr.r) : 0;
  viewOff.tq = bottom ? Math.round(h - pr.t) : 0;
  app.viewInset = viewOff.tp;
  app.viewInsetBottom = viewOff.tq;
  // před startem a bez rozhraní hned, jinak plynule
  if (!app.ready || !showUI) { viewOff.p = viewOff.tp; viewOff.q = viewOff.tq; }
  setProjection(w, h);
  // porovnání: dělicí čára nesmí zůstat pod panelem (otočení telefonu, rozbalení panelu)
  if (app.layoutCompare) app.layoutCompare(true);
  requestRender();
}
function setProjection(w, h) {
  const p = Math.round(viewOff.p), q = Math.round(viewOff.q);
  camera.aspect = (w + p) / (h + q);
  camera.zoom = h / (h + q);
  navigation?.setCenter((w + p) / 2, (h - q) / 2);
  if (p || q) camera.setViewOffset(w + p, h + q, 0, q, w, h);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
function stepViewOffset(dt) {
  if (viewOff.p === viewOff.tp && viewOff.q === viewOff.tq) return false;
  const k = Math.min(1, dt * 11);
  for (const [c, t] of [['p', 'tp'], ['q', 'tq']]) {
    viewOff[c] += (viewOff[t] - viewOff[c]) * k;
    if (Math.abs(viewOff[t] - viewOff[c]) < 0.75) viewOff[c] = viewOff[t];
  }
  setProjection(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  return true;
}

// ---------- vykreslení ----------
function renderScene(scissor) {
  if (quality === 'high' && sceneRT) {
    if (scissor) {
      sceneRT.scissor.set(scissor.x * pixelRatio, 0, scissor.w * pixelRatio, sceneRT.height);
      sceneRT.scissorTest = true;
    } else {
      sceneRT.scissorTest = false;
    }
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(scene, camera);
    gtao.render(renderer, postRT, sceneRT);
    if (scissor) {
      renderer.setScissor(scissor.x, 0, scissor.w, canvas.clientHeight);
      renderer.setScissorTest(true);
    }
    outputPass.render(renderer, null, postRT);
    renderer.setScissorTest(false);
  } else {
    renderer.setRenderTarget(null);
    if (scissor) {
      renderer.setScissor(scissor.x, 0, scissor.w, canvas.clientHeight);
      renderer.setScissorTest(true);
    }
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
  }
}

// ---------- překlad shaderů ----------
// První vykreslení přeloží desítky shaderů; Safari to při první návštěvě dělá i několik sekund a stránka by mezitím
// stála na konci ukazatele. Hotové skupiny scény se proto předávají k překladu hned (renderer.compile): s rozšířením
// KHR_parallel_shader_compile (Safari, Chrome) se překládají na pozadí souběžně se stavbou dalších prvků a na zbytek
// se čeká s ukazatelem průběhu. Bez rozšíření se programy dokončí po jednom a mezi nimi se překreslí ukazatel.
const shaders = (() => {
  const parallel = !!renderer.extensions.get('KHR_parallel_shader_compile');
  const seen = new Set();
  let queue = [];
  function add(obj) {
    if (!obj) return;
    const rt = renderer.getRenderTarget();
    // stejný cíl jako při kreslení (u vysoké kvality HDR cíl s AO): jiný cíl mění tónování a barevný prostor
    // v shaderu a program by se v prvním snímku překládal znovu
    renderer.setRenderTarget(quality === 'high' && sceneRT ? sceneRT : null);
    try {
      for (const m of renderer.compile(obj, camera, scene)) {
        const p = renderer.properties.get(m).currentProgram;
        if (p && !seen.has(p)) { seen.add(p); queue.push(p); }
      }
    } catch (e) {
      console.warn('Předběžný překlad shaderů selhal, přeloží se při kreslení', e);
    } finally {
      renderer.setRenderTarget(rt);
    }
  }
  // Počká na všechny předané programy; onStep(hotovo, celkem). getUniforms() program dokončí (kontrola chyb
  // a čtení uniform jsou synchronní dotazy, bez rozšíření i samotný překlad).
  async function wait(onStep) {
    add(scene);   // změny po předání skupin (masky terénu, rozptyl ve stínu, skryté varianty)
    // vlastní seznam: souběžné čekání (přepnutí kvality během jiného) si programy nepřebírá
    let mine = queue;
    queue = [];
    const total = seen.size;
    let done = total - mine.length;
    const t0 = performance.now();
    onStep(done, total);
    while (mine.length) {
      const rest = [];
      let tick = performance.now();
      for (const p of mine) {
        if (parallel && !p.isReady()) { rest.push(p); continue; }
        try { p.getUniforms(); } catch (e) { /* chybu shaderu ohlásí three.js při kreslení */ }
        done++;
        if (performance.now() - tick > 60) {
          onStep(done, total);
          await new Promise((r) => setTimeout(r, 0));
          tick = performance.now();
        }
      }
      mine = rest;
      onStep(done, total);
      if (!mine.length) break;
      // pojistka: zbytek se dopřeloží při kreslení
      if (performance.now() - t0 > 60000) { console.warn('Překlad shaderů trvá příliš dlouho, pokračuji'); break; }
      await new Promise((r) => setTimeout(r, 30));
    }
    return { total, ms: Math.round(performance.now() - t0), parallel };
  }
  return { add, wait };
})();

// ---------- aplikace ----------
const app = {
  THREE, renderer, scene, camera, controls, getH, toWorld,
  quality, showUI, isTouch, gpu: gpuName, qualitySource: qSource,
  presets: PRESETS,
  variant: '0',
  layers: { labels: true, parcels: false, zones: false, life: true },
  data: {},
  ready: false,
  requestRender,
  setVariant: () => {},
  setCamera: () => {},
  look: () => {},
  setLayer: () => {},
  setCompare: () => {},
  setQuality: () => {},
  setEye: () => {},
  fps: 0,
  timing: {},
  camHeight: 0,
  viewInset: 0,
  panelRect: null,
  onPanelLayout: () => applyViewOffset(),
  onStateChange: () => syncURL(),
};
window.__app = app;

// Stav (varianta, pohled, porovnání) do adresy, aby šel poslat odkaz „B od vchodu“. Sám nepřidává
// ui= ani q= (patří zařízení, ne sdílenému pohledu); ostatní parametry z odkazu nechává. Až po startu.
function syncURL() {
  try { if (!finished || !showUI || !window.history || !history.replaceState) return; } catch (e) { return; }
  const q = new URLSearchParams(location.search);
  const put = (k, v) => (v ? q.set(k, v) : q.delete(k));
  put('v', app.variant && app.variant !== '0' ? app.variant : '');
  put('cam', app.camId && app.camId !== 'ptaci' ? app.camId : '');
  const cmpOn = !!(compare && compare.active);
  put('cmp', cmpOn ? (compare.pair === 'AB' ? '1' : compare.pair) : '');
  if (!cmpOn) q.delete('split');
  const qs = q.toString();
  const url = location.pathname + (qs ? '?' + qs : '') + location.hash;
  if (url !== location.pathname + location.search + location.hash) {
    try { history.replaceState(history.state, '', url); } catch (e) { /* např. file:// */ }
  }
}

// vrstvy z URL: lay=parcels,zones:0,...
if (P.get('lay')) {
  for (const part of P.get('lay').split(',')) {
    const [k, v] = part.split(':');
    if (k in app.layers) app.layers[k] = v !== '0';
  }
}

const sky = createSky(renderer, scene, quality);
app.sky = sky;

// ---------- pohyb kamery ----------
let flight = null;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Na výšku (mobil) je vodorovný záběr úzký: pohledy z výšky se odsunou dál od cíle a mírně rozšíří,
// pohledy z očí (eye) jen rozšíří, aby byl vidět zhruba stejný výsek jako na monitoru 16 : 10.
function fitAspect(p) {
  const a = viewAspect();
  if (!(a < 1.25) || p.fit === false) return p;
  const D = THREE.MathUtils.DEG2RAD;
  const fov0 = p.fov || 50;
  const tanH = Math.tan(fov0 / 2 * D) * 1.6;
  const want = 2 * Math.atan(tanH / a) / D;
  if (p.eye) return { ...p, fov: Math.min(76, Math.max(fov0, want)) };
  const fov = Math.min(60, Math.max(fov0, want));
  const k = Math.min(1.9, tanH / (Math.tan(fov / 2 * D) * a));
  if (k <= 1.001) return { ...p, fov };
  // strmější pohled shora, aby horní část úzkého displeje nevyplnil vzdálený horizont
  const t = p.target, kz = k * (p.pos[2] - t[2] > 10 ? 1.25 : 1);
  return { ...p, fov, pos: [t[0] + (p.pos[0] - t[0]) * k, t[1] + (p.pos[1] - t[1]) * k, t[2] + (p.pos[2] - t[2]) * kz] };
}

function presetWorld(p0) {
  const p = fitAspect(p0);
  const gp = ground(p.pos[0], p.pos[1]);
  const gt = ground(p.target[0], p.target[1]);
  return {
    pos: toWorld(p.pos[0], p.pos[1], gp + p.pos[2]),
    target: toWorld(p.target[0], p.target[1], gt + p.target[2]),
    fov: p.fov || 50,
  };
}

const clearanceOf = (p) => p.y - ground(p.x, -p.z);

// Zachytit právě zobrazený snímek i během přeletu. Na první pohyb nemusí uživatel čekat.
function interruptFlight() {
  camTouched = true;
  if (!flight) return;
  flight = null;
  controls.enabled = true;
  guard.reset();
}

function flyTo(dest, { instant = false, duration, arcRatio = .15 } = {}) {
  navigation?.stop();
  guard.stopMotion();
  dest = { ...dest, pos: dest.pos.clone() };
  guard.resolve(dest.pos);
  if (instant || reducedMotion.matches) {
    flight = null;
    controls.enabled = !walk.active;
    camera.position.copy(dest.pos);
    controls.target.copy(dest.target);
    camera.fov = dest.fov;
    camera.updateProjectionMatrix();
    guard.reset();
    controls.update();
    requestRender();
    return;
  }
  const dist = camera.position.distanceTo(dest.pos);
  // přelet obloukem nad terénem a budovami: oblouk se zvětší, kde by přímá dráha vedla terénem nebo tělesy
  const floor = Math.min(ORBIT_MIN_H, Math.max(0.3, clearanceOf(camera.position)), Math.max(0.3, clearanceOf(dest.pos)));
  const p0 = camera.position.clone();
  flight = {
    t: 0,
    dur: duration ?? Math.min(1.15, .45 + dist / 190),
    p0, t0: controls.target.clone(), f0: camera.fov,
    p1: dest.pos.clone(), t1: dest.target.clone(), f1: dest.fov,
    arc: guard.flightArc(p0, dest.pos, Math.min(60, dist * arcRatio), floor),
    floor, prev: p0.clone(),
  };
  controls.enabled = false;
}

function updateFlight(dt) {
  if (!flight) return false;
  flight.t += dt / flight.dur;
  const k = ease(Math.min(flight.t, 1));
  camera.position.lerpVectors(flight.p0, flight.p1, k);
  camera.position.y += Math.sin(Math.PI * k) * flight.arc;
  // pojistka: z minulé polohy klouzat po tělesech, držet nad terénem (oblouk by to měl zajistit sám)
  if (flight.t < 1) guard.guardFlight(flight.prev, camera.position, flight.floor);
  flight.prev.copy(camera.position);
  controls.target.lerpVectors(flight.t0, flight.t1, k);
  camera.fov = flight.f0 + (flight.f1 - flight.f0) * k;
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
  if (flight.t >= 1) {
    flight = null;
    controls.enabled = !walk.active;
    guard.reset();
    controls.update();
  }
  return true;
}

const walk = createWalk({
  camera, dom: canvas, getH: ground,
  onChange: () => requestRender(),
  onExit: () => { controls.enabled = true; app.ui && app.ui.onWalk(false); },
  // tlačítko ✕ na dotykové liště (na telefonu není Esc)
  onClose: () => app.setCamera('ptaci', { instant: false }),
});
app.walk = walk;
app.camGuard = guard;
app.collision = collision;
walk.setWorld(collision, camState);

// Přechod varianty (značení zebra): dítě stojí 0,6 m za jeho koncem na straně školy a dívá se přes
// vozovku, mírně doleva (k Dolní Řasnici), odkud jedou auta v bližším pruhu; zebra je v dolní části záběru.
function crossingPreset(p, v) {
  const d = VARIANTS.includes(v) ? app.data && app.data[v] : null;
  const z = d && (d.features || []).find((f) => f && f.kind === 'marking' && f.type === 'zebra' && Array.isArray(f.line) && f.line.length >= 2);
  if (!z) return null;
  const a = z.line[0], b = z.line[z.line.length - 1];
  const off = (q) => (q[0] - 9.97) * RN[0] + (q[1] + 11.48) * RN[1];
  const [near, far] = off(a) > off(b) ? [a, b] : [b, a];        // near = strana školy (SZ)
  const L = Math.hypot(far[0] - near[0], far[1] - near[1]) || 1;
  const u = [(far[0] - near[0]) / L, (far[1] - near[1]) / L];
  // u zebry v datech bývají lidé; dítě proto stojí u jejího okraje blíž k Dolní Řasnici, ne přímo za nimi
  const w = Number.isFinite(z.width) ? z.width : 3;
  const side = Math.max(0, w / 2 - 0.3);
  const pos = fwd(fwd(near, u, -0.8), RD, side);
  const t = fwd(fwd(far, u, 5), RD, side * 0.5 + 1);
  return { ...p, pos: [...r2(pos), 1.2], target: [...r2(t), 0.3], fov: 66 };
}

// Parkoviště varianty: šikmý pohled od jihozápadu (nad otevřeným dvorem sousedního
// pozemku) podél silnice na těžiště stání; od silnice ho zakrývá stromořadí.
function parkingPreset(p, v) {
  const d = VARIANTS.includes(v) ? app.data && app.data[v] : null;
  if (!d) return null;
  const re = /park|stall|stani|stání/i;
  let sx = 0, sy = 0, n = 0;
  for (const f of d.features || []) {
    if (!f || f.kind !== 'surface' || !Array.isArray(f.polygon) || !(re.test(f.id || '') || re.test(f.label || ''))) continue;
    for (const q of f.polygon) { sx += q[0]; sy += q[1]; n++; }
  }
  if (!n) return null;
  const t = [sx / n, sy / n];
  const pos = fwd(fwd(t, RN, 16), RD, -24);
  return { ...p, pos: [...r2(pos), 13], target: [...r2(fwd(t, RD, 4)), 0], fov: 52 };
}

const isXY = (a) => Array.isArray(a) && a.length >= 2 && a.slice(0, 3).every((q) => Number.isFinite(q));
// V porovnání je kamera společná: bere se byVariant.cmp, jinak neutrální předvolba současného stavu,
// která ukazuje obě místa.
const camVariant = () => ((compare && compare.active) ? 'cmp' : app.variant);

// Kamera `id` pro variantu v: data varianty → byVariant → dynamická → pevná (viz PRESETS).
function resolvePreset(id, v = camVariant()) {
  const p = PRESETS[id];
  if (!p || p.walk) return p || null;
  if (v === 'cmp') {
    // C je vpravo za stromy. V obou dvojicích míříme mezi parkoviště.
    if (compare?.pair.includes('C') && ['ptaci', 'parkoviste', 'plan'].includes(id)) {
      const close = compare.pair === 'BC';
      const [s, off] = close ? [50, 16] : [32, 16];
      const plan = id === 'plan';
      const portrait = viewAspect() < 0.8;
      const pos = plan ? R(s, off - .05, close ? 94 : 127)
        : R(s - 4, close ? -28 : -45, close ? 61 : 83);
      const fov = portrait ? (close ? 68 : 82) : (plan ? 43 : 51);
      return { ...p, pos, target: R(s, off, 0), fov,
        fit: !portrait, src: 'core-compare' };
    }
    if (p.byVariant && p.byVariant.cmp) return { ...p, ...p.byVariant.cmp, src: 'core-compare' };
    v = '0';
  }
  const d = v === '0' ? app.data && app.data.site : app.data && app.data[v];
  const def = d?.meta?.cameras?.[id];
  const portrait = def?.portrait && viewAspect() < .8;
  const mc = portrait ? def.portrait : def;
  if (mc && isXY(mc.pos) && isXY(mc.target)) {
    return {
      ...p, src: 'data', fit: portrait ? false : p.fit,
      pos: [mc.pos[0], mc.pos[1], Number.isFinite(mc.pos[2]) ? mc.pos[2] : p.pos[2]],
      target: [mc.target[0], mc.target[1], Number.isFinite(mc.target[2]) ? mc.target[2] : 0],
      fov: Number.isFinite(mc.fov) ? mc.fov : p.fov,
    };
  }
  if (p.byVariant && p.byVariant[v]) return { ...p, ...p.byVariant[v], src: 'core-variant' };
  const dyn = (p.dynamic === 'crossing' && crossingPreset(p, v)) || (p.dynamic === 'parking' && parkingPreset(p, v));
  if (dyn) return { ...dyn, src: 'dynamic' };
  if (p.portrait && viewAspect() < 0.8) return { ...p, ...p.portrait, src: 'portrait' };
  return { ...p, src: 'preset' };
}
app.resolvePreset = resolvePreset;
const camKey = (pp) => {
  const fitted = fitAspect(pp);
  return JSON.stringify([fitted.pos, fitted.target, fitted.fov]);
};
let lastCamKey = '';

app.setCamera = (id, opts = {}) => {
  const p = PRESETS[id];
  if (!p) { console.warn('Neznámá kamera', id); return false; }
  app.camId = id;
  camTouched = false;
  if (p.walk) {
    navigation?.stop();
    guard.stopMotion();
    flight = null;
    controls.enabled = false;
    walk.enter({ x: p.pos[0], y: p.pos[1], heading: p.heading, eye: opts.eye || walk.eye || p.eye, fov: fitAspect(p).fov });
    app.ui && app.ui.onWalk(true);
    requestRender();
    syncURL();
    return true;
  }
  if (walk.active) {
    // Při chůzi OrbitControls stojí. Začít přelet skutečným směrem pohledu chodce.
    camera.getWorldDirection(controls.target).multiplyScalar(5).add(camera.position);
    walk.exit(true);
  }
  controls.enabled = true;
  navigation?.preset(id);
  app.ui && app.ui.onWalk(false);
  const pp = resolvePreset(id);
  app.camPreset = pp;
  lastCamKey = camKey(pp);
  // z automatizace okamžitě, z UI plynulým přeletem ({ instant: false })
  flyTo(presetWorld(pp), { instant: opts.instant !== undefined ? !!opts.instant : true });
  app.ui && app.ui.refresh();
  syncURL();
  return true;
};

// Po změně varianty (nebo zapnutí porovnání) přeletět na předvolbu nové varianty, pokud s kamerou
// uživatel mezitím nehýbal a předvolba se pro novou variantu liší.
app.refreshCamera = () => {
  if (!app.camId || camTouched || walk.active) return false;
  const p = PRESETS[app.camId];
  if (!p || p.walk) return false;
  const pp = resolvePreset(app.camId);
  const k = camKey(pp);
  if (k === lastCamKey) return false;
  lastCamKey = k;
  app.camPreset = pp;
  flyTo(presetWorld(pp), { instant: !app.ready });
  return true;
};

// look([x, y, z], [x, y, z], fov): lokální souřadnice, z = výška nad terénem (m)
app.look = (pos, target, fov = camera.fov) => {
  if (walk.active) walk.exit(true);
  controls.enabled = true;
  app.camId = null;
  app.ui && app.ui.onWalk(false);
  flyTo(presetWorld({ pos, target, fov, fit: false }), { instant: true });
  syncURL();
  return true;
};

app.setEye = (h) => { walk.setEye(h); requestRender(); };

// ---------- smyčka ----------
const clock = new THREE.Timer();
let frames = 0;
let fpsAcc = 0, fpsN = 0;
let compare = null;
let labels = null;
let lastNear = -1;
const tmpV = new THREE.Vector3();

// Výšku nad terénem a kolize hlídá js/camguard.js (orbit, přelet) a js/walk.js (chůze); tady jen
// poslední pojistka a meze cíle.
function clampCamera() {
  if (walk.active) return;
  const gh = ground(camera.position.x, -camera.position.z);
  if (camera.position.y < gh + 0.3) {
    camera.position.y = gh + 0.3;
    app.camClampHits = (app.camClampHits || 0) + 1;
  }
  // nepouštět pohled daleko mimo podklady
  const lim = 2500;
  controls.target.x = THREE.MathUtils.clamp(controls.target.x, -lim, lim);
  controls.target.z = THREE.MathUtils.clamp(controls.target.z, -lim, lim);
}

function updateClipping() {
  const gh = ground(camera.position.x, -camera.position.z);
  const hAbove = Math.max(0.1, camera.position.y - gh);
  app.camHeight = hAbove;
  // near rovina nesmí uříznout terén pod kamerou ani blízkou fasádu, plot či auto (pak by bylo vidět skrz)
  const st = camState();
  const dSolid = collision.distance(camera.position, collision.mask(st.v), st.life, THREE.MathUtils.clamp(hAbove * 0.6, 2, 30));
  // rohy near roviny leží dál než její střed: koeficient podle zorného úhlu a poměru stran
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom, th = tv * camera.aspect;
  const corner = Math.sqrt(1 + tv * tv + th * th);
  const near = THREE.MathUtils.clamp(Math.min(hAbove * 0.22, dSolid * 0.45 / corner), 0.07, 12);
  if (Math.abs(near - lastNear) / Math.max(lastNear, 1e-3) > 0.04) {
    camera.near = near;
    camera.updateProjectionMatrix();
    lastNear = near;
  }
  if (app.grass) app.grass.update(camera, hAbove);
  const d = walk.active ? 140 : camera.position.distanceTo(controls.target);
  sky.setShadowDistance(THREE.MathUtils.clamp(d * 2.1 + 70, 110, 420));
}

function frame() {
  requestAnimationFrame(frame);
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.1);
  let moving = false;
  if (updateFlight(dt)) moving = true;
  if (stepViewOffset(dt)) moving = true;
  if (walk.active) { if (walk.update(dt)) moving = true; }
  else if (!flight && controls.enabled) {
    navigation?.stepZoom(dt);
    if (controls.update(dt)) moving = true;
    navigation?.sync();
  }
  if (moving) requestRender();
  idleTimer += dt;
  // Na klidu se nekreslí (šetří baterii). Dočtené textury si o překreslení řeknou samy (onLoad níž);
  // jen během jejich načítání se pro jistotu kreslí dvakrát za sekundu.
  if (dirty <= 0 && !(THREE.DefaultLoadingManager.isLoading && idleTimer >= 0.5)) return;
  // ztracený kontext WebGL: počkat na obnovu (dirty zůstává, po obnově se překreslí)
  if (ctxLost) return;
  // přepnutí kvality: shadery se ještě překládají, plátno drží poslední snímek (app.setQuality)
  if (holdFrames) return;
  idleTimer = 0;
  clampCamera();
  updateClipping();
  const t0 = performance.now();
  if (compare && compare.active) {
    compare.render((v, scissor) => { app.applyVariant(v); renderScene(scissor); });
  } else {
    renderScene(null);
  }
  if (labels) labels.update(scene, camera, compare && compare.active ? compare.labelMode() : null, { variant: app.variant, height: app.camHeight, block: app.panelRect, tools: app.toolsRect });
  const ms = performance.now() - t0;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { app.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
  app.lastFrameMs = ms;
  frames++;
  if (dirty > 0) dirty--;
}

// Jednoduchý benchmark pro testy: vykreslí n snímků synchronně a vrátí průměrný čas (ms).
app.bench = (n = 30) => {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  renderScene(null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    camera.position.x += 0.001 * (i % 2 ? 1 : -1);
    camera.updateMatrixWorld();
    renderScene(null);
  }
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const ms = (performance.now() - t0) / n;
  // počty za jeden snímek (všechny průchody včetně stínů)
  const auto = renderer.info.autoReset;
  renderer.info.autoReset = false;
  renderer.info.reset();
  renderScene(null);
  const calls = renderer.info.render.calls, triangles = renderer.info.render.triangles;
  renderer.info.autoReset = auto;
  return { ms: Math.round(ms * 10) / 10, fps: Math.round(1000 / ms), calls, triangles, w: canvas.width, h: canvas.height, quality, grass: !!(app.grass && app.grass.mesh.visible) };
};

// setQuality(q, { user: true }) = ruční volba z panelu, zapamatuje se pro příští návštěvu.
app.setQuality = (q, opts = {}) => {
  if (!['high', 'low'].includes(q)) return false;
  if (opts.user) {
    const temp = q === 'high' && mobileDevice;
    qSource = app.qualitySource = temp ? 'session' : 'user';
    try { if (temp) localStorage.removeItem(QKEY); else localStorage.setItem(QKEY, q); } catch (e) { /* soukromý režim */ }
    if (temp && q !== quality) app.ui && app.ui.toast('Vysoká kvalita je na telefonu náročná na paměť a baterii. Platí jen do zavření stránky; když se zobrazení zasekne nebo zčerná, přepněte na Nízkou.', 9000);
  }
  if (q === quality) { app.ui && app.ui.onQuality(q); return true; }
  quality = app.quality = q;
  sky.setQuality(q);
  if (app.terrain && app.terrain.setQuality) app.terrain.setQuality(q);
  if (app.grass) app.grass.setQuality(q);
  app.ui && app.ui.onQuality(q);
  if (!app.ready) { resize(); return true; }
  // Jiná kvalita = jiný cíl kreslení a stíny, tedy nové shadery (Safari je překládá i několik sekund). Přeloží
  // se na pozadí a plátno mezitím drží poslední snímek; nová velikost plátna a kreslení až potom.
  const token = ++qualityToken;
  holdFrames = true;
  if (q === 'high') setupPost();   // cíl kreslení vysoké kvality, pro který se shadery překládají
  shaders.add(scene);
  shaders.wait(() => {}).catch(() => {}).finally(() => {
    if (token !== qualityToken) return;   // mezitím další přepnutí
    holdFrames = false;
    resize();
  });
  return true;
};
let qualityToken = 0;

// Rychlý test plynulosti po startu: když vysoká kvalita běží pod ~24 snímků/s, přepne se na nízkou.
// Jen při automatické volbě (ne q= v adrese ani ruční volba); ?autoq=1 test vynutí (pro kontrolu).
function autoQualityTest() {
  const force = P.get('autoq') === '1';
  if (!force && (qSource !== 'auto' || quality !== 'high' || !showUI)) {
    app.autoQuality = { tested: false, source: qSource, quality };
    return;
  }
  if (document.hidden) {
    document.addEventListener('visibilitychange', () => setTimeout(autoQualityTest, 600), { once: true });
    return;
  }
  const dts = [];
  let last = 0;
  const t0 = performance.now();
  const tick = (now) => {
    if (last) dts.push(now - last);
    last = now;
    requestRender(2);
    if (now - t0 < 1800 && dts.length < 150) { requestAnimationFrame(tick); return; }
    const s = dts.slice(2).sort((a, b) => a - b);
    const med = s.length ? s[Math.floor(s.length / 2)] : 0;
    const fps = med ? Math.round(1000 / med) : 0;
    const minFps = parseFloat(P.get('autoqmin')) || 24;   // autoqmin= jen pro kontrolu přepnutí
    const slow = fps > 0 && fps < minFps;
    app.autoQuality = { tested: true, fps, frames: s.length, switched: false, quality };
    if (slow && quality === 'high' && qSource === 'auto') {
      app.setQuality('low');
      app.autoQuality.switched = true;
      app.autoQuality.quality = 'low';
      app.ui && app.ui.toast('Zobrazení běželo trhaně, proto jsem přepnul na nízkou kvalitu. Změnit to jde v panelu.');
    }
  };
  requestAnimationFrame(tick);
}

// ---------- ztráta kontextu WebGL ----------
// Prohlížeč může kontext zrušit (nedostatek paměti, návrat aplikace z pozadí na telefonu, reset GPU). three.js ho
// obnoví a textury znovu nahraje samo; stránka ale kreslí jen na vyžádání, takže po obnově je potřeba překreslit.
// Obsah vykreslený jednou při startu je ale pryč: oblohu (odrazy, opar) umí jádro vykreslit znovu (sky.restore),
// atlas vzdálených stromů (builders, render target) ne – bez něj by zmizel les v pozadí. Když ve scéně takový
// obsah je, stránka se znovu načte a vrátí se do stejného stavu (varianta, porovnání a pohled jsou v adrese,
// poloha kamery a vrstvy se předají přes sessionStorage, viz restoreAfterReload).
let ctxLost = false;
const RKEY = 'parkoviste-skola:restore';
function bakedTexturesInScene() {
  let n = 0;
  const own = new Set([scene.environment, sky.skyCube, sky.skyEquirect].filter(Boolean));
  scene.traverse((o) => {
    if (n || !o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const k of ['map', 'alphaMap', 'emissiveMap', 'normalMap', 'roughnessMap', 'aoMap']) {
        const t = m && m[k];
        if (t && t.isRenderTargetTexture && !own.has(t)) { n++; return; }
      }
    }
  });
  return n > 0;
}
function reloadKeepingState() {
  try {
    const st = { t: Date.now(), layers: { ...app.layers }, camId: app.camId || null, touched: camTouched,
      pos: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov,
      walk: walk.active ? (() => {
        const d = camera.getWorldDirection(new THREE.Vector3());
        return { x: camera.position.x, y: -camera.position.z, heading: THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z)), eye: walk.eye };
      })() : null,
      collapsed: document.getElementById('panel') ? document.getElementById('panel').classList.contains('collapsed') : true,
      reloads: ((readRestore() || {}).reloads || 0) + 1 };
    sessionStorage.setItem(RKEY, JSON.stringify(st));
  } catch (e) { /* soukromý režim: načte se výchozí pohled */ }
  location.reload();
}
function readRestore() {
  try {
    const st = JSON.parse(sessionStorage.getItem(RKEY) || 'null');
    return st && Date.now() - st.t < 120000 ? st : null;
  } catch (e) { return null; }
}
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();               // bez toho by prohlížeč kontext neobnovil
  ctxLost = true;
  app.contextLost = (app.contextLost || 0) + 1;
  if (app.ui) app.ui.toast('Obnovuji 3D zobrazení…', 60000, 'ctx');
}, false);
canvas.addEventListener('webglcontextrestored', () => {
  ctxLost = false;
  // atlas stromů a podobný obsah jádro znovu nevykreslí: načíst stránku znovu (nejvýš jednou za 2 minuty,
  // aby se při opakované ztrátě kontextu stránka nenačítala dokola; pak zůstane obnova na místě)
  const prev = readRestore();
  if (app.ready && bakedTexturesInScene() && !(prev && prev.reloads >= 1)) {
    if (app.ui) app.ui.toast('Obnovuji 3D zobrazení…', 60000, 'ctx');
    reloadKeepingState();
    return;
  }
  try { sky.restore(); } catch (e) { console.error('Oblohu se po obnově kontextu nepodařilo překreslit', e); }
  // Na telefonu ve vysoké kvalitě bývá příčinou nedostatek paměti: dál v nízké (volba se zapomene).
  if (mobileDevice && quality === 'high') {
    forgetStoredHigh();
    qSource = app.qualitySource = 'auto';
    app.setQuality('low');
    app.ui && app.ui.toast('3D zobrazení je zpět, v nízké kvalitě: vysoká je pro toto zařízení náročná na paměť.', 8000);
  } else if (app.ui) app.ui.hideToast('ctx');
  requestRender(6);
}, false);
// návrat na záložku / do prohlížeče: překreslit (některé prohlížeče obsah plátna na pozadí zahodí)
document.addEventListener('visibilitychange', () => { if (!document.hidden) requestRender(3); });
window.addEventListener('pageshow', () => requestRender(3));

// ---------- start ----------
async function start() {
  const ui = initUI(app, { show: showUI });
  app.ui = ui;
  // Ukazatel jde jen dopředu (souběžné kroky hlásí každý svůj díl); pojistka níž hlídá, kdy se naposledy pohnul.
  let lastFrac = 0;
  app.lastProgressAt = performance.now();
  const progress = (f, label) => {
    lastFrac = Math.max(lastFrac, f);
    app.lastProgressAt = performance.now();
    ui.progress(lastFrac, label);
  };
  progress(0.02, 'Připravuji scénu…');
  const dataDir = safeDataDir(P.get('data'));
  const stub = P.get('stub') === '1' && LOCAL_HOST;
  // data a stavitele prvků stahovat hned, souběžně s terénem
  prefetchScene({ dataDir, stub });
  labels = new LabelLayer(document.getElementById('labels'));
  app.labels = labels;
  compare = createCompare(app, document.getElementById('viewport'));
  app.compare = compare;
  navigation = createNavigation(app, canvas, {
    flyTo, interruptFlight, inFlight: () => !!flight, reducedMotion,
    area: AREA_C, radius: AREA_R,
  });
  resize();
  window.addEventListener('resize', resize);

  // Terén se stahuje a mezitím se generují textury ploch použitých v datech (hlavní vlákno by jinak čekalo na síť).
  let tFrac = 0, tLabel = '', tDone = false, wFrac = 0, wText = '';
  const startProgress = () => {
    // dokud se stahuje terén, popisek patří jemu (textury posouvají jen lištu); pak texturám
    const label = tDone ? `Připravuji textury povrchů${wText ? ' (' + wText + ')' : ''}…` : tLabel;
    progress(0.03 + 0.3 * tFrac + 0.07 * wFrac, label);
  };
  warmSurfaceMaterials(app, {
    dataDir,
    onStep: (n, total) => {
      wFrac = total ? n / total : 1;
      wText = total && n < total ? `${n} z ${total}` : '';
      startProgress();
    },
  }).catch((e) => console.warn('Textury povrchů se nepodařilo připravit předem', e));

  let terrain;
  try {
    terrain = await createTerrain({
      renderer, quality, skyTexture: sky.skyEquirect, skyScale: sky.lightScale, skySat: sky.skySat, skyGain: sky.skyGain, skyPow: sky.skyPow,
      onProgress: (f, label) => { tFrac = f; tLabel = label; startProgress(); },
    });
    tDone = true;
  } catch (e) {
    console.error('Terén se nepodařilo načíst', e);
    ui.fatal('Terén se nepodařilo načíst. Zkuste stránku obnovit.');
    return;
  }
  app.terrain = terrain;
  scene.add(terrain.group);
  // ladění vzhledu za běhu (app.sky.setLook) musí převzít i opar terénu
  sky.onLook = () => { terrain.setLook({ skyScale: sky.lightScale, skySat: sky.skySat, skyGain: sky.skyGain, skyPow: sky.skyPow }); requestRender(3); };
  try {
    app.grass = createGrass({ terrain, quality });
    if (app.grass) scene.add(app.grass.mesh);
    terrain.onNearOrtho = (tex) => { if (app.grass) app.grass.setOrtho(tex); requestRender(); };
  } catch (e) {
    console.error('Stébla trávy se nepodařilo připravit', e);
    app.grass = null;
  }

  const startCam = PRESETS[P.get('cam')] ? P.get('cam') : 'ptaci';
  if (!PRESETS[startCam].walk) flyTo(presetWorld(PRESETS[startCam]), { instant: true });
  // Pojistka: když se načítání 40 s nepohne (zaseknutý soubor, chyba), ukázat, co je hotové. Pomalé, ale
  // postupující načítání nepřeruší.
  const watchdog = setInterval(() => {
    if (finished) { clearInterval(watchdog); return; }
    if (performance.now() - app.lastProgressAt > 40000) { clearInterval(watchdog); finish(true); }
  }, 2000);
  app.timing.terrainMs = Math.round(performance.now() - T0);
  // obloha, terén a tráva: shadery překládat už teď, během stavby prvků
  shaders.add(scene);

  try {
    await loadScene(app, {
      stub,
      dataDir,
      onProgress: (f, label) => progress(0.4 + f * 0.4, label),
      onShaders: (group) => shaders.add(group),
    });
  } catch (e) {
    console.error('Chyba při sestavení scény', e);
  }

  // svět kolizí kamery a chodce: budovy, zídky, ploty, auta, kmeny… ze všech stavů (js/camguard.js)
  try {
    collision.build(app.data, app.hiddenIn);
  } catch (e) {
    console.error('Kolize kamery se nepodařilo připravit', e);
  }
  app.timing.sceneMs = Math.round(performance.now() - T0);
  // popisky za budovami: zjednodušené hmoty budov ze site.json (stěny po okap, střecha jako komolý jehlan)
  try {
    labels.setOccluders(((app.data.site && app.data.site.features) || []).filter((f) => f && f.kind === 'building'), ground,
      (id) => !(app.hiddenIn && app.hiddenIn.has(id) && app.hiddenIn.get(id).has(app.variant)));
  } catch (e) {
    console.error('Zákryt popisků budovami se nepodařilo připravit', e);
  }
  if (!finished) {
    const sh = await shaders.wait((d, t) => progress(0.8 + 0.17 * (t ? d / t : 1), `Připravuji 3D grafiku (${d} z ${t})…`));
    app.timing.shaders = sh.total;
    app.timing.shaderWaitMs = sh.ms;
    app.timing.shaderParallel = sh.parallel;
  }
  app.timing.prepMs = Math.round(performance.now() - T0);
  finish();
}

// Po znovunačtení kvůli ztrátě kontextu WebGL (reloadKeepingState): vrstvy, panel a poloha kamery jako předtím.
function restoreAfterReload() {
  const st = readRestore();
  if (!st || !showUI) return;
  // záznam zůstává (kvůli počtu znovunačtení) jen do vypršení; poloha se použije jednou
  try { sessionStorage.setItem(RKEY, JSON.stringify({ ...st, pos: null, walk: null })); } catch (e) { /* nic */ }
  for (const [k, v] of Object.entries(st.layers || {})) if (k in app.layers && app.layers[k] !== v) app.setLayer(k, v);
  if (st.collapsed === false && app.ui && app.ui.setCollapsed) app.ui.setCollapsed(false);
  if (st.walk && PRESETS.chodec) {
    app.setCamera('chodec');
    walk.enter({ x: st.walk.x, y: st.walk.y, heading: st.walk.heading, eye: st.walk.eye, fov: camera.fov });
  } else if (Array.isArray(st.pos) && Array.isArray(st.target) && st.touched) {
    flyTo({ pos: new THREE.Vector3().fromArray(st.pos), target: new THREE.Vector3().fromArray(st.target), fov: st.fov || camera.fov }, { instant: true });
    camTouched = true;
  }
}

// Dokončení startu; volá se po načtení dat, nebo z pojistky, kdyby se načítání zaseklo.
let finished = false;
function finish(fromWatchdog = false) {
  if (finished) return;
  finished = true;
  const ui = app.ui;
  try {
    const v0 = P.get('v');
    app.setVariant(VARIANTS.includes(v0) ? v0 : '0');
    const pair = P.get('cmp') === '1' ? 'AB' : P.get('cmp');
    if (PAIRS.includes(pair)) app.setCompare(true, parseFloat(P.get('split')) || undefined, pair);
    const startCam = PRESETS[P.get('cam')] ? P.get('cam') : 'ptaci';
    app.setCamera(startCam, { instant: true });
    restoreAfterReload();
    ui.refresh();
    labels.refresh(scene);
    syncURL();
  } catch (e) {
    console.error('Chyba při dokončení startu', e);
  }
  if (fromWatchdog) console.error('Načítání scény trvá příliš dlouho, zobrazuji, co je hotové.');

  // První snímek ještě nahrává textury do grafiky a dopřekládá shadery stínů a AO: popisek se má ukázat dřív,
  // proto smyčka začne až o snímek později.
  ui.progress(0.98, 'Vykresluji první snímek…');
  const programsBefore = renderer.info.programs ? renderer.info.programs.length : 0;
  requestAnimationFrame(() => requestAnimationFrame(frame));
  // připraveno: data + ~10 vykreslených snímků + dočtené textury
  const mgr = THREE.DefaultLoadingManager;
  const t0 = performance.now();
  const waitReady = () => {
    const texBusy = mgr.isLoading === true;
    if ((frames >= 10 && !texBusy) || performance.now() - t0 > 20000) {
      requestRender(4);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        app.ready = true;
        window.__ready = true;
        app.timing.readyMs = Math.round(performance.now() - T0);
        app.timing.programsInFirstFrames = (renderer.info.programs ? renderer.info.programs.length : 0) - programsBefore;
        ui.progress(1, 'Hotovo');
        ui.hideLoading();
        setTimeout(autoQualityTest, 700);
      }));
    } else {
      requestRender(2);
      setTimeout(waitReady, 100);
    }
  };
  waitReady();
}

// stav načítání textur (TextureLoader bez vlastního manažeru)
(() => {
  const mgr = THREE.DefaultLoadingManager;
  const prevStart = mgr.onStart, prevLoad = mgr.onLoad;
  mgr.isLoading = false;
  mgr.onStart = (...a) => { mgr.isLoading = true; prevStart && prevStart(...a); };
  mgr.onLoad = (...a) => { mgr.isLoading = false; requestRender(3); prevLoad && prevLoad(...a); };
  mgr.onError = (url) => { console.warn('Nepodařilo se načíst', url); };
})();

window.addEventListener('error', (e) => console.error('Chyba:', e.message));
start();
