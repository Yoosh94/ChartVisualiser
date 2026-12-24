"""
Markdown tables for reports/levels.md, built from the CSVs the analysis scripts write:
  python report_tables.py > tables.md
(run after analyze_interactions.py [--grid], analyze_candidates.py --oos, level_stops.py --oos, room.py)
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import evalkit as K
import levels_lib as LL

R = LL.ROOT / 'reports'


def f3(x):
    return '' if pd.isna(x) else f'{x:+.3f}' if isinstance(x, float) else str(x)


def ci(row, key):
    lo, hi = row.get(f'{key}_lo'), row.get(f'{key}_hi')
    if pd.isna(row.get(key)):
        return ''
    return f"{row[key]:+.3f} [{lo:+.2f}, {hi:+.2f}]"


def md(df: pd.DataFrame) -> str:
    cols = list(df.columns)
    out = ['| ' + ' | '.join(cols) + ' |', '|' + '|'.join('---' for _ in cols) + '|']
    for r in df.astype(object).itertuples(index=False):      # object dtype: no int->float upcast
        out.append('| ' + ' | '.join('' if pd.isna(v) else (f'{v:.3f}' if isinstance(v, float) else str(v))
                                     for v in r) + ' |')
    return '\n'.join(out)


def spec_row(r, label):
    return {'segment': label, 'n': str(int(r['n'])), '/month': f"{r['per_month']:.1f}",
            **{f'P>={x:g}': round(r[f'p{x:g}'], 3) for x in K.XS},
            **{f'E@{tp:g}R': round(r[f'e{tp:g}'], 3) for tp in K.TPS},
            'E@1R 95% CI': f"[{r['e1_lo']:+.2f}, {r['e1_hi']:+.2f}]",
            'E@2R 95% CI': f"[{r['e2_lo']:+.2f}, {r['e2_hi']:+.2f}]",
            'med maxR': round(r['med_maxR'], 2), 'med t_max (min)': str(int(r['med_tmax']))}


def main():
    cand = pd.read_csv(R / 'levels_candidates_oos.csv')
    inter = pd.read_csv(R / 'levels_interactions.csv')
    grid = pd.read_csv(R / 'levels_interactions_grid.csv')
    stops = pd.read_csv(R / 'levels_stops_oos.csv')
    room = pd.read_csv(R / 'levels_room.csv')

    # 1. SPEC metrics: baseline and the recommended filter, IS and OOS, default view
    print('## T1 baseline vs DO touch (06-10, fixed/candle_b10)\n')
    rows = []
    for per in ('IS', 'OOS'):
        for seg in ('all (baseline)', 'ny DO touch', 'ldn DO touch'):
            r = cand[(cand.period == per) & (cand.window == '06-10') & (cand.config == 'fixed/candle_b10')
                     & (cand.segment == seg) & (cand.dir == 'both')]
            if len(r):
                rows.append(spec_row(r.iloc[0], f'{per} {seg}'))
    rw = {c: '' for c in rows[0]}
    rw.update({'segment': 'random walk 1/(1+x)', **{f'P>={x:g}': round(K.rw(x), 3) for x in K.XS}})
    print(md(pd.DataFrame([rw] + rows, columns=list(rows[0]))))

    # 2. families x interaction, default window/tolerance
    print('\n## T2 family x interaction (IS 06-10, fixed/candle_b10, W=20, k=0.10)\n')
    rows = []
    for conv in LL.CONVENTIONS:
        for seg in ['fam:' + f for f in LL.FAMILIES] + ['any']:
            for it in ('bounce', 'sweep', 'reclaim', 'touch'):
                r = inter[(inter.conv == conv) & (inter.segment == seg) & (inter.interaction == it)].iloc[0]
                rows.append({'conv': conv, 'levels': seg.replace('fam:', ''), 'interaction': it, 'n': int(r['n']),
                             'P>=1': round(r['p1'], 3), 'P>=2': round(r['p2'], 3), 'E@1R [CI]': ci(r, 'e1'),
                             'diff vs rest @1R [CI]': ci(r, 'd1'), 'diff @2R': f3(r['d2']),
                             'cells>0 /8': int(r['cells_pos1']), 'years>0 /5': int(r['yrs_pos1'])})
    t = pd.DataFrame(rows)
    print(md(t[t.conv == 'ny'].drop(columns='conv')))
    print('\nldn:\n')
    print(md(t[t.conv == 'ldn'].drop(columns='conv')))

    # 3. per level, touch and side (ny)
    print('\n## T3 per level (IS 06-10, fixed/candle_b10, ny, W=20, k=0.10)\n')
    rows = []
    for lv in LL.LEVELS:
        rec = {'level': lv}
        for it in ('bounce', 'sweep', 'reclaim', 'touch', 'supp', 'opp'):
            r = inter[(inter.conv == 'ny') & (inter.segment == lv) & (inter.interaction == it)].iloc[0]
            rec[f'{it} n'] = int(r['n'])
            rec[f'{it} diff@1R'] = f3(r['d1'])
        r = inter[(inter.conv == 'ny') & (inter.segment == lv) & (inter.interaction == 'touch')].iloc[0]
        rec['touch diff CI'] = f"[{r['d1_lo']:+.2f}, {r['d1_hi']:+.2f}]" if np.isfinite(r['d1_lo']) else ''
        rows.append(rec)
    print(md(pd.DataFrame(rows)))

    # 4. grid: count of segments with CI>0 and the family touch diffs
    print('\n## T4 window x tolerance grid (IS 06-10, fixed/candle_b10): diff vs rest @1R for touches\n')
    g = grid[(grid.interaction.isin(['bounce', 'sweep', 'reclaim', 'touch'])) & (grid.n >= 100)]
    cnt = g.groupby(['W', 'k']).agg(segments=('n', 'size'), ci_above0=('d1_lo', lambda s: int((s > 0).sum())),
                                    ci_below0=('d1_hi', lambda s: int((s < 0).sum()))).reset_index()
    print(md(cnt))
    print()
    rows = []
    for conv in LL.CONVENTIONS:
        for seg in ['DO', 'fam:prevday', 'fam:opens', 'fam:asia', 'fam:prevweek', 'fam:prevmonth', 'any']:
            rec = {'conv': conv, 'levels (touch)': seg.replace('fam:', '')}
            for (w, k), x in grid[(grid.conv == conv) & (grid.segment == seg) & (grid.interaction == 'touch')].groupby(['W', 'k']):
                r = x.iloc[0]
                rec[f'W{w} k{k:g}'] = f"{r['d1']:+.2f} ({int(r['n'])})"
            rows.append(rec)
    print(md(pd.DataFrame(rows)))

    # 5. DO touch across configs, IS vs OOS
    print('\n## T5 DO touch across views (06-10): E@1R [CI], diff vs rest @1R [CI]\n')
    rows = []
    for seg in ('ny DO touch', 'ldn DO touch', 'ny DO touch, leg only (W=0)', 'ldn DO touch, leg only (W=0)'):
        for per in ('IS', 'OOS'):
            for cfg in ('fixed/candle_b10', 'trail/candle_b10', 'fixed/pivot', 'trail/pivot'):
                r = cand[(cand.period == per) & (cand.window == '06-10') & (cand.config == cfg)
                         & (cand.segment == seg) & (cand.dir == 'both')].iloc[0]
                rL = cand[(cand.period == per) & (cand.window == '06-10') & (cand.config == cfg)
                          & (cand.segment == seg) & (cand.dir == 'long')].iloc[0]
                rS = cand[(cand.period == per) & (cand.window == '06-10') & (cand.config == cfg)
                          & (cand.segment == seg) & (cand.dir == 'short')].iloc[0]
                rows.append({'segment': seg, 'period': per, 'view': cfg, 'n': int(r['n']), 'E@1R [CI]': ci(r, 'e1'),
                             'diff@1R [CI]': ci(r, 'd1'), 'diff@2R': f3(r['d2']),
                             'diff@1R long': f3(rL['d1']), 'diff@1R short': f3(rS['d1'])})
    print(md(pd.DataFrame(rows)))

    # 6. per year and rest of day for DO touch (fixed/candle_b10)
    print('\n## T6 DO touch by year and time window (fixed/candle_b10): diff vs rest @1R (n)\n')
    rows = []
    for seg in ('ny DO touch', 'ldn DO touch'):
        for win in ('00-06', '06-10', '10-24'):
            rec = {'segment': seg, 'window': win}
            for per in ('IS', 'OOS'):
                r = cand[(cand.period == per) & (cand.window == win) & (cand.config == 'fixed/candle_b10')
                         & (cand.segment == seg) & (cand.dir == 'both')].iloc[0]
                rec[f'{per} all'] = f"{r['d1']:+.3f} ({int(r['n'])})"
                for y in (range(2020, 2025) if per == 'IS' else (2025, 2026)):
                    if f'd1_{y}' in r and pd.notna(r[f'd1_{y}']):
                        rec[str(y)] = f"{r[f'd1_{y}']:+.2f} ({int(r[f'n_{y}'])})"
            rows.append(rec)
    print(md(pd.DataFrame(rows)))

    # 7. level stop vs universe stops on the same trades
    print('\n## T7 level stop vs candle_b10 / pivot / leg on the same trades (06-10)\n')
    s = stops[~stops.trades.str.contains(r'\|')]
    rows = []
    for _, r in s.iterrows():
        rows.append({'period': r['period'], 'conv': r['conv'], 'mode': r['mode'], 'trades': r['trades'], 'stop': r['stop'],
                     'n': int(r['n']), 'risk ATR (med)': round(r['risk_atr_med'], 2), 'risk $ (med)': round(r['risk_usd_med'], 2),
                     'amb_fill': round(r['amb_fill'], 3), 'P>=1': round(r['p1'], 3), 'P>=2': round(r['p2'], 3),
                     'P>=3': round(r['p3'], 3), 'E@1R [CI]': ci(r, 'e1'), 'E@2R [CI]': ci(r, 'e2')})
    t = pd.DataFrame(rows)
    print(md(t[(t['mode'] == 'fixed')]))
    print('\ntrail:\n')
    print(md(t[(t['mode'] == 'trail')]))
    print('\nby interaction type of the nearest level (IS, fixed):\n')
    s2 = stops[stops.trades.str.contains(r'\|') & (stops.period == 'IS') & (stops['mode'] == 'fixed')]
    rows = [{'conv': r['conv'], 'trades': r['trades'].split('| ')[1], 'stop': r['stop'], 'n': int(r['n']),
             'risk ATR (med)': round(r['risk_atr_med'], 2), 'P>=1': round(r['p1'], 3), 'P>=2': round(r['p2'], 3),
             'E@1R [CI]': ci(r, 'e1'), 'E@2R [CI]': ci(r, 'e2')} for _, r in s2.iterrows()]
    print(md(pd.DataFrame(rows)))

    # 8. room to run
    print('\n## T8 room to run (IS 06-10)\n')
    b = room[room.table == 'bucket'].copy()
    order = {k: i for i, k in enumerate(['[0.0, 0.5)', '[0.5, 1.0)', '[1.0, 2.0)', '[2.0, 3.0)', '[3.0, 5.0)', '[5.0, inf)', 'open'])}
    b['o'] = b['bucket'].map(order)
    b = b.sort_values(['conv', 'config', 'o'])
    rows = [{'conv': r['conv'], 'view': r['config'], 'room (R)': r['bucket'], 'n': int(r['n']),
             'P>=0.5': round(r['p0.5'], 3), 'P>=1': round(r['p1'], 3), 'P>=2': round(r['p2'], 3), 'P>=3': round(r['p3'], 3),
             'E@1R [CI]': ci(r, 'e1'), 'med maxR': round(r['med_maxR'], 2)} for _, r in b.iterrows()]
    t = pd.DataFrame(rows)
    print(md(t[t.view.isin(['fixed/candle_b10', 'fixed/pivot'])]))
    print('\nstall / magnet test (real level vs 200 shuffles of the level distance):\n')
    st = room[room.table == 'stall']
    rows = [{'conv': r['conv'], 'view': r['config'], 'n': int(r['n']), 'P(reach) real': round(r['p_reach'], 3),
             'P(reach) null [95%]': f"{r['null_p_reach']:.3f} [{r['null_p_reach_lo']:.3f}, {r['null_p_reach_hi']:.3f}]",
             'P(pass|reach) real': round(r['p_pass_given_reach'], 3),
             'P(pass|reach) null [95%]': f"{r['null_p_pass']:.3f} [{r['null_p_pass_lo']:.3f}, {r['null_p_pass_hi']:.3f}]"}
            for _, r in st.iterrows()]
    print(md(pd.DataFrame(rows)))
    print('\nexits on trades with a level beyond the entry:\n')
    ex = room[room.table.isin(['exit', 'room_filter'])]
    rows = [{'conv': r['conv'], 'view': r['config'], 'rule': r['bucket'], 'n': int(r['n']),
             'E [CI]': f"{r['exp']:+.3f} [{r['exp_lo']:+.2f}, {r['exp_hi']:+.2f}]",
             'E of skipped': '' if pd.isna(r.get('exp_rest')) else f"{r['exp_rest']:+.3f}"} for _, r in ex.iterrows()]
    t = pd.DataFrame(rows)
    print(md(t[t.view == 'fixed/candle_b10']))
    # 9. amb_fill guard
    print('\n## T9 amb_fill guard (06-10): diff vs rest @1R under pess / mid / opt\n')
    amb = pd.read_csv(R / 'levels_amb.csv')
    a = amb[amb['segment'] != 'Q4: any interaction']
    rows = []
    for (per, view, seg), g in a.groupby(['period', 'view', 'segment'], sort=False):
        g = g.set_index('amb_variant')
        if seg == 'all (baseline)':
            rows.append({'period': per, 'view': view, 'segment': 'all trades (E@1R, not diff)',
                         'n': int(g.loc['pess', 'n']), 'amb seg / rest': f"{g.loc['pess', 'amb_all']:.1%}",
                         'pess': f"{g.loc['pess', 'e1']:+.3f}", 'mid': f"{g.loc['mid', 'e1']:+.3f}",
                         'opt': f"{g.loc['opt', 'e1']:+.3f}"})
            continue
        rows.append({'period': per, 'view': view, 'segment': seg, 'n': int(g.loc['pess', 'n']),
                     'amb seg / rest': f"{g.loc['pess', 'amb_seg']:.1%} / {g.loc['pess', 'amb_rest']:.1%}",
                     'pess': ci(g.loc['pess'], 'd1'), 'mid': ci(g.loc['mid'], 'd1'),
                     'opt': f"{g.loc['opt', 'd1']:+.3f}"})
    print(md(pd.DataFrame(rows)))
    q4 = amb[amb['segment'] == 'Q4: any interaction']
    rows = [{'period': r['period'], 'conv': r['conv'], 'stop': r['stop'], 'variant': r['amb_variant'],
             'n': int(r['n']), 'E@1R [CI]': ci(r, 'e1'), 'E@2R [CI]': ci(r, 'e2')} for _, r in q4.iterrows()]
    print('\nQ4 under each treatment (fixed, any-interaction trades):\n')
    print(md(pd.DataFrame(rows)))

    dens = pd.read_csv(R / 'levels_room_density.csv')
    dens['outside'] = (dens.real < dens.null_lo) | (dens.real > dens.null_hi)
    print(f"\nmax-excursion density around the level: {int(dens.outside.sum())} of {len(dens)} "
          f"(conv x view x 0.1-ATR bin) cells outside the shuffled-level 95% band")


if __name__ == '__main__':
    main()
