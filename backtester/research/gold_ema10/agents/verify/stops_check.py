"""Check the non-candle stop types (candle_b10, atr10, atr15, leg, pivot) against independent
definitions written from SPEC.md, then re-simulate each stop and compare every outcome column.

    python agents/verify/stops_check.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import compare  # noqa: E402
import indep  # noqa: E402

OPTS = indep.Opts(next_low_cancel=True, stop_r="gap", txr="px_mirror")


def leg_variants(bars, t):
    d, a, s, f = t["dir"], t["arm"], t["sig"], t["fill_bar"]
    ext = np.min if d == 1 else np.max
    src = bars["l"] if d == 1 else bars["h"]
    return {
        "arm..sig": ext(src[a:s + 1]),
        "arm+1..sig": ext(src[a + 1:s + 1]),
        "arm..fill-1": ext(src[a:f]),
        "arm..fill": ext(src[a:f + 1]),
    }


def pivot_variants(bars, t, ks=(1, 2, 3, 5), lookback=40):
    """Most recent confirmed swing low (long) / high (short) beyond the signal candle's far side.
    Swing at p with strength k: strictly beyond the k bars on each side; confirmed at the close of
    p+k, which must be <= sig. Search p in [sig-lookback, sig-k]."""
    d, s = t["dir"], t["sig"]
    src = bars["l"] if d == 1 else bars["h"]
    sgn = 1 if d == 1 else -1  # compare on sgn*src: "lower" for longs
    x = sgn * src
    far = x[s]
    out = {}
    for k in ks:
        found = np.nan
        for p in range(s - k, max(s - lookback, k) - 1, -1):
            left = x[p - k:p]
            right = x[p + 1:p + k + 1]
            if x[p] < left.min() and x[p] < right.min() and x[p] < far:
                found = src[p]
                break
        out[f"k{k}"] = found
    return out


def main():
    m = compare.load_all()
    bars = compare.indep.make_bars(m, 3)
    u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl")
    T, O = u["trades"], u["outcomes"]
    rows = []
    for label, (a, b) in compare.WINDOWS.items():
        lo, hi = compare.day(a), compare.day(b)
        mine, ema, atr = compare.run_window(m, bars, lo, hi, OPTS)
        et = T[(T.sess_ny >= lo) & (T.sess_ny <= hi)]
        j = mine.merge(et[["mode", "dir", "fill_ts", "trade_id"]], on=["mode", "dir", "fill_ts"])
        assert len(j) == len(mine) == len(et)
        for _, t in j.iterrows():
            d, s, atrs, fill = int(t["dir"]), int(t["sig"]), float(t["atr_sig"]), float(t["fill_px"])
            cand = bars["l"][s] if d == 1 else bars["h"][s]
            r = dict(trade_id=t["trade_id"], window=label, mode=t["mode"], dir=d, fill_k=int(t["fill_k"]),
                     fill_px=fill, candle=cand, candle_b10=cand - d * 0.10 * atrs,
                     atr10=fill - d * 1.0 * atrs, atr15=fill - d * 1.5 * atrs)
            for k, v in leg_variants(bars, t).items():
                r[f"leg[{k}]"] = v
            for k, v in pivot_variants(bars, t).items():
                r[f"pivot[{k}]"] = v
            rows.append(r)
    me = pd.DataFrame(rows)
    eng = O[O.trade_id.isin(me.trade_id)].pivot(index="trade_id", columns="stop_type", values="stop_px")
    me = me.set_index("trade_id").join(eng, rsuffix="_en")
    print(f"{len(me)} trades in the sample windows")
    for st in ["candle", "candle_b10", "atr10", "atr15"]:
        bad = ~np.isclose(me[st], me[f"{st}_en"], rtol=0, atol=1e-6)
        print(f"  {st:11s} stop_px mismatches: {bad.sum()}")
    for c in [c for c in me.columns if c.startswith("leg[")]:
        print(f"  leg    {c:18s} match rate {np.isclose(me[c], me['leg'], rtol=0, atol=1e-6).mean():.4f}")
    for c in [c for c in me.columns if c.startswith("pivot[")]:
        print(f"  pivot  {c:18s} match rate {np.isclose(me[c], me['pivot'], rtol=0, atol=1e-6).mean():.4f}"
              f"  (nan in mine {me[c].isna().mean():.3f})")
    me.to_pickle(compare.WORK / "stops_me.pkl")


if __name__ == "__main__":
    main()
