"""
Shared backtest engine for the gold (XAU/USD) 10-EMA pullback study.

Every script in this study imports from here, so entries, stops and max-R are measured the same
way everywhere. SPEC.md is the plain-English definition of what this implements.

Conventions
- Prices: Dukascopy BID 1-minute bars (backtester/public/data/GOLD_DUKA/<year>.csv, stored in UTC).
- Time: epoch seconds (UTC) internally; anything user-facing is Europe/London (GMT/BST aware).
- Sessions ("trading days") are carried on every 1m bar in two conventions (int day numbers,
  i.e. days since 1970-01-01 of the session's date):
    sess_ny  : the gold session that closes 17:00 America/New_York (22:00 London most of the year)
    sess_ldn : the London calendar date, with Sunday-evening bars folded into Monday
- Longs are simulated directly. Shorts are simulated as longs on a price-mirrored series
  (every price negated, high<->low swapped), so both sides share one code path.
"""
from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT.parent.parent / 'public' / 'data' / 'GOLD_DUKA'
CACHE_DIR = ROOT / 'cache'
OUT_DIR = ROOT / 'output'

LONDON = 'Europe/London'
NEW_YORK = 'America/New_York'

# In-sample = fills before this London date; out-of-sample (held out for validation) = on/after.
OOS_START = pd.Timestamp('2025-01-01', tz=LONDON)
OOS_START_TS = int(OOS_START.timestamp())

# Horizons (minutes) at which max-R is measured, plus end of session ("eod").
HORIZONS_MIN = (15, 30, 60, 120, 240, 480)
HORIZON_KEYS = tuple(str(h) for h in HORIZONS_MIN) + ('eod',)
R_TARGETS = (0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0)
MAX_R_CAP = 20.0   # same cap as the app's potentialMaxRR (src/utils/tradeCalculations.ts)

MODES = ('fixed', 'trail', 'next')
STOP_TYPES = ('candle', 'candle_b10', 'pivot', 'leg', 'atr10', 'atr15')

_EPOCH = pd.Timestamp('1970-01-01', tz='UTC')


# ---------------------------------------------------------------------------
# 1-minute data
# ---------------------------------------------------------------------------

def _tz_offset_s(ts_utc: pd.Series, zone: str) -> np.ndarray:
    """UTC offset (seconds) the zone observes at each instant — DST-aware."""
    local = ts_utc.dt.tz_convert(zone).dt.tz_localize(None)
    return ((local - ts_utc.dt.tz_localize(None)) // pd.Timedelta(seconds=1)).to_numpy(np.int64)


def _build_m1() -> dict[str, np.ndarray]:
    frames = []
    for p in sorted(DATA_DIR.glob('*.csv')):
        if p.stem.isdigit():
            frames.append(pd.read_csv(p, usecols=['Date', 'Open', 'High', 'Low', 'Close', 'Volume']))
    df = pd.concat(frames, ignore_index=True)
    ts = pd.to_datetime(df['Date'], utc=True, format='ISO8601')
    df = df.assign(_ts=ts).drop_duplicates('_ts', keep='last').sort_values('_ts').reset_index(drop=True)
    ts = df['_ts']

    t = ((ts - _EPOCH) // pd.Timedelta(seconds=1)).to_numpy(np.int64)
    lon_local = t + _tz_offset_s(ts, LONDON)
    ny_local = t + _tz_offset_s(ts, NEW_YORK)

    lon_day = lon_local // 86400
    lon_dow = (lon_day + 3) % 7                      # 1970-01-01 was a Thursday; Monday = 0
    sess_ldn = np.where(lon_dow == 6, lon_day + 1, lon_day)   # Sunday evening -> Monday
    sess_ny = (ny_local + 7 * 3600) // 86400         # 17:00 NY close becomes midnight

    # Last 1m index of each NY session (sessions are contiguous because the data is time-sorted).
    change = np.flatnonzero(np.diff(sess_ny) != 0)
    ends = np.r_[change, len(t) - 1]
    run_id = np.r_[0, np.cumsum(np.diff(sess_ny) != 0)]
    sess_end_idx = ends[run_id]

    return {
        'ts': t,
        'o': df['Open'].to_numpy(np.float64),
        'h': df['High'].to_numpy(np.float64),
        'l': df['Low'].to_numpy(np.float64),
        'c': df['Close'].to_numpy(np.float64),
        'v': df['Volume'].to_numpy(np.float64),
        'lon_off': (lon_local - t).astype(np.int32),
        'lon_min': ((lon_local % 86400) // 60).astype(np.int16),
        'lon_dow': lon_dow.astype(np.int8),
        'lon_day': lon_day.astype(np.int32),
        'sess_ldn': sess_ldn.astype(np.int32),
        'sess_ny': sess_ny.astype(np.int32),
        'sess_end_idx': sess_end_idx.astype(np.int64),
    }


def load_m1(rebuild: bool = False) -> dict[str, np.ndarray]:
    """All 1-minute bars as numpy arrays (see _build_m1 for the keys). Cached in cache/m1.npz."""
    path = CACHE_DIR / 'm1.npz'
    newest_csv = max(p.stat().st_mtime for p in DATA_DIR.glob('*.csv'))
    if not rebuild and path.exists() and path.stat().st_mtime > newest_csv:
        with np.load(path) as z:
            return {k: z[k] for k in z.files}
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    m1 = _build_m1()
    np.savez(path, **m1)
    return m1


# ---------------------------------------------------------------------------
# Higher-timeframe bars and indicators
# ---------------------------------------------------------------------------

def make_bars(m1: dict, tf_min: int) -> dict[str, np.ndarray]:
    """Clock-aligned OHLC bars of tf_min minutes built from the 1m bars.

    i0/i1 give each bar's 1m rows as the half-open range [i0, i1), so a bar is complete — and its
    close known — once 1m row i1-1 has closed. `ts` is the bar's open time (epoch s, UTC).
    """
    bucket = m1['ts'] // (tf_min * 60)
    i0 = np.flatnonzero(np.r_[True, bucket[1:] != bucket[:-1]])
    i1 = np.r_[i0[1:], len(bucket)]
    return {
        'tf': np.int64(tf_min),
        'ts': bucket[i0] * tf_min * 60,
        'o': m1['o'][i0],
        'h': np.maximum.reduceat(m1['h'], i0),
        'l': np.minimum.reduceat(m1['l'], i0),
        'c': m1['c'][i1 - 1],
        'v': np.add.reduceat(m1['v'], i0),
        'i0': i0,
        'i1': i1,
        'sess_ny': m1['sess_ny'][i0],
        'sess_ldn': m1['sess_ldn'][i0],
        'lon_min': m1['lon_min'][i0],
    }


def ema(x: np.ndarray, n: int) -> np.ndarray:
    """EMA exactly as TradingView's ta.ema: alpha = 2/(n+1), seeded with the SMA of the first n."""
    out = np.full(len(x), np.nan)
    if len(x) < n:
        return out
    seed = np.r_[x[:n].mean(), x[n:]]
    out[n - 1:] = pd.Series(seed).ewm(alpha=2.0 / (n + 1), adjust=False).mean().to_numpy()
    return out


def rma(x: np.ndarray, n: int) -> np.ndarray:
    """Wilder's moving average (TradingView ta.rma), seeded with the SMA of the first n."""
    out = np.full(len(x), np.nan)
    if len(x) < n:
        return out
    seed = np.r_[x[:n].mean(), x[n:]]
    out[n - 1:] = pd.Series(seed).ewm(alpha=1.0 / n, adjust=False).mean().to_numpy()
    return out


def atr(bars: dict, n: int = 14) -> np.ndarray:
    """Wilder ATR (TradingView ta.atr)."""
    h, l, c = bars['h'], bars['l'], bars['c']
    prev_c = np.r_[c[0], c[:-1]]
    tr = np.maximum(h - l, np.maximum(np.abs(h - prev_c), np.abs(l - prev_c)))
    return rma(tr, n)


# ---------------------------------------------------------------------------
# Mirroring: shorts are simulated as longs on negated prices
# ---------------------------------------------------------------------------

def mirror_bars(b: dict) -> dict:
    out = dict(b)
    out['o'], out['c'] = -b['o'], -b['c']
    out['h'], out['l'] = -b['l'], -b['h']
    if 'ema' in b:
        out['ema'] = -b['ema']
    return out


def mirror_m1(m1: dict) -> dict:
    out = dict(m1)
    out['o'], out['c'] = -m1['o'], -m1['c']
    out['h'], out['l'] = -m1['l'], -m1['h']
    return out


# ---------------------------------------------------------------------------
# Setup detection + pending breakout order (long side; shorts via mirroring)
# ---------------------------------------------------------------------------

@dataclass
class _Pending:
    entry: float        # buy-stop level (signal candle high)
    inval: float        # cancel if price trades at/below this before filling (nan = no such rule)
    sig: int            # bar whose high is the current entry level
    first_sig: int      # the first signal of this leg (differs from sig only in trail mode)
    arm: int            # most recent bar that closed below the EMA before the signal (leg start)


def find_fills(b: dict, m1: dict, mode: str) -> list[tuple]:
    """Long-side 10-EMA pullback breakouts.

    Arming: a bar closing below the EMA arms the long side ("first" resets on every such close).
    Signal: the first bearish bar (close < open) that closes above the EMA after arming.
    Order: buy stop at the signal bar's high, live from the first 1m bar after the signal closes.
      fixed : stays at the first signal's high; cancelled on a close below the EMA, or if price
              trades at/below the signal bar's low before filling
      trail : each later bearish bar that still closes above the EMA (and did not fill) moves the
              order down to its own high; cancelled on a close below the EMA
      next  : live for the single bar after the signal only
    Every mode cancels at the end of the NY session. After a fill or cancel the side stays
    disarmed until price closes below the EMA again.

    Fills are resolved on 1m bars: a fill needs a 1m high strictly above the order level and is
    priced at max(level, 1m open) to account for gaps. If one 1m bar both fills and breaks the
    invalidation level the fill wins (the outcome simulation then counts it as stopped).

    Returns tuples (fill_k, fill_px, entry_level, sig, first_sig, arm, fill_bar).
    """
    if mode not in MODES:
        raise ValueError(mode)
    o, h, l, c, e = b['o'], b['h'], b['l'], b['c'], b['ema']
    i0, i1, sess = b['i0'], b['i1'], b['sess_ny']
    mh, ml, mo = m1['h'], m1['l'], m1['o']
    n = len(c)
    last_of_session = np.r_[sess[1:] != sess[:-1], True]

    fills = []
    armed = False
    arm_idx = -1
    pend: _Pending | None = None
    for i in range(n):
        ei = e[i]
        if ei != ei:            # EMA warm-up (nan)
            continue

        # 1) a pending order is live during bar i -> resolve on its 1m bars
        if pend is not None:
            lvl, inval = pend.entry, pend.inval
            for k in range(i0[i], i1[i]):
                if mh[k] > lvl:
                    fp = mo[k] if mo[k] > lvl else lvl
                    fills.append((k, fp, lvl, pend.sig, pend.first_sig, pend.arm, i))
                    pend = None
                    break
                if ml[k] <= inval:          # nan compares False -> never for trail
                    pend = None
                    break

        # 2) bar i has closed: state updates
        ci = c[i]
        if ci < ei:
            pend = None                     # close below the EMA cancels and re-arms
            armed = True
            arm_idx = i
            continue
        if pend is not None:
            if mode == 'next':
                pend = None
            elif mode == 'trail' and ci < o[i]:
                pend.entry, pend.sig = h[i], i
            if pend is not None and last_of_session[i]:
                pend = None

        # 3) new signal at bar i's close
        if armed and pend is None and ci < o[i] and ci > ei:
            armed = False
            if not last_of_session[i]:
                # only `fixed` cancels on a trade through the signal low; `next` is simply live
                # for one candle (SPEC) and `trail` re-anchors instead
                pend = _Pending(entry=h[i], inval=(l[i] if mode == 'fixed' else np.nan),
                                sig=i, first_sig=i, arm=arm_idx)
    return fills


# ---------------------------------------------------------------------------
# Stops
# ---------------------------------------------------------------------------

def pivot_lows(l: np.ndarray, k: int = 2) -> np.ndarray:
    """Indices of confirmed swing lows: l[j] <= the k bars before and < the k bars after.
    A pivot at j is only known once bar j+k has closed."""
    n = len(l)
    ok = np.ones(n, dtype=bool)
    ok[:k] = False
    ok[n - k:] = False
    for d in range(1, k + 1):
        ok[d:] &= l[d:] <= l[:-d]
        ok[:-d] &= l[:-d] < l[d:]
    return np.flatnonzero(ok)


def compute_stops(b: dict, fills: pd.DataFrame, atr_arr: np.ndarray, pivots: np.ndarray,
                  pivot_lookback: int = 40, k: int = 2) -> dict[str, np.ndarray]:
    """Stop prices (long side / mirrored space) for each fill, one array per STOP_TYPES entry.

    candle     : low of the signal bar (the bar whose high was the entry level)
    candle_b10 : candle - 0.10 x ATR14
    pivot      : most recent confirmed 3m swing low at/below the signal low, within
                 `pivot_lookback` bars (confirmed by the signal bar's close); falls back to candle
    leg        : lowest low from the arming bar through the signal bar (the reversal swing low)
    atr10/15   : fill price - 1.0 / 1.5 x ATR14
    ATR is taken at the signal bar.
    """
    l = b['l']
    sig = fills['sig'].to_numpy()
    arm = fills['arm'].to_numpy()
    fp = fills['fill_px'].to_numpy()
    a = atr_arr[sig]
    candle = l[sig]

    pivot = candle.copy()
    for t in range(len(sig)):
        s = sig[t]
        m = np.searchsorted(pivots, s - k, side='right') - 1
        while m >= 0 and pivots[m] >= s - pivot_lookback:
            j = pivots[m]
            if l[j] <= candle[t]:
                pivot[t] = l[j]
                break
            m -= 1

    leg = np.array([l[arm[t]:sig[t] + 1].min() for t in range(len(sig))])
    return {
        'candle': candle,
        'candle_b10': candle - 0.10 * a,
        'pivot': pivot,
        'leg': leg,
        'atr10': fp - 1.0 * a,
        'atr15': fp - 1.5 * a,
    }


# ---------------------------------------------------------------------------
# Outcome simulation on 1m bars (long side / mirrored space)
# ---------------------------------------------------------------------------

OUTCOME_COLS = (
    ['mfe_' + hk for hk in HORIZON_KEYS]
    + ['stopped_' + hk for hk in HORIZON_KEYS]
    + ['rclose_' + hk for hk in HORIZON_KEYS]
    + ['t_stop', 't_max', 'mae_eod', 'r_stop', 'amb_fill']
    + ['t_%gR' % x for x in R_TARGETS]
)


def simulate_outcomes(m1: dict, fill_k: np.ndarray, fill_px: np.ndarray,
                      stops: np.ndarray) -> np.ndarray:
    """Path statistics for trades entered at 1m row fill_k at fill_px with the given stops.

    Shapes: fill_k, fill_px -> (N,); stops -> (N, S). Returns float32 (N, S, len(OUTCOME_COLS)).
    Long side / mirrored space: pass mirror_m1(m1) and mirrored prices for shorts.

    Conservative intrabar rules, because a 1m bar's high/low order is unknown:
      - a bar whose low reaches the stop counts as a stop and its high is ignored,
      - so a fill bar that also touches the stop is a full loss with MFE 0 (flag amb_fill = 1).
    Measurement runs to the close of the NY session the fill belongs to ("eod").
      mfe_<h>     : max favourable excursion (R) before the stop, within h minutes; capped at 20
      stopped_<h> : 1 if stopped within h minutes
      rclose_<h>  : R at h minutes (the stop's R if stopped, else mark-to-market at that bar's close)
      t_stop      : minutes from fill to the stop bar (nan if not stopped by eod)
      t_max       : minutes from fill to the bar that set the eod max (before the stop)
      mae_eod     : max adverse excursion (R) before the stop / eod (1.0+ when stopped)
      r_stop      : R realised if stopped (<= -1 when price gapped through the stop)
      t_<x>R      : minutes until price first reached +xR before the stop (nan if never)
    """
    ts_all, h_all, l_all, c_all, o_all = m1['ts'], m1['h'], m1['l'], m1['c'], m1['o']
    end_idx = m1['sess_end_idx']
    hz = np.asarray(HORIZONS_MIN, dtype=np.int64) * 60
    xr = np.asarray(R_TARGETS)
    nH = len(HORIZON_KEYS)
    N, S = stops.shape
    out = np.full((N, S, len(OUTCOME_COLS)), np.nan, dtype=np.float32)

    for t in range(N):
        k0 = int(fill_k[t])
        k1 = int(end_idx[k0]) + 1
        E = float(fill_px[t])
        st = stops[t]
        risk = E - st
        bad = ~(risk > 0)
        risk = np.where(bad, np.nan, risk)

        h = h_all[k0:k1]
        l = l_all[k0:k1]
        ts = ts_all[k0:k1]
        n = k1 - k0
        cm = np.maximum.accumulate(h)
        lm = np.minimum.accumulate(l)

        sk = np.searchsorted(-lm, -st, side='left')            # first bar with low <= stop
        hk = np.r_[np.searchsorted(ts, ts[0] + hz, side='left'), n]
        end = np.minimum(sk[:, None], hk[None, :])             # bars [0, end) are pre-stop
        pos = end > 0
        mfe_px = np.where(pos, cm[np.maximum(end - 1, 0)], E)
        mfe = np.minimum((mfe_px - E) / risk[:, None], MAX_R_CAP)
        stopped = sk[:, None] < hk[None, :]

        stopped_any = sk < n
        sk_c = np.minimum(sk, n - 1)
        exit_px = np.minimum(st, o_all[k0 + sk_c])
        exit_px = np.where(sk == 0, st, exit_px)               # fill bar: at the stop
        r_stop = np.where(stopped_any, (exit_px - E) / risk, np.nan)
        mtm = (c_all[k0 + hk - 1][None, :] - E) / risk[:, None]
        rclose = np.where(stopped, r_stop[:, None], mtm)

        eod_end = end[:, -1]
        jmax = np.searchsorted(cm, mfe_px[:, -1], side='left')
        t_max = np.where(eod_end > 0, (ts[np.minimum(jmax, n - 1)] - ts[0]) / 60.0, 0.0)
        t_stop = np.where(stopped_any, (ts[sk_c] - ts[0]) / 60.0, np.nan)
        mae_px = np.where(eod_end > 0, lm[np.maximum(eod_end - 1, 0)], E)
        mae = np.where(stopped_any, np.maximum((E - exit_px) / risk, 1.0), (E - mae_px) / risk)

        tgt = E + xr[None, :] * risk[:, None]                  # (S, X)
        jt = np.searchsorted(cm, tgt.ravel(), side='left').reshape(tgt.shape)
        reached = jt < sk[:, None]
        t_x = np.where(reached, (ts[np.minimum(jt, n - 1)] - ts[0]) / 60.0, np.nan)

        row = out[t]
        row[:, 0:nH] = mfe
        row[:, nH:2 * nH] = stopped
        row[:, 2 * nH:3 * nH] = rclose
        row[:, 3 * nH + 0] = t_stop
        row[:, 3 * nH + 1] = t_max
        row[:, 3 * nH + 2] = mae
        row[:, 3 * nH + 3] = r_stop
        row[:, 3 * nH + 4] = (sk == 0)
        row[:, 3 * nH + 5:] = t_x
        if bad.any():
            row[bad, :] = np.nan
    return out


# ---------------------------------------------------------------------------
# Universe: every fill for a (timeframe, EMA) with all stop types
# ---------------------------------------------------------------------------

def partial_last_session(m1: dict) -> int | None:
    """sess_ny of the final session if the data stops more than an hour before its 17:00 New York
    close (a mid-session data update), else None. Trades in it can't be measured to eod."""
    last = int(m1['sess_ny'][-1])
    day = pd.Timestamp(last * 86400, unit='s').strftime('%Y-%m-%d')
    close = pd.Timestamp(f'{day} 17:00', tz=NEW_YORK).timestamp()
    return last if m1['ts'][-1] + 60 < close - 3600 else None


def _slot30(lon_min: np.ndarray) -> np.ndarray:
    m = (lon_min // 30) * 30
    return np.array(['%02d:%02d' % (x // 60, x % 60) for x in m])


def build_universe(tf_min: int = 3, ema_n: int = 10, modes=MODES, m1: dict | None = None,
                   verbose: bool = True) -> tuple[pd.DataFrame, pd.DataFrame]:
    """All fills for every mode and both directions, plus outcomes for every stop type.

    Returns (trades, outcomes):
      trades   : one row per fill, keyed by trade_id
      outcomes : one row per (trade_id, stop_type) with OUTCOME_COLS
    """
    t0 = time.time()
    m1 = m1 if m1 is not None else load_m1()
    b = make_bars(m1, tf_min)
    b['ema'] = ema(b['c'], ema_n)
    b_atr = atr(b, 14)
    sides = {1: (b, m1, b_atr), -1: (mirror_bars(b), mirror_m1(m1), b_atr)}

    partial = partial_last_session(m1)
    trade_frames, outcome_frames = [], []
    for d, (bb, mm, a) in sides.items():
        piv = pivot_lows(bb['l'], 2)
        for mode in modes:
            raw = find_fills(bb, mm, mode)
            if partial is not None:
                raw = [r for r in raw if m1['sess_ny'][r[0]] != partial]
            if not raw:
                continue
            f = pd.DataFrame(raw, columns=['fill_k', 'fill_px', 'entry_level', 'sig', 'first_sig',
                                           'arm', 'fill_bar'])
            stops = compute_stops(bb, f, a, piv)
            stop_mat = np.column_stack([stops[s] for s in STOP_TYPES])
            res = simulate_outcomes(mm, f['fill_k'].to_numpy(), f['fill_px'].to_numpy(), stop_mat)

            sig = f['sig'].to_numpy()
            fk = f['fill_k'].to_numpy()
            fill_ts = m1['ts'][fk]
            tag = 'L' if d == 1 else 'S'
            tr = pd.DataFrame({
                'trade_id': ['%dm%d-%s-%s-%d' % (tf_min, ema_n, mode, tag, x) for x in fill_ts],
                'tf': tf_min, 'ema_n': ema_n, 'mode': mode, 'dir': d,
                'sig': sig, 'first_sig': f['first_sig'].to_numpy(), 'arm': f['arm'].to_numpy(),
                'fill_bar': f['fill_bar'].to_numpy(), 'fill_k': fk,
                'sig_ts': b['ts'][sig], 'fill_ts': fill_ts,
                # real (un-mirrored) prices
                'entry_level': d * f['entry_level'].to_numpy(),
                'fill_px': d * f['fill_px'].to_numpy(),
                'sig_o': b['o'][sig], 'sig_h': b['h'][sig], 'sig_l': b['l'][sig], 'sig_c': b['c'][sig],
                'ema_sig': b['ema'][sig], 'atr_sig': a[sig],
            })
            # slippage from gapping through the order level: always >= 0 and against the trade
            tr['gap_slip'] = d * (tr['fill_px'] - tr['entry_level'])
            # direction-adjusted descriptors (positive = in the trade's favour)
            rng = (tr['sig_h'] - tr['sig_l']).to_numpy()
            tr['sig_range_atr'] = rng / tr['atr_sig']
            tr['sig_body_frac'] = np.where(rng > 0, np.abs(tr['sig_c'] - tr['sig_o']) / np.where(rng > 0, rng, 1), 0)
            tr['close_ema_atr'] = d * (tr['sig_c'] - tr['ema_sig']) / tr['atr_sig']
            prev = np.maximum(sig - 5, 0)
            tr['ema_slope_atr'] = d * (b['ema'][sig] - b['ema'][prev]) / tr['atr_sig']
            tr['leg_bars'] = sig - tr['arm'].to_numpy()
            tr['pend_bars'] = tr['fill_bar'].to_numpy() - sig
            tr['lon_min'] = m1['lon_min'][fk].astype(int)
            tr['lon_dow'] = m1['lon_dow'][fk].astype(int)
            tr['slot30'] = _slot30(tr['lon_min'].to_numpy())
            tr['sess_ny'] = m1['sess_ny'][fk]
            tr['sess_ldn'] = m1['sess_ldn'][fk]
            tr['is_oos'] = fill_ts >= OOS_START_TS
            trade_frames.append(tr)

            for si, s in enumerate(STOP_TYPES):
                oc = pd.DataFrame(res[:, si, :], columns=OUTCOME_COLS)
                oc.insert(0, 'trade_id', tr['trade_id'].to_numpy())
                oc.insert(1, 'stop_type', s)
                oc.insert(2, 'stop_px', d * stops[s])
                oc.insert(3, 'risk', f['fill_px'].to_numpy() - stops[s])
                oc.insert(4, 'risk_atr', oc['risk'].to_numpy() / a[sig])
                outcome_frames.append(oc)
            if verbose:
                print(f'  {tf_min}m ema{ema_n} {mode:5s} {tag}: {len(tr):6d} fills '
                      f'({time.time() - t0:.0f}s)', flush=True)

    trades = pd.concat(trade_frames, ignore_index=True).sort_values('fill_ts', kind='stable')
    trades['fill_lon'] = (pd.to_datetime(trades['fill_ts'], unit='s', utc=True)
                          .dt.tz_convert(LONDON).dt.strftime('%Y-%m-%d %H:%M'))
    trades['year'] = trades['fill_lon'].str[:4].astype(int)
    outcomes = pd.concat(outcome_frames, ignore_index=True)
    outcomes['stop_type'] = outcomes['stop_type'].astype('category')
    return trades.reset_index(drop=True), outcomes


def universe_path(tf_min: int = 3, ema_n: int = 10) -> Path:
    return OUT_DIR / f'universe_{tf_min}m_ema{ema_n}.pkl'


def save_universe(trades: pd.DataFrame, outcomes: pd.DataFrame, tf_min: int, ema_n: int) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    p = universe_path(tf_min, ema_n)
    pd.to_pickle({'trades': trades, 'outcomes': outcomes}, p)
    return p


def load_universe(tf_min: int = 3, ema_n: int = 10) -> tuple[pd.DataFrame, pd.DataFrame]:
    u = pd.read_pickle(universe_path(tf_min, ema_n))
    return u['trades'], u['outcomes']


def view(trades: pd.DataFrame, outcomes: pd.DataFrame, stop_type: str = 'candle',
         mode: str | None = 'fixed') -> pd.DataFrame:
    """Trades joined with the outcomes of one stop type (optionally one mode)."""
    t = trades if mode is None else trades[trades['mode'] == mode]
    o = outcomes[outcomes['stop_type'] == stop_type].drop(columns='stop_type')
    return t.merge(o, on='trade_id', how='inner')


# ---------------------------------------------------------------------------
# Evaluation helpers shared by every analysis
# ---------------------------------------------------------------------------

def tp_outcome_r(df: pd.DataFrame, tp: float, horizon: str = 'eod', spread: float = 0.0) -> np.ndarray:
    """Per-trade R for a fixed take-profit at `tp` R, exiting at `horizon` if neither hit.
    Spread is charged once per trade, converted to R by each trade's risk."""
    hit = df['mfe_' + horizon].to_numpy() >= tp
    r = np.where(hit, tp, df['rclose_' + horizon].to_numpy())
    return r - spread / df['risk'].to_numpy()


def summarize(df: pd.DataFrame, tps=(1.0, 1.5, 2.0, 3.0), horizon: str = 'eod',
              spread: float = 0.0) -> dict:
    """Headline stats for a set of trades: count, hit-rate curve and expectancy per TP."""
    n = len(df)
    out = {'n': n}
    if n == 0:
        return out
    mfe = df['mfe_' + horizon].to_numpy()
    out['median_maxR'] = float(np.nanmedian(mfe))
    for tp in tps:
        r = tp_outcome_r(df, tp, horizon, spread)
        out[f'hit_{tp:g}R'] = float(np.mean(mfe >= tp))
        out[f'exp_{tp:g}R'] = float(np.nanmean(r))
    return out
