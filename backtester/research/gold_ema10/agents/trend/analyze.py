"""
Trend agent analysis — is the 3m 10-EMA setup better in the direction of the 15m / 30m trend, and
after a pullback to the HTF 9 EMA?

  python agents/trend/analyze.py [q1|q2|q3|supp|amb|oos|all]   -> reports/trend_*.csv, tables on stdout

The `amb` step imports agents/timing/evalkit.py (read-only) for its ambiguous-fill re-scoring.

Everything is ranked on in-sample fills (before 2025); OOS is only evaluated for the configurations
named in RECOMMENDED. Gross R (no spread), per SPEC.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))
import engine as E  # noqa: E402
import build_features as BF  # noqa: E402
from tstats import (FOCUS, IS_MONTHS, MIN_N, OOS_MONTHS, TPS, XS, Boot, diff_ci,  # noqa: E402
                    fmt_table, seg_row)

REPORTS = ROOT / 'reports'
DEFS = BF.TREND_DEFS
HTFS = BF.HTFS


def load() -> tuple[pd.DataFrame, pd.DataFrame]:
    tr, oc = E.load_universe(3, 10)
    feats = pd.read_pickle(BF.OUT_PATH)
    assert feats.index.is_unique and len(feats) == len(tr) and feats.index.isin(tr['trade_id']).all()
    return tr.merge(feats, left_on='trade_id', right_index=True, how='left'), oc


def frame(tr, oc, stop='candle_b10', mode='fixed', window='focus', oos=False) -> pd.DataFrame:
    v = E.view(tr, oc, stop, mode)
    v = v[v['is_oos'] == oos]
    in_focus = (v['lon_min'] >= FOCUS[0]) & (v['lon_min'] < FOCUS[1])
    v = v[in_focus] if window == 'focus' else (v[~in_focus] if window == 'rest' else v)
    return v.reset_index(drop=True)


def align_rows(v: pd.DataFrame, months: float, tag: dict, with_boot=True) -> list[dict]:
    """baseline / with / against / neutral for every (HTF, definition) in one frame."""
    boot = Boot(v) if with_boot else None
    base = np.ones(len(v), dtype=bool)
    rows = [{**tag, 'htf': '-', 'def': '-', 'group': 'baseline', **seg_row(v, base, boot, months)}]
    for tf in HTFS:
        for d in DEFS:
            al = v[f'trend_{tf}_{d}_align'].to_numpy()
            for g in ('with', 'against', 'neutral'):
                m = al == g
                r = {**tag, 'htf': tf, 'def': d, 'group': g, **seg_row(v, m, boot, months)}
                if boot is not None and m.sum() >= 30:
                    r.update(diff_ci(boot, m, base))
                    if g == 'with':
                        wa = diff_ci(boot, m, al == 'against')
                        r.update({'wa_' + k: x for k, x in wa.items()})
                rows.append(r)
    return rows


def q1(tr, oc):
    rows = []
    for window in ('focus', 'rest'):
        for mode in ('fixed', 'trail'):
            for stop in ('candle_b10', 'pivot'):
                v = frame(tr, oc, stop, mode, window)
                tag = {'window': window, 'mode': mode, 'stop': stop, 'dir': 'both'}
                rows += align_rows(v, IS_MONTHS, tag)
                if window == 'focus':
                    for dname, dv in (('long', 1), ('short', -1)):
                        vd = v[v['dir'] == dv].reset_index(drop=True)
                        rows += align_rows(vd, IS_MONTHS, {**tag, 'dir': dname})
    out = pd.DataFrame(rows)
    out.to_csv(REPORTS / 'trend_q1_alignment.csv', index=False)

    # by IS year, default view: with minus baseline
    v = frame(tr, oc)
    yrows = []
    for y in sorted(v['year'].unique()):
        vy = v[v['year'] == y].reset_index(drop=True)
        yrows += align_rows(vy, 12.0, {'year': y})
    yo = pd.DataFrame(yrows)
    yo.to_csv(REPORTS / 'trend_q1_by_year.csv', index=False)
    return out, yo


def show_q1(out: pd.DataFrame, yo: pd.DataFrame):
    base = out[(out['window'] == 'focus') & (out['mode'] == 'fixed') & (out['stop'] == 'candle_b10')
               & (out['dir'] == 'both')]
    cols = ['htf', 'def', 'group', 'n', 'per_month', 'hit_1', 'hit_2', 'hit_3', 'exp_1', 'lo_1', 'hi_1',
            'exp_2', 'lo_2', 'hi_2', 'exp_3', 'd_1', 'd_2', 'med_maxR', 'med_tmax']
    print('\n## Q1 default view (fixed, candle_b10, 06-10 London, IS)\n')
    print(fmt_table(base, cols))

    # robustness: with - against at TP 1 and 2 across frames
    w = out[out['group'] == 'with']
    piv = w.pivot_table(index=['htf', 'def'], columns=['window', 'mode', 'stop', 'dir'],
                        values='wa_d_2', aggfunc='first')
    print('\n## with minus against, exp at TP=2R, by frame (IS)\n')
    print(piv.round(3).to_string())
    piv1 = w.pivot_table(index=['htf', 'def'], columns=['window', 'mode', 'stop', 'dir'],
                         values='wa_d_1', aggfunc='first')
    print('\n## with minus against, exp at TP=1R, by frame (IS)\n')
    print(piv1.round(3).to_string())
    yw = yo[yo['group'] == 'with'].pivot_table(index=['htf', 'def'], columns='year', values='wa_d_2')
    print('\n## with minus against, exp at TP=2R, by year (default view)\n')
    print(yw.round(3).to_string())
    yw1 = yo[yo['group'] == 'with'].pivot_table(index=['htf', 'def'], columns='year', values='wa_d_1')
    print('\n## with minus against, exp at TP=1R, by year (default view)\n')
    print(yw1.round(3).to_string())


PB_DEFS = ('stack', 'slope', 'strong', 'ema50', 'structure')


def pb_groups(v: pd.DataFrame, tf: int, d: str) -> dict[str, np.ndarray]:
    """The trader's idea and its pieces for one (HTF, trend definition)."""
    p = f'trend_{tf}'
    al = v[f'{p}_{d}_align'].to_numpy()
    w = al == 'with'
    g = {'with': w}
    for sfx, lab in (('', 'L20'), ('_L10', 'L10'), ('_L40', 'L40')):
        pb = v[f'{p}_pb9{sfx}'].to_numpy()
        g[f'with&pb9_{lab}'] = w & pb
        g[f'with&pb9fresh_{lab}'] = w & v[f'{p}_pb9_fresh{sfx}'].to_numpy()
        if lab == 'L20':
            g['with&~pb9_L20'] = w & ~pb
            depth = v[f'{p}_pb_depth'].astype(str).to_numpy()
            for dep in BF.DEPTHS:
                g[f'with&depth={dep}'] = w & (depth == dep)
            g['against&pb9_L20'] = (al == 'against') & pb
            g['any&pb9_L20'] = pb
    return g


def pb_rows(v: pd.DataFrame, months: float, tag: dict, defs=PB_DEFS) -> list[dict]:
    boot = Boot(v)
    base = np.ones(len(v), dtype=bool)
    rows = [{**tag, 'htf': '-', 'def': '-', 'group': 'baseline', **seg_row(v, base, boot, months)}]
    for tf in HTFS:
        for d in defs:
            g = pb_groups(v, tf, d)
            for name, m in g.items():
                r = {**tag, 'htf': tf, 'def': d, 'group': name, **seg_row(v, m, boot, months)}
                if m.sum() >= 30:
                    r.update(diff_ci(boot, m, base))
                    if name != 'with':
                        r.update({'vw_' + k: x for k, x in diff_ci(boot, m, g['with']).items()})
                rows.append(r)
    return rows


def q2(tr, oc):
    rows = []
    for mode in ('fixed', 'trail'):
        for stop in ('candle_b10', 'pivot'):
            v = frame(tr, oc, stop, mode, 'focus')
            tag = {'window': 'focus', 'mode': mode, 'stop': stop, 'dir': 'both'}
            rows += pb_rows(v, IS_MONTHS, tag)
            for dname, dv in (('long', 1), ('short', -1)):
                vd = v[v['dir'] == dv].reset_index(drop=True)
                rows += pb_rows(vd, IS_MONTHS, {**tag, 'dir': dname})
    v = frame(tr, oc, 'candle_b10', 'fixed', 'rest')
    rows += pb_rows(v, IS_MONTHS, {'window': 'rest', 'mode': 'fixed', 'stop': 'candle_b10', 'dir': 'both'})
    out = pd.DataFrame(rows)
    out.to_csv(REPORTS / 'trend_q2_pullback.csv', index=False)

    v = frame(tr, oc)
    yrows = []
    for y in sorted(v['year'].unique()):
        vy = v[v['year'] == y].reset_index(drop=True)
        yrows += pb_rows(vy, 12.0, {'year': y}, defs=('stack', 'slope', 'strong'))
    yo = pd.DataFrame(yrows)
    yo.to_csv(REPORTS / 'trend_q2_by_year.csv', index=False)
    return out, yo


def show_q2(out: pd.DataFrame, yo: pd.DataFrame):
    base = out[(out['window'] == 'focus') & (out['mode'] == 'fixed') & (out['stop'] == 'candle_b10')
               & (out['dir'] == 'both')]
    cols = ['htf', 'def', 'group', 'n', 'hit_1', 'hit_2', 'hit_3', 'exp_1', 'lo_1', 'hi_1', 'exp_2', 'lo_2',
            'hi_2', 'exp_3', 'd_2', 'dlo_2', 'dhi_2', 'vw_d_2', 'med_maxR']
    print('\n## Q2 default view (fixed, candle_b10, 06-10 London, IS)\n')
    print(fmt_table(base, cols))
    keep = ['with', 'with&pb9_L20', 'with&pb9_L10', 'with&pb9_L40', 'with&pb9fresh_L20', 'with&depth=ema9',
            'with&depth=ema21', 'with&depth=beyond21', 'with&depth=none', 'against&pb9_L20', 'any&pb9_L20']
    s = out[out['group'].isin(keep) & out['def'].isin(['stack', 'slope', 'strong'])]
    for val in ('d_1', 'd_2'):
        piv = s.pivot_table(index=['htf', 'def', 'group'], columns=['window', 'mode', 'stop', 'dir'],
                            values=val, aggfunc='first')
        print(f'\n## {val}: group minus baseline, by frame (IS)\n')
        print(piv.round(3).to_string())
    npiv = s.pivot_table(index=['htf', 'def', 'group'], columns=['window', 'mode', 'stop', 'dir'],
                         values='n', aggfunc='first')
    print('\n## n by frame\n')
    print(npiv.to_string())
    yk = yo[yo['group'].isin(keep)]
    for val in ('d_1', 'd_2'):
        print(f'\n## {val}: group minus baseline by year (default view)\n')
        print(yk.pivot_table(index=['htf', 'def', 'group'], columns='year', values=val).round(3).to_string())


TAIL_XS = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 7.0, 10.0, 15.0, 20.0)
TAIL_CI_XS = (1.0, 3.0, 5.0, 10.0)


def shape_groups(v: pd.DataFrame) -> dict[str, np.ndarray]:
    g = {'baseline': np.ones(len(v), dtype=bool)}
    for tf, d in ((15, 'stack'), (15, 'slope'), (30, 'stack'), (30, 'slope')):
        al = v[f'trend_{tf}_{d}_align'].to_numpy()
        g[f'{tf}m {d} with'] = al == 'with'
        g[f'{tf}m {d} against'] = al == 'against'
    for tf in HTFS:
        w = v[f'trend_{tf}_stack_align'].to_numpy() == 'with'
        g[f'{tf}m stack with & pb9'] = w & v[f'trend_{tf}_pb9'].to_numpy()
    return g


def shape_rows(v: pd.DataFrame, tag: dict) -> list[dict]:
    mfe = v['mfe_eod'].to_numpy()
    ind = np.column_stack([mfe >= x for x in TAIL_CI_XS]).astype(np.float64)
    boot = Boot(v, values=ind)
    g = shape_groups(v)
    rows = []
    for name, m in g.items():
        x = mfe[m]
        r = {**tag, 'group': name, 'n': int(m.sum())}
        for t in TAIL_XS:
            r[f'P>={t:g}'] = float(np.mean(x >= t))
            r[f'lift>={t:g}'] = r[f'P>={t:g}'] * (1 + t)      # 1.0 = the random-walk curve 1/(1+x)
        r['P3|1'] = float(np.mean(x >= 3) / max(np.mean(x >= 1), 1e-9))
        r['P5|2'] = float(np.mean(x >= 5) / max(np.mean(x >= 2), 1e-9))
        r['mean_maxR'] = float(x.mean())
        r['med_maxR'] = float(np.median(x))
        sub = v[m]
        r['med_tmax'] = float(np.median(sub['t_max']))
        run = sub[sub['mfe_eod'] >= 1]
        for q in (25, 50, 75, 90):
            r[f'tmax_q{q}_if1R'] = float(np.percentile(run['t_max'], q)) if len(run) else np.nan
        for k in ('1R', '2R', '3R'):
            tk = sub[f't_{k}'].to_numpy()
            r[f'med_t_{k}'] = float(np.nanmedian(tk)) if np.isfinite(tk).any() else np.nan
        r['stopped_eod'] = float(sub['stopped_eod'].mean())
        r['med_t_stop'] = float(np.nanmedian(sub['t_stop']))
        if name != 'baseline':
            d = boot.means(m) - boot.means(g['baseline'])
            for k, t in enumerate(TAIL_CI_XS):
                r[f'dP>={t:g}'] = float(ind[m, k].mean() - ind[:, k].mean())
                r[f'dP>={t:g}_lo'], r[f'dP>={t:g}_hi'] = (float(z) for z in np.percentile(d[:, k], [2.5, 97.5]))
        rows.append(r)
    return rows


def q3(tr, oc):
    rows = []
    for mode, stop in (('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10')):
        v = frame(tr, oc, stop, mode, 'focus')
        rows += shape_rows(v, {'mode': mode, 'stop': stop})
    out = pd.DataFrame(rows)
    out.to_csv(REPORTS / 'trend_q3_shape.csv', index=False)
    return out


def show_q3(out: pd.DataFrame):
    for (mode, stop), s in out.groupby(['mode', 'stop'], sort=False):
        print(f'\n## Q3 max-R distribution, {mode} / {stop}, 06-10 London, IS (lift = P x (1+x); 1 = random walk)\n')
        print(fmt_table(s, ['group', 'n'] + [f'P>={t:g}' for t in TAIL_XS] + ['P3|1', 'P5|2', 'mean_maxR']))
        print()
        print(fmt_table(s, ['group', 'n'] + [f'lift>={t:g}' for t in TAIL_XS]))
        print()
        print(fmt_table(s, ['group', 'n'] + [c for t in TAIL_CI_XS for c in (f'dP>={t:g}', f'dP>={t:g}_lo', f'dP>={t:g}_hi')]))
        print()
        print(fmt_table(s, ['group', 'n', 'med_tmax', 'tmax_q25_if1R', 'tmax_q50_if1R', 'tmax_q75_if1R',
                            'tmax_q90_if1R', 'med_t_1R', 'med_t_2R', 'med_t_3R', 'stopped_eod', 'med_t_stop'],
                        floatfmt='{:.1f}'))


# Chosen on IS before OOS was looked at. name -> (direction filter or None, mask builder).
# "T" is the trader's own pre-specified idea, tested OOS as a hypothesis, not a recommendation.
RECOMMENDED = {
    'R1 30m slope with-trend': (None, lambda v: v['trend_30_slope_align'].to_numpy() == 'with'),
    'R2 15m slope with-trend': (None, lambda v: v['trend_15_slope_align'].to_numpy() == 'with'),
    'R3 shorts, 30m slope down': (-1, lambda v: v['trend_30_slope_align'].to_numpy() == 'with'),
    'T 15m stack with & pb9 (trader idea)': (None, lambda v: (v['trend_15_stack_align'].to_numpy() == 'with')
                                              & v['trend_15_pb9'].to_numpy()),
}
AGAINST = {
    'R1 30m slope with-trend': lambda v: v['trend_30_slope_align'].to_numpy() == 'against',
    'R2 15m slope with-trend': lambda v: v['trend_15_slope_align'].to_numpy() == 'against',
    'R3 shorts, 30m slope down': lambda v: v['trend_30_slope_align'].to_numpy() == 'against',
    'T 15m stack with & pb9 (trader idea)': lambda v: v['trend_15_stack_align'].to_numpy() == 'against',
}
OOS_FRAMES = (('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10'), ('trail', 'pivot'))


def oos(tr, oc):
    rows = []
    for mode, stop in OOS_FRAMES:
        for is_oos in (False, True):
            months = OOS_MONTHS if is_oos else IS_MONTHS
            v_all = frame(tr, oc, stop, mode, 'focus', oos=is_oos)
            for name, (dfilt, mk) in RECOMMENDED.items():
                v = v_all if dfilt is None else v_all[v_all['dir'] == dfilt].reset_index(drop=True)
                boot = Boot(v)
                base = np.ones(len(v), dtype=bool)
                m, ag = mk(v), AGAINST[name](v)
                tag = {'config': name, 'mode': mode, 'stop': stop, 'sample': 'OOS' if is_oos else 'IS'}
                rows.append({**tag, 'group': 'baseline' + ('' if dfilt is None else ' (shorts)'),
                             **seg_row(v, base, boot, months)})
                r = {**tag, 'group': 'selected', **seg_row(v, m, boot, months), **diff_ci(boot, m, base)}
                r.update({'wa_' + k: x for k, x in diff_ci(boot, m, ag).items()})
                rows.append(r)
                rows.append({**tag, 'group': 'against', **seg_row(v, ag, boot, months)})
    out = pd.DataFrame(rows)
    out.to_csv(REPORTS / 'trend_oos.csv', index=False)
    # OOS by calendar year, default view
    yrows = []
    v_all = frame(tr, oc, 'candle_b10', 'fixed', 'focus', oos=True)
    for y in sorted(v_all['year'].unique()):
        vy_all = v_all[v_all['year'] == y].reset_index(drop=True)
        for name, (dfilt, mk) in RECOMMENDED.items():
            v = vy_all if dfilt is None else vy_all[vy_all['dir'] == dfilt].reset_index(drop=True)
            boot = Boot(v)
            m = mk(v)
            yrows.append({'config': name, 'year': y, 'n_base': len(v), 'base_exp_1': boot.R[:, 0].mean(),
                          'base_exp_2': boot.R[:, 2].mean(), **seg_row(v, m, boot, 12.0),
                          **diff_ci(boot, m, np.ones(len(v), dtype=bool))})
    yo = pd.DataFrame(yrows)
    yo.to_csv(REPORTS / 'trend_oos_by_year.csv', index=False)
    return out, yo


def show_oos(out: pd.DataFrame, yo: pd.DataFrame):
    cols = ['config', 'mode', 'stop', 'sample', 'group', 'n', 'per_month', 'hit_1', 'hit_2', 'hit_3', 'exp_1', 'lo_1',
            'hi_1', 'exp_2', 'lo_2', 'hi_2', 'exp_3', 'd_1', 'dlo_1', 'dhi_1', 'd_2', 'dlo_2', 'dhi_2', 'wa_d_2', 'med_maxR']
    print('\n## IS vs OOS for the pre-registered configurations (06-10 London)\n')
    print(fmt_table(out, cols))
    print('\n## OOS by year (fixed / candle_b10)\n')
    print(fmt_table(yo, ['config', 'year', 'n_base', 'base_exp_1', 'base_exp_2', 'n', 'exp_1', 'exp_2', 'd_1', 'd_2']))


SUPP_FRAMES = (('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10'))


def _wa(boot, w, a):
    """with / against expectancies and their difference at TP 1R and 2R."""
    dd = diff_ci(boot, w, a)
    return {'n_with': int(w.sum()), 'n_against': int(a.sum()),
            'with_exp_1': boot.R[w, 0].mean(), 'with_exp_2': boot.R[w, 2].mean(),
            'against_exp_1': boot.R[a, 0].mean(), 'against_exp_2': boot.R[a, 2].mean(),
            'wa_d_1': dd['d_1'], 'wa_d_2': dd['d_2'], 'wa_dlo_2': dd['dlo_2'], 'wa_dhi_2': dd['dhi_2']}


def supp(tr, oc):
    """IS-only robustness checks behind the report's caveats."""
    # 1) trend strength quintiles (direction-adjusted continuous values)
    rows = []
    for mode, stop in SUPP_FRAMES:
        v = frame(tr, oc, stop, mode)
        boot = Boot(v)
        d = v['dir'].to_numpy()
        for tf in HTFS:
            for var in ('slope_atr', 'stack_gap_atr', 'ema50_dist_atr'):
                x = d * v[f'trend_{tf}_{var}'].to_numpy()
                b = np.digitize(x, np.nanquantile(x, [0.2, 0.4, 0.6, 0.8]))
                for k in range(5):
                    m = b == k
                    rows.append({'mode': mode, 'stop': stop, 'htf': tf, 'var': 'dir*' + var, 'quintile': k + 1,
                                 'x_median': float(np.nanmedian(x[m])), **seg_row(v, m, boot, IS_MONTHS)})
    pd.DataFrame(rows).to_csv(REPORTS / 'trend_supp_strength_quintiles.csv', index=False)

    # 2) slope dead-zone sensitivity
    rows = []
    for mode in ('fixed', 'trail'):
        v = frame(tr, oc, 'candle_b10', mode)
        boot = Boot(v)
        d = v['dir'].to_numpy()
        for tf in HTFS:
            s = d * v[f'trend_{tf}_slope_atr'].to_numpy()
            for dz in (0.0, 0.05, 0.10, 0.15, 0.25, 0.40):
                rows.append({'mode': mode, 'htf': tf, 'deadzone': dz, **_wa(boot, s > dz, s < -dz)})
    pd.DataFrame(rows).to_csv(REPORTS / 'trend_supp_deadzone.csv', index=False)

    # 3) London time windows x direction (fixed / candle_b10)
    rows = []
    v_all = frame(tr, oc, 'candle_b10', 'fixed', 'all')
    for wn, (a, b_) in {'00-06': (0, 360), '06-10': (360, 600), '10-13': (600, 780),
                        '13-17': (780, 1020), '17-24': (1020, 1440)}.items():
        for dn, dv in (('both', 0), ('long', 1), ('short', -1)):
            sel = (v_all['lon_min'] >= a) & (v_all['lon_min'] < b_) & ((v_all['dir'] == dv) | (dv == 0))
            v = v_all[sel].reset_index(drop=True)
            boot = Boot(v)
            for tf in HTFS:
                al = v[f'trend_{tf}_slope_align'].to_numpy()
                rows.append({'window': wn, 'dir': dn, 'htf': tf, 'n': len(v), **_wa(boot, al == 'with', al == 'against')})
    pd.DataFrame(rows).to_csv(REPORTS / 'trend_supp_windows.csv', index=False)

    # 4) by IS year x direction, slope definition
    rows = []
    for mode, stop in SUPP_FRAMES:
        v0 = frame(tr, oc, stop, mode)
        for y in sorted(v0['year'].unique()):
            for dn, dv in (('long', 1), ('short', -1)):
                v = v0[(v0['year'] == y) & (v0['dir'] == dv)].reset_index(drop=True)
                boot = Boot(v)
                for tf in HTFS:
                    al = v[f'trend_{tf}_slope_align'].to_numpy()
                    rows.append({'mode': mode, 'stop': stop, 'year': y, 'dir': dn, 'htf': tf,
                                 **_wa(boot, al == 'with', al == 'against')})
    pd.DataFrame(rows).to_csv(REPORTS / 'trend_supp_dir_year.csv', index=False)

    # 5) HTF ladder 15m / 30m / 60m / 4h (stack and slope, same definitions), not in the feature table
    m1 = E.load_m1()
    b3 = E.make_bars(m1, 3)
    sig, d = tr['sig'].to_numpy(), tr['dir'].to_numpy()
    lad = {'trade_id': tr['trade_id'].to_numpy()}
    for tf in (15, 30, 60, 240):
        H = BF.htf_state(m1, tf)
        J = (np.searchsorted(H['close_ts'], b3['ts'] + BF.CHART_TF * 60, side='right') - 1)[sig]
        for name in ('stack', 'slope'):
            x = H[name][J]
            lad[f'lad{tf}_{name}'] = np.where(x == d, 'with', np.where(x == -d, 'against', 'neutral'))
    del m1, b3
    tr2 = tr.merge(pd.DataFrame(lad), on='trade_id')
    rows = []
    for mode, stop in OOS_FRAMES:
        v = frame(tr2, oc, stop, mode)
        boot = Boot(v)
        for tf in (15, 30, 60, 240):
            for name in ('stack', 'slope'):
                al = v[f'lad{tf}_{name}'].to_numpy()
                rows.append({'mode': mode, 'stop': stop, 'htf': tf, 'def': name, **_wa(boot, al == 'with', al == 'against')})
    pd.DataFrame(rows).to_csv(REPORTS / 'trend_supp_htf_ladder.csv', index=False)

    # 6) how close the pullback came to the HTF EMA9 (continuous), within with-trend trades
    rows = []
    edges = [-np.inf, -1.0, -0.5, -0.2, 0.1, 0.5, np.inf]
    for mode, stop in SUPP_FRAMES:
        v = frame(tr, oc, stop, mode)
        boot = Boot(v)
        for tf in HTFS:
            for dname in ('stack', 'slope'):
                w = v[f'trend_{tf}_{dname}_align'].to_numpy() == 'with'
                b = np.digitize(v[f'trend_{tf}_pb_min9_atr'].to_numpy(), edges[1:-1])
                for k in range(len(edges) - 1):
                    rows.append({'mode': mode, 'stop': stop, 'htf': tf, 'def': dname,
                                 'pb_min9_atr_bin': f'[{edges[k]:g},{edges[k + 1]:g})',
                                 **seg_row(v, w & (b == k), boot, IS_MONTHS)})
    pd.DataFrame(rows).to_csv(REPORTS / 'trend_supp_pb_distance.csv', index=False)
    print('supplementary CSVs written: trend_supp_*.csv')


def amb(tr, oc):
    """Is any trend effect on candle stops an artefact of the ambiguous-fill rule (a 1m fill bar that
    also touches the stop = -1R, max R 0)? (a) amb_fill share per segment vs the baseline, (b) the
    key differences re-scored under the timing agent's amb_variant: pess (engine rule), mid (O-H-L-C
    path heuristic), opt (ambiguous fills removed). evalkit is imported read-only."""
    sys.path.insert(0, str(ROOT / 'agents' / 'timing'))
    import evalkit as EK  # noqa: E402
    m1 = E.load_m1()
    rate_rows, var_rows = [], []

    def masks(v, oos):
        g = {'baseline': np.ones(len(v), dtype=bool)}
        if not oos:
            for tf in HTFS:
                for d in DEFS:
                    al = v[f'trend_{tf}_{d}_align'].to_numpy()
                    g[f'{tf}m {d} with'], g[f'{tf}m {d} against'] = al == 'with', al == 'against'
                    if d in ('stack', 'slope'):
                        g[f'{tf}m {d} with&pb9'] = (al == 'with') & v[f'trend_{tf}_pb9'].to_numpy()
                        depth = v[f'trend_{tf}_pb_depth'].astype(str).to_numpy()
                        for dep in BF.DEPTHS:
                            g[f'{tf}m {d} with&depth={dep}'] = (al == 'with') & (depth == dep)
        else:
            for name, (dfilt, mk) in RECOMMENDED.items():
                keep = np.ones(len(v), dtype=bool) if dfilt is None else v['dir'].to_numpy() == dfilt
                g[f'{name} | selected'] = keep & mk(v)
                g[f'{name} | against'] = keep & AGAINST[name](v)
                if dfilt is not None:
                    g[f'{name} | baseline'] = keep
        return g

    for mode, stop in (('fixed', 'candle_b10'), ('trail', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'pivot'),
                       ('fixed', 'candle')):
        for is_oos in (False, True):
            v0 = EK.add_fill_bar(frame(tr, oc, stop, mode, 'focus', oos=is_oos), m1)
            tag = {'mode': mode, 'stop': stop, 'sample': 'OOS' if is_oos else 'IS'}
            g0 = masks(v0, is_oos)
            amb0 = v0['amb_fill'].to_numpy() == 1
            for name, m in g0.items():
                rate_rows.append({**tag, 'segment': name, 'n': int(m.sum()), 'amb_rate': float(amb0[m].mean())
                                  if m.any() else np.nan})
            if not stop.startswith('candle'):
                continue
            # pairs to re-score: (label, a, b) -> mean(a) - mean(b)
            if not is_oos:
                pairs = []
                for tf in HTFS:
                    for d in DEFS:
                        pairs.append((f'{tf}m {d}: with - against', f'{tf}m {d} with', f'{tf}m {d} against'))
                        pairs.append((f'{tf}m {d}: with - baseline', f'{tf}m {d} with', 'baseline'))
                    for d in ('stack', 'slope'):
                        pairs.append((f'{tf}m {d}: with&pb9 - with', f'{tf}m {d} with&pb9', f'{tf}m {d} with'))
            else:
                pairs = []
                for name, (dfilt, _) in RECOMMENDED.items():
                    base = 'baseline' if dfilt is None else f'{name} | baseline'
                    pairs.append((f'{name}: selected - baseline', f'{name} | selected', base))
                    pairs.append((f'{name}: selected - against', f'{name} | selected', f'{name} | against'))
            for variant in EK.AMB_VARIANTS:
                v = EK.amb_variant(v0, variant).reset_index(drop=True)
                boot = Boot(v)
                g = masks(v, is_oos)
                for label, a, b in pairs:
                    dd = diff_ci(boot, g[a], g[b])
                    var_rows.append({**tag, 'variant': variant, 'comparison': label, 'n_a': int(g[a].sum()),
                                     'n_b': int(g[b].sum()), **dd})
    del m1
    rates = pd.DataFrame(rate_rows)
    rates.to_csv(REPORTS / 'trend_amb_rates.csv', index=False)
    var = pd.DataFrame(var_rows)
    var.to_csv(REPORTS / 'trend_amb_variants.csv', index=False)
    return rates, var


def show_amb(rates: pd.DataFrame, var: pd.DataFrame):
    keys = ['baseline', '15m stack with', '15m stack against', '15m slope with', '15m slope against',
            '30m slope with', '30m slope against', '15m stack with&pb9', '30m slope with&pb9']
    r = rates[rates['segment'].isin(keys) & (rates['sample'] == 'IS')]
    print('\n## amb_fill share by segment (IS, 06-10)\n')
    print(r.pivot_table(index='segment', columns=['mode', 'stop'], values='amb_rate', sort=False).round(4).to_string())
    ro = rates[rates['sample'] == 'OOS']
    print('\n## amb_fill share, OOS pre-registered segments\n')
    print(ro.pivot_table(index='segment', columns=['mode', 'stop'], values='amb_rate', sort=False).round(4).to_string())
    for smp in ('IS', 'OOS'):
        s = var[var['sample'] == smp]
        for val in ('d_1', 'd_2'):
            print(f'\n## {smp}: {val} under amb variants (candle stops)\n')
            print(s.pivot_table(index='comparison', columns=['mode', 'stop', 'variant'], values=val,
                                sort=False).round(3).to_string())


def main(which: str = 'all'):
    tr, oc = load()
    if which in ('q1', 'all'):
        out, yo = q1(tr, oc)
        show_q1(out, yo)
    if which in ('q2', 'all'):
        out, yo = q2(tr, oc)
        show_q2(out, yo)
    if which in ('q3', 'all'):
        show_q3(q3(tr, oc))
    if which in ('supp', 'all'):
        supp(tr, oc)
    if which in ('amb', 'all'):
        show_amb(*amb(tr, oc))
    if which in ('oos', 'all'):
        out, yo = oos(tr, oc)
        show_oos(out, yo)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'all')
