"""
Robustness of the shortlisted stops (chosen on IS in search.py / ambiguity.py) under three intrabar
treatments:
  engine : the universe's conservative rule (evalkit 'pess')
  mid    : the study-wide O-H-L-C heuristic (agents/timing/evalkit 'mid', via common.amb_treatment)
  path   : my exact re-simulation with the same heuristic (fill bar + stop bar; fixed-mode cancels
           removed for every stop; trail/next survivors simulated onwards)
IS: by mode, direction, year, rest-of-day control, paired difference vs candle_b10 (c010).
OOS: only for the recommended stop (c010 = candle_b10), the runner-up (c005 = candle_b05) and the
pivot the trader asked about (piv_k2_lb40 = built-in pivot), each with its paired difference vs c010.

  python agents/stops/finalists.py
Writes reports/stops_finalists_is.csv, reports/stops_finalists_years.csv, reports/stops_finalists_oos.csv.
"""
import numpy as np
import pandas as pd

import common as C

E = C.E
SHORT = ['c000', 'c005', 'c010', 'c025', 'nb3', 'piv_k2_lb40', 'piv_k3_lb40', 'leg', 'legr', 'atr050',
         'atr150', 'atr200', 'cap200_piv', 'c100']
RECOMMENDED = ['c010', 'c005', 'piv_k2_lb40']
TREATS = ('engine', 'mid', 'path')


def outcomes(ctx, rules):
    """{treatment: (mfe_eod, rclose_eod, keep)} arrays (S, N), plus the fixed-mode cancel mask."""
    tr = ctx.trades
    N, S = len(tr), len(rules)
    mode = tr['mode'].to_numpy()
    im, ir, ia = (E.OUTCOME_COLS.index(c) for c in ('mfe_eod', 'rclose_eod', 'amb_fill'))
    mfe = {t: np.full((S, N), np.nan) for t in ('engine', 'path')}
    rc = {t: np.full((S, N), np.nan) for t in ('engine', 'path')}
    amb = np.zeros((S, N))
    risk = np.full((S, N), np.nan)
    cancel = np.zeros(N, dtype=bool)
    for d in (1, -1):
        s, st = C.mirrored_stops(ctx, rules, d)
        p = C.fill_bar_paths(s, mode[s.pos])
        cancel[s.pos] = p['cancel']
        risk[:, s.pos] = (s.E[:, None] - st).T
        l0 = np.where(p['low_first'], p['post_low'], np.nan)
        hf0 = p['high_first'] | p['low_first']
        for a in range(0, len(s.pos), 6000):
            z = slice(a, a + 6000)
            pz = s.pos[z]
            oe = E.simulate_outcomes(s.mm, s.fill_k[z], s.E[z], st[z])
            op = C.simulate_outcomes_path(s.mm, s.fill_k[z], s.E[z], st[z], l0[z], hf0[z], stop_bar=True)
            mfe['engine'][:, pz], rc['engine'][:, pz] = oe[:, :, im].T, oe[:, :, ir].T
            mfe['path'][:, pz], rc['path'][:, pz] = op[:, :, im].T, op[:, :, ir].T
            amb[:, pz] = oe[:, :, ia].T
    fb = C.fill_bar_trade_space(ctx)
    out = {'engine': (mfe['engine'], rc['engine'], np.ones((S, N), dtype=bool)),
           'path': (mfe['path'], rc['path'], np.broadcast_to(~cancel, (S, N)).copy())}
    mm = np.empty((S, N))
    kk = np.empty((S, N), dtype=bool)
    for j in range(S):
        kk[j], mm[j] = C.amb_treatment('mid', amb[j], fb, risk[j], mfe['engine'][j])
    out['mid'] = (mm, rc['engine'], kk)
    return out, cancel


def score_vec(mfe, rc):
    return np.mean([C.tp_r(mfe, rc, tp) for tp in C.RANK_TPS], axis=0)


def main():
    ctx = C.Ctx(with_outcomes=False)
    reg = C.variant_registry()
    rules = {k: reg[k][1] for k in SHORT}
    res, cancel = outcomes(ctx, rules)
    tr = ctx.trades
    lm = tr['lon_min'].to_numpy()
    focus = (lm >= C.FOCUS[0]) & (lm < C.FOCUS[1])
    oos = tr['is_oos'].to_numpy()
    mode = tr['mode'].to_numpy()
    dirs = tr['dir'].to_numpy()
    years = tr['year'].to_numpy()
    sess = tr['sess_ny'].to_numpy()
    ref = SHORT.index('c010')
    all_dirs = np.ones(len(tr), bool)

    def block(treat, m, boot, j):
        mfe, rc, keep = res[treat]
        k = m & keep[j]
        sc = score_vec(mfe[j, k], rc[j, k])
        kr = m & keep[ref]
        rsc = score_vec(mfe[ref, kr], rc[ref, kr])
        d, lo, hi = boot.diff_ci(sc, sess[k], rsc, sess[kr])
        return k, sc, (d, lo, hi)

    rows, yrows, orows = [], [], []
    for treat in TREATS:
        mfe_all, rc_all, keep_all = res[treat]
        for md in E.MODES:
            for win, wm in (('focus', focus), ('rest', ~focus)):
                for dname, dm in (('all', all_dirs), ('L', dirs == 1), ('S', dirs == -1)):
                    if win == 'rest' and dname != 'all':
                        continue
                    m = wm & ~oos & (mode == md) & dm
                    boot = C.SessionBoot(sess[m])
                    for j, name in enumerate(SHORT):
                        k, sc, (d, lo, hi) = block(treat, m, boot, j)
                        s = C.seg_stats(mfe_all[j, k], rc_all[j, k], sess[k], months=C.IS_MONTHS,
                                        boot=(dname == 'all'))
                        s.update(treatment=treat, mode=md, window=win, dir=dname, stop=name,
                                 d_vs_c010=d, d_lo=lo, d_hi=hi)
                        rows.append(s)
            m = focus & (mode == md)
            for j, name in enumerate(SHORT):
                for y in range(2020, 2027):
                    if y >= 2025 and name not in RECOMMENDED:
                        continue
                    k = m & (years == y) & keep_all[j]
                    yrows.append({'treatment': treat, 'mode': md, 'stop': name, 'year': y, 'n': int(k.sum()),
                                  'score': float(score_vec(mfe_all[j, k], rc_all[j, k]).mean()),
                                  'e1': float(C.tp_r(mfe_all[j, k], rc_all[j, k], 1.0).mean()),
                                  'e2': float(C.tp_r(mfe_all[j, k], rc_all[j, k], 2.0).mean())})
            for dname, dm in (('all', all_dirs), ('L', dirs == 1), ('S', dirs == -1)):
                m = focus & oos & (mode == md) & dm
                boot = C.SessionBoot(sess[m])
                for name in RECOMMENDED:
                    j = SHORT.index(name)
                    k, sc, (d, lo, hi) = block(treat, m, boot, j)
                    s = C.seg_stats(mfe_all[j, k], rc_all[j, k], sess[k], months=C.OOS_MONTHS)
                    s.update(treatment=treat, mode=md, dir=dname, stop=name, d_vs_c010=d, d_lo=lo, d_hi=hi)
                    orows.append(s)
    df = pd.DataFrame(rows)
    lead = ['treatment', 'mode', 'window', 'dir', 'stop', 'n', 'score', 'score_lo', 'score_hi', 'd_vs_c010', 'd_lo', 'd_hi']
    df = df[lead + [c for c in df.columns if c not in lead]]
    df.to_csv(C.REPORTS / 'stops_finalists_is.csv', index=False, float_format='%.4f')
    yd = pd.DataFrame(yrows)
    yd.to_csv(C.REPORTS / 'stops_finalists_years.csv', index=False, float_format='%.4f')
    od = pd.DataFrame(orows)
    od.to_csv(C.REPORTS / 'stops_finalists_oos.csv', index=False, float_format='%.4f')

    pd.set_option('display.width', 250)
    pd.set_option('display.max_rows', 400)
    f = df[(df.window == 'focus') & (df.dir == 'all')]
    print(f.pivot_table(index='stop', columns=['treatment', 'mode'], values='score').round(3).to_string())
    print(f.pivot_table(index='stop', columns=['treatment', 'mode'], values='d_vs_c010').round(3).to_string())
    r = df[df.window == 'rest']
    print(r.pivot_table(index='stop', columns=['treatment', 'mode'], values='d_vs_c010').round(3).to_string())
    print(od[od.dir == 'all'][['treatment', 'mode', 'stop', 'n', 'score', 'score_lo', 'score_hi', 'd_vs_c010',
                               'd_lo', 'd_hi']].round(3).to_string(index=False))


if __name__ == '__main__':
    main()
