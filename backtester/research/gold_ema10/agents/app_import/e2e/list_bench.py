"""The trade list's render cost with N trades in real (headless) Chrome — the app's own TradeList and
store, bundled with esbuild in React development mode (the trader runs the Vite dev server).
Throw-away Chrome profile; nothing touches the app's data.

    python e2e/list_bench.py 1000 3000 10000 [--production]
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

E2E = Path(__file__).resolve().parent
BACKTESTER = E2E.parents[4]
CHROME = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
TEMPLATE = BACKTESTER / 'server' / 'data' / 'trades' / '5c08157b-1876-40fc-bce1-4e583e180e65.json'


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    mode = 'production' if '--production' in sys.argv else 'development'
    sizes = [int(x) for x in args] or [1000, 3000, 10000]
    work = Path(tempfile.mkdtemp(prefix='list_bench_'))
    bundle = work / 'bundle.js'
    template = TEMPLATE.read_text(encoding='utf-8')
    # esbuild's JS API, not its .cmd wrapper: a JSON document does not survive cmd.exe quoting.
    script = work / 'build.mjs'
    script.write_text(
        f"import esbuild from {json.dumps((BACKTESTER / 'node_modules' / 'esbuild' / 'lib' / 'main.js').as_uri())};\n"
        f"await esbuild.build({json.dumps({'entryPoints': [str(E2E / 'list_bench_entry.tsx')], 'bundle': True, 'format': 'esm', 'jsx': 'automatic', 'outfile': str(bundle), 'logLevel': 'warning', 'define': {'process.env.NODE_ENV': json.dumps(mode), 'TEMPLATE': template, 'SIZES': json.dumps(sizes)}})});\n",
        encoding='utf-8')
    build = subprocess.run(['node', str(script)], cwd=BACKTESTER, capture_output=True, text=True)
    if build.returncode != 0:
        print(build.stdout, build.stderr)
        return 1
    page = b'<!doctype html><meta charset="utf-8"><body><script type="module" src="bundle.js"></script>'
    js = bundle.read_bytes()
    done = threading.Event()
    result: dict = {}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            body, kind = (js, 'text/javascript') if self.path.startswith('/bundle.js') else (page, 'text/html')
            self.send_response(200)
            self.send_header('Content-Type', kind)
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            result['data'] = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            self.send_response(204)
            self.end_headers()
            done.set()

        def log_message(self, *_):
            pass

    httpd = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    profile = work / 'chrome-profile'
    chrome = subprocess.Popen([str(CHROME), '--headless=new', f'--user-data-dir={profile}', '--no-first-run',
                               '--no-default-browser-check', '--disable-extensions', '--window-size=1600,1000',
                               f'http://127.0.0.1:{httpd.server_port}/'],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not done.wait(timeout=1800):
            print('timed out')
            return 1
        print(f'React {mode} build:')
        print(json.dumps(result['data'], indent=1))
        return 0
    finally:
        chrome.terminate()
        try:
            chrome.wait(timeout=20)
        except subprocess.TimeoutExpired:
            chrome.kill()
        httpd.shutdown()
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
