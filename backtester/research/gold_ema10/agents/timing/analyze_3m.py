"""
Time of day, day of week, year, volatility regime, entry mode and exit timing for the 3m 10-EMA
universe, in-sample only (fills before 2025) per SPEC's protocol.

  python agents/timing/build_features.py     (first; -> features/timing.pkl)
  python agents/timing/analyze_3m.py         -> reports/timing_*.csv
  python agents/timing/oos.py                OOS for the configurations taken forward

Views are (entry mode, stop type) pairs. 'pess' is the engine's conservative intrabar rule; 'mid'
re-reads ambiguous fill bars with the O-H-L-C path heuristic (evalkit.amb_variant) because the
share of such bars differs by time of day.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(HERE)]
import engine as E  # noqa: E402
import evalkit as K  # noqa: E402
from _memutil import mem  # noqa: E402

REPORTS = ROOT / 'reports'
FEATURES = ROOT / 'features' / 'timing.pkl'
VIEWS = {
    'fixed/candle_b10': ('fixed', 'candle_b10'),
    'fixed/pivot': ('fixed', 'pivot'),
    'trail/candle_b10': ('trail', 'candle_b10'),
    'trail/pivot': ('trail', 'pivot'),
    'next/candle_b10': ('next', 'candle_b10'),
    'next/pivot': ('next', 'pivot'),
}
CORE = ('fixed/candle_b10', 'fixed/pivot', 'trail/candle_b10', 'trail/pivot')
FOCUS_SLOTS = ('06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30')
HORIZONS = ('15', '30', '60', '120', '240', '480', 'eod')
REGIMES = ('time_vol_regime', 'time_vol_trend', 'time_range_regime', 'time_asia_regime')

def load(m1: dict) -> dict[str, pd.DataFrame]:
    F = pd.read_pickle(FEATURES)
    V = K.load_view(3, 10, ('candle_b10', 'pivot'), m1=m1)
    out = {}
    for name, (mode, stop) in VIEWS.items():
        d = K.valid(V[stop])
        out[name] = d[d['mode'] == mode].join(F, on='trade_id')
    return out


def segments_of(d: pd.DataFrame) -> dict[str, np.ndarray]:
    """Named fill-time segments used across tables (boolean masks over d)."""
    seg = {'all_day': np.ones(len(d), bool), 'focus_0600_1000': d['time_in_focus'].to_numpy(),
           'rest_of_day': ~d['time_in_focus'].to_numpy()}
    w = d['time_window'].astype(str).to_numpy()
    for name in d['time_window'].cat.categories:
        seg[name] = w == name
    return seg


def long_table(views: dict, by: str, bo: K.Booter, names=CORE, variants=('pess',),
               within: str | None = None, horizon: str = 'eod') -> pd.DataFrame:
    """Stats per (view, variant, [within-segment], group of `by`)."""
    frames = []
    for name in names:
        for v in variants:
            d = K.amb_variant(views[name], v)
            segs = segments_of(d) if within else {'all_day': np.ones(len(d), bool)}
            for sname, m in segs.items():
                if within == 'core' and sname not in ('all_day', 'focus_0600_1000'):
                    continue
                t = K.table(d[m], by, bo, K.IS_MONTHS, horizon)
                t.insert(0, 'within', sname)
                t.insert(0, 'variant', v)
                t.insert(0, 'view', name)
                frames.append(t)
    return pd.concat(frames, ignore_index=True)


def window_table(views: dict, bo: K.Booter) -> tuple[pd.DataFrame, pd.DataFrame]:
    rows, diffs = [], []
    for name in VIEWS:
        for v in (('pess', 'mid') if 'candle' in name else ('pess',)):
            d = K.amb_variant(views[name], v)
            segs = segments_of(d)
            R = K.tp_matrix(d)
            s = d['sess_ny'].to_numpy()
            for sname, m in segs.items():
                rows.append({'view': name, 'variant': v, 'segment': sname,
                             **K.seg_stats(d[m], bo, K.IS_MONTHS)})
            for sname, m in segs.items():
                if sname in ('all_day', 'rest_of_day'):
                    continue
                other = ~m
                dc = bo.diff_ci(R[m], s[m], R[other], s[other])
                for j, tp in enumerate(K.TPS):
                    diffs.append({'view': name, 'variant': v, 'segment': sname, 'vs': 'rest of day',
                                  'tp': tp, 'diff': dc[0, j], 'lo': dc[1, j], 'hi': dc[2, j]})
    return pd.DataFrame(rows), pd.DataFrame(diffs)


def mode_diffs(views: dict, bo: K.Booter) -> pd.DataFrame:
    """trail - fixed and next - fixed per segment (paired by session)."""
    rows = []
    for stop in ('candle_b10', 'pivot'):
        base = views[f'fixed/{stop}']
        bs = segments_of(base)
        for mode in ('trail', 'next'):
            d = views[f'{mode}/{stop}']
            ds = segments_of(d)
            for sname in bs:
                a, b = d[ds[sname]], base[bs[sname]]
                dc = bo.diff_ci(K.tp_matrix(a), a['sess_ny'].to_numpy(), K.tp_matrix(b), b['sess_ny'].to_numpy())
                for j, tp in enumerate(K.TPS):
                    rows.append({'stop': stop, 'mode': mode, 'vs': 'fixed', 'segment': sname, 'tp': tp,
                                 'diff': dc[0, j], 'lo': dc[1, j], 'hi': dc[2, j]})
    return pd.DataFrame(rows)


def exit_stats(g: pd.DataFrame) -> dict:
    """How long the setup takes to pay: t_max / t_xR distributions and how much of the eventual
    (eod) max R is already there after h minutes."""
    r = {'n': len(g)}
    if len(g) == 0:
        return r
    tm = g['t_max'].to_numpy()
    r.update({'tmax_p50': np.median(tm), 'tmax_p75': np.quantile(tm, .75), 'tmax_p90': np.quantile(tm, .9)})
    big = g[g['mfe_eod'].to_numpy() >= 2]
    r['n_maxR>=2'] = len(big)
    if len(big):
        r.update({'tmax_p50|maxR>=2': big['t_max'].median(), 'tmax_p75|maxR>=2': big['t_max'].quantile(.75),
                  'tmax_p90|maxR>=2': big['t_max'].quantile(.9)})
    for x in (1, 2, 3):
        t = g['t_%gR' % x].dropna().to_numpy()
        r[f'n_reach{x}R'] = len(t)
        if len(t):
            r.update({f't{x}R_p50': np.median(t), f't{x}R_p75': np.quantile(t, .75), f't{x}R_p90': np.quantile(t, .9)})
            for h in (15, 30, 60, 120, 240):
                r[f'P(t{x}R<={h}|reach)'] = float(np.mean(t <= h))
    pos = g[g['mfe_eod'].to_numpy() >= 1]
    r['n_maxR>=1'] = len(pos)
    for h in ('30', '60', '120', '240'):
        ratio = (pos['mfe_' + h] / pos['mfe_eod']).to_numpy()
        r[f'capture{h}_mean'] = float(np.mean(ratio)) if len(pos) else np.nan
        r[f'P(tmax<={h}|maxR>=1)'] = float(np.mean(pos['t_max'].to_numpy() <= int(h))) if len(pos) else np.nan
    r['t_stop_p50'] = float(np.nanmedian(g['t_stop'].to_numpy())) if g['t_stop'].notna().any() else np.nan
    r['stopped_by_eod'] = float(np.mean(g['stopped_eod'].to_numpy()))
    r['mins_to_eod_p50'] = float(np.median(g['time_mins_to_eod'].to_numpy()))
    return r


def exit_table(views: dict) -> pd.DataFrame:
    rows = []
    for name in CORE:
        d = views[name]
        segs = segments_of(d)
        slot = d['time_slot30'].astype(str).to_numpy()
        for s in d['time_slot30'].cat.categories:
            segs['slot_' + s] = slot == s
        for sname, m in segs.items():
            rows.append({'view': name, 'segment': sname, **exit_stats(d[m])})
    return pd.DataFrame(rows)


def timestop_table(views: dict, bo: K.Booter) -> pd.DataFrame:
    """Expectancy of a fixed TP when the trade is also closed after h minutes (mark-to-market)."""
    rows = []
    for name in CORE:
        d = views[name]
        segs = segments_of(d)
        s = d['sess_ny'].to_numpy()
        for h in HORIZONS:
            R = K.tp_matrix(d, h)
            for sname, m in segs.items():
                ci = bo.ci(R[m], s[m])
                row = {'view': name, 'segment': sname, 'time_stop_min': h, 'n': int(m.sum())}
                for j, tp in enumerate(K.TPS):
                    row[f'exp_tp{tp:g}'] = float(R[m][:, j].mean())
                    row[f'lo_tp{tp:g}'] = float(ci[0, j])
                    row[f'hi_tp{tp:g}'] = float(ci[1, j])
                rows.append(row)
    return pd.DataFrame(rows)


def decile_table(views: dict, bo: K.Booter) -> pd.DataFrame:
    frames = []
    for name in ('fixed/candle_b10', 'fixed/pivot'):
        d = views[name]
        for c in ('time_vol_ratio', 'time_vol_chg_1h', 'time_range_so_far_ratio', 'time_asia_range_ratio'):
            x = d[c].to_numpy(np.float64)
            ok = np.isfinite(x)
            q = np.quantile(x[ok], np.linspace(0, 1, 11))
            b = np.clip(np.searchsorted(q, x, side='right') - 1, 0, 9)
            lab = np.array(['D%02d [%.3f,%.3f)' % (i + 1, q[i], q[i + 1]) for i in range(10)])
            t = K.table(d[ok], lab[b[ok]], bo, K.IS_MONTHS)
            t.insert(0, 'feature', c)
            t.insert(0, 'view', name)
            frames.append(t)
    return pd.concat(frames, ignore_index=True)


def slot_consistency(slots: pd.DataFrame) -> pd.DataFrame:
    """One row per 30-minute slot: how many views put it above / below zero with a CI clear of 0."""
    s = slots[(slots['segment'] != 'ALL')]
    rows = []
    for slot, g in s.groupby('segment', sort=False):
        rows.append({'slot': slot, 'n_fixed_b10': int(g.loc[(g['view'] == 'fixed/candle_b10') & (g['variant'] == 'pess'), 'n'].sum()),
                     'views': len(g), 'exp_tp1_pos': int((g['exp_tp1'] > 0).sum()),
                     'ci_above_0': int((g['lo_tp1'] > 0).sum()), 'ci_below_0': int((g['hi_tp1'] < 0).sum()),
                     'mean_exp_tp1': float(g['exp_tp1'].mean())})
    return pd.DataFrame(rows)


def regime_diffs(views: dict, bo: K.Booter) -> pd.DataFrame:
    """Paired (by session) differences between the extreme terciles of each volatility feature."""
    pairs = {'time_vol_trend': ('contracting', 'expanding'), 'time_vol_regime': ('low', 'high'),
             'time_range_regime': ('narrow', 'wide'), 'time_asia_regime': ('quiet', 'wide')}
    rows = []
    for name in CORE:
        for v in (('pess', 'mid') if 'candle' in name else ('pess',)):
            d = K.amb_variant(views[name], v)
            R = K.tp_matrix(d)
            s = d['sess_ny'].to_numpy()
            for sname, m in segments_of(d).items():
                if sname not in ('all_day', 'focus_0600_1000', 'rest_of_day'):
                    continue
                for feat, (a, b) in pairs.items():
                    x = d[feat].astype(str).to_numpy()
                    ma, mb = m & (x == a), m & (x == b)
                    dc = bo.diff_ci(R[ma], s[ma], R[mb], s[mb])
                    for j, tp in enumerate(K.TPS):
                        rows.append({'view': name, 'variant': v, 'segment': sname, 'feature': feat,
                                     'a': a, 'b': b, 'n_a': int(ma.sum()), 'n_b': int(mb.sum()), 'tp': tp,
                                     'diff': dc[0, j], 'lo': dc[1, j], 'hi': dc[2, j]})
    return pd.DataFrame(rows)


def vol_trend_robustness(views: dict, bo: K.Booter) -> pd.DataFrame:
    """time_vol_trend terciles split by year and by direction (all day)."""
    frames = []
    for name in CORE:
        d = views[name]
        for split in ('time_year', 'dir'):
            for key, g in d.groupby(split):
                t = K.table(g, 'time_vol_trend', bo, K.IS_MONTHS)
                t.insert(0, 'split', f'{split}={key}')
                t.insert(0, 'view', name)
                frames.append(t)
    return pd.concat(frames, ignore_index=True)


def _chi2_sf(q: float, k: int) -> float:
    """Upper tail of chi-square(k) via the Wilson-Hilferty approximation (no scipy here)."""
    from math import erfc, sqrt
    z = ((q / k) ** (1 / 3) - (1 - 2 / (9 * k))) / sqrt(2 / (9 * k))
    return 0.5 * erfc(z / sqrt(2))


def slot_heterogeneity(slots: pd.DataFrame, views: dict, min_n: int = 100, seed: int = 5) -> pd.DataFrame:
    """Are 30-minute slots really different? Per view:
    - Cochran's Q of slot expectancies (TP 1R) against their bootstrap standard errors; Q/(k-1) ~ 1
      and a large p-value mean the spread between slots is what sampling noise alone produces.
    - Split-half persistence: Spearman correlation of slot expectancies 2020-22 vs 2023-24, with a
      permutation p-value. Real time-of-day effects should repeat across periods."""
    rng = np.random.default_rng(seed)
    rows = []
    for (view, variant), g in slots[slots['segment'] != 'ALL'].groupby(['view', 'variant'], sort=False):
        if variant not in ('pess', 'mid'):
            continue
        g = g[g['n'] >= min_n]
        for tp in (1, 2):
            m = g[f'exp_tp{tp}'].to_numpy()
            se = (g[f'hi_tp{tp}'] - g[f'lo_tp{tp}']).to_numpy() / 3.92
            w = 1 / se ** 2
            mbar = np.sum(w * m) / np.sum(w)
            q = float(np.sum(w * (m - mbar) ** 2))
            k = len(m) - 1
            d = K.amb_variant(views[view], variant)
            half = np.where(d['time_year'].to_numpy() <= 2022, 'A', 'B')
            R = K.tp_matrix(d, tps=(float(tp),))[:, 0]
            t = pd.DataFrame({'slot': d['time_slot30'].astype(str).to_numpy(), 'half': half, 'r': R})
            p = t.groupby(['slot', 'half'])['r'].agg(['mean', 'size']).unstack('half')
            p = p[(p[('size', 'A')] >= min_n / 2) & (p[('size', 'B')] >= min_n / 2)]
            a = p[('mean', 'A')].rank().to_numpy()
            b = p[('mean', 'B')].rank().to_numpy()
            rho = float(np.corrcoef(a, b)[0, 1])
            perm = np.array([np.corrcoef(a, rng.permutation(b))[0, 1] for _ in range(5000)])
            rows.append({'view': view, 'variant': variant, 'tp': tp, 'slots': len(m),
                         'Q': q, 'Q_per_df': q / k, 'p_heterogeneity': _chi2_sf(q, k),
                         'sd_slot_exp': float(np.std(m, ddof=1)), 'mean_se': float(np.mean(se)),
                         'spearman_2020_22_vs_2023_24': rho, 'p_persistence': float(np.mean(perm >= rho))})
    return pd.DataFrame(rows)


def main():
    t0 = time.time()
    m1 = E.load_m1()
    bo = K.Booter(m1['sess_ny'])
    REPORTS.mkdir(exist_ok=True)

    views = {k: v[~v['is_oos']] for k, v in load(m1).items()}
    print(f'loaded views ({time.time() - t0:.0f}s, {mem()})', flush=True)

    def save(df, name):
        df.to_csv(REPORTS / f'timing_{name}.csv', index=False, float_format='%.4f')
        print(f'  timing_{name}.csv {df.shape} ({time.time() - t0:.0f}s)', flush=True)

    slots = pd.concat([long_table(views, 'time_slot30', bo, names=tuple(VIEWS)),
                       long_table(views, 'time_slot30', bo, names=('fixed/candle_b10', 'trail/candle_b10'),
                                  variants=('mid',)),
                       long_table(views, 'time_slot30', bo, names=('fixed/candle_b10', 'fixed/pivot'),
                                  horizon='240').assign(variant='pess@240min')], ignore_index=True)
    save(slots, 'slots')
    save(slot_consistency(slots[slots['variant'] == 'pess']), 'slot_consistency')
    save(slot_heterogeneity(slots, views), 'slot_heterogeneity')
    save(long_table(views, 'time_slot60', bo), 'slots60')
    w, wd = window_table(views, bo)
    save(w, 'windows')
    save(wd, 'window_diffs')
    save(mode_diffs(views, bo), 'mode_diffs')
    save(long_table(views, 'time_dow', bo, within='core'), 'dow')
    save(long_table(views, 'time_year', bo, within='core'), 'year')
    reg = []
    for c in REGIMES:
        t = long_table(views, c, bo, within='all', variants=('pess',))
        t.insert(0, 'feature', c)
        reg.append(t)
        t = long_table(views, c, bo, names=('fixed/candle_b10',), within='all', variants=('mid',))
        t.insert(0, 'feature', c)
        reg.append(t)
    save(pd.concat(reg, ignore_index=True), 'vol_regimes')
    save(regime_diffs(views, bo), 'vol_regime_diffs')
    save(vol_trend_robustness(views, bo), 'vol_trend_robustness')
    save(decile_table(views, bo), 'vol_deciles')
    save(exit_table(views), 'exit')
    save(timestop_table(views, bo), 'timestop')
    print(f'done ({time.time() - t0:.0f}s, {mem()})')


if __name__ == '__main__':
    main()
