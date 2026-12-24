"""
Print the (condensed) markdown tables of the stops report, in report order, from the CSVs the other
scripts write. Full tables are in reports/stops_*.csv.

  python agents/stops/report_tables.py
"""
import numpy as np
import pandas as pd

import common as C

R = C.REPORTS
MAIN = ['atr050', 'c000', 'c005', 'c010', 'c025', 'nb3', 'piv_k2_lb40', 'piv_k3_lb40', 'leg', 'legr', 'atr150',
        'atr200', 'cap200_piv', 'c100']


def t(df, fmt='.3f'):
    return C.fmt_table(df, fmt)


def ci_str(m, lo, hi):
    if not np.isfinite(lo):
        return f'{m:+.3f}'
    return f'{m:+.3f} [{lo:+.3f}, {hi:+.3f}]'


def main():
    b = pd.read_csv(R / 'stops_builtin.csv')
    f = b[b.window == 'focus'].copy()
    f['stop / mode'] = f['stop'] + ' / ' + f['mode']
    x = f[f.split == 'IS'].set_index('stop / mode')
    print('## T1 built-in hit curves + descriptors (IS, 06-10, engine)\n')
    y = x[['n', 'per_month', 'med_risk_atr', 'med_risk_usd', 'amb', 'p0.5', 'p1', 'p1.5', 'p2', 'p3', 'p5', 'p1atr']].copy()
    y.loc['random walk 1/(1+x)'] = [np.nan] * 5 + [1 / 1.5, 0.5, 0.4, 1 / 3, 0.25, 1 / 6, np.nan]
    print(t(y))
    print('\n## T2 built-in eod expectancy by TP (IS, 06-10)\n')
    y = x[['e0.5', 'e1', 'e1.5', 'e2', 'e3', 'e5', 'med_maxR', 'med_tmax', 'med_tstop']].copy()
    y.insert(6, 'score engine [CI]', [ci_str(r.score, r.score_lo, r.score_hi) for r in x.itertuples()])
    y.insert(7, 'score mid [CI]', [ci_str(r.mid_score, r.mid_score_lo, r.mid_score_hi) for r in x.itertuples()])
    y.insert(8, 'score opt', x['opt_score'])
    print(t(y))
    print('\n## T3 built-in IS vs OOS (06-10)\n')
    rows = []
    for key, g in f.groupby('stop / mode', sort=False):
        i = g[g.split == 'IS'].iloc[0]
        o = g[g.split == 'OOS'].iloc[0]
        rows.append({'stop / mode': key, 'n IS': i.n, 'engine IS': ci_str(i.score, i.score_lo, i.score_hi),
                     'mid IS': f'{i.mid_score:+.3f}', 'n OOS': o.n,
                     'engine OOS': ci_str(o.score, o.score_lo, o.score_hi),
                     'mid OOS': ci_str(o.mid_score, o.mid_score_lo, o.mid_score_hi),
                     'p1 OOS': o.p1, 'p2 OOS': o.p2, 'risk $ OOS': o.med_risk_usd})
    print(t(pd.DataFrame(rows).set_index('stop / mode')))
    y = pd.read_csv(R / 'stops_builtin_years.csv')
    yy = y[y['mode'] == 'fixed'].pivot_table(index='stop', columns='year', values='score')
    n = y[(y['mode'] == 'fixed') & (y.stop == 'candle_b10')].set_index('year')['n']
    yy.loc['n (per stop)'] = n
    print('\n## T4 built-in score by year (fixed, 06-10, engine; 2025-26 = OOS)\n')
    print(t(yy))
    r = b[b.window == 'rest'].copy()
    r['stop / mode'] = r['stop'] + ' / ' + r['mode']
    r = r.set_index('stop / mode')
    print('\n## T5 built-in rest-of-day control (IS, fills outside 06-10)\n')
    y = r[['n', 'p1', 'p2', 'p3', 'med_risk_atr']].copy()
    y.insert(1, 'engine [CI]', [ci_str(q.score, q.score_lo, q.score_hi) for q in r.itertuples()])
    y.insert(2, 'mid [CI]', [ci_str(q.mid_score, q.mid_score_lo, q.mid_score_hi) for q in r.itertuples()])
    print(t(y))

    s = pd.read_csv(R / 'stops_variants_is.csv')
    fs = s[s.window == 'focus']
    fx = fs[fs['mode'] == 'fixed'].set_index('variant')
    out = pd.DataFrame({'family': fx['family'], 'risk ATR': fx['med_risk_atr'], 'amb': fx['amb']})
    for tt in ('pess', 'mid'):
        p = fs.pivot_table(index='variant', columns='mode', values=f'{tt}_score')
        out[f'{tt} fixed'] = p['fixed']
        out[f'{tt} trail'] = p['trail']
        out[f'{tt} next'] = p['next']
        out[f'{tt} mean'] = p[['fixed', 'trail', 'next']].mean(axis=1)
    out['opt fixed'] = fx['opt_score']
    out['rank pess'] = out['pess mean'].rank(ascending=False, method='min').astype(int)
    out['rank mid'] = out['mid mean'].rank(ascending=False, method='min').astype(int)
    out['d vs c010 pess (fixed)'] = [ci_str(q.pess_d_vs_c010, q.pess_d_lo, q.pess_d_hi) for q in fx.loc[out.index].itertuples()]
    out['d vs c010 mid (fixed)'] = [ci_str(q.mid_d_vs_c010, q.mid_d_lo, q.mid_d_hi) for q in fx.loc[out.index].itertuples()]
    out = out.sort_values('mid mean', ascending=False)
    out.index.name = 'variant'
    print('\n## T6 variant search (IS, 06-10): score by mode under the engine rule (pess) and mid\n')
    print(t(out[['family', 'risk ATR', 'amb', 'pess fixed', 'pess trail', 'pess next', 'pess mean', 'rank pess',
                 'mid fixed', 'mid trail', 'mid next', 'mid mean', 'rank mid', 'opt fixed',
                 'd vs c010 pess (fixed)', 'd vs c010 mid (fixed)']]))
    rs = s[s.window == 'rest']
    rr = pd.DataFrame(index=out.index)
    for tt in ('pess', 'mid'):
        p = rs.pivot_table(index='variant', columns='mode', values=f'{tt}_d_vs_c010')
        rr[f'{tt} d vs c010 (mean over modes)'] = p.mean(axis=1)
        lo = rs.pivot_table(index='variant', columns='mode', values=f'{tt}_d_lo')
        hi = rs.pivot_table(index='variant', columns='mode', values=f'{tt}_d_hi')
        rr[f'{tt}: modes with CI excluding 0'] = ((lo > 0) | (hi < 0)).sum(axis=1)
    print('\n## T6b variant search, rest-of-day control (IS): paired d vs candle_b10\n')
    print(t(rr.loc[[v for v in MAIN if v in rr.index]]))

    hq = pd.read_csv(R / 'stops_heat_quantiles.csv')
    x = hq[hq.set == 'fixed/path'].set_index('target_atr')
    x.index = ['+%g ATR' % v for v in x.index]
    x.index.name = 'winners reaching'
    print('\n## T7 heat of winners (fixed, path, IS 06-10; 3-ATR reference stop)\n')
    print(t(x[['n_reached', 'share_reached', 'heat_q25', 'heat_q50', 'heat_q75', 'heat_q90',
               'heatrel_q25', 'heatrel_q50', 'heatrel_q75', 'heatrel_q90', 't_med_min']]))
    print('\n## T8 share of those winners a stop would have kept\n')
    k = x[[c for c in x.columns if c.startswith('kept_')]].copy()
    k.columns = [c.replace('kept_candle_b', 'candle+').replace('kept_atr', 'ATR ') for c in k.columns]
    print(t(k))
    xc = hq[hq.set == 'fixed/cons'].set_index('target_atr')
    print('\nconservative fill-bar low (engine convention): median heat ' +
          ', '.join(f'+{i:g} ATR {v:.2f}' for i, v in xc['heat_q50'].items()) +
          '; kept by candle+0.1: ' + ', '.join(f'+{i:g} ATR {v:.3f}' for i, v in xc['kept_candle_b0.1'].items()))
    wl = pd.read_csv(R / 'stops_heat_winloss.csv')
    w = wl[(wl['mode'] == 'fixed') & (wl.target_atr.isin([1.0, 2.0]))
           & wl.stop.isin(['atr0.5', 'atr0.75', 'atr1', 'atr1.5', 'atr2', 'atr2.5', 'candle+0', 'candle+0.1',
                           'candle+0.25', 'candle+0.5', 'candle+1'])].copy()
    w['stop @ target'] = w['stop'] + ' @ +' + w['target_atr'].map('{:g}'.format) + ' ATR'
    print('\n## T9 win share vs random walk (fixed, path, IS 06-10; ATR terms)\n')
    print(t(w.set_index('stop @ target')[['med_dist_atr', 'p_win', 'p_loss', 'win_share', 'rw_win_share',
                                          'exp_atr_resolved']]))

    a = pd.read_csv(R / 'stops_ambiguity.csv')
    sel = ['c000', 'c005', 'c010', 'c025', 'c050', 'nb2', 'ema_b000', 'atr050', 'atr075', 'atr100', 'atr150',
           'piv_k2_lb40', 'leg']
    for md in ('fixed', 'trail', 'next'):
        x = a[(a['mode'] == md) & a.stop.isin(sel)].set_index('stop')
        y = x[['n_all', 'n_cancel', 'amb_eng', 'amb_low_first', 'amb_cancel', 'amb_high_first', 'eng_all_score',
               'mid_score', 'opt_score', 'eng_score', 'hb_score', 'hfall_score']].copy()
        y['path re-scoring effect [CI]'] = [ci_str(q.d_hf_eng, q.d_hf_lo, q.d_hf_hi) for q in x.itertuples()]
        y['n_cancel'] = y['n_cancel'].astype(int)
        print(f'\n## T10 ambiguity re-scoring, {md} (IS 06-10)\n')
        print(t(y))
    pc = pd.read_csv(R / 'stops_path_check.csv')
    pc = pc[pc.window == 'all'].copy()
    pc['bar'] = pc['bar_tf'].astype(str) + 'm ' + pc['bar_type']
    print('\n## T11 path heuristic accuracy one scale up (bars built from 1m, order read from the 1m sub-bars)\n')
    print(t(pc.set_index('bar')[['n_resolvable', 'share_unresolvable', 'heuristic_accuracy']]))

    fi = pd.read_csv(R / 'stops_finalists_is.csv')
    z = fi[(fi.window == 'focus') & (fi.dir == 'all') & fi.stop.isin(MAIN)]
    p = z.pivot_table(index='stop', columns=['treatment', 'mode'], values='score').reindex(MAIN)
    p.columns = [f'{a_}/{b_}' for a_, b_ in p.columns]
    print('\n## T12 shortlist, score by treatment/mode (IS 06-10)\n')
    print(t(p))
    zr = fi[(fi.window == 'rest') & fi.stop.isin(MAIN)].copy()
    zr['cell'] = [ci_str(q.d_vs_c010, q.d_lo, q.d_hi) for q in zr.itertuples()]
    p = zr.pivot_table(index='stop', columns=['treatment', 'mode'], values='cell', aggfunc='first').reindex(MAIN)
    p.columns = [f'{a_}/{b_}' for a_, b_ in p.columns]
    print('\n## T13 rest-of-day control, paired difference vs candle_b10 [CI] (IS)\n')
    print(t(p))
    zz = fi[(fi.window == 'focus') & (fi.dir == 'all') & fi.stop.isin(['c000', 'c005', 'c010', 'c025', 'piv_k2_lb40', 'legr'])].copy()
    zz['cell'] = [ci_str(q.score, q.score_lo, q.score_hi) for q in zz.itertuples()]
    p = zz.pivot_table(index='stop', columns=['treatment', 'mode'], values='cell', aggfunc='first')
    p.columns = [f'{a_}/{b_}' for a_, b_ in p.columns]
    print('\n## T14 score [CI], IS 06-10\n')
    print(t(p))
    zd = fi[(fi.window == 'focus') & (fi.dir != 'all') & fi.stop.isin(['c010', 'c005', 'piv_k2_lb40', 'legr', 'atr200'])
            & fi.treatment.isin(['engine', 'mid'])]
    p = zd.pivot_table(index='stop', columns=['treatment', 'mode', 'dir'], values='score')
    p.columns = ['/'.join(c) for c in p.columns]
    print('\n## T15 by direction (IS 06-10)\n')
    print(t(p))
    fy = pd.read_csv(R / 'stops_finalists_years.csv')
    x = fy[fy.stop.isin(['c010', 'c005', 'piv_k2_lb40']) & fy.treatment.isin(['engine', 'mid'])].pivot_table(
        index=['treatment', 'mode', 'stop'], columns='year', values='score')
    x.index = ['/'.join(i) for i in x.index]
    x.index.name = 'treatment/mode/stop'
    print('\n## T16 by year (06-10; 2025-26 OOS)\n')
    print(t(x))
    fo = pd.read_csv(R / 'stops_finalists_oos.csv')
    fo = fo[(fo.dir == 'all') | (fo.stop.isin(['c010', 'piv_k2_lb40']) & (fo['mode'] == 'fixed'))].copy()
    fo['key'] = fo['treatment'] + '/' + fo['mode'] + '/' + fo['dir'] + '/' + fo['stop']
    y = fo.set_index('key')[['n', 'e1', 'e2', 'e3', 'p1', 'p2', 'p3']].copy()
    y.insert(1, 'score [CI]', [ci_str(q.score, q.score_lo, q.score_hi) for q in fo.itertuples()])
    y.insert(2, 'd vs c010 [CI]', ['' if q.stop == 'c010' else ci_str(q.d_vs_c010, q.d_lo, q.d_hi) for q in fo.itertuples()])
    y.index.name = 'treatment/mode/dir/stop'
    print('\n## T17 OOS 2025-01..2026-09 (06-10)\n')
    print(t(y))

    g = pd.read_csv(R / 'stops_exits_grid.csv')
    for stop, tr_, md in (('candle_b10', 'engine', 'fixed'), ('candle_b10', 'mid', 'fixed'),
                          ('candle_b10', 'mid', 'trail'), ('pivot', 'engine', 'fixed')):
        x = g[(g.stop == stop) & (g.treatment == tr_) & (g['mode'] == md) & (g.split == 'IS')].set_index('horizon')
        print(f'\n## T18 exits {stop} / {tr_} / {md}\n')
        print(f'IS 06-10, n={int(x.n.iloc[0])}; TP within the horizon, else exit at market at the horizon '
              '(or at the stop); be_* = stop moved to entry after +1R; hold = no TP\n')
        print(t(x[['tp0.5', 'tp1', 'tp1.5', 'tp2', 'tp3', 'tp5', 'hold', 'be_tp1.5', 'be_tp2', 'be_tp3', 'be_tp5', 'hold_be']]))
    x = g[(g.split == 'IS') & (g.horizon == 'eod') & g.treatment.isin(['engine', 'mid'])].copy()
    x['key'] = x['stop'] + '/' + x['treatment'] + '/' + x['mode']
    y = pd.DataFrame({
        'TP 1.5R [CI]': [ci_str(q['tp1.5'], q['tp1.5_lo'], q['tp1.5_hi']) for _, q in x.iterrows()],
        'TP 2R + BE at 1R [CI]': [ci_str(q['be_tp2'], q['be_tp2_lo'], q['be_tp2_hi']) for _, q in x.iterrows()],
        'BE minus no-BE, TP 2R [CI]': [ci_str(q['be_minus_std_tp2'], q['be_d_lo'], q['be_d_hi']) for _, q in x.iterrows()],
    }, index=x['key'])
    y.index.name = 'stop/treatment/mode (eod)'
    print('\n## T19 breakeven at +1R (IS 06-10)\n')
    print(t(y))

    d = pd.read_csv(R / 'stops_maxr_dist.csv')
    hk = ['15', '30', '60', '120', '240', '480', 'eod']
    for stop, tr_, split, md in (('candle_b10', 'engine', 'IS', 'fixed'), ('candle_b10', 'mid', 'IS', 'fixed'),
                                 ('candle_b10', 'engine', 'OOS', 'fixed'), ('candle_b10', 'mid', 'OOS', 'fixed'),
                                 ('candle_b10', 'mid', 'IS', 'trail'), ('pivot', 'engine', 'IS', 'fixed')):
        q = d[(d.stop == stop) & (d.treatment == tr_) & (d.split == split) & (d['mode'] == md)].iloc[0]
        tab = pd.DataFrame({h + (' min' if h != 'eod' else ''): [q[f'p{r:g}_{h}'] for r in (0.5, 1, 1.5, 2, 3, 5, 10)]
                            for h in hk}, index=['>= 0.5R', '>= 1R', '>= 1.5R', '>= 2R', '>= 3R', '>= 5R', '>= 10R'])
        tab['random walk (eod)'] = [1 / 1.5, 0.5, 0.4, 1 / 3, 0.25, 1 / 6, 1 / 11]
        tab.index.name = 'P(max R) within'
        print(f'\n## T20 max-R {stop} / {tr_} / {split} / {md}\n')
        print(f'06-10 fills, n={int(q.n)}, median risk {q.med_risk_atr:.2f} ATR = ${q.med_risk_usd:.2f}\n')
        print(t(tab))
        print('\nmax R quantiles q10/25/50/75/90/95: ' + ' / '.join(f'{q[f"maxR_q{v}"]:.2f}' for v in (10, 25, 50, 75, 90, 95))
              + '; median minutes to +0.5/1/2/3/5R (when reached): '
              + ' / '.join(f'{q[f"t_{r}R_med"]:.0f}' for r in ('0.5', '1', '2', '3', '5'))
              + f'; median time to the max {q.t_max_med:.0f} min, to the stop {q.t_stop_med:.0f} min'
              + f'; stopped within 60 min {q.stopped_60:.1%}, by eod {q.stopped_eod:.1%}')


if __name__ == '__main__':
    main()
