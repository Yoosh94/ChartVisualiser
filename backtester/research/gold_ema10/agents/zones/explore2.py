"""
In-sample exploration, part 2 (never touches OOS): zone descriptors, robustness of the
candidates, zone stop vs candle_b10 / pivot, room to the opposing zone.

  python agents/zones/explore2.py
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import stats as S
from explore import KEYS, line


def bins(label, v, col, edges):
    x = v[col]
    for lo, hi in zip(edges[:-1], edges[1:]):
        print(line(f'{label} [{lo:g},{hi:g})', v[(x >= lo) & (x < hi)]))


def grid(label, views, mask_fn):
    """Candidate across direction x mode x stop (06-10 IS)."""
    for (st, mode), v in views.items():
        f = v[v['focus']]
        m = mask_fn(f)
        for dname, d in (('L', 1), ('S', -1)):
            print(line(f'{label} {mode[:2]} {st[:6]} {dname}', f[m & (f['dir'] == d)]))
        print(line(f'{label} {mode[:2]} {st[:6]} both', f[m]))
        print(line(f'  complement {mode[:2]} {st[:6]}', f[~m]))


def years(label, v, mask_fn):
    f = v[v['focus']]
    m = mask_fn(f)
    for y in sorted(f['year'].unique()):
        print(line(f'{label} {y}', f[m & (f['year'] == y)]), '| rest', f'{S.seg_stats(f[~m & (f["year"] == y)], 12, ())["exp_1"]:+.3f}')


def main():
    views = S.load()
    views = {k: v[~v['is_oos']] for k, v in views.items()}          # IN-SAMPLE ONLY
    v = views[('candle_b10', 'fixed')]
    f = v[v['focus']]

    print('=== A. descriptors (fixed / candle_b10 / 06-10 / IS) ===')
    for d, tf in KEYS:
        p = f'zone_{d}_{tf}'
        z = f[f[p]]
        bins(f'{p} depth', z, f'{p}_depth', [0, 0.25, 0.5, 1.0, 99])
        bins(f'{p} height', z, f'{p}_height_atr', [0, 0.5, 1.0, 1.5, 99])
        bins(f'{p} age_h', z, f'{p}_age_h', [0, 2, 8, 24, 1e9])
        bins(f'{p} lag', z, f'{p}_lag_bars', [0, 3, 8, 99])
        print()

    print('=== B. candidates: robustness grid (06-10 IS) ===')
    cands = {
        'base(15|30)': lambda x: x['zone_base_15'] | x['zone_base_30'],
        'pivot_30 fresh': lambda x: x['zone_pivot_30'] & x['zone_pivot_30_fresh'],
        'no zone': lambda x: ~x['zone_any'],
    }
    for lab, fn in cands.items():
        grid(lab, views, fn)
        print()
    print('=== C. candidates by year (fixed / candle_b10 and fixed / pivot, 06-10 IS) ===')
    for lab, fn in cands.items():
        years(lab + ' b10', v, fn)
        years(lab + ' piv', views[('pivot', 'fixed')], fn)
        print()

    print('=== D. zone stop vs candle_b10 vs pivot, same trades (fixed, 06-10 IS) ===')
    for mode in ('fixed', 'trail'):
        for d, tf in KEYS:
            p = f'zone_{d}_{tf}'
            base = views[('candle_b10', mode)]
            base = base[base['focus'] & base[p]]
            zs = S.zone_stop_view(base, p)
            pv = views[('pivot', mode)]
            pv = pv[pv['focus'] & pv[p]]
            print(line(f'{mode[:2]} {p} candle_b10', base), f"riskATR {base['risk_atr'].median():.2f}")
            print(line(f'{mode[:2]} {p} pivot', pv), f"riskATR {pv['risk_atr'].median():.2f}")
            print(line(f'{mode[:2]} {p} ZONE stop', zs), f"riskATR {zs['risk_atr'].median():.2f}")
        print()

    print('=== E. room to the nearest opposing zone (fixed / candle_b10 / 06-10 / IS, all trades) ===')
    for col in ['zone_room_R'] + [f'zone_{d}_{tf}_room_R' for d, tf in KEYS]:
        bins(col, f, col, [0, 1e-9, 1, 2, 3, 5, 10, 20.0001])
        print()
    for col in ['zone_ob_15_room_atr', 'zone_ob_30_room_atr']:
        bins(col, f, col, [0, 1e-9, 1, 2, 4, 8, 20.0001])
        print()
    print('--- barrier test: P(mfe>=x | room>=x) vs P(mfe>=x | room<x), ob_15 / ob_30 / pivot_15 ---')
    for col in ['zone_ob_15_room_R', 'zone_ob_30_room_R', 'zone_pivot_15_room_R', 'zone_room_R']:
        for vv, tag in ((f, '06-10'), (v[~v['focus']], 'rest')):
            out = []
            for x in (1, 2, 3):
                far = vv[col] >= x
                out.append(f"x={x}: far {100 * (vv.loc[far, 'mfe_eod'] >= x).mean():.1f} (n={far.sum()}) "
                           f"near {100 * (vv.loc[~far, 'mfe_eod'] >= x).mean():.1f} (n={(~far).sum()})")
            print(f'{col:22s} {tag:5s} ' + ' | '.join(out))


if __name__ == '__main__':
    main()
