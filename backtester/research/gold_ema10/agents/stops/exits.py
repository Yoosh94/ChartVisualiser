"""
Step 5: exits for the recommended stop (candle_b10), the runner-up (candle_b05) and, for contrast,
the built-in pivot.

  - TP x horizon: take profit at TP R if reached within the horizon, else exit at market at the
    horizon (or the stop), for TP 0.5-5R and horizons 15/30/60/120/240/480 min/eod
  - breakeven at +1R: once +1R has printed, the stop moves to entry from the next 1m bar on
  - max-R distribution: P(max R >= x within h minutes), quantiles, time to x R

Three treatments: `engine` (the universe's conservative intrabar rule), `mid` (the study-wide
agents/timing/evalkit 'mid' heuristic, via common.amb_mid_table) and `path` (exact path-heuristic
re-simulation, features/stops_outcomes_<stop>_path.pkl; cancelled fixed-mode fills removed).

  python agents/stops/exits.py            # needs build_outcomes.py to have run
Writes reports/stops_exits_grid.csv, reports/stops_maxr_dist.csv.
"""
import numpy as np
import pandas as pd

import common as C

E = C.E
STOPS = {'candle_b10': 'c010', 'candle_b05': 'c005', 'pivot': 'piv_k2_lb40'}
HKEYS = E.HORIZON_KEYS
TP_GRID = (0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0)
BE_TPS = (1.5, 2.0, 3.0, 5.0)


def be_walk(s: C.Side, st: np.ndarray, l0=None, hf0=None, stop_bar=False):
    """Per trade: R for each (TP, horizon) without and with breakeven at +1R, plus hold-to-horizon.
    Returns std (N, T, H), be (N, T, H), hold_be (N, H) for T = BE_TPS; horizons = HKEYS."""
    ts_all, h_all, l_all, c_all, o_all = s.mm['ts'], s.mm['h'], s.mm['l'], s.mm['c'], s.mm['o']
    end_idx = s.mm['sess_end_idx']
    hz = np.asarray(E.HORIZONS_MIN, dtype=np.int64) * 60
    tps = np.asarray(BE_TPS)
    N, T, H = len(s.pos), len(tps), len(HKEYS)
    std = np.full((N, T, H), np.nan)
    be = np.full((N, T, H), np.nan)
    hold_be = np.full((N, H), np.nan)
    for t in range(N):
        k0 = int(s.fill_k[t])
        k1 = int(end_idx[k0]) + 1
        n = k1 - k0
        h = h_all[k0:k1]
        l = l_all[k0:k1]
        if l0 is not None and np.isfinite(l0[t]):
            l = l.copy()
            l[0] = l0[t]
        c, o, ts = c_all[k0:k1], o_all[k0:k1], ts_all[k0:k1]
        Ep, sp = s.E[t], st[t]
        R = Ep - sp
        cm = np.maximum.accumulate(h)
        lm = np.minimum.accumulate(l)
        sk = int(np.searchsorted(-lm, -sp, side='left'))
        credit = False
        if sk < n:
            if sk == 0:
                credit = bool(hf0[t]) if hf0 is not None else False
            elif stop_bar:
                credit = c[sk] < o[sk] and o[sk] > sp
        ske = sk + int(credit)
        hk = np.r_[np.searchsorted(ts, ts[0] + hz, side='left'), n]
        mtm = (c[hk - 1] - Ep) / R
        r_stop = -1.0 if sk == 0 else (min(sp, o[min(sk, n - 1)]) - Ep) / R
        # 1e-7 R tolerance mirrors engine.tp_outcome_r, which compares float32 max-R with the TP
        jt = np.searchsorted(cm, Ep + (tps - 1e-7) * R, side='left')             # (T,)
        std_t = np.where(jt[:, None] < np.minimum(ske, hk)[None, :], tps[:, None],
                         np.where(sk < hk, r_stop, mtm)[None, :])
        std[t] = std_t
        j1 = int(np.searchsorted(cm, Ep + (1 - 1e-7) * R, side='left'))
        if j1 < sk:                                   # +1R printed before the original stop bar
            if j1 + 1 < n:
                lm2 = np.minimum.accumulate(l[j1 + 1:])
                kbe = j1 + 1 + int(np.searchsorted(-lm2, -Ep, side='left'))
            else:
                kbe = n
            kbe_e = kbe
            if stop_bar and kbe < n and c[kbe] < o[kbe] and o[kbe] > Ep:
                kbe_e = kbe + 1
            r_be = (min(Ep, o[kbe]) - Ep) / R if kbe < n else 0.0
            be[t] = np.where(jt[:, None] < np.minimum(kbe_e, hk)[None, :], tps[:, None],
                             np.where(kbe < hk, r_be, mtm)[None, :])
            hold_be[t] = np.where(kbe < hk, r_be, mtm)
        else:
            be[t] = std_t
            hold_be[t] = np.where(sk < hk, r_stop, mtm)
    return std, be, hold_be


def walk_all(ctx, rule, treatment):
    tr = ctx.trades
    N = len(tr)
    mode = tr['mode'].to_numpy()
    std = np.full((N, len(BE_TPS), len(HKEYS)), np.nan)
    be = np.full_like(std, np.nan)
    hold_be = np.full((N, len(HKEYS)), np.nan)
    for d in (1, -1):
        s, st = C.mirrored_stops(ctx, {'x': rule}, d)
        st = st[:, 0]
        if treatment == 'path':
            p = C.fill_bar_paths(s, mode[s.pos])
            l0 = np.where(p['low_first'], p['post_low'], np.nan)
            a, b, c = be_walk(s, st, l0, p['high_first'] | p['low_first'], stop_bar=True)
            a[p['cancel']] = b[p['cancel']] = c[p['cancel']] = np.nan
        else:
            a, b, c = be_walk(s, st)
        std[s.pos], be[s.pos], hold_be[s.pos] = a, b, c
    return std, be, hold_be


def engine_table(ctx, stop):
    tr = ctx.trades
    if stop in E.STOP_TYPES:
        oc = ctx.outcomes[ctx.outcomes['stop_type'] == stop]
    else:
        oc = pd.read_pickle(C.FEATURES / f'stops_outcomes_{stop}.pkl')
    return oc.set_index('trade_id').reindex(tr['trade_id']).reset_index()


def treated(ctx, stop, key, reg, fb, walks):
    """(outcome table, keep mask, std, be, hold_be) for each treatment of one stop."""
    oc_eng = engine_table(ctx, stop)
    if 'engine' not in walks:
        walks['engine'] = walk_all(ctx, reg[key][1], 'engine')
        walks['path'] = walk_all(ctx, reg[key][1], 'path')
    out = {}
    n = len(oc_eng)
    std, be, hb = walks['engine']
    out['engine'] = (oc_eng, np.ones(n, dtype=bool), std, be, hb)
    keep, hf, oc_mid = C.amb_mid_table(oc_eng, fb)
    std_m, be_m, hb_m = std.copy(), be.copy(), hb.copy()
    # a high-first ambiguous fill is stopped inside the fill bar: its TP result comes from the
    # bar's high and breakeven never activates
    for hi, hk in enumerate(HKEYS):
        mfe = oc_mid['mfe_' + hk].to_numpy()[hf]
        rc = oc_mid['rclose_' + hk].to_numpy()[hf]
        for j, tp in enumerate(BE_TPS):
            v = np.where(mfe >= tp - 1e-7, tp, rc)
            std_m[hf, j, hi] = v
            be_m[hf, j, hi] = v
        hb_m[hf, hi] = rc
    out['mid'] = (oc_mid, keep, std_m, be_m, hb_m)
    oc_path = pd.read_pickle(C.FEATURES / f'stops_outcomes_{stop}_path.pkl').set_index('trade_id') \
        .reindex(ctx.trades['trade_id']).reset_index()
    std_p, be_p, hb_p = walks['path']
    out['path'] = (oc_path, np.isfinite(oc_path['mfe_eod'].to_numpy()), std_p, be_p, hb_p)
    return out


def main():
    ctx = C.Ctx(with_outcomes=True)
    tr = ctx.trades
    reg = C.variant_registry()
    fb = C.fill_bar_trade_space(ctx)
    lm = tr['lon_min'].to_numpy()
    focus = (lm >= C.FOCUS[0]) & (lm < C.FOCUS[1])
    mode = tr['mode'].to_numpy()
    oos = tr['is_oos'].to_numpy()
    sess = tr['sess_ny'].to_numpy()
    grid_rows, dist_rows = [], []
    for stop, key in STOPS.items():
        tre = treated(ctx, stop, key, reg, fb, {})
        for treat, (oc, keep, std, be, hold_be) in tre.items():
            # cross-check the walker's no-BE results against the outcome table
            for j, tp in enumerate(BE_TPS):
                for hi, hkey in enumerate(HKEYS):
                    ref = C.tp_r(oc['mfe_' + hkey].to_numpy(), oc['rclose_' + hkey].to_numpy(), tp)
                    ok = keep & np.isfinite(ref)
                    nbad = int((~np.isclose(ref[ok], std[ok, j, hi], atol=1e-4)).sum())
                    assert nbad <= 2, (stop, treat, tp, hkey, nbad)
            for split, sm in (('IS', ~oos), ('OOS', oos)):
                for md in E.MODES:
                    m = focus & sm & (mode == md) & keep
                    for hi, hkey in enumerate(HKEYS):
                        mfe = oc['mfe_' + hkey].to_numpy()[m]
                        rc = oc['rclose_' + hkey].to_numpy()[m]
                        row = {'stop': stop, 'treatment': treat, 'split': split, 'mode': md, 'horizon': hkey,
                               'n': int(m.sum()), 'hold': float(rc.mean()), 'hold_be': float(hold_be[m, hi].mean())}
                        for tp in TP_GRID:
                            row['tp%g' % tp] = float(C.tp_r(mfe, rc, tp).mean())
                        for j, tp in enumerate(BE_TPS):
                            row['be_tp%g' % tp] = float(be[m, j, hi].mean())
                        if hkey in ('60', 'eod') and split == 'IS':
                            r = np.column_stack([C.tp_r(mfe, rc, 1.5), be[m, BE_TPS.index(2.0), hi]])
                            _, lo, hi_ = C.ci(r, sess[m])
                            row['tp1.5_lo'], row['tp1.5_hi'] = float(lo[0]), float(hi_[0])
                            row['be_tp2_lo'], row['be_tp2_hi'] = float(lo[1]), float(hi_[1])
                            d_ = be[m, BE_TPS.index(2.0), hi] - std[m, BE_TPS.index(2.0), hi]
                            md_, lo, hi_ = C.ci(d_, sess[m])
                            row['be_minus_std_tp2'], row['be_d_lo'], row['be_d_hi'] = float(md_[0]), float(lo[0]), float(hi_[0])
                        grid_rows.append(row)
                    x = oc[m]
                    drow = {'stop': stop, 'treatment': treat, 'split': split, 'mode': md, 'n': int(m.sum()),
                            'med_risk_atr': float(x['risk_atr'].median()), 'med_risk_usd': float(x['risk'].median())}
                    for hkey in HKEYS:
                        for xr in (0.5, 1, 1.5, 2, 3, 5, 10):
                            drow[f'p{xr:g}_{hkey}'] = float((x['mfe_' + hkey] >= xr).mean())
                    for q in (0.1, 0.25, 0.5, 0.75, 0.9, 0.95):
                        drow[f'maxR_q{int(q * 100)}'] = float(x['mfe_eod'].quantile(q))
                    for xr in (0.5, 1, 2, 3, 5):
                        drow[f't_{xr:g}R_med'] = float(x[f't_{xr:g}R'].median())
                    drow['t_max_med'] = float(x['t_max'].median())
                    drow['t_stop_med'] = float(x['t_stop'].median())
                    drow['stopped_eod'] = float(x['stopped_eod'].mean())
                    drow['stopped_60'] = float(x['stopped_60'].mean())
                    dist_rows.append(drow)
            print('done', stop, treat, flush=True)
    g = pd.DataFrame(grid_rows)
    g.to_csv(C.REPORTS / 'stops_exits_grid.csv', index=False, float_format='%.4f')
    dd = pd.DataFrame(dist_rows)
    dd.to_csv(C.REPORTS / 'stops_maxr_dist.csv', index=False, float_format='%.4f')
    pd.set_option('display.width', 250)
    pd.set_option('display.max_columns', 80)
    show = g[(g.split == 'IS') & (g.horizon.isin(['60', 'eod']))]
    print(show[['stop', 'treatment', 'mode', 'horizon', 'n', 'hold', 'tp1', 'tp1.5', 'tp2', 'tp3', 'tp5',
                'be_tp2', 'be_minus_std_tp2', 'be_d_lo', 'be_d_hi']].round(3).to_string(index=False))


if __name__ == '__main__':
    main()
