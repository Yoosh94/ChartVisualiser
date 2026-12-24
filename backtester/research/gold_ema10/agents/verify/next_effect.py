"""How much does the engine's undocumented `next`-mode invalidation (cancel if price trades through the
signal candle's far side before filling) change the `next` universe and its results?

Runs indep.run_orders for mode='next' with and without the rule over the full history, simulates
the extra (SPEC-compliant-only) trades, and compares hit rates / TP expectancy (gross, eod) with the
engine's `next` trades, IS only, all day and 06:00-10:00 London.

    python agents/verify/next_effect.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import compare  # noqa: E402
import indep  # noqa: E402
from full_run import stops_for  # noqa: E402

OOS_START = int(pd.Timestamp("2025-01-01", tz="Europe/London").timestamp())
XS = [0.5, 1, 1.5, 2, 3]
TPS = [1, 1.5, 2, 3]


def stats(df, label):
    mfe = df["mfe_eod"].to_numpy()
    out = {"set": label, "n": len(df)}
    for x in XS:
        out[f"P(>={x}R)"] = round(float(np.mean(mfe >= x)), 3)
    for tp in TPS:
        r = np.where(mfe >= tp, tp, df["rclose_eod"].to_numpy())
        out[f"E[TP{tp}]"] = round(float(np.mean(r)), 3)
    out["amb"] = round(float(df["amb_fill"].mean()), 3)
    return out


def main():
    m = compare.load_all()
    bars = indep.make_bars(m, 3)
    nb = len(bars["ts"])
    ema = indep.ema_tv(bars["c"], 10)
    atr = indep.atr_tv(bars["h"], bars["l"], bars["c"], 14)
    base = indep.Opts(stop_r="gap", txr="px_mirror")
    rows = {}
    for rule in (True, False):
        o = indep.Opts(next_low_cancel=rule, stop_r="gap", txr="px_mirror")
        rows[rule] = pd.DataFrame([t for d in (1, -1) for t in indep.run_orders(bars, m, ema, "next", d, 0, nb, o)])
    eng = rows[True].set_index(["dir", "fill_ts"])
    spec = rows[False].set_index(["dir", "fill_ts"])
    extra_idx = spec.index.difference(eng.index)
    lost_idx = eng.index.difference(spec.index)
    print(f"next fills: engine rule {len(eng)}, SPEC (no invalidation) {len(spec)}, extra {len(extra_idx)}, "
          f"engine-only {len(lost_idx)}")
    res = []
    for st in ("candle", "candle_b10", "pivot"):
        out = {}
        for name, df in (("engine", eng), ("spec", spec)):
            recs = []
            for (d, fts), t in df.iterrows():
                tt = dict(dir=int(d), sig=int(t.sig), arm=int(t.arm), fill_px=float(t.fill_px))
                stop = stops_for(tt, bars, atr)[st]
                r = indep.simulate(m, int(t.fill_k), float(t.fill_px), float(stop), int(d), base)
                r.update(dir=int(d), fill_ts=int(fts), lon_min=int(m["lon_min"][int(t.fill_k)]))
                recs.append(r)
            out[name] = pd.DataFrame(recs).set_index(["dir", "fill_ts"])
        extra = out["spec"].loc[extra_idx]
        for win, sel in (("all day", lambda x: np.ones(len(x), bool)),
                         ("06-10 London", lambda x: (x.lon_min >= 360) & (x.lon_min < 600))):
            for name, df in (("engine next", out["engine"]), ("SPEC next", out["spec"]), ("extra only", extra)):
                is_ = df[np.asarray(df.index.get_level_values("fill_ts") < OOS_START) & np.asarray(sel(df))]
                s = stats(is_, name)
                s.update(stop=st, window=win)
                res.append(s)
    res = pd.DataFrame(res)[["stop", "window", "set", "n"] + [f"P(>={x}R)" for x in XS]
                            + [f"E[TP{tp}]" for tp in TPS] + ["amb"]]
    print(res.to_string(index=False))
    res.to_csv(compare.ROOT / "reports" / "verify_next_effect.csv", index=False)


if __name__ == "__main__":
    main()
