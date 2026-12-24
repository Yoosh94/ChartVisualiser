"""Inspect the handful of t_xR mismatches left after the convention alignment."""
import sys, pickle
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).parent))
import indep, compare
j = pd.read_pickle(compare.WORK / "j_v2.pkl")
b = j[j._merge == "both"]
m = compare.load_all()
for x in indep.XR:
    c = f"t_{x}R"
    a, e = b[f"{c}_me"].astype(float), b[f"{c}_en"].astype(float)
    bad = ~((a.isna() & e.isna()) | (np.abs(a - e) < 1e-6))
    for _, r in b[bad].iterrows():
        k0 = int(r.fill_k_me); d = int(r.dir); fill = r.fill_px_me; stop = r.stop_px_me; risk = d * (fill - stop)
        kk = k0 + int(np.nan_to_num(r[f"{c}_me"], nan=r[f"{c}_en"]))  # approx row (no gaps assumed)
        tgt = fill + d * x * risk
        rows = range(k0, k0 + int(np.nanmax([r[f"{c}_me"], r[f"{c}_en"]])) + 2)
        favs = [(k - k0, (m['h'][k] if d == 1 else m['l'][k]), d * ((m['h'][k] if d == 1 else m['l'][k]) - fill) / risk) for k in rows]
        print(r.trade_id, r['mode'], d, c, 'me', r[f"{c}_me"], 'eng', r[f"{c}_en"], f"fill={fill} stop={stop} risk={risk:.6f} target={tgt:.6f}")
        for t_, px, fv in favs:
            if abs(fv - x) < 0.02 or t_ in (r[f"{c}_me"], r[f"{c}_en"]):
                print(f"     +{t_}m px={px} fav={fv!r}")
