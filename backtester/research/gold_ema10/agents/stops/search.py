"""
Step 2: simulate every stop variant in common.variant_registry() (engine rules) for all trades and
rank them on in-sample data (fills before 2025) in the 06:00-10:00 London window, per entry mode,
under the study-wide ambiguous-fill treatments (common.amb_treatment = agents/timing/evalkit):
  pess : engine rule         mid : O-H-L-C heuristic         opt : every amb fill removed
with the paired session-bootstrap difference vs candle_b10 (c010) under pess and mid.

  python agents/stops/search.py            # (re)simulates if the cache is missing
Writes reports/stops_variants_is.csv (IS only) and caches per-trade results in agents/stops/_cache.
"""
import time

import numpy as np
import pandas as pd

import common as C

KEEP = ('mfe_eod', 'rclose_eod', 'stopped_eod', 'amb_fill', 't_max', 'mae_eod')


def load_or_run(ctx):
    path = C.CACHE / 'variants.npz'
    reg = C.variant_registry()
    if path.exists():
        z = np.load(path, allow_pickle=False)
        if list(z['names']) == list(reg) and z['stop_px'].shape[1] == len(ctx.trades) \
                and list(z['keep']) == list(KEEP):
            return {k: z[k] for k in z.files}
    t0 = time.time()
    res = C.run_variants(ctx, {k: v[1] for k, v in reg.items()}, keep=KEEP)
    print(f'simulated {len(reg)} variants x {len(ctx.trades):,} trades ({time.time() - t0:.0f}s)', flush=True)
    C.CACHE.mkdir(parents=True, exist_ok=True)
    res['names'] = np.array(res['names'])
    res['keep'] = np.array(KEEP)
    np.savez(path, **res)
    return res


def score_vec(mfe, rc):
    return np.mean([C.tp_r(mfe, rc, tp) for tp in C.RANK_TPS], axis=0)


def main():
    ctx = C.Ctx(with_outcomes=False)
    res = load_or_run(ctx)
    fb = C.fill_bar_trade_space(ctx)
    names = list(res['names'])
    fam = {k: v[0] for k, v in C.variant_registry().items()}
    tr = ctx.trades
    sess = tr['sess_ny'].to_numpy()
    lm = tr['lon_min'].to_numpy()
    is_ = ~tr['is_oos'].to_numpy()
    dirs = tr['dir'].to_numpy()
    years = tr['year'].to_numpy()
    focus = (lm >= C.FOCUS[0]) & (lm < C.FOCUS[1])
    ref = names.index('c010')

    rows = []
    for mode in C.E.MODES:
        mm = tr['mode'].to_numpy() == mode
        for win, wm in (('focus', focus), ('rest', ~focus)):
            m = mm & wm & is_
            pos = np.flatnonzero(m)
            boot = C.SessionBoot(sess[pos])
            per = {}
            for j, name in enumerate(names):
                mfe0, rc = res['mfe_eod'][j, pos], res['rclose_eod'][j, pos]
                for t in C.TREATMENTS:
                    keep, mfe = C.amb_treatment(t, res['amb_fill'][j, pos], fb, res['risk'][j, pos], mfe0, rows=pos)
                    per[(name, t)] = (keep, mfe, score_vec(mfe[keep], rc[keep].astype(np.float64)))
            for j, name in enumerate(names):
                s = C.seg_stats(res['mfe_eod'][j, pos], res['rclose_eod'][j, pos], sess[pos],
                                t_max=res['t_max'][j, pos], risk_atr=res['risk_atr'][j, pos],
                                risk=res['risk'][j, pos], amb=res['amb_fill'][j, pos],
                                months=C.IS_MONTHS, boot=(win == 'focus'))
                s.update(variant=name, family=fam[name], mode=mode, window=win)
                for t in C.TREATMENTS:
                    keep, mfe, sc = per[(name, t)]
                    s[f'{t}_n'] = int(keep.sum())
                    s[f'{t}_score'] = float(sc.mean())
                    for x in (1.0, 2.0, 3.0):
                        s[f'{t}_p{x:g}'] = float(np.mean(mfe[keep] >= x))
                    if t in ('pess', 'mid'):
                        rk, _, rsc = per[('c010', t)]
                        d, lo, hi = boot.diff_ci(sc, sess[pos][keep], rsc, sess[pos][rk])
                        s[f'{t}_d_vs_c010'], s[f'{t}_d_lo'], s[f'{t}_d_hi'] = d, lo, hi
                        if win == 'focus':
                            s[f'{t}_score_lo'], s[f'{t}_score_hi'] = boot.ci(sc, sess[pos][keep])
                        for dname, dv in (('L', 1), ('S', -1)):
                            md = dirs[pos][keep] == dv
                            s[f'{t}_score_{dname}'] = float(sc[md].mean())
                        ys = [float(sc[years[pos][keep] == y].mean()) for y in range(2020, 2025)]
                        ysr = [float(rsc[years[pos][rk] == y].mean()) for y in range(2020, 2025)]
                        for y, v in zip(range(2020, 2025), ys):
                            s[f'{t}_score_{y}'] = v
                        s[f'{t}_years_beat_c010'] = (int(sum(a > b for a, b in zip(ys, ysr)))
                                                     if name != 'c010' else np.nan)
                rows.append(s)
    df = pd.DataFrame(rows)
    lead = ['variant', 'family', 'mode', 'window', 'n', 'per_month', 'med_risk_atr', 'med_risk_usd', 'amb',
            'pess_score', 'mid_score', 'opt_score', 'pess_d_vs_c010', 'pess_d_lo', 'pess_d_hi',
            'mid_d_vs_c010', 'mid_d_lo', 'mid_d_hi']
    df = df[lead + [c for c in df.columns if c not in lead]]
    out = C.REPORTS / 'stops_variants_is.csv'
    df.to_csv(out, index=False, float_format='%.4f')
    print('wrote', out)

    pd.set_option('display.width', 250)
    pd.set_option('display.max_rows', 500)
    f = df[df.window == 'focus']
    tab = {}
    for t in ('pess', 'mid'):
        p = f.pivot_table(index='variant', columns='mode', values=f'{t}_score')
        p.columns = [f'{t}_{c}' for c in p.columns]
        p[f'{t}_mean'] = p.mean(axis=1)
        tab[t] = p
    show = tab['pess'].join(tab['mid'])
    show['pess_rank'] = show['pess_mean'].rank(ascending=False)
    show['mid_rank'] = show['mid_mean'].rank(ascending=False)
    fx = f[f['mode'] == 'fixed'].set_index('variant')
    show = show.join(fx[['med_risk_atr', 'amb', 'opt_score', 'pess_d_vs_c010', 'mid_d_vs_c010', 'mid_d_lo', 'mid_d_hi']])
    print(show.sort_values('mid_mean', ascending=False).round(3).to_string())


if __name__ == '__main__':
    main()
