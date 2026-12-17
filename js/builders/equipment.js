// Mobiliář a technické prvky (hřiště, lavičky, sloupy, trafostanice, meteostanice …). Předek = −Z.
import * as THREE from 'three';
import { getMaterial, makeCanvas, canvasTex, getSurfaceMaterial, isGalvanized } from '../materials.js';
import { H, DEG, M, Parts, box, cyl, sphere, torus, cylBetween, boxBetween, mergeGeometries } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const MATS = () => ({
  galv: getMaterial('galvanized'), steel: getMaterial('steel-dark'), wood: getMaterial('wood', '#b98d5c'), woodDark: getMaterial('wood', '#7a5434'),
  concrete: getMaterial('concrete'), white: getMaterial('paint', '#f2f2ee'), red: getMaterial('paint', '#c0392b'), blue: getMaterial('paint', '#2d64b3'),
  yellow: getMaterial('paint', '#e8b21b'), green: getMaterial('powder', 'RAL6005'), anth: getMaterial('powder', 'RAL7016'), black: getMaterial('plastic', '#1a1a1a'),
  orange: getMaterial('paint', '#e46f1a'), grey: getMaterial('sheet', '#8f9396'), rope: getMaterial('matte', '#c9b48a'), stainless: getMaterial('stainless'),
  net: netMaterial(), lampGlass: new THREE.MeshStandardMaterial({ color: 0xf4f6f8, emissive: 0x111111, roughness: 0.2 }), glassW: getMaterial('glass'),
  ceramic: getMaterial('paint', '#8b5a2b'), sand: getSurfaceMaterial('sand').top, plasticG: getMaterial('plastic', '#2c5233'), plasticGrey: getMaterial('plastic', '#6d7072'),
  roof: getMaterial('roof-metal', '#5a3a2a'),
  ttTop: getMaterial('concrete', '#3f8c87'), ttLine: getMaterial('paint', '#eef0ec'), concreteDark: getMaterial('concrete', '#b9b6ae'),
  boardFace: boardFaceMaterial(), woodBoard: getMaterial('wood', '#8a6640'), woodRoof: getMaterial('wood', '#5e4630'),
  signalHead: getMaterial('plastic', '#17181a'), signalBack: getMaterial('paint', '#111214'), signalRim: getMaterial('paint', '#f0c419'),
  lampAmber: new THREE.MeshStandardMaterial({ color: 0xe07a10, emissive: 0xff6a00, emissiveIntensity: 1.25, roughness: 0.2 }),
  lampRed: new THREE.MeshStandardMaterial({ color: 0xb01808, emissive: 0xff1800, emissiveIntensity: 1.3, roughness: 0.2 }),
  lampOff: getMaterial('plastic', '#3a3026'), cabinet: getMaterial('sheet', '#b9bcbe'),
});
let _mats = null;
function mats() { return _mats || (_mats = MATS()); }

let netMat = null;
function netMaterial() {
  if (netMat) return netMat;
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 3;
  for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(k * S / 8, 0); g.lineTo(k * S / 8, S); g.stroke(); g.beginPath(); g.moveTo(0, k * S / 8); g.lineTo(S, k * S / 8); g.stroke(); }
  const t = canvasTex(c, { repeat: true }); t.repeat.set(1 / 0.8, 1 / 0.8);
  netMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, alphaMap: t, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9 });
  return netMat;
}

// vývěska: korková deska s vyvěšenými listy (canvas, 1,6 × 1,0 m)
let boardMat = null;
function boardFaceMaterial() {
  if (boardMat) return boardMat;
  const W = 640, Hh = 400, c = makeCanvas(W, Hh), g = c.getContext('2d');
  const k = W / 1.6;
  g.fillStyle = '#a98a5f'; g.fillRect(0, 0, W, Hh);
  // korek
  let s = 7; const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  for (let i = 0; i < 9000; i++) { const v = 120 + rnd() * 60; g.fillStyle = `rgb(${v + 30},${v + 8},${v - 30})`; g.fillRect(rnd() * W, rnd() * Hh, 1.5, 1.5); }
  // listy A4 / A5 (bílé, světle žluté), šedé řádky textu, nadpis
  const sheets = [[0.08, 0.1, 0.3, 0.42, '#f4f3ee'], [0.44, 0.08, 0.21, 0.3, '#f6eeb8'], [0.72, 0.12, 0.3, 0.42, '#f2f2f0'], [1.1, 0.06, 0.42, 0.3, '#eef3f6'],
    [0.42, 0.5, 0.3, 0.42, '#f4f3ee'], [0.12, 0.6, 0.21, 0.3, '#e9f1e4'], [0.82, 0.6, 0.3, 0.32, '#f4f3ee'], [1.18, 0.46, 0.3, 0.42, '#f7e1d6']];
  for (const [x, y, w, h, col] of sheets) {
    const a = (rnd() - 0.5) * 0.05;
    g.save(); g.translate((x + w / 2) * k, (y + h / 2) * k); g.rotate(a);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(-w / 2 * k + 3, -h / 2 * k + 3, w * k, h * k);
    g.fillStyle = col; g.fillRect(-w / 2 * k, -h / 2 * k, w * k, h * k);
    g.fillStyle = '#3a3c40'; g.fillRect(-w / 2 * k + w * k * 0.12, -h / 2 * k + h * k * 0.08, w * k * 0.6, Math.max(3, h * k * 0.05));
    g.fillStyle = '#8a8c90';
    for (let ly = 0.2; ly < 0.9; ly += 0.06) g.fillRect(-w / 2 * k + w * k * 0.1, -h / 2 * k + h * k * ly, w * k * (0.55 + rnd() * 0.3), Math.max(1, h * k * 0.012));
    g.fillStyle = '#c0392b'; g.beginPath(); g.arc(0, -h / 2 * k + 6, 3.2, 0, 6.28); g.fill(); // připínáček
    g.restore();
  }
  boardMat = new THREE.MeshStandardMaterial({ map: canvasTex(c), roughness: 0.85 });
  return boardMat;
}
// text na šipce rozcestníku (bílé písmo na hnědé desce)
const arrowTexts = new Map();
function arrowTextMaterial(text) {
  const key = String(text || '');
  if (arrowTexts.has(key)) return arrowTexts.get(key);
  const W = 512, Hh = 96, c = makeCanvas(W, Hh), g = c.getContext('2d');
  g.fillStyle = '#5b3d22'; g.fillRect(0, 0, W, Hh);
  g.strokeStyle = '#e9dcc3'; g.lineWidth = 5; g.strokeRect(8, 8, W - 70, Hh - 16);
  if (key) {
    g.fillStyle = '#f1e7d2'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 54; g.font = `600 ${fs}px system-ui, "Segoe UI", Arial, sans-serif`;
    const w = g.measureText(key).width; if (w > W - 100) { fs *= (W - 100) / w; g.font = `600 ${fs}px system-ui, "Segoe UI", Arial, sans-serif`; }
    g.fillText(key, (W - 60) / 2, Hh / 2 + 2);
  } else {
    g.fillStyle = 'rgba(233,220,195,0.55)'; g.fillRect(40, Hh / 2 - 4, W - 170, 8);
  }
  const m = new THREE.MeshStandardMaterial({ map: canvasTex(c), roughness: 0.8 });
  arrowTexts.set(key, m);
  return m;
}
function arrowGeometry(L, h, d) {
  const sh = new THREE.Shape();
  sh.moveTo(0, -h / 2); sh.lineTo(L - h * 0.7, -h / 2); sh.lineTo(L, 0); sh.lineTo(L - h * 0.7, h / 2); sh.lineTo(0, h / 2); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  // UV v metrech (dřevo)
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i));
  return g;
}

// rovinný panel s UV v metrech (pro sítě)
function plane(w, h) { const g = new THREE.PlaneGeometry(w, h); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h); return g; }

const builders = {
  basket(P, s) { // basketbalový koš: sloup, výložník, deska, obroučka
    const h = s[2] || 3.05;
    P.add('galv', cyl(0.06, 0.07, h + 0.9, 12), M(0, (h + 0.9) / 2 - 0.4, 0.9));
    P.add('galv', box(0.08, 0.08, 0.9), M(0, h + 0.3, 0.45));
    P.add('white', box(1.8, 1.05, 0.03), M(0, h + 0.4, 0));
    P.add('red', box(0.59, 0.05, 0.035), M(0, h + 0.18, -0.002));
    P.add('red', box(0.05, 0.45, 0.035), M(-0.27, h + 0.38, -0.002)); P.add('red', box(0.05, 0.45, 0.035), M(0.27, h + 0.38, -0.002));
    P.add('red', box(0.59, 0.05, 0.035), M(0, h + 0.58, -0.002));
    P.add('orange', torus(0.23, 0.01, 6, 24), M(0, h, -0.27, 0, Math.PI / 2));
    const net = new THREE.CylinderGeometry(0.23, 0.15, 0.4, 12, 1, true);
    P.add('net', net, M(0, h - 0.2, -0.27));
  },
  goal(P, s) { // malá branka 3 × 2 m s hloubkou 1 m
    const w = s[0] || 3, h = s[2] || 2, d = s[1] || 1;
    for (const x of [-w / 2, w / 2]) P.add('white', cyl(0.04, 0.04, h, 10), M(x, h / 2, 0));
    P.add('white', cyl(0.04, 0.04, w, 10), M(0, h, 0, 0, 0, Math.PI / 2));
    for (const x of [-w / 2, w / 2]) { const [g, m] = cylBetween(V(x, h, 0), V(x, 0, d), 0.02, 8); P.add('galv', g, m); }
    P.add('galv', cyl(0.02, 0.02, w, 8), M(0, 0.02, d, 0, 0, Math.PI / 2));
    const back = plane(w, Math.hypot(h, d)); back.rotateX(Math.atan2(d, h)); P.add('net', back, M(0, h / 2, d / 2));
    for (const x of [-w / 2, w / 2]) { const sg = new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(0, h, 0), V(0, 0, d)]); sg.setIndex([0, 1, 2]); sg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, h, d, 0], 2)); sg.computeVertexNormals(); P.add('net', sg, M(x, 0, 0)); }
  },
  swing(P, s) { // dvojhoupačka, ocelový rám A
    const w = s[0] || 3.4, h = s[2] || 2.4;
    for (const x of [-w / 2, w / 2]) for (const z of [-0.8, 0.8]) { const [g, m] = cylBetween(V(x, 0, z), V(x, h, 0), 0.045, 10); P.add('green', g, m); }
    P.add('galv', cyl(0.055, 0.055, w + 0.2, 12), M(0, h, 0, 0, 0, Math.PI / 2));
    for (const x of [-0.6, 0.6]) {
      for (const dx of [-0.22, 0.22]) { const [g, m] = cylBetween(V(x + dx, h, 0), V(x + dx, 0.45, 0), 0.006, 4); P.add('galv', g, m); }
      P.add('black', box(0.46, 0.04, 0.18), M(x, 0.44, 0));
    }
  },
  slide(P, s) { // věž se skluzavkou
    const h = s[2] || 1.2;
    for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) P.add('wood', box(0.09, h + 1.3, 0.09), M(x, (h + 1.3) / 2, z));
    P.add('wood', box(1.1, 0.05, 1.1), M(0, h, 0));
    const roof = new THREE.ConeGeometry(0.95, 0.6, 4); roof.rotateY(Math.PI / 4); P.add('red', roof, M(0, h + 1.6, 0));
    // skluz
    const len = h / Math.sin(32 * DEG);
    const sl = new THREE.BoxGeometry(0.5, 0.02, len); P.add('stainless', sl, M(0, h / 2 + 0.05, -0.55 - len * Math.cos(32 * DEG) / 2, 0, -32 * DEG));
    for (const x of [-0.27, 0.27]) P.add('yellow', box(0.03, 0.15, len), M(x, h / 2 + 0.12, -0.55 - len * Math.cos(32 * DEG) / 2, 0, -32 * DEG));
    // žebřík
    for (const x of [-0.25, 0.25]) { const [g, m] = cylBetween(V(x, 0, 1.1), V(x, h, 0.55), 0.03, 8); P.add('wood', g, m); }
    for (let k = 1; k < 5; k++) { const t = k / 5; P.add('wood', cyl(0.018, 0.018, 0.5, 6), M(0, h * t, 1.1 - 0.55 * t, 0, 0, Math.PI / 2)); }
    for (const z of [-0.55, 0.55]) P.add('wood', box(1.1, 0.08, 0.04), M(0, h + 0.6, z));
  },
  climber(P, s) { // kopule z oblouků
    const R = (s[0] || 2.4) / 2;
    for (let k = 0; k < 4; k++) P.add('red', torus(R, 0.025, 6, 24, Math.PI), M(0, 0, 0, k * Math.PI / 4));
    for (const y of [0.5, 1.0]) { const rr = Math.sqrt(R * R - y * y); P.add('blue', torus(rr, 0.022, 6, 28), M(0, y, 0, 0, Math.PI / 2)); }
  },
  sandbox(P, s) {
    const w = s[0] || 3, d = s[1] || 3;
    for (const [x, z, l, rot] of [[0, -d / 2, w, 0], [0, d / 2, w, 0], [-w / 2, 0, d, Math.PI / 2], [w / 2, 0, d, Math.PI / 2]]) P.add('wood', box(l + 0.12, 0.3, 0.12), M(x, 0.1, z, rot));
    const sand = new THREE.PlaneGeometry(w - 0.1, d - 0.1, 8, 8); const p = sand.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 2.1) * Math.cos(p.getY(i) * 1.7) * 0.03);
    sand.computeVertexNormals(); const uv = sand.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * d);
    P.add('sand', sand, M(0, 0.17, 0, 0, -Math.PI / 2));
  },
  bench(P, s) { // lavička: litinové/ocelové nohy, dřevěné latě
    const w = s[0] || 1.8;
    for (const x of [-w / 2 + 0.15, w / 2 - 0.15]) {
      P.add('anth', box(0.05, 0.42, 0.06), M(x, 0.21, -0.18)); P.add('anth', box(0.05, 0.42, 0.06), M(x, 0.21, 0.2));
      P.add('anth', box(0.05, 0.05, 0.5), M(x, 0.42, 0)); P.add('anth', box(0.05, 0.5, 0.05), M(x, 0.65, 0.24, 0, -0.18));
      P.add('anth', box(0.05, 0.04, 0.4), M(x, 0.65, 0.02));
    }
    for (let k = 0; k < 4; k++) P.add('wood', box(w, 0.035, 0.095), M(0, 0.45, -0.17 + k * 0.11));
    for (let k = 0; k < 3; k++) P.add('wood', box(w, 0.095, 0.03), M(0, 0.56 + k * 0.12, 0.23 + k * 0.025, 0, -0.18));
  },
  bin(P) { // odpadkový koš na sloupku
    P.add('anth', cyl(0.03, 0.03, 1.0, 8), M(0, 0.5, 0.2));
    P.add('anth', cyl(0.2, 0.18, 0.6, 16, true), M(0, 0.75, 0));
    P.add('anth', cyl(0.21, 0.21, 0.04, 16), M(0, 1.06, 0));
    P.add('black', cyl(0.17, 0.17, 0.01, 12), M(0, 0.46, 0));
  },
  container(P, s) { // kontejner 1100 l
    const w = s[0] || 1.37, d = s[1] || 1.07, h = s[2] || 1.25;
    P.add('plasticG', box(w, h - 0.2, d), M(0, 0.2 + (h - 0.2) / 2, 0));
    P.add('plasticG', box(w + 0.04, 0.08, d + 0.06), M(0, h + 0.02, 0, 0, 0.06));
    for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) for (const z of [-d / 2 + 0.12, d / 2 - 0.12]) P.add('black', cyl(0.1, 0.1, 0.05, 12), M(x, 0.1, z, 0, 0, Math.PI / 2));
  },
  meteo(P) { // automatická stanice ČHMÚ: tmavě zelený sloup 2,5 m s ramenem, dva bílé válce (srážkoměr, čidlo), skříňka loggeru
    const pole = 'meteoPole';
    P.add('concrete', box(0.4, 0.12, 0.4), M(0, 0.02, 0)); // patka
    P.add(pole, cyl(0.05, 0.05, 2.5, 12), M(0, 1.25, 0));
    P.add(pole, cyl(0.055, 0.055, 0.02, 12), M(0, 2.5, 0));
    P.add(pole, box(1.2, 0.05, 0.05), M(0, 2.2, 0)); // příčné rameno
    for (const x of [-0.58, 0.58]) {
      P.add(pole, cyl(0.025, 0.025, 0.12, 8), M(x, 2.285, 0)); // krátký nosník
      P.add('meteoWhite', cyl(0.125, 0.125, 0.35, 20), M(x, 2.52, 0));
      P.add('meteoWhite', cyl(0.13, 0.13, 0.015, 20, true), M(x, 2.69, 0)); // okraj nálevky
    }
    P.add('meteoBox', box(0.3, 0.4, 0.15), M(0, 1.4, -0.13)); // skříňka loggeru
    P.add('meteoBox', box(0.32, 0.03, 0.17), M(0, 1.615, -0.13));
    P.add(pole, box(0.08, 0.06, 0.08), M(0, 1.3, -0.05));
    P.extra = { ...(P.extra || {}), meteoPole: getMaterial('powder', '#2f4a36'), meteoWhite: getMaterial('paint', '#eeeeea'), meteoBox: getMaterial('powder', '#d8d8d2') };
  },
  'pole-ts'(P, s, f) {
    if (f && f.style === 'portal') return tsPortal(P, s);
    return tsLattice(P, s);
  },
  pole(P, s, f) { // betonový sloup nn se závěsnými kabely (bez konzoly, podle panoramat 2022) a svítidlem VO
    const h = s[2] || 9;
    concretePole(P, 0, 0, h);
    // nosné svorky kabelů na straně odvrácené od heading (vedení běží kolmo na heading, po lokální ose X)
    for (const c of POLE_CABLES) {
      const y = h + c.dy;
      P.add('galv', box(0.05, 0.05, CABLE_OFF - 0.05), M(0, y + c.r + 0.03, (CABLE_OFF + 0.05) / 2)); // držák
      P.add('plasticGrey', box(0.16, 0.06, 0.07), M(0, y + 0.01, CABLE_OFF)); // svorka
    }
    if (f && f.lamp === false) return;
    const [g, m] = cylBetween(V(0, h - 2, 0), V(0, h - 1.4, -1.2), 0.03, 8); P.add('galv', g, m);
    P.add('anth', box(0.22, 0.08, 0.5), M(0, h - 1.42, -1.35)); P.add('lampGlass', box(0.18, 0.01, 0.4), M(0, h - 1.47, -1.35));
  },
  lamp(P, s) { // stožár VO s LED svítidlem
    const h = s[2] || 6;
    P.add('galv', cyl(0.045, 0.075, h, 12), M(0, h / 2, 0));
    const [g, m] = cylBetween(V(0, h - 0.1, 0), V(0, h + 0.05, -0.8), 0.03, 8); P.add('galv', g, m);
    P.add('anth', box(0.28, 0.07, 0.6), M(0, h + 0.06, -1.05, 0, 0.08)); P.add('lampGlass', box(0.24, 0.01, 0.5), M(0, h + 0.02, -1.05, 0, 0.08));
    P.add('anth', box(0.16, 0.25, 0.08), M(0, 1.1, -0.08));
  },
  bollard(P, s) {
    const h = s[2] || 0.9;
    P.add('anth', cyl(0.06, 0.06, h, 14), M(0, h / 2, 0));
    P.add('anth', sphere(0.06, 12, 6), M(0, h, 0));
    P.add('white', cyl(0.062, 0.062, 0.06, 14), M(0, h - 0.12, 0));
  },
  'bike-rack'(P, s) {
    const n = Math.max(1, Math.round((s[0] || 3) / 0.8));
    for (let k = 0; k < n; k++) {
      const x = -((n - 1) * 0.8) / 2 + k * 0.8;
      P.add('galv', torus(0.35, 0.024, 8, 20, Math.PI), M(x, 0.45, 0, Math.PI / 2));
      for (const z of [-0.35, 0.35]) P.add('galv', cyl(0.024, 0.024, 0.45, 8), M(x, 0.225, z));
    }
  },
  mailbox(P) { // poštovní schránka ČP
    P.add('galv', cyl(0.03, 0.03, 1.1, 8), M(0, 0.55, 0.05));
    P.add('orange', box(0.38, 0.48, 0.22), M(0, 1.25, -0.08));
    P.add('orange', cyl(0.19, 0.19, 0.22, 16, false, ), M(0, 1.49, -0.08, 0, Math.PI / 2));
    P.add('black', box(0.24, 0.02, 0.01), M(0, 1.36, -0.195));
  },
  'christmas-tree-spot'(P) { // pouzdro pro vánoční strom v betonovém prstenci
    P.add('concrete', cyl(0.4, 0.4, 0.1, 20), M(0, 0.02, 0));
    P.add('steel', cyl(0.25, 0.25, 0.02, 20), M(0, 0.075, 0));
  },
  signal(P, s, f) { // zpomalovací semafor: sloup, skříňka, jedno světlo (líc k −Z = heading)
    const h = s[2] || 3.5;
    P.add('galv', cyl(0.038, 0.038, h + 0.5, 12), M(0, (h + 0.5) / 2 - 0.5, 0));
    P.add('galv', cyl(0.042, 0.042, 0.02, 12), M(0, h, 0));
    // skříňka řízení na zadní straně sloupu
    P.add('cabinet', box(0.3, 0.46, 0.18), M(0, 1.45, 0.13));
    P.add('cabinet', box(0.32, 0.03, 0.2), M(0, 1.695, 0.13, 0, 0.12));
    for (const y of [1.3, 1.6]) P.add('galv', box(0.05, 0.04, 0.1), M(0, y, 0.05));
    // návěstidlo s kontrastní deskou (černá, žlutý lem) a stínítkem
    const yc = h - 0.35;
    P.add('signalRim', box(0.56, 0.62, 0.012), M(0, yc, -0.06));
    P.add('signalBack', box(0.5, 0.56, 0.014), M(0, yc, -0.068));
    P.add('signalHead', box(0.3, 0.34, 0.2), M(0, yc, -0.17));
    const lens = new THREE.CircleGeometry(0.1, 24); lens.rotateY(Math.PI);
    P.add((f && f.light === 'red') ? 'lampRed' : (f && f.light === 'off') ? 'lampOff' : 'lampAmber', lens, M(0, yc, -0.272));
    const visor = new THREE.CylinderGeometry(0.12, 0.12, 0.17, 16, 1, true, -Math.PI / 2, Math.PI); visor.rotateX(Math.PI / 2);
    P.add('signalHead', visor, M(0, yc + 0.01, -0.355));
    for (const y of [yc - 0.12, yc + 0.12]) P.add('galv', box(0.06, 0.05, 0.1), M(0, y, -0.03));
    // radar měřiče rychlosti nad návěstidlem
    P.add('cabinet', box(0.16, 0.12, 0.1), M(0, yc + 0.42, -0.08));
    P.add('signalHead', box(0.13, 0.09, 0.005), M(0, yc + 0.42, -0.133));
  },
  'table-tennis'(P, s, f) { // betonový stůl na stolní tenis 2,74 × 1,525 m, výška 0,76, betonová síťka
    const L = 2.74, W = 1.525, Hh = 0.76, t = 0.07;
    P.add('concreteDark', box(L, t, W), M(0, Hh - t / 2 - 0.004, 0));
    P.add('ttTop', box(L - 0.004, 0.006, W - 0.004), M(0, Hh - 0.003, 0));
    // bílé čáry: okraje 20 mm, střední čára 3 mm
    for (const z of [-W / 2 + 0.01, W / 2 - 0.01]) P.add('ttLine', box(L - 0.01, 0.002, 0.02), M(0, Hh + 0.001, z));
    for (const x of [-L / 2 + 0.01, L / 2 - 0.01]) P.add('ttLine', box(0.02, 0.002, W - 0.01), M(x, Hh + 0.001, 0));
    P.add('ttLine', box(L - 0.04, 0.002, 0.004), M(0, Hh + 0.0012, 0));
    // dvě betonové nohy s podstavou
    for (const x of [-0.85, 0.85]) {
      P.add('concreteDark', box(0.2, Hh - t, 1.0), M(x, (Hh - t) / 2, 0));
      P.add('concreteDark', box(0.34, 0.06, 1.12), M(x, 0.03, 0));
    }
    // síťka – betonová deska 152,5 mm, přesah přes šířku stolu
    P.add('concreteDark', box(0.04, 0.1525, W + 0.03), M(0, Hh + 0.076, 0));
  },
  board(P, s, f) { // dřevěná vývěska se stříškou ~1,6 × 1,0 m na dvou sloupcích (líc k −Z)
    const w = s[0] || 1.6, h = s[2] || 1.0, y0 = 0.95;
    for (const x of [-w / 2 - 0.08, w / 2 + 0.08]) P.add('woodDark', box(0.1, y0 + h + 0.75, 0.1), M(x, (y0 + h + 0.75) / 2 - 0.45, 0));
    P.add('woodBoard', box(w + 0.1, h + 0.1, 0.05), M(0, y0 + h / 2, 0.01));
    const face = new THREE.PlaneGeometry(w, h); face.rotateY(Math.PI);
    P.add('boardFace', face, M(0, y0 + h / 2, -0.016));
    // rám
    P.add('woodDark', box(w + 0.12, 0.05, 0.06), M(0, y0 + h + 0.04, -0.01)); P.add('woodDark', box(w + 0.12, 0.05, 0.06), M(0, y0 - 0.04, -0.01));
    for (const x of [-w / 2 - 0.035, w / 2 + 0.035]) P.add('woodDark', box(0.05, h + 0.12, 0.06), M(x, y0 + h / 2, -0.01));
    // sedlová stříška
    const ry = y0 + h + 0.3, rw = w + 0.5;
    for (const sd of [-1, 1]) P.add('woodRoof', box(rw, 0.025, 0.36), M(0, ry - 0.06, sd * 0.15, 0, sd * 0.55));
    P.add('woodDark', box(rw, 0.04, 0.04), M(0, ry + 0.03, 0));
    P.add('woodDark', box(w + 0.3, 0.12, 0.03), M(0, ry - 0.2, -0.04));
  },
  signpost(P, s, f) { // dřevěný rozcestník se 2–3 šipkami
    const h = s[2] || 2.4;
    P.add('woodDark', box(0.12, h + 0.5, 0.12), M(0, (h + 0.5) / 2 - 0.5, 0));
    const cap = new THREE.ConeGeometry(0.11, 0.16, 4); cap.rotateY(Math.PI / 4); P.add('woodDark', cap, M(0, h + 0.08, 0));
    P.add('woodDark', box(0.15, 0.04, 0.15), M(0, h - 0.01, 0));
    const arrows = (f && Array.isArray(f.arrows) && f.arrows.length) ? f.arrows.slice(0, 4) : [{ dir: 90 }, { dir: -90 }, { dir: 20 }];
    arrows.forEach((a, i) => {
      const ar = typeof a === 'string' ? { text: a, dir: i % 2 ? -90 : 90 } : a;
      const L = 0.8, bh = 0.15, d = 0.03, y = h - 0.2 - i * 0.22;
      // dir = azimut šipky relativně k heading (0 = ve směru heading, 90 = o 90° po směru hodin)
      const b = (ar.dir ?? (i % 2 ? -90 : 90)) * DEG;
      const m4 = M(0, y, 0, Math.PI / 2 - b);
      const g = arrowGeometry(L, bh, d); g.translate(0.07, 0, 0);
      P.add('woodBoard', g, m4);
      const key = 'arrow:' + (ar.text || '');
      if (!P.extra) P.extra = {};
      P.extra[key] = arrowTextMaterial(ar.text || '');
      const tw = L - bh * 0.55;
      for (const side of [1, -1]) {
        const pl = new THREE.PlaneGeometry(tw, bh * 0.82);
        if (side < 0) pl.rotateY(Math.PI); // rub: text se čte správně z druhé strany
        pl.translate(0.07 + tw / 2, 0, side * (d / 2 + 0.0015));
        P.add(key, pl, m4);
      }
    });
  },
  shed(P, s) { // zahradní domek s pultovou střechou
    const w = s[0] || 2.5, d = s[1] || 2, h = s[2] || 2.2;
    P.add('woodDark', box(w, h, d), M(0, h / 2, 0));
    P.add('wood', box(0.9, 1.85, 0.03), M(0, 0.95, -d / 2 - 0.01));
    const roof = box(w + 0.3, 0.06, d + 0.4); P.add('roof', roof, M(0, h + 0.18, 0, 0, Math.atan2(0.3, d)));
  },
};
// sloupová trafostanice na dvou betonových sloupech (style: 'portal')
function tsPortal(P, s) {
  const h = s[2] || 11;
  for (const x of [-0.75, 0.75]) concretePole(P, x, 0, h);
  P.add('galv', box(1.9, 0.12, 1.2), M(0, 3.6, 0)); // plošina
  P.add('galv', box(1.9, 0.08, 0.08), M(0, 3.5, -0.5)); P.add('galv', box(1.9, 0.08, 0.08), M(0, 3.5, 0.5));
  P.add('grey', box(1.0, 1.05, 0.65), M(0, 4.2, 0));
  for (let k = 0; k < 9; k++) P.add('grey', box(0.02, 0.85, 0.85), M(-0.44 + k * 0.11, 4.15, 0));
  P.add('grey', cyl(0.18, 0.18, 0.7, 12), M(0, 4.85, 0, 0, 0, Math.PI / 2));
  for (let k = -1; k <= 1; k++) { P.add('ceramic', cyl(0.04, 0.06, 0.35, 10), M(k * 0.3, 4.9, -0.15)); P.add('ceramic', cyl(0.03, 0.04, 0.18, 8), M(k * 0.25, 4.82, 0.2)); }
  for (const y of [h - 0.4, h - 1.6, 6.4]) {
    P.add('galv', box(2.6, 0.1, 0.1), M(0, y, 0));
    for (let k = -1; k <= 1; k++) { P.add('ceramic', cyl(0.05, 0.08, 0.3, 10), M(k * 1.0, y + 0.2, 0)); }
  }
  for (let k = -1; k <= 1; k++) { const [g, m] = cylBetween(V(k * 1.0, 6.55, 0), V(k * 0.3, 5.07, -0.15), 0.008, 4); P.add('black', g, m); }
  P.add('grey', box(0.8, 1.0, 0.35), M(0, 1.6, 0.3));
  P.add('black', cyl(0.05, 0.05, 1.2, 8), M(0.25, 2.8, 0.3));
}
// ocelový příhradový stožár (výchozí): 4 nohy z L 80, půdorys 1,2 × 1,2 m dole a 0,5 × 0,5 m nahoře, diagonály po 1 m,
// šedobéžový nátěr; transformátor na plošině ve 4 m, konzola vn se 3 izolátory a odpojovač, rozvaděč nn u paty v rámu
function tsLattice(P, s) {
  const h = s[2] || 10, a0 = 0.6, a1 = 0.25, st = 'tsSteel';
  const half = (y) => a0 + (a1 - a0) * Math.min(1, Math.max(0, y / h));
  const C = (sx, sz, y) => V(sx * half(y), y, sz * half(y));
  // nohy: dvě pásnice L profilu (0,08 × 0,008) s rohem venku
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const a = C(sx, sz, -0.05), b = C(sx, sz, h);
    { const [g, m] = boxBetween(a.clone().add(V(-sx * 0.04, 0, -sz * 0.004)), b.clone().add(V(-sx * 0.04, 0, -sz * 0.004)), 0.08, 0.008); P.add(st, g, m); }
    { const [g, m] = boxBetween(a.clone().add(V(-sx * 0.004, 0, -sz * 0.04)), b.clone().add(V(-sx * 0.004, 0, -sz * 0.04)), 0.008, 0.08); P.add(st, g, m); }
    P.add('concrete', box(0.32, 0.25, 0.32), M(sx * a0, 0.05, sz * a0)); // patka
  }
  // příčky po 2 m a diagonály po 1 m ve všech čtyřech stěnách (střídavě – „cik-cak“)
  const faces = [[[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]], [[-1, -1], [1, -1]]];
  for (const [p, q] of faces) {
    for (let y = 0.4; y <= h - 0.2; y += 2) { const [g, m] = boxBetween(C(p[0], p[1], y), C(q[0], q[1], y), 0.045, 0.045); P.add(st, g, m); }
    let k = 0;
    for (let y = 0.4; y + 1 <= h - 0.1; y += 1, k++) {
      const [u, w2] = k % 2 ? [p, q] : [q, p];
      const [g, m] = boxBetween(C(u[0], u[1], y), C(w2[0], w2[1], y + 1), 0.038, 0.038); P.add(st, g, m);
    }
  }
  P.add(st, box(2 * a1 + 0.1, 0.1, 2 * a1 + 0.1), M(0, h, 0)); // hlava stožáru
  // konzola vn nahoře + 3 podpěrné izolátory, odpojovač níž
  P.add(st, box(2.4, 0.1, 0.1), M(0, h - 0.35, 0));
  for (const x of [-1.05, 1.05]) { const [g, m] = boxBetween(V(x * 0.95, h - 0.35, 0), V(Math.sign(x) * (half(h - 1.2) - 0.02), h - 1.2, 0), 0.05, 0.05); P.add(st, g, m); }
  for (let k = -1; k <= 1; k++) {
    P.add('ceramic', cyl(0.045, 0.075, 0.34, 10), M(k * 1.0, h - 0.13, 0));
    for (let r = 0; r < 3; r++) P.add('ceramic', cyl(0.1, 0.1, 0.025, 12), M(k * 1.0, h - 0.24 + r * 0.09, 0));
  }
  const yd = h - 2.4;
  P.add(st, box(1.6, 0.08, 0.08), M(0, yd, -0.35));
  for (let k = -1; k <= 1; k++) { P.add('ceramic', cyl(0.035, 0.05, 0.26, 8), M(k * 0.6, yd + 0.17, -0.35)); P.add('galv', box(0.03, 0.03, 0.4), M(k * 0.6, yd + 0.33, -0.35)); }
  // plošina ve 4 m na přední straně (konzola se vzpěrami) a transformátor
  const yp = 4.0, zp = -(half(yp) + 0.55);
  P.add('tsSteel', box(1.5, 0.08, 1.1), M(0, yp, zp));
  for (const x of [-0.6, 0.6]) {
    P.add(st, box(0.06, 0.08, 1.2), M(x, yp - 0.08, zp + 0.05));
    const [g, m] = boxBetween(V(x, yp - 0.1, zp - 0.45), V(Math.sign(x) * half(yp - 1.3), yp - 1.3, -half(yp - 1.3)), 0.05, 0.05); P.add(st, g, m);
  }
  const yt = yp + 0.04;
  P.add('tsTrafo', box(0.95, 1.0, 0.62), M(0, yt + 0.5, zp));
  for (let k = 0; k < 8; k++) P.add('tsTrafo', box(0.02, 0.78, 0.84), M(-0.39 + k * 0.11, yt + 0.46, zp));
  P.add('tsTrafo', cyl(0.17, 0.17, 0.7, 12), M(0, yt + 1.18, zp + 0.12, 0, 0, Math.PI / 2)); // konzervátor
  for (let k = -1; k <= 1; k++) {
    P.add('ceramic', cyl(0.035, 0.055, 0.32, 10), M(k * 0.28, yt + 1.16, zp - 0.12)); // průchodky vn
    P.add('ceramic', cyl(0.025, 0.035, 0.16, 8), M(k * 0.22, yt + 1.08, zp + 0.22)); // průchodky nn
    const [g, m] = cylBetween(V(k * 0.6, yd + 0.5, -0.35), V(k * 0.28, yt + 1.32, zp - 0.12), 0.008, 4); P.add('black', g, m);
    const [g2, m2] = cylBetween(V(k * 1.0, h + 0.05, 0), V(k * 0.6, yd + 0.53, -0.35), 0.008, 4); P.add('black', g2, m2);
  }
  // rozvaděč nn u paty uvnitř rámu, kabel dolů do země
  P.add('tsCab', box(0.62, 1.05, 0.34), M(0, 0.78, 0.1));
  P.add('tsCab', box(0.66, 0.04, 0.38), M(0, 1.32, 0.1));
  P.add('concrete', box(0.7, 0.25, 0.42), M(0, 0.12, 0.1));
  P.add('black', cyl(0.035, 0.035, yt + 0.9 - 1.3, 8), M(0.25, (yt + 0.9 + 1.3) / 2, zp + 0.36));
  { const [g, m] = cylBetween(V(0.25, 1.3, zp + 0.36), V(0.2, 1.3, 0.1), 0.035, 8); P.add('black', g, m); }
  P.extra = { ...(P.extra || {}), tsSteel: getMaterial('powder', '#b8b09a'), tsCab: getMaterial('powder', '#6f7a6a'), tsTrafo: getMaterial('sheet', '#8f9396') };
}
function postMaterial(c) { return isGalvanized(c) ? getMaterial('galvanized') : getMaterial('powder', c); }

// ---- vodiče venkovního vedení nn (equipment „pole“ s wires_to) ----
// Dva izolované závěsné kabely (nahoře AES nn, pod ním tenčí kabel), jak je ukazují panoramata 2022.
const POLE_CABLES = [{ dy: -0.45, r: 0.016 }, { dy: -1.1, r: 0.012 }];
const CABLE_OFF = 0.17; // vzdálenost svorky od osy sloupu (m)
let cableMat = null;

// místa uchycení kabelů na sloupu ve světových souřadnicích three.js
function poleCablePoints(f) {
  const s = f.size || [], h = s[2] || 9;
  const ground = ((f.pos.length > 2 && Number.isFinite(f.pos[2])) ? f.pos[2] : H(f.pos[0], f.pos[1])) + (f.offset ?? 0);
  const a = -(f.heading || 0) * DEG; // jako grp.rotation.y v buildEquipment; lokální (0, ·, CABLE_OFF) = strana od heading
  const ox = CABLE_OFF * Math.sin(a), oz = CABLE_OFF * Math.cos(a);
  return POLE_CABLES.map(c => V(f.pos[0] + ox, ground + h + c.dy, -f.pos[1] + oz));
}

// průvěs: parabola s největším poklesem sag uprostřed rozpětí
class SagCurve extends THREE.Curve {
  constructor(a, b, sag) { super(); this.a = a; this.b = b; this.sag = sag; }
  getPoint(t, target = new THREE.Vector3()) {
    return target.lerpVectors(this.a, this.b, t).setY(this.a.y + (this.b.y - this.a.y) * t - 4 * this.sag * t * (1 - t));
  }
}

// Vrací síť kabelů mezi sloupy a, b (prvky equipment „pole“) ve světových souřadnicích, nebo null.
// Průvěs = wire_sag (podíl rozpětí, výchozí 0,015) prvku a.
export function buildPoleWires(a, b, { quality } = {}) {
  if (!a || !b || !a.pos || !b.pos) return null;
  const pa = poleCablePoints(a), pb = poleCablePoints(b);
  const k = Number.isFinite(a.wire_sag) ? a.wire_sag : 0.015;
  const radial = quality === 'low' ? 4 : 6;
  const geos = [];
  for (let i = 0; i < POLE_CABLES.length; i++) {
    const p0 = pa[i], p1 = pb[i];
    const L = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    if (!(L > 1 && L < 200)) continue;
    const curve = new SagCurve(p0, p1, k * L);
    geos.push(new THREE.TubeGeometry(curve, Math.max(8, Math.ceil(L / 1.5)), POLE_CABLES[i].r, radial, false));
  }
  if (!geos.length) return null;
  const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  geos.forEach(g => { if (g !== geo) g.dispose(); });
  if (!cableMat) cableMat = getMaterial('plastic', '#1d1e20');
  const mesh = new THREE.Mesh(geo, cableMat);
  mesh.name = 'nn-cables';
  mesh.castShadow = false; mesh.receiveShadow = false; // tenké trubky by ve stínové mapě blikaly
  return mesh;
}
function concretePole(P, x, z, h) {
  // betonový sloup – zužující se čtyřhran s otvory (zjednodušeně)
  const g = new THREE.CylinderGeometry(0.1, 0.17, h, 4, 1); g.rotateY(Math.PI / 4);
  P.add('concrete', g, M(x, h / 2, z));
}

export function buildEquipment(f) {
  if (!f.pos) return null;
  const fn = builders[f.type];
  const P = new Parts();
  const s = f.size || [];
  if (fn) fn(P, s, f);
  else { // neznámý typ – šedý blok s rozměry
    const w = s[0] || 1, d = s[1] || 1, h = s[2] || 1;
    P.add('grey', box(w, h, d), M(0, h / 2, 0));
  }
  const m = mats();
  const TINT = ['red', 'green', 'anth', 'orange', 'plasticG', 'woodDark'];
  const grp = P.build(k => {
    if (P.extra && P.extra[k]) return P.extra[k];
    if (k === 'ttTop' && f.color) return getMaterial('concrete', f.color);
    if (f.color && TINT.includes(k) && f.type !== 'signpost' && f.type !== 'board') return getMaterial('paint', f.color);
    if (k === 'post' || k === 'galv') return f.post_color ? postMaterial(f.post_color) : m[k];
    return m[k] || m.grey;
  });
  // síť a ochranná průhlednost: bez stínů
  grp.traverse(o => { if (o.isMesh && o.material === m.net) { o.castShadow = false; o.renderOrder = 2; } });
  const ground = (f.pos.length > 2 && Number.isFinite(f.pos[2])) ? f.pos[2] : H(f.pos[0], f.pos[1]);
  grp.position.set(f.pos[0], ground + (f.offset ?? 0), -f.pos[1]);
  grp.rotation.y = -(f.heading || 0) * DEG;
  return grp;
}
