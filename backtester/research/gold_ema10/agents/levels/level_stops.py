"""
Q4: level-based stop vs candle_b10 (and the universe's other stops) on the same trades.

Stops (long side; shorts mirrored exactly like engine.build_universe):
  lvl_near : just beyond the nearest interacted level (default window/tolerance):
             L - tol - 0.10 * ATR, tol = 0.10 * ATR  (feature lvl_<conv>_lstop_px)
  lvl_do   : the same rule applied to DO, for trades whose pullback touched DO
Outcomes come from engine.simulate_outcomes, so they are directly comparable to the universe.

  python level_stops.py            # simulate (cached in agents/levels/cache/lstop_<conv>.pkl) + IS tables
  python level_stops.py --oos      # + OOS rows for the recommended comparison
"""
from __future__ import annotations

import argparse
import time

import numpy as np
import pandas as pd

import evalkit as K
import levels_lib as LL

E = LL.E
CACHE = LL.ROOT / 'agents' / 'levels' / 'cache'
MODES = ('fixed', 'trail')
TOUCH = ('bounce', 'sweep', 'reclaim')


def simulate(conv: str, m1: dict, trades: pd.DataFrame, feat: pd.DataFrame) -> pd.DataFrame:
    t = trades[trades['mode'].isin(MODES)].join(feat, on='trade_id')
    d = t['dir'].to_numpy(np.float64)
    atr = t['atr_sig'].to_numpy(np.float64)
    near = t[f'lvl_{conv}_lstop_px'].to_numpy(np.float64)
    do_touch = t[f'lvl_{conv}_DO'].astype(str).isin(TOUCH).to_numpy()
    do_px = t['sig_c'].to_numpy() - d * t[f'lvl_{conv}_DO_dist_atr'].to_numpy(np.float64) * atr   # real DO price
    do_stop = np.where(do_touch, do_px - d * (LL.DEFAULT_K + LL.STOP_BUFFER_ATR) * atr, np.nan)
    keep = np.isfinite(near) | np.isfinite(do_stop)
    t = t[keep]
    d, near, do_stop = d[keep], near[keep], do_stop[keep]
    frames = []
    for side, mm in ((1, m1), (-1, E.mirror_m1(m1))):
        s = d == side
        if not s.any():
            continue
        fk = t['fill_k'].to_numpy()[s]
        fp = side * t['fill_px'].to_numpy()[s]
        stops = np.column_stack([side * near[s], side * do_stop[s]])
        res = E.simulate_outcomes(mm, fk, fp, stops)
        for si, name in enumerate(('lvl_near', 'lvl_do')):
            oc = pd.DataFrame(res[:, si, :], columns=E.OUTCOME_COLS)
            oc.insert(0, 'trade_id', t['trade_id'].to_numpy()[s])
            oc.insert(1, 'stop_type', name)
            oc.insert(2, 'stop_px', side * stops[:, si])
            oc.insert(3, 'risk', fp - stops[:, si])
            oc.insert(4, 'risk_atr', (fp - stops[:, si]) / t['atr_sig'].to_numpy()[s])
            frames.append(oc[np.isfinite(stops[:, si])])
    return pd.concat(frames, ignore_index=True)


def load_or_build(force=False) -> dict[str, pd.DataFrame]:
    out = {}
    m1 = trades = feat = None
    for conv in LL.CONVENTIONS:
        p = CACHE / f'lstop_{conv}.pkl'
        if p.exists() and not force:
            out[conv] = pd.read_pickle(p)
            continue
        if m1 is None:
            m1 = E.load_m1()
            trades, _ = E.load_universe(3, 10)
            feat = pd.read_pickle(LL.ROOT / 'features' / 'levels.pkl')
        t0 = time.time()
        out[conv] = simulate(conv, m1, trades, feat)
        out[conv].to_pickle(p)
        print(f'simulated {conv}: {len(out[conv]):,} rows ({time.time() - t0:.0f}s)', flush=True)
    return out


def compare(V: K.Views, lst: dict, oos: bool, lo=K.FOCUS[0], hi=K.FOCUS[1]) -> list[dict]:
    rows = []
    for conv in LL.CONVENTIONS:
        for mode in MODES:
            for which, seg_label in (('lvl_near', 'any interaction (nearest level)'), ('lvl_do', 'DO touch')):
                oc = lst[conv][lst[conv]['stop_type'] == which].drop(columns='stop_type')
                ids = set(oc['trade_id'])
                base = V.get('candle_b10', mode)
                base = base[(base['lon_min'] >= lo) & (base['lon_min'] < hi) & (base['is_oos'] == oos)]
                base = base[base['trade_id'].isin(ids)].reset_index(drop=True)
                variants = {'candle_b10': base}
                for st in ('pivot', 'leg'):
                    v = V.get(st, mode)
                    variants[st] = v[v['trade_id'].isin(set(base['trade_id']))].reset_index(drop=True)
                lv = base[list(V.trades.columns)].merge(oc, on='trade_id', how='inner')
                variants['level'] = lv.join(V.feat, on='trade_id')
                for st, df in variants.items():
                    bt = K.Boot(df)
                    s = K.seg_stats(df, None, bt, ci_tps=(1.0, 2.0))
                    ints = df[f'lvl_{conv}_near_int'].astype(str) if which == 'lvl_near' else None
                    rec = {'period': 'OOS' if oos else 'IS', 'conv': conv, 'mode': mode, 'trades': seg_label,
                           'stop': st, 'risk_atr_med': float(np.nanmedian(df['risk_atr'])),
                           'risk_usd_med': float(np.nanmedian(df['risk'])),
                           'stopped_eod': float(np.nanmean(df['stopped_eod'])),
                           'amb_fill': float(np.nanmean(df['amb_fill'])),
                           'med_tstop': float(np.nanmedian(df['t_stop'])), **s}
                    rows.append(rec)
                    if ints is not None and st in ('candle_b10', 'level'):
                        for it in TOUCH:
                            m = (ints == it).to_numpy()
                            if m.sum() < 30:
                                continue
                            s2 = K.seg_stats(df, m, bt, ci_tps=(1.0, 2.0))
                            rows.append({**rec, 'trades': f'{seg_label} | {it}',
                                         'risk_atr_med': float(np.nanmedian(df['risk_atr'][m])),
                                         'risk_usd_med': float(np.nanmedian(df['risk'][m])),
                                         'stopped_eod': float(np.nanmean(df['stopped_eod'][m])),
                                         'amb_fill': float(np.nanmean(df['amb_fill'][m])),
                                         'med_tstop': float(np.nanmedian(df['t_stop'][m])), **s2})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--oos', action='store_true')
    ap.add_argument('--force', action='store_true')
    args = ap.parse_args()
    lst = load_or_build(args.force)
    V = K.Views()
    rows = compare(V, lst, False)
    if args.oos:
        rows += compare(V, lst, True)
    res = pd.DataFrame(rows)
    out = LL.ROOT / 'reports' / f'levels_stops{"_oos" if args.oos else ""}.csv'
    res.to_csv(out, index=False, float_format='%.4f')
    pd.set_option('display.width', 260)
    pd.set_option('display.max_rows', 500)
    cols = ['period', 'conv', 'mode', 'trades', 'stop', 'n', 'risk_atr_med', 'risk_usd_med', 'stopped_eod', 'amb_fill',
            'p0.5', 'p1', 'p2', 'p3', 'p5', 'e1', 'e1_lo', 'e1_hi', 'e2', 'e2_lo', 'e2_hi', 'e3', 'med_maxR', 'med_tmax']
    print(res[cols].round(3).to_string(index=False))
    print('->', out)


if __name__ == '__main__':
    main()
