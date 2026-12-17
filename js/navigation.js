// Společné ovládání kamery pro myš, dotyk a klávesnici. Souřadnice cíle jsou
// ve světě Three.js stejně jako v camguard.js, včetně výšky terénu.
import * as THREE from 'three';
import { ORBIT_MIN_H } from './camguard.js';

const clamp = THREE.MathUtils.clamp;
const PLAN = .002;
const ZOOM_STEP = Math.log(1.35);

// První zásah země nebo pevného objektu. V porovnání míříme jen na viditelnou
// polovinu, i když se při pohybu kamery hlídají překážky v obou variantách.
function pick(app, canvas, x, y) {
  const { camera, compare, collision, getH } = app;
  const r = canvas.getBoundingClientRect();
  const u = (x - r.left) / r.width, v = (y - r.top) / r.height;
  const variant = compare.active ? compare.pair[u < compare.split ? 0 : 1] : app.variant;
  camera.updateMatrixWorld();
  const eye = camera.position;
  const ray = new THREE.Vector3(u * 2 - 1, 1 - v * 2, .5).unproject(camera).sub(eye).normalize();
  const p = new THREE.Vector3();
  const above = d => {
    p.copy(eye).addScaledVector(ray, d);
    return p.y > getH(p.x, -p.z);
  };
  let lo = 0, hi = 0;
  // V okolí školy má výškový model krok 1 m.
  while (hi < 520 && above(hi)) { lo = hi; hi += .5; }
  const groundHit = hi < 520;
  if (groundHit) {
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      if (above(mid)) lo = mid; else hi = mid;
    }
  }
  p.copy(eye).addScaledVector(ray, hi);
  const hit = collision.sweep(eye, p, 0, collision.mask(variant), app.layers.life);
  if (hit && !hit.inside) return p.lerpVectors(eye, p, hit.t);
  return groundHit ? p : null;
}

export function createNavigation(app, canvas, { flyTo, interruptFlight, inFlight, reducedMotion, area, radius }) {
  const { controls, camera, camGuard: guard, walk } = app;
  const bar = document.getElementById('camera-tools');
  const help = document.getElementById('camera-help');
  const marker = document.getElementById('camera-center');
  const buttons = Object.fromEntries([...bar.querySelectorAll('button')].map(b => [b.dataset.nav, b]));
  const enabled = () => app.ready && !walk.active;
  const offset = () => camera.position.clone().sub(controls.target);
  const gesture = new Set();
  let tap = null, lastTap = null, zoom = 0, cursor = null;
  let overhead = null, previousTilt = Math.PI / 4, markerTimer;

  function setMode(pan) {
    controls.mouseButtons.LEFT = pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = pan ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    controls.touches.ONE = pan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    buttons.orbit.setAttribute('aria-pressed', String(!pan));
    buttons.pan.setAttribute('aria-pressed', String(pan));
    canvas.dataset.drag = pan ? 'pan' : 'orbit';
  }

  function showHelp(on) {
    help.hidden = !on;
    buttons.help.setAttribute('aria-expanded', String(on));
  }

  function showCenter(ms = 480) {
    if (!app.showUI) return;
    marker.hidden = false;
    clearTimeout(markerTimer);
    markerTimer = setTimeout(() => { marker.hidden = true; }, ms);
  }

  function syncTilt(plan) {
    if (overhead === plan) return;
    overhead = plan;
    const label = plan ? 'Šikmý pohled na stejné místo' : 'Pohled shora na stejné místo';
    buttons.tilt.textContent = plan ? '3D' : '2D';
    buttons.tilt.title = label;
    buttons.tilt.setAttribute('aria-label', label);
  }

  function stop() {
    zoom = 0;
    cursor = tap = lastTap = null;
    marker.hidden = true;
    showHelp(false);
  }

  // Lokální přepínač zachová střed, azimut i měřítko. Předvolba Shora v levém
  // panelu oproti tomu ukazuje celý areál v orientaci podle silnice.
  function tilt() {
    interruptFlight();
    const sph = new THREE.Spherical().setFromVector3(offset());
    const plan = !overhead;
    if (plan && sph.phi > .12) previousTilt = Math.min(sph.phi, 1.38);
    sph.phi = plan ? .0005 : previousTilt;
    const target = controls.target.clone();
    const pos = new THREE.Vector3().setFromSpherical(sph).add(target);
    pos.y = Math.max(pos.y, app.getH(pos.x, -pos.z) + ORBIT_MIN_H);
    setMode(plan);
    syncTilt(plan);
    flyTo({ pos, target, fov: camera.fov }, { duration: .5, arcRatio: .1 });
    showCenter(750);
  }

  function focus(x, y) {
    const target = pick(app, canvas, x, y);
    if (!target || Math.hypot(target.x - area.x, target.z - area.z) > radius) {
      app.ui.toast('Vyberte místo na zemi nebo na budově v okolí školy.', 2400);
      return;
    }
    interruptFlight();
    const v = offset();
    const d = Math.min(v.length(), camera.position.distanceTo(target));
    v.setLength(clamp(d * .53, Math.min(v.length(), 3), controls.maxDistance));
    const pos = v.add(target);
    pos.y = Math.max(pos.y, app.getH(pos.x, -pos.z) + ORBIT_MIN_H);
    flyTo({ pos, target, fov: camera.fov }, { duration: .48, arcRatio: .04 });
    showCenter(950);
  }

  // Sčítáme logaritmus měřítka. Obrácení kolečka má okamžitou odezvu,
  // nezávislou na počtu událostí mezi dvěma vykreslenými snímky.
  function queueZoom(delta, point = null) {
    interruptFlight();
    if (delta * zoom < 0 || !!point !== !!cursor) zoom = 0;
    zoom = clamp(zoom + delta, -1.5, 1.5);
    cursor = point;
    app.requestRender();
  }

  canvas.addEventListener('wheel', e => {
    if (!enabled() || !controls.enableZoom || gesture.size || !e.deltaY) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // původní OrbitControls by totéž kolečko přičetly podruhé
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    const amount = e.deltaY * unit * (e.ctrlKey ? .009 : .00145);
    queueZoom(clamp(amount, -.38, .38), { x: e.clientX, y: e.clientY });
  }, { capture: true, passive: false });

  canvas.addEventListener('pointerdown', e => {
    if (!enabled()) return;
    // Zachytit před OrbitControls, které jsou při přeletu vypnuté.
    if (inFlight()) interruptFlight();
    if (!gesture.size) {
      zoom = 0;
      guard.stopMotion();
      canvas.classList.add('dragging');
    }
    gesture.add(e.pointerId);
    if (gesture.size !== 1 || e.button !== 0 || !e.isPrimary) {
      tap = lastTap = null;
      return;
    }
    tap = { type: e.pointerType, x: e.clientX, y: e.clientY, t: e.timeStamp };
  }, true);
  canvas.addEventListener('pointermove', e => {
    if (!enabled() || !gesture.has(e.pointerId)) return;
    const d = tap ? Math.hypot(e.clientX - tap.x, e.clientY - tap.y) : Infinity;
    if (d > (e.pointerType === 'touch' ? 10 : 4)) tap = lastTap = null;
    if (d > 2) {
      interruptFlight();
      showCenter();
    }
  }, true);
  function release(e) {
    if (!gesture.delete(e.pointerId)) return;
    if (!gesture.size) canvas.classList.remove('dragging');
    const t = tap;
    tap = null;
    if (!enabled() || !t || e.type !== 'pointerup' || e.timeStamp - t.t > 340) {
      lastTap = null;
      return;
    }
    if (lastTap && t.type === lastTap.type && t.t - lastTap.t < 375 &&
        Math.hypot(t.x - lastTap.x, t.y - lastTap.y) < (t.type === 'touch' ? 24 : 7)) {
      lastTap = null;
      focus(t.x, t.y);
    } else lastTap = t;
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, release);
  window.addEventListener('blur', () => {
    gesture.clear();
    canvas.classList.remove('dragging');
    stop();
    guard.stopMotion();
  });

  const home = () => app.setCamera('ptaci', { instant: false });
  const actions = {
    orbit: () => setMode(false), pan: () => setMode(true),
    in: () => queueZoom(-ZOOM_STEP), out: () => queueZoom(ZOOM_STEP),
    tilt, home, help: () => showHelp(help.hidden),
  };
  bar.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || !enabled()) return;
    if (button !== buttons.help) showHelp(false);
    actions[button.dataset.nav]();
  });
  document.addEventListener('pointerdown', e => {
    if (!help.hidden && !bar.contains(e.target) && !help.contains(e.target)) showHelp(false);
  }, true);

  window.addEventListener('keydown', e => {
    if (!enabled() || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && !help.hidden) {
      showHelp(false);
      buttons.help.focus({ preventScroll: true });
      e.preventDefault();
      return;
    }
    if (e.target !== document.body && e.target !== canvas && !bar.contains(e.target) &&
        !e.target.closest?.('.cams, .variants, .cmp-bar')) return;
    const dx = (e.key === 'ArrowRight') - (e.key === 'ArrowLeft');
    const dy = (e.key === 'ArrowDown') - (e.key === 'ArrowUp');
    if (dx || dy) {
      interruptFlight();
      if (!e.shiftKey) controls.pan(-dx * 35, -dy * 35);
      else if (dx) controls.rotateLeft(dx * .12);
      else controls.rotateUp(-dy * .1);
      showCenter();
    } else if (e.key === '+' || e.key === '=') actions.in();
    else if (e.key === '-') actions.out();
    else if (e.key === 'Home') home();
    else return;
    e.preventDefault();
  }, true);

  return {
    stop,
    bounds() {
      if (!app.showUI || walk.active) return null;
      const r = bar.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom };
    },
    preset(id) {
      setMode(id === 'plan');
      syncTilt(id === 'plan');
      previousTilt = Math.PI / 4;
    },
    setCenter(x, y) {
      marker.style.left = x + 'px';
      marker.style.top = y + 'px';
    },
    stepZoom(dt) {
      if (!zoom) return;
      const delta = reducedMotion.matches || Math.abs(zoom) < .001 ? zoom : zoom * (1 - Math.exp(-dt * 19));
      zoom -= delta;
      // U horizontu míří některé paprsky do nebe. Tam přiblížit podél osy.
      guard.zoomBy(Math.exp(delta), controls.getPolarAngle() < 1.2 ? cursor : null);
    },
    sync() {
      if (zoom && guard.lastEvents.includes('zoomStop')) zoom = 0;
      syncTilt(controls.getPolarAngle() < PLAN);
    },
  };
}
