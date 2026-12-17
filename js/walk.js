// Režim chodce: WASD / šipky, rozhlížení tažením myši (nebo prstu), výška očí 1,2 m (dítě) / 1,7 m (dospělý).
// Kamera se drží terénu; do budov z RÚIAN se nevchází.
import * as THREE from 'three';

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

export function createWalk({ camera, dom, getH, onChange, onExit, onClose }) {
  const state = {
    active: false,
    x: 0, y: 0,
    yaw: 0,      // kompasový azimut pohledu (0 = sever, 90 = východ), stupně
    pitch: -4,   // stupně
    eye: 1.7,
    eyeCur: 1.7,
    keys: new Set(),
    blockers: [],
    touchMove: 0,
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
  window.addEventListener('blur', () => state.keys.clear());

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
    b.addEventListener('pointerdown', (e) => { state.keys.add(a); e.preventDefault(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => state.keys.delete(a));
  }

  function blocked(x, y) {
    for (const poly of state.blockers) if (pointInPolygon(x, y, poly)) return true;
    return false;
  }

  const api = {
    get active() { return state.active; },
    get eye() { return state.eye; },
    setBlockers(polys) { state.blockers = polys || []; },
    enter({ x, y, heading = 0, eye, fov }) {
      state.active = true;
      state.x = x; state.y = y;
      state.yaw = heading;
      state.pitch = -4;
      if (eye) state.eye = eye;
      state.eyeCur = state.eye;
      if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
      pad.hidden = !matchMedia('(pointer: coarse)').matches;
      apply();
    },
    exit(silent) {
      if (!state.active) return;
      state.active = false;
      state.keys.clear();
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
      const speed = K.has('run') ? 4.2 : 1.5;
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
        if (!blocked(nx, ny)) { state.x = nx; state.y = ny; }
        else if (!blocked(nx, state.y)) state.x = nx;
        else if (!blocked(state.x, ny)) state.y = ny;
        state.x = THREE.MathUtils.clamp(state.x, -580, 580);
        state.y = THREE.MathUtils.clamp(state.y, -580, 580);
        moved = true;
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
