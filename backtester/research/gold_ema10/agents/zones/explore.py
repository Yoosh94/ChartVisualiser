"""
In-sample exploration for the zones agent (never touches OOS). Prints compact tables.

  python agents/zones/explore.py
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import stats as S

KEYS = [(d, tf) for d in ('base', 'ob', 'pivot') for tf in (15, 30)]


def line(label, df, months=S.IS_MONTHS, n_boot=1000):
    s = S.seg_stats(df, months, ci_tps=(1.0, 2.0), n_boot=n_boot)
    if s['n'] == 0:
        return f'{label:34s} n=0'
    c1, c2 = s['ci_1'], s['ci_2']
    return (f"{label:34s} n={s['n']:5d} {s['per_month']:5.1f}/mo | "
            f"P>=.5 {100*s['hit_0.5']:4.1f} 1 {100*s['hit_1']:4.1f} 2 {100*s['hit_2']:4.1f} "
            f"3 {100*s['hit_3']:4.1f} 5 {100*s['hit_5']:4.1f} | E1 {s['exp_1']:+.3f} [{c1[0]:+.2f},{c1[1]:+.2f}] "
            f"E2 {s['exp_2']:+.3f} [{c2[0]:+.2f},{c2[1]:+.2f}] E3 {s['exp_3']:+.3f} | medR {s['med_maxR']:.2f}")


def segments(v):
    segs = [('baseline', v), ('no zone', v[~v['zone_any']]), ('zone_any', v[v['zone_any']])]
    for d, tf in KEYS:
        segs.append((f'{d}_{tf}', v[v[f'zone_{d}_{tf}']]))
    for d in ('base', 'ob', 'pivot'):
        segs.append((f'{d} (15|30)', v[v[f'zone_{d}_15'] | v[f'zone_{d}_30']]))
    segs += [('15m any', v[v['zone_15_any']]), ('30m any', v[v['zone_30_any']]),
             ('both tf', v[v['zone_both_tf']])]
    return segs


def main():
    views = S.load()
    views = {k: v[~v['is_oos']] for k, v in views.items()}          # IN-SAMPLE ONLY
    v = views[('candle_b10', 'fixed')]
    f = v[v['focus']]

    print('=== 1. fixed / candle_b10 / 06-10 London / IS ===')
    for lab, seg in segments(f):
        print(line(lab, seg))

    for key in [('candle_b10', 'trail'), ('pivot', 'fixed'), ('pivot', 'trail')]:
        print(f'\n=== 2. {key[1]} / {key[0]} / 06-10 / IS ===')
        fv = views[key][views[key]['focus']]
        for lab, seg in segments(fv):
            print(line(lab, seg))

    print('\n=== 3. by direction (fixed / candle_b10 / 06-10 / IS) ===')
    for dname, dv in (('L', 1), ('S', -1)):
        fd = f[f['dir'] == dv]
        for lab, seg in segments(fd):
            print(line(f'{dname} {lab}', seg))

    print('\n=== 4. fresh vs retest (fixed / candle_b10 / 06-10 / IS) ===')
    for d, tf in KEYS:
        p = f'zone_{d}_{tf}'
        z = f[f[p]]
        print(line(f'{p} fresh', z[z[f'{p}_fresh']]))
        print(line(f'{p} retest', z[~z[f'{p}_fresh']]))
        print(line(f'{p} touch>=3', z[z[f'{p}_touch_num'] >= 3]))

    print('\n=== 5. lookback (fixed / candle_b10 / 06-10 / IS) ===')
    for d, tf in KEYS:
        p = f'zone_{d}_{tf}'
        for L in (10, 20, 40):
            col = p if L == 20 else f'{p}_lb{L}'
            print(line(f'{p} lb{L}', f[f[col]]))
    for L in (10, 20, 40):
        col = 'zone_any' if L == 20 else f'zone_any_lb{L}'
        print(line(f'zone_any lb{L}', f[f[col]]))

    print('\n=== 6. confluence (fixed / candle_b10 / 06-10 / IS) ===')
    for c in range(0, 6):
        seg = f[f['zone_confluence'] == c] if c < 5 else f[f['zone_confluence'] >= 5]
        print(line(f'confluence {c}{"+" if c == 5 else ""}', seg))
    for c in (1, 2, 3):
        print(line(f'n_defs {c}', f[f['zone_n_defs'] == c]))

    print('\n=== 7. rest of the day (fixed / candle_b10 / outside 06-10 / IS) ===')
    r = v[~v['focus']]
    for lab, seg in segments(r):
        print(line(lab, seg))


if __name__ == '__main__':
    main()
