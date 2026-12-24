"""
Writes reports/timing.md from the CSVs produced by analyze_3m.py, cross_tf.py and oos.py.

  python agents/timing/report.py
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(HERE)]
REPORTS = ROOT / 'reports'
FEATURES = ROOT / 'features' / 'timing.pkl'

FOCUS_SLOTS = ('06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30')
WINDOWS = ('asia_2200_0600', 'ldn_0600_1000', 'ldn_1000_1300', 'ny_1300_1700', 'ny_1700_2200', 'all_day')
WIN_LABEL = {'asia_2200_0600': 'Asia 22:00–06:00', 'ldn_0600_1000': '**06:00–10:00**',
             'ldn_1000_1300': '10:00–13:00', 'ny_1300_1700': '13:00–17:00 (NY overlap)',
             'ny_1700_2200': '17:00–22:00', 'all_day': 'All day', 'focus_0600_1000': '**06:00–10:00**',
             'rest_of_day': 'Rest of day'}


def read(name: str) -> pd.DataFrame:
    return pd.read_csv(REPORTS / f'timing_{name}.csv')


def row(df: pd.DataFrame, **kw) -> pd.Series:
    m = np.ones(len(df), bool)
    for k, v in kw.items():
        m &= (df[k] == v).to_numpy()
    sel = df[m]
    if len(sel) != 1:
        raise KeyError(f'{kw}: {len(sel)} rows')
    return sel.iloc[0]


def f3(x) -> str:
    return '–' if pd.isna(x) else f'{x:+.3f}'.replace('-', '−')


def ci(r, tp='1') -> str:
    return f"{f3(r['exp_tp' + tp])} [{f3(r['lo_tp' + tp])}, {f3(r['hi_tp' + tp])}]"


def dci(r) -> str:
    return f"{f3(r['diff'])} [{f3(r['lo'])}, {f3(r['hi'])}]"


def pct(x, d=1) -> str:
    return '–' if pd.isna(x) else f'{100 * x:.{d}f}%'


def num(x, d=0) -> str:
    return '–' if pd.isna(x) else f'{x:,.{d}f}'


def md(rows: list[list], header: list[str]) -> str:
    out = ['| ' + ' | '.join(header) + ' |', '|' + '|'.join('---' for _ in header) + '|']
    out += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
    return '\n'.join(out)


def main():
    W, WD = read('windows'), read('window_diffs')
    S, H = read('slots'), read('slot_heterogeneity')
    DOW, YR = read('dow'), read('year')
    VR, VRD = read('vol_regimes'), read('vol_regime_diffs')
    X, TS, MD = read('exit'), read('timestop'), read('mode_diffs')
    TF, TFD = read('tf_segments'), read('tf_diffs')
    O, OD = read('oos'), read('oos_diffs')
    cuts = pd.read_pickle(FEATURES).attrs.get('tercile_cuts', {})

    b10, piv = 'fixed/candle_b10', 'fixed/pivot'
    foc = row(W, view=b10, variant='pess', segment='focus_0600_1000')
    foc_p = row(W, view=piv, variant='pess', segment='focus_0600_1000')
    d_foc = row(WD, view=b10, variant='pess', segment='focus_0600_1000', tp=1.0)
    o_foc = row(O, chart='3m10', mode='fixed', stop='candle_b10', variant='pess',
                config='trader hypothesis: fills 06:00-10:00', exit='TP or eod', period='OOS 2025-26')
    o_foc_p = row(O, chart='3m10', mode='fixed', stop='pivot', variant='pess',
                  config='trader hypothesis: fills 06:00-10:00', exit='TP or eod', period='OOS 2025-26')
    od_foc = row(OD, chart='3m10', mode='fixed', stop='candle_b10', variant='pess',
                 config='trader hypothesis: fills 06:00-10:00', period='OOS 2025-26', tp=1.0)
    h1 = H[(H['tp'] == 1) & (H['variant'] == 'pess')]
    vt_is = row(VRD, view=b10, variant='pess', segment='all_day', feature='time_vol_trend', tp=1.0)
    vt_oos = row(OD, chart='3m10', mode='fixed', stop='candle_b10', variant='pess', period='OOS 2025-26', tp=1.0,
                 config='recommended: 3m ATR contracting over the last hour (all day)')
    tf = lambda chart, stop, var, seg, mode='fixed': row(TF, chart=chart, mode=mode, stop=stop, variant=var, segment=seg)
    tfd = lambda chart, stop, var, seg, mode='fixed': row(TFD, chart=chart, mode=mode, stop=stop, variant=var, segment=seg, tp=1.0)
    o1 = lambda cfg, per, mode='fixed': row(O, chart='1m10', mode=mode, stop='pivot', variant='pess', config=cfg,
                                            exit='TP or eod', period=per)
    o1d = row(OD, chart='1m10', mode='fixed', stop='pivot', variant='pess', config='1m chart: all fills',
              period='OOS 2025-26', tp=1.0)
    xb = row(X, view=b10, segment='all_day')
    xs = X[(X['view'] == b10) & X['segment'].str.startswith('slot_') & (X['n'] >= 100)]
    xs_min1 = xs['P(t1R<=30|reach)'].min()
    xp = row(X, view=piv, segment='all_day')
    ts_is60 = row(O, chart='3m10', mode='fixed', stop='candle_b10', variant='pess', config='baseline: all fills',
                  exit='TP or 60-min time stop', period='IS 2020-24')
    ts_oos60 = row(O, chart='3m10', mode='fixed', stop='candle_b10', variant='pess', config='baseline: all fills',
                   exit='TP or 60-min time stop', period='OOS 2025-26')
    base_is = row(O, chart='3m10', mode='fixed', stop='candle_b10', variant='pess', config='baseline: all fills',
                  exit='TP or eod', period='IS 2020-24')
    base_oos = row(O, chart='3m10', mode='fixed', stop='candle_b10', variant='pess', config='baseline: all fills',
                   exit='TP or eod', period='OOS 2025-26')
    md_foc = row(MD, stop='candle_b10', mode='trail', segment='focus_0600_1000', tp=1.0)
    md_focp = row(MD, stop='pivot', mode='trail', segment='focus_0600_1000', tp=1.0)
    amb_slots = S[(S['view'] == b10) & (S['variant'] == 'pess') & (S['segment'] != 'ALL') & (S['n'] >= 100)]['amb_fill']
    all_b10 = row(W, view=b10, variant='pess', segment='all_day')
    all_b10m = row(W, view=b10, variant='mid', segment='all_day')
    all_tr = row(W, view='trail/candle_b10', variant='pess', segment='all_day')
    all_trm = row(W, view='trail/candle_b10', variant='mid', segment='all_day')

    L = []
    L.append('# Timing: time of day, volatility regime, chart timeframe (agent `timing`)\n')
    L.append('Gross R throughout (no spread). IS = fills 2020-01-02 → 2024-12-31, OOS = 2025-01-01 → 2026-09-21 '
             '(OOS shown only for what was taken forward, plus the trader\'s own pre-stated 06:00–10:00 hypothesis). '
             'Default view: `fixed` entry, `candle_b10` stop, TP at eod; checked on `pivot` and `trail`. '
             '95% CIs: bootstrap by NY session (2,000 Poisson-weighted resamples; differences are paired on the same '
             'resampled days). Random-walk benchmark P(max R ≥ x) = 1/(1+x) → 66.7 / 50 / 40 / 33.3 / 25 / 20 / 16.7% '
             'at 0.5 / 1 / 1.5 / 2 / 3 / 4 / 5R, expectancy 0. Fill time = London clock of the 1m fill bar.\n')

    L.append('## The answer\n')
    L.append(
        f"1. **06:00–10:00 London is not where this setup works better: there it behaves like a random walk, as it "
        f"does all day.** IS: n = {num(foc['n'])} fixed fills ({num(foc['per_month'])}/month), P(≥1R) "
        f"{pct(foc['P>=1R'])}, P(≥2R) {pct(foc['P>=2R'])}, P(≥3R) {pct(foc['P>=3R'])}; expectancy at TP 1R "
        f"{ci(foc)} vs the rest of the day {dci(d_foc)}. OOS (a genuine test, since the window was stated before "
        f"we looked): n = {num(o_foc['n'])}, {ci(o_foc)}; vs the rest of the day {dci(od_foc)}. Same with the pivot "
        f"stop (IS {f3(foc_p['exp_tp1'])}, OOS {f3(o_foc_p['exp_tp1'])}) and with trail/next entries.")
    L.append(
        f"2. **No 30-minute slot, window, weekday or year stands out beyond noise.** The spread between slot "
        f"expectancies is what sampling noise alone produces (Cochran's Q/df {h1['Q_per_df'].min():.2f}–"
        f"{h1['Q_per_df'].max():.2f}, p {h1['p_heterogeneity'].min():.2f}–{h1['p_heterogeneity'].max():.2f} at TP 1R "
        f"across the six mode/stop views), and the slot ranking of 2020–22 does not repeat in 2023–24 (Spearman "
        f"{f3(h1['spearman_2020_22_vs_2023_24'].min())} to {f3(h1['spearman_2020_22_vs_2023_24'].max())}, all "
        f"p ≥ {h1['p_persistence'].min():.2f}). The slots that look good or bad in the tables (e.g. 07:00/08:00 up, "
        f"06:30 down) are the expected handful out of 46.")
    L.append(
        f"3. **The setup does not need expanding volatility.** Neither the 3m ATR relative to its usual level for "
        f"that time of day, nor the session's range so far, nor the Asia range shows a monotonic effect. The one "
        f"consistent IS pattern pointed the other way (ATR *contracting* over the last hour beat *expanding* by "
        f"{dci(vt_is)}, same sign on all four views). I took it forward and **it failed OOS: {dci(vt_oos)}**. "
        f"Don't filter on volatility.")
    L.append(
        f"4. **Chart timeframe barely matters where it can be measured.** 3m with a 9 EMA ≈ 3m with a 10 EMA "
        f"(nearly the same trades; all-day difference {f3(tfd('3m9', 'candle_b10', 'pess', 'all_day')['diff'])}R, "
        f"06:00–10:00 {dci(tfd('3m9', 'candle_b10', 'pess', 'focus_0600_1000'))}, i.e. about a hundredth of an R). "
        f"5m ≈ 3m (06:00–10:00: {dci(tfd('5m10', 'candle_b10', 'pess', 'focus_0600_1000'))}). The **1m chart with "
        f"the candle stop cannot be judged from 1m data**: {pct(tf('1m10', 'candle_b10', 'pess', 'focus_0600_1000')['amb_fill'], 0)} "
        f"of its fills are ambiguous inside one 1m bar, so its 06:00–10:00 expectancy lies anywhere from "
        f"{f3(tf('1m10', 'candle_b10', 'pess', 'focus_0600_1000')['exp_tp1'])}R (engine rule) to "
        f"{f3(tf('1m10', 'candle_b10', 'opt', 'focus_0600_1000')['exp_tp1'])}R (ambiguous fills dropped), path "
        f"heuristic {f3(tf('1m10', 'candle_b10', 'mid', 'focus_0600_1000')['exp_tp1'])}R. Its median stop is "
        f"${tf('1m10', 'candle_b10', 'pess', 'focus_0600_1000')['med_risk_usd']:.2f}, about one spread. With the "
        f"pivot stop the 1m chart was the only variant positive both IS and OOS (06:00–10:00: "
        f"{f3(o1('1m chart: fills 06:00-10:00', 'IS 2020-24')['exp_tp1'])}R IS, "
        f"{ci(o1('1m chart: fills 06:00-10:00', 'OOS 2025-26'))} OOS; all day "
        f"{f3(o1('1m chart: all fills', 'IS 2020-24')['exp_tp1'])} / "
        f"{f3(o1('1m chart: all fills', 'OOS 2025-26')['exp_tp1'])}R, longs and shorts alike), but its edge over "
        f"the 3m chart is not significant OOS ({dci(o1d)}), and it is thin in gross R.")
    L.append(
        f"5. **Entry mode doesn't interact with time.** fixed ≈ next ≈ trail in every window; in 06:00–10:00 "
        f"trail − fixed = {dci(md_foc)} (candle_b10) and {dci(md_focp)} (pivot). Trail simply gives ~1.8× the "
        f"fills.")
    L.append(
        f"6. **Exit timing, the useful part: this setup pays quickly or not at all.** With the candle_b10 stop, "
        f"trades that reach 1R get there in a median {num(xb['t1R_p50'])} min (90% within {num(xb['t1R_p90'])}), "
        f"2R in {num(xb['t2R_p50'])} min (90% within {num(xb['t2R_p90'])}), 3R in {num(xb['t3R_p50'])} min (90% "
        f"within {num(xb['t3R_p90'])}). {pct(xb['P(t1R<=30|reach)'], 0)} of eventual 1R hits happen within 30 min, "
        f"{pct(xb['P(t2R<=60|reach)'], 0)} of 2R hits within 60 min and {pct(xb['P(t3R<=120|reach)'], 0)} of 3R "
        f"hits within 120 min. That holds in every window, and in every single 30-min slot at least "
        f"{pct(xs_min1, 0)} of 1R hits come within 30 min (the slowest slot is the 23:00 session open). "
        f"The pivot stop is ~5× slower (median {num(xp['t1R_p50'])} / "
        f"{num(xp['t2R_p50'])} / {num(xp['t3R_p50'])} min to 1 / 2 / 3R; {pct(xp['P(t1R<=120|reach)'], 0)} of 1R "
        f"and {pct(xp['P(t2R<=120|reach)'], 0)} of 2R hits within 120 min). A time stop at 60 min (candle_b10) or "
        f"240 min (pivot) leaves the expectancy unchanged (all-day TP 2R, candle_b10: IS "
        f"{f3(ts_is60['exp_tp2'])} vs {f3(base_is['exp_tp2'])} holding to eod; OOS {f3(ts_oos60['exp_tp2'])} vs "
        f"{f3(base_oos['exp_tp2'])}). So with the candle stop, a trade that has not reached its target after an "
        f"hour can be closed at no cost in expectancy.")
    L.append('')
    L.append(
        f"**Engine caveat that is bigger than any timing effect.** Under the conservative intrabar rule, a fill bar "
        f"that also reaches the stop counts as −1R with max R 0. That costs the candle-type stops a lot. All-day, "
        f"fixed/candle_b10 is {f3(all_b10['exp_tp1'])} under the rule and {f3(all_b10m['exp_tp1'])} under the path "
        f"heuristic; trail/candle_b10 is {f3(all_tr['exp_tp1'])} vs {f3(all_trm['exp_tp1'])}. On the 1m chart the "
        f"gap is 0.14–0.24R. The share of ambiguous fills also varies by slot ({pct(amb_slots.min())}–"
        f"{pct(amb_slots.max())} of candle_b10 fills). Every conclusion above holds under all three treatments "
        f"(engine / O-H-L-C path heuristic / ambiguous dropped; see `evalkit.amb_variant`). Pivot stops are almost "
        f"unaffected (≤0.2% ambiguous).\n")

    # ---------------- evidence ----------------
    L.append('## Evidence\n')
    L.append('### 1. Headline: all fills vs 06:00–10:00, IS and OOS\n')
    rows = []
    rw = ['66.7%', '50.0%', '40.0%', '33.3%', '25.0%', '20.0%', '16.7%']
    rows.append(['random walk', '', '', '', ''] + rw + ['0', '0', '', ''])
    for stop in ('candle_b10', 'pivot'):
        for cfg, lab in (('baseline: all fills', 'all fills'), ('trader hypothesis: fills 06:00-10:00', '06:00–10:00')):
            for per in ('IS 2020-24', 'OOS 2025-26'):
                r = row(O, chart='3m10', mode='fixed', stop=stop, variant='pess', config=cfg, exit='TP or eod', period=per)
                rows.append([f'fixed/{stop}', lab, per, num(r['n']), num(r['per_month'])]
                            + [pct(r[f'P>={x}R']) for x in ('0.5', '1', '1.5', '2', '3', '4', '5')]
                            + [ci(r, '1'), ci(r, '2'), f"{r['med_maxR']:.2f}", num(r['med_tmax'])])
    L.append(md(rows, ['view', 'fills', 'period', 'n', '/month', '≥0.5R', '≥1R', '≥1.5R', '≥2R', '≥3R', '≥4R', '≥5R',
                       'exp TP1 [CI]', 'exp TP2 [CI]', 'med max R', 'med t_max (min)']))
    L.append('')

    L.append('### 2. Named fill windows (IS)\n')
    rows = []
    for w in WINDOWS:
        r = row(W, view=b10, variant='pess', segment=w)
        rm = row(W, view=b10, variant='mid', segment=w)
        cells = [WIN_LABEL[w], num(r['n']), num(r['per_month']), pct(r['P>=1R']), pct(r['P>=2R']), pct(r['P>=3R']),
                 ci(r), ci(rm)]
        for v in ('fixed/pivot', 'trail/candle_b10', 'trail/pivot'):
            cells.append(ci(row(W, view=v, variant='pess', segment=w)))
        cells.append(pct(r['amb_fill']))
        rows.append(cells)
    L.append(md(rows, ['window (fill time)', 'n fixed', '/month', '≥1R', '≥2R', '≥3R', 'fixed/b10 TP1',
                       'fixed/b10 TP1 (path heuristic)', 'fixed/pivot TP1', 'trail/b10 TP1', 'trail/pivot TP1',
                       'ambiguous']))
    L.append('\nWindow minus the rest of the day, TP 1R (paired):\n')
    rows = []
    for w in WINDOWS[:-1]:
        rows.append([WIN_LABEL[w]] + [dci(row(WD, view=v, variant='pess', segment=w, tp=1.0))
                                      for v in ('fixed/candle_b10', 'fixed/pivot', 'trail/candle_b10', 'trail/pivot')])
    L.append(md(rows, ['window', 'fixed/b10', 'fixed/pivot', 'trail/b10', 'trail/pivot']))
    L.append('\nLate-day hit rates with the pivot stop are lower (e.g. P(≥2R) 16% at 17:00–22:00) only because '
             'the session ends before wide-stop trades resolve (median time left to eod: 146 min); the expectancy, '
             'which does not need a long horizon to be fair, is unchanged.\n')

    L.append('### 3. 30-minute slots in 06:00–10:00 (IS), expectancy at TP 1R\n')
    rows = []
    for s in FOCUS_SLOTS:
        r = row(S, view=b10, variant='pess', segment=s)
        cells = [s, num(r['n']), pct(r['P>=1R']), pct(r['P>=2R']), ci(r),
                 f3(row(S, view=b10, variant='mid', segment=s)['exp_tp1'])]
        for v in ('fixed/pivot', 'trail/candle_b10', 'trail/pivot', 'next/candle_b10'):
            cells.append(f3(row(S, view=v, variant='pess', segment=s)['exp_tp1']))
        cells.append(pct(r['amb_fill']))
        rows.append(cells)
    L.append(md(rows, ['slot', 'n fixed', '≥1R', '≥2R', 'fixed/b10 [CI]', 'fixed/b10 heuristic', 'fixed/pivot',
                       'trail/b10', 'trail/pivot', 'next/b10', 'ambiguous']))
    L.append('\nAre slots different at all? (all 46 slots with n ≥ 100; TP 1R and 2R)\n')
    rows = []
    for _, r in H.iterrows():
        rows.append([r['view'], r['variant'], int(r['tp']), f"{r['Q_per_df']:.2f}", f"{r['p_heterogeneity']:.2f}",
                     f"{r['sd_slot_exp']:.3f}", f"{r['mean_se']:.3f}", f3(r['spearman_2020_22_vs_2023_24']),
                     f"{r['p_persistence']:.2f}"])
    L.append(md(rows, ['view', 'intrabar', 'TP', "Cochran's Q/df", 'p (slots differ)', 'SD of slot exp',
                       'mean slot SE', 'Spearman 2020–22 vs 2023–24', 'p (ranking persists)']))
    L.append('\nQ/df ≈ 1 and SD of slot expectancies ≈ their standard error mean the differences between slots are '
             'sampling noise; a ranking that doesn\'t persist across periods says the same.\n')

    L.append('### 4. Every 30-minute slot, whole day (IS)\n')
    rows = []
    slots_all = S[(S['view'] == b10) & (S['variant'] == 'pess') & (S['segment'] != 'ALL')]['segment'].tolist()
    for s in slots_all:
        r = row(S, view=b10, variant='pess', segment=s)
        rp = row(S, view=piv, variant='pess', segment=s)
        rt = row(S, view='trail/pivot', variant='pess', segment=s)
        rows.append([s, num(r['n']), pct(r['P>=1R']), pct(r['P>=2R']), ci(r), f3(rp['exp_tp1']), f3(rt['exp_tp1']),
                     pct(r['amb_fill']), f"{r['med_risk_usd']:.2f}"])
    L.append(md(rows, ['slot', 'n fixed', '≥1R', '≥2R', 'fixed/b10 TP1 [CI]', 'fixed/pivot TP1', 'trail/pivot TP1',
                       'ambiguous', 'median stop $']))
    L.append('\n22:00–23:00 only trades in the US/UK DST-mismatch weeks (session open), hence n ≈ 30.\n')

    L.append('### 5. Day of week and year (IS; OOS years only for the baseline and the 06:00–10:00 test)\n')
    rows = []
    for d in ('Mon', 'Tue', 'Wed', 'Thu', 'Fri'):
        a = row(DOW, view=b10, within='all_day', segment=d)
        f = row(DOW, view=b10, within='focus_0600_1000', segment=d)
        rows.append([d, num(a['n']), ci(a), f3(row(DOW, view=piv, within='all_day', segment=d)['exp_tp1']),
                     num(f['n']), ci(f), f3(row(DOW, view=piv, within='focus_0600_1000', segment=d)['exp_tp1'])])
    L.append(md(rows, ['day (NY session)', 'n all day', 'fixed/b10 all day', 'fixed/pivot all day', 'n 06–10',
                       'fixed/b10 06–10', 'fixed/pivot 06–10']))
    tue = {v: row(DOW, view=v, within='all_day', segment='Tue') for v in ('trail/candle_b10', 'trail/pivot')}
    L.append(f"\nTuesday is the only weekday with a CI clear of zero, and only in fixed mode (same trades under both "
             f"stops). In trail mode it is {ci(tue['trail/candle_b10'])} (b10) and {ci(tue['trail/pivot'])} (pivot). "
             f"With 5 days × 4 views tested and no market reason for Tuesday, I treat it as chance and did not take "
             f"it forward.\n")
    rows = []
    for y in (2020, 2021, 2022, 2023, 2024):
        a = row(YR, view=b10, within='all_day', segment=str(y))
        f = row(YR, view=b10, within='focus_0600_1000', segment=str(y))
        rows.append([y, num(a['n']), f"{a['med_risk_usd']:.2f}", ci(a), ci(f),
                     f3(row(YR, view=piv, within='all_day', segment=str(y))['exp_tp1']),
                     f3(row(YR, view=piv, within='focus_0600_1000', segment=str(y))['exp_tp1'])])
    for y in (2025, 2026):
        a = row(O, chart='3m10', mode='fixed', stop='candle_b10', variant='pess', config='baseline: all fills',
                exit='TP or eod', period=f'OOS {y}')
        f = row(O, chart='3m10', mode='fixed', stop='candle_b10', variant='pess',
                config='trader hypothesis: fills 06:00-10:00', exit='TP or eod', period=f'OOS {y}')
        ap = row(O, chart='3m10', mode='fixed', stop='pivot', variant='pess', config='baseline: all fills',
                 exit='TP or eod', period=f'OOS {y}')
        fp = row(O, chart='3m10', mode='fixed', stop='pivot', variant='pess',
                 config='trader hypothesis: fills 06:00-10:00', exit='TP or eod', period=f'OOS {y}')
        rows.append([f'{y} (OOS)', num(a['n']), f"{a['med_risk_usd']:.2f}", ci(a), ci(f), f3(ap['exp_tp1']),
                     f3(fp['exp_tp1'])])
    L.append(md(rows, ['year', 'n fixed', 'median stop $ (b10)', 'fixed/b10 all day', 'fixed/b10 06–10',
                       'fixed/pivot all day', 'fixed/pivot 06–10']))
    L.append('\nNo regime shift: the stop grew from ~$0.8 to ~$3.6 as gold rose, but in R the setup stays on the '
             'random-walk line every year (2021 was the weakest IS year).\n')

    L.append('### 6. Volatility regime (IS), expectancy at TP 1R\n')
    rows = []
    names = {'time_vol_regime': '3m ATR vs same time of day (20 sessions)',
             'time_vol_trend': '3m ATR now vs 1 hour ago', 'time_range_regime': 'session range so far vs usual',
             'time_asia_regime': 'Asia range vs usual (from 06:00)'}
    for feat, lab in names.items():
        c = cuts.get(feat, [np.nan, np.nan])
        for seg in VR[(VR['feature'] == feat) & (VR['view'] == b10) & (VR['variant'] == 'pess')
                      & (VR['within'] == 'all_day') & (VR['segment'] != 'ALL')]['segment'].unique():
            a = row(VR, feature=feat, view=b10, variant='pess', within='all_day', segment=seg)
            f = row(VR, feature=feat, view=b10, variant='pess', within='focus_0600_1000', segment=seg)
            cells = [lab, f'{seg} (cuts {c[0]:.2f} / {c[1]:.2f})', num(a['n']), ci(a)]
            for v in ('fixed/pivot', 'trail/candle_b10', 'trail/pivot'):
                cells.append(f3(row(VR, feature=feat, view=v, variant='pess', within='all_day', segment=seg)['exp_tp1']))
            cells += [num(f['n']), ci(f)]
            rows.append(cells)
    L.append(md(rows, ['feature', 'tercile', 'n fixed', 'fixed/b10 all day', 'fixed/pivot', 'trail/b10',
                       'trail/pivot', 'n 06–10', 'fixed/b10 06–10']))
    L.append('\nExtreme terciles, paired difference at TP 1R, IS → OOS (the only volatility idea taken forward):\n')
    rows = []
    for mode, stop in (('fixed', 'candle_b10'), ('fixed', 'pivot'), ('trail', 'candle_b10'), ('trail', 'pivot')):
        for cfg, seg in (('recommended: 3m ATR contracting over the last hour (all day)', 'all day'),
                         ('recommended: ATR contracting, fills 06:00-10:00', '06:00–10:00')):
            i = row(OD, chart='3m10', mode=mode, stop=stop, variant='pess', config=cfg, period='IS 2020-24', tp=1.0)
            o = row(OD, chart='3m10', mode=mode, stop=stop, variant='pess', config=cfg, period='OOS 2025-26', tp=1.0)
            rows.append([f'{mode}/{stop}', seg, f"{num(i['n_a'])} vs {num(i['n_b'])}", dci(i),
                         f"{num(o['n_a'])} vs {num(o['n_b'])}", dci(o)])
    L.append(md(rows, ['view', 'fills', 'IS n contracting vs expanding', 'IS diff', 'OOS n', 'OOS diff']))
    L.append('\nThe range-so-far and Asia-range terciles are U-shaped (middle tercile worst, both ends better). '
             'That has no market logic and is what noise across three bins looks like. Low-vs-high ATR and the '
             'range/Asia extremes never cleared their CIs consistently across views; see '
             '`reports/timing_vol_regime_diffs.csv` and `reports/timing_vol_deciles.csv` (deciles are not '
             'monotonic either).\n')

    L.append('### 7. Chart timeframe (IS, fixed entry), expectancy at TP 1R\n')
    rows = []
    for chart, lab in (('3m10', '3m / 10 EMA (main)'), ('3m9', '3m / 9 EMA (app chart)'), ('5m10', '5m / 10 EMA'),
                       ('1m10', '1m / 10 EMA')):
        for stop, var, vl in (('candle_b10', 'pess', 'engine rule'), ('candle_b10', 'mid', 'path heuristic'),
                              ('candle_b10', 'opt', 'ambiguous dropped'), ('pivot', 'pess', 'engine rule')):
            f = tf(chart, stop, var, 'focus_0600_1000')
            a = tf(chart, stop, var, 'all_day')
            rows.append([lab, stop, vl, num(f['n']), num(f['per_month']), pct(f['P>=1R']), pct(f['P>=2R']), ci(f),
                         ci(a), pct(f['amb_fill']), f"{f['med_risk_usd']:.2f}"])
    L.append(md(rows, ['chart', 'stop', 'intrabar', 'n 06–10', '/month', '≥1R', '≥2R', '06–10 exp TP1',
                       'all-day exp TP1', 'ambiguous', 'median stop $']))
    L.append('\nPaired difference vs the 3m/10 chart, TP 1R (IS):\n')
    rows = []
    for chart in ('3m9', '5m10', '1m10'):
        for stop, var in (('candle_b10', 'pess'), ('candle_b10', 'mid'), ('candle_b10', 'opt'), ('pivot', 'pess')):
            rows.append([chart, stop, var, dci(tfd(chart, stop, var, 'focus_0600_1000')), dci(tfd(chart, stop, var, 'all_day'))])
    L.append(md(rows, ['chart', 'stop', 'intrabar', '06:00–10:00', 'all day']))
    L.append('\nPer 30-minute slot in 06:00–10:00 (fixed, engine rule, TP 1R; n per slot ≈ 1,700 on 1m, 500 on 3m, '
             '290 on 5m):\n')
    rows = []
    for s in FOCUS_SLOTS:
        cells = [s]
        for stop in ('candle_b10', 'pivot'):
            for chart in ('3m10', '3m9', '5m10', '1m10'):
                cells.append(f3(tf(chart, stop, 'pess', 'slot_' + s)['exp_tp1']))
        rows.append(cells)
    L.append(md(rows, ['slot'] + [f'{c} {s}' for s in ('b10', 'pivot') for c in ('3m10', '3m9', '5m10', '1m10')]))
    L.append('\nOOS for the 1m chart with the pivot stop (the only chart variant taken forward):\n')
    rows = []
    for mode in ('fixed', 'trail'):
        for cfg, lab in (('1m chart: all fills', 'all day'), ('1m chart: fills 06:00-10:00', '06:00–10:00')):
            i, o = o1(cfg, 'IS 2020-24', mode), o1(cfg, 'OOS 2025-26', mode)
            dd = row(OD, chart='1m10', mode=mode, stop='pivot', variant='pess', config=cfg, period='OOS 2025-26', tp=1.0)
            rows.append([f'1m {mode}/pivot', lab, num(i['n']), ci(i), num(o['n']), ci(o), f"{o['med_risk_usd']:.2f}", dci(dd)])
    L.append(md(rows, ['view', 'fills', 'IS n', 'IS exp TP1', 'OOS n', 'OOS exp TP1', 'OOS median stop $',
                       'OOS 1m − 3m (paired)']))
    L.append('')

    L.append('### 8. Entry mode by window (IS), expectancy at TP 1R\n')
    rows = []
    for w in ('focus_0600_1000',) + WINDOWS:
        if w == 'ldn_0600_1000':
            continue
        cells = [WIN_LABEL[w]]
        for stop in ('candle_b10', 'pivot'):
            for mode in ('fixed', 'trail', 'next'):
                r = row(W, view=f'{mode}/{stop}', variant='pess', segment=w)
                cells.append(f"{f3(r['exp_tp1'])} ({num(r['per_month'])}/mo)")
            cells.append(dci(row(MD, stop=stop, mode='trail', segment=w, tp=1.0)))
        rows.append(cells)
    L.append(md(rows, ['window', 'fixed b10', 'trail b10', 'next b10', 'trail−fixed b10', 'fixed pivot',
                       'trail pivot', 'next pivot', 'trail−fixed pivot']))
    L.append('\nPer-slot numbers for every mode are in `reports/timing_slots.csv` (views next/* and trail/*).\n')

    L.append('### 9. Exit timing: how long winners take (IS, fixed entry)\n')
    rows = []
    for v in (b10, piv):
        for seg in ('focus_0600_1000', 'asia_2200_0600', 'ldn_1000_1300', 'ny_1300_1700', 'ny_1700_2200', 'all_day'):
            r = row(X, view=v, segment=seg)
            rows.append([v.split('/')[1], WIN_LABEL[seg], f"{num(r['t1R_p50'])} / {num(r['t1R_p90'])}",
                         f"{num(r['t2R_p50'])} / {num(r['t2R_p90'])}", f"{num(r['t3R_p50'])} / {num(r['t3R_p90'])}",
                         pct(r['P(t1R<=30|reach)'], 0), pct(r['P(t2R<=60|reach)'], 0), pct(r['P(t2R<=120|reach)'], 0),
                         pct(r['P(t3R<=120|reach)'], 0), pct(r['capture30_mean'], 0), pct(r['capture60_mean'], 0),
                         pct(r['capture120_mean'], 0), pct(r['capture240_mean'], 0),
                         num(r['tmax_p50|maxR>=2']), num(r['t_stop_p50']), num(r['mins_to_eod_p50'])])
    L.append(md(rows, ['stop', 'fills', 't to 1R p50/p90', 't to 2R p50/p90', 't to 3R p50/p90', '1R hits ≤30m',
                       '2R hits ≤60m', '2R hits ≤120m', '3R hits ≤120m', 'max R reached by 30m', 'by 60m',
                       'by 120m', 'by 240m', 't_max p50 if max ≥2R', 't_stop p50', 'min to eod p50']))
    L.append('\nTimes in minutes from the fill, among trades that reached that R before the stop. "Max R reached by '
             'h" = mean of mfe_h / mfe_eod over trades with max R ≥ 1.\n')
    rows = []
    for s in FOCUS_SLOTS:
        cells = [s]
        for v in (b10, piv):
            r = row(X, view=v, segment='slot_' + s)
            cells += [f"{num(r['t1R_p50'])} / {num(r['t2R_p50'])} / {num(r['t2R_p90'])}", pct(r['P(t2R<=60|reach)'], 0),
                      pct(r['capture60_mean'], 0)]
        rows.append(cells)
    L.append('Per slot in 06:00–10:00 (all 48 slots in `reports/timing_exit.csv`):\n')
    L.append(md(rows, ['slot', 'b10: t 1R p50 / 2R p50 / 2R p90', 'b10: 2R hits ≤60m', 'b10: max R by 60m',
                       'pivot: t 1R p50 / 2R p50 / 2R p90', 'pivot: 2R hits ≤60m', 'pivot: max R by 60m']))
    L.append('\nExpectancy with a time stop (exit at TP or at h minutes, whichever first), IS, all day and 06:00–10:00:\n')
    rows = []
    for v in (b10, piv):
        for seg in ('all_day', 'focus_0600_1000'):
            for h in ('30', '60', '120', '240', 'eod'):
                r = row(TS, view=v, segment=seg, time_stop_min=h)
                rows.append([v, WIN_LABEL[seg], h, f3(r['exp_tp1']), ci(r, '2'), f3(r['exp_tp3'])])
    L.append(md(rows, ['view', 'fills', 'time stop (min)', 'exp TP1', 'exp TP2 [CI]', 'exp TP3']))
    L.append('\nOOS of the time stops taken forward (all day):\n')
    rows = []
    for mode, stop, h in (('fixed', 'candle_b10', '60'), ('fixed', 'pivot', '240'), ('trail', 'candle_b10', '60'),
                          ('trail', 'pivot', '240')):
        for ex in (f'TP or {h}-min time stop', 'TP or eod'):
            for per in ('IS 2020-24', 'OOS 2025-26'):
                r = row(O, chart='3m10', mode=mode, stop=stop, variant='pess', config='baseline: all fills', exit=ex, period=per)
                rows.append([f'{mode}/{stop}', ex, per, num(r['n']), ci(r, '1'), ci(r, '2')])
    L.append(md(rows, ['view', 'exit', 'period', 'n', 'exp TP1', 'exp TP2']))
    L.append('')

    L.append('## Features: `features/timing.pkl`\n')
    L.append(f'Indexed by `trade_id`, one row for each of the {num(len(pd.read_pickle(FEATURES)))} trades in '
             '`output/universe_3m_ema10.pkl` (all modes, both directions). Rebuild with '
             '`python agents/timing/build_features.py` (about 2 s).\n')
    feats = [
        ('time_fill_lon_min', 'int', 'Fill minute of day, London clock (GMT/BST aware).', 'fill'),
        ('time_slot30 / time_slot60', 'ordered cat', '30 / 60-min fill slot label (`06:30` = 06:30–06:59), categories in session order from 22:00.', 'fill'),
        ('time_window', 'ordered cat', '`asia_2200_0600` (includes 22:00–23:00, which trades only in DST-mismatch weeks as the session open), `ldn_0600_1000`, `ldn_1000_1300`, `ny_1300_1700`, `ny_1700_2200`.', 'fill'),
        ('time_in_focus', 'bool', 'Fill in [06:00, 10:00) London.', 'fill'),
        ('time_ny_min', 'int', 'Fill minute of day, New York clock (US data at 08:30 NY = 510).', 'fill'),
        ('time_mins_to_eod', 'float', 'Minutes from the fill to the end of the NY session (outcome horizon).', 'fill; known from the calendar'),
        ('time_sig_close_lon_min / time_sig_slot30 / time_sig_in_focus', 'int / cat / bool', 'Same, for the moment the signal candle closed and the order went live (focus = close in [06:00, 10:00)).', 'signal close'),
        ('time_dow', 'ordered cat', 'Weekday of the NY trading session (Sunday-evening and 23:00+ fills belong to the next weekday).', 'calendar'),
        ('time_dow_ldn', 'ordered cat', 'Weekday of the London calendar day, Sunday folded into Monday (`sess_ldn`).', 'calendar'),
        ('time_year / time_half', 'int / cat', 'London calendar year / half-year (`2023H2`) of the fill.', 'calendar'),
        ('time_atr_base', 'float', 'Median of the 3m ATR14 at the same 3m clock slot over the previous 20 NY sessions (≥10 present).', 'strictly earlier sessions'),
        ('time_vol_ratio', 'float', '3m ATR14 at the signal bar ÷ time_atr_base (1 = usual for this time of day).', 'signal close + past sessions'),
        ('time_vol_regime', 'ordered cat', 'Terciles of time_vol_ratio: low / mid / high.', 'cuts from IS fixed trades'),
        ('time_vol_chg_1h', 'float', '3m ATR14 at the signal ÷ ATR14 20 bars (≈1 hour) earlier.', 'signal close'),
        ('time_vol_trend', 'ordered cat', 'Terciles of time_vol_chg_1h: contracting / flat / expanding.', 'cuts from IS fixed trades'),
        ('time_atr_bp', 'float', '3m ATR14 at the signal in basis points of price.', 'signal close'),
        ('time_tod_activity', 'float', 'time_atr_base ÷ the median of that session\'s baselines over all slots (how active this clock time usually is).', 'strictly earlier sessions'),
        ('time_range_so_far', 'float', 'High − low of the NY session from its open through the signal bar ($).', 'signal close'),
        ('time_range_so_far_ratio', 'float', 'time_range_so_far ÷ median range-so-far at the same 3m slot over the previous 20 sessions.', 'signal close + past sessions'),
        ('time_range_regime', 'ordered cat', 'Terciles of time_range_so_far_ratio: narrow / normal / wide.', 'cuts from IS fixed trades'),
        ('time_range_so_far_atr', 'float', 'time_range_so_far ÷ 3m ATR14 at the signal.', 'signal close'),
        ('time_asia_range_ratio', 'float', 'Asia range (session open → 06:00 London) ÷ its median over the previous 20 sessions; NaN when the signal closed before 06:00.', 'known from 06:00'),
        ('time_asia_regime', 'ordered cat', 'Terciles of time_asia_range_ratio: quiet / normal / wide.', 'cuts from IS fixed trades'),
    ]
    L.append(md([[f'`{a}`', b, c, d] for a, b, c, d in feats], ['column', 'type', 'definition', 'known at']))
    L.append('\nTercile cut points (IS fixed-mode trades, applied unchanged to OOS): ' +
             '; '.join(f'`{k}` {v[0]:.3f} / {v[1]:.3f}' for k, v in cuts.items()) + '.\n')
    L.append('**How lookahead was avoided.**\n'
             '- Signal-side features use only bars up to and including the signal candle, i.e. what is known at '
             'its close.\n'
             '- Every "usual level" baseline is a 20-session rolling median shifted by one session, so today never '
             'enters its own baseline. A self-check in `build_features.py` recomputes 300 baselines naively. I also '
             'recomputed range-so-far and the Asia ratio naively for 402 random trades: 0 mismatches.\n'
             '- The Asia range is only used for signals closing at or after 06:00 London.\n'
             '- Fill-time columns describe when the resting order filled. Filtering on them means "only let the '
             'order work inside the window", which needs no future information.\n'
             '- Tercile cuts come from IS data only.\n')

    L.append('## Notes on the engine / spec\n')
    L.append('- **Ambiguous fills** (see the caveat above) are the largest single effect found. They are not a bug, '
             'since the spec states the rule. But they matter for any comparison between candle-type stops, charts '
             'or contexts whose ambiguous share differs. In fixed/next mode the only alternative ordering (low first) '
             'means the order would have been cancelled by the signal-low invalidation, so "ambiguous dropped" is '
             'the exact upper bound there.\n'
             '- **eod horizon differs by fill time**: a 21:00 fill has ~1 h to run, a 00:00 fill ~22 h. Hit rates for '
             'wide stops late in the day are truncated. Expectancy comparisons are unaffected, and the 240-minute '
             'view in `timing_slots.csv` (`variant = pess@240min`) confirms it.\n'
             '- The 1m chart\'s gross R is measured against a median stop of $0.45 (candle) / $1.2–3.6 (pivot). '
             'Those are the dollar sizes behind any gross edge quoted for it.\n'
             '- Extra universes built for this study: `output/universe_1m_ema10.pkl` (359,481 fills), '
             '`universe_5m_ema10.pkl` (64,688), `universe_3m_ema9.pkl` (112,694), via the unmodified '
             '`build_universe.py`.\n')

    L.append('## Files\n')
    L.append('- Scripts (`agents/timing/`): `build_features.py` (feature table), `evalkit.py` (protocol stats, '
             'session bootstrap, ambiguous-fill treatments), `analyze_3m.py` (IS tables), `cross_tf.py` '
             '(1m/5m/3m-EMA9 comparison, IS), `oos.py` (OOS for what was taken forward), `report.py` (this file), '
             '`run_build_universe.py` (runs `build_universe.py` unchanged and prints peak memory).\n'
             '- CSVs (`reports/`): `timing_slots.csv` (every 30-min slot × 6 views, plus path heuristic and 240-min '
             'horizon), `timing_slots60.csv`, `timing_slot_consistency.csv`, `timing_slot_heterogeneity.csv`, '
             '`timing_windows.csv`, `timing_window_diffs.csv`, `timing_mode_diffs.csv`, `timing_dow.csv`, '
             '`timing_year.csv`, `timing_vol_regimes.csv`, `timing_vol_regime_diffs.csv`, '
             '`timing_vol_trend_robustness.csv`, `timing_vol_deciles.csv`, `timing_exit.csv`, `timing_timestop.csv`, '
             '`timing_tf_segments.csv`, `timing_tf_diffs.csv`, `timing_oos.csv`, `timing_oos_diffs.csv`.\n'
             '- Reproduce: `python build_universe.py --tf 1 --ema 10` (also `--tf 5 --ema 10`, `--tf 3 --ema 9`), '
             'then `python agents/timing/build_features.py`, `analyze_3m.py`, `cross_tf.py`, `oos.py`, `report.py`. '
             'Total runtime is about 3 min, and peak memory about 1.1 GB (while the 1m universe is loaded).\n')

    (REPORTS / 'timing.md').write_text('\n'.join(L) + '\n', encoding='utf-8')
    print(f"wrote {REPORTS / 'timing.md'}")


if __name__ == '__main__':
    main()
