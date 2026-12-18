// Pro rychlý náhled není potřeba Three.js, připojení k CDN ani WebGL.
const url = new URL(location.href);
const q = url.searchParams.get('q');
const link = document.querySelector('.quick-link');
url.searchParams.set('q', 'lite');
link.href = url.href;

function chooseView() {
  if (q === 'lite') return 'lite';
  if (!HTMLScriptElement.supports?.('importmap')) return 'unsupported';
  // Použít stejný kontext jako následný WebGLRenderer, bez druhého pomocného plátna.
  const gl = document.getElementById('c').getContext('webgl2', {
    antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false,
  });
  if (!gl) return 'unsupported';
  if (q === 'high' || q === 'low') return '3d';
  const ext = /firefox/i.test(navigator.userAgent) ? null : gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL || gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu) ? 'software' : '3d';
}

async function start() {
  const view = chooseView();
  if (view === '3d') {
    try {
      await import('./main.js');
      return;
    } catch (e) {
      if (window.__appStarted) throw e;
      console.warn('3D knihovna není dostupná, otevírám rychlý náhled.', e);
    }
  }
  window.__appStarted = true;
  link.hidden = true;
  document.querySelector('.load-sub').textContent = 'Rychlý náhled';
  document.querySelector('.load-note').hidden = true;
  const { preview } = await import('./preview.js');
  await preview(view);
}

start().catch(e => {
  console.error(e);
  const el = document.getElementById('loading');
  el.classList.add('error');
  el.querySelector('.status').textContent = 'Náhled se nepodařilo načíst. Zkontrolujte připojení a obnovte stránku.';
});
