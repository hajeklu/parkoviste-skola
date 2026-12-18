// Spustit proti místnímu serveru této pracovní kopie. Vyžaduje Playwright a Chrome.
// node tools/previews.cjs http://localhost:8000/
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const output = path.join(__dirname, '../assets/preview');

async function run() {
  const url = new URL(process.argv[2] || 'http://localhost:8000/');
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw Error('Použijte místní server projektu.');
  url.search = '?q=high&ui=0';
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] });
  try {
    const page = await browser.newPage({ viewport: { width: 2400, height: 1500 }, reducedMotion: 'reduce' });
    const cdp = await page.context().newCDPSession(page);
    await page.goto(url.href);
    await page.waitForFunction(() => window.__ready && document.querySelector('#loading').hidden, null, { timeout: 90000 });
    for (const v of ['0', 'A', 'B', 'C']) {
      for (const cam of ['ptaci', 'plan', 'parkoviste']) {
        if (process.argv[3] && cam !== process.argv[3]) continue;
        await page.evaluate(([v, cam]) => {
          const app = window.__app;
          if (app.quality !== 'high' || app.issues.length) throw Error('Neúplný model');
          app.setVariant(v);
          if (cam === 'plan') {
            // Stejný výřez podél silnice u všech variant, včetně obou možných parkovišť.
            const xy = (u, w, h) => [27.35+.75471*u-.65606*w, 7.26+.65606*u+.75471*w, h];
            app.look(xy(7, 14.95, 106), xy(7, 15, 0), 40);
          } else app.setCamera(cam, { instant: true });
        }, [v, cam]);
        await page.waitForTimeout(550);
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 87 });
        const name = v + '-' + cam + '.webp';
        await fs.writeFile(path.join(output, name), Buffer.from(data, 'base64'));
        console.log(name);
      }
    }
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
