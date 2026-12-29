// Fotorealistické pohledy variant: náhledy v panelu a prohlížení přes celou obrazovku.
// Obrázky jsou předem spočítané ze stejných dat jako 3D model. Každý má tři velikosti: -s náhled, -m telefon, bez přípony plná.
import { VARIANTS, SHORT } from './variants.js';

export const PHOTOS = {
  A: [
    { file: 'A-dron', name: 'Z dronu', alt: 'pohled shora na parkoviště vedle školy, místo pro krátké zastavení K+R u silnice a novou výsadbu' },
    { file: 'A-silnice', name: 'Od silnice', alt: 'pohled od silnice přes K+R na parkoviště s vyhrazeným stáním' },
    { file: 'A-parkoviste', name: 'Na parkovišti', alt: 'pohled z výšky očí podél řady stání, vpravo škola' },
  ],
  B: [
    { file: 'B-dron', name: 'Z dronu', alt: 'pohled shora na parkoviště u východního sjezdu mezi školou a zahradou' },
    { file: 'B-silnice', name: 'Od silnice', alt: 'pohled od silnice do parkoviště, vlevo škola a vyhrazené stání' },
    { file: 'B-parkoviste', name: 'Na parkovišti', alt: 'pohled z vjezdu na stání a branku do dvora mateřské školy' },
  ],
  C: [
    { file: 'C-dron', name: 'Z dronu', alt: 'pohled shora na školu, jednosměrný průjezd za lípou a šikmá stání' },
    { file: 'C-prijezd', name: 'Příjezd', alt: 'pohled od příjezdu po směru jízdy, vpravo šikmá stání, vzadu škola' },
    { file: 'C-parkoviste', name: 'Stání', alt: 'pohled šikmo shora na šikmá stání a jednosměrný průjezd' },
  ],
};
const DIR = 'assets/fotky/';
const NOTE = 'Počítačové obrázky podle 3D modelu, ne fotografie. Okolí, auta a\u00a0lidé jsou jen pro představu.';

// h = pomocník pro tvorbu prvků z ui.js; vrací sekci do panelu a refresh(varianta)
export function createPhotos(h) {
  const altOf = (v, p) => 'Varianta ' + v + ', ' + p.alt;
  let variant = null, index = 0;

  // ---- prohlížení přes celou obrazovku (vytvoří se až při prvním otevření) ----
  let dialog = null, stage, img, title, count, tabs;
  function build() {
    tabs = VARIANTS.map((v) => h('button', { class: 'v-' + v, 'data-v': v, 'aria-label': 'Varianta ' + SHORT[v], onclick: () => { variant = v; paint(); } }, v));
    title = h('strong');
    count = h('span', { class: 'ph-count' });
    stage = h('div', { class: 'ph-stage' });
    const arrow = (dir, label, d) => {
      const b = h('button', { class: 'ph-arrow ph-' + dir, 'aria-label': label, title: label, onclick: () => step(dir === 'next' ? 1 : -1) });
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
      return b;
    };
    dialog = h('dialog', { id: 'photos', 'aria-label': 'Fotorealistické pohledy' },
      h('div', { class: 'ph-bar' },
        h('div', { class: 'seg ph-tabs', role: 'group', 'aria-label': 'Varianta' }, tabs),
        h('div', { class: 'ph-title', 'aria-live': 'polite' }, title, count),
        h('button', { class: 'icon-btn ph-close', 'aria-label': 'Zavřít', title: 'Zavřít (Esc)', onclick: () => dialog.close() }, '×')),
      stage,
      arrow('prev', 'Předchozí pohled', 'm15 5-7 7 7 7'), arrow('next', 'Další pohled', 'm9 5 7 7-7 7'),
      h('p', { class: 'ph-note' }, NOTE));
    document.body.append(dialog);
    // klepnutí na tmavé pozadí zavře
    dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target === stage) dialog.close(); });
    // událost přichází se zpožděním: při rychlém zavření a otevření už je v okně nová fotka a ta musí zůstat
    dialog.addEventListener('close', () => { if (!dialog.open) stage.replaceChildren(); });

    // Posun prstem do strany listuje. Při přiblížení stránky dvěma prsty tah posouvá výřez, listovat se nesmí.
    let start = null;
    stage.addEventListener('touchstart', (e) => {
      const zoomed = window.visualViewport && window.visualViewport.scale > 1.05;
      start = e.touches.length === 1 && !zoomed ? [e.touches[0].clientX, e.touches[0].clientY] : null;
    }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (!start) return;
      const t = e.changedTouches[0], dx = t.clientX - start[0], dy = t.clientY - start[1];
      start = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
    }, { passive: true });

    // Klávesy patří otevřenému oknu, kamera a chůze pod ním na ně nesmí reagovat. Esc a Enter obslouží prohlížeč.
    window.addEventListener('keydown', (e) => {
      if (!dialog.open) return;
      e.stopPropagation();
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const d = (e.key === 'ArrowRight') - (e.key === 'ArrowLeft');
      if (d) { e.preventDefault(); step(d); }
    }, true);
  }

  const step = (d) => { const n = PHOTOS[variant].length; index = (index + d + n) % n; paint(); };

  const setSource = (el, p) => {
    el.sizes = '(min-aspect-ratio: 8/5) 145vh, 100vw';
    el.srcset = DIR + p.file + '-m.webp 1200w, ' + DIR + p.file + '.webp 1920w';
  };

  function paint() {
    const p = PHOTOS[variant][index];
    for (const b of tabs) {
      const on = b.dataset.v === variant;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    title.textContent = 'Varianta ' + variant + ' – ' + p.name.toLowerCase();
    count.textContent = (index + 1) + ' / ' + PHOTOS[variant].length;
    // Nový prvek místo změny zdroje: než se velký obrázek stáhne, je vidět náhled správného pohledu, ne předchozí fotka.
    img = h('img', { alt: altOf(variant, p), width: 1920, height: 1200, draggable: 'false' });
    img.style.backgroundImage = 'url(' + DIR + p.file + '-s.webp)';
    const shown = img;
    img.addEventListener('load', () => {
      if (img !== shown || !dialog.open) return;
      shown.style.backgroundImage = '';
      if (navigator.connection && navigator.connection.saveData) return;
      setSource(new Image(), PHOTOS[variant][(index + 1) % PHOTOS[variant].length]); // další pohled připravit předem
    });
    img.addEventListener('error', () => {
      if (img === shown) stage.replaceChildren(h('p', { class: 'ph-error' }, 'Obrázek se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.'));
    });
    setSource(img, p);
    stage.replaceChildren(img);
  }

  function open(v, i = 0) {
    if (!dialog) build();
    variant = v;
    index = i;
    if (!dialog.open) { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); }
    paint();
  }

  // ---- náhledy v panelu ----
  const grid = h('div', { class: 'ph-grid' });
  const openBtn = h('button', { class: 'chip ph-open', onclick: () => open(shownFor) }, 'Fotorealistické pohledy');
  const section = h('section', { class: 'block photos', hidden: true }, h('h3', {}, 'Fotorealistické pohledy'), grid, openBtn);
  let shownFor = null;
  function refresh(v) {
    if (v === shownFor) return;
    shownFor = v;
    const list = PHOTOS[v];
    section.hidden = !list;
    grid.replaceChildren(...(list || []).map((p, i) => h('button', { class: 'ph-thumb', 'aria-label': 'Zvětšit pohled: ' + p.name, onclick: () => open(v, i) },
      h('img', { loading: 'lazy', src: DIR + p.file + '-s.webp', alt: '', width: 360, height: 225 }), h('span', {}, p.name))));
  }
  return { section, refresh, open };
}
