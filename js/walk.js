// Režim chodce: WASD / šipky, rozhlížení tažením myši (nebo prstu), výška očí 1,2 m (dítě) / 1,7 m (dospělý).
// Kamera se drží terénu. Chodec je kruh o poloměru 0,32 m, který klouže po pevných prvcích světa kolizí
// (js/camguard.js: budovy, zídky, ploty, zábradlí, brány s křídly podle `open`, auta a lidé, kmeny stromů, sloupy):
// do budov ani skrz ploty se nedostane, korunami stromů ano.
import * as THREE from 'three';
import { WALK_RADIUS } from './camguard.js';


// area: { x, y, r } = kruh, ve kterém se dá chodit (lokální metry)
export function createWalk({ camera, dom, getH, area, onChange, onExit, onClose }) {
  const state = {
    active: false,
    x: 0, y: 0,
    yaw: 0,      // kompasový azimut pohledu (0 = sever, 90 = východ), stupně
    pitch: -4,   // stupně
    eye: 1.7,
    eyeCur: 1.7,
    keys: new Set(),
    touchMove: 0,
    pad: new Set(),   // tlačítka ▲ ▼ držená prstem
    padHold: 0,       // jak dlouho je drží (s): po chvíli chůze zrychlí
  };

  const look = new THREE.Vector3();
  function apply() {
    const gh = getH(state.x, state.y);
    camera.position.set(state.x, gh + state.eyeCur, -state.y);
    const yaw = THREE.MathUtils.degToRad(state.yaw), pit = THREE.MathUtils.degToRad(state.pitch);
    const dx = Math.sin(yaw) * Math.cos(pit), dy = Math.cos(yaw) * Math.cos(pit), dz = Math.sin(pit);
    look.set(state.x + dx, gh + state.eyeCur + dz, -(state.y + dy));
    camera.lookAt(look);
  }

  // ---- myš / dotyk ----
  let drag = null;
  dom.addEventListener('pointerdown', (e) => {
    if (!state.active) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dom.setPointerCapture(e.pointerId);
  });
  dom.addEventListener('pointermove', (e) => {
    if (!state.active || !drag || drag.id !== e.pointerId) return;
    const k = e.pointerType === 'touch' ? 0.28 : 0.2;
    state.yaw = (state.yaw - (e.clientX - drag.x) * k + 360) % 360;
    state.pitch = THREE.MathUtils.clamp(state.pitch + (e.clientY - drag.y) * k, -70, 60);
    drag.x = e.clientX; drag.y = e.clientY;
    apply();
    onChange && onChange();
  });
  const endDrag = () => { drag = null; };
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', endDrag);
  dom.addEventListener('wheel', (e) => {
    if (!state.active) return;
    e.preventDefault();
    camera.fov = THREE.MathUtils.clamp(camera.fov + Math.sign(e.deltaY) * 3, 30, 85);
    camera.updateProjectionMatrix();
    onChange && onChange();
  }, { passive: false });

  const KEYMAP = {
    KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b',
    KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', KeyQ: 'tl', KeyE: 'tr',
  };
  window.addEventListener('keydown', (e) => {
    if (!state.active) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const a = KEYMAP[e.code];
    if (a) { state.keys.add(a); e.preventDefault(); }
    if (e.key === 'Shift') state.keys.add('run');
  });
  window.addEventListener('keyup', (e) => {
    const a = KEYMAP[e.code];
    if (a) state.keys.delete(a);
    if (e.key === 'Shift') state.keys.delete('run');
  });
  window.addEventListener('blur', () => { state.keys.clear(); state.pad.clear(); });

  // ---- dotyková tlačítka ----
  const pad = document.createElement('div');
  pad.className = 'walk-pad';
  pad.hidden = true;
  // ✕ ukončí procházku (na telefonu není klávesa Esc)
  pad.innerHTML = '<button class="wp-close" aria-label="Ukončit procházku" title="Ukončit procházku">✕</button>'
    + '<button data-a="f" aria-label="Dopředu">▲</button><button data-a="b" aria-label="Dozadu">▼</button>';
  document.body.appendChild(pad);
  pad.querySelector('.wp-close').addEventListener('click', (e) => {
    e.preventDefault();
    if (onClose) onClose(); else api.exit();
  });
  for (const b of pad.querySelectorAll('button[data-a]')) {
    const a = b.dataset.a;
    b.addEventListener('pointerdown', (e) => { state.keys.add(a); state.pad.add(a); e.preventDefault(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { state.keys.delete(a); state.pad.delete(a); });
  }

  // ---- kolize ----
  let world = null, worldState = null, lastKey = '';
  const pa = new THREE.Vector3(), pb = new THREE.Vector3(), cpt = new THREE.Vector3();
  const rangeAt = (x, y) => { const g = getH(x, y); return [g + 0.3, g + state.eyeCur + 0.1]; };
  // vytlačit chodce z těles (start, změna varianty); vrací true, když se pohnul
  function pushOutHere(maxStep = Infinity) {
    if (!world) return false;
    const s = worldState(), mask = world.mask(s.v);
    const [lo, hi] = rangeAt(state.x, state.y);
    pa.set(state.x, (lo + hi) / 2, -state.y);
    const m = world.pushOut(pa, WALK_RADIUS, mask, s.life, true, lo, hi, maxStep);
    if (m > 0) { state.x = pa.x; state.y = -pa.z; }
    return m > 0;
  }
  // posun z (x, y) do (nx, ny) s klouzáním po tělesech
  function moveTo(nx, ny) {
    if (!world) { state.x = nx; state.y = ny; return; }
    const s = worldState(), mask = world.mask(s.v);
    const [lo, hi] = rangeAt(state.x, state.y);
    const ym = (lo + hi) / 2;
    pa.set(state.x, ym, -state.y); pb.set(nx, ym, -ny);
    let px = 0, pz = 0;   // normála předchozího nárazu
    for (let it = 0; it < 3; it++) {
      const h = world.sweep(pa, pb, WALK_RADIUS, mask, s.life, true, lo, hi);
      if (!h) { pa.copy(pb); break; }
      // chodec už je v tělese (nemělo by nastat): vytlačit a tento krok nepokračovat
      if (h.inside) { world.pushOut(pa, WALK_RADIUS, mask, s.life, true, lo, hi); break; }
      cpt.lerpVectors(pa, pb, Math.max(0, h.t - 1e-4));
      // zbytek pohybu podél stěny (vodorovně)
      let rx = pb.x - cpt.x, rz = pb.z - cpt.z;
      const L = Math.hypot(h.nx, h.nz) || 1, ux = h.nx / L, uz = h.nz / L;
      const dn = rx * ux + rz * uz;
      if (dn < 0) { rx -= ux * dn; rz -= uz * dn; }
      // vnitřní roh: podél druhé stěny by vedl zpět do první, tak se chodec zastaví
      if (it > 0 && rx * px + rz * pz < -1e-9) { rx = 0; rz = 0; }
      px = ux; pz = uz;
      pa.copy(cpt);
      pb.set(cpt.x + rx, ym, cpt.z + rz);
      if (it === 2 || (rx === 0 && rz === 0)) { pb.copy(pa); break; }
    }
    state.x = pa.x; state.y = -pa.z;
  }

  const api = {
    get active() { return state.active; },
    get eye() { return state.eye; },
    // svět kolizí (js/camguard.js) a funkce vracející { v: '0'|'A'|'B'|'C'|'AB'|'AC'|'BC', life: bool }
    setWorld(w, getState) { world = w; worldState = getState; },
    enter({ x, y, heading = 0, eye, fov }) {
      state.active = true;
      state.x = x; state.y = y;
      state.yaw = heading;
      state.pitch = -4;
      if (eye) state.eye = eye;
      state.eyeCur = state.eye;
      if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
      pad.hidden = !matchMedia('(pointer: coarse)').matches;
      pushOutHere();
      if (world) lastKey = (() => { const s = worldState(); return world.mask(s.v) + ':' + s.life; })();
      apply();
    },
    exit(silent) {
      if (!state.active) return;
      state.active = false;
      state.keys.clear();
      state.pad.clear();
      pad.hidden = true;
      if (!silent && onExit) onExit();
    },
    setEye(hgt) {
      state.eye = hgt;
      if (state.active) onChange && onChange();
    },
    // posun o krok; vrací true, pokud se kamera pohnula
    update(dt) {
      if (!state.active) return false;
      let moved = false;
      const K = state.keys;
      // Telefon nemá Shift: po 1,2 s držení ▲ / ▼ chůze plynule zrychlí na rychlost běhu (za další 1,5 s).
      state.padHold = state.pad.size ? state.padHold + dt : 0;
      const ramp = THREE.MathUtils.smoothstep(state.padHold, 1.2, 2.7);
      const speed = K.has('run') ? 4.2 : 1.5 + (4.2 - 1.5) * ramp;
      let f = 0, s = 0;
      if (K.has('f')) f += 1;
      if (K.has('b')) f -= 1;
      if (K.has('r')) s += 1;
      if (K.has('l')) s -= 1;
      if (K.has('tl')) { state.yaw = (state.yaw - 70 * dt + 360) % 360; moved = true; }
      if (K.has('tr')) { state.yaw = (state.yaw + 70 * dt) % 360; moved = true; }
      if (f || s) {
        const yaw = THREE.MathUtils.degToRad(state.yaw);
        const fx = Math.sin(yaw), fy = Math.cos(yaw);
        const rx = Math.cos(yaw), ry = -Math.sin(yaw);
        const len = Math.hypot(f, s);
        const nx = state.x + (fx * f + rx * s) / len * speed * dt;
        const ny = state.y + (fy * f + ry * s) / len * speed * dt;
        moveTo(nx, ny);
        // procházka jen po škole a blízkém okolí (dál terén mizí v oparu, js/terrain.js)
        const ox = state.x - area.x, oy = state.y - area.y, oL = Math.hypot(ox, oy);
        if (oL > area.r) { state.x = area.x + ox * area.r / oL; state.y = area.y + oy * area.r / oL; }
        moved = true;
      }
      // jiná varianta nebo vrstva aut a lidí: chodec nesmí zůstat v nově viditelném prvku
      if (world) {
        const ws = worldState(), k = world.mask(ws.v) + ':' + ws.life;
        if (k !== lastKey) { lastKey = k; if (pushOutHere()) moved = true; }
      }
      if (Math.abs(state.eyeCur - state.eye) > 0.001) {
        state.eyeCur += (state.eye - state.eyeCur) * Math.min(1, dt * 6);
        moved = true;
      }
      if (moved) apply();
      return moved;
    },
  };
  return api;
}
