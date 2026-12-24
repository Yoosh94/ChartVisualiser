"""Which swing-point tie rule / fallback reproduces the engine's pivot stop?"""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.path.insert(0, str(Path(__file__).parent))
import compare, indep

def pivot(bars, d, s, k, lookback, left_strict, right_strict, fallback, beyond_strict=True):
    src = bars["l"] if d == 1 else bars["h"]
    x = src if d == 1 else -src
    far = x[s]
    for p in range(s - k, max(s - lookback, k) - 1, -1):
        L, R = x[p - k:p], x[p + 1:p + k + 1]
        okL = x[p] < L.min() if left_strict else x[p] <= L.min()
        okR = x[p] < R.min() if right_strict else x[p] <= R.min()
        if okL and okR and (x[p] < far if beyond_strict else x[p] <= far):
            return src[p]
    return fallback


def main():
    me = pd.read_pickle(compare.WORK / "stops_me.pkl")
    u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl")
    T = u["trades"].set_index("trade_id").loc[me.index]
    m = compare.load_all(); bars = indep.make_bars(m, 3)
    for lb in (40, 41):
        for ls, rs in [(True, False), (False, True), (False, False), (True, True)]:
            for fb in ("leg", "candle"):
                vals = [pivot(bars, int(t.dir), int(t.sig), 2, lb, ls, rs, me.at[tid, "leg" if fb == "leg" else "candle"])
                        for tid, t in T.iterrows()]
                ok = np.isclose(np.array(vals, float), me["pivot"].to_numpy(float), rtol=0, atol=1e-6)
                print(f"lookback={lb} left_strict={ls} right_strict={rs} fallback={fb}: match {ok.mean():.4f} ({(~ok).sum()} bad)")


if __name__ == "__main__":
    main()
