// Porovnání variant A a B: rozdělená obrazovka se šoupátkem (vlevo A, vpravo B, stejná kamera).
// Každá polovina se vykresluje zvlášť (scissor), varianta se mezi tím přepne.

export function createCompare(app, container) {
  const wrap = document.createElement('div');
  wrap.className = 'split';
  wrap.hidden = true;
  wrap.innerHTML = `
    <div class="split-tag left"><span class="dot"></span>A – studie</div>
    <div class="split-tag right"><span class="dot"></span>B – alternativa</div>
    <div class="split-line" role="separator" aria-orientation="vertical" aria-label="Dělicí čára porovnání" tabindex="0">
      <div class="split-handle" aria-hidden="true"><span></span><span></span></div>
    </div>`;
  container.appendChild(wrap);
  const line = wrap.querySelector('.split-line');
  const handle = wrap.querySelector('.split-handle');
  const tagL = wrap.querySelector('.split-tag.left');
  const tagR = wrap.querySelector('.split-tag.right');

  const state = { active: false, split: 0.5, prevVariant: '0' };

  function layout() {
    const w = container.clientWidth;
    const x = Math.round(state.split * w);
    line.style.left = x + 'px';
    // levý štítek do volné části vlevo od čáry (panel vlevo nahoře ji může zakrývat)
    const panel = document.getElementById('panel');
    let x0 = 0;
    if (panel && panel.offsetParent !== null) {
      const r = panel.getBoundingClientRect(), c = container.getBoundingClientRect();
      if (r.top - c.top < 70 && r.right > c.left) x0 = Math.max(0, r.right - c.left + 8);
    }
    const lw = tagL.offsetWidth || 110;
    const room = x - x0;
    tagL.style.left = Math.max(12, x0 + room / 2) + 'px';
    tagR.style.left = Math.min(w - 12, x + (w - x) / 2) + 'px';
    tagL.style.opacity = (x < 90 || room < lw + 16) ? '0' : '';
    tagR.style.opacity = w - x < 90 ? '0' : '';
    // úchyt doprostřed volné části nad rozbaleným panelem dole (telefon na výšku), jinak doprostřed výšky
    const hb = app.viewInsetBottom || 0;
    handle.style.top = hb ? Math.round((container.clientHeight - hb) / 2) + 'px' : '';
  }

  // Čára pod panelem vlevo (otočení telefonu na šířku, rozbalení panelu): přesunout doprostřed volné části.
  // Při tažení se nevolá, takže uživatel čáru k panelu posunout může.
  function keepClear() {
    const w = container.clientWidth || 1;
    const inset = app.viewInset || 0;
    if (inset && state.split * w < inset + 40) state.split = defaultSplit();
  }

  let drag = null;
  line.addEventListener('pointerdown', (e) => {
    drag = { id: e.pointerId };
    line.setPointerCapture(e.pointerId);
    line.classList.add('drag');
    e.preventDefault();
    e.stopPropagation();
  });
  line.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = container.getBoundingClientRect();
    state.split = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width));
    layout();
    app.requestRender(2);
  });
  const end = () => { drag = null; line.classList.remove('drag'); };
  line.addEventListener('pointerup', end);
  line.addEventListener('pointercancel', end);
  line.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      state.split = Math.min(0.98, Math.max(0.02, state.split + (e.key === 'ArrowLeft' ? -0.03 : 0.03)));
      layout();
      app.requestRender(2);
      e.preventDefault();
    }
  });
  window.addEventListener('resize', () => state.active && layout());   // výřez panelu dopočítá main.js (layoutCompare)

  // Výchozí poloha čáry: uprostřed volné části obrazu (vpravo od panelu, viz app.viewInset v main.js).
  function defaultSplit() {
    const w = container.clientWidth || 1;
    const p = Math.min(app.viewInset || 0, w * 0.6);
    return (p + (w - p) / 2) / w;
  }

  function enable(on, split) {
    on = !!on;
    const given = typeof split === 'number' && isFinite(split);
    if (given) state.split = Math.min(0.98, Math.max(0.02, split));
    if (on === state.active) { layout(); app.requestRender(2); return; }
    state.active = on;
    wrap.hidden = !on;
    if (on) state.prevVariant = app.variant;
    else app.applyVariant && app.applyVariant(app.variant);
    // panel se v porovnání rozšíří: nejdřív překreslit UI (a výřez kamery), pak umístit čáru
    app.ui && app.ui.refresh();
    if (on) {
      if (!given) state.split = defaultSplit();
      layout();
    }
    app.requestRender(3);
    app.refreshCamera && app.refreshCamera();
    app.onStateChange && app.onStateChange();
  }

  app.setCompare = (on, split) => { enable(on, split); return true; };
  // fix = po změně rozvržení (velikost okna, panel) zkontrolovat, že čára není pod panelem
  app.layoutCompare = (fix) => {
    if (!state.active) return;
    if (fix) keepClear();
    layout();
    app.requestRender(2);
  };

  return {
    get active() { return state.active; },
    get split() { return state.split; },
    enable,
    // renderFn(variant, scissor{x, w} v CSS pixelech)
    render(renderFn) {
      const w = container.clientWidth;
      const x = Math.round(state.split * w);
      if (x > 0) renderFn('A', { x: 0, w: x });
      if (x < w) renderFn('B', { x, w: w - x });
    },
    labelMode() {
      return {
        splitX: state.split * container.clientWidth,
        visible: (o, v) => (app.visibleIn ? app.visibleIn(o, v) : true),
      };
    },
  };
}
