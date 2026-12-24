"""
Headline performance of the base setup: every entry mode x stop, under both intrabar treatments
(engine = conservative lower bound; path = the stops agent's 1m path heuristic), IS vs OOS,
06:00-10:00 London vs the whole day.

  python synthesis/headline.py        -> reports/synthesis_headline.csv
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate as V  # noqa: E402

STOPS = [('candle_b10', 'engine'), ('candle_b10_path', 'path'), ('pivot', 'engine'), ('pivot_path', 'path')]


def main():
    rows = []
    for mode in V.E.MODES:
        for stop, rule in STOPS:
            for wname, window in (('06-10', V.WINDOW), ('all day', None)):
                df = V.frame(stop, mode, window=window)
                df = df[np.isfinite(df['mfe_eod'])]          # path files: NaN = order cancelled
                for split, sub in (('IS', df[~df['is_oos']]), ('OOS', df[df['is_oos']])):
                    r = V.evaluate(sub)
                    lo, hi = V.session_bootstrap(sub, 2.0)
                    rows.append({'mode': mode, 'stop': stop.replace('_path', ''), 'intrabar': rule,
                                 'window': wname, 'split': split, **{k: v for k, v in r.items() if k != 'label'},
                                 'exp_2R_lo': lo, 'exp_2R_hi': hi,
                                 'median_risk_usd': float(sub['risk'].median())})
    out = pd.DataFrame(rows)
    out.to_csv(V.E.ROOT / 'reports' / 'synthesis_headline.csv', index=False)
    pd.set_option('display.width', 250)
    cols = ['mode', 'stop', 'intrabar', 'window', 'split', 'n', 'per_month', 'hit_1R', 'hit_2R', 'hit_3R',
            'exp_1R', 'exp_2R', 'exp_2R_lo', 'exp_2R_hi', 'exp_3R', 'median_risk_usd']
    print(out[cols].round(3).to_string(index=False))


if __name__ == '__main__':
    main()
