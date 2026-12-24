"""
Out-of-sample check (fills 2025-01-01 -> 2026-09-21) for the handful of timing configurations
taken forward from the in-sample analysis, plus the trader's own pre-specified 06:00-10:00
hypothesis. Nothing here was used to choose anything; the list below was fixed from IS results.

  python agents/timing/oos.py        -> reports/timing_oos.csv, reports/timing_oos_diffs.csv
"""
from __future__ import annotations

import gc
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(HERE)]
import engine as E  # noqa: E402
import evalkit as K  # noqa: E402
from build_features import FOCUS  # noqa: E402
from _memutil import mem  # noqa: E402

REPORTS = ROOT / 'reports'
FEATURES = ROOT / 'features' / 'timing.pkl'
CORE = (('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10'), ('trail', 'pivot'))


def focus(d):
    return ((d['lon_min'] >= FOCUS[0]) & (d['lon_min'] < FOCUS[1])).to_numpy()


def every(d):
    return np.ones(len(d), bool)


def vol_trend(level):
    return lambda d: (d['time_vol_trend'].astype(str) == level).to_numpy()


def both(f, g):
    return lambda d: f(d) & g(d)


# (label, filter, comparison filter for a paired difference or None)
CONFIGS_3M = (
    ('baseline: all fills', every, None),
    ('trader hypothesis: fills 06:00-10:00', focus, lambda d: ~focus(d)),
    ('recommended: 3m ATR contracting over the last hour (all day)', vol_trend('contracting'),
     vol_trend('expanding')),
    ('recommended: ATR contracting, fills 06:00-10:00', both(vol_trend('contracting'), focus),
     both(vol_trend('expanding'), focus)),
)
TIME_STOPS = (('fixed', 'candle_b10', '60'), ('fixed', 'pivot', '240'), ('trail', 'candle_b10', '60'),
              ('trail', 'pivot', '240'))


def stats_rows(d, key, bo, horizon='eod'):
    rows = []
    for per, sel in (('IS 2020-24', ~d['is_oos'].to_numpy()), ('OOS 2025-26', d['is_oos'].to_numpy())):
        months = K.IS_MONTHS if per.startswith('IS') else K.OOS_MONTHS
        rows.append({**key, 'period': per, **K.seg_stats(d[sel], bo, months, horizon)})
    for y, g in d[d['is_oos'].to_numpy()].groupby('year'):
        rows.append({**key, 'period': f'OOS {y}', **K.seg_stats(g, bo, np.nan, horizon)})
    return rows


def diff_rows(d, fa, fb, key, bo):
    rows = []
    for per, sel in (('IS 2020-24', ~d['is_oos'].to_numpy()), ('OOS 2025-26', d['is_oos'].to_numpy())):
        a, b = d[sel & fa(d)], d[sel & fb(d)]
        dc = bo.diff_ci(K.tp_matrix(a), a['sess_ny'].to_numpy(), K.tp_matrix(b), b['sess_ny'].to_numpy())
        for j, tp in enumerate(K.TPS):
            rows.append({**key, 'period': per, 'n_a': len(a), 'n_b': len(b), 'tp': tp,
                         'diff': dc[0, j], 'lo': dc[1, j], 'hi': dc[2, j]})
    return rows


def main():
    t0 = time.time()
    m1 = E.load_m1()
    bo = K.Booter(m1['sess_ny'])
    F = pd.read_pickle(FEATURES)
    rows, diffs = [], []

    V = K.load_view(3, 10, ('candle_b10', 'pivot'), m1=m1)
    views3 = {}
    for mode, stop in CORE:
        d = K.valid(V[stop])
        views3[(mode, stop)] = d[d['mode'] == mode].join(F, on='trade_id')
    del V
    for (mode, stop), d0 in views3.items():
        for variant in (('pess', 'mid') if stop == 'candle_b10' else ('pess',)):
            d = K.amb_variant(d0, variant)
            for label, f, g in CONFIGS_3M:
                key = {'chart': '3m10', 'mode': mode, 'stop': stop, 'variant': variant, 'config': label,
                       'exit': 'TP or eod'}
                rows += stats_rows(d[f(d)], key, bo)
                if g is not None:
                    diffs += diff_rows(d, f, g, {**key, 'vs': 'expanding' if 'contracting' in label else 'rest of day'}, bo)
    for mode, stop, h in TIME_STOPS:
        d = views3[(mode, stop)]
        key = {'chart': '3m10', 'mode': mode, 'stop': stop, 'variant': 'pess', 'config': 'baseline: all fills',
               'exit': f'TP or {h}-min time stop'}
        rows += stats_rows(d, key, bo, horizon=h)
    print(f'3m done ({time.time() - t0:.0f}s, {mem()})', flush=True)

    # 1m chart with the pivot stop vs the 3m chart (paired by session)
    V1 = K.load_view(1, 10, ('pivot',), m1=m1)
    d1 = K.valid(V1.pop('pivot'))
    del V1
    gc.collect()
    for mode in ('fixed', 'trail'):
        d = d1[d1['mode'] == mode]
        base = views3[(mode, 'pivot')]
        for label, f in (('1m chart: all fills', every), ('1m chart: fills 06:00-10:00', focus)):
            key = {'chart': '1m10', 'mode': mode, 'stop': 'pivot', 'variant': 'pess', 'config': label,
                   'exit': 'TP or eod'}
            rows += stats_rows(d[f(d)], key, bo)
            for per, sel_a, sel_b in (('IS 2020-24', ~d['is_oos'].to_numpy(), ~base['is_oos'].to_numpy()),
                                      ('OOS 2025-26', d['is_oos'].to_numpy(), base['is_oos'].to_numpy())):
                a, b = d[sel_a & f(d)], base[sel_b & f(base)]
                dc = bo.diff_ci(K.tp_matrix(a), a['sess_ny'].to_numpy(), K.tp_matrix(b), b['sess_ny'].to_numpy())
                for j, tp in enumerate(K.TPS):
                    diffs.append({**key, 'vs': '3m10 same mode/stop/window', 'period': per, 'n_a': len(a),
                                  'n_b': len(b), 'tp': tp, 'diff': dc[0, j], 'lo': dc[1, j], 'hi': dc[2, j]})
    del d1
    gc.collect()
    print(f'1m done ({time.time() - t0:.0f}s, {mem()})', flush=True)

    REPORTS.mkdir(exist_ok=True)
    pd.DataFrame(rows).to_csv(REPORTS / 'timing_oos.csv', index=False, float_format='%.4f')
    pd.DataFrame(diffs).to_csv(REPORTS / 'timing_oos_diffs.csv', index=False, float_format='%.4f')
    print(f'wrote timing_oos*.csv ({time.time() - t0:.0f}s, {mem()})')


if __name__ == '__main__':
    main()
