"""
In-sample threshold sensitivity for the zone definitions (never touches OOS).

  python agents/zones/variants.py

Variants (each on 15m and 30m), compared with the main definitions in the same table:
  base_imp2  : impulse range >= 2.0 x ATR (main: 1.5)
  base_long  : base of up to 6 small candles (main: 3)
  ob_disp    : BOS bar must itself be strong: range >= 1.0 x ATR and body >= 50% of range
  pivot_k3   : swing pivots with 3 bars each side (main: 2)
  pivot_k5   : 5 bars each side
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import build_features as BF
import stats as S
import zonelib as Z
from explore import line

E = Z.E
VARIANTS = {
    'base_imp2': ('base', dict(Z.PARAMS['base'], imp_range=2.0)),
    'base_long': ('base', dict(Z.PARAMS['base'], max_base=6)),
    'ob_disp': ('ob', dict(k=2, disp=(1.0, 0.5))),
    'pivot_k3': ('pivot', dict(k=3)),
    'pivot_k5': ('pivot', dict(k=5)),
}


def main():
    m1 = E.load_m1()
    b3 = E.make_bars(m1, 3)
    atr3 = E.atr(b3, 14)
    trades, _ = E.load_universe(3, 10)
    htf = {tf: E.make_bars(m1, tf) for tf in Z.TFS}
    keys = [(v, tf) for v in VARIANTS for tf in Z.TFS]
    zones = {}
    for v, tf in keys:
        defn, params = VARIANTS[v]
        zones[(v, tf)] = Z.build_zones(m1, defn, tf, htf[tf], params)
        print(f'{v:10s} {tf}m: {len(zones[(v, tf)]):6d} zones')
    feats = []
    for d in (1, -1):
        f, _ = BF.side_features(d, trades[trades['dir'] == d], zones, b3, htf, atr3, keys)
        feats.append(f)
    vf = pd.concat(feats, ignore_index=True).set_index('trade_id')
    cols = [c for c in vf.columns for v, tf in keys
            if c in (f'zone_{v}_{tf}', f'zone_{v}_{tf}_fresh', f'zone_{v}_{tf}_age_h')]

    views = S.load()
    views = {k: v[~v['is_oos']].join(vf[cols], on='trade_id') for k, v in views.items()}   # IS ONLY
    f = views[('candle_b10', 'fixed')]
    f = f[f['focus']]
    print('\n=== fixed / candle_b10 / 06-10 / IS: main definitions vs variants ===')
    rows = [(f'{d}_{tf}', f'zone_{d}_{tf}') for d in Z.DEFS for tf in Z.TFS] + \
           [(f'{v}_{tf}', f'zone_{v}_{tf}') for v, tf in keys]
    for lab, p in rows:
        print(line(lab, f[f[p]]))
        print(line(f'  {lab} fresh', f[f[p] & f[f'{p}_fresh']]))
        print(line(f'  {lab} fresh age<2h', f[f[p] & f[f'{p}_fresh'] & (f[f'{p}_age_h'] < 2)]))

    print('\n=== E[TP1] (n) across direction x mode x stop, 06-10 IS ===')
    for lab, p in rows:
        for sub in ('', '_fresh'):
            cells = []
            for (st, mode), v in views.items():
                fv = v[v['focus'] & v[p] & (v[f'{p}_fresh'] if sub else True)]
                for d in (1, -1):
                    x = fv[fv['dir'] == d]
                    r = E.tp_outcome_r(x, 1.0) if len(x) else np.array([np.nan])
                    cells.append(f'{np.nanmean(r):+.3f}({len(x)})')
            print(f'{lab + sub:22s} ' + ' '.join(cells))
    print('columns: [b10 fixed L, S] [b10 trail L, S] [pivot fixed L, S] [pivot trail L, S]')


if __name__ == '__main__':
    main()
