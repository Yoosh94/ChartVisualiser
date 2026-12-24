"""
Deep-dive on the candidate level filters picked from the IS scan (analyze_interactions.py):
every config (fixed/trail x candle_b10/pivot), both directions, every IS year, and the rest of the
day as a control. With --oos also reports the held-out 2025-2026 period for the same definitions.

  python analyze_candidates.py            # IS only
  python analyze_candidates.py --oos      # + OOS for the recommended definitions

Writes reports/levels_candidates[_oos].csv.
"""
from __future__ import annotations

import argparse

import numpy as np
import pandas as pd

import evalkit as K
import levels_lib as LL
from analyze_interactions import CONFIGS, load_codes

TOUCH = ('bounce', 'sweep', 'reclaim')
RECOMMENDED = ('all (baseline)', 'ny DO touch', 'ldn DO touch', 'ny DO touch, leg only (W=0)',
               'ldn DO touch, leg only (W=0)')


def _touch(df, col):
    return df[col].astype(str).isin(TOUCH).to_numpy()


def candidates(codes_w0: dict) -> list[tuple[str, callable]]:
    """(name, mask function). Chosen on IS results only; see reports/levels.md."""
    def w0_touch(conv, names):
        c = codes_w0[conv]
        idx = [LL.LEVELS.index(n) for n in names]
        def f(df):
            v = c.reindex(df['trade_id']).to_numpy()[:, idx]
            return (v >= LL.BOUNCE).any(axis=1)
        return f
    out = [('all (baseline)', lambda df: np.ones(len(df), bool))]
    for conv in LL.CONVENTIONS:
        out += [
            (f'{conv} DO touch', lambda df, c=conv: _touch(df, f'lvl_{c}_DO')),
            (f'{conv} DO reclaim', lambda df, c=conv: (df[f'lvl_{c}_DO'].astype(str) == 'reclaim').to_numpy()),
            (f'{conv} DO or PDC touch', lambda df, c=conv: _touch(df, f'lvl_{c}_DO') | _touch(df, f'lvl_{c}_PDC')),
            (f'{conv} prevday touch', lambda df, c=conv: _touch(df, f'lvl_{c}_fam_prevday')),
            (f'{conv} prevday sweep', lambda df, c=conv: (df[f'lvl_{c}_fam_prevday'].astype(str) == 'sweep').to_numpy()),
            (f'{conv} DO touch, leg only (W=0)', w0_touch(conv, ['DO'])),
            (f'{conv} prevweek/month touch', lambda df, c=conv: _touch(df, f'lvl_{c}_fam_prevweek') | _touch(df, f'lvl_{c}_fam_prevmonth')),
            (f'{conv} asia touch', lambda df, c=conv: _touch(df, f'lvl_{c}_fam_asia')),
        ]
    return out


def evaluate(V: K.Views, cands, oos: bool, lo: int, hi: int, label: str):
    rows = []
    for st, mode in CONFIGS:
        full = V.get(st, mode)
        df = full[(full['lon_min'] >= lo) & (full['lon_min'] < hi) & (full['is_oos'] == oos)].reset_index(drop=True)
        bt = K.Boot(df)
        months = K.OOS_MONTHS if oos else K.IS_MONTHS
        r1 = K.tp_r(df, 1.0)
        yrs = df['year'].to_numpy()
        for name, fn in cands:
            m = fn(df)
            for dname, dm in (('both', np.ones(len(df), bool)), ('long', (df['dir'] == 1).to_numpy()),
                              ('short', (df['dir'] == -1).to_numpy())):
                mm = m & dm
                s = K.seg_stats(df, mm, bt, ci_tps=(1.0, 2.0), vs_rest=(name != 'all (baseline)'),
                                months=months, rest=~m & dm)      # compare within the same direction
                rec = {'period': 'OOS' if oos else 'IS', 'window': label, 'config': f'{mode}/{st}',
                       'segment': name, 'dir': dname, **s}
                if dname == 'both':
                    for y in sorted(set(yrs)):
                        ym = yrs == y
                        rec[f'n_{y}'] = int((m & ym).sum())
                        rec[f'e1_{y}'] = float(np.nanmean(r1[m & ym])) if (m & ym).any() else np.nan
                        rec[f'd1_{y}'] = (float(np.nanmean(r1[m & ym]) - np.nanmean(r1[~m & ym]))
                                          if (m & ym).any() and (~m & ym).any() else np.nan)
                rows.append(rec)
    return rows


def do_controls(V: K.Views) -> pd.DataFrame:
    """IS 06-10 controls for DO touch: (a) touched vs supportive-side-untouched vs opposing side,
    (b) within quintiles of the window's range (max high - min low over [arm-20, sig], in ATR), so a
    'touch' is not just a proxy for how far price travelled before the signal."""
    m1, b, trades, _ = LL.load_all()
    s = trades['sig'].to_numpy()
    a = trades['arm'].to_numpy()
    J = int((s - a).max()) + LL.DEFAULT_W + 1
    idx = np.maximum(s[:, None] - np.arange(J)[None, :], 0)
    valid = np.arange(J)[None, :] <= (s - a + LL.DEFAULT_W)[:, None]
    hh = np.where(valid, b['h'][idx], -np.inf).max(axis=1)
    ll = np.where(valid, b['l'][idx], np.inf).min(axis=1)
    wr = pd.Series((hh - ll) / trades['atr_sig'].to_numpy(), index=trades['trade_id'])
    rows = []
    for st, mode in CONFIGS:
        full = V.get(st, mode)
        df = full[(full['lon_min'] >= K.FOCUS[0]) & (full['lon_min'] < K.FOCUS[1]) & ~full['is_oos']].reset_index(drop=True)
        bt = K.Boot(df)
        r1 = K.tp_r(df, 1.0)
        q = pd.qcut(wr.reindex(df['trade_id']).to_numpy(), 5, labels=False)
        for conv in LL.CONVENTIONS:
            c = df[f'lvl_{conv}_DO'].astype(str).to_numpy()
            groups = (('touched', np.isin(c, TOUCH)), ('supportive side, untouched', c == 'none'),
                      ('opposing side', c == 'opp'))
            for name, m in groups:
                st_ = K.seg_stats(df, m, bt, ci_tps=(1.0,))
                rows.append({'config': f'{mode}/{st}', 'conv': conv, 'table': 'side', 'group': name,
                             'n': st_['n'], 'p1': st_['p1'], 'p2': st_['p2'], 'e1': st_['e1'],
                             'e1_lo': st_['e1_lo'], 'e1_hi': st_['e1_hi']})
            touch = groups[0][1]
            for qi in range(5):
                qm = q == qi
                rows.append({'config': f'{mode}/{st}', 'conv': conv, 'table': 'range_quintile', 'group': qi,
                             'n': int((qm & touch).sum()), 'e1': float(np.nanmean(r1[qm & touch])),
                             'e1_rest': float(np.nanmean(r1[qm & ~touch])), 'n_rest': int((qm & ~touch).sum())})
    return pd.DataFrame(rows)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--oos', action='store_true')
    args = ap.parse_args()
    V = K.Views()
    codes_w0 = {conv: load_codes(conv, 0, LL.DEFAULT_K) for conv in LL.CONVENTIONS}
    cands = candidates(codes_w0)
    rows = evaluate(V, cands, False, *K.FOCUS, '06-10')
    rows += evaluate(V, cands, False, 0, K.FOCUS[0], '00-06')
    rows += evaluate(V, cands, False, K.FOCUS[1], 1440, '10-24')
    if args.oos:
        # OOS only for the definitions recommended on IS (SPEC protocol)
        rec = [c for c in cands if c[0] in RECOMMENDED]
        rows += evaluate(V, rec, True, *K.FOCUS, '06-10')
        rows += evaluate(V, rec, True, 0, K.FOCUS[0], '00-06')
        rows += evaluate(V, rec, True, K.FOCUS[1], 1440, '10-24')
    do_controls(V).to_csv(LL.ROOT / 'reports' / 'levels_do_controls.csv', index=False, float_format='%.4f')
    res = pd.DataFrame(rows)
    out = LL.ROOT / 'reports' / f'levels_candidates{"_oos" if args.oos else ""}.csv'
    res.to_csv(out, index=False, float_format='%.4f')
    pd.set_option('display.width', 250)
    pd.set_option('display.max_rows', 500)
    cols = ['period', 'window', 'config', 'segment', 'n', 'per_month', 'p1', 'p2', 'p3', 'e1', 'e1_lo', 'e1_hi',
            'e2', 'e2_lo', 'e2_hi', 'd1', 'd1_lo', 'd1_hi', 'd2', 'd2_lo', 'd2_hi', 'med_maxR']
    both = res[res['dir'] == 'both']
    print(both[cols].round(3).to_string(index=False))
    print('->', out)


if __name__ == '__main__':
    main()
