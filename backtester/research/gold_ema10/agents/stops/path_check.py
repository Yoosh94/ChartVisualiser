"""
How reliable is the intrabar path heuristic (bullish bar O->L->H->C, otherwise O->H->L->C)?
It can't be checked on 1m bars without ticks, so check it one scale up: build 2m / 3m / 5m bars
from the 1m data and use the 1m bars inside each to see whether its high or its low printed first.
Bars whose high and low fall in the same 1m bar are unresolvable and left out.

Also checks the exact situation the heuristic re-scores: a bar that opened below a level, traded
below a stop under it and closed above its open with its high above the level ("dip then break").

  python agents/stops/path_check.py
Writes reports/stops_path_check.csv.
"""
import numpy as np
import pandas as pd

import common as C

E = C.E


def order_stats(m1, tf, lon_lo=0, lon_hi=1440):
    b = E.make_bars(m1, tf)
    h1, l1 = m1['h'], m1['l']
    i0, i1 = b['i0'], b['i1']
    n = len(i0)
    full = (i1 - i0) == tf
    # first 1m row (offset) reaching the bar high / low
    offs = np.arange(tf)
    rows = i0[:, None] + np.minimum(offs[None, :], (i1 - i0 - 1)[:, None])
    hh = h1[rows]
    ll = l1[rows]
    jh = np.argmax(hh >= b['h'][:, None], axis=1)
    jl = np.argmax(ll <= b['l'][:, None], axis=1)
    resolvable = full & (jh != jl)
    low_first = jl < jh
    bull = b['c'] > b['o']
    lm = b['lon_min']
    win = (lm >= lon_lo) & (lm < lon_hi)
    out = {}
    for name, m in (('bull', bull), ('bear_or_doji', ~bull)):
        sel = resolvable & win & m
        out[name] = (int(sel.sum()), float(low_first[sel].mean()), float((full & win & m & ~resolvable).sum() / max((full & win & m).sum(), 1)))
    # "dip then break": bullish bar, open in the lower part, long lower wick: the case re-scored
    rng = b['h'] - b['l']
    wick_lo = (np.minimum(b['o'], b['c']) - b['l']) / np.where(rng > 0, rng, np.nan)
    dip = bull & (wick_lo >= 0.25) & ((b['h'] - b['c']) / np.where(rng > 0, rng, np.nan) <= 0.5)
    sel = resolvable & win & dip
    out['bull_long_lower_wick'] = (int(sel.sum()), float(low_first[sel].mean()), np.nan)
    return out


def main():
    m1 = E.load_m1()
    rows = []
    for tf in (2, 3, 5):
        for wname, lo, hi in (('all', 0, 1440), ('06-10', 360, 600)):
            for k, (n, p, unres) in order_stats(m1, tf, lo, hi).items():
                rows.append({'bar_tf': tf, 'window': wname, 'bar_type': k, 'n_resolvable': n,
                             'p_low_first': p, 'share_unresolvable': unres,
                             'heuristic_accuracy': p if k != 'bear_or_doji' else 1 - p})
    df = pd.DataFrame(rows)
    df.to_csv(C.REPORTS / 'stops_path_check.csv', index=False, float_format='%.4f')
    pd.set_option('display.width', 200)
    print(df.round(3).to_string(index=False))


if __name__ == '__main__':
    main()
