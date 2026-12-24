"""
Synthesis: the only three context filters that survived the individual agents, alone and combined,
scored IS vs OOS in every robustness view. Everything here was fixed before looking at OOS:
the candidate list, the combinations, TP 1R and 2R, the 06:00-10:00 window.

  python synthesis/combine.py
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate as V  # noqa: E402

OUT = V.E.ROOT / 'reports'

CANDIDATES = {
    # zones agent: no live opposing 30m order block within 10R of the entry
    'open_air': lambda d: d['zone_ob_30_room_R'] >= 10,
    # levels agent: the pullback touched the current NY-session open (bounce / sweep / reclaim)
    'do_touch': lambda d: d['lvl_ny_DO'].isin(['bounce', 'sweep', 'reclaim']),
    # trend agent: trade in the direction of the 30m EMA21 slope (0.15-ATR dead zone)
    'with_30m': lambda d: d['trend_30_slope_align'] == 'with',
    'not_against_30m': lambda d: d['trend_30_slope_align'] != 'against',
}
COMBOS = {
    'open_air': ['open_air'],
    'do_touch': ['do_touch'],
    'with_30m': ['with_30m'],
    'not_against_30m': ['not_against_30m'],
    'open_air & do_touch': ['open_air', 'do_touch'],
    'open_air & with_30m': ['open_air', 'with_30m'],
    'open_air & not_against_30m': ['open_air', 'not_against_30m'],
    'do_touch & with_30m': ['do_touch', 'with_30m'],
    'all three': ['open_air', 'do_touch', 'with_30m'],
}
VIEWS = [('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10'), ('trail', 'pivot')]


def diff_vs_rest(df: pd.DataFrame, mask: np.ndarray, tp: float, n_boot: int = 1000,
                 seed: int = 1) -> tuple[float, float, float]:
    """Mean R (segment) - mean R (rest) at a TP, with a 95% CI from a session bootstrap."""
    r = V.E.tp_outcome_r(df, tp, 'eod')
    g = pd.DataFrame({'s': df['sess_ny'].to_numpy(), 'rs': np.where(mask, r, 0.0),
                      'ns': mask.astype(float), 'rr': np.where(mask, 0.0, r),
                      'nr': (~mask).astype(float)}).groupby('s').sum()
    a = g.to_numpy()
    point = a[:, 0].sum() / a[:, 1].sum() - a[:, 2].sum() / a[:, 3].sum()
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(a), size=(n_boot, len(a)))
    s = a[idx].sum(axis=1)
    boots = s[:, 0] / s[:, 1] - s[:, 2] / s[:, 3]
    return float(point), float(np.percentile(boots, 2.5)), float(np.percentile(boots, 97.5))


def main():
    feats = V.load_features(('levels', 'zones', 'trend'))
    rows, years = [], []
    for mode, stop in VIEWS:
        base = V.frame(stop, mode, features=feats)
        masks = {k: f(base).to_numpy() for k, f in CANDIDATES.items()}
        for name, parts in COMBOS.items():
            m = np.logical_and.reduce([masks[p] for p in parts])
            for split, sel in (('IS', ~base['is_oos'].to_numpy()), ('OOS', base['is_oos'].to_numpy())):
                sub = base[sel]
                ms = m[sel]
                row = {'combo': name, 'mode': mode, 'stop': stop, 'split': split,
                       'n': int(ms.sum()), 'per_month': 0.0}
                if ms.sum() == 0:
                    rows.append(row)
                    continue
                seg = sub[ms]
                months = (sub['fill_ts'].max() - sub['fill_ts'].min()) / (86400 * 30.44)
                row['per_month'] = ms.sum() / months
                for x in (1.0, 2.0, 3.0):
                    row[f'hit_{x:g}R'] = float(np.mean(seg['mfe_eod'] >= x))
                for tp in (1.0, 2.0):
                    row[f'exp_{tp:g}R'] = float(np.nanmean(V.E.tp_outcome_r(seg, tp)))
                    d, lo, hi = diff_vs_rest(sub, ms, tp)
                    row[f'diff_{tp:g}R'], row[f'diff_{tp:g}R_lo'], row[f'diff_{tp:g}R_hi'] = d, lo, hi
                row['amb'] = float(seg['amb_fill'].mean())
                rows.append(row)
            if (mode, stop) == ('fixed', 'candle_b10') or (mode, stop) == ('fixed', 'pivot'):
                for y, grp in base.groupby('year'):
                    my = m[base['year'].to_numpy() == y]
                    if my.sum():
                        years.append({'combo': name, 'mode': mode, 'stop': stop, 'year': y,
                                      'n': int(my.sum()),
                                      'exp_1R': float(np.nanmean(V.E.tp_outcome_r(grp[my], 1.0))),
                                      'exp_2R': float(np.nanmean(V.E.tp_outcome_r(grp[my], 2.0))),
                                      'rest_exp_1R': float(np.nanmean(V.E.tp_outcome_r(grp[~my], 1.0)))})
    res = pd.DataFrame(rows)
    yr = pd.DataFrame(years)
    OUT.mkdir(exist_ok=True)
    res.to_csv(OUT / 'synthesis_combos.csv', index=False)
    yr.to_csv(OUT / 'synthesis_combos_years.csv', index=False)

    pd.set_option('display.width', 250)
    show = res[['combo', 'mode', 'stop', 'split', 'n', 'per_month', 'hit_1R', 'hit_2R', 'exp_1R',
                'exp_2R', 'diff_1R', 'diff_1R_lo', 'diff_1R_hi', 'diff_2R', 'diff_2R_lo', 'diff_2R_hi']]
    print(show.round(3).to_string(index=False))


if __name__ == '__main__':
    main()
