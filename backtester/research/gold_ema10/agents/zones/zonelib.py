"""
Supply & demand zones on 15m / 30m bars for the gold 10-EMA pullback study (agent `zones`).

Everything is built in "long space": demand zones on real prices, supply zones as demand zones on
price-mirrored bars (engine.mirror_bars) -- the same trick engine.py uses to simulate shorts. A
zone found in mirrored space as [bottom', top'] is the real supply zone [-top', -bottom'].

Definitions (demand; supply is the exact mirror):
  base  : 1-3 consecutive small candles (body <= 50% of range, range <= 1.0 x ATR14) followed by a
          strong bullish candle (range >= 1.5 x ATR14, body >= 60% of range) closing above the
          base's high. If more than 3 small candles precede the impulse, the base is the last 3.
          Zone = base low -> base high (wicks included). ATR14 = Wilder ATR of the zone's own
          timeframe at the bar *before* each candle (the volatility that preceded it).
  ob    : break of structure (BOS) = the first close above the most recent confirmed swing high
          (2 bars each side, known 2 bars after the pivot). The order block is the last bearish
          candle (close < open) at or before the lowest low between that swing high and the BOS
          bar, i.e. the last down candle before the up-move that broke structure.
          Zone = that candle's low -> high.
  pivot : the candle at a confirmed swing low (low <= the 2 bars before, < the 2 bars after, as
          engine.pivot_lows). Zone = that candle's low -> high.

Lifecycle (no lookahead): a zone exists from the close of the bar that completes its definition
(impulse close / BOS close / 2 bars after the pivot) and dies at the close of the first later bar
of its own timeframe that closes below its bottom (supply: above its top). Times are carried as
1m row numbers: the zone is usable from 1m row `row_create` (= i1 of the creating bar) and dead
from 1m row `row_kill` (= i1 of the killing bar, len(m1) if never killed).

Touches (visits) are counted on the zone's own timeframe: visit #1 is the first bar after creation
whose range reaches the zone (low <= top); a new visit starts each time a bar reaches the zone
after the previous bar of that timeframe traded entirely outside it on the near side.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import engine as E  # noqa: E402

DEFS = ('base', 'ob', 'pivot')
TFS = (15, 30)
LOOKBACKS = (10, 20, 40)      # 3m bars before the arming bar included in the touch window
DEFAULT_LB = 20
ROOM_CAP = 20.0               # room to the opposing zone is capped at 20 (R and ATR)

PARAMS = {
    'base': dict(max_base=3, small_body=0.5, small_range=1.0, imp_range=1.5, imp_body=0.6),
    'ob': dict(k=2),
    'pivot': dict(k=2),
}


# ---------------------------------------------------------------------------
# Vectorised "first index below a threshold" (sparse table + binary lifting)
# ---------------------------------------------------------------------------

def sparse_table(a: np.ndarray) -> list[np.ndarray]:
    """levels[k][i] = min(a[i : i + 2**k]), clipped at the end of the array."""
    levels = [np.asarray(a, dtype=np.float64)]
    n = len(a)
    k = 1
    while (1 << k) <= n:
        prev, half = levels[-1], 1 << (k - 1)
        cur = prev.copy()
        cur[:n - half] = np.minimum(prev[:n - half], prev[half:])
        levels.append(cur)
        k += 1
    return levels


def first_below(levels: list[np.ndarray], start, thresh) -> np.ndarray:
    """For each (start, thresh): first index i >= start with a[i] < thresh, or len(a) if none."""
    n = len(levels[0])
    pos = np.array(start, dtype=np.int64)
    thresh = np.asarray(thresh, dtype=np.float64)
    for k in range(len(levels) - 1, -1, -1):
        p = np.minimum(pos, n - 1)
        skip = (pos < n) & (levels[k][p] >= thresh)
        pos = np.where(skip, pos + (1 << k), pos)
    return np.minimum(pos, n)


# ---------------------------------------------------------------------------
# Demand-zone builders (long space). Each returns bar_def0 (first defining bar), bar_create (the
# bar whose close completes the definition), top, bottom.
# ---------------------------------------------------------------------------

_COLS = ['bar_def0', 'bar_create', 'top', 'bottom']


def demand_base(b: dict, atr_prev: np.ndarray, max_base=3, small_body=0.5, small_range=1.0,
                imp_range=1.5, imp_body=0.6) -> pd.DataFrame:
    o, h, l, c = b['o'], b['h'], b['l'], b['c']
    n = len(c)
    rng = h - l
    body = np.abs(c - o)
    with np.errstate(invalid='ignore'):
        small = (body <= small_body * rng) & (rng <= small_range * atr_prev)
        imp = (c > o) & (rng >= imp_range * atr_prev) & (body >= imp_body * rng)
    idx = np.arange(n)
    last_big = np.maximum.accumulate(np.where(small, -1, idx))
    run = idx - last_big                       # consecutive small candles ending at each bar
    i = np.flatnonzero(imp[1:] & small[:-1]) + 1
    nb = np.minimum(run[i - 1], max_base)
    hi = np.full(len(i), -np.inf)
    lo = np.full(len(i), np.inf)
    for m in range(1, max_base + 1):
        use = nb >= m
        hi = np.where(use, np.maximum(hi, h[i - m]), hi)
        lo = np.where(use, np.minimum(lo, l[i - m]), lo)
    ok = c[i] > hi                             # the impulse closes beyond the base's extreme
    return pd.DataFrame({'bar_def0': i[ok] - nb[ok], 'bar_create': i[ok],
                         'top': hi[ok], 'bottom': lo[ok]})


def demand_ob(b: dict, atr_prev: np.ndarray, k=2, disp=None) -> pd.DataFrame:
    """disp=(range_atr, body_frac) additionally requires the BOS bar to be a strong candle
    (IS sensitivity variant only; the main definition uses disp=None)."""
    o, h, l, c = b['o'], b['h'], b['l'], b['c']
    n = len(c)
    ph = E.pivot_lows(-h, k)                   # swing highs (h >= k bars before, > k bars after)
    if len(ph) == 0:
        return pd.DataFrame(columns=_COLS)
    start = ph + k + 1                         # a pivot is known after bar p+k closes
    last = np.r_[ph[1:] + k, n - 1]            # ... and is "the most recent" until the next is known
    bos = first_below(sparse_table(-c), start, -h[ph])     # first close above the swing high
    ok = bos <= last
    if disp is not None:
        bi = np.minimum(bos, n - 1)
        rng = h[bi] - l[bi]
        with np.errstate(invalid='ignore'):
            ok &= (rng >= disp[0] * atr_prev[bi]) & (np.abs(c[bi] - o[bi]) >= disp[1] * rng)
    bear = c < o
    rows = []
    for p, i in zip(ph[ok], bos[ok]):
        seg = l[p + 1:i + 1]
        js = p + 1 + (len(seg) - 1 - int(np.argmin(seg[::-1])))   # lowest low (last occurrence)
        js = min(js, i - 1)
        cand = np.flatnonzero(bear[p + 1:js + 1])
        if len(cand):
            j = p + 1 + int(cand[-1])
            rows.append((j, int(i), h[j], l[j]))
    return pd.DataFrame(rows, columns=_COLS)


def demand_pivot(b: dict, atr_prev: np.ndarray, k=2) -> pd.DataFrame:
    pl = E.pivot_lows(b['l'], k)
    return pd.DataFrame({'bar_def0': pl, 'bar_create': pl + k,
                         'top': b['h'][pl], 'bottom': b['l'][pl]})


BUILDERS = {'base': demand_base, 'ob': demand_ob, 'pivot': demand_pivot}


# ---------------------------------------------------------------------------
# Zone lists with lifecycle
# ---------------------------------------------------------------------------

def _lon_str(ts: np.ndarray) -> np.ndarray:
    s = pd.to_datetime(pd.Series(ts), unit='s', utc=True).dt.tz_convert(E.LONDON)
    return s.dt.strftime('%Y-%m-%d %H:%M').fillna('').to_numpy()


def build_zones(m1: dict, defn: str, tf: int, bars: dict | None = None,
                params: dict | None = None) -> pd.DataFrame:
    """All demand (side=+1) and supply (side=-1) zones of one definition on one timeframe."""
    b = E.make_bars(m1, tf) if bars is None else bars
    params = PARAMS[defn] if params is None else params
    a = E.atr(b, 14)
    a_prev = np.r_[np.nan, a[:-1]]
    n = len(b['c'])
    n1 = len(m1['ts'])
    frames = []
    for side, bb in ((1, b), (-1, E.mirror_bars(b))):
        z = BUILDERS[defn](bb, a_prev, **params)
        if z.empty:
            continue
        z = z.astype({'bar_def0': np.int64, 'bar_create': np.int64})
        z = z[z['bar_create'] < n - 1].reset_index(drop=True)
        kill = first_below(sparse_table(bb['c']), z['bar_create'].to_numpy() + 1,
                           z['bottom'].to_numpy())
        top, bot = z['top'].to_numpy(), z['bottom'].to_numpy()
        if side == -1:
            top, bot = -bot, -top
        bc = z['bar_create'].to_numpy()
        alive_end = kill >= n
        kill_c = np.minimum(kill, n - 1)
        frames.append(pd.DataFrame({
            'side': side, 'defn': defn, 'tf': tf,
            'bar_def0': z['bar_def0'].to_numpy(), 'bar_create': bc,
            'bar_kill': np.where(alive_end, -1, kill),
            'top': top, 'bottom': bot,
            'height': top - bot,
            'height_atr': (top - bot) / a[bc],
            'def_ts': b['ts'][z['bar_def0'].to_numpy()],
            'created_ts': b['ts'][bc] + tf * 60,
            'killed_ts': np.where(alive_end, np.nan, b['ts'][kill_c] + tf * 60),
            'row_create': b['i1'][bc],
            'row_kill': np.where(alive_end, n1, b['i1'][kill_c]),
        }))
    zl = pd.concat(frames, ignore_index=True).sort_values(['created_ts', 'side'], kind='stable')
    zl = zl.reset_index(drop=True)
    zl.insert(0, 'zone_id', np.arange(len(zl)))
    zl['created_lon'] = _lon_str(zl['created_ts'].to_numpy())
    kl = _lon_str(zl['killed_ts'].to_numpy())
    zl['killed_lon'] = np.where(zl['bar_kill'] >= 0, kl, '')
    zl['life_h'] = (np.where(zl['bar_kill'] >= 0, zl['killed_ts'], np.nan) - zl['created_ts']) / 3600
    return zl


def visit_starts(low_h: np.ndarray, c: int, H_end: int, top: float) -> np.ndarray:
    """Cumulative visit count for HTF bars c+1..H_end of a (long-space) zone with this top."""
    t = low_h[c + 1:H_end + 1] <= top
    starts = t & ~np.r_[False, t[:-1]]
    return np.cumsum(starts)


# ---------------------------------------------------------------------------
# Trade interaction (long space)
# ---------------------------------------------------------------------------

def find_touches(arm: np.ndarray, sig: np.ndarray, zs: pd.DataFrame, l3: np.ndarray,
                 c3: np.ndarray, i0_3: np.ndarray, lookbacks=LOOKBACKS) -> pd.DataFrame:
    """Touched (window, zone) pairs for long-space windows [arm - L, sig].

    zs: same-side zones in long space with columns T (top), B (bottom), row_create, row_kill, j_c
        (first 3m bar at/after the zone's creation), zkey (row id into zs). A zone counts for a
        window when (1) it is alive at the open of the signal bar (created at/before, killed
        after), (2) some 3m bar j in the window that opened at/after the zone's creation has
        low <= T, and (3) the signal bar closes above T.
    Returns one row per touched pair with the last touching bar j_last and, per lookback L,
    hit_L (touched within [arm-L, sig]) and minlow_L (lowest low over the alive part of it).
    """
    zs = zs.sort_values('T', kind='stable')
    T = zs['T'].to_numpy()
    rc = zs['row_create'].to_numpy()
    rk = zs['row_kill'].to_numpy()
    jc = zs['j_c'].to_numpy()
    zk = zs['zkey'].to_numpy()
    Lmax = max(lookbacks)
    out = {'w': [], 'zkey': [], 'j_last': []}
    for L in lookbacks:
        out[f'hit_{L}'] = []
        out[f'minlow_{L}'] = []
    for w in range(len(sig)):
        s = int(sig[w])
        a = max(int(arm[w]) - Lmax, 0)
        lw = l3[a:s + 1]
        suf = np.minimum.accumulate(lw[::-1])[::-1]
        lo = np.searchsorted(T, suf[0], 'left')
        hi = np.searchsorted(T, c3[s], 'left')
        if hi <= lo:
            continue
        cz = np.arange(lo, hi)
        r0 = i0_3[s]
        cz = cz[(rc[cz] <= r0) & (rk[cz] > r0)]
        if not len(cz):
            continue
        st = np.maximum(jc[cz], a) - a
        tz = T[cz]
        hit = suf[st] <= tz
        if not hit.any():
            continue
        cz, st, tz = cz[hit], st[hit], tz[hit]
        m = (lw[None, :] <= tz[:, None]) & (np.arange(len(lw))[None, :] >= st[:, None])
        j_last = a + len(lw) - 1 - np.argmax(m[:, ::-1], axis=1)
        out['w'].append(np.full(len(cz), w))
        out['zkey'].append(zk[cz])
        out['j_last'].append(j_last)
        for L in lookbacks:
            aL = max(int(arm[w]) - L, 0)
            stL = np.maximum(jc[cz], aL) - a
            mn = suf[stL]
            out[f'hit_{L}'].append(mn <= tz)
            out[f'minlow_{L}'].append(mn)
    if not out['w']:
        return pd.DataFrame(columns=list(out))
    return pd.DataFrame({k: np.concatenate(v) for k, v in out.items()})


def nearest_opposing(sig: np.ndarray, entry: np.ndarray, scale: np.ndarray, zo: pd.DataFrame,
                     i1_3: np.ndarray, n_keys: int) -> np.ndarray:
    """Distance (price, long space) from each entry up to the nearest alive opposing zone.

    zo: opposing zones in long space with columns B (bottom), T (top), row_create, row_kill, key
        (0..n_keys-1, e.g. one per definition x timeframe). A zone counts when it is alive at the
        signal bar's close and its top is above the entry; the distance is max(B - entry, 0)
        (0 = the entry sits inside an opposing zone). Search is limited to ROOM_CAP x scale above
        the entry; beyond that the distance is set to ROOM_CAP x scale.
    Returns (len(sig), n_keys) distances.
    """
    zo = zo.sort_values('B', kind='stable')
    B = zo['B'].to_numpy()
    T = zo['T'].to_numpy()
    rc = zo['row_create'].to_numpy()
    rk = zo['row_kill'].to_numpy()
    key = zo['key'].to_numpy()
    hmax = float((T - B).max()) if len(B) else 0.0
    out = np.empty((len(sig), n_keys))
    for w in range(len(sig)):
        e = entry[w]
        bound = ROOM_CAP * scale[w]
        res = np.full(n_keys, bound)
        lo = np.searchsorted(B, e - hmax, 'left')
        hi = np.searchsorted(B, e + bound, 'right')
        if hi > lo:
            cz = np.arange(lo, hi)
            r1 = i1_3[int(sig[w])]
            cz = cz[(rc[cz] <= r1) & (rk[cz] > r1) & (T[cz] > e)]
            if len(cz):
                np.minimum.at(res, key[cz], np.maximum(B[cz] - e, 0.0))
        out[w] = res
    return out
