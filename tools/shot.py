"""Screenshot stránky projektu v headless Chrome s GPU (Metal).

python3 -I tools/shot.py --url 'index.html?v=A&cam=ptaci&ui=0' --out _work/shots/a.png [--w 1600 --h 1000]
       [--wait 60] [--js 'window.__app.look([0,30,60],[0,0,0],50)'] [--settle 1.5] [--swiftshader]

Spustí dočasný HTTP server nad kořenem projektu (vlákno, po skončení zanikne), počká na
window.__ready === true (max --wait s), volitelně spustí JS, chvíli počká (--settle) a uloží PNG.
Vypíše console.error / výjimky ze stránky. Exit 2, když se stránka nenačte.
"""
import argparse, asyncio, base64, functools, http.server, json, os, shutil, socket, subprocess, sys, tempfile, threading, time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


async def run(args):
    import websockets
    hport = free_port()
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', hport), functools.partial(QuietHandler, directory=ROOT))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    dport = free_port()
    udd = tempfile.mkdtemp(prefix='shot-chrome-')
    gl = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if args.swiftshader else ['--use-angle=metal', '--ignore-gpu-blocklist']
    proc = subprocess.Popen([CHROME, '--headless=new', *gl, f'--remote-debugging-port={dport}', f'--user-data-dir={udd}',
                             '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
                             f'--window-size={args.w},{args.h}', 'about:blank'],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    errors = []
    try:
        ws_url = None
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{dport}/json'))
                ws_url = next(t['webSocketDebuggerUrl'] for t in tabs if t.get('type') == 'page')
                break
            except Exception:
                time.sleep(0.1)
        if not ws_url:
            print('Chrome se nespustil'); return 2
        async with websockets.connect(ws_url, max_size=256 * 1024 * 1024) as ws:
            mid = 0
            pending = {}

            async def call(method, params=None):
                nonlocal mid
                mid += 1
                my = mid
                await ws.send(json.dumps({'id': my, 'method': method, 'params': params or {}}))
                while True:
                    msg = json.loads(await ws.recv())
                    if msg.get('id') == my:
                        return msg
                    m = msg.get('method')
                    if m == 'Runtime.consoleAPICalled' and msg['params']['type'] in ('error', 'warning', 'warn'):
                        txt = ' '.join(str(a.get('value', a.get('description', ''))) for a in msg['params']['args'])
                        errors.append(f"[console.{msg['params']['type']}] {txt}")
                    elif m == 'Runtime.exceptionThrown':
                        d = msg['params']['exceptionDetails']
                        errors.append('[exception] ' + (d.get('exception', {}).get('description') or d.get('text', '')))
                    elif m == 'Log.entryAdded' and msg['params']['entry']['level'] == 'error':
                        e = msg['params']['entry']; errors.append(f"[log] {e.get('text')} {e.get('url', '')}")

            await call('Runtime.enable'); await call('Log.enable'); await call('Page.enable')
            await call('Emulation.setDeviceMetricsOverride', {'width': args.w, 'height': args.h, 'deviceScaleFactor': 1, 'mobile': False})
            url = args.url if args.url.startswith('http') else f'http://127.0.0.1:{hport}/{args.url.lstrip("/")}'
            await call('Page.navigate', {'url': url})
            t0 = time.time(); ready = False
            while time.time() - t0 < args.wait:
                r = await call('Runtime.evaluate', {'expression': 'window.__ready === true', 'returnByValue': True})
                if r.get('result', {}).get('result', {}).get('value') is True:
                    ready = True; break
                await asyncio.sleep(0.5)
            print(f'ready={ready} po {time.time() - t0:.1f} s')
            if args.js:
                r = await call('Runtime.evaluate', {'expression': args.js, 'awaitPromise': True, 'returnByValue': True})
                res = r.get('result', {})
                if 'exceptionDetails' in res:
                    errors.append('[js] ' + json.dumps(res['exceptionDetails'])[:500])
                else:
                    print('js ->', json.dumps(res.get('result', {}).get('value'))[:2000])
            await asyncio.sleep(args.settle)
            shot = await call('Page.captureScreenshot', {'format': 'png'})
            os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
            open(args.out, 'wb').write(base64.b64decode(shot['result']['data']))
            print('ulozeno', args.out)
            for e in errors[:40]:
                print(e)
            return 0 if ready else 2
    finally:
        proc.terminate()
        try:
            proc.wait(5)
        except Exception:
            proc.kill()
        httpd.shutdown()
        shutil.rmtree(udd, ignore_errors=True)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--w', type=int, default=1600); ap.add_argument('--h', type=int, default=1000)
    ap.add_argument('--wait', type=float, default=60); ap.add_argument('--settle', type=float, default=1.5)
    ap.add_argument('--js'); ap.add_argument('--swiftshader', action='store_true')
    sys.exit(asyncio.run(run(ap.parse_args())))
