"""
Rebuild the gold session-relationship study: python gold_sessions/build.py

Writes (all in this folder):
  results.json       every table in machine-readable form (structure in its README key)
  sessions.csv       one row per trading day: each session's measures and state (+ core-hours variant)
  csv/*.csv          the same tables as results.json, one CSV each
  report.md          the write-up (report.py)
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import analysis  # noqa: E402
import report  # noqa: E402
import sessions_data as sd  # noqa: E402

CSV_DIR = HERE / 'csv'


def _clock(m: pd.Series) -> pd.Series:
    return m.map(lambda x: '' if pd.isna(x) else '%02d:%02d' % (int(x) // 60, int(x) % 60))


def sessions_csv(tables: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """Default-variant measures for every session, then the core-hours variant (core_ prefix)."""
    t = tables['default']
    out = t[['sess_ny', 'date', 'year', 'half', 'dow', 'mismatch', 'ny_short', 'next_gap_days']].copy()
    out.insert(5, 'dow_name', [analysis.DOW_NAME[d] for d in t['dow']])
    for s in sd.SESSIONS:
        for f in ('open', 'high', 'low', 'close', 'range', 'er', 'rr', 'state', 'note', 'n_bars'):
            out[f'{s}_{f}'] = t[f'{s}_{f}']
        out[f'{s}_t_high'] = _clock(t[f'{s}_t_high'])
        out[f'{s}_t_low'] = _clock(t[f'{s}_t_low'])
        out[f'{s}_high_first'] = t[f'{s}_high_first']
    c = tables['core']
    for s in sd.SESSIONS:
        for f in ('open', 'high', 'low', 'close', 'range', 'er', 'rr', 'state', 'note'):
            out[f'core_{s}_{f}'] = c[f'{s}_{f}']
    for col in out.columns:
        if out[col].dtype.kind != 'f':
            continue
        if col.endswith(('_high_first', '_n_bars')):
            out[col] = out[col].astype('Int64')
        elif col.endswith(('_er', '_rr')):
            out[col] = out[col].round(4)
        else:                                   # prices and ranges (3 decimals, as in the data)
            out[col] = out[col].round(3)
    return out


def main() -> None:
    t0 = time.time()
    print('gold_sessions: building ...', flush=True)
    results, csvs, tables = analysis.run()
    with open(HERE / 'results.json', 'w', encoding='utf-8') as fh:
        json.dump(results, fh, indent=1, allow_nan=False)
    CSV_DIR.mkdir(exist_ok=True)
    for name, df in csvs.items():
        df.to_csv(CSV_DIR / f'{name}.csv', index=False, float_format='%.5g')
    sessions_csv(tables).to_csv(HERE / 'sessions.csv', index=False)
    report.write(results, HERE / 'report.md')
    print(f'done in {time.time() - t0:.0f}s: results.json, sessions.csv, csv/*.csv, report.md', flush=True)


if __name__ == '__main__':
    np.seterr(all='ignore')
    main()
