"""
Independent checks of sessions.csv and results.json: python gold_sessions/verify.py

- Session OHLC recomputed straight from the raw Dukascopy CSVs with pandas time zones (no engine
  code) for a random sample of trading days in both window variants.
- RR recomputed from the ranges in sessions.csv (median of the previous 20 usable sessions).
- States re-derived from ER / RR with the stated rules.
- Every default-variant conditional cell of every pair re-counted from sessions.csv.
- Level-break rates re-counted from sessions.csv.
- Next-day pairs use the next trading day (Friday -> Monday).
Run after build.py. Prints each check and exits non-zero on any failure.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE.parent.parent / 'public' / 'data' / 'GOLD_DUKA'
FAILS: list[str] = []

WINDOWS = {  # London clock (h, m) start / end; default Asia starts at the session's first bar
    'default': {'asia': (None, (7, 0)), 'london': ((7, 0), (13, 0)), 'ny': ((13, 0), None)},
    'core': {'asia': ((0, 0), (6, 0)), 'london': ((8, 0), (12, 0)), 'ny': ((13, 30), (17, 30))},
}


def check(name: str, ok: bool, detail: str = '') -> None:
    print(f'  [{"PASS" if ok else "FAIL"}] {name}' + (f' ({detail})' if detail else ''))
    if not ok:
        FAILS.append(name)


def raw_day(date: str) -> pd.DataFrame:
    """1m bars of one trading day: from 18:00 New York the previous evening to 17:00 New York."""
    d = pd.Timestamp(date)
    start = (d - pd.Timedelta(hours=6)).tz_localize('America/New_York').tz_convert('UTC')
    end = (d + pd.Timedelta(hours=17)).tz_localize('America/New_York').tz_convert('UTC')
    frames = []
    for y in sorted({start.year, end.year}):
        df = pd.read_csv(DATA_DIR / f'{y}.csv')
        df['ts'] = pd.to_datetime(df['Date'], utc=True, format='ISO8601')
        frames.append(df[(df['ts'] >= start) & (df['ts'] < end)])
    df = pd.concat(frames).drop_duplicates('ts', keep='last').sort_values('ts')
    df['lon'] = df['ts'].dt.tz_convert('Europe/London')
    return df


def session_ohlc(day: pd.DataFrame, date: str, variant: str, s: str) -> tuple[float, float, float, float]:
    (st, en) = WINDOWS[variant][s]
    d = pd.Timestamp(date, tz='Europe/London')
    lo = day['lon'].iloc[0] if st is None else d.replace(hour=st[0], minute=st[1])
    hi = day['lon'].iloc[-1] + pd.Timedelta(minutes=1) if en is None else d.replace(hour=en[0], minute=en[1])
    x = day[(day['lon'] >= lo) & (day['lon'] < hi)]
    return x['Open'].iloc[0], x['High'].max(), x['Low'].min(), x['Close'].iloc[-1]


def main() -> None:
    ses = pd.read_csv(HERE / 'sessions.csv', keep_default_na=False, na_values=[''])
    res = json.load(open(HERE / 'results.json', encoding='utf-8'))
    rng = np.random.default_rng(3)

    print('1. session OHLC from the raw CSVs')
    days = list(rng.choice(ses['date'].to_numpy(), 30, replace=False))
    days += ses.loc[ses['mismatch'] == 1, 'date'].sample(5, random_state=1).tolist()
    days += ses.loc[ses['dow'] == 0, 'date'].sample(5, random_state=2).tolist()
    worst = 0.0
    for date in days:
        day = raw_day(date)
        row = ses[ses['date'] == date].iloc[0]
        for variant, pre in (('default', ''), ('core', 'core_')):
            for s in ('asia', 'london', 'ny'):
                got = [row[f'{pre}{s}_{k}'] for k in ('open', 'high', 'low', 'close')]
                exp = session_ohlc(day, date, variant, s)
                worst = max(worst, float(np.max(np.abs(np.array(got, float) - np.array(exp, float)))))
    check(f'OHLC of {len(days)} days x 2 variants x 3 sessions', worst < 1e-6, f'max abs diff {worst:.2g}')

    print('2. RR and states from sessions.csv')
    for pre in ('', 'core_'):
        for s in ('asia', 'london', 'ny'):
            usable = ses[f'{pre}{s}_note'].fillna('').ne('short').to_numpy()
            if s == 'ny':
                usable = usable & (ses['ny_short'].to_numpy() == 0)
            r = ses[f'{pre}{s}_range'].to_numpy(float)
            pos = np.flatnonzero(usable)
            base = np.full(len(r), np.nan)
            for i in range(len(r)):
                prev = pos[pos < i][-20:]
                if len(prev) == 20:
                    base[i] = np.median(r[prev])
            rr = r / base
            got = ses[f'{pre}{s}_rr'].to_numpy(float)
            # sessions.csv stores ranges to 3 dp and RR to 4 dp, hence the tolerance
            ok = np.allclose(np.nan_to_num(rr, nan=-1), np.nan_to_num(got, nan=-1), rtol=3e-4, atol=1e-4)
            check(f'{pre}{s} RR (previous 20 usable sessions)', ok)
            er = ses[f'{pre}{s}_er'].to_numpy(float)
            up = ses[f'{pre}{s}_close'].to_numpy(float) > ses[f'{pre}{s}_open'].to_numpy(float)
            dn = ses[f'{pre}{s}_close'].to_numpy(float) < ses[f'{pre}{s}_open'].to_numpy(float)
            st = np.where((er >= 0.6) & (got >= 0.8) & up, 'trend_up',
                 np.where((er >= 0.6) & (got >= 0.8) & dn, 'trend_down',
                 np.where((got < 0.8) & (er < 0.4), 'consolidation',
                 np.where((got >= 1.0) & (er < 0.3), 'two_way', 'mixed'))))
            has = ses[f'{pre}{s}_state'].fillna('').to_numpy() != ''
            near = (np.min(np.abs(er[:, None] - np.array([0.3, 0.4, 0.6])[None, :]), axis=1) < 1e-4) | \
                   (np.min(np.abs(got[:, None] - np.array([0.8, 1.0])[None, :]), axis=1) < 1e-4)
            bad = has & (st != ses[f'{pre}{s}_state'].fillna('').to_numpy()) & ~near
            check(f'{pre}{s} states re-derived', not bad.any(),
                  f'{has.sum()} sessions with a state, {int((has & near).sum())} within rounding of a threshold')

    print('3. conditional cells re-counted from sessions.csv')
    groups = {s: (s,) for s in ('trend_up', 'trend_down', 'consolidation', 'two_way', 'mixed')}
    groups['trend_any'] = ('trend_up', 'trend_down')
    cond = pd.DataFrame(res['conditional'])
    cond = cond[cond['variant'] == 'default']
    n_bad = 0
    for pr in res['pairs']:
        if 'a' not in pr:
            continue
        a = ses[f'{pr["a"]}_state'].fillna('').to_numpy()
        b = ses[f'{pr["b"]}_state'].fillna('').to_numpy()
        if pr['lag']:
            a, b = a[:-1], b[1:]
        ok = (a != '') & (b != '')
        a, b = a[ok], b[ok]
        for r in cond[cond['pair'] == pr['pair']].itertuples():
            am = np.isin(a, groups[r.condition_state])
            bm = np.isin(b, groups[r.outcome_state])
            if int(am.sum()) != r.n_condition or int((am & bm).sum()) != r.n or abs(bm.mean() - r.base) > 1e-5:
                n_bad += 1
    check('every default cell (n_condition, n, base)', n_bad == 0, f'{len(cond)} cells, {n_bad} mismatches')

    print('4. next-day pairing')
    fri = ses.index[(ses['dow'] == 4)]
    fri = fri[fri < len(ses) - 1]
    check('Friday rows are followed by Monday rows', bool((ses.loc[fri + 1, 'dow'].to_numpy() == 0).mean() > 0.97),
          f'{(ses.loc[fri + 1, "dow"].to_numpy() == 0).mean():.1%} (holiday Mondays excepted)')
    check('next_gap_days matches the calendar',
          bool((pd.to_datetime(ses['date']).diff().dt.days.shift(-1).fillna(0).astype(int) == ses['next_gap_days']).all()))

    print('5. level-break rates re-counted from sessions.csv')
    lv = pd.DataFrame(res['levels'])
    lv = lv[lv['variant'] == 'default']
    for key, a, b in (('asia_to_london', 'asia', 'london'), ('london_to_ny', 'london', 'ny'), ('asia_to_ny', 'asia', 'ny')):
        ok = ses[f'{a}_state'].notna() & ses[f'{b}_state'].notna()
        x = ses[ok]
        for cstate in ('all', 'trend_up', 'consolidation'):
            y = x if cstate == 'all' else x[x[f'{a}_state'] == cstate]
            for m, val in (('above_high', (y[f'{b}_high'] > y[f'{a}_high']).mean()),
                           ('below_low', (y[f'{b}_low'] < y[f'{a}_low']).mean()),
                           ('close_above_close', (y[f'{b}_close'] > y[f'{a}_close']).mean())):
                got = lv[(lv['pair'] == key) & (lv['condition_state'] == cstate) & (lv['measure'] == m)]['p'].iloc[0]
                check(f'{key} {cstate} {m}', abs(got - val) < 1e-4, f'{got:.4f} vs {val:.4f}')

    print('6. partial final day dropped')
    check('last trading day in the table is before the partial 2026-09-21 session',
          ses['date'].iloc[-1] < res['data']['dropped_partial_last_day'],
          f'last {ses["date"].iloc[-1]}, dropped {res["data"]["dropped_partial_last_day"]}')

    print('ALL CHECKS PASSED' if not FAILS else f'{len(FAILS)} CHECK(S) FAILED: {FAILS}')
    sys.exit(1 if FAILS else 0)


if __name__ == '__main__':
    main()
