"""How the app's costs grow with the number of imported trades (for the report's scale caveat).

For each N: write N copies of the synthetic trades (unique uids, spread over real trading days) into a
SCRATCH store with the importer's file mode, start a scratch server on it, time the list endpoint the
app syncs from, then run scale.e2e.test.ts (first/steady sync, stats, trade-list render).

    python e2e/scale_check.py 1000 3000 10000       (E2E_SYNC=1 also times the fake-indexeddb sync)
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import pandas as pd

E2E = Path(__file__).resolve().parent
sys.path.insert(0, str(E2E))
sys.path.insert(0, str(E2E.parent))
import import_trades as it  # noqa: E402
from run_e2e import BACKTESTER, SERVER, start_server, stop_server  # noqa: E402


def main() -> int:
    sizes = [int(x) for x in sys.argv[1:]] or [1000, 3000]
    base = pd.read_pickle(E2E / 'synthetic_trades.pkl')
    dates = json.loads(it.DATES_JSON.read_text(encoding='utf-8'))['dates']
    scratch = Path(tempfile.gettempdir()) / 'gold_ema10_scale'
    for n in sizes:
        shutil.rmtree(scratch, ignore_errors=True)
        rows = []
        for i in range(n):
            r = base.iloc[i % len(base)].to_dict()
            shift = 86400 * 7 * (i // len(base))            # whole weeks keep the London times/weekdays
            r.update(trade_id=f'{r["trade_id"]}-scale{i}', fill_ts=r['fill_ts'] - shift, exit_ts=r['exit_ts'] - shift)
            rows.append(r)
        path = scratch / 'input.pkl'
        path.parent.mkdir(parents=True)
        pd.DataFrame(rows).to_pickle(path)
        t0 = time.perf_counter()
        rc = it.main(['--input', str(path), '--mode', 'files', '--data-dir', str(scratch / 'data'),
                      '--manifest', str(scratch / 'manifest.json'), '--no-check-candles'])
        write_s = time.perf_counter() - t0
        assert rc == 0
        proc = start_server(scratch / 'data')
        try:
            t0 = time.perf_counter()
            with urllib.request.urlopen(SERVER + '/api/store/trades', timeout=120) as r:
                body = r.read()
            list_s = time.perf_counter() - t0
            out = scratch / 'scale.json'
            env = {**os.environ, 'E2E_SERVER': SERVER, 'E2E_N': str(n), 'E2E_OUT': str(out)}
            p = subprocess.run('npx vitest run --config research/gold_ema10/agents/app_import/e2e/vitest.e2e.config.ts scale',
                               cwd=BACKTESTER, env=env, shell=True, capture_output=True, text=True,
                               encoding='utf-8', errors='replace')
            line = out.read_text(encoding='utf-8') if out.exists() else None
            print(f'N={n}: import (files) {write_s:.1f}s; GET /api/store/trades {list_s * 1000:.0f} ms, '
                  f'{len(body) / 1e6:.1f} MB; app: {line or "FAILED"}')
            if not line:
                print(p.stdout[-3000:], p.stderr[-2000:])
        finally:
            stop_server(proc)
    shutil.rmtree(scratch, ignore_errors=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
