"""What the app's first sync of N imported trades costs in a real Chrome IndexedDB.

jsdom's fake-indexeddb slows down super-linearly, so it cannot answer "how long does a profile's
first load after the import take". This runs the same Dexie call pattern as syncTradesFromServer +
reconcilePlaybooks (per trade: where('uid').equals().first(), add; then one update per trade to
re-point playbookId) in headless Chrome, on a throw-away profile directory (never the trader's
profiles), and prints the timings.

    python e2e/idb_bench.py 1000 3000 10000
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
DEXIE = BACKTESTER / 'node_modules' / 'dexie' / 'dist' / 'dexie.js'
CHROME = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
TEMPLATE = BACKTESTER / 'server' / 'data' / 'trades' / '5c08157b-1876-40fc-bce1-4e583e180e65.json'

PAGE = """<!doctype html><meta charset="utf-8"><script src="dexie.js"></script><script>
(async () => {
  const sizes = %(sizes)s, template = %(template)s, out = [];
  for (const n of sizes) {
    const db = new Dexie('bench' + n);
    // the app's v8 schema for these two tables
    db.version(1).stores({ trades: '++id, uid, datasetName, symbol, backtestDate, playbookId, status, createdAt',
                           playbooks: '++id, uid, name, createdAt' });
    await db.open();
    const server = Array.from({ length: n }, (_, i) => ({ ...template, uid: 'u' + i, id: undefined,
      createdAt: new Date(template.createdAt), updatedAt: new Date(template.updatedAt) }));
    const t0 = performance.now();
    for (const s of server) {                     // upsertTradeByUid, one pulled trade at a time
      const existing = await db.trades.where('uid').equals(s.uid).first();
      if (existing?.id != null) await db.trades.update(existing.id, { ...s, id: existing.id });
      else { const rest = { ...s }; delete rest.id; await db.trades.add(rest); }
    }
    const t1 = performance.now();
    for (const t of await db.trades.toArray()) {  // reconcilePlaybooks: re-point every trade
      await db.trades.update(t.id, { playbookId: 1 });
    }
    const t2 = performance.now();
    const all = await db.trades.toArray();        // every later load: read all, compare, no writes
    const t3 = performance.now();
    out.push({ n, pullMs: Math.round(t1 - t0), repointMs: Math.round(t2 - t1), readAllMs: Math.round(t3 - t2), rows: all.length });
    db.close();
    await Dexie.delete('bench' + n);
  }
  await fetch('/result', { method: 'POST', body: JSON.stringify(out) });
})().catch(e => fetch('/result', { method: 'POST', body: JSON.stringify({ error: String(e) }) }));
</script>"""


def main() -> int:
    sizes = [int(x) for x in sys.argv[1:]] or [1000, 3000, 10000]
    template = json.loads(TEMPLATE.read_text(encoding='utf-8'))
    page = (PAGE % {'sizes': json.dumps(sizes), 'template': json.dumps(template)}).encode('utf-8')
    dexie = DEXIE.read_bytes()
    done = threading.Event()
    result: dict = {}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            body, kind = (dexie, 'text/javascript') if self.path.startswith('/dexie.js') else (page, 'text/html')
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
    profile = Path(tempfile.mkdtemp(prefix='idb_bench_chrome_'))
    chrome = subprocess.Popen([str(CHROME), '--headless=new', f'--user-data-dir={profile}', '--no-first-run',
                               '--no-default-browser-check', '--disable-extensions',
                               f'http://127.0.0.1:{httpd.server_port}/bench.html'],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not done.wait(timeout=1800):
            print('timed out')
            return 1
        print(json.dumps(result['data'], indent=1))
        return 0
    finally:
        chrome.terminate()
        try:
            chrome.wait(timeout=20)
        except subprocess.TimeoutExpired:
            chrome.kill()
        httpd.shutdown()
        shutil.rmtree(profile, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
