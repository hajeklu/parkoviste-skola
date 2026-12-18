// Předem vykreslené pohledy na stejný model. Při posunu se mění jen transformace obrázku.
import { initUI } from './ui.js';
import { STATES } from './variants.js';

const presets = {
  ptaci: { label: 'Ptačí pohled' },
  plan: { label: 'Shora (plán)' },
  parkoviste: { label: 'Detail' },
};
const clamp = (n, limit) => Math.min(limit, Math.max(-limit, n));

function navigation(view, photo, show, app) {
  const panel = document.getElementById('panel');
  const bar = document.getElementById('camera-tools');
  const button = name => bar.querySelector('[data-nav="' + name + '"]');
  bar.querySelector('.cam-set').hidden = true;
  button('help').hidden = true;
  const full = button('tilt');
  full.textContent = '3D';
  full.title = 'Otevřít interaktivní 3D model';
  full.setAttribute('aria-label', full.title);
  full.onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('q', 'low');
    location.href = url.href;
  };

  let base = 1, cx = 0, cy = 0, x = 0, y = 0, zoom = 1;
  function paint() {
    const width = base * zoom;
    x = clamp(x, width * .44);
    y = clamp(y, width * .275);
    photo.style.transform = 'translate(' + (cx + x - width / 2) + 'px,' + (cy + y - width / 3.2) + 'px) scale(' + zoom + ')';
  }
  function fit() {
    const r = panel.getBoundingClientRect();
    const bottom = show && matchMedia('(max-width: 720px) and (min-height: 501px)').matches;
    const left = show && !bottom && r.right < innerWidth * .73 ? r.right + 14 : 0;
    const top = show ? bar.getBoundingClientRect().bottom + 10 : 0;
    const space = (bottom ? r.top - 10 : innerHeight - (show ? 36 : 0)) - top;
    cx = (innerWidth + left) / 2;
    cy = top + Math.max(100, space) / 2;
    base = Math.min(innerWidth - left - (show ? 24 : 0), Math.max(100, space) * 1.6);
    photo.style.width = base + 'px';
    paint();
  }
  function reset() { zoom = 1; x = y = 0; fit(); }
  function scale(factor, px = cx, py = cy) {
    const next = Math.max(.7, Math.min(6, zoom * factor));
    x += (x + cx - px) * (next / zoom - 1);
    y += (y + cy - py) * (next / zoom - 1);
    zoom = next;
    paint();
  }
  button('home').onclick = () => app.setCamera('ptaci');
  button('in').onclick = () => scale(1.35);
  button('out').onclick = () => scale(1 / 1.35);
  view.addEventListener('wheel', e => {
    e.preventDefault();
    scale(Math.exp(-clamp(e.deltaY * (e.deltaMode ? .035 : .002), .45)), e.clientX, e.clientY);
  }, { passive: false });
  view.addEventListener('dblclick', e => scale(1.6, e.clientX, e.clientY));
  const pointers = new Map();
  function gesture() {
    const [a, b] = pointers.values();
    return b ? [(a.clientX+b.clientX)/2, (a.clientY+b.clientY)/2, Math.hypot(a.clientX-b.clientX, a.clientY-b.clientY)]
      : [a.clientX, a.clientY, 0];
  }
  view.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    view.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  });
  view.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const before = gesture();
    pointers.set(e.pointerId, e);
    const [px, py, d] = gesture();
    x += px - before[0];
    y += py - before[1];
    scale(before[2] ? d / before[2] : 1, px, py);
  });
  view.addEventListener('lostpointercapture', e => pointers.delete(e.pointerId));
  window.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    if (e.key === 'Home') app.setCamera('ptaci');
    else if (['+', '='].includes(e.key)) scale(1.35);
    else if (e.key === '-') scale(1 / 1.35);
    else if (e.key.startsWith('Arrow') && !e.target.closest('#panel')) {
      x += 35 * ((e.key === 'ArrowLeft') - (e.key === 'ArrowRight'));
      y += 35 * ((e.key === 'ArrowUp') - (e.key === 'ArrowDown'));
      paint();
    } else return;
    e.preventDefault();
  });
  window.addEventListener('resize', fit);
  app.onPanelLayout = fit;
  return { reset, full };
}

export async function preview(reason) {
  const params = new URLSearchParams(location.search);
  const show = params.get('ui') !== '0';
  const view = document.getElementById('viewport');
  const photo = new Image();
  photo.draggable = false;
  document.body.classList.add('preview');
  view.replaceChildren(photo);
  const app = window.__app = {
    quality: 'lite', isTouch: matchMedia('(pointer: coarse)').matches,
    presets, data: {}, layers: {}, issues: [], ready: false,
    variant: STATES.includes(params.get('v')) ? params.get('v') : '0',
    camId: Object.prototype.hasOwnProperty.call(presets, params.get('cam')) ? params.get('cam') : 'ptaci',
  };
  const nav = navigation(view, photo, show, app);
  const ui = app.ui = initUI(app, { show });
  if (reason === 'unsupported') {
    nav.full.hidden = true;
    document.querySelector('.focus-tip').textContent = 'Pohled posunete tažením a přiblížíte kolečkem nebo tlačítkem +. Tento prohlížeč nepodporuje plné 3D.';
  }
  let version = 0;
  async function render() {
    const id = ++version;
    const v = app.variant, cam = app.camId;
    ui.refresh();
    const url = new URL(location.href);
    url.searchParams.set('v', v);
    url.searchParams.delete('cmp');
    url.searchParams.delete('split');
    url.searchParams.set('cam', cam);
    history.replaceState(null, '', url);
    // Při rychlém přepínání nezobrazit opožděný snímek pod hlavičkou jiné varianty.
    const next = new Image();
    view.setAttribute('aria-busy', 'true');
    next.src = 'assets/preview/' + v + '-' + cam + '.webp';
    try {
      await next.decode();
      if (id !== version) return;
      photo.alt = (v === '0' ? 'Současný stav' : 'Varianta ' + v) + ' – ' + presets[cam].label;
      photo.src = next.src;
      photo.hidden = false;
    } catch (e) {
      if (id !== version) return;
      photo.hidden = true;
      ui.toast('Obrázek se nepodařilo načíst. Vyberte jiný pohled nebo obnovte stránku.');
    }
    view.setAttribute('aria-busy', 'false');
  }
  app.setCamera = id => {
    if (!Object.prototype.hasOwnProperty.call(presets, id)) return;
    app.camId = id;
    nav.reset();
    return render();
  };
  app.setVariant = v => {
    if (!STATES.includes(v)) return;
    app.variant = v;
    if (app.camId !== 'plan') nav.reset();
    return render();
  };
  ui.progress(.2, 'Načítám přehled variant…');
  const data = STATES.map(async v => {
    const name = v === '0' ? 'site' : 'variant' + v;
    const res = await fetch('data/' + name + '.json');
    if (!res.ok) throw Error(name);
    app.data[v === '0' ? 'site' : v] = { meta: (await res.json()).meta };
  });
  await Promise.all([...data, render()]);
  ui.refresh();
  nav.reset();
  ui.hideLoading();
  window.__ready = app.ready = true;
}
