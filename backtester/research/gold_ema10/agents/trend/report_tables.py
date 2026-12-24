"""
Compact markdown tables for reports/trend.md, read from the reports/trend_*.csv written by analyze.py.
  python agents/trend/report_tables.py > <scratch file>
"""
from pathlib import Path

import numpy as np
import pandas as pd

REPORTS = Path(__file__).resolve().parents[2] / 'reports'


def f(x, nd=3, sign=False):
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return ''
    return (f'{x:+.{nd}f}' if sign else f'{x:.{nd}f}')


def ci(r, k, pre=''):
    return f"{f(r[pre + 'exp_' + k] if pre == '' else r[pre + 'd_' + k], sign=True)} [{f(r[pre + ('lo_' if pre == '' else 'dlo_') + k], sign=True)}, {f(r[pre + ('hi_' if pre == '' else 'dhi_') + k], sign=True)}]"


def md(rows, head):
    out = ['| ' + ' | '.join(head) + ' |', '|' + '|'.join('---' for _ in head) + '|']
    out += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
    return '\n'.join(out)


def q1_table():
    q = pd.read_csv(REPORTS / 'trend_q1_alignment.csv')
    s = q[(q.window == 'focus') & (q['mode'] == 'fixed') & (q.stop == 'candle_b10') & (q.dir == 'both')]
    rows = []
    b = s[s.group == 'baseline'].iloc[0]
    rows.append(['baseline', '', int(b.n), f(b.per_month, 1), f(b.hit_1), f(b.hit_2), f(b.hit_3), ci(b, '1'), ci(b, '2'),
                 f(b.exp_3, sign=True), f(b.med_maxR, 2), f(b.med_tmax, 0), ''])
    for tf in (15, 30):
        for d in ('stack', 'slope', 'strong', 'ema50', 'structure'):
            for g in ('with', 'against', 'neutral'):
                r = s[(s.htf == str(tf)) & (s['def'] == d) & (s.group == g)]
                if r.empty or int(r.iloc[0].n) < 100:
                    continue
                r = r.iloc[0]
                wa = f"{f(r.wa_d_2, sign=True)} [{f(r.wa_dlo_2, sign=True)}, {f(r.wa_dhi_2, sign=True)}]" if g == 'with' else ''
                rows.append([f'{tf}m {d}', g, int(r.n), f(r.per_month, 1), f(r.hit_1), f(r.hit_2), f(r.hit_3), ci(r, '1'),
                             ci(r, '2'), f(r.exp_3, sign=True), f(r.med_maxR, 2), f(r.med_tmax, 0), wa])
    return md(rows, ['HTF trend', 'align', 'n IS', '/mo', 'P≥1R', 'P≥2R', 'P≥3R', 'exp TP1 [95% CI]',
                     'exp TP2 [95% CI]', 'exp TP3', 'med maxR', 'med t_max', 'with−against TP2 [CI]'])


def q1_robust():
    q = pd.read_csv(REPORTS / 'trend_q1_alignment.csv')
    y = pd.read_csv(REPORTS / 'trend_q1_by_year.csv')
    w = q[q.group == 'with']
    frames = [('focus', 'fixed', 'candle_b10', 'both'), ('focus', 'fixed', 'candle_b10', 'long'),
              ('focus', 'fixed', 'candle_b10', 'short'), ('focus', 'fixed', 'pivot', 'both'),
              ('focus', 'trail', 'candle_b10', 'both'), ('focus', 'trail', 'pivot', 'both'),
              ('rest', 'fixed', 'candle_b10', 'both'), ('rest', 'trail', 'candle_b10', 'both')]
    rows = []
    for tf in (15, 30):
        for d in ('stack', 'slope', 'strong', 'ema50', 'structure'):
            r = [f'{tf}m {d}']
            for fr in frames:
                x = w[(w.window == fr[0]) & (w['mode'] == fr[1]) & (w.stop == fr[2]) & (w.dir == fr[3])
                      & (w.htf == str(tf)) & (w['def'] == d)]
                r.append(f(x.iloc[0].wa_d_2, sign=True))
            yy = y[(y.group == 'with') & (y.htf == str(tf)) & (y['def'] == d)]
            r.append(f"{int((yy.wa_d_2 > 0).sum())}/{len(yy)}")
            r.append(' '.join(f(v, 2, sign=True) for v in yy.sort_values('year').wa_d_2))
            rows.append(r)
    return md(rows, ['HTF trend', 'fixed b10', 'fixed b10 L', 'fixed b10 S', 'fixed pivot', 'trail b10', 'trail pivot',
                     'rest-of-day fixed b10', 'rest-of-day trail b10', 'years >0', 'by year 2020…2024'])


def q2_table():
    q = pd.read_csv(REPORTS / 'trend_q2_pullback.csv')
    s = q[(q.window == 'focus') & (q['mode'] == 'fixed') & (q.stop == 'candle_b10') & (q.dir == 'both')]
    groups = ['with', 'with&pb9_L10', 'with&pb9_L20', 'with&pb9_L40', 'with&pb9fresh_L20', 'with&~pb9_L20',
              'with&depth=none', 'with&depth=ema9', 'with&depth=ema21', 'with&depth=beyond21']
    rows = []
    b = s[s.group == 'baseline'].iloc[0]
    rows.append(['baseline', '', int(b.n), f(b.hit_1), f(b.hit_3), ci(b, '1'), ci(b, '2'), f(b.exp_3, sign=True), ''])
    for tf, d in ((15, 'stack'), (15, 'slope'), (30, 'stack'), (30, 'slope')):
        for g in groups:
            r = s[(s.htf == str(tf)) & (s['def'] == d) & (s.group == g)].iloc[0]
            vw = f(r.vw_d_2, sign=True) if g != 'with' else ''
            rows.append([f'{tf}m {d}', g.replace('with&', '+ '), int(r.n), f(r.hit_1), f(r.hit_3), ci(r, '1'), ci(r, '2'),
                         f(r.exp_3, sign=True), vw])
    return md(rows, ['HTF trend', 'segment', 'n IS', 'P≥1R', 'P≥3R', 'exp TP1 [CI]', 'exp TP2 [CI]', 'exp TP3',
                     'minus plain with-trend, TP2'])


def q2_robust():
    q = pd.read_csv(REPORTS / 'trend_q2_pullback.csv')
    y = pd.read_csv(REPORTS / 'trend_q2_by_year.csv')
    frames = [('fixed', 'candle_b10', 'both'), ('fixed', 'candle_b10', 'long'), ('fixed', 'candle_b10', 'short'),
              ('fixed', 'pivot', 'both'), ('trail', 'candle_b10', 'both'), ('trail', 'pivot', 'both')]
    rows = []
    for tf, d in ((15, 'stack'), (15, 'slope'), (30, 'stack'), (30, 'slope')):
        for g in ('with&pb9_L20', 'with&depth=ema9', 'with&depth=ema21', 'with&depth=beyond21'):
            r = [f'{tf}m {d}', g.replace('with&', '+ ')]
            for fr in frames:
                x = q[(q.window == 'focus') & (q['mode'] == fr[0]) & (q.stop == fr[1]) & (q.dir == fr[2])
                      & (q.htf == str(tf)) & (q['def'] == d) & (q.group == g)].iloc[0]
                r.append(f"{f(x.vw_d_2, sign=True)} ({int(x.n)})")
            if d in ('stack', 'slope'):
                yy = y[(y.htf == str(tf)) & (y['def'] == d) & (y.group == g)].sort_values('year')
                r.append(' '.join(f(v, 2, sign=True) for v in yy.vw_d_2))
            rows.append(r)
    return md(rows, ['HTF trend', 'segment', 'fixed b10', 'fixed b10 L', 'fixed b10 S', 'fixed pivot', 'trail b10',
                     'trail pivot', 'by year 2020…2024 (fixed b10)'])


def q3_table():
    s = pd.read_csv(REPORTS / 'trend_q3_shape.csv')
    out = []
    for (mode, stop), g in s.groupby(['mode', 'stop'], sort=False):
        rows = []
        for _, r in g.iterrows():
            rows.append([r.group, int(r.n)] + [f(r[f'lift>={x:g}'], 2) for x in (0.5, 1, 2, 3, 5, 10, 20)]
                        + [f(r['P3|1'], 2), f(r['mean_maxR'], 2),
                           f"{f(r['dP>=5'], 3, True)} [{f(r['dP>=5_lo'], 3, True)}, {f(r['dP>=5_hi'], 3, True)}]" if r.group != 'baseline' else ''])
        out.append(f'**{mode} / {stop}**\n\n' + md(rows, ['segment', 'n IS', 'lift≥0.5', 'lift≥1', 'lift≥2', 'lift≥3', 'lift≥5',
                                                             'lift≥10', 'lift≥20', 'P(≥3 given ≥1)', 'mean maxR', 'ΔP(≥5R) vs base [CI]']))
    return '\n\n'.join(out)


def q3_time():
    s = pd.read_csv(REPORTS / 'trend_q3_shape.csv')
    rows = []
    for _, r in s.iterrows():
        if r.group not in ('baseline', '30m slope with', '30m slope against', '15m stack with', '15m stack against',
                           '15m stack with & pb9'):
            continue
        rows.append([f'{r["mode"]}/{r.stop}', r.group, int(r.n), f(r.med_tmax, 0), f(r.tmax_q25_if1R, 0), f(r.tmax_q50_if1R, 0),
                     f(r.tmax_q75_if1R, 0), f(r.tmax_q90_if1R, 0), f(r.med_t_1R, 0), f(r.med_t_2R, 0), f(r.med_t_3R, 0)])
    return md(rows, ['frame', 'segment', 'n', 'med t_max (all)', 't_max q25 if ≥1R', 'q50', 'q75', 'q90',
                     'med t to 1R', 'to 2R', 'to 3R'])


def oos_table():
    o = pd.read_csv(REPORTS / 'trend_oos.csv')
    rows = []
    for cfg in o.config.unique():
        for (mode, stop) in (('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10'), ('trail', 'pivot')):
            cells = [cfg if (mode, stop) == ('fixed', 'candle_b10') else '', f'{mode} {stop}']
            for smp in ('IS', 'OOS'):
                x = o[(o.config == cfg) & (o['mode'] == mode) & (o.stop == stop) & (o['sample'] == smp)]
                b = x[x.group.str.startswith('baseline')].iloc[0]
                r = x[x.group == 'selected'].iloc[0]
                cells += [f"{int(r.n)} ({f(r.per_month, 1)}/mo)", f"{f(b.exp_1, sign=True)} / {f(b.exp_2, sign=True)}",
                          f"{f(r.exp_1, sign=True)} / {f(r.exp_2, sign=True)}",
                          f"{f(r.d_2, sign=True)} [{f(r.dlo_2, sign=True)}, {f(r.dhi_2, sign=True)}]", f(r.wa_d_2, sign=True)]
            rows.append(cells)
    return md(rows, ['config', 'frame', 'IS n', 'IS base exp TP1/TP2', 'IS sel exp TP1/TP2', 'IS sel−base TP2 [CI]',
                     'IS with−against TP2', 'OOS n', 'OOS base TP1/TP2', 'OOS sel TP1/TP2', 'OOS sel−base TP2 [CI]',
                     'OOS with−against TP2'])


def oos_year():
    y = pd.read_csv(REPORTS / 'trend_oos_by_year.csv')
    rows = [[r.config, int(r.year), int(r.n_base), f(r.base_exp_1, sign=True), f(r.base_exp_2, sign=True), int(r.n),
             f(r.exp_1, sign=True), f(r.exp_2, sign=True)] for _, r in y.iterrows()]
    return md(rows, ['config', 'year', 'n base', 'base exp TP1', 'base exp TP2', 'n sel', 'sel exp TP1', 'sel exp TP2'])


def supp_tables():
    lad = pd.read_csv(REPORTS / 'trend_supp_htf_ladder.csv')
    rows = []
    for d in ('stack', 'slope'):
        for tf in (15, 30, 60, 240):
            r = [f'{tf}m' if tf < 60 else f'{tf // 60}h', d]
            for mode, stop in (('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10'), ('trail', 'pivot')):
                x = lad[(lad['mode'] == mode) & (lad.stop == stop) & (lad.htf == tf) & (lad['def'] == d)].iloc[0]
                r.append(f(x.wa_d_2, sign=True))
            rows.append(r)
    t1 = md(rows, ['HTF', 'def', 'fixed b10', 'fixed pivot', 'trail b10', 'trail pivot'])
    dz = pd.read_csv(REPORTS / 'trend_supp_deadzone.csv')
    rows = []
    for (mode, tf), g in dz.groupby(['mode', 'htf']):
        rows.append([mode, f'{tf}m'] + [f"{f(r.wa_d_2, sign=True)} ({int(r.n_with)})" for _, r in g.sort_values('deadzone').iterrows()])
    t2 = md(rows, ['mode', 'HTF'] + [f'dz {x:g}' for x in (0, 0.05, 0.10, 0.15, 0.25, 0.40)])
    wn = pd.read_csv(REPORTS / 'trend_supp_windows.csv')
    rows = []
    for tf in (15, 30):
        for dn in ('both', 'long', 'short'):
            g = wn[(wn.htf == tf) & (wn.dir == dn)]
            rows.append([f'{tf}m slope', dn] + [f"{f(r.wa_d_2, sign=True)} ({int(r.n)})" for _, r in g.iterrows()])
    t3 = md(rows, ['HTF', 'dir'] + list(wn.window.unique()))
    return t1, t2, t3


def quintiles():
    q = pd.read_csv(REPORTS / 'trend_supp_strength_quintiles.csv')
    rows = []
    for (mode, stop, tf, var), g in q.groupby(['mode', 'stop', 'htf', 'var'], sort=False):
        if var != 'dir*slope_atr':
            continue
        g = g.sort_values('quintile')
        rows.append([f'{mode} {stop}', f'{tf}m', ' '.join(f(v, 2, True) for v in g.x_median),
                     ' '.join(f(v, 3, True) for v in g.exp_1), ' '.join(f(v, 3, True) for v in g.exp_2)])
    return md(rows, ['frame', 'HTF', 'dir×slope median by quintile (ATR)', 'exp TP1 Q1…Q5', 'exp TP2 Q1…Q5'])


if __name__ == '__main__':
    print('## Q1\n'); print(q1_table())
    print('\n## Q1 robustness\n'); print(q1_robust())
    print('\n## Q2\n'); print(q2_table())
    print('\n## Q2 robustness\n'); print(q2_robust())
    print('\n## Q3 shape\n'); print(q3_table())
    print('\n## Q3 time\n'); print(q3_time())
    print('\n## OOS\n'); print(oos_table())
    print('\n## OOS by year\n'); print(oos_year())
    t1, t2, t3 = supp_tables()
    print('\n## ladder\n'); print(t1)
    print('\n## deadzone\n'); print(t2)
    print('\n## windows\n'); print(t3)
    print('\n## quintiles\n'); print(quintiles())
