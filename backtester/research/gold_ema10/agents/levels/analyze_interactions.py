"""
Q1-Q3: does any level x interaction beat the unfiltered baseline / random walk in 06:00-10:00
London (IS only), robustly across direction, mode (fixed/trail), stop (candle_b10/pivot) and year?

  python analyze_interactions.py [--window W] [--k K] [--tag name]

Writes reports/levels_interactions[_tag].csv (one row per convention x segment x interaction) and
prints the ranked table. Segments: every level, every family, and "any level".
"""
from __future__ import annotations

import argparse

import numpy as np
import pandas as pd

import evalkit as K
import levels_lib as LL

CONFIGS = (('candle_b10', 'fixed'), ('candle_b10', 'trail'), ('pivot', 'fixed'), ('pivot', 'trail'))
YEARS = (2020, 2021, 2022, 2023, 2024)
INTS = ('bounce', 'sweep', 'reclaim', 'touch', 'supp', 'opp')


def int_mask(code: np.ndarray, it: str) -> np.ndarray:
    """touch = any of bounce/sweep/reclaim; supp = level on the supportive side of the signal close
    (below it for a long); opp = level on the opposing side."""
    if it == 'touch':
        return code >= LL.BOUNCE
    if it == 'supp':
        return code >= LL.NONE
    if it == 'opp':
        return code == LL.OPP
    return code == LL.CATS.index(it)


def load_codes(conv: str, w: int, k: float) -> pd.DataFrame:
    z = np.load(LL.ROOT / 'agents' / 'levels' / 'cache' / f'codes_{conv}.npz')
    c = z[f'w{w}_k{int(round(k * 100)):03d}']
    return pd.DataFrame(c, index=pd.Index(z['trade_id'], name='trade_id'), columns=list(LL.LEVELS))


def segments(codes: pd.DataFrame):
    """(segment name, per-trade code Series) for each level, family and 'any'."""
    out = [(name, codes[name]) for name in LL.LEVELS]
    arr = codes.to_numpy()
    for fam in LL.FAMILIES:
        idx = [i for i, n in enumerate(LL.LEVELS) if LL.FAMILY[n] == fam]
        out.append(('fam:' + fam, pd.Series(LL.strongest(arr, idx), index=codes.index)))
    out.append(('any', pd.Series(LL.strongest(arr), index=codes.index)))
    return out


def run(window: int, k: float, lo=K.FOCUS[0], hi=K.FOCUS[1], tp_main=1.0, tp_alt=2.0):
    V = K.Views()
    frames = {}
    for st, mode in CONFIGS:
        df = V.get(st, mode)
        df = df[(df['lon_min'] >= lo) & (df['lon_min'] < hi) & ~df['is_oos']].reset_index(drop=True)
        frames[(st, mode)] = (df, K.Boot(df) if (st, mode) == CONFIGS[0] else None,
                              K.tp_r(df, tp_main), K.tp_r(df, tp_alt))
    rows = []
    for conv in LL.CONVENTIONS:
        codes = load_codes(conv, window, k)
        for seg, code in segments(codes):
            for it in INTS:
                rec = {'conv': conv, 'segment': seg, 'interaction': it}
                for (st, mode), (df, bt, r1, r2) in frames.items():
                    m = int_mask(code.reindex(df['trade_id']).to_numpy(), it)
                    tag = f'{mode}/{st}'
                    if bt is not None:
                        s = K.seg_stats(df, m, bt, ci_tps=(tp_main, tp_alt), vs_rest=True,
                                        months=K.IS_MONTHS)
                        rec.update(s)
                        # direction and year cells in the default config
                        for dname, dv in (('L', 1), ('S', -1)):
                            dm = (df['dir'] == dv).to_numpy()
                            rec[f'n_{dname}'] = int((m & dm).sum())
                            rec[f'd1_{dname}'] = _diff(r1, m & dm, ~m & dm)
                            rec[f'd2_{dname}'] = _diff(r2, m & dm, ~m & dm)
                        yrs = df['year'].to_numpy()
                        pos1 = pos2 = ny_ok = 0
                        for y in YEARS:
                            ym = yrs == y
                            if (m & ym).sum() < 10:
                                continue
                            ny_ok += 1
                            pos1 += _diff(r1, m & ym, ~m & ym) > 0
                            pos2 += _diff(r2, m & ym, ~m & ym) > 0
                        rec['years'] = ny_ok
                        rec['yrs_pos1'] = pos1
                        rec['yrs_pos2'] = pos2
                    else:
                        rec[f'n_{tag}'] = int(m.sum())
                        rec[f'd1_{tag}'] = _diff(r1, m, ~m)
                        rec[f'd2_{tag}'] = _diff(r2, m, ~m)
                        for dname, dv in (('L', 1), ('S', -1)):
                            dm = (df['dir'] == dv).to_numpy()
                            rec[f'd1_{tag}_{dname}'] = _diff(r1, m & dm, ~m & dm)
                # robustness: share of the 8 config x direction cells with a positive difference
                cells1 = [rec.get(f'd1_{d}') for d in ('L', 'S')]
                for st, mode in CONFIGS[1:]:
                    tag = f'{mode}/{st}'
                    cells1 += [rec.get(f'd1_{tag}_L'), rec.get(f'd1_{tag}_S')]
                rec['cells_pos1'] = int(sum(c > 0 for c in cells1 if c is not None and np.isfinite(c)))
                rows.append(rec)
    return pd.DataFrame(rows)


def _diff(r, a, b):
    if a.sum() == 0 or b.sum() == 0:
        return np.nan
    return float(np.nanmean(r[a]) - np.nanmean(r[b]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--window', type=int, default=LL.DEFAULT_W)
    ap.add_argument('--k', type=float, default=LL.DEFAULT_K)
    ap.add_argument('--tag', default='')
    ap.add_argument('--lo', type=int, default=K.FOCUS[0])
    ap.add_argument('--hi', type=int, default=K.FOCUS[1])
    ap.add_argument('--grid', action='store_true', help='every window x tolerance -> *_grid.csv')
    args = ap.parse_args()
    if args.grid:
        parts = []
        for w in LL.WINDOWS:
            for k in LL.KS:
                r = run(w, k, args.lo, args.hi)
                r.insert(0, 'k', k)
                r.insert(0, 'W', w)
                parts.append(r)
                print(f'W={w} k={k}: done', flush=True)
        out = LL.ROOT / 'reports' / f'levels_interactions_grid{("_" + args.tag) if args.tag else ""}.csv'
        pd.concat(parts).to_csv(out, index=False, float_format='%.4f')
        print('->', out)
        return
    res = run(args.window, args.k, args.lo, args.hi)
    out = LL.ROOT / 'reports' / f'levels_interactions{("_" + args.tag) if args.tag else ""}.csv'
    res.to_csv(out, index=False, float_format='%.4f')
    pd.set_option('display.width', 250)
    pd.set_option('display.max_rows', 400)
    cols = ['conv', 'segment', 'interaction', 'n', 'n_L', 'n_S', 'p1', 'p2', 'e1', 'e1_lo', 'e1_hi', 'e2',
            'd1', 'd1_lo', 'd1_hi', 'd2', 'd2_lo', 'd2_hi', 'd1_L', 'd1_S', 'cells_pos1', 'years', 'yrs_pos1',
            'yrs_pos2', 'd1_trail/candle_b10', 'd1_fixed/pivot', 'd1_trail/pivot']
    ranked = res[res['n'] >= 100].sort_values('d1', ascending=False)
    print(ranked[cols].round(3).to_string(index=False))
    print(f'\n{len(ranked)} segments with n>=100 IS; d1 CI lower bound > 0: {(ranked["d1_lo"] > 0).sum()}; '
          f'upper bound < 0: {(ranked["d1_hi"] < 0).sum()}  (-> {out})')


if __name__ == '__main__':
    main()
