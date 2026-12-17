// Postavy: dospělý a dítě s batohem, póza chůze nebo stání. Předek míří k −Z.
// Tvar je stále zjednodušený (bez textur), ale s proporcemi těla, obličejem (oči, uši),
// různými účesy, oblečením a barvami pleti, aby skupina nepůsobila jako řada figurín.
import * as THREE from 'three';
import { getMaterial } from '../materials.js';
import { H, DEG, Parts, sphere, seeded } from './util.js';

// barvy pleti od světlé po tmavou; váhy odpovídají běžné skladbě lidí v obci
const SKIN = [['#e6bfa0', 3], ['#d9aa86', 3], ['#c4916b', 2], ['#a87452', 1], ['#85583a', 1], ['#5e3c27', 1]];
const HAIR = ['#2b1d14', '#1c1714', '#4a3222', '#6b4a2b', '#8c6239', '#b08a57', '#c9a46a', '#7d7b78', '#a33f1f'];
const TOPS = ['#2e4d7a', '#8b2f2f', '#3e5f3b', '#d9a43a', '#5b5f66', '#e6e2d8', '#2a2c33', '#7a3f8c', '#d1573b', '#2f8f9d', '#c4b59a', '#556b8a', '#9c6a8e', '#e0d14a'];
const INNER = ['#e9e6df', '#2a2c33', '#b23a3a', '#d8cbb0', '#4f6d8f'];
const BOTTOMS = ['#2b3b57', '#1d2025', '#4a4d52', '#3a4a6e', '#5b4636', '#41546f', '#6b6f5a'];
const SKIRTS = ['#2b3b57', '#6d2f3f', '#3c3f44', '#7a6a4f', '#2f5d55'];
const SHOES = ['#e8e8e4', '#222222', '#2b2b2b', '#5a4634', '#3a4a6e', '#8a2a2a', '#d0d0cc'];
const BAGS = ['#d93a3a', '#2d6fd1', '#f2b705', '#2fa35a', '#8d3fd1', '#ff7a1a', '#1fa3a8', '#e05a9a'];

const up = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function limb(parts, key, a, b, r1, r2, caps = true) {
  const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
  const g = new THREE.CylinderGeometry(r2, r1, L, 10, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(up, d.normalize());
  parts.add(key, g, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  if (caps) {
    parts.add(key, sphere(r2, 10, 7), new THREE.Matrix4().makeTranslation(b.x, b.y, b.z));
    parts.add(key, sphere(r1, 10, 7), new THREE.Matrix4().makeTranslation(a.x, a.y, a.z));
  }
}
function ellipsoid(parts, key, c, rx, ry, rz, seg = 14, rot = null) {
  parts.add(key, sphere(1, seg, Math.round(seg * 0.7)), new THREE.Matrix4().compose(c, rot || new THREE.Quaternion(), new THREE.Vector3(rx, ry, rz)));
}
function weighted(r, list) {
  let tot = 0; for (const [, w] of list) tot += w;
  let x = r() * tot; for (const [v, w] of list) { x -= w; if (x <= 0) return v; }
  return list[0][0];
}
// trup: rotační profil (boky, pas, hrudník, ramena) zploštělý do hloubky
const torsoCache = new Map();
function torsoGeometry(child, female, hipR, shR, h) {
  const key = [child, female, hipR.toFixed(3), shR.toFixed(3), h.toFixed(3)].join('|');
  if (torsoCache.has(key)) return torsoCache.get(key);
  // zúžení v pase (dřív skoro válec – trup působil krabicově), hrudník a zaoblená ramena
  const waistR = Math.min(hipR, shR) * (child ? 0.9 : female ? 0.76 : 0.85);
  const prof = [
    [hipR * 0.88, 0], [hipR, h * 0.1], [hipR * 0.96, h * 0.2], [waistR, h * 0.4], [shR * (female ? 0.84 : 0.9), h * 0.62],
    [shR * 0.98, h * 0.78], [shR, h * 0.87], [shR * 0.84, h * 0.955], [shR * 0.32, h * 1.02], [0.001, h * 1.03],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 20);
  g.scale(1, 1, child ? 0.66 : 0.6);
  torsoCache.set(key, g);
  return g;
}

export function buildPerson(f) {
  if (!f.pos) return null;
  const child = f.age === 'child';
  const r = seeded(String(f.id || f.pos));
  const pick = (a) => a[Math.floor(r() * a.length)];
  const female = f.sex ? f.sex === 'f' : r() < 0.5;
  // výška: dítě 6–11 let 1,15–1,42 m, dospělý 1,58–1,90 m (ženy v průměru nižší)
  const Ht = child ? 1.15 + r() * 0.27 : (female ? 1.58 + r() * 0.16 : 1.70 + r() * 0.2);
  const s = Ht / (child ? 1.3 : 1.75);
  const walk = (f.pose || 'walk') === 'walk';
  const ph = walk ? 1 : 0;
  const P = new Parts();
  // proporce pro referenční výšku (dítě 1,30 m, dospělý 1,75 m), pak měřítko s
  const hip = child ? 0.64 : 0.92, sh = child ? 1.02 : 1.46, headR = child ? 0.104 : 0.108;
  const shW = child ? 0.145 : (female ? 0.175 : 0.2), hipW = child ? 0.075 : (female ? 0.1 : 0.092);
  const legR = child ? 0.05 : (female ? 0.068 : 0.07), armR = child ? 0.034 : (female ? 0.04 : 0.046);
  const bottomType = child ? pick(['trousers', 'trousers', 'trousers', 'shorts', female ? 'skirt' : 'trousers'])
    : pick(female ? ['trousers', 'trousers', 'jeans', 'skirt', 'skirt'] : ['trousers', 'jeans', 'jeans', 'trousers', 'shorts']);
  const topType = pick(child ? ['long', 'hoodie', 'jacket', 'tshirt'] : ['long', 'jacket', 'jacket', 'hoodie', 'tshirt', 'long']);
  const legKey = bottomType === 'skirt' ? 'tights' : 'bottom';
  // nohy
  const swing = 0.26 * ph;
  for (const side of [-1, 1]) {
    const fw = side * swing; // úhel nohy (+ vpřed)
    const hipP = V(side * hipW, hip, 0);
    const kneeL = hip * 0.52;
    const knee = V(side * hipW * 1.02, hip - Math.cos(fw) * kneeL, -Math.sin(fw) * kneeL);
    const bend = fw < 0 ? 0.38 * ph : 0.06 + 0.04 * (1 - ph);
    const ank = V(side * hipW * 0.95, knee.y - Math.cos(fw - bend) * kneeL * 0.98, knee.z - Math.sin(fw - bend) * kneeL * 0.98);
    limb(P, legKey, hipP, knee, legR * 1.08, legR * 0.74);
    limb(P, bottomType === 'shorts' ? 'skin' : legKey, knee, ank, legR * 0.74, legR * 0.5);
    if (bottomType === 'shorts') limb(P, 'bottom', hipP, knee.clone().lerp(hipP, 0.35), legR * 1.18, legR * 0.98, false);
    // bota: zploštělý elipsoid s plochou podrážkou
    const sl = child ? 0.2 : (female ? 0.245 : 0.275), sw = legR * 1.4, shh = legR * 1.1;
    const shoe = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
    shoe.scale(sw / 2, shh, sl / 2); shoe.translate(0, -shh * 0.37, -(child ? 0.045 : 0.06));
    P.add('shoes', shoe, new THREE.Matrix4().makeTranslation(ank.x, Math.max(shh * 0.37, ank.y - legR * 0.5), ank.z));
  }
  // sukně: kužel od pasu ke kolenům
  if (bottomType === 'skirt') {
    const L = hip * 0.5;
    const g = new THREE.CylinderGeometry(hipW + legR * 0.9, hipW + legR * 1.9, L, 16, 1, true); g.scale(1, 1, 0.78);
    P.add('skirt', g, new THREE.Matrix4().makeTranslation(0, hip + 0.06 - L / 2, 0));
  }
  // pánev a trup
  // pánev: sedí uvnitř spodního okraje trupu, aby nevystupovala dopředu
  const hipR = hipW + legR + 0.012;
  ellipsoid(P, bottomType === 'skirt' ? 'skirt' : 'bottom', V(0, hip - 0.005, 0), hipR * 0.9, child ? 0.075 : 0.09, hipR * (child ? 0.62 : 0.56));
  const torsoH = sh - hip + 0.03;
  P.add('top', torsoGeometry(child, female, hipR, shW + 0.03, torsoH), new THREE.Matrix4().makeTranslation(0, hip - 0.02, 0));
  if (topType === 'jacket') {
    // rozepnutá bunda: úzký pruh spodního trička na hrudi a límec
    const zf = -(shW + 0.03) * (child ? 0.66 : 0.6) * 0.93;
    P.add('inner', new THREE.BoxGeometry(shW * 0.26, torsoH * 0.5, 0.01), new THREE.Matrix4().makeTranslation(0, hip + torsoH * 0.6, zf));
    limb(P, 'top', V(0, sh - 0.005, 0), V(0, sh + 0.035, 0), (child ? 0.05 : 0.064), (child ? 0.048 : 0.06), false);
  } else if (topType === 'hoodie') {
    ellipsoid(P, 'top', V(0, sh + 0.02, headR * 0.55), headR * 0.85, headR * 0.45, headR * 0.5, 10); // kapuce na zádech
  }
  // krk a hlava (hlava mírně předsunutá)
  const neckTop = sh + (child ? 0.06 : 0.085);
  limb(P, 'skin', V(0, sh - 0.02, 0.005), V(0, neckTop, -0.008), child ? 0.038 : (female ? 0.042 : 0.05), child ? 0.036 : (female ? 0.04 : 0.047));
  const hc = V(0, neckTop + headR * 0.92, -0.012);
  ellipsoid(P, 'skin', hc, headR * 0.84, headR * 1.03, headR * 0.95);
  ellipsoid(P, 'skin', V(0, hc.y - headR * 0.52, hc.z - headR * 0.22), headR * 0.6, headR * 0.42, headR * 0.6, 10); // brada a čelist
  ellipsoid(P, 'skin', V(0, hc.y - headR * 0.12, hc.z - headR * 0.93), headR * 0.11, headR * 0.17, headR * 0.15, 6); // nos
  for (const side of [-1, 1]) {
    ellipsoid(P, 'skin', V(side * headR * 0.83, hc.y - headR * 0.06, hc.z + headR * 0.05), headR * 0.08, headR * 0.2, headR * 0.13, 6); // uši
    ellipsoid(P, 'eye', V(side * headR * 0.33, hc.y + headR * 0.1, hc.z - headR * 0.85), headR * 0.1, headR * 0.075, headR * 0.06, 6); // oči
    P.add('hair', new THREE.BoxGeometry(headR * 0.3, headR * 0.05, headR * 0.06), new THREE.Matrix4().compose(
      V(side * headR * 0.33, hc.y + headR * 0.27, hc.z - headR * 0.84), new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -side * 0.12), new THREE.Vector3(1, 1, 1))); // obočí
  }
  // ústa a lícní kosti (tvář bez nich působí jako maska)
  P.add('mouth', new THREE.BoxGeometry(headR * 0.42, headR * 0.06, headR * 0.05), new THREE.Matrix4().makeTranslation(0, hc.y - headR * 0.44, hc.z - headR * 0.86));
  for (const side of [-1, 1]) ellipsoid(P, 'skin', V(side * headR * 0.42, hc.y - headR * 0.2, hc.z - headR * 0.66), headR * 0.26, headR * 0.2, headR * 0.2, 8);
  // účes
  const hairStyle = child ? pick(female ? ['long', 'pony', 'pony', 'short'] : ['short', 'short', 'buzz', 'cap'])
    : pick(female ? ['long', 'long', 'pony', 'bun', 'short'] : ['short', 'short', 'buzz', 'bald', 'cap']);
  const capKey = hairStyle === 'cap' ? 'hat' : 'hair';
  if (hairStyle !== 'bald') {
    const thetaL = hairStyle === 'buzz' ? 0.5 : (hairStyle === 'cap' ? 0.5 : 0.56);
    const k = hairStyle === 'buzz' ? 0.94 : (hairStyle === 'cap' ? 1.06 : 1.0);
    const hairG = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * thetaL);
    P.add(capKey, hairG, new THREE.Matrix4().compose(V(0, hc.y + headR * 0.06, hc.z + headR * 0.07),
      new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.38), new THREE.Vector3(headR * 0.92 * k, headR * 1.05 * k, headR * 1.03 * k)));
  } else {
    const g = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.2); // věnec vlasů
    P.add('hair', g, new THREE.Matrix4().compose(hc, new THREE.Quaternion(), new THREE.Vector3(headR * 0.87, headR * 1.05, headR * 0.98)));
  }
  if (hairStyle === 'long') ellipsoid(P, 'hair', V(0, hc.y - headR * 0.55, hc.z + headR * 0.42), headR * 0.92, headR * 1.25, headR * 0.55, 12);
  if (hairStyle === 'pony') ellipsoid(P, 'hair', V(0, hc.y - headR * 0.45, hc.z + headR * 1.0), headR * 0.28, headR * 0.7, headR * 0.28, 8, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.35));
  if (hairStyle === 'bun') ellipsoid(P, 'hair', V(0, hc.y + headR * 0.55, hc.z + headR * 0.72), headR * 0.36, headR * 0.34, headR * 0.34, 10);
  if (hairStyle === 'cap') P.add('hat', new THREE.CylinderGeometry(headR * 0.75, headR * 0.75, 0.008, 14, 1, false, -Math.PI / 2 - 0.9, 1.8).scale(1, 1, 1.25),
    new THREE.Matrix4().makeTranslation(0, hc.y + headR * 0.33, hc.z - headR * 0.75)); // kšilt
  // paže: lehce od těla, loket mírně pokrčený
  for (const side of [-1, 1]) {
    const aw = -side * swing * 0.85; // opačně k nohám
    const shP = V(side * (shW + 0.025), sh - 0.035, 0.005);
    const ua = child ? 0.23 : 0.3, fa = child ? 0.2 : 0.26;
    const out = 0.07 + 0.02 * (1 - ph);
    const elb = V(side * (shW + out), shP.y - Math.cos(aw) * ua, shP.z - Math.sin(aw) * ua);
    const bendF = 0.2 + 0.32 * ph * (aw > 0 ? 1 : 0.55); // mírně pokrčené lokty v chůzi
    const wr = V(side * (shW + out + 0.01), elb.y - Math.cos(aw + bendF) * fa, elb.z - Math.sin(aw + bendF) * fa);
    const sleeve = topType === 'tshirt' ? 'skin' : 'top';
    limb(P, 'top', shP, topType === 'tshirt' ? shP.clone().lerp(elb, 0.55) : elb, armR * 1.05, armR * (topType === 'tshirt' ? 1.0 : 0.85), topType !== 'tshirt');
    if (topType === 'tshirt') limb(P, 'skin', shP.clone().lerp(elb, 0.5), elb, armR * 0.88, armR * 0.82, false);
    limb(P, sleeve, elb, wr, armR * 0.85, armR * 0.68);
    const hd = V(0, 0, 0).subVectors(wr, elb).normalize();
    const handR = child ? 0.035 : 0.045;
    P.add('skin', sphere(handR, 12, 9), new THREE.Matrix4().compose(wr.clone().addScaledVector(hd, handR * 0.95), new THREE.Quaternion().setFromUnitVectors(up, hd), new THREE.Vector3(0.82, 1.15, 1))); // dlaň
    ellipsoid(P, 'skin', wr.clone().addScaledVector(hd, handR * 2.0), handR * 0.62, handR * 0.75, handR * 0.85, 8,
      new THREE.Quaternion().setFromUnitVectors(up, hd)); // prsty
    if (topType !== 'tshirt') limb(P, 'top', wr.clone().addScaledVector(hd, -0.035), wr.clone().addScaledVector(hd, 0.005), armR * 0.78, armR * 0.74, false); // manžeta
  }
  // školní batoh u dítěte
  if (child && f.backpack !== false) {
    const bw = 0.27, bh = 0.33, bd = 0.14;
    const bag = new THREE.BoxGeometry(bw, bh, bd, 3, 3, 2);
    const p = bag.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 - 0.14 * (Math.abs(x) / (bw / 2)) * (Math.abs(y) / (bh / 2));
      p.setXYZ(i, x * k, y, z * (z > 0 ? 1 - 0.25 * Math.abs(y) / (bh / 2) : 1));
    }
    bag.computeVertexNormals();
    const by = sh - 0.19, bz = (shW + 0.03) * 0.66 + bd / 2 - 0.01;
    P.add('bag', bag, new THREE.Matrix4().makeTranslation(0, by, bz));
    P.add('bag', new THREE.BoxGeometry(0.19, 0.11, 0.05), new THREE.Matrix4().makeTranslation(0, by - 0.08, bz + bd / 2 + 0.015)); // přední kapsa
    P.add('refl', new THREE.BoxGeometry(0.17, 0.018, 0.004), new THREE.Matrix4().makeTranslation(0, by - 0.05, bz + bd / 2 + 0.041)); // reflexní pruh
    for (const side of [-1, 1]) { // ramenní popruhy přes ramena dopředu
      const a = V(side * 0.085, by + bh / 2 - 0.02, bz - bd / 2), b2 = V(side * 0.09, sh + 0.005, 0.0), c = V(side * 0.1, sh - 0.22, -(shW + 0.03) * 0.62);
      limb(P, 'bag2', a, b2, 0.016, 0.016, false); limb(P, 'bag2', b2, c, 0.016, 0.016, false);
    }
    P.add('bag2', new THREE.TorusGeometry(0.03, 0.006, 4, 8, Math.PI), new THREE.Matrix4().makeTranslation(0, by + bh / 2 + 0.005, bz)); // ucho
  }
  const top = f.color || pick(TOPS);
  const bottom = bottomType === 'jeans' ? pick(['#3a4a6e', '#41546f', '#2b3b57', '#5a6f8f']) : pick(BOTTOMS);
  const mats = {
    skin: getMaterial('matte', weighted(r, SKIN)), hair: getMaterial('matte', pick(HAIR)), top: getMaterial('matte', top),
    inner: getMaterial('matte', pick(INNER)), bottom: getMaterial('matte', bottom), skirt: getMaterial('matte', pick(SKIRTS)),
    tights: getMaterial('matte', pick(['#1d1d20', '#2b2b30', '#3a3030', '#2b3b57'])),
    shoes: getMaterial('matte', pick(SHOES)), eye: getMaterial('matte', '#1b1715'), mouth: getMaterial('matte', '#8a4a44'), hat: getMaterial('matte', pick(['#1d2a44', '#8b2f2f', '#2a2c33', '#c9b27a'])),
    bag: getMaterial('plastic', pick(BAGS)), bag2: getMaterial('matte', '#2a2a2a'), refl: getMaterial('matte', '#d8dcd8'),
  };
  const grp = P.build(k => mats[k]);
  grp.scale.setScalar(s);
  const ground = (f.pos.length > 2 && Number.isFinite(f.pos[2])) ? f.pos[2] : H(f.pos[0], f.pos[1]);
  const wrap = new THREE.Group(); wrap.add(grp);
  wrap.position.set(f.pos[0], ground + (f.offset ?? 0), -f.pos[1]);
  wrap.rotation.y = -(f.heading || 0) * DEG;
  return wrap;
}
