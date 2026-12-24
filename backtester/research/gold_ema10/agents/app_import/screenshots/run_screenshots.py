"""Render chart screenshots for the imported "10ema" trades with the app's own screenshot code.

The app captures 15m / 3m / 1m charts itself when a trade closes during a replay. Imported trades never
closed in the app, so this renders the same charts (with the 10 EMA drawn) in headless Chrome and
stores them where the app reads them: trade-screenshots/<uid> in the Node store. Afterwards, re-run
import_trades.py so each trade carries hasScreenshots: true and the trade list shows its charts.

    python run_screenshots.py              # trades that have no screenshots yet
    python run_screenshots.py --limit 3    # try a few first
    python run_screenshots.py --force      # re-render all

Only trades listed in the importer's manifest (i.e. created by import_trades.py) are touched. Chrome runs
headless on a throw-away profile; the trader's own profiles are not used.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP_IMPORT = HERE.parent
BACKTESTER = HERE.parents[4]
PUBLIC_DATA = BACKTESTER / 'public' / 'data'
DATA_DIR = BACKTESTER / 'server' / 'data'
MANIFEST = APP_IMPORT / 'manifests' / 'manifest_C_personalDev_ChartVisualiser_backtester_server_data.json'
CHROME = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
STORE = 'http://localhost:8787/api/store'


def store_get(collection: str) -> list:
    with urllib.request.urlopen(f'{STORE}/{collection}', timeout=120) as r:
        return json.load(r)


def store_put(collection: str, key: str, doc: dict) -> None:
    req = urllib.request.Request(f'{STORE}/{collection}/{key}', data=json.dumps(doc).encode('utf-8'),
                                 method='PUT', headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=120) as r:
        if r.status != 200:
            raise RuntimeError(f'PUT {collection}/{key} -> {r.status}')


def build_bundle(work: Path) -> Path:
    bundle = work / 'bundle.js'
    script = work / 'build.mjs'
    opts = {'entryPoints': [str(HERE / 'shot_entry.ts')], 'bundle': True, 'format': 'esm',
            'outfile': str(bundle), 'logLevel': 'warning',
            'define': {'process.env.NODE_ENV': json.dumps('production')}}
    script.write_text(
        f"import esbuild from {json.dumps((BACKTESTER / 'node_modules' / 'esbuild' / 'lib' / 'main.js').as_uri())};\n"
        f"await esbuild.build({json.dumps(opts)});\n", encoding='utf-8')
    res = subprocess.run(['node', str(script)], cwd=BACKTESTER, capture_output=True, text=True)
    if res.returncode != 0:
        sys.exit(f'bundle failed:\n{res.stdout}\n{res.stderr}')
    return bundle


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--limit', type=int)
    ap.add_argument('--force', action='store_true', help='re-render trades that already have screenshots')
    args = ap.parse_args()

    ours = set(json.loads(MANIFEST.read_text(encoding='utf-8'))['trades'])
    trades = [t for t in store_get('trades')
              if t.get('uid') in ours and not t.get('deletedAt') and t.get('playbookName') == '10ema']
    have = {p.stem for p in (DATA_DIR / 'trade-screenshots').glob('*.json')}
    todo = [t for t in trades if args.force or t['uid'] not in have]
    todo.sort(key=lambda t: t['entryTime'])
    if args.limit:
        todo = todo[:args.limit]
    print(f'{len(trades)} imported trades, {len(todo)} to render', flush=True)
    if not todo:
        return 0

    work = Path(tempfile.mkdtemp(prefix='shots_'))
    js = build_bundle(work).read_bytes()
    page = b'<!doctype html><meta charset="utf-8"><body><script type="module" src="/bundle.js"></script>'
    trades_json = json.dumps(todo).encode('utf-8')
    done, state = threading.Event(), {'ok': 0, 'failed': 0, 'empty': 0, 'error': None, 't0': time.time()}
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def _send(self, body: bytes, kind: str, status: int = 200):
            self.send_response(status)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split('?')[0]
            if path == '/bundle.js':
                return self._send(js, 'text/javascript')
            if path == '/trades.json':
                return self._send(trades_json, 'application/json')
            if path.startswith('/data/'):
                f = (PUBLIC_DATA / path[len('/data/'):]).resolve()
                if PUBLIC_DATA in f.parents and f.is_file():
                    return self._send(f.read_bytes(), mimetypes.guess_type(f.name)[0] or 'text/plain')
                return self._send(b'not found', 'text/plain', 404)
            return self._send(page, 'text/html')

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers['Content-Length'])) or b'{}')
            path = self.path
            if path == '/result':
                uid = body.pop('uid')
                if body.get('chart1m') or body.get('chart3m') or body.get('chart15m'):
                    store_put('trade-screenshots', uid, {k: v for k, v in body.items() if v is not None})
                    key = 'ok'
                else:
                    key = 'empty'
                with lock:
                    state[key] += 1
                    n = state['ok'] + state['empty'] + state['failed']
                    if n % 100 == 0 or n == len(todo):
                        rate = n / max(time.time() - state['t0'], 1e-6)
                        print(f'  {n}/{len(todo)} rendered ({rate:.1f}/s)', flush=True)
            elif path == '/failed':
                with lock:
                    state['failed'] += 1
                print(f'  ! {body.get("uid")}: {body.get("error", "")[:300]}', flush=True)
            elif path == '/progress':
                print(f'  {body}', flush=True)
            elif path == '/error':
                state['error'] = body.get('error')
                done.set()
            elif path == '/done':
                done.set()
            self._send(b'', 'text/plain', 204)

        def log_message(self, *_):
            pass

    httpd = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    chrome = subprocess.Popen([str(CHROME), '--headless=new', f'--user-data-dir={work / "profile"}',
                               '--no-first-run', '--no-default-browser-check', '--disable-extensions',
                               '--window-size=1400,900', f'http://127.0.0.1:{httpd.server_port}/'],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not done.wait(timeout=4 * 3600):
            print('timed out')
            return 1
    finally:
        chrome.terminate()
        try:
            chrome.wait(timeout=20)
        except subprocess.TimeoutExpired:
            chrome.kill()
        httpd.shutdown()
        shutil.rmtree(work, ignore_errors=True)
    if state['error']:
        print(f'page error: {state["error"]}')
        return 1
    print(f'done: {state["ok"]} stored, {state["empty"]} without data, {state["failed"]} failed '
          f'({time.time() - state["t0"]:.0f}s)')
    return 0 if state['failed'] == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
