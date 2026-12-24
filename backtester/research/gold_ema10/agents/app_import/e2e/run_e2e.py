"""End-to-end check of import_trades.py against a SCRATCH copy of the app's document store.

Never writes to backtester/server/data: it starts a second server instance
(node server/index.mjs with DATA_DIR=<scratch>/data, AI_PROXY_PORT=8799), seeds it with copies of a
few real documents (to prove the importer leaves documents it did not create alone), then exercises
the importer and — through vitest — the app's own sync code against it. The server is stopped at the
end whatever happens.

    python make_synthetic.py && python e2e/run_e2e.py [--scratch DIR] [--keep]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

E2E = Path(__file__).resolve().parent
APP_IMPORT = E2E.parent
BACKTESTER = APP_IMPORT.parents[3]
REAL_DATA = BACKTESTER / 'server' / 'data'
IMPORTER = APP_IMPORT / 'import_trades.py'
INPUT_PKL = E2E / 'synthetic_trades.pkl'
INPUT_CSV = E2E / 'synthetic_trades.csv'
PORT = 8799
SERVER = f'http://localhost:{PORT}'
REAL_GOLD_TRADE = '5c08157b-1876-40fc-bce1-4e583e180e65'      # a 'raja banks' GOLD_DUKA trade
REAL_PLAYBOOK = 'pbl-1byjeme-a'                               # 'raja banks'
LEGACY_UID = 'pbl-1wb0p1d-5'                                  # legacyPlaybookUid('10ema')

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = '') -> None:
    results.append((name, bool(ok), detail))
    print(f'  [{"PASS" if ok else "FAIL"}] {name}' + (f' - {detail}' if detail and not ok else ''))


def snapshot(d: Path) -> dict[str, str]:
    return {str(p.relative_to(d)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(d.rglob('*.json'))} if d.exists() else {}


def get(path: str):
    with urllib.request.urlopen(SERVER + path, timeout=10) as r:
        return json.loads(r.read().decode('utf-8'))


def put(path: str, doc: dict) -> None:
    """Write a document the way the app would (a stand-in for an edit/delete made in the app)."""
    req = urllib.request.Request(SERVER + path, data=json.dumps(doc).encode('utf-8'), method='PUT',
                                 headers={'Content-Type': 'application/json'})
    urllib.request.urlopen(req, timeout=10).read()


def importer(*args: str, data_dir: Path, manifest: Path) -> tuple[int, str]:
    cmd = [sys.executable, str(IMPORTER), '--server', SERVER, '--data-dir', str(data_dir),
           '--manifest', str(manifest), *args]
    p = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
    out = p.stdout + p.stderr
    print('    $ import_trades.py ' + ' '.join(args))
    for line in out.strip().splitlines():
        print('      ' + line)
    return p.returncode, out


def vitest(name: str, data: Path, manifest: Path) -> bool:
    env = {**os.environ, 'E2E_SERVER': SERVER, 'E2E_MANIFEST': str(manifest), 'E2E_IMPORTER': str(IMPORTER),
           'E2E_DATA': str(data), 'E2E_PYTHON': sys.executable}
    p = subprocess.run(f'npx vitest run --config research/gold_ema10/agents/app_import/e2e/vitest.e2e.config.ts {name}',
                       cwd=BACKTESTER, env=env, shell=True, capture_output=True, text=True,
                       encoding='utf-8', errors='replace')
    keep = ('✓', '×', 'Test Files', 'Tests ', 'FAIL', 'AssertionError', 'Error:', 'expected', '❯ ')
    for line in (p.stdout + p.stderr).splitlines():
        if any(k in line for k in keep):
            print('      ' + line.strip())
    return p.returncode == 0


def start_server(data: Path) -> subprocess.Popen:
    env = {**os.environ, 'DATA_DIR': str(data), 'AI_PROXY_PORT': str(PORT)}
    proc = subprocess.Popen(['node', 'server/index.mjs'], cwd=BACKTESTER, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        try:
            if get('/api/health').get('ok'):
                return proc
        except OSError:
            time.sleep(0.1)
    proc.kill()
    raise RuntimeError('scratch server did not start')


def stop_server(proc: subprocess.Popen | None) -> None:
    if proc and proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()


def seed(data: Path) -> dict[str, str]:
    """Copies of real documents plus a tag 'another profile' already pushed — none created by us."""
    for coll, key in (('trades', REAL_GOLD_TRADE), ('playbooks', REAL_PLAYBOOK)):
        (data / coll).mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REAL_DATA / coll / f'{key}.json', data / coll / f'{key}.json')
    (data / 'tag-definitions').mkdir(parents=True, exist_ok=True)
    (data / 'tag-definitions' / 'pdh.json').write_text(
        json.dumps({'id': 'pdh', 'name': 'PDH', 'type': 'zone', 'color': '#123456'}), encoding='utf-8')
    return snapshot(data)


def compare_with_real(ours: dict, real: dict) -> None:
    """Field by field: same keys (bar the per-browser ones), same JSON types, same formulas."""
    per_browser = {'id', 'playbookId', 'hasScreenshots'}
    missing = (set(real) - per_browser) - set(ours)
    tag = ours['comment'].split('(')[1].split(')')[0]
    check(f'[{tag}] has every field of a real gold trade except per-browser id/playbookId/hasScreenshots',
          not missing, f'missing {sorted(missing)}')
    check(f'[{tag}] adds no field a real trade lacks', not set(ours) - set(real), f'extra {sorted(set(ours) - set(real))}')

    def kind(v):
        return 'number' if isinstance(v, (int, float)) and not isinstance(v, bool) else type(v).__name__
    bad = [k for k in set(real) & set(ours) if kind(real[k]) != kind(ours[k])]
    check(f'[{tag}] every shared field has the same JSON type', not bad, f'type differs: {bad}')
    check(f'[{tag}] metadata and legs have the same keys', set(ours['metadata']) == set(real['metadata'])
          and [sorted(l) for l in ours['legs']] == [sorted(l) for l in real['legs']])
    d = 1 if ours['direction'] == 'long' else -1
    risk = d * (ours['entryPrice'] - ours['initialStopLoss'])
    pnl = d * (ours['exitPrice'] - ours['entryPrice'])
    formulas = {
        'pnl': (ours['pnl'], pnl), 'realizedPnl': (ours['realizedPnl'], pnl),
        'rMultiple': (ours['rMultiple'], pnl / risk), 'riskReward': (ours['riskReward'], abs(pnl / risk)),
        'pnlPercent': (ours['pnlPercent'], pnl / ours['entryPrice'] * 100),
        'duration': (ours['duration'], ours['exitTime'] - ours['entryTime']),
        'maxRR': (ours['maxRR'], min(ours['maxFavorableExcursion'] / risk, 20)),
        'legs[0]': ((ours['legs'][0]['time'], ours['legs'][0]['price']), (ours['entryTime'], ours['entryPrice'])),
        'legs[1]': ((ours['legs'][1]['time'], ours['legs'][1]['price'], ours['legs'][1]['pnl'], ours['legs'][1]['rMultiple']),
                    (ours['exitTime'], ours['exitPrice'], ours['pnl'], ours['rMultiple'])),
        'weighted': ((ours['weightedEntryPrice'], ours['weightedExitPrice']), (ours['entryPrice'], ours['exitPrice'])),
        'sizes': ((ours['initialSize'], ours['currentSize'], ours['status']), (1, 0, 'closed')),
    }
    bad = [k for k, (x, y) in formulas.items() if x != y and not (isinstance(x, float) and abs(x - y) < 1e-9)]
    check(f'[{tag}] pnl/R/riskReward/pnlPercent/duration/maxRR/legs follow tradeCalculations.ts', not bad, str(bad))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--scratch', default=os.path.join(tempfile.gettempdir(), 'gold_ema10_import_e2e'))
    ap.add_argument('--keep', action='store_true', help='leave the scratch store on disk afterwards')
    a = ap.parse_args()
    scratch = Path(a.scratch)
    shutil.rmtree(scratch, ignore_errors=True)
    data, other, manifest = scratch / 'data', scratch / 'other-data', scratch / 'manifest.json'
    real_before = snapshot(REAL_DATA)
    foreign = seed(data)
    created_ids: set[str] = set()
    all_uids: set[str] = set()
    pb_uids: set[str] = {LEGACY_UID}

    def note() -> dict:
        """Read the manifest and remember every uid the importer has produced so far."""
        mm = json.loads(manifest.read_text(encoding='utf-8'))
        all_uids.update(mm['trades'])
        created_ids.update(i for i, e in mm['tags'].items() if e['created'])
        if mm.get('playbook'):
            pb_uids.add(mm['playbook']['uid'])
        return mm

    proc = None
    try:
        proc = start_server(data)
        print(f'scratch server {SERVER} serving {data}')

        print('\n1. target guard')
        before = snapshot(data)
        rc, out = importer('--input', str(INPUT_PKL), data_dir=other, manifest=scratch / 'wrong.json')
        check('refuses when --server does not serve --data-dir', rc == 2 and 'does not appear to serve' in out)
        check('... and writes nothing', snapshot(data) == before and not other.exists())

        print('\n2. dry run')
        rc, out = importer('--input', str(INPUT_PKL), '--dry-run', data_dir=data, manifest=manifest)
        check('dry run succeeds', rc == 0)
        check('dry run writes nothing (store and manifest)', snapshot(data) == before and not manifest.exists())
        check(f'plan: playbook {LEGACY_UID} created; 11 tags created, PDH + 15m-demand referenced',
              f'{LEGACY_UID} -> create' in out and "{'create': 11, 'reference': 2}" in out)

        print('\n3. import with --limit 3, then all 4 from the CSV')
        rc, out = importer('--input', str(INPUT_PKL), '--limit', '3', data_dir=data, manifest=manifest)
        check('limited import creates 3 trades', rc == 0 and "trades   : {'create': 3}" in out)
        rc, out = importer('--input', str(INPUT_CSV), data_dir=data, manifest=manifest)
        check('CSV import of all 4 creates only the 4th', rc == 0 and "{'create': 1, 'unchanged': 3}" in out)
        m = note()
        check('manifest: playbook, 11 created + 2 referenced tags, 4 trades',
              bool(m['playbook']) and len(m['trades']) == 4 and len(created_ids) == 11 and len(m['tags']) == 13)
        after = snapshot(data)
        check('documents it did not create are byte-identical', all(after.get(k) == v for k, v in foreign.items()))

        print('\n4. documents vs a real GOLD_DUKA trade')
        trades = {t['uid']: t for t in get('/api/store/trades')}
        ours = [trades[u] for u in m['trades']]
        real = json.loads((REAL_DATA / 'trades' / f'{REAL_GOLD_TRADE}.json').read_text(encoding='utf-8'))
        for t in ours:
            md = t['metadata']
            print(f'    {t["backtestDate"]} {t["direction"]:<5} entry {md["entryTimeOfDay"]} {md["entryDayOfWeek"]} '
                  f'exit {md["exitTimeOfDay"]} {md["exitDayOfWeek"]} R={t["rMultiple"]:+.3f} maxRR={t["maxRR"]:.2f} '
                  f'pot={t["potentialMaxRR"]:.2f} {t["closeReason"]} '
                  f'tags={md["patternTags"] + md["entryZoneTags"] + md["interactionTags"]}')
        for t in ours:
            compare_with_real(t, real)
        by_case = {t['comment'].split('(')[1].split(')')[0]: t for t in ours}
        check('BST fill: entryTimeOfDay is London (06:14), not UTC (05:14)',
              by_case['tp']['metadata']['entryTimeOfDay'] == '06:14' and by_case['tp']['backtestDate'] == '2025-07-15')
        check('Sunday-evening fill is filed under Monday', by_case['sunday']['backtestDate'] == '2026-09-21'
              and by_case['sunday']['metadata']['entryDayOfWeek'] == 'Sun')
        check('eod exit -> timeout, stop -> stop_loss, 2R -> take_profit',
              (by_case['eod']['closeReason'], by_case['stop']['closeReason'], by_case['tp']['closeReason'])
              == ('timeout', 'stop_loss', 'take_profit'))
        tags = {t['id']: t for t in get('/api/store/tag-definitions')}
        check('foreign PDH tag untouched, 15m-demand not written (app default)',
              tags['pdh'].get('color') == '#123456' and '15m-demand' not in tags)
        check('created tags carry exactly id/name/type/color/updatedAt',
              all(set(tags[i]) == {'id', 'name', 'type', 'color', 'updatedAt'} for i in created_ids))
        pb = next(p for p in get('/api/store/playbooks') if p['uid'] == m['playbook']['uid'])
        check('playbook doc: legacy uid for "10ema", description set',
              pb['uid'] == LEGACY_UID and pb['name'] == '10ema' and pb['description'].startswith('Gold (XAU/USD)'))

        print('\n5. the app itself, on fresh profiles, against this store (vitest)')
        check('app sync e2e (vitest) passes', vitest('app_sync', data, manifest))

        print('\n6. re-run is a no-op; a changed input updates just those trades')
        before = snapshot(data)
        rc, out = importer('--input', str(INPUT_PKL), data_dir=data, manifest=manifest)
        check('identical re-run writes nothing', rc == 0 and "{'unchanged': 4}" in out and snapshot(data) == before)
        import pandas as pd
        df = pd.read_pickle(INPUT_PKL)
        df.loc[df['close_reason'] == 'tp', 'comment'] += ' - comment edited'
        edited_input = scratch / 'edited.pkl'
        df.to_pickle(edited_input)
        rc, out = importer('--input', str(edited_input), data_dir=data, manifest=manifest)
        check('two changed comments -> exactly two updates', rc == 0 and "{'unchanged': 2, 'update': 2}" in out)

        print('\n7. a trade edited in the app is left alone')
        victim = by_case['stop']['uid']
        doc = get(f'/api/store/trades/{victim}')
        doc.update(comment='edited in the app', updatedAt='2099-01-01T00:00:00.000Z', id=7, playbookId=3)
        put(f'/api/store/trades/{victim}', doc)
        rc, out = importer('--input', str(edited_input), data_dir=data, manifest=manifest)
        check('edited trade reported and skipped', rc == 0 and "'skip-edited-in-app': 1" in out
              and get(f'/api/store/trades/{victim}')['comment'] == 'edited in the app')

        print('\n8. --delete tombstones only what the importer created and still owns')
        rc, out = importer('--delete', data_dir=data, manifest=manifest)
        trades = {t['uid']: t for t in get('/api/store/trades')}
        tags = {t['id']: t for t in get('/api/store/tag-definitions')}
        pbs = {p['uid']: p for p in get('/api/store/playbooks')}
        untouched = [u for u in m['trades'] if u != victim]
        check('delete succeeds', rc == 0)
        check('the 3 untouched imported trades are tombstones carrying the whole last document',
              all(trades[u].get('deletedAt') and trades[u].get('entryPrice') and trades[u].get('backtestDate')
                  and trades[u]['updatedAt'] == trades[u]['deletedAt'] for u in untouched))
        check('the trade edited in the app is kept, live', 'deletedAt' not in trades[victim]
              and trades[victim]['comment'] == 'edited in the app')
        check('created tags tombstoned (deletedAt); PDH and 15m-demand untouched',
              all(tags[i].get('deletedAt') for i in created_ids)
              and 'deletedAt' not in tags['pdh'] and tags['pdh']['color'] == '#123456'
              and 'deletedAt' not in tags.get('15m-demand', {}))
        check('playbook tombstoned', bool(pbs[LEGACY_UID].get('deletedAt')))
        after = snapshot(data)
        check('copies of real documents still byte-identical', all(after.get(k) == v for k, v in foreign.items()))
        rc, out = importer('--delete', '--force', data_dir=data, manifest=manifest)
        check('--delete --force also tombstones the app-edited trade',
              rc == 0 and bool(get(f'/api/store/trades/{victim}').get('deletedAt')))

        print('\n9. re-import after deletes')
        rc, out = importer('--input', str(INPUT_PKL), data_dir=data, manifest=manifest)
        m2 = note()
        check('after its own --delete: re-creates tags, the playbook (fresh pb- uid) and the trades (fresh uids)',
              rc == 0 and m2['playbook']['uid'].startswith('pb-') and len(m2['trades']) == 4
              and not set(m2['trades']) & set(m['trades']) and "{'create': 4}" in out
              and sum(e['created'] for e in m2['tags'].values()) == 11)
        gone = next(iter(m2['trades']))
        put(f'/api/store/trades/{gone}', {**get(f'/api/store/trades/{gone}'), 'deletedAt': '2099-01-03T00:00:00.000Z'})
        rc, out = importer('--input', str(INPUT_PKL), data_dir=data, manifest=manifest)
        check('a trade deleted in the app stays deleted', rc == 0 and "{'skip-deleted-in-app': 1, 'unchanged': 3}" in out
              and get(f'/api/store/trades/{gone}').get('deletedAt') == '2099-01-03T00:00:00.000Z')
        pb_doc = get(f'/api/store/playbooks/{m2["playbook"]["uid"]}')
        put(f'/api/store/playbooks/{m2["playbook"]["uid"]}', {**pb_doc, 'deletedAt': '2099-01-02T00:00:00.000Z'})
        rc, out = importer('--input', str(INPUT_PKL), data_dir=data, manifest=manifest)
        check('playbook deleted in the app: refuses without --force', rc == 2 and 'was deleted in the app' in out)
        rc, out = importer('--input', str(INPUT_PKL), '--force', data_dir=data, manifest=manifest)
        m3 = note()
        check('--force re-creates the playbook under yet another uid, and the deleted trade under a fresh uid',
              rc == 0 and m3['playbook']['uid'] not in (m2['playbook']['uid'], LEGACY_UID)
              and gone not in m3['trades'] and len(m3['trades']) == 4 and "{'create': 1, 'unchanged': 3}" in out)

        print('\n10. file fallback with the server stopped')
        importer('--delete', data_dir=data, manifest=manifest)
        stop_server(proc)
        proc = None
        rc, out = importer('--input', str(INPUT_PKL), data_dir=data, manifest=manifest)
        check('server down -> writes the files itself', rc == 0 and 'not reachable - writing files' in out
              and "{'create': 4}" in out)
        proc = start_server(data)
        m4 = note()
        check('restarted server serves the file-written trades', set(m4['trades']) <= {t['uid'] for t in get('/api/store/trades')})
        stop_server(proc)
        proc = None
        rc, out = importer('--delete', data_dir=data, manifest=manifest)
        files = {p.stem: json.loads(p.read_text(encoding='utf-8')) for p in (data / 'trades').glob('*.json')}
        check('--delete writes tombstone files too', rc == 0 and all(files[u].get('deletedAt') for u in m4['trades']))

        print('\n11. --delete after a profile has already synced (vitest)')
        proc = start_server(data)
        rc, out = importer('--input', str(INPUT_PKL), data_dir=data, manifest=manifest)
        check('fresh import for the demo', rc == 0)
        note()
        check('the delete sticks: the profile drops the trades, playbook and tags, and pushes nothing back',
              vitest('app_delete', data, manifest))
    finally:
        stop_server(proc)
        # The running app may legitimately write to the real store meanwhile (the trader using it);
        # what must never appear there is anything this test created.
        real_after = snapshot(REAL_DATA)
        new_files = [k for k in real_after if k not in real_before]
        leaked = [k for k in new_files if Path(k).stem in all_uids | pb_uids
                  or (k.startswith('tag-definitions') and Path(k).stem in created_ids)]
        check('nothing from this test reached backtester/server/data', not leaked, str(leaked))
        if new_files:
            print(f'  (the running app wrote {len(new_files)} new file(s) to the real store meanwhile: '
                  f'{sorted({k.split(os.sep)[0] for k in new_files})})')
        if not a.keep:
            shutil.rmtree(scratch, ignore_errors=True)
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} checks passed')
    for name, _, detail in failed:
        print(f'  FAILED: {name} {detail}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
