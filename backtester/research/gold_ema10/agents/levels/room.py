"""
Q5: room to run. Does the nearest opposing level (above the entry for a long) shape the max-R
distribution, and would exiting at it be sensible?

For each trade, D = distance from the fill to the nearest level beyond the entry, in R of the
trade's stop (features lvl_<conv>_room_atr; only levels known at the signal close).
  1. hit-rate curve by room bucket
  2. stall / magnet test: P(reach the level) and P(pass it by 0.25 ATR | reached within 0.10 ATR),
     real levels vs a permutation null (the same D values shuffled across trades, 200 draws), and
     the density of the max excursion around the level (in ATR) for real vs shuffled levels
  3. exits: TP just before the level (0.05 ATR short of it) vs fixed 1R / 2R on the same trades,
     and "skip trades with room < 1R"

  python room.py [--oos]      -> reports/levels_room[_oos].csv (+ levels_room_density.csv)
"""
from __future__ import annotations

import argparse

import numpy as np
import pandas as pd

import evalkit as K
import levels_lib as LL

REACH_ATR = 0.10
PASS_ATR = 0.25
TP_BUFFER_ATR = 0.05
BUCKETS = [0, 0.5, 1, 2, 3, 5, np.inf]
N_PERM = 200


def room_frame(df: pd.DataFrame, conv: str) -> pd.DataFrame:
    """Adds D (room in R from the fill), per-trade ATR in R, and the level-exit R."""
    atr = df['atr_sig'].to_numpy()
    risk = df['risk'].to_numpy()
    room_px = df[f'lvl_{conv}_room_atr'].to_numpy(np.float64) * atr - df['gap_slip'].to_numpy()
    out = df.copy()
    out['D'] = np.where(room_px > 0, room_px / risk, np.nan)
    out['atr_R'] = atr / risk
    return out


def stall_stats(mfe, D, atr_R, rclose):
    ok = np.isfinite(D) & (D + PASS_ATR * atr_R < K.E.MAX_R_CAP)
    reach = mfe >= D - REACH_ATR * atr_R
    pas = mfe >= D + PASS_ATR * atr_R
    n_ok = ok.sum()
    n_reach = (ok & reach).sum()
    return {'n': int(n_ok), 'p_reach': n_reach / max(n_ok, 1),
            'p_pass_given_reach': (ok & pas).sum() / max(n_reach, 1)}


def analyse(V: K.Views, oos: bool, lo=K.FOCUS[0], hi=K.FOCUS[1]):
    rows, dens_rows = [], []
    rng = np.random.default_rng(5)
    for conv in LL.CONVENTIONS:
        for st, mode in (('candle_b10', 'fixed'), ('candle_b10', 'trail'), ('pivot', 'fixed')):
            full = V.get(st, mode)
            df = full[(full['lon_min'] >= lo) & (full['lon_min'] < hi) & (full['is_oos'] == oos)].reset_index(drop=True)
            df = room_frame(df, conv)
            bt = K.Boot(df)
            D = df['D'].to_numpy()
            mfe = df['mfe_eod'].to_numpy()
            atr_R = df['atr_R'].to_numpy()
            rclose = df['rclose_eod'].to_numpy()
            base = {'period': 'OOS' if oos else 'IS', 'conv': conv, 'config': f'{mode}/{st}'}

            # 1. hit-rate curve by room bucket (no level beyond the entry = 'open')
            rb = pd.cut(pd.Series(D), BUCKETS, right=False).astype(str).to_numpy()
            rb = np.where(np.isfinite(D), rb, 'open')
            for b in list(pd.unique(rb)):
                m = rb == b
                s = K.seg_stats(df, m, bt, ci_tps=(1.0, 2.0), vs_rest=True)
                rows.append({**base, 'table': 'bucket', 'bucket': b, 'D_med': float(np.nanmedian(D[m])), **s})

            # 2. stall / magnet test vs shuffled levels
            real = stall_stats(mfe, D, atr_R, rclose)
            fin = np.flatnonzero(np.isfinite(D))
            perm = []
            dens_real = _density(mfe, D, atr_R)
            dens_perm = []
            D_atr = D / atr_R                     # level distance from the fill in ATR
            for _ in range(N_PERM):
                # pseudo-level: another trade's level distance (in ATR), in this trade's R
                Dp = D.copy()
                Dp[fin] = D_atr[rng.permutation(fin)] * atr_R[fin]
                perm.append(stall_stats(mfe, Dp, atr_R, rclose))
                dens_perm.append(_density(mfe, Dp, atr_R))
            pr = pd.DataFrame(perm)
            rows.append({**base, 'table': 'stall', 'bucket': 'all', **real,
                         'null_p_reach': pr['p_reach'].mean(),
                         'null_p_reach_lo': pr['p_reach'].quantile(0.025),
                         'null_p_reach_hi': pr['p_reach'].quantile(0.975),
                         'null_p_pass': pr['p_pass_given_reach'].mean(),
                         'null_p_pass_lo': pr['p_pass_given_reach'].quantile(0.025),
                         'null_p_pass_hi': pr['p_pass_given_reach'].quantile(0.975)})
            dp = np.array(dens_perm)
            for i, edge in enumerate(DENS_EDGES[:-1]):
                dens_rows.append({**base, 'x_atr': round(edge + 0.05, 3), 'real': dens_real[i],
                                  'null': dp[:, i].mean(), 'null_lo': np.quantile(dp[:, i], 0.025),
                                  'null_hi': np.quantile(dp[:, i], 0.975)})

            # 3. exits: TP just before the level vs fixed TPs on trades that have a level beyond
            has = np.isfinite(D)
            tp_lvl = D - TP_BUFFER_ATR * atr_R
            usable = has & (tp_lvl > 0)
            r_lvl = np.where(mfe >= tp_lvl, np.minimum(tp_lvl, K.E.MAX_R_CAP), rclose)
            r1 = K.tp_r(df, 1.0)
            r2 = K.tp_r(df, 2.0)
            for name, r in (('TP at next level', r_lvl), ('TP 1R', r1), ('TP 2R', r2),
                            ('TP min(level, 2R)', np.where(tp_lvl < 2.0, r_lvl, r2))):
                bm = bt.means(r, usable)
                rows.append({**base, 'table': 'exit', 'bucket': name, 'n': int(usable.sum()),
                             'exp': float(np.nanmean(r[usable])),
                             'exp_lo': float(np.nanpercentile(bm, 2.5)), 'exp_hi': float(np.nanpercentile(bm, 97.5))})
            for thr in (0.5, 1.0, 2.0):
                m = (~has) | (D >= thr)
                for tp, r in ((1.0, r1), (2.0, r2)):
                    bm = bt.means(r, m)
                    rows.append({**base, 'table': 'room_filter', 'bucket': f'room>={thr:g}R or open, TP {tp:g}R',
                                 'n': int(m.sum()), 'exp': float(np.nanmean(r[m])),
                                 'exp_lo': float(np.nanpercentile(bm, 2.5)), 'exp_hi': float(np.nanpercentile(bm, 97.5)),
                                 'exp_rest': float(np.nanmean(r[~m]))})
    return rows, dens_rows


DENS_EDGES = np.round(np.arange(-1.0, 1.0001, 0.1), 3)


def _density(mfe, D, atr_R):
    """Share of trades whose eod max excursion ended x ATR from the level (x = (mfe - D) / atr_R),
    per 0.1-ATR bin in [-1, 1), among trades with a level and D + 1 ATR below the 20R cap."""
    ok = np.isfinite(D) & (D + 1.0 * atr_R < K.E.MAX_R_CAP)
    x = (mfe[ok] - D[ok]) / atr_R[ok]
    h, _ = np.histogram(x, bins=DENS_EDGES)
    return h / max(ok.sum(), 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--oos', action='store_true')
    args = ap.parse_args()
    V = K.Views()
    rows, dens = analyse(V, False)
    if args.oos:
        r2, d2 = analyse(V, True)
        rows += r2
        dens += d2
    res = pd.DataFrame(rows)
    sfx = '_oos' if args.oos else ''
    res.to_csv(LL.ROOT / 'reports' / f'levels_room{sfx}.csv', index=False, float_format='%.4f')
    pd.DataFrame(dens).to_csv(LL.ROOT / 'reports' / f'levels_room_density{sfx}.csv', index=False, float_format='%.5f')
    pd.set_option('display.width', 260)
    pd.set_option('display.max_rows', 500)
    b = res[res['table'] == 'bucket']
    print(b[['period', 'conv', 'config', 'bucket', 'n', 'D_med', 'p0.5', 'p1', 'p2', 'p3', 'e1', 'e1_lo', 'e1_hi',
             'e2', 'd1', 'd1_lo', 'd1_hi', 'med_maxR']].round(3).to_string(index=False))
    s = res[res['table'] == 'stall']
    print(s[['period', 'conv', 'config', 'n', 'p_reach', 'null_p_reach', 'null_p_reach_lo', 'null_p_reach_hi',
             'p_pass_given_reach', 'null_p_pass', 'null_p_pass_lo', 'null_p_pass_hi']].round(3).to_string(index=False))
    e = res[res['table'].isin(['exit', 'room_filter'])]
    print(e[['period', 'conv', 'config', 'table', 'bucket', 'n', 'exp', 'exp_lo', 'exp_hi', 'exp_rest']].round(3).to_string(index=False))


if __name__ == '__main__':
    main()
