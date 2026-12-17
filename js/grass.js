// Stébla trávy u kamery: při pohledu z výšky očí je ortofoto (7 cm/px) rozmazané, proto se
// v okruhu ~25 m kolem kamery přidá řídký porost stébel. Stébla jsou pevně ve světě (pole se
// posouvá s kamerou po celých dlaždicích), barvu a hustotu berou z ortofota (jen tam, kde je
// zeleň), na zpevněných plochách návrhu nerostou a na „přetrávněných“ místech variant ano.
import * as THREE from 'three';
import { VEG_TINT, MEADOW } from './terrain.js';

const PATCH = 56;          // strana čtverce se stébly [m]
const FADE0 = 15, FADE1 = 26;
const MAX_CAM_H = 14;      // výš nad terénem se stébla nekreslí
const STRAW = new THREE.Color(0xb59a5e);   // slámové špičky (sRGB → lineární při použití)

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Dvě vrstvy: hustá malá dlaždice těsně u kamery a řidší velká do ~25 m.
const TIERS = [
  { size: 18, count: 80000, fade: [5.5, 8.5], w: [0.008, 0.016] },
  { size: PATCH, count: 110000, fade: [FADE0, FADE1], w: [0.006, 0.013] },
];

function makeGeometry() {
  const rnd = mulberry(20261217);
  const count = TIERS.reduce((a, t) => a + t.count, 0);
  const nV = count * 3;
  const pos = new Float32Array(nV * 3);       // x = strana (-1/0/+1), y = výška 0..1, z = vrstva
  const blade = new Float32Array(nV * 4);     // poloha v dlaždici, náhoda
  const shape = new Float32Array(nV * 4);     // natočení, sklon, výška, šířka
  let b = 0;
  TIERS.forEach((T, tier) => {
    const end = b + T.count;
    while (b < end) {
      // trs 2–5 stébel kolem společného středu
      const cx = rnd() * T.size, cz = rnd() * T.size;
      const n = 2 + Math.floor(rnd() * 4);
      const r1 = rnd(), r2 = rnd();
      for (let k = 0; k < n && b < end; k++, b++) {
        const a = rnd() * Math.PI * 2;
        const ox = cx + Math.cos(a) * rnd() * 0.06, oz = cz + Math.sin(a) * rnd() * 0.06;
        const yaw = rnd() * Math.PI * 2;
        const lean = 0.1 + rnd() * 0.5;
        const h = 0.05 + Math.pow(rnd(), 1.7) * 0.12;
        const w = T.w[0] + rnd() * (T.w[1] - T.w[0]);
        for (let v = 0; v < 3; v++) {
          const i = b * 3 + v;
          pos[i * 3] = v === 0 ? -1 : v === 1 ? 1 : 0;
          pos[i * 3 + 1] = v === 2 ? 1 : 0;
          pos[i * 3 + 2] = tier;
          blade.set([ox, oz, r1, r2], i * 4);
          shape.set([yaw, lean, h, w], i * 4);
        }
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // normála se počítá v shaderu; atribut musí existovat, jinak three zapne ploché stínování
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nV * 3), 3));
  g.setAttribute('aBlade', new THREE.BufferAttribute(blade, 4));
  g.setAttribute('aShape', new THREE.BufferAttribute(shape, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

export function createGrass({ terrain, quality }) {
  const grid = terrain.nearGrid;
  const ortho = terrain.nearOrtho;
  if (!grid || !ortho) return null;

  // výšky přesně jako síť terénu (stejná triangulace v shaderu)
  const hTex = new THREE.DataTexture(Float32Array.from(grid.h), grid.nx, grid.ny, THREE.RedFormat, THREE.FloatType);
  hTex.minFilter = hTex.magFilter = THREE.NearestFilter;
  hTex.generateMipmaps = false;
  hTex.needsUpdate = true;
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;

  const uniforms = {
    tH: { value: hTex },
    uGrid: { value: new THREE.Vector4(grid.x0, grid.y1, grid.res, 0) },
    uGridN: { value: new THREE.Vector2(grid.nx, grid.ny) },
    tOrthoG: { value: ortho },
    uBoxG: { value: new THREE.Vector4(grid.x0, grid.y0, grid.x1, grid.y1) },
    tPaved: { value: blank },
    tRegrass: { value: blank },
    uRegrassOn: { value: 0 },
    uGrassC: { value: (terrain.grassColor || new THREE.Color(0.06, 0.1, 0.03)).clone() },
    uFade: { value: new THREE.Vector2(FADE0, FADE1) },
    uMeadowC: { value: new THREE.Vector2(...MEADOW.c) },
    uMeadowD: { value: new THREE.Vector2(...MEADOW.d) },
    uMeadowOff: { value: new THREE.Vector2(...MEADOW.off) },
    uMeadowS: { value: new THREE.Vector2(...MEADOW.s) },
    uStraw: { value: STRAW.clone() },
  };

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const shadowCall = 'getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX )';
  const lightsChunk = THREE.ShaderChunk.lights_fragment_begin;
  const patchedLights = lightsChunk.includes(shadowCall)
    ? lightsChunk.replace(shadowCall, `mix( ${shadowCall}, 1.0, vGBaked )`)
    : lightsChunk;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
uniform sampler2D tH;
uniform vec4 uGrid;
uniform vec2 uGridN;
uniform sampler2D tOrthoG;
uniform vec4 uBoxG;
uniform sampler2D tPaved;
uniform sampler2D tRegrass;
uniform float uRegrassOn;
uniform vec3 uGrassC;
uniform vec2 uFade;
uniform vec2 uMeadowC;
uniform vec2 uMeadowD;
uniform vec2 uMeadowOff;
uniform vec2 uMeadowS;
uniform vec3 uStraw;
const vec3 VEG_TINT = vec3( ${VEG_TINT.map((v) => v.toFixed(3)).join(', ')} );
attribute vec4 aBlade;
attribute vec4 aShape;
varying vec3 vGColor;
varying float vGBaked;
float gH( ivec2 p ) {
  p = clamp( p, ivec2( 0 ), ivec2( uGridN ) - 1 );
  return texelFetch( tH, p, 0 ).r;
}
// stejná triangulace jako terén: buňka (a,b / c,d), úhlopříčka b–c
float terrainY( vec2 lp ) {
  float fx = ( lp.x - uGrid.x ) / uGrid.z;
  float fy = ( uGrid.y - lp.y ) / uGrid.z;
  vec2 c0 = floor( vec2( fx, fy ) );
  float u = fx - c0.x, v = fy - c0.y;
  ivec2 p = ivec2( c0 );
  float ha = gH( p ), hb = gH( p + ivec2( 1, 0 ) ), hc = gH( p + ivec2( 0, 1 ) ), hd = gH( p + ivec2( 1, 1 ) );
  if ( u + v <= 1.0 ) return ha + ( hb - ha ) * u + ( hc - ha ) * v;
  return hd + ( hc - hd ) * ( 1.0 - u ) + ( hb - hd ) * ( 1.0 - v );
}
` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `
  bool inner = position.z < 0.5;
  float S = inner ? ${TIERS[0].size.toFixed(1)} : ${TIERS[1].size.toFixed(1)};
  vec2 camXZ = cameraPosition.xz;
  vec2 wxz = camXZ + mod( aBlade.xy - camXZ + 0.5 * S, S ) - 0.5 * S;
  vec2 lp = vec2( wxz.x, - wxz.y );
  vec2 uvO = ( lp - uBoxG.xy ) / ( uBoxG.zw - uBoxG.xy );
  float inside = step( 0.0, uvO.x ) * step( uvO.x, 1.0 ) * step( 0.0, uvO.y ) * step( uvO.y, 1.0 );
  vec3 oc = textureLod( tOrthoG, uvO, 2.5 ).rgb;
  float lum = dot( oc, vec3( 0.2126, 0.7152, 0.0722 ) );
  float gr = oc.g / ( oc.r + oc.g + oc.b + 1e-4 );
  float dens = smoothstep( 0.35, 0.42, gr ) * smoothstep( 0.006, 0.02, lum );
  float rg = uRegrassOn * textureLod( tRegrass, uvO, 0.0 ).r;
  dens = max( dens, rg );
  dens *= 1.0 - smoothstep( 0.02, 0.2, textureLod( tPaved, uvO, 0.0 ).r );
  dens *= inside;
  float dist = length( wxz - camXZ );
  float fade = inner ? 1.0 - smoothstep( ${TIERS[0].fade[0].toFixed(1)}, ${TIERS[0].fade[1].toFixed(1)}, dist )
                     : 1.0 - smoothstep( uFade.x, uFade.y, dist );
  float keep = step( aBlade.z, dens * 1.15 - 0.05 );
  vec2 mq = lp - uMeadowC;
  float ms = dot( mq, uMeadowD ), mo = dot( mq, vec2( - uMeadowD.y, uMeadowD.x ) );
  float meadow = smoothstep( uMeadowOff.x, uMeadowOff.x + 4.0, mo ) * ( 1.0 - smoothstep( uMeadowOff.y - 3.0, uMeadowOff.y, mo ) )
               * smoothstep( uMeadowS.x, uMeadowS.x + 6.0, ms ) * ( 1.0 - smoothstep( uMeadowS.y - 6.0, uMeadowS.y, ms ) ) * ( 1.0 - rg );
  // výška trsu: krátký trávník 0,05–0,17 m, louka 0,4–0,7 m
  float hBase = mix( aShape.z, 0.4 + 0.3 * fract( aBlade.z * 13.7 + aBlade.w * 5.1 ), meadow );
  float hgt = hBase * fade * keep * ( 0.75 + 0.5 * aBlade.w );
  float yaw = aShape.x;
  vec2 dir = vec2( cos( yaw ), sin( yaw ) );
  vec2 side = vec2( - dir.y, dir.x );
  float t = position.y;
  vec3 objectNormal = normalize( vec3( dir.x * 0.35, 1.0, dir.y * 0.35 ) );
  vec3 bc = mix( oc * 1.1, uGrassC * ( 0.8 + 0.5 * aBlade.w ), rg ) * VEG_TINT;
  bc *= 0.78 + 0.5 * fract( aBlade.z * 7.31 + aBlade.w * 3.7 );
  vGColor = mix( bc * 0.8, bc * vec3( 1.14, 1.12, 0.84 ), t );
  // louka: vyšší trsy (0,4–0,7 m) se slámovými špičkami
  if ( meadow > 0.001 ) vGColor = mix( vGColor, mix( bc * 0.9, uStraw * ( 0.75 + 0.4 * aBlade.w ), smoothstep( 0.25, 0.9, t ) ), meadow );
  vGBaked = 1.0 - smoothstep( 0.022, 0.075, mix( lum, 1.0, rg ) );
#ifdef USE_TANGENT
  vec3 objectTangent = vec3( 1.0, 0.0, 0.0 );
#endif`)
      .replace('#include <begin_vertex>', `
  vec3 transformed = vec3( wxz.x, terrainY( lp ) - 0.01, wxz.y );
  transformed.xz += side * position.x * aShape.w * ( 1.0 - t ) * step( 0.0001, hgt );
  transformed.xz += dir * aShape.y * hgt * t * t;
  transformed.y += hgt * t;`);
    shader.fragmentShader = 'varying vec3 vGColor;\nvarying float vGBaked;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vGColor;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize( vNormal );\n nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_begin>', patchedLights);
  };
  mat.customProgramCacheKey = () => 'grass-blades';

  const mesh = new THREE.Mesh(makeGeometry(), mat);
  mesh.name = 'grass-blades';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -5;
  mesh.userData.kind = 'grass';

  let q = quality;
  return {
    mesh,
    setQuality(v) { q = v; },
    setOrtho(tex) { if (tex) uniforms.tOrthoG.value = tex; },
    setPaved(tex) { uniforms.tPaved.value = tex || blank; },
    setRegrass(tex) { uniforms.tRegrass.value = tex || blank; uniforms.uRegrassOn.value = tex ? 1 : 0; },
    // viditelné jen v kvalitě „vysoká“ a u země
    update(camera, heightAboveGround) {
      mesh.visible = q === 'high' && heightAboveGround < MAX_CAM_H;
    },
  };
}
