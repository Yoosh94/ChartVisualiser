"""
Chart-timeframe comparison: 3m/10 EMA (main study) vs 1m/10, 5m/10 and 3m/9 EMA universes, by fill
window, by 30-minute slot and by entry mode, for the candle_b10 and pivot stops. In-sample only
(the 1m pivot configuration taken forward is checked out of sample in oos.py).

  python build_universe.py --tf 1 --ema 10     (and --tf 5 --ema 10, --tf 3 --ema 9) first
  python agents/timing/cross_tf.py             -> reports/timing_tf_*.csv

Each universe is loaded, reduced to the two stops and the needed columns, summarised and freed
before the next one (the 1m universe is ~3x the 3m one).

Ambiguous fills (a 1m fill bar that also reaches the stop) count as full losses in the engine. In
fixed/next mode the other ordering (low first) would have cancelled the order, so dropping those
trades is the exact optimistic bound; for trail it approximates "the trade survived". All three
treatments of evalkit.amb_variant are reported: "pess" = engine, "mid" = O-H-L-C path heuristic,
"opt" = ambiguous fills removed.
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
from build_features import FOCUS, slot_of, window_of  # noqa: E402
from _memutil import mem  # noqa: E402

REPORTS = ROOT / 'reports'
UNIVERSES = ((3, 10), (1, 10), (5, 10), (3, 9))
STOPS = ('candle_b10', 'pivot')
FOCUS_SLOTS = ('06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30')


def label(tf: int, ema_n: int) -> str:
    return f'{tf}m{ema_n}'


def prep(df: pd.DataFrame) -> pd.DataFrame:
    df = K.valid(df).copy()
    lm = df['lon_min'].to_numpy()
    df['time_window'] = window_of(lm)
    df['time_slot30'] = slot_of(lm, 30)
    df['time_in_focus'] = (lm >= FOCUS[0]) & (lm < FOCUS[1])
    return df


def summarise(df: pd.DataFrame, bo: K.Booter, months: float, key: dict, boot_store: dict) -> list[dict]:
    rows = []
    for variant in K.AMB_VARIANTS:
        d = K.amb_variant(df, variant)
        seg = {'focus_0600_1000': d[d['time_in_focus']], 'rest_of_day': d[~d['time_in_focus']], 'all_day': d}
        for w, g in d.groupby('time_window', observed=True):
            seg[str(w)] = g
        for s in FOCUS_SLOTS:
            seg['slot_' + s] = d[d['time_slot30'] == s]
        for name, g in seg.items():
            rows.append({**key, 'variant': variant, 'segment': name, **K.seg_stats(g, bo, months)})
            if name in ('focus_0600_1000', 'all_day'):
                R = K.tp_matrix(g)
                boot_store[(*key.values(), variant, name)] = bo.boot_means(R, g['sess_ny'].to_numpy())
    return rows


def main():
    t0 = time.time()
    m1 = E.load_m1()
    bo = K.Booter(m1['sess_ny'])

    rows, boots = [], {}
    for tf, ema_n in UNIVERSES:
        if not E.universe_path(tf, ema_n).exists():
            print(f'missing {E.universe_path(tf, ema_n).name}; run build_universe.py --tf {tf} --ema {ema_n}')
            continue
        V = K.load_view(tf, ema_n, STOPS, m1=m1)
        print(f'{label(tf, ema_n)} loaded ({time.time() - t0:.0f}s, {mem()})', flush=True)
        for stop in STOPS:
            d = prep(V.pop(stop))
            for mode in E.MODES:
                g = d[d['mode'] == mode]
                key = {'chart': label(tf, ema_n), 'mode': mode, 'stop': stop}
                rows += summarise(g[~g['is_oos']], bo, K.IS_MONTHS, key, boots)
            del d
        del V
        gc.collect()
        print(f'{label(tf, ema_n)} done ({time.time() - t0:.0f}s, {mem()})', flush=True)

    out = pd.DataFrame(rows)
    REPORTS.mkdir(exist_ok=True)
    out.to_csv(REPORTS / 'timing_tf_segments.csv', index=False, float_format='%.4f')

    # paired differences vs the main 3m/10 chart (same resampled sessions on both sides)
    diffs = []
    for (chart, mode, stop, variant, seg), b in boots.items():
        base = boots.get(('3m10', mode, stop, variant, seg))
        if chart == '3m10' or base is None:
            continue
        pt = out[(out['chart'] == chart) & (out['mode'] == mode) & (out['stop'] == stop)
                 & (out['variant'] == variant) & (out['segment'] == seg)].iloc[0]
        pb = out[(out['chart'] == '3m10') & (out['mode'] == mode) & (out['stop'] == stop)
                 & (out['variant'] == variant) & (out['segment'] == seg)].iloc[0]
        dd = b - base
        for j, tp in enumerate(K.TPS):
            lo, hi = np.nanpercentile(dd[:, j], [2.5, 97.5])
            diffs.append({'chart': chart, 'vs': '3m10', 'mode': mode, 'stop': stop, 'variant': variant,
                          'segment': seg, 'tp': tp, 'diff': pt[f'exp_tp{tp:g}'] - pb[f'exp_tp{tp:g}'],
                          'lo': lo, 'hi': hi})
    pd.DataFrame(diffs).to_csv(REPORTS / 'timing_tf_diffs.csv', index=False, float_format='%.4f')
    print(f'wrote timing_tf_*.csv ({time.time() - t0:.0f}s, {mem()})')


if __name__ == '__main__':
    main()
