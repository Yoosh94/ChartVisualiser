"""
Time-of-day, day-of-week, year and volatility-regime features for every trade in
output/universe_3m_ema10.pkl (all modes, both directions).

  python agents/timing/build_features.py        # -> features/timing.pkl

Lookahead:
- Signal-side columns (time_sig_*, time_vol_*, time_range_*, time_asia_*, time_tod_activity) use
  only bars up to and including the signal candle, and baselines use strictly earlier sessions
  (a 20-session rolling median shifted by one session).
- Fill-side columns (time_slot30/60, time_window, time_in_focus, time_ny_min, time_mins_to_eod)
  describe when the resting order filled. Filtering on them is a rule like "only let the order
  work 06:00-10:00", which needs no future information either.
- Tercile cut points come from in-sample fixed-mode trades only and are stored in df.attrs.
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
from _memutil import mem  # noqa: E402

OUT_PATH = ROOT / 'features' / 'timing.pkl'
BASE_SESSIONS = 20      # sessions in each same-time-of-day baseline
BASE_MIN_OBS = 10       # minimum non-missing sessions for a baseline
N_COLS_3M = 1440 // 3   # 3m clock slots per London day

# Named fill-time windows on the London clock. Asia wraps midnight and includes 22:00-23:00, which
# only trades in the US/UK DST-mismatch weeks, when it is the first hour of the session.
WINDOWS = (
    ('asia_2200_0600', 1320, 360),
    ('ldn_0600_1000', 360, 600),
    ('ldn_1000_1300', 600, 780),
    ('ny_1300_1700', 780, 1020),
    ('ny_1700_2200', 1020, 1320),
)
FOCUS = (360, 600)
DOW_NAMES = ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')


def slot_labels(step: int) -> list[str]:
    """Slot labels in session order (22:00 first) for a step of `step` minutes."""
    mins = [(1320 + k * step) % 1440 for k in range(1440 // step)]
    return ['%02d:%02d' % (m // 60, m % 60) for m in mins]


def slot_of(lon_min: np.ndarray, step: int) -> pd.Categorical:
    m = (lon_min // step) * step
    lab = np.array(['%02d:%02d' % (x // 60, x % 60) for x in range(0, 1440, step)])
    return pd.Categorical(lab[m // step], categories=slot_labels(step), ordered=True)


def window_of(lon_min: np.ndarray) -> pd.Categorical:
    out = np.empty(len(lon_min), dtype=object)
    for name, a, b in WINDOWS:
        m = ((lon_min >= a) & (lon_min < b)) if a < b else ((lon_min >= a) | (lon_min < b))
        out[m] = name
    return pd.Categorical(out, categories=[w[0] for w in WINDOWS], ordered=True)


def tod_baseline(values: np.ndarray, sess: np.ndarray, col: np.ndarray,
                 n_cols: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Median of `values` at the same time-of-day column over the previous BASE_SESSIONS sessions
    (the current session excluded). Returns (baseline per input row, session x slot baseline
    matrix, row index of each input)."""
    rows, r = np.unique(sess, return_inverse=True)
    mat = np.full((len(rows), n_cols), np.nan)
    mat[r, col] = values
    base = (pd.DataFrame(mat).rolling(BASE_SESSIONS, min_periods=BASE_MIN_OBS).median()
            .shift(1).to_numpy())
    return base[r, col], base, r


def terciles(x: np.ndarray, ref: np.ndarray, labels: tuple[str, str, str]) -> tuple[pd.Categorical, list]:
    q = np.nanquantile(ref, [1 / 3, 2 / 3])
    cat = pd.cut(x, [-np.inf, q[0], q[1], np.inf], labels=list(labels))
    return pd.Categorical(cat, categories=list(labels), ordered=True), [float(q[0]), float(q[1])]


def bar_features(m1: dict) -> dict[str, np.ndarray]:
    """Per-3m-bar volatility context (index = 3m bar index, the universe's `sig` space)."""
    b = E.make_bars(m1, 3)
    a = E.atr(b, 14)
    col = (((b['ts'] + m1['lon_off'][b['i0']]) % 86400) // 180).astype(np.int64)
    sess = b['sess_ny']
    assert not pd.DataFrame({'s': sess, 'c': col}).duplicated().any(), 'two 3m bars share a slot'

    atr_base, atr_base_mat, r = tod_baseline(a, sess, col, N_COLS_3M)
    # how active this time of day normally is: slot baseline / median slot baseline of the session
    row_med = np.nanmedian(atr_base_mat, axis=1)
    tod_activity = atr_base / row_med[r]

    g = pd.DataFrame({'s': sess, 'h': b['h'], 'l': b['l']}).groupby('s', sort=False)
    rng_sofar = (g['h'].cummax() - g['l'].cummin()).to_numpy()
    rng_base, _, _ = tod_baseline(rng_sofar, sess, col, N_COLS_3M)

    back = np.maximum(np.arange(len(a)) - 20, 0)
    return {
        'col': col, 'sess': sess, 'atr': a, 'atr_base': atr_base, 'tod_activity': tod_activity,
        'atr_chg_1h': a / a[back], 'rng_sofar': rng_sofar, 'rng_base': rng_base,
        'close': b['c'], 'lon_min': b['lon_min'],
    }


def asia_ranges(m1: dict) -> pd.DataFrame:
    """Per NY session: range of the bars before 06:00 London (session open -> 06:00) and its
    trailing 20-session median (earlier sessions only)."""
    lm = m1['lon_min']
    pre = (lm < 360) | (lm >= 1320)
    g = pd.DataFrame({'s': m1['sess_ny'][pre], 'h': m1['h'][pre], 'l': m1['l'][pre]}).groupby('s')
    rng = (g['h'].max() - g['l'].min()).sort_index()
    base = rng.rolling(BASE_SESSIONS, min_periods=BASE_MIN_OBS).median().shift(1)
    return pd.DataFrame({'asia_range': rng, 'asia_base': base})


def self_check(bf: dict, n: int = 300, seed: int = 3) -> None:
    """Recompute a sample of baselines naively (previous 20 sessions, same slot) and compare."""
    rng = np.random.default_rng(seed)
    sess_rows = np.unique(bf['sess'])
    key = pd.Series(np.arange(len(bf['sess'])), index=pd.MultiIndex.from_arrays([bf['sess'], bf['col']]))
    bad = 0
    for i in rng.integers(5000, len(bf['sess']), n):
        s, c = bf['sess'][i], bf['col'][i]
        k = np.searchsorted(sess_rows, s)
        prev = sess_rows[max(k - BASE_SESSIONS, 0):k]
        vals = [bf['atr'][key[(p, c)]] for p in prev if (p, c) in key.index]
        exp = np.median(vals) if len(vals) >= BASE_MIN_OBS else np.nan
        got = bf['atr_base'][i]
        if not ((np.isnan(exp) and np.isnan(got)) or abs(exp - got) < 1e-9):
            bad += 1
    print(f'baseline self-check: {n} sampled bars, {bad} mismatches', flush=True)
    assert bad == 0


def build() -> pd.DataFrame:
    t0 = time.time()
    m1 = E.load_m1()
    trades, _ = E.load_universe(3, 10)
    trades = trades[['trade_id', 'mode', 'dir', 'sig', 'fill_k', 'fill_ts', 'atr_sig', 'lon_min',
                     'sess_ny', 'sess_ldn', 'is_oos', 'year']].copy()
    print(f'loaded {len(trades):,} trades ({time.time() - t0:.1f}s, {mem()})', flush=True)

    bf = bar_features(m1)
    self_check(bf)
    sig = trades['sig'].to_numpy()
    fk = trades['fill_k'].to_numpy()
    assert np.allclose(bf['atr'][sig], trades['atr_sig'].to_numpy(), equal_nan=True)

    lon_min = trades['lon_min'].to_numpy()
    sig_close_min = (bf['col'][sig] * 3 + 3) % 1440              # London minute the signal closed
    ny_local = (pd.to_datetime(trades['fill_ts'], unit='s', utc=True)
                .dt.tz_convert(E.NEW_YORK))
    ny_min = (ny_local.dt.hour * 60 + ny_local.dt.minute).to_numpy()
    eod_ts = m1['ts'][m1['sess_end_idx'][fk]] + 60

    f = pd.DataFrame(index=pd.Index(trades['trade_id'].to_numpy(), name='trade_id'))
    # --- when the order filled (London clock unless stated) ---
    f['time_fill_lon_min'] = lon_min.astype(np.int16)
    f['time_slot30'] = slot_of(lon_min, 30)
    f['time_slot60'] = slot_of(lon_min, 60)
    f['time_window'] = window_of(lon_min)
    f['time_in_focus'] = (lon_min >= FOCUS[0]) & (lon_min < FOCUS[1])
    f['time_ny_min'] = ny_min.astype(np.int16)
    f['time_mins_to_eod'] = ((eod_ts - trades['fill_ts'].to_numpy()) / 60).astype(np.float32)
    # --- when the signal candle closed ---
    f['time_sig_close_lon_min'] = sig_close_min.astype(np.int16)
    f['time_sig_slot30'] = slot_of(sig_close_min, 30)
    f['time_sig_in_focus'] = (sig_close_min >= FOCUS[0]) & (sig_close_min < FOCUS[1])
    # --- calendar ---
    ny_dow = ((trades['sess_ny'].to_numpy() + 3) % 7).astype(np.int8)   # day 0 was a Thursday
    ldn_dow = ((trades['sess_ldn'].to_numpy() + 3) % 7).astype(np.int8)
    f['time_dow'] = pd.Categorical(np.array(DOW_NAMES)[ny_dow], categories=DOW_NAMES[:5], ordered=True)
    f['time_dow_ldn'] = pd.Categorical(np.array(DOW_NAMES)[ldn_dow], categories=DOW_NAMES[:5], ordered=True)
    f['time_year'] = trades['year'].to_numpy().astype(np.int16)
    f['time_half'] = pd.Categorical(
        ['%dH%d' % (y, 1 if mth <= 6 else 2) for y, mth in
         zip(trades['year'], pd.to_datetime(trades['fill_ts'], unit='s', utc=True).dt.tz_convert(E.LONDON).dt.month)])
    # --- volatility at the signal (3m ATR14 vs the same 3m slot over the previous 20 sessions) ---
    f['time_atr_base'] = bf['atr_base'][sig].astype(np.float32)
    f['time_vol_ratio'] = (bf['atr'][sig] / bf['atr_base'][sig]).astype(np.float32)
    f['time_vol_chg_1h'] = bf['atr_chg_1h'][sig].astype(np.float32)
    f['time_atr_bp'] = (1e4 * bf['atr'][sig] / bf['close'][sig]).astype(np.float32)
    f['time_tod_activity'] = bf['tod_activity'][sig].astype(np.float32)
    f['time_range_so_far'] = bf['rng_sofar'][sig].astype(np.float32)
    f['time_range_so_far_ratio'] = (bf['rng_sofar'][sig] / bf['rng_base'][sig]).astype(np.float32)
    f['time_range_so_far_atr'] = (bf['rng_sofar'][sig] / bf['atr'][sig]).astype(np.float32)
    ar = asia_ranges(m1)
    s_ny = trades['sess_ny'].to_numpy()
    asia_known = (sig_close_min >= 360) & (sig_close_min < 1320)
    a_rng = ar['asia_range'].reindex(s_ny).to_numpy()
    a_base = ar['asia_base'].reindex(s_ny).to_numpy()
    f['time_asia_range_ratio'] = np.where(asia_known, a_rng / a_base, np.nan).astype(np.float32)

    ref = (trades['mode'].to_numpy() == 'fixed') & ~trades['is_oos'].to_numpy()
    cuts = {}
    for name, src, labels in (
            ('time_vol_regime', 'time_vol_ratio', ('low', 'mid', 'high')),
            ('time_vol_trend', 'time_vol_chg_1h', ('contracting', 'flat', 'expanding')),
            ('time_range_regime', 'time_range_so_far_ratio', ('narrow', 'normal', 'wide')),
            ('time_asia_regime', 'time_asia_range_ratio', ('quiet', 'normal', 'wide'))):
        x = f[src].to_numpy(np.float64)
        f[name], cuts[name] = terciles(x, x[ref], labels)
    f.attrs['tercile_cuts'] = cuts
    f.attrs['built'] = time.strftime('%Y-%m-%d %H:%M')
    print('tercile cuts (IS fixed trades):', {k: [round(v, 3) for v in c] for k, c in cuts.items()})
    print(f'features built: {f.shape} ({time.time() - t0:.1f}s, {mem()})', flush=True)
    return f


def main():
    f = build()
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    f.to_pickle(OUT_PATH)
    print(f'-> {OUT_PATH}')
    print(f.isna().mean().round(4).to_string())


if __name__ == '__main__':
    main()
