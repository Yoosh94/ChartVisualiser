"""
Compact per-trade data for the interactive report: every 06:00-10:00 London fill (all 3 entry
modes, both directions), the context flags the agents built, and outcomes for two stops under both
intrabar treatments at three horizons. R values are stored as integers (R x 100) to keep the page
small; null = no trade (the path heuristic says the order was cancelled first).

  python synthesis/dashboard_data.py   -> synthesis/dashboard_data.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate as V  # noqa: E402

E = V.E
OUT = Path(__file__).resolve().parent / 'dashboard_data.json'
SETS = {'b10e': 'candle_b10', 'b10p': 'candle_b10_path', 'pive': 'pivot', 'pivp': 'pivot_path'}
HOR = ('60', '240', 'eod')
FAMILIES = ('prevday', 'prevweek', 'asia', 'opens', 'prevmonth')
TOUCH = ('bounce', 'sweep', 'reclaim')


def r100(x: np.ndarray) -> list:
    return [None if not np.isfinite(v) else int(round(float(v) * 100)) for v in x]


def minutes(x: np.ndarray) -> list:
    return [-1 if not np.isfinite(v) else int(round(float(v))) for v in x]


def main():
    trades, outcomes = E.load_universe(3, 10)
    t = trades[(trades['lon_min'] >= 360) & (trades['lon_min'] < 600)].copy()
    t = t.sort_values(['fill_ts', 'mode', 'dir']).reset_index(drop=True)
    feats = V.load_features(('levels', 'zones', 'trend'))
    f = feats.reindex(t['trade_id'])

    fam = np.zeros(len(t), dtype=int)
    for bit, name in enumerate(FAMILIES):
        fam |= (f[f'lvl_ny_fam_{name}'].isin(TOUCH).to_numpy().astype(int) << bit)
    inter = f['lvl_ny_any'].map({'bounce': 1, 'sweep': 2, 'reclaim': 3}).fillna(0).astype(int)

    cols = {
        'mode': t['mode'].map({m: i for i, m in enumerate(E.MODES)}).tolist(),
        'long': (t['dir'] == 1).astype(int).tolist(),
        'slot': ((t['lon_min'] - 360) // 30).astype(int).tolist(),
        'year': (t['year'] - 2020).astype(int).tolist(),
        'openAir': (f['zone_ob_30_room_R'] >= 10).astype(int).tolist(),
        'dayOpen': f['lvl_ny_DO'].isin(TOUCH).astype(int).tolist(),
        'trend30': f['trend_30_slope_align'].map({'against': 0, 'neutral': 1, 'with': 2}).astype(int).tolist(),
        'levelFam': fam.tolist(),
        'levelHow': inter.tolist(),
        'zone': f['zone_any'].astype(int).tolist(),
        # trading day, for interval estimates clustered by day
        'sess': (t['sess_ny'] - t['sess_ny'].min()).astype(int).tolist(),
    }
    for key, stop in SETS.items():
        if stop in E.STOP_TYPES:
            oc = outcomes[outcomes['stop_type'] == stop].set_index('trade_id')
        else:
            oc = V.load_stop_outcomes(stop).set_index('trade_id')
        o = oc.reindex(t['trade_id'])
        for h in HOR:
            cols[f'{key}_mfe{h}'] = r100(o[f'mfe_{h}'].to_numpy())
            cols[f'{key}_rc{h}'] = r100(o[f'rclose_{h}'].to_numpy())
        for x in ('1R', '2R', '3R'):
            cols[f'{key}_t{x[0]}'] = minutes(o[f't_{x}'].to_numpy())
        if key in ('b10e', 'pive'):
            cols[f'{key}_risk'] = r100(o['risk'].to_numpy())

    meta = {
        'n': len(t),
        'modes': list(E.MODES),
        'years': list(range(2020, 2027)),
        'oosFromYear': 2025,
        'slots': ['%02d:%02d' % (6 + i // 2, 30 * (i % 2)) for i in range(8)],
        'families': list(FAMILIES),
        'dataEnd': t['fill_lon'].max(),
        'dataStart': t['fill_lon'].min(),
    }
    OUT.write_text(json.dumps({'meta': meta, 'cols': cols}, separators=(',', ':')))
    print(f'{len(t):,} trades -> {OUT} ({OUT.stat().st_size / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
