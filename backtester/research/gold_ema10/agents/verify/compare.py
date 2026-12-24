"""Run the independent implementation (indep.py) on sample windows and compare trade by trade with
output/universe_3m_ema10.pkl (join on mode + dir + fill_ts).

    python agents/verify/compare.py            # default windows, default options
    python agents/verify/compare.py --fixed-cancel-first --horizon le --stop-r gap
"""
import argparse
import pickle
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import indep  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
# intermediates (parsed raw CSVs, join tables) live outside the project; recreated on demand
WORK = Path(r"C:\Users\dasay\AppData\Local\Temp\claude\c--personalDev-ChartVisualiser"
            r"\5c3a895b-5ba8-48f1-adeb-0582beb42046\scratchpad\verify_work")
WORK.mkdir(parents=True, exist_ok=True)
CACHE = WORK / "m1_raw.pkl"  # parsed raw CSVs
WINDOWS = {  # session-date ranges (NY session date, inclusive)
    "2020-03": ("2020-03-01", "2020-03-31"),   # GMT + US/UK DST mismatch (9-27 Mar)
    "2023-07": ("2023-07-01", "2023-07-31"),   # BST
    "2024-10/11": ("2024-10-21", "2024-11-08"),  # autumn DST mismatch (28 Oct - 1 Nov)
    "2026-01": ("2026-01-01", "2026-01-31"),   # GMT, recent
}
WARMUP_DAYS = 12
MODES = ["fixed", "trail", "next"]
OUT_COLS = (["stop_px", "risk", "amb_fill", "r_stop", "t_stop", "t_max"]
            + [f"mfe_{h}" for h in indep.HORIZONS + ["eod"]]
            + [f"stopped_{h}" for h in indep.HORIZONS + ["eod"]]
            + [f"rclose_{h}" for h in indep.HORIZONS + ["eod"]]
            + [f"t_{x}R" for x in indep.XR])


def day(s):
    return int((pd.Timestamp(s) - pd.Timestamp("1970-01-01")) // pd.Timedelta(days=1))


def load_all():
    if CACHE.exists():
        with open(CACHE, "rb") as f:
            return pickle.load(f)
    m = indep.load_m1_raw(range(2020, 2027))
    with open(CACHE, "wb") as f:
        pickle.dump(m, f, protocol=4)
    return m


def run_window(m, bars, lo, hi, opts):
    """All modes x dirs for sessions lo..hi (days since epoch). EMA/ATR start WARMUP_DAYS before."""
    t_lo = (lo - WARMUP_DAYS) * 86400
    t_hi = (hi + 4) * 86400
    b_start = int(np.searchsorted(bars["ts"], t_lo))
    b_end = int(np.searchsorted(bars["ts"], t_hi))
    ema = np.full(len(bars["ts"]), np.nan)
    ema[b_start:b_end] = indep.ema_tv(bars["c"][b_start:b_end], 10)
    atr = np.full(len(bars["ts"]), np.nan)
    atr[b_start:b_end] = indep.atr_tv(bars["h"][b_start:b_end], bars["l"][b_start:b_end],
                                      bars["c"][b_start:b_end], 14)
    rows = []
    for mode in MODES:
        for d in (1, -1):
            for t in indep.run_orders(bars, m, ema, mode, d, b_start, b_end, opts):
                s = t["sig"]
                if not (lo <= m["sess_ny"][t["fill_k"]] <= hi):
                    continue
                stop = bars["l"][s] if d == 1 else bars["h"][s]
                t.update(indep.simulate(m, t["fill_k"], t["fill_px"], stop, d, opts))
                t["sig_ts"] = int(bars["ts"][s])
                t["ema_sig"] = ema[s]
                t["atr_sig"] = atr[s]
                t["sess_ny"] = int(m["sess_ny"][t["fill_k"]])
                t["lon_min"] = int(m["lon_min"][t["fill_k"]])
                rows.append(t)
    return pd.DataFrame(rows), ema, atr


def compare(mine, eng_t, eng_o, label, verbose=True):
    key = ["mode", "dir", "fill_ts"]
    e = eng_t.merge(eng_o[eng_o.stop_type == "candle"], on="trade_id", suffixes=("", "_o"))
    j = mine.merge(e, on=key, how="outer", suffixes=("_me", "_en"), indicator=True)
    summary = {}
    for (mode, d), g in j.groupby(["mode", "dir"]):
        summary[(mode, d)] = g["_merge"].value_counts().to_dict()
    both = j[j["_merge"] == "both"].copy()
    diffs = {}
    int_cols = ["sig", "first_sig", "arm", "fill_bar", "fill_k", "sig_ts", "sess_ny", "lon_min"]
    for col in int_cols:
        bad = both[f"{col}_me"] != both[f"{col}_en"]
        diffs[col] = int(bad.sum())
    for col in ["entry_level", "fill_px", "ema_sig", "atr_sig"] + OUT_COLS:
        a = both[f"{col}_me"].astype(float).to_numpy()
        b = both[f"{col}_en"].astype(float).to_numpy()
        tol = 1e-6 if col in ("entry_level", "fill_px", "stop_px") else (1e-3 if col not in ("ema_sig", "atr_sig") else 1e-6)
        same = (np.isnan(a) & np.isnan(b)) | (np.abs(a - b) <= tol * np.maximum(1.0, np.abs(b)))
        diffs[col] = int((~same).sum())
    if verbose:
        print(f"\n=== {label}: mine {len(mine)}  engine {len(e)}  matched {len(both)}")
        for k, v in summary.items():
            print("  ", k, v)
        print("   field mismatches among matched:", {k: v for k, v in diffs.items() if v})
    return j, both, diffs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixed-cancel-first", action="store_true")
    ap.add_argument("--next-low-cancel", action="store_true")
    ap.add_argument("--horizon", default="lt")
    ap.add_argument("--stop-r", default="fixed")
    ap.add_argument("--txr", default="r")
    ap.add_argument("--save", default="")
    args = ap.parse_args()
    opts = indep.Opts(fixed_cancel_first=args.fixed_cancel_first, next_low_cancel=args.next_low_cancel,
                      horizon=args.horizon, stop_r=args.stop_r, txr=args.txr)
    t0 = time.time()
    m = load_all()
    bars = indep.make_bars(m, 3)
    print(f"loaded {len(m['ts'])} 1m rows, {len(bars['ts'])} 3m bars in {time.time() - t0:.1f}s; opts={opts}")
    u = pd.read_pickle(ROOT / "output" / "universe_3m_ema10.pkl")
    T, O = u["trades"], u["outcomes"]
    allj = []
    for label, (a, b) in WINDOWS.items():
        lo, hi = day(a), day(b)
        mine, _, _ = run_window(m, bars, lo, hi, opts)
        et = T[(T.sess_ny >= lo) & (T.sess_ny <= hi)]
        eo = O[O.trade_id.isin(et.trade_id)]
        j, both, diffs = compare(mine, et, eo, label)
        j["window"] = label
        allj.append(j)
    if args.save:
        pd.concat(allj, ignore_index=True).to_pickle(WORK / args.save)


if __name__ == "__main__":
    main()
