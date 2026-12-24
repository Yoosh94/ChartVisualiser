"""Re-simulate every stop type for the sample-window trades with indep.simulate (my stop prices,
already shown equal to the engine's) and compare every outcome column with the universe.

    python agents/verify/resim_all.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import compare  # noqa: E402
import indep  # noqa: E402

OPTS = indep.Opts(next_low_cancel=True, stop_r="gap", txr="px_mirror")
STOPS = {"candle": "candle", "candle_b10": "candle_b10", "atr10": "atr10", "atr15": "atr15",
         "leg": "leg[arm..sig]", "pivot": "pivot[k2]"}


def main():
    m = compare.load_all()
    me = pd.read_pickle(compare.WORK / "stops_me.pkl")
    u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl")
    O = u["outcomes"]
    O = O[O.trade_id.isin(me.index)].set_index(["trade_id", "stop_type"])
    tot, bad_rows = 0, []
    for st in STOPS:
        cnt = {}
        for tid, t in me.iterrows():
            stop = float(O.at[(tid, st), "stop_px"])
            r = indep.simulate(m, int(t.fill_k), float(t.fill_px), stop, int(t.dir), OPTS)
            e = O.loc[(tid, st)]
            for col in compare.OUT_COLS:
                a, b = float(r[col]), float(e[col])
                same = (np.isnan(a) and np.isnan(b)) or abs(a - b) <= 1e-3 * max(1.0, abs(b))
                if not same:
                    cnt[col] = cnt.get(col, 0) + 1
                    bad_rows.append((tid, st, col, a, b))
            tot += 1
        print(f"{st:11s} n={len(me)} column mismatches: {cnt}")
    print("total trade x stop simulated:", tot)
    for b in bad_rows[:30]:
        print("  ", b)


if __name__ == "__main__":
    main()
