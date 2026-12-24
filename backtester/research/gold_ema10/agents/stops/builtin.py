"""
Step 1: the 6 built-in stop types x 3 entry modes, fills 06:00-10:00 London (+ rest-of-day control).
Hit-rate curve vs the random-walk benchmark 1/(1+x), eod expectancy per TP with session-bootstrap
CIs, price/ATR terms, stability by year, IS vs OOS (the built-ins are a fixed, pre-defined set) -
under the engine rule, plus the ranking score under the study-wide 'mid' and 'opt' treatments of
ambiguous fills (common.amb_treatment = agents/timing/evalkit.amb_variant).

  python agents/stops/builtin.py
Writes reports/stops_builtin.csv and reports/stops_builtin_years.csv.
"""
import numpy as np
import pandas as pd

import common as C

E = C.E


def score_vec(mfe, rc):
    return np.mean([C.tp_r(mfe, rc, tp) for tp in C.RANK_TPS], axis=0)


def main():
    ctx = C.Ctx(with_outcomes=True)
    tr, oc = ctx.trades, ctx.outcomes
    fb = C.fill_bar_trade_space(ctx)
    pos_of = pd.Series(np.arange(len(tr)), index=tr['trade_id'].to_numpy())
    rows, yrows = [], []
    for st in E.STOP_TYPES:
        for mode in E.MODES:
            v = E.view(tr, oc, st, mode)
            pos = pos_of.reindex(v['trade_id']).to_numpy()
            focus = ((v['lon_min'] >= C.FOCUS[0]) & (v['lon_min'] < C.FOCUS[1])).to_numpy()
            for win, wm in (('focus', focus), ('rest', ~focus)):
                for split, sm, months in (('IS', ~v['is_oos'].to_numpy(), C.IS_MONTHS),
                                          ('OOS', v['is_oos'].to_numpy(), C.OOS_MONTHS)):
                    if win == 'rest' and split == 'OOS':
                        continue
                    m = wm & sm
                    x = v[m]
                    s = C.seg_stats(x['mfe_eod'], x['rclose_eod'], x['sess_ny'], t_max=x['t_max'],
                                    risk_atr=x['risk_atr'], risk=x['risk'], amb=x['amb_fill'], months=months)
                    s['med_tstop'] = float(np.nanmedian(x['t_stop']))
                    s['stopped_eod'] = float(x['stopped_eod'].mean())
                    sess = x['sess_ny'].to_numpy()
                    rc = x['rclose_eod'].to_numpy(np.float64)
                    for t in ('mid', 'opt'):
                        keep, mfe = C.amb_treatment(t, x['amb_fill'].to_numpy(), fb, x['risk'].to_numpy(),
                                                    x['mfe_eod'].to_numpy(), rows=pos[m])
                        sc = score_vec(mfe[keep], rc[keep])
                        s[f'{t}_n'] = int(keep.sum())
                        s[f'{t}_score'] = float(sc.mean())
                        if len(sc) >= 30:
                            _, lo, hi = C.ci(sc, sess[keep])
                            s[f'{t}_score_lo'], s[f'{t}_score_hi'] = float(lo[0]), float(hi[0])
                        for xr in (1.0, 2.0, 3.0):
                            s[f'{t}_p{xr:g}'] = float(np.mean(mfe[keep] >= xr))
                    s.update(stop=st, mode=mode, window=win, split=split)
                    rows.append(s)
            x = v[focus]
            px = pos[focus]
            keep, mfe_mid = C.amb_treatment('mid', x['amb_fill'].to_numpy(), fb, x['risk'].to_numpy(),
                                            x['mfe_eod'].to_numpy(), rows=px)
            for y in sorted(x['year'].unique()):
                g = (x['year'] == y).to_numpy()
                mfe = x['mfe_eod'].to_numpy()[g]
                rc = x['rclose_eod'].to_numpy()[g]
                r = {'stop': st, 'mode': mode, 'year': int(y), 'n': int(g.sum())}
                for tp in (1.0, 2.0, 3.0):
                    r['e%g' % tp] = float(np.mean(C.tp_r(mfe, rc, tp)))
                r['score'] = float(score_vec(mfe, rc).mean())
                gm = g & keep
                r['mid_score'] = float(score_vec(mfe_mid[gm], x['rclose_eod'].to_numpy()[gm]).mean())
                r['p1'] = float((mfe >= 1).mean())
                r['p2'] = float((mfe >= 2).mean())
                yrows.append(r)
    df = pd.DataFrame(rows)
    lead = ['stop', 'mode', 'window', 'split', 'n', 'per_month']
    df = df[lead + [c for c in df.columns if c not in lead]]
    df.to_csv(C.REPORTS / 'stops_builtin.csv', index=False, float_format='%.4f')
    yd = pd.DataFrame(yrows)
    yd.to_csv(C.REPORTS / 'stops_builtin_years.csv', index=False, float_format='%.4f')
    pd.set_option('display.width', 250)
    pd.set_option('display.max_columns', 80)
    f = df[(df.window == 'focus')]
    cols = ['stop', 'mode', 'split', 'n', 'per_month', 'med_risk_atr', 'med_risk_usd', 'amb', 'p1', 'p2', 'p3',
            'score', 'score_lo', 'score_hi', 'mid_n', 'mid_score', 'mid_score_lo', 'mid_score_hi', 'opt_score']
    print(f[cols].round(3).to_string(index=False))
    print(df[(df.window == 'rest')][['stop', 'mode', 'n', 'score', 'score_lo', 'score_hi', 'mid_score',
                                     'mid_score_lo', 'mid_score_hi']].round(3).to_string(index=False))
    print(yd.pivot_table(index=['stop', 'mode'], columns='year', values=['score', 'mid_score']).round(3).to_string())


if __name__ == '__main__':
    main()
