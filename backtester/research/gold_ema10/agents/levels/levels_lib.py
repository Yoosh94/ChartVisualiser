"""
Higher-timeframe levels and level interactions for the gold 10-EMA pullback study (agent `levels`).

Two day conventions (SPEC.md "Day / week / month conventions"):
  ny  : day = gold session closing 17:00 New York (sess_ny); week = the Mon-Fri sessions of a
        calendar week; month = sessions whose session date is in that month; opens = the first
        1m bar of the session / week / month (23:00 London, 22:00 in US/UK DST-mismatch weeks).
  ldn : day = London calendar date with Sunday-evening bars folded into Monday (sess_ldn). Nine
        holiday "stub" days that hold only the 23:00-24:00 hour before a closed day are folded
        into the next day the same way (otherwise the next day's PDH/PDL would be a 1-hour range).
        Week = Monday onwards, month = calendar month of the (folded) day. Opens = the first 1m
        bar at/after 00:00 London of the day / of the week's first day / of the month's first day.
  Asia range (same in both): the ny session's bars from its open to 06:00 London; ASH/ASL of
  London date D are known at the close of the 3m bar ending at 06:00 on D (unknown before) and
  interactions with them count from the 06:00 bar on.

Lookahead: every level value attached to a 3m bar is computed only from 1m rows that closed
before that bar opened (previous-period levels from completed periods; opens from their own
bar's open). Interactions are measured on 3m bars from `int_from` (the first bar after the level
became final; the bar whose open *is* DO/WO/MO is excluded because its low trivially touches it)
through the signal bar, all of which have closed when the signal is taken.

Shorts are handled in mirrored space (prices negated, high<->low swapped) exactly like engine.py,
so every "long" rule below applies to shorts unchanged.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import engine as E  # noqa: E402

LEVELS = ('PDH', 'PDL', 'PDO', 'PDC', 'PWH', 'PWL', 'PWO', 'PWC',
          'DO', 'WO', 'MO', 'ASH', 'ASL', 'PMH', 'PML', 'PMC')
FAMILY = {'PDH': 'prevday', 'PDL': 'prevday', 'PDO': 'prevday', 'PDC': 'prevday',
          'PWH': 'prevweek', 'PWL': 'prevweek', 'PWO': 'prevweek', 'PWC': 'prevweek',
          'DO': 'opens', 'WO': 'opens', 'MO': 'opens',
          'ASH': 'asia', 'ASL': 'asia',
          'PMH': 'prevmonth', 'PML': 'prevmonth', 'PMC': 'prevmonth'}
FAMILIES = ('prevday', 'prevweek', 'asia', 'opens', 'prevmonth')
CONVENTIONS = ('ny', 'ldn')

# Interaction codes. Higher = deeper interaction; "strongest" across levels = max code >= BOUNCE.
CATS = ('na', 'opp', 'none', 'bounce', 'sweep', 'reclaim')
NA, OPP, NONE, BOUNCE, SWEEP, RECLAIM = range(6)

DEFAULT_W = 20        # window = bars [arm - W, sig]
DEFAULT_K = 0.10      # tol = k * atr_sig
WINDOWS = (0, 10, 20, 40)
KS = (0.05, 0.10, 0.25)
STOP_BUFFER_ATR = 0.10   # level stop = L - tol - 0.10 * ATR (long)
STUB_MAX_ROWS = 300      # ldn days with fewer 1m rows, all at/after 22:00, are folded forward


# ---------------------------------------------------------------------------
# Calendars
# ---------------------------------------------------------------------------

def _runs(key: np.ndarray):
    """Start/end rows of the runs of equal values in a non-decreasing key."""
    starts = np.flatnonzero(np.r_[True, key[1:] != key[:-1]])
    ends = np.r_[starts[1:] - 1, len(key) - 1]
    pid = np.repeat(np.arange(len(starts)), np.diff(np.r_[starts, len(key)]))
    return starts, ends, pid


def day_key(m1: dict, conv: str) -> np.ndarray:
    """Per-1m-row day number (days since epoch) of the trading day under a convention."""
    if conv == 'ny':
        return m1['sess_ny'].astype(np.int64)
    key = m1['sess_ldn'].astype(np.int64)
    starts, ends, _ = _runs(key)
    cnt = ends - starts + 1
    first_min = np.minimum.reduceat(m1['lon_min'].astype(np.int64), starts)
    stub = (cnt < STUB_MAX_ROWS) & (first_min >= 22 * 60)
    new = key[starts].copy()
    for j in range(len(starts) - 2, -1, -1):       # chain forward so consecutive stubs also fold
        if stub[j]:
            new[j] = new[j + 1]
    return np.repeat(new, cnt)


def _week_key(day: np.ndarray) -> np.ndarray:
    return day - (day + 3) % 7                      # Monday of the week (day 0 = Thursday)


def _month_key(day: np.ndarray) -> np.ndarray:
    return day.astype('datetime64[D]').astype('datetime64[M]').astype(np.int64)


# ---------------------------------------------------------------------------
# Level values per 3m bar
# ---------------------------------------------------------------------------

def _period_table(m1: dict, key: np.ndarray, open_rows_from: np.ndarray | None):
    """High/low/open/close per period. open_rows_from: sorted rows eligible to be a period's open
    (None = the period's first row)."""
    starts, ends, pid = _runs(key)
    hi = np.maximum.reduceat(m1['h'], starts)
    lo = np.minimum.reduceat(m1['l'], starts)
    cl = m1['c'][ends]
    if open_rows_from is None:
        orow = starts.copy()
    else:
        j = np.searchsorted(open_rows_from, starts, side='left')
        cand = open_rows_from[np.minimum(j, len(open_rows_from) - 1)]
        orow = np.where((j < len(open_rows_from)) & (cand <= ends), cand, starts)
    op = m1['o'][orow]
    return dict(starts=starts, ends=ends, pid=pid, hi=hi, lo=lo, op=op, cl=cl, orow=orow)


def level_arrays(m1: dict, b: dict, conv: str) -> dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]:
    """For every 3m bar i: {level: (value, avail_bar, int_from_bar)}.

    value      : the level as known at bar i's close (nan if not yet known). Period boundaries fall
                 on bar boundaries, so this equals the value at bar i's open for every level except
                 the Asia range, which is final at the close of the bar ending at 06:00 London.
    avail_bar  : first 3m bar at whose close this value is known
    int_from   : first 3m bar that may count as interacting with it (after the level is final and
                 excluding the bars that form it)
    """
    r = b['i0']                                  # first 1m row of each 3m bar
    n3 = len(r)
    dkey = day_key(m1, conv)
    if conv == 'ny':
        open_ok = None
    else:
        open_ok = np.flatnonzero(m1['lon_day'].astype(np.int64) == dkey)   # at/after 00:00 London
    out = {}
    for per, key, lv in (('day', dkey, ('PDH', 'PDL', 'PDO', 'PDC', 'DO')),
                         ('week', _week_key(dkey), ('PWH', 'PWL', 'PWO', 'PWC', 'WO')),
                         ('month', _month_key(dkey), ('PMH', 'PML', None, 'PMC', 'MO'))):
        t = _period_table(m1, key, open_ok)
        p = t['pid'][r]
        has_prev = p >= 1
        pp = np.maximum(p - 1, 0)
        first_bar = np.searchsorted(r, t['starts'][p], side='left')
        for name, stat in zip(lv[:4], ('hi', 'lo', 'op', 'cl')):
            if name is None:
                continue
            val = np.where(has_prev, t[stat][pp], np.nan)
            out[name] = (val, first_bar, first_bar)
        orow = t['orow'][p]
        open_bar = np.searchsorted(r, orow, side='right') - 1
        val = np.where(r >= orow, t['op'][p], np.nan)
        out[lv[4]] = (val, open_bar, open_bar + 1)

    # Asia range: ny-session bars before 06:00 London (incl. the previous evening), per session date
    sess = m1['sess_ny'].astype(np.int64)
    lday = m1['lon_day'].astype(np.int64)
    lmin = m1['lon_min'].astype(np.int64)
    asia = (lday < sess) | (lmin < 6 * 60)
    ai = np.flatnonzero(asia)
    ak = sess[ai]
    a_starts = np.flatnonzero(np.r_[True, ak[1:] != ak[:-1]])
    a_day = ak[a_starts]
    a_hi = np.maximum.reduceat(m1['h'][ai], a_starts)
    a_lo = np.minimum.reduceat(m1['l'][ai], a_starts)
    size = int(max(sess.max(), lday.max())) + 2
    ash = np.full(size, np.nan)
    asl = np.full(size, np.nan)
    ash[a_day] = a_hi
    asl[a_day] = a_lo
    bday = lday[r]
    known = (lmin[r] + int(b['tf'])) >= 6 * 60    # bar closes at/after 06:00: range final at its close
    opened = lmin[r] >= 6 * 60                     # bar opens at/after 06:00: may interact with it
    ash_v = np.where(known, ash[bday], np.nan)
    asl_v = np.where(known, asl[bday], np.nan)

    def run_first(mask):
        # first bar of each run of same-London-date bars satisfying mask (runs are contiguous)
        grp = np.where(mask, bday, -1)
        rs = np.flatnonzero(np.r_[True, grp[1:] != grp[:-1]])
        return np.repeat(rs, np.diff(np.r_[rs, n3]))

    avail = run_first(known)
    int_from = np.where(opened, run_first(opened), np.arange(n3) + 1)
    out['ASH'] = (ash_v, avail, int_from)
    out['ASL'] = (asl_v, avail, int_from)
    return {k: out[k] for k in LEVELS}


# ---------------------------------------------------------------------------
# Interactions per trade
# ---------------------------------------------------------------------------

def _window_minima(trades: pd.DataFrame, b: dict, max_w: int):
    """Running minima going back from each signal bar, in the trade's (mirrored) direction.

    Mlow[t, j] / Mclose[t, j] = min low' / close' over bars [sig - j, sig] (low' = low for longs,
    -high for shorts; close' = +-close)."""
    s = trades['sig'].to_numpy(np.int64)
    a = trades['arm'].to_numpy(np.int64)
    d = trades['dir'].to_numpy(np.int64)
    J = int((s - a).max()) + max_w + 1
    idx = s[:, None] - np.arange(J)[None, :]
    bad = idx < 0
    idx = np.maximum(idx, 0)
    long_ = (d == 1)[:, None]
    mlow = np.where(long_, b['l'][idx], -b['h'][idx])
    mlow[bad] = np.inf
    np.minimum.accumulate(mlow, axis=1, out=mlow)
    mclose = np.where(long_, b['c'][idx], -b['c'][idx])
    mclose[bad] = np.inf
    np.minimum.accumulate(mclose, axis=1, out=mclose)
    return mlow, mclose


def compute_interactions(trades: pd.DataFrame, b: dict, lv: dict, windows=WINDOWS, ks=KS,
                         detail_w: int = DEFAULT_W):
    """Level interactions for every trade under one convention.

    Returns dict with
      codes[(W, k)] : int8 (N, len(LEVELS)) interaction code per level (see CATS)
      L             : (N, n_lv) level price in the trade's mirrored space (+L long, -L short), nan = na
      dist_atr      : (N, n_lv) (close' - L') / ATR at the signal: > 0 level on the supportive side
      lowx_atr      : (N, n_lv) (min low' in the detail window - L') / ATR (nan if na/opp/empty)
      closex_atr    : (N, n_lv) same for the lowest close
    """
    s = trades['sig'].to_numpy(np.int64)
    a = trades['arm'].to_numpy(np.int64)
    d = trades['dir'].to_numpy(np.float64)
    atr = trades['atr_sig'].to_numpy(np.float64)
    close_d = d * trades['sig_c'].to_numpy(np.float64)
    N, nL = len(s), len(LEVELS)
    mlow, mclose = _window_minima(trades, b, max(windows))
    rows = np.arange(N)

    L = np.full((N, nL), np.nan)
    codes = {(w, k): np.zeros((N, nL), np.int8) for w in windows for k in ks}
    dist = np.full((N, nL), np.nan, np.float32)
    lowx = np.full((N, nL), np.nan, np.float32)
    closex = np.full((N, nL), np.nan, np.float32)
    for li, name in enumerate(LEVELS):
        val, avail, int_from = lv[name]
        v = d * val[s]
        na = ~np.isfinite(v) | (avail[s] > s)
        opp = ~na & (close_d < v)
        L[:, li] = np.where(na, np.nan, v)
        dist[:, li] = np.where(na, np.nan, (close_d - v) / atr)
        for w in windows:
            start = np.maximum(np.maximum(a - w, int_from[s]), 0)
            j = s - start
            empty = j < 0
            jj = np.clip(j, 0, mlow.shape[1] - 1)
            lo = np.where(empty, np.inf, mlow[rows, jj])
            cl = np.where(empty, np.inf, mclose[rows, jj])
            if w == detail_w:
                sup = ~na & ~opp & ~empty
                lowx[:, li] = np.where(sup, (lo - v) / atr, np.nan)
                closex[:, li] = np.where(sup, (cl - v) / atr, np.nan)
            for k in ks:
                tol = k * atr
                c = np.where(cl < v - tol, RECLAIM,
                             np.where(lo < v - tol, SWEEP,
                                      np.where(lo <= v + tol, BOUNCE, NONE)))
                c = np.where(opp, OPP, c)
                c = np.where(na, NA, c)
                codes[(w, k)][:, li] = c
    return dict(codes=codes, L=L, dist_atr=dist, lowx_atr=lowx, closex_atr=closex)


def strongest(codes: np.ndarray, cols=None) -> np.ndarray:
    """Strongest interaction across the given level columns: max code if any >= BOUNCE, else NONE
    when at least one level is known, else NA."""
    c = codes if cols is None else codes[:, cols]
    mx = c.max(axis=1)
    known = (c != NA).any(axis=1)
    return np.where(mx >= BOUNCE, mx, np.where(known, NONE, NA)).astype(np.int8)


def as_cat(code: np.ndarray) -> pd.Categorical:
    return pd.Categorical.from_codes(code.astype(np.int8), categories=list(CATS))


def trade_geometry(trades: pd.DataFrame):
    """Entry, candle_b10 stop and risk in mirrored space, as known at the signal close."""
    d = trades['dir'].to_numpy(np.float64)
    atr = trades['atr_sig'].to_numpy(np.float64)
    entry = d * trades['entry_level'].to_numpy(np.float64)
    low_sig = np.where(d > 0, trades['sig_l'].to_numpy(), -trades['sig_h'].to_numpy())
    stop_b10 = low_sig - 0.10 * atr
    return entry, stop_b10, entry - stop_b10, atr


def load_all():
    """m1, 3m bars and the universe (trades, outcomes)."""
    m1 = E.load_m1()
    b = E.make_bars(m1, 3)
    trades, outcomes = E.load_universe(3, 10)
    return m1, b, trades, outcomes
