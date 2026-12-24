"""
Higher-timeframe (15m / 30m) trend and "pullback to the HTF 9 EMA" features for every trade of the
3m / 10-EMA universe.

  python agents/trend/build_features.py        ->  features/trend.pkl  (indexed by trade_id)

No lookahead: every HTF value is read from the last HTF bar that had *completed* by the time it is
used. An HTF bar that opens at t is complete from t + tf (a 15m bar opening 10:00 UTC is usable from
10:15). Trend columns use the HTF bar complete at the 3m signal candle's close (sig_ts + 3m); the
pullback test for a 3m bar j uses the HTF bar complete at bar j's *open*, which is exactly the live
"price touched the EMA" test on a TradingView chart: price p crosses the forming bar's EMA
(alpha*p + (1-alpha)*EMA_prev) iff p crosses EMA_prev, the last completed bar's EMA.
reports/trend.md documents every column.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
import engine as E  # noqa: E402

OUT_PATH = ROOT / 'features' / 'trend.pkl'

CHART_TF = 3
HTFS = (15, 30)
TREND_DEFS = ('stack', 'slope', 'ema50', 'structure', 'strong')
SLOPE_BARS = 3            # EMA21 change over the last 3 completed HTF bars ...
SLOPE_DEADZONE = 0.15     # ... in HTF-ATR14 units; |change| <= this is "flat"
PIVOT_K = 2               # swing high/low = 2 bars either side, confirmed when bar p+2 closes
PB_TOL = 0.10             # "reached the EMA" = within 0.10 x HTF ATR14 of it
PB_LOOKBACKS = (20, 10, 40)   # pullback window = 3m bars [arm - L, sig]; L=20 has no suffix
DEPTHS = ['none', 'ema9', 'ema21', 'beyond21']
ALIGNS = ['with', 'against', 'neutral']


def swing_structure(h: np.ndarray, l: np.ndarray, k: int = PIVOT_K) -> np.ndarray:
    """Per HTF bar J: +1 if the last two swing highs AND the last two swing lows confirmed by J's
    close are both rising (HH + HL), -1 if both falling (LH + LL), else 0."""
    J = np.arange(len(h))

    def last_two(piv: np.ndarray, vals: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        m = np.searchsorted(piv, J - k, side='right') - 1     # last swing with p + k <= J
        ok = m >= 1
        newer = np.where(ok, vals[piv[np.maximum(m, 0)]], np.nan)
        older = np.where(ok, vals[piv[np.maximum(m - 1, 0)]], np.nan)
        return older, newer

    h1, h2 = last_two(E.pivot_lows(-h, k), h)   # swing highs (pivot lows of -high)
    l1, l2 = last_two(E.pivot_lows(l, k), l)
    bull = (h2 > h1) & (l2 > l1)
    bear = (h2 < h1) & (l2 < l1)
    return np.where(bull, 1, np.where(bear, -1, 0)).astype(np.int8)


def htf_state(m1: dict, tf: int) -> dict[str, np.ndarray]:
    """HTF bars with EMA9/21/50, ATR14 and every trend definition, one value per HTF bar."""
    b = E.make_bars(m1, tf)
    c = b['c']
    e9, e21, e50 = E.ema(c, 9), E.ema(c, 21), E.ema(c, 50)
    a = E.atr(b, 14)
    n = len(c)

    slope_atr = np.full(n, np.nan)
    slope_atr[SLOPE_BARS:] = (e21[SLOPE_BARS:] - e21[:-SLOPE_BARS]) / a[SLOPE_BARS:]
    trend = {
        'stack': np.sign(np.nan_to_num(e9 - e21)).astype(np.int8),
        'slope': np.where(slope_atr > SLOPE_DEADZONE, 1,
                          np.where(slope_atr < -SLOPE_DEADZONE, -1, 0)).astype(np.int8),
        'ema50': np.sign(np.nan_to_num(c - e50)).astype(np.int8),
        'structure': swing_structure(b['h'], b['l']),
    }
    trend['strong'] = np.where(trend['stack'] == trend['slope'], trend['stack'], 0).astype(np.int8)
    return {
        'ts': b['ts'], 'close_ts': b['ts'] + tf * 60, 'c': c,
        'e9': e9, 'e21': e21, 'e50': e50, 'atr': a, 'slope_atr': slope_atr, **trend,
        # HTF closes beyond the EMA21 against a long (below) / against a short (above), cumulated so
        # a count over HTF bars (a, b] is cs[b + 1] - cs[a + 1]
        'cs_below21': np.r_[0, np.cumsum(c < e21)], 'cs_above21': np.r_[0, np.cumsum(c > e21)],
    }


def pullback_features(tr: pd.DataFrame, b3: dict, H: dict, jo: np.ndarray, jc: np.ndarray,
                      prefix: str) -> dict[str, np.ndarray]:
    """Did the 3m pullback that armed the setup reach the HTF EMA9 (from the trend side)?

    Everything is in the trade's own direction d: for a long the pullback is a dip (3m lows vs the
    EMAs, "beyond" = an HTF close below the EMA21); for a short it is a rally (3m highs, HTF close
    above the EMA21). Window = 3m bars [arm - L, sig]; each bar is compared with the EMAs of the
    last HTF bar complete at that bar's open (jo).
    """
    sig = tr['sig'].to_numpy()
    arm = tr['arm'].to_numpy()
    d = tr['dir'].to_numpy()
    n = len(sig)
    lmax = max(PB_LOOKBACKS)
    W = int((sig - np.maximum(arm - lmax, 0)).max()) + 1
    P = np.arange(W)                               # bars back from the signal candle
    l3, h3, c3 = b3['l'], b3['h'], b3['c']
    e9, e21, a = H['e9'], H['e21'], H['atr']

    out = {}
    for L in PB_LOOKBACKS:
        sfx = '' if L == 20 else f'_L{L}'
        for key in ('pb_min9_atr', 'pb_min21_atr'):
            out[f'{prefix}_{key}{sfx}'] = np.full(n, np.nan, dtype=np.float32)
        out[f'{prefix}_pb_fresh_flag{sfx}'] = np.zeros(n, dtype=bool)
        out[f'{prefix}_beyond21{sfx}'] = np.zeros(n, dtype=bool)

    chunk = max(1, int(2_000_000 // W))
    for s in range(0, n, chunk):
        sl = slice(s, min(s + chunk, n))
        sg, am, dd = sig[sl], arm[sl], d[sl][:, None]
        j = sg[:, None] - P[None, :]
        jj = np.maximum(j, 0)
        J = np.maximum(jo[jj], 0)
        ew9, ew21, aw = e9[J], e21[J], a[J]
        x = np.where(dd == 1, l3[jj], h3[jj])      # the pullback's extreme on each bar
        dist9 = dd * (x - ew9) / aw                  # <= PB_TOL: reached the EMA9
        dist21 = dd * (x - ew21) / aw
        side9 = dd * (c3[jj] - ew9) / aw             # > PB_TOL: closed clearly on the trend side
        for L in PB_LOOKBACKS:
            sfx = '' if L == 20 else f'_L{L}'
            w0 = np.maximum(am - L, 0)
            valid = j >= w0[:, None]
            m9 = np.where(valid & np.isfinite(dist9), dist9, np.inf).min(axis=1)
            m21 = np.where(valid & np.isfinite(dist21), dist21, np.inf).min(axis=1)
            out[f'{prefix}_pb_min9_atr{sfx}'][sl] = np.where(np.isfinite(m9), m9, np.nan)
            out[f'{prefix}_pb_min21_atr{sfx}'][sl] = np.where(np.isfinite(m21), m21, np.nan)
            # earliest touch of the EMA9 in the window (largest P), then: was there a 3m close
            # clearly on the trend side of the EMA9 before it?
            touch = valid & (dist9 <= PB_TOL)
            p_first = np.where(touch.any(axis=1), W - 1 - np.argmax(touch[:, ::-1], axis=1), -1)
            before = valid & (P[None, :] > p_first[:, None]) & (side9 > PB_TOL)
            out[f'{prefix}_pb_fresh_flag{sfx}'][sl] = (p_first >= 0) & before.any(axis=1)
            # an HTF bar that completed inside the window closed beyond the EMA21 (trend broken)
            a_ = jo[w0] + 1
            b_ = jc[sg] + 1
            below = H['cs_below21'][b_] - H['cs_below21'][a_]
            above = H['cs_above21'][b_] - H['cs_above21'][a_]
            out[f'{prefix}_beyond21{sfx}'][sl] = np.where(dd[:, 0] == 1, below, above) > 0

    feats = {}
    for L in PB_LOOKBACKS:
        sfx = '' if L == 20 else f'_L{L}'
        m9 = out[f'{prefix}_pb_min9_atr{sfx}']
        m21 = out[f'{prefix}_pb_min21_atr{sfx}']
        beyond = out.pop(f'{prefix}_beyond21{sfx}')
        fresh = out.pop(f'{prefix}_pb_fresh_flag{sfx}')
        t9, t21 = m9 <= PB_TOL, m21 <= PB_TOL
        depth = np.where(beyond, 'beyond21', np.where(t21, 'ema21', np.where(t9, 'ema9', 'none')))
        feats[f'{prefix}_pb9{sfx}'] = t9 & ~beyond
        feats[f'{prefix}_pb9_fresh{sfx}'] = t9 & ~beyond & fresh
        feats[f'{prefix}_pb_depth{sfx}'] = pd.Categorical(depth, categories=DEPTHS)
        feats[f'{prefix}_pb_min9_atr{sfx}'] = m9
        feats[f'{prefix}_pb_min21_atr{sfx}'] = m21
    return feats


def build(verbose: bool = True) -> pd.DataFrame:
    t0 = time.time()
    m1 = E.load_m1()
    trades, _ = E.load_universe(CHART_TF, 10)
    trades = trades[['trade_id', 'dir', 'sig', 'arm', 'sig_ts', 'sig_c']].copy()
    b3 = E.make_bars(m1, CHART_TF)
    assert np.array_equal(b3['ts'][trades['sig'].to_numpy()], trades['sig_ts'].to_numpy()), \
        'universe sig index does not match make_bars(m1, 3)'
    if verbose:
        print(f'loaded {len(trades):,} trades, {len(b3["ts"]):,} 3m bars ({time.time() - t0:.0f}s)')

    sig = trades['sig'].to_numpy()
    d = trades['dir'].to_numpy()
    cols: dict[str, object] = {}
    for tf in HTFS:
        H = htf_state(m1, tf)
        p = f'trend_{tf}'
        jc = np.searchsorted(H['close_ts'], b3['ts'] + CHART_TF * 60, side='right') - 1
        jo = np.searchsorted(H['close_ts'], b3['ts'], side='right') - 1
        J = jc[sig]
        assert (J >= 0).all()
        # lookahead guard: the HTF bar used closed at/before the signal close, the next one after
        sig_close = trades['sig_ts'].to_numpy() + CHART_TF * 60
        assert (H['close_ts'][J] <= sig_close).all()
        nxt = J + 1
        has = nxt < len(H['ts'])
        assert (H['close_ts'][nxt[has]] > sig_close[has]).all()

        cols[f'{p}_htf_ts'] = H['ts'][J]
        for name in TREND_DEFS:
            v = H[name][J]
            cols[f'{p}_{name}'] = v
            cols[f'{p}_{name}_align'] = pd.Categorical(
                np.where(v == d, 'with', np.where(v == -d, 'against', 'neutral')), categories=ALIGNS)
        aJ = H['atr'][J]
        cols[f'{p}_atr'] = aJ.astype(np.float32)
        cols[f'{p}_slope_atr'] = H['slope_atr'][J].astype(np.float32)
        cols[f'{p}_stack_gap_atr'] = ((H['e9'][J] - H['e21'][J]) / aJ).astype(np.float32)
        cols[f'{p}_ema50_dist_atr'] = ((H['c'][J] - H['e50'][J]) / aJ).astype(np.float32)
        cols[f'{p}_sig_e9_atr'] = (d * (trades['sig_c'].to_numpy() - H['e9'][J]) / aJ).astype(np.float32)
        cols.update(pullback_features(trades, b3, H, jo, jc, p))
        if verbose:
            print(f'  {tf}m: {len(H["ts"]):,} HTF bars ({time.time() - t0:.0f}s)')

    feats = pd.DataFrame(cols, index=pd.Index(trades['trade_id'].to_numpy(), name='trade_id'))
    return feats


def main():
    t0 = time.time()
    feats = build()
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    feats.to_pickle(OUT_PATH)
    print(f'{feats.shape[0]:,} trades x {feats.shape[1]} columns -> {OUT_PATH} ({time.time() - t0:.0f}s)')


if __name__ == '__main__':
    main()
