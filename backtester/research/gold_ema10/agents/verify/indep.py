"""Independent re-implementation of the gold 10-EMA pullback universe, written from SPEC.md only.

Does NOT import engine.py. Reads the raw Dukascopy 1m CSVs itself, builds clock-aligned 3m bars,
a TradingView-style EMA (alpha 2/(n+1), SMA seed) started from a warm-up window, the arming /
first-signal state machine per direction, the three order modes (fixed / trail / next), the 1m fill
rule and the outcome metrics for any stop price, measured to the end of the gold session
(17:00 America/New_York).

Long and short are written out explicitly (no price mirroring) so that a mirroring bug in the engine
cannot be reproduced here by construction.

Ambiguities in the spec are exposed as options (see `Opts`) so the comparison can tell which
convention the engine uses.
"""
from dataclasses import dataclass

import numpy as np
import pandas as pd

RAW = r"C:\personalDev\ChartVisualiser\backtester\public\data\GOLD_DUKA"
EPOCH = pd.Timestamp("1970-01-01", tz="UTC")
EPOCH_NAIVE = pd.Timestamp("1970-01-01")
DAY = pd.Timedelta(days=1)
HORIZONS = [15, 30, 60, 120, 240, 480]
XR = [0.5, 1, 1.5, 2, 3, 4, 5]
MAX_R = 20.0


@dataclass
class Opts:
    # fixed mode: when one 1m bar both trades above the level and at/below the signal low,
    # does the cancel win (no trade) or the fill win (trade that is then an ambiguous fill)?
    fixed_cancel_first: bool = False
    # does `next` mode also cancel when price trades through the signal candle's far side?
    next_low_cancel: bool = False
    # horizon membership for mfe_h / stopped_h / rclose_h: 1m bar open ts - fill ts  < h*60 ('lt')
    # or <= h*60 ('le'); 'rows' = first h 1m rows counting the fill row
    horizon: str = "lt"
    # stop R when a 1m bar opens beyond the stop: -1 ('fixed') or the open ('gap')
    stop_r: str = "fixed"
    # how "first reaches +x R" is tested (only matters for exact touches of fill + x*risk)
    txr: str = "r"


# ----------------------------------------------------------------------------------------------
# data
# ----------------------------------------------------------------------------------------------
def load_m1_raw(years):
    frames = [pd.read_csv(RAW + "\\" + f"{y}.csv") for y in years]
    d = pd.concat(frames, ignore_index=True)
    dt = pd.to_datetime(d["Date"], utc=True)
    ts = ((dt - EPOCH) // pd.Timedelta(seconds=1)).to_numpy(np.int64)
    assert np.all(np.diff(ts) > 0), "raw 1m data not strictly increasing"
    ny = dt.dt.tz_convert("America/New_York").dt.tz_localize(None)
    # gold session closes 17:00 New York: wall-clock NY time + 7h -> calendar date = session date
    sess_ny = (((ny + pd.Timedelta(hours=7)).dt.normalize() - EPOCH_NAIVE) // DAY).to_numpy(np.int64)
    ldn = dt.dt.tz_convert("Europe/London").dt.tz_localize(None)
    lon_min = (ldn.dt.hour * 60 + ldn.dt.minute).to_numpy(np.int64)
    lon_day = ((ldn.dt.normalize() - EPOCH_NAIVE) // DAY).to_numpy(np.int64)
    lon_dow = ldn.dt.dayofweek.to_numpy(np.int64)
    lon_off = ((ldn - dt.dt.tz_localize(None)) // pd.Timedelta(seconds=1)).to_numpy(np.int64)
    m = dict(ts=ts, o=d["Open"].to_numpy(float), h=d["High"].to_numpy(float),
             l=d["Low"].to_numpy(float), c=d["Close"].to_numpy(float), v=d["Volume"].to_numpy(float),
             sess_ny=sess_ny, lon_min=lon_min, lon_day=lon_day, lon_dow=lon_dow, lon_off=lon_off)
    n = len(ts)
    newrun = np.diff(sess_ny) != 0
    run_end = np.r_[np.flatnonzero(newrun), n - 1]
    run_id = np.r_[0, np.cumsum(newrun)]
    m["sess_end_idx"] = run_end[run_id]
    return m


def make_bars(m, tf=3):
    """Clock-aligned tf-minute bars (UTC epoch buckets; London offsets are whole hours so this is
    also London-clock aligned). i0:i1 are the bar's 1m rows."""
    sec = tf * 60
    bucket = m["ts"] // sec
    chg = np.flatnonzero(np.diff(bucket) != 0) + 1
    i0 = np.r_[0, chg]
    i1 = np.r_[chg, len(bucket)]
    return dict(ts=bucket[i0] * sec, o=m["o"][i0], h=np.maximum.reduceat(m["h"], i0),
                l=np.minimum.reduceat(m["l"], i0), c=m["c"][i1 - 1], i0=i0, i1=i1,
                sess_ny=m["sess_ny"][i0], n1=i1 - i0)


def ema_tv(x, n):
    """TradingView ta.ema: NaN for the first n-1 values, SMA seed, then alpha = 2/(n+1)."""
    out = np.full(len(x), np.nan)
    if len(x) < n:
        return out
    a = 2.0 / (n + 1)
    prev = float(np.mean(x[:n]))
    out[n - 1] = prev
    for i in range(n, len(x)):
        prev = a * x[i] + (1.0 - a) * prev
        out[i] = prev
    return out


def atr_tv(h, l, c, n=14):
    """TradingView ta.atr: RMA (alpha 1/n, SMA seed) of true range; first TR = high - low."""
    pc = np.r_[np.nan, c[:-1]]
    tr = np.maximum(h - l, np.maximum(np.abs(h - pc), np.abs(l - pc)))
    tr[0] = h[0] - l[0]
    out = np.full(len(tr), np.nan)
    if len(tr) < n:
        return out
    prev = float(np.mean(tr[:n]))
    out[n - 1] = prev
    for i in range(n, len(tr)):
        prev = (prev * (n - 1) + tr[i]) / n
        out[i] = prev
    return out


# ----------------------------------------------------------------------------------------------
# signals + orders
# ----------------------------------------------------------------------------------------------
def run_orders(bars, m, ema, mode, d, b_start, b_end, opts=Opts()):
    """Walk 3m bars b_start..b_end-1 (global bar indices; `ema` is indexed the same way) and return
    the fills for one mode and one direction (d=+1 long, -1 short) as a list of dicts."""
    o, h, l, c, sess = bars["o"], bars["h"], bars["l"], bars["c"], bars["sess_ny"]
    i0, i1 = bars["i0"], bars["i1"]
    h1, l1, o1, ts1 = m["h"], m["l"], m["o"], m["ts"]
    out = []
    armed, arm_idx = False, -1
    pend = None  # dict(level, cancel_px, sig, first_sig, arm, sess)
    for j in range(b_start, b_end):
        # --- order live during bar j (level set at an earlier close) ---
        if pend is not None and sess[j] != pend["sess"]:
            pend = None  # cancelled at the end of the gold session
        if pend is not None:
            live = True
            if mode == "next" and j != pend["sig"] + 1:
                live = False
                pend = None
            if live:
                lvl, cpx = pend["level"], pend["cancel_px"]
                use_cancel = (mode == "fixed") or (mode == "next" and opts.next_low_cancel)
                for k in range(i0[j], i1[j]):
                    if d == 1:
                        fill = h1[k] > lvl
                        canc = use_cancel and l1[k] <= cpx
                    else:
                        fill = l1[k] < lvl
                        canc = use_cancel and h1[k] >= cpx
                    if canc and (opts.fixed_cancel_first or not fill):
                        pend = None
                        break
                    if fill:
                        px = max(lvl, o1[k]) if d == 1 else min(lvl, o1[k])
                        out.append(dict(mode=mode, dir=d, sig=pend["sig"], first_sig=pend["first_sig"],
                                        arm=pend["arm"], fill_bar=j, fill_k=k, fill_ts=int(ts1[k]),
                                        entry_level=lvl, fill_px=px))
                        pend = None
                        break
        # --- events at the close of bar j ---
        e = ema[j]
        if np.isnan(e):
            continue
        wrong = c[j] < e if d == 1 else c[j] > e      # closes on the arming side
        right = c[j] > e if d == 1 else c[j] < e      # closes on the trade side
        counter = c[j] < o[j] if d == 1 else c[j] > o[j]  # bearish for longs / bullish for shorts
        if wrong:
            armed, arm_idx = True, j
            pend = None  # fixed/trail: cancelled by a close on the wrong side; next: expired anyway
            continue
        if pend is not None:
            if mode == "next":
                if j >= pend["sig"] + 1:
                    pend = None  # its single candle has closed
            elif mode == "trail" and right and counter:
                pend["level"] = h[j] if d == 1 else l[j]
                pend["cancel_px"] = l[j] if d == 1 else h[j]
                pend["sig"] = j
            continue
        if armed and right and counter:
            armed = False  # one signal per leg
            pend = dict(level=h[j] if d == 1 else l[j], cancel_px=l[j] if d == 1 else h[j],
                        sig=j, first_sig=j, arm=arm_idx, sess=sess[j])
    return out


# ----------------------------------------------------------------------------------------------
# outcomes
# ----------------------------------------------------------------------------------------------
def simulate(m, k0, fill_px, stop, d, opts=Opts()):
    """Outcome metrics of one trade from its fill 1m row k0 to the end of its NY session."""
    k_end = int(m["sess_end_idx"][k0])
    sl = slice(k0, k_end + 1)
    ts = m["ts"][sl]
    tmin = (ts - ts[0]) / 60.0
    if d == 1:
        fav_px, adv_px, hit = m["h"][sl], m["l"][sl], m["l"][sl] <= stop
    else:
        fav_px, adv_px, hit = m["l"][sl], m["h"][sl], m["h"][sl] >= stop
    cl, op = m["c"][sl], m["o"][sl]
    risk = d * (fill_px - stop)
    res = dict(stop_px=stop, risk=risk)
    fav = d * (fav_px - fill_px) / risk
    adv = d * (adv_px - fill_px) / risk
    hits = np.flatnonzero(hit)
    ks = int(hits[0]) if len(hits) else None
    res["amb_fill"] = int(ks == 0)
    n_live = ks if ks is not None else len(ts)  # rows before the stop; the stop row's favourable side is ignored
    if ks is None:
        r_stop = np.nan
    elif ks > 0 and opts.stop_r == "gap" and d * (op[ks] - stop) < 0:
        r_stop = d * (op[ks] - fill_px) / risk
    else:
        r_stop = -1.0
    res["r_stop"] = r_stop
    res["t_stop"] = tmin[ks] if ks is not None else np.nan
    for hh in HORIZONS + ["eod"]:
        if hh == "eod":
            nh = len(ts)
        elif opts.horizon == "lt":
            nh = int(np.searchsorted(tmin, hh, side="left"))
        elif opts.horizon == "le":
            nh = int(np.searchsorted(tmin, hh, side="right"))
        else:
            nh = min(hh, len(ts))
        nl = min(n_live, nh)
        mfe = float(np.max(fav[:nl])) if nl > 0 else 0.0
        res[f"mfe_{hh}"] = min(max(mfe, 0.0), MAX_R)
        stopped = ks is not None and ks < nh
        res[f"stopped_{hh}"] = int(stopped)
        res[f"rclose_{hh}"] = r_stop if stopped else d * (cl[nh - 1] - fill_px) / risk
    live = fav[:n_live]
    res["t_max"] = tmin[int(np.argmax(live))] if n_live > 0 else 0.0
    # max adverse excursion as a positive R magnitude: the realised loss (>= 1, gap included) if
    # stopped, else the worst adverse price over the whole path (fill bar included)
    res["mae_eod"] = max(-r_stop, 1.0) if ks is not None else -float(np.min(adv))
    live_px = fav_px[:n_live]
    for x in XR:
        if opts.txr == "r":          # R-space, no epsilon
            idx = np.flatnonzero(live >= x)
        elif opts.txr == "px_eps":   # price space with a tiny epsilon: every exact touch counts
            idx = np.flatnonzero(d * (live_px - (fill_px + d * x * risk)) >= -1e-9)
        else:                        # 'px_mirror': price space on sign-flipped prices, no epsilon
            fm, sm, pm = d * fill_px, d * stop, d * live_px
            idx = np.flatnonzero(pm >= fm + x * (fm - sm))
        res[f"t_{x}R"] = tmin[idx[0]] if len(idx) else np.nan
    return res
