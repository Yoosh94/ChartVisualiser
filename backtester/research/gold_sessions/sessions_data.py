"""
Per-day gold session table (Asia / London / New York) for the session-relationship study.

Conventions
- Data: engine.load_m1() from ../gold_ema10 (Dukascopy XAU/USD BID 1-minute bars). Nothing in
  that folder is modified.
- A trading day is engine's `sess_ny`: the gold session that closes 17:00 New York, i.e. 22:00
  London most weeks and 21:00 London in the US/UK DST-mismatch weeks (then it also opens an hour
  earlier, 22:00 instead of 23:00 London). `date` is the calendar date of that close.
- Sessions are blocks of London clock time (minutes after London midnight, DST-aware), taken from
  each trading day's own 1m bars. A window whose start is later than its end wraps midnight
  (Asia starts on the previous evening at the day's first bar).
- Measures per session: open (first bar's open), high, low, close (last bar's close),
  range = high - low, ER = |close - open| / range, RR = range / median range of the same session
  over the previous 20 usable trading days (past only; no RR until 20 exist).
- A session is usable when it has >= 85% of its expected 1m bars. That only removes US-holiday
  early closes from New York (they are flagged day-wide by `ny_short` and removed from both
  variants) — they would otherwise read as "consolidation" purely because the session is cut short.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'gold_ema10'))
import engine  # noqa: E402  (shared data loader; read-only use)

LONDON = engine.LONDON
NEW_YORK = engine.NEW_YORK
SESSIONS = ('asia', 'london', 'ny')
SESSION_LABEL = {'asia': 'Asia', 'london': 'London', 'ny': 'New York'}

# London clock windows [start, end) in minutes after midnight. Default Asia (22:00 -> 07:00) wraps
# midnight; 22:00-23:00 bars only exist in mismatch weeks, where the session opens at 22:00.
VARIANTS = {
    'default': {'asia': (22 * 60, 7 * 60), 'london': (7 * 60, 13 * 60), 'ny': (13 * 60, 22 * 60)},
    'core':    {'asia': (0, 6 * 60), 'london': (8 * 60, 12 * 60), 'ny': (13 * 60 + 30, 17 * 60 + 30)},
}
VARIANT_LABEL = {
    'default': 'Asia open-07:00, London 07:00-13:00, New York 13:00-close',
    'core': 'Asia 00:00-06:00, London 08:00-12:00, New York 13:30-17:30',
}

RR_LOOKBACK = 20
MIN_COVERAGE = 0.85

# Session states, fixed before any conditional result was looked at.
STATES = ('trend_up', 'trend_down', 'consolidation', 'two_way', 'mixed')
STATE_LABEL = {'trend_up': 'Trend up', 'trend_down': 'Trend down', 'consolidation': 'Consolidation',
               'two_way': 'Two-way', 'mixed': 'Mixed', 'trend_any': 'Trend (either way)'}
TREND_ER, TREND_RR = 0.6, 0.8
CONS_RR, CONS_ER = 0.8, 0.4
TWO_WAY_RR, TWO_WAY_ER = 1.0, 0.3

HALF1_END_YEAR = 2022    # half 1 = 2020-2022, half 2 = 2023-2026


def classify(er: np.ndarray, rr: np.ndarray, up: np.ndarray, down: np.ndarray) -> np.ndarray:
    """State label per session ('' where ER or RR is missing)."""
    out = np.full(len(er), 'mixed', dtype=object)
    out[(rr < CONS_RR) & (er < CONS_ER)] = 'consolidation'
    out[(rr >= TWO_WAY_RR) & (er < TWO_WAY_ER)] = 'two_way'
    trend = (er >= TREND_ER) & (rr >= TREND_RR)
    out[trend & up] = 'trend_up'
    out[trend & down] = 'trend_down'
    out[np.isnan(er) | np.isnan(rr)] = ''
    return out


def _in_window(lon_min: np.ndarray, start: int, end: int) -> np.ndarray:
    if start > end:
        return (lon_min >= start) | (lon_min < end)
    return (lon_min >= start) & (lon_min < end)


def _day_clock(days: np.ndarray) -> pd.DataFrame:
    """London clock minute of each trading day's scheduled open (18:00 NY the evening before) and
    close (17:00 NY), which tells the normal weeks (23:00 / 22:00) from mismatch weeks (22:00 / 21:00)."""
    d = pd.to_datetime(days * 86400, unit='s')
    close = (d + pd.Timedelta(hours=17)).tz_localize(NEW_YORK).tz_convert(LONDON)
    open_ = (d - pd.Timedelta(hours=6)).tz_localize(NEW_YORK).tz_convert(LONDON)
    return pd.DataFrame({
        'open_lon_min': (open_.hour * 60 + open_.minute).to_numpy(),
        'close_lon_min': (close.hour * 60 + close.minute).to_numpy(),
    })


def _expected_minutes(start: int, end: int, open_min: np.ndarray, close_min: np.ndarray) -> np.ndarray:
    """1m bars a window should hold on each day, clipped to that day's scheduled open/close."""
    if start > end:                          # wraps midnight: from max(start, open) to end
        s = np.maximum(start, open_min)
        return (1440 - s) + end
    e = np.minimum(end, np.where(close_min > 0, close_min, 1440))
    return np.maximum(e - start, 0)


def _session_measures(m1: dict, sess_days: np.ndarray, start: int, end: int) -> pd.DataFrame:
    """OHLC, bar count, bar range [i0, i1) and time of high/low of one window on every day."""
    lm = m1['lon_min'].astype(np.int32)
    idx = np.flatnonzero(_in_window(lm, start, end))
    key = m1['sess_ny'][idx]
    st = np.flatnonzero(np.r_[True, key[1:] != key[:-1]])
    en = np.r_[st[1:], len(idx)]
    h = m1['h'][idx]
    l = m1['l'][idx]
    hi = np.maximum.reduceat(h, st)
    lo = np.minimum.reduceat(l, st)
    run = np.repeat(np.arange(len(st)), en - st)
    pos = np.arange(len(idx))
    big = np.iinfo(np.int64).max
    j_hi = np.minimum.reduceat(np.where(h == hi[run], pos, big), st)
    j_lo = np.minimum.reduceat(np.where(l == lo[run], pos, big), st)
    i0, i1 = idx[st], idx[en - 1] + 1
    if not np.array_equal(i1 - i0, en - st):
        raise RuntimeError('session window bars are not contiguous in the 1m data')
    df = pd.DataFrame({
        'sess_ny': key[st],
        'open': m1['o'][i0], 'high': hi, 'low': lo, 'close': m1['c'][i1 - 1],
        'n_bars': en - st, 'i0': i0, 'i1': i1,
        't_high': m1['lon_min'][idx[j_hi]].astype(int),
        't_low': m1['lon_min'][idx[j_lo]].astype(int),
        'ts_high': m1['ts'][idx[j_hi]], 'ts_low': m1['ts'][idx[j_lo]],
    })
    return df.set_index('sess_ny').reindex(sess_days)


def _rolling_past_median(r: np.ndarray, usable: np.ndarray, n: int = RR_LOOKBACK) -> np.ndarray:
    """Median of the last n usable values strictly before each day (nan until n exist)."""
    rv = r[usable]
    roll = pd.Series(rv).rolling(n, min_periods=n).median().to_numpy()
    cnt = np.cumsum(np.r_[0, usable[:-1].astype(int)])          # usable days before each day
    out = np.full(len(r), np.nan)
    ok = cnt >= n
    out[ok] = roll[cnt[ok] - 1]
    return out


def trading_days(m1: dict) -> np.ndarray:
    """Every sess_ny in the data except a final session the data hasn't finished."""
    days = np.unique(m1['sess_ny'])
    partial = engine.partial_last_session(m1)
    return days[days != partial] if partial is not None else days


def build_table(m1: dict, variant: str, ny_short: np.ndarray | None = None) -> pd.DataFrame:
    """One row per trading day with every session's measures and state for a window variant.

    ny_short: day-level US-holiday flag to apply (the default variant's; computed if None).
    """
    days = trading_days(m1)
    d = pd.to_datetime(days * 86400, unit='s')
    clock = _day_clock(days)
    df = pd.DataFrame({
        'sess_ny': days,
        'date': d.strftime('%Y-%m-%d'),
        'year': d.year,
        'dow': d.dayofweek,
        'mismatch': (clock['close_lon_min'] != 22 * 60).astype(int).to_numpy(),
    })
    df['half'] = np.where(df['year'] <= HALF1_END_YEAR, 1, 2)
    df['next_gap_days'] = np.r_[np.diff(days), 0]

    parts = {}
    for s, (start, end) in VARIANTS[variant].items():
        m = _session_measures(m1, days, start, end)
        exp_min = _expected_minutes(start, end, clock['open_lon_min'].to_numpy(),
                                    clock['close_lon_min'].to_numpy())
        m['coverage'] = m['n_bars'].to_numpy() / exp_min
        parts[s] = m
    if ny_short is None:
        ny_short = (parts['ny']['coverage'].to_numpy() < MIN_COVERAGE)
    df['ny_short'] = ny_short.astype(int)

    for s in SESSIONS:
        m = parts[s]
        o, h, l, c = (m[k].to_numpy() for k in ('open', 'high', 'low', 'close'))
        rng = h - l
        er = np.where(rng > 0, np.abs(c - o) / np.where(rng > 0, rng, 1.0), np.nan)
        usable = (m['coverage'].to_numpy() >= MIN_COVERAGE) & ~np.isnan(rng)
        if s == 'ny':
            usable &= ~ny_short
        base = _rolling_past_median(rng, usable)
        rr = rng / base
        state = classify(er, rr, c > o, c < o)
        note = np.where(~usable, 'short', np.where(np.isnan(base), 'warmup', ''))
        state = np.where(note == '', state, '')
        df[f'{s}_open'], df[f'{s}_high'], df[f'{s}_low'], df[f'{s}_close'] = o, h, l, c
        df[f'{s}_range'] = rng
        df[f'{s}_er'] = er
        df[f'{s}_rr'] = rr
        df[f'{s}_state'] = state
        df[f'{s}_note'] = note
        df[f'{s}_n_bars'] = m['n_bars'].to_numpy()
        df[f'{s}_t_high'] = m['t_high'].to_numpy()
        df[f'{s}_t_low'] = m['t_low'].to_numpy()
        # 1 = the session's high printed before its low (nan in the rare case both are in one bar)
        th, tl = m['ts_high'].to_numpy(), m['ts_low'].to_numpy()
        df[f'{s}_high_first'] = np.where(th == tl, np.nan, (th < tl).astype(float))
        df[f'{s}_i0'] = m['i0'].to_numpy()
        df[f'{s}_i1'] = m['i1'].to_numpy()
    return df


def build_all(m1: dict | None = None) -> tuple[dict, dict[str, pd.DataFrame]]:
    """(m1, {variant: table}) with the US-holiday flag of the default variant applied to both."""
    m1 = m1 if m1 is not None else engine.load_m1()
    tables = {'default': build_table(m1, 'default')}
    tables['core'] = build_table(m1, 'core', tables['default']['ny_short'].to_numpy().astype(bool))
    return m1, tables
