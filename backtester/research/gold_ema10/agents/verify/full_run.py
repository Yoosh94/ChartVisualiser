"""Full-history run of the independent implementation (all 3m bars 2020-01-01 -> 2026-09-21) and
comparison with the whole universe: trade set, every trade column, and every outcome column for all
six stop types.

    python agents/verify/full_run.py            # writes full_*.pkl to compare.WORK
"""
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import compare  # noqa: E402
import indep  # noqa: E402
from pivot_variants import pivot  # noqa: E402

HERE = compare.WORK  # intermediates go to the work folder, not the project
OPTS = indep.Opts(next_low_cancel=True, stop_r="gap", txr="px_mirror")
OOS_START = int(pd.Timestamp("2025-01-01", tz="Europe/London").timestamp())


def my_features(t, bars, m, ema, atr):
    d, s, a, f, k = t["dir"], t["sig"], t["arm"], t["fill_bar"], t["fill_k"]
    o, h, l, c = bars["o"][s], bars["h"][s], bars["l"][s], bars["c"][s]
    lon = pd.Timestamp(int(m["ts"][k]), unit="s", tz="UTC").tz_convert("Europe/London")
    lon_min = lon.hour * 60 + lon.minute
    slot = lon_min // 30 * 30
    ldn_day = int((lon.tz_localize(None).normalize() - pd.Timestamp("1970-01-01")) // pd.Timedelta(days=1))
    out = dict(sig_o=o, sig_h=h, sig_l=l, sig_c=c, ema_sig=ema[s], atr_sig=atr[s],
               gap_slip=d * (t["fill_px"] - t["entry_level"]), sig_range_atr=(h - l) / atr[s],
               sig_body_frac=abs(c - o) / (h - l) if h > l else np.nan,
               close_ema_atr=d * (c - ema[s]) / atr[s],
               leg_bars=s - a, leg_bars_first=t["first_sig"] - a,
               pend_bars=f - s, pend_bars_first=f - t["first_sig"],
               lon_min=lon_min, lon_dow=lon.dayofweek, slot30=f"{slot // 60:02d}:{slot % 60:02d}",
               sess_ldn=ldn_day + (1 if lon.dayofweek == 6 else 0),
               is_oos=bool(m["ts"][k] >= OOS_START), fill_lon=lon.strftime("%Y-%m-%d %H:%M"),
               year_lon=lon.year, sig_ts=int(bars["ts"][s]))
    for kk in (1, 2, 3, 5, 10):
        out[f"ema_slope_{kk}"] = d * (ema[s] - ema[s - kk]) / atr[s]
    return out


def stops_for(t, bars, atr):
    d, s, a = t["dir"], t["sig"], t["arm"]
    cand = bars["l"][s] if d == 1 else bars["h"][s]
    src = bars["l"] if d == 1 else bars["h"]
    leg = src[a:s + 1].min() if d == 1 else src[a:s + 1].max()
    return dict(candle=cand, candle_b10=cand - d * 0.10 * atr[s], atr10=t["fill_px"] - d * atr[s],
                atr15=t["fill_px"] - d * 1.5 * atr[s], leg=leg,
                # engine-equivalent pivot: at/below the candle, candle fallback (my SPEC-only reading used
                # strictly-below + leg fallback, which differs on 68 of 109,297 trades)
                pivot=pivot(bars, d, s, 2, 40, False, True, cand, beyond_strict=False))


def main():
    t0 = time.time()
    m = compare.load_all()
    bars = indep.make_bars(m, 3)
    nb = len(bars["ts"])
    ema = indep.ema_tv(bars["c"], 10)   # seeded at the first bar of the data (as TradingView would)
    atr = indep.atr_tv(bars["h"], bars["l"], bars["c"], 14)
    rows = []
    for mode in compare.MODES:
        for d in (1, -1):
            tr = indep.run_orders(bars, m, ema, mode, d, 0, nb, OPTS)
            print(f"{mode} {d:+d}: {len(tr)} fills  ({time.time() - t0:.0f}s)", flush=True)
            rows += tr
    mine = pd.DataFrame(rows)
    feats = pd.DataFrame([my_features(t, bars, m, ema, atr) for t in rows])
    mine = pd.concat([mine, feats], axis=1)
    print(f"features done ({time.time() - t0:.0f}s)", flush=True)
    u = pd.read_pickle(compare.ROOT / "output" / "universe_3m_ema10.pkl")
    T, O = u["trades"], u["outcomes"]
    j = mine.merge(T, on=["mode", "dir", "fill_ts"], how="outer", suffixes=("_me", "_en"), indicator=True)
    print(j.groupby(["mode", "dir"])["_merge"].value_counts().unstack(fill_value=0))
    both = j[j._merge == "both"].copy()
    both.to_pickle(HERE / "full_trades_join.pkl")
    j[j._merge != "both"].to_pickle(HERE / "full_trades_unmatched.pkl")
    # trade columns
    exact = ["sig", "first_sig", "arm", "fill_bar", "fill_k", "sig_ts", "lon_min", "lon_dow", "slot30",
             "sess_ldn", "is_oos", "fill_lon"]
    for c in exact:
        print(f"  {c:14s} mismatches {(both[c + '_me'] != both[c + '_en']).sum()}")
    print(f"  sess_ny        mismatches {(m['sess_ny'][both.fill_k_me.to_numpy()] != both.sess_ny.to_numpy()).sum()}")
    print(f"  year(=London fill year) mismatches {(both.year_lon != both.year).sum()}")
    for c in ["entry_level", "fill_px", "sig_o", "sig_h", "sig_l", "sig_c", "ema_sig", "atr_sig", "gap_slip",
              "sig_range_atr", "sig_body_frac", "close_ema_atr"]:
        a, b = both[c + "_me"].astype(float), both[c + "_en"].astype(float)
        bad = ~((a.isna() & b.isna()) | np.isclose(a, b, rtol=1e-6, atol=1e-9))
        print(f"  {c:14s} mismatches {bad.sum()}  max|diff| {np.nanmax(np.abs(a - b)):.3g}")
    for c in ["leg_bars", "leg_bars_first"]:
        print(f"  engine leg_bars == my {c}: {(both[c] == both['leg_bars_en'] if c != 'leg_bars' else both['leg_bars_me'] == both['leg_bars_en']).mean():.4f}")
    for c in ["pend_bars", "pend_bars_first"]:
        print(f"  engine pend_bars == my {c}: {(both[c] == both['pend_bars_en'] if c != 'pend_bars' else both['pend_bars_me'] == both['pend_bars_en']).mean():.4f}")
    for kk in (1, 2, 3, 5, 10):
        ok = np.isclose(both[f"ema_slope_{kk}"], both["ema_slope_atr"], rtol=1e-6, atol=1e-9)
        print(f"  ema_slope_atr == d*(ema[s]-ema[s-{kk}])/atr: {ok.mean():.4f}")
    print(f"trade compare done ({time.time() - t0:.0f}s)", flush=True)
    # outcomes, all stop types
    cols = compare.OUT_COLS + ["risk_atr", "mae_eod"]
    tts = [dict(dir=int(d), sig=int(s), arm=int(a), fill_px=float(p), fill_k=int(k))
           for d, s, a, p, k in zip(both.dir, both.sig_me, both.arm_me, both.fill_px_me, both.fill_k_me)]
    my_stops = [stops_for(tt, bars, atr) for tt in tts]
    for st in ["candle", "candle_b10", "atr10", "atr15", "leg", "pivot"]:
        res = []
        for tt, sp in zip(tts, my_stops):
            r = indep.simulate(m, tt["fill_k"], tt["fill_px"], float(sp[st]), tt["dir"], OPTS)
            r["risk_atr"] = r["risk"] / atr[tt["sig"]]
            res.append(r)
        mine_o = pd.DataFrame(res)
        mine_o["trade_id"] = both.trade_id.to_numpy()
        mine_o.to_pickle(HERE / f"full_out_{st}.pkl")
        E = O[O.stop_type == st].set_index("trade_id").reindex(both.trade_id)
        cnt = {}
        for c in cols:
            a = mine_o[c].to_numpy(float)
            b = E[c].to_numpy(float)
            same = (np.isnan(a) & np.isnan(b)) | (np.abs(a - b) <= 1e-3 * np.maximum(1.0, np.abs(b)))
            if (~same).sum():
                cnt[c] = int((~same).sum())
                for i in np.flatnonzero(~same)[:3]:
                    print(f"     e.g. {both.trade_id.iloc[i]} {st} {c}: mine {a[i]!r} engine {b[i]!r}")
        print(f"  {st:11s} outcome column mismatches over {len(both)} trades: {cnt}  ({time.time() - t0:.0f}s)",
              flush=True)
    print(f"done ({time.time() - t0:.0f}s)")


if __name__ == "__main__":
    main()
