"""End-to-end spot checks: for a few trades print the RAW CSV rows (read as text, UTC) with their
London time, the 3m bars (built here by hand from those rows) with the EMA, the order/fill path and
the outcome path, so signal, fill, stop and max R can be checked by hand.

    python agents/verify/spot_check.py                  # 10 random trades (seed 20260927) + DST picks
    python agents/verify/spot_check.py <trade_id> ...   # specific trades
"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import compare  # noqa: E402
import indep  # noqa: E402

LON = ZoneInfo("Europe/London")
NY = ZoneInfo("America/New_York")
_raw_cache = {}


def raw_rows(t_from, t_to):
    """Raw CSV rows (as parsed from text) with UTC ts in [t_from, t_to]."""
    out = []
    y0 = datetime.fromtimestamp(t_from, timezone.utc).year
    y1 = datetime.fromtimestamp(t_to, timezone.utc).year
    for y in range(y0, y1 + 1):
        if y not in _raw_cache:
            with open(indep.RAW + "\\" + f"{y}.csv") as f:
                _raw_cache[y] = f.read().splitlines()[1:]
        lines = _raw_cache[y]
        lo_s = datetime.fromtimestamp(t_from, timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        hi_s = datetime.fromtimestamp(t_to, timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        # lines are sorted by their text timestamp, so bisect on the text
        import bisect
        keys = [ln[:19] for ln in lines] if f"k{y}" not in _raw_cache else _raw_cache[f"k{y}"]
        _raw_cache[f"k{y}"] = keys
        a, b = bisect.bisect_left(keys, lo_s), bisect.bisect_right(keys, hi_s)
        for ln in lines[a:b]:
            d, o, h, l, c, v = ln.split(",")
            ts = int(datetime.strptime(d[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp())
            out.append((ts, d[:16], float(o), float(h), float(l), float(c)))
    return out


def lon(ts):
    return datetime.fromtimestamp(ts, timezone.utc).astimezone(LON).strftime("%a %Y-%m-%d %H:%M %Z")


def show(tid, T, O, m, bars, ema):
    t = T.loc[tid]
    d, s, a, f, fs = int(t.dir), int(t.sig), int(t.arm), int(t.fill_bar), int(t.first_sig)
    oc = O.loc[tid].set_index("stop_type")
    c = oc.loc["candle"]
    print("=" * 110)
    print(f"{tid}  mode={t['mode']} dir={d:+d}  fill {t.fill_lon} London  (engine fill_ts {t.fill_ts} = {lon(t.fill_ts)})")
    print(f"  engine: arm={a} first_sig={fs} sig={s} fill_bar={f} fill_k={int(t.fill_k)} entry={t.entry_level} "
          f"fill_px={t.fill_px} ema_sig={t.ema_sig:.4f}")
    print(f"  engine candle stop={c.stop_px} risk={c.risk:.4f} amb={int(c.amb_fill)} mfe_60={c.mfe_60:.4f} "
          f"mfe_eod={c.mfe_eod:.4f} stopped_eod={int(c.stopped_eod)} t_stop={c.t_stop} t_1R={c['t_1R']} "
          f"rclose_eod={c.rclose_eod:.4f} r_stop={c.r_stop}")
    # --- 3m bars rebuilt by hand from the raw text rows ---
    b_lo, b_hi = max(a - 2, 0), f + 1
    if b_hi - b_lo > 45:
        idx = list(range(b_lo, b_lo + 20)) + list(range(b_hi - 20, b_hi + 1))
    else:
        idx = list(range(b_lo, b_hi + 1))
    print("  3m bars (rebuilt here from raw CSV text; EMA from indep.ema_tv):")
    for j in idx:
        rows = raw_rows(int(bars["ts"][j]), int(bars["ts"][j]) + 179)
        o_, h_, l_, c_ = rows[0][2], max(r[3] for r in rows), min(r[4] for r in rows), rows[-1][5]
        e = ema[j]
        side = "above" if c_ > e else "below"
        col = "bear" if c_ < o_ else ("bull" if c_ > o_ else "doji")
        tag = " <arm" if j == a else ""
        tag += " <first_sig" if j == fs else ""
        tag += " <sig" if j == s else ""
        tag += " <fill bar" if j == f else ""
        print(f"    [{j}] {lon(int(bars['ts'][j]))}  O={o_:.3f} H={h_:.3f} L={l_:.3f} C={c_:.3f} EMA={e:.3f} "
              f"{side:5s} {col}{tag}")
    # --- 1m order path from the signal close to the fill ---
    lvl = t.entry_level
    k_from, k_to = int(bars["i1"][s]), int(t.fill_k)
    print(f"  1m rows from the (last) signal close to the fill (order level {lvl}; long fills on high > level, "
          f"short on low < level):")
    rows = raw_rows(int(m["ts"][k_from]), int(m["ts"][k_to]))
    for r in rows[-12:]:
        trig = (r[3] > lvl) if d == 1 else (r[4] < lvl)
        print(f"    {r[1]} UTC = {lon(r[0])}  O={r[2]} H={r[3]} L={r[4]} C={r[5]}  {'FILL' if trig else ''}")
    # --- outcome path: new extremes before the stop, the stop row, and the session end ---
    k0, kend = int(t.fill_k), int(m["sess_end_idx"][int(t.fill_k)])
    rows = raw_rows(int(m["ts"][k0]), int(m["ts"][kend]))
    stop = c.stop_px
    best, best_row, stop_row = -np.inf, None, None
    print(f"  outcome path, candle stop {stop} (rows that set a new favourable extreme, the stop row, last row):")
    for i, r in enumerate(rows):
        adv = r[4] if d == 1 else r[3]
        fav = r[3] if d == 1 else r[4]
        if (d == 1 and adv <= stop) or (d == -1 and adv >= stop):
            stop_row = r
            print(f"    STOP  +{(r[0] - rows[0][0]) // 60}m {r[1]} UTC = {lon(r[0])}  O={r[2]} H={r[3]} L={r[4]}")
            break
        if d * fav > best:
            best, best_row = d * fav, r
            if i < 3 or len(rows) < 400 or i % 1 == 0:
                print(f"    new max +{(r[0] - rows[0][0]) // 60}m {r[1]} UTC = {lon(r[0])}  fav={fav}  "
                      f"R={(d * fav - d * t.fill_px) / c.risk:.4f}")
    last = rows[-1]
    print(f"    session last row {last[1]} UTC = {lon(last[0])} (NY {datetime.fromtimestamp(last[0], timezone.utc).astimezone(NY):%H:%M %Z})"
          f"  close={last[5]}; next raw row after it: "
          f"{raw_rows(last[0] + 60, last[0] + 3 * 86400)[0][1] if raw_rows(last[0] + 60, last[0] + 3 * 86400) else 'none'} UTC")
    hand_mfe = min((best - d * t.fill_px) / c.risk, 20.0) if best_row is not None and stop_row is not rows[0] else 0.0
    print(f"  hand: max R before stop = {hand_mfe:.4f} (engine mfe_eod {c.mfe_eod:.4f}); "
          f"stopped={'yes' if stop_row else 'no'} (engine {int(c.stopped_eod)})")


def main():
    m = compare.load_all()
    bars = indep.make_bars(m, 3)
    ema = indep.ema_tv(bars["c"], 10)
    u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl")
    T = u["trades"].set_index("trade_id")
    O = u["outcomes"]
    if len(sys.argv) > 1:
        ids = sys.argv[1:]
    else:
        rng = np.random.default_rng(20260927)
        ids = list(T.index[rng.choice(len(T), 10, replace=False)])
    O = O[O.trade_id.isin(ids)].set_index("trade_id")
    for tid in ids:
        show(tid, T, O, m, bars, ema)


if __name__ == "__main__":
    main()
