// Obloha, slunce, IBL a barva oparu pro atmosférickou perspektivu.
// Slunce: azimut 135° (JV), výška 45°, aby stíny ve scéně seděly se stíny upečenými v ortofotu.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export const SUN_AZIMUTH = 135;
export const SUN_ELEVATION = 45;

// Směr ke slunci v three.js (X = východ, Y = nahoru, Z = jih).
export function sunDirection(az = SUN_AZIMUTH, el = SUN_ELEVATION) {
  const a = THREE.MathUtils.degToRad(az);
  const e = THREE.MathUtils.degToRad(el);
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)).normalize();
}

// Kruh, který pokrývá mapa stínů slunce (světové souřadnice; celý model z tools/orez.py i s korunami stromů).
const SHADOW_AREA = { x: 18, z: -12, r: 94 };

// Shader světel, ve kterém slunce v místech s váhou `weight` (0–1) nevrhá 3D stín: v ortofotu tam stín už je.
export function bakedShadowLights(weight) {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const call = /getShadow\( directionalShadowMap\[ i \][^;]*?vDirectionalShadowCoord\[ i \] \)/;
  if (!call.test(chunk)) console.warn('Neznámá verze shaderu světel three.js, stíny v ortofotu budou dvojité.');
  return chunk.replace(call, (c) => `mix( ${c}, 1.0, ${weight} )`);
}

const SKY_PARAMS = {
  turbidity: 4.2,
  rayleigh: 0.95,
  mieCoefficient: 0.0055,
  mieDirectionalG: 0.82,
  cloudCoverage: 0.32,
  cloudDensity: 0.55,
  cloudElevation: 0.55,
  cloudScale: 0.00018,
  time: 41.0,
};

// Barvy světla a oblohy (lineární RGB) podle fotografií místa, viz createSky.
const LOOK = {
  calib: 1.1,                      // osvětlená vodorovná plocha s albedem a vyjde zhruba jako calib · a
  sun: [1.04, 0.99, 0.90],         // barva přímého slunce
  envK: 0.55,                      // podíl IBL z oblohy
  envTint: [1.05, 1.0, 0.9],       // barva IBL (× vyvážení bílé)
  envSat: 0.3,                     // sytost IBL: stín na fotkách je jen mírně modravý (B/R ≈ 1,3–1,5)
  hemiK: 16,                       // síla teplého rozptýleného světla (× 0,12 jasu oblohy)
  hemiSky: [0.95, 0.93, 0.88],     // odraz od zdí, stromů a trávy
  hemiGround: [0.55, 0.48, 0.32],
  skySat: 0.58,                    // sytost viditelné oblohy
  skyGain: 1.38,                   // jas viditelné oblohy u obzoru
  skyPow: 0.55,                    // < 1 zesvětlí tmavý zenit víc než obzor
}

// Úprava barvy oblohy (sdílená s oparem terénu v js/terrain.js, aby opar navazoval na obzor):
// Preethamova obloha je proti fotkám z místa přesycená a zenit je moc tmavý (skoro bez červené složky,
// působí jako noční nebo přes polarizační filtr). sat < 1 ji odbarví, pw < 1 zesvětlí tmavší zenit víc
// než světlý obzor, gain = jas u obzoru (jas 0,4 zůstane × gain).
export const SKY_GRADE_GLSL = `
vec3 skyGrade( vec3 c, float sat, float gain, float pw ) {
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, sat ), 0.0 );
  float lc = max( l, 1e-5 );
  return c * ( gain * 0.4 * pow( lc / 0.4, pw ) / lc );
}
`;

// Násobení barvy oblohy (vyvážení bílé pro IBL, měřítko jasu pro viditelnou oblohu) a úprava skyGrade.
function tintSky(sky, color, sat = 1, gain = 1, pw = 1) {
  const mat = sky.material;
  if (!mat.uniforms.skyTint) {
    mat.uniforms.skyTint = { value: new THREE.Color(1, 1, 1) };
    mat.uniforms.uSkySat = { value: 1 };
    mat.uniforms.uSkyGain = { value: 1 };
    mat.uniforms.uSkyPow = { value: 1 };
    mat.fragmentShader = 'uniform vec3 skyTint;\nuniform float uSkySat;\nuniform float uSkyGain;\nuniform float uSkyPow;\n' + SKY_GRADE_GLSL +
      mat.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );',
        'gl_FragColor = vec4( skyGrade( texColor * skyTint, uSkySat, uSkyGain, uSkyPow ), 1.0 );');
    mat.needsUpdate = true;
  }
  mat.uniforms.skyTint.value.copy(color);
  mat.uniforms.uSkySat.value = sat;
  mat.uniforms.uSkyGain.value = gain;
  mat.uniforms.uSkyPow.value = pw;
}

function makeSky(sunDir, showSunDisc) {
  const sky = new Sky();
  sky.scale.setScalar(50000);
  sky.frustumCulled = false;
  const u = sky.material.uniforms;
  for (const [k, v] of Object.entries(SKY_PARAMS)) if (u[k]) u[k].value = v;
  u.sunPosition.value.copy(sunDir).multiplyScalar(10000);
  if (u.showSunDisc) u.showSunDisc.value = showSunDisc ? 1 : 0;
  sky.renderOrder = -1000;
  return sky;
}

// Obloha převedená do malé ekvirektangulární textury (azimut × výška). Slouží k měření jasu
// oblohy (kalibrace slunce) a jako barva oparu pro vzdálený terén. S `target` jen znovu vykreslí do
// existujícího cíle (po obnově kontextu WebGL), bez měření.
function cubeToEquirect(renderer, cubeTex, w = 128, h = 64, target = null) {
  const rt = target || new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
  });
  rt.texture.wrapS = THREE.RepeatWrapping;
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const mat = new THREE.ShaderMaterial({
    uniforms: { cube: { value: cubeTex } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform samplerCube cube; varying vec2 vUv;
      void main(){
        float az = vUv.x * 6.28318530718;
        float el = (vUv.y - 0.5) * 3.14159265359;
        vec3 d = vec3(cos(el) * sin(az), sin(el), -cos(el) * cos(az));
        gl_FragColor = vec4(textureCube(cube, d).rgb, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const sc = new THREE.Scene();
  sc.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(sc, cam);
  renderer.setRenderTarget(prev);
  quad.geometry.dispose();
  mat.dispose();
  if (target) return { texture: rt.texture, rt, stats: null };
  let stats = null;
  try {
    const buf = new Uint16Array(w * h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    const f = THREE.DataUtils.fromHalfFloat;
    const avg = new THREE.Color(0, 0, 0), hor = new THREE.Color(0, 0, 0);
    let ws = 0, hn = 0;
    const sh = new THREE.SphericalHarmonics3(), dir = new THREE.Vector3(), basis = new Array(9), da = (2 * Math.PI / w) * (Math.PI / h);
    for (let y = 0; y < h; y++) {
      const el = ((y + 0.5) / h - 0.5) * Math.PI;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = f(buf[i]), g = f(buf[i + 1]), b = f(buf[i + 2]);
        if (!isFinite(r + g + b)) continue;
        const az = (x + 0.5) / w * 2 * Math.PI;
        dir.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
        THREE.SphericalHarmonics3.getBasisAt(dir, basis);
        for (let k = 0; k < 9; k++) {
          const f9 = basis[k] * da * Math.cos(el);
          sh.coefficients[k].x += r * f9; sh.coefficients[k].y += g * f9; sh.coefficients[k].z += b * f9;
        }
        if (el > 0) {
          const wgt = Math.sin(el) * Math.cos(el);
          avg.r += r * wgt; avg.g += g * wgt; avg.b += b * wgt; ws += wgt;
        }
        if (el > 0.01 && el < 0.08) { hor.r += r; hor.g += g; hor.b += b; hn++; }
      }
    }
    if (ws > 0) {
      avg.multiplyScalar(1 / ws);
      if (hn) hor.multiplyScalar(1 / hn);
      stats = { avg, horizon: hor, sh };
    }
  } catch (e) {
    console.warn('Měření oblohy selhalo', e);
  }
  return { texture: rt.texture, rt, stats };
}

export function createSky(renderer, scene, quality) {
  let low = quality === 'low';
  const sunDir = sunDirection();

  const sky = makeSky(sunDir, true);
  scene.add(sky);

  // Obloha bez slunečního disku pro IBL a opar (disk by dělal druhé slunce v odlescích).
  const envScene = new THREE.Scene();
  const envSky = makeSky(sunDir, false);
  envScene.add(envSky);

  const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cubeCam = new THREE.CubeCamera(1, 100000, cubeRT);
  cubeCam.update(renderer, envScene);

  const eq = cubeToEquirect(renderer, cubeRT.texture);
  const m = eq.stats || { avg: new THREE.Color(1.2, 1.5, 2.0), horizon: new THREE.Color(2.0, 2.2, 2.4) };
  const L = (m.avg.r * 0.2126 + m.avg.g * 0.7152 + m.avg.b * 0.0722);

  // Poměr přímé / difúzní složky jasného letního dne: přímé slunce dává na vodorovnou plochu
  // zhruba 3,3× víc světla než obloha. Stín pak vychází na ~ 1/4 osvětlené plochy, stejně jako
  // upečené stíny v ortofotu.
  const ratio = 3.3;
  const sinEl = Math.sin(THREE.MathUtils.degToRad(SUN_ELEVATION));
  const sunIrrH = ratio * Math.PI * L;
  const sunIntensity = sunIrrH / sinEl;

  // Vyvážení bílé jako u fotoaparátu: součet slunce + obloha na vodorovné ploše má být neutrální,
  // jinak modrá obloha zabarví celou scénu do modra. Viditelná obloha zůstává modrá.
  const sun0 = new THREE.Color(1.0, 0.955, 0.9);
  const illum = new THREE.Color(
    sun0.r * sunIrrH + Math.PI * m.avg.r,
    sun0.g * sunIrrH + Math.PI * m.avg.g,
    sun0.b * sunIrrH + Math.PI * m.avg.b);
  const lumI = illum.r * 0.2126 + illum.g * 0.7152 + illum.b * 0.0722;
  const WB_STRENGTH = 0.85;
  const wb = new THREE.Color(
    Math.pow(lumI / illum.r, WB_STRENGTH),
    Math.pow(lumI / illum.g, WB_STRENGTH),
    Math.pow(lumI / illum.b, WB_STRENGTH));
  const wbL = wb.r * 0.2126 + wb.g * 0.7152 + wb.b * 0.0722;
  wb.multiplyScalar(1 / wbL);

  // Ladění podle fotografií místa (panorama 6/2022): stín na asfaltu je na fotkách jen mírně modravý
  // (B/R ≈ 1,2–1,5), protože do něj svítí i odraz od trávy, zdí a stromů. Samotná modrá obloha by ho
  // zbarvila (B/R ≈ 3). Proto: IBL z oblohy slabší a teplejší, k tomu teplé rozptýlené světlo (hemi)
  // jako odraz od okolí. Viditelná obloha se odbarví a zesvětlí (viz tintSky).
  const look = { ...LOOK };
  const envTintOf = () => new THREE.Color(...look.envTint).multiply(wb);
  let envRT2 = null;
  // lost = po ztrátě kontextu WebGL: staré cíle patří zaniklému kontextu, neuvolňovat (jen zahodit)
  function rebuildEnv(lost = false) {
    tintSky(envSky, envTintOf(), look.envSat);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt2 = pm.fromScene(envScene, 0, 0.1, 100000);
    if (envRT2 && !lost) envRT2.dispose();
    envRT2 = rt2;
    scene.environment = rt2.texture;
    pm.dispose();
  }
  if (!low) rebuildEnv();

  const sunColor = new THREE.Color(...look.sun);
  // Model je malý a stojí: jedna mapa stínů přes celý výřez se spočítá jen při změně varianty nebo vrstvy
  // (js/main.js refreshShadows), ne v každém snímku. Dřív stíny dělaly dvě třetiny volání kreslení.
  const sun = new THREE.DirectionalLight(sunColor, sunIntensity);
  sun.target.position.set(SHADOW_AREA.x, 0, SHADOW_AREA.z);
  sun.position.copy(sunDir).multiplyScalar(160).add(sun.target.position);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.autoUpdate = false;
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_AREA.r, right: SHADOW_AREA.r,
    // kruh na zemi se do směru slunce promítne zploštělý, nahoře se přidá výška stromů a školy
    bottom: -SHADOW_AREA.r * sinEl - 4, top: SHADOW_AREA.r * sinEl + 22,
    near: 1, far: 320,
  });
  sun.shadow.bias = -0.00012;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2.2;
  scene.add(sun);

  // Doplňkové světlo: teplý odraz od okolí shora, od trávy a hlíny zespodu.
  const hemi = new THREE.HemisphereLight(new THREE.Color(...look.hemiSky), new THREE.Color(...look.hemiGround), 1);
  scene.add(hemi);

  // ---- nízká kvalita ----
  // Světlo oblohy jako devět čísel (sférické harmonické) místo čtení předfiltrované mapy v každém pixelu
  // a viditelná obloha jednou vykreslená do krychle místo počítání mraků v každém snímku.
  const probe = new THREE.LightProbe();
  let skyBox = null, skyRT = null;
  function updateProbe() {
    const et = envTintOf();
    probe.sh.copy(m.sh || new THREE.SphericalHarmonics3());
    for (const c of probe.sh.coefficients) {
      c.x *= et.r; c.y *= et.g; c.z *= et.b;
      const l = c.x * 0.2126 + c.y * 0.7152 + c.z * 0.0722;
      c.set(l + (c.x - l) * look.envSat, l + (c.y - l) * look.envSat, l + (c.z - l) * look.envSat);
    }
    probe.intensity = lightScale * look.envK;
  }
  function bakeSky() {
    if (!skyBox) {
      skyRT = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
      skyBox = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
        name: 'sky-baked', side: THREE.BackSide, depthWrite: false, uniforms: { cube: { value: skyRT.texture } },
        vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = ( projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ) ).xyww; }',
        fragmentShader: `uniform samplerCube cube; varying vec3 vD;
void main() {
  gl_FragColor = vec4( textureCube( cube, vD ).rgb, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      }));
      skyBox.frustumCulled = false;
      // až po neprůhledných prvcích: obloha se nepočítá tam, kde ji zakrývají
      skyBox.renderOrder = 1000;
    }
    const sc = new THREE.Scene();
    const visible = sky.visible;
    sky.visible = true;
    sc.add(sky);
    new THREE.CubeCamera(1, 100000, skyRT).update(renderer, sc);
    scene.add(sky, skyBox);
    sky.visible = visible;
  }

  // Měřítko světel: osvětlená vodorovná plocha s albedem a se po tónování (Neutral, který střední tóny
  // o kousek ztmaví) zobrazí zhruba jako a (ortofoto sedí samo se sebou). Škáluje se světlo, ne expozice, aby neosvětlené materiály (překryvy, čáry)
  // měly svou nominální barvu. Počítá se ze součtu slunce + obloha (IBL) + hemi na vodorovné ploše.
  let lightScale = 1;
  function applyLook() {
    const et = envTintOf();
    const hemiI = L * 0.12 * look.hemiK;
    const ea = new THREE.Color(m.avg.r * et.r, m.avg.g * et.g, m.avg.b * et.b);
    const eaL = ea.r * 0.2126 + ea.g * 0.7152 + ea.b * 0.0722;
    ea.setRGB(eaL + (ea.r - eaL) * look.envSat, eaL + (ea.g - eaL) * look.envSat, eaL + (ea.b - eaL) * look.envSat);
    const tot = new THREE.Color(
      look.sun[0] * sunIrrH + Math.PI * ea.r * look.envK + look.hemiSky[0] * hemiI,
      look.sun[1] * sunIrrH + Math.PI * ea.g * look.envK + look.hemiSky[1] * hemiI,
      look.sun[2] * sunIrrH + Math.PI * ea.b * look.envK + look.hemiSky[2] * hemiI);
    const lumT = tot.r * 0.2126 + tot.g * 0.7152 + tot.b * 0.0722;
    lightScale = look.calib / (lumT / Math.PI);
    sun.color.setRGB(...look.sun);
    sun.intensity = sunIntensity * lightScale;
    hemi.color.setRGB(...look.hemiSky);
    hemi.groundColor.setRGB(...look.hemiGround);
    hemi.intensity = hemiI * lightScale;
    scene.environmentIntensity = lightScale * look.envK;
    updateProbe();
    tintSky(sky, new THREE.Color(lightScale, lightScale, lightScale), look.skySat, look.skyGain, look.skyPow);
    if (low && skyBox) bakeSky();
    if (api) {
      api.lightScale = lightScale;
      if (api.onLook) api.onLook();
    }
  }
  let api = null;
  applyLook();

  function setQuality(q) {
    low = q === 'low';
    const size = Math.min(4096, renderer.capabilities.maxTextureSize);
    sun.shadow.mapSize.set(size, size);
    sun.shadow.radius = 2.2;
    if (low) {
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      bakeSky();
      scene.environment = null;
      scene.add(probe);
    }
    sky.visible = !low;
  }
  setQuality(quality);

  api = {
    sky, sun, hemi, sunDir,
    skyCube: cubeRT.texture,
    skyEquirect: eq.texture,
    skyLuminance: L,
    skyAvg: m.avg,
    whiteBalance: wb,
    lightScale,
    // odbarvení a zesílení viditelné oblohy; opar terénu ho musí použít také, aby navazoval na obzor
    get skySat() { return look.skySat; },
    get skyGain() { return look.skyGain; },
    get skyPow() { return look.skyPow; },
    horizonColor: m.horizon,
    look,
    // odraz oblohy pro sklo a lak v nízké kvalitě (js/lite.js)
    get reflection() { return skyRT && skyRT.texture; },
    // ladění vzhledu za běhu (kontrola proti fotkám): setLook({ envK, hemiK, skySat, ... })
    setLook(p = {}) {
      const envChanged = (p.envTint && String(p.envTint) !== String(look.envTint)) || (p.envSat !== undefined && p.envSat !== look.envSat);
      Object.assign(look, p);
      if (envChanged && !low) rebuildEnv();
      applyLook();
      return { ...look, lightScale };
    },
    setQuality,
    // Po obnově kontextu WebGL: obsah vykreslený při startu (obloha pro odrazy, krychle a ekvirektangulární
    // obloha pro opar terénu) je pryč, vykreslit znovu do stejných cílů (terén drží odkaz na skyEquirect).
    restore() {
      cubeCam.update(renderer, envScene);
      cubeToEquirect(renderer, cubeRT.texture, eq.rt.width, eq.rt.height, eq.rt);
      if (low) bakeSky(); else rebuildEnv(true);
    },
  };
  return api;
}
