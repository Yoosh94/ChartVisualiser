"""Independent re-derivation of the three candidate filters from raw 1m data, using only what is
known at the signal candle's close (sig_ts + 180 s), compared with the owning agents' tables:

  zones  : features/zones.pkl  zone_ob_30_room_R   ("open air" = >= 10)
  levels : features/levels.pkl lvl_ny_DO            ("DO touch" = bounce | sweep | reclaim)
  trend  : features/trend.pkl  trend_30_slope_align (+ trend_30_slope_atr)

Nothing here imports engine.py or the agents' code: bars, EMA, ATR come from agents/verify/indep.py
(raw CSV parser), swings / order blocks / kills are plain loops written from the reports' text, and
every "known at the signal close" test is done on timestamps, not on 1m row numbers.

    python agents/verify/features_check.py            # stratified 300-trade sample + full universe
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import compare  # noqa: E402
import indep  # noqa: E402

ROOT = compare.ROOT
ROOM_CAP = 20.0
LON = "Europe/London"


# ----------------------------------------------------------------------------------------------
# zones: 30m order blocks (reports/zones.md section 9), written as a bar-by-bar state machine
# ----------------------------------------------------------------------------------------------
def order_blocks(b, brk_in_extreme=True):
    """All 30m order blocks. Demand: the current swing high (h >= 2 bars before, > 2 bars after,
    known at the close of p+2) is broken by the first later close above it; the OB is the last
    bearish candle between the swing high and the lowest low before the break; created at the
    break bar's close; killed at the close of the first later bar closing below its bottom.
    Supply is the mirror (swing low, first close below it, last bullish candle before the highest
    high, killed by a close above its top)."""
    o, h, l, c, ts = b["o"], b["h"], b["l"], b["c"], b["ts"]
    n = len(c)
    rows = []
    for side in (1, -1):
        cur, broken = None, True
        for i in range(n):
            # (1) bar i closes: break of the swing that was current before this close?
            if cur is not None and not broken:
                brk = c[i] > h[cur] if side == 1 else c[i] < l[cur]
                if brk:
                    broken = True
                    # extreme of the move before the break: bars strictly between swing and break
                    # bar (my first reading), or including the break bar and then stepping back one
                    # bar if the break bar itself holds it (the zones agent's reading)
                    seg = range(cur + 1, i + 1) if brk_in_extreme else range(cur + 1, i)
                    if len(seg):
                        if side == 1:                  # lowest low (last occurrence)
                            ext = min(seg, key=lambda j: (l[j], -j))
                        else:                          # highest high (last occurrence)
                            ext = min(seg, key=lambda j: (-h[j], -j))
                        ext = min(ext, i - 1)
                        cand = [j for j in range(cur + 1, ext + 1)
                                if (c[j] < o[j] if side == 1 else c[j] > o[j])]
                        if cand:
                            j = cand[-1]
                            rows.append((side, j, i, h[j], l[j]))
            # (2) bar i's close confirms a swing at p = i - 2
            p = i - 2
            if p >= 2:
                if side == 1:
                    ok = h[p] >= h[p - 1] and h[p] >= h[p - 2] and h[p] > h[p + 1] and h[p] > h[p + 2]
                else:
                    ok = l[p] <= l[p - 1] and l[p] <= l[p - 2] and l[p] < l[p + 1] and l[p] < l[p + 2]
                if ok:
                    cur, broken = p, False
    z = pd.DataFrame(rows, columns=["side", "bar_ob", "bar_create", "top", "bottom"])
    # kills: first later 30m close beyond the far edge
    kill = np.full(len(z), -1)
    for r in range(len(z)):
        s, i0, top, bot = z.side[r], z.bar_create[r], z.top[r], z.bottom[r]
        cc = c[i0 + 1:]
        hit = np.flatnonzero(cc < bot) if s == 1 else np.flatnonzero(cc > top)
        if len(hit):
            kill[r] = i0 + 1 + hit[0]
    z["bar_kill"] = kill
    z["created_ts"] = ts[z.bar_create.to_numpy()] + 1800
    z["killed_ts"] = np.where(kill >= 0, ts[np.maximum(kill, 0)] + 1800, np.iinfo(np.int64).max)
    return z


def room_R(tr, b3, atr3, zones):
    """Room (planned candle_b10 R) from the planned entry to the nearest opposing OB alive at the
    signal close; capped at 20 (also when there is no opposing zone at all). Returns
    (room_R, uncapped distance in $, number of alive opposing zones beyond the entry)."""
    zs = {s: zones[zones.side == s] for s in (1, -1)}
    arr = {s: (g.created_ts.to_numpy(), g.killed_ts.to_numpy(), g.top.to_numpy(), g.bottom.to_numpy())
           for s, g in zs.items()}
    out_r, out_d, out_n = [], [], []
    for d, s, sts in zip(tr.dir.to_numpy(), tr.sig.to_numpy(), tr.sig_ts.to_numpy()):
        t = sts + 180
        cr, kl, top, bot = arr[-d]                       # opposing side: supply for a long
        alive = (cr <= t) & (kl > t)
        if d == 1:
            entry = b3["h"][s]
            risk = entry - (b3["l"][s] - 0.10 * atr3[s])
            m = alive & (top > entry)
            dist = np.maximum(bot[m] - entry, 0.0)
        else:
            entry = b3["l"][s]
            risk = (b3["h"][s] + 0.10 * atr3[s]) - entry
            m = alive & (bot < entry)
            dist = np.maximum(entry - top[m], 0.0)
        dmin = float(dist.min()) if len(dist) else np.inf
        out_r.append(min(dmin / risk, ROOM_CAP))
        out_d.append(dmin)
        out_n.append(int(m.sum()))
    return np.array(out_r), np.array(out_d), np.array(out_n)


# ----------------------------------------------------------------------------------------------
# levels: NY day open (reports/levels.md, "Level definitions" + "Interaction definitions")
# ----------------------------------------------------------------------------------------------
def do_interaction(tr, m, b3, atr3, W=20, k=0.10):
    sess1 = m["sess_ny"]
    first_row = {}
    new = np.r_[True, sess1[1:] != sess1[:-1]]
    for r in np.flatnonzero(new):
        first_row[int(sess1[r])] = int(r)
    out, dov = [], []
    for d, s, a in zip(tr.dir.to_numpy(), tr.sig.to_numpy(), tr.arm.to_numpy()):
        sess = int(sess1[b3["i0"][s]])                   # the signal bar's NY session
        r0 = first_row[sess]                             # its first 1m bar (23:00 / 22:00 London)
        DO = m["o"][r0]
        f3 = int(np.searchsorted(b3["i0"], r0, "right") - 1)   # 3m bar holding that 1m bar
        start = max(a - W, f3 + 1, 0)                    # the defining bar itself is excluded
        tol = k * atr3[s]
        sc = b3["c"][s]
        dov.append(DO)
        if (d == 1 and DO > sc) or (d == -1 and DO < sc):
            out.append("opp")
            continue
        if start > s:
            out.append("none")
            continue
        lo, hi, cl = b3["l"][start:s + 1], b3["h"][start:s + 1], b3["c"][start:s + 1]
        if d == 1:
            if cl.min() < DO - tol:
                out.append("reclaim")
            elif lo.min() < DO - tol:
                out.append("sweep")
            elif lo.min() <= DO + tol:
                out.append("bounce")
            else:
                out.append("none")
        else:
            if cl.max() > DO + tol:
                out.append("reclaim")
            elif hi.max() > DO + tol:
                out.append("sweep")
            elif hi.max() >= DO - tol:
                out.append("bounce")
            else:
                out.append("none")
    return np.array(out, dtype=object), np.array(dov)


# ----------------------------------------------------------------------------------------------
# trend: 30m EMA21 slope over 3 completed bars / 30m ATR14, 0.15 dead zone (reports/trend.md s.6)
# ----------------------------------------------------------------------------------------------
def slope_align(tr, b30):
    e21 = indep.ema_tv(b30["c"], 21)
    a30 = indep.atr_tv(b30["h"], b30["l"], b30["c"], 14)
    close_ts = b30["ts"] + 1800
    t = tr.sig_ts.to_numpy() + 180
    J = np.searchsorted(close_ts, t, "right") - 1       # last 30m bar complete at the signal close
    assert (close_ts[J] <= t).all() and (close_ts[np.minimum(J + 1, len(close_ts) - 1)] > t).all()
    sl = np.where(J >= 3, (e21[J] - e21[np.maximum(J - 3, 0)]) / a30[J], np.nan)
    slope = np.where(sl > 0.15, 1, np.where(sl < -0.15, -1, 0))
    d = tr.dir.to_numpy()
    align = np.where(slope == d, "with", np.where(slope == -d, "against", "neutral"))
    return align.astype(object), sl, b30["ts"][J]


# ----------------------------------------------------------------------------------------------
def sample(T, seed=20260927, per_cell=10):
    """50 trades per mode x dir: 10 each of Monday session, fill 06:00-06:15 London, fill
    23:00-23:15 London, random GMT, random BST."""
    rng = np.random.default_rng(seed)
    sess_dow = pd.to_datetime(T.sess_ny, unit="D").dt.dayofweek.to_numpy()
    bst = (pd.to_datetime(T.fill_ts, unit="s", utc=True).dt.tz_convert(LON)
           .map(lambda x: x.dst() != pd.Timedelta(0)).to_numpy())
    strata = {"monday": sess_dow == 0,
              "fill 06:00-06:15": (T.lon_min >= 360) & (T.lon_min < 375),
              "fill 23:00-23:15": (T.lon_min >= 1380) & (T.lon_min < 1395),
              "GMT": ~bst, "BST": bst}
    picks = []
    for mode in ("fixed", "trail", "next"):
        for d in (1, -1):
            cell = (T["mode"] == mode).to_numpy() & (T.dir == d).to_numpy()
            for name, msk in strata.items():
                idx = np.flatnonzero(cell & np.asarray(msk))
                for i in rng.choice(idx, per_cell, replace=False):
                    picks.append((i, name))
    S = T.iloc[[i for i, _ in picks]].copy()
    S["stratum"] = [nm for _, nm in picks]
    S["bst"] = bst[[i for i, _ in picks]]
    return S


def compare_all(tr, zones, m, b3, b30, atr3, fz, fl, ft):
    r, dist, nz = room_R(tr, b3, atr3, zones)
    do_c, do_v = do_interaction(tr, m, b3, atr3)
    al, sl, jts = slope_align(tr, b30)
    ids = tr.trade_id.to_numpy()
    res = pd.DataFrame({
        "trade_id": ids,
        "room_me": r, "room_en": fz.loc[ids, "zone_ob_30_room_R"].to_numpy(float),
        "room_dist": dist, "n_opp_alive": nz,
        "do_me": do_c, "do_en": fl.loc[ids, "lvl_ny_DO"].astype(str).to_numpy(), "DO": do_v,
        "al_me": al, "al_en": ft.loc[ids, "trend_30_slope_align"].astype(str).to_numpy(),
        "sl_me": sl, "sl_en": ft.loc[ids, "trend_30_slope_atr"].to_numpy(float),
        "jts_me": jts, "jts_en": ft.loc[ids, "trend_30_htf_ts"].to_numpy(),
    })
    res["room_ok"] = np.isclose(res.room_me, res.room_en, rtol=1e-5, atol=1e-6)
    res["openair_ok"] = (res.room_me >= 10) == (res.room_en >= 10)
    res["do_ok"] = res.do_me == res.do_en
    touch = ("bounce", "sweep", "reclaim")
    res["dotouch_ok"] = np.isin(res.do_me, touch) == np.isin(res.do_en, touch)
    res["al_ok"] = res.al_me == res.al_en
    res["sl_ok"] = (np.isnan(res.sl_me) & np.isnan(res.sl_en)) | np.isclose(res.sl_me, res.sl_en, rtol=1e-4, atol=1e-6)
    res["jts_ok"] = res.jts_me == res.jts_en
    return res


def main():
    m = compare.load_all()
    b3 = indep.make_bars(m, 3)
    b30 = indep.make_bars(m, 30)
    atr3 = indep.atr_tv(b3["h"], b3["l"], b3["c"], 14)
    u = pd.read_pickle(ROOT / "output" / "universe_3m_ema10.pkl")
    T = u["trades"]
    assert np.array_equal(b3["ts"][T.sig.to_numpy()], T.sig_ts.to_numpy())
    fz = pd.read_pickle(ROOT / "features" / "zones.pkl")
    fl = pd.read_pickle(ROOT / "features" / "levels.pkl")
    ft = pd.read_pickle(ROOT / "features" / "trend.pkl")
    print("feature tables:", fz.shape, fl.shape, ft.shape,
          "| zone_ob_30_room_R max", fz.zone_ob_30_room_R.max(), "NaN", int(fz.zone_ob_30_room_R.isna().sum()),
          "| lvl_ny_DO", fl.lvl_ny_DO.astype(str).value_counts().to_dict(),
          "| trend_30_slope_align", ft.trend_30_slope_align.astype(str).value_counts().to_dict())

    zones = order_blocks(b30)
    theirs = pd.read_pickle(ROOT / "agents" / "zones" / "zones_ob_30.pkl")
    key = ["side", "created_ts", "top", "bottom"]
    mine_k = zones.assign(k_ts=np.where(zones.killed_ts == np.iinfo(np.int64).max, -1, zones.killed_ts))
    th_k = theirs.assign(k_ts=theirs.killed_ts.fillna(-1).astype(np.int64))
    jz = mine_k[key + ["k_ts"]].merge(th_k[key + ["k_ts"]], on=key, how="outer", suffixes=("_me", "_en"),
                                      indicator=True)
    print(f"\n30m OB zone lists: mine {len(zones)}, zones agent {len(theirs)}; "
          f"{jz._merge.value_counts().to_dict()}; kill-time mismatches among matched: "
          f"{int((jz[jz._merge == 'both'].k_ts_me != jz[jz._merge == 'both'].k_ts_en).sum())}")
    jz[jz._merge != "both"].to_pickle(compare.WORK / "features_zone_diff.pkl")

    S = sample(T)
    rs = compare_all(S, zones, m, b3, b30, atr3, fz, fl, ft)
    rs = rs.merge(S[["trade_id", "mode", "dir", "stratum", "bst", "lon_min", "fill_lon"]], on="trade_id")
    rs.to_pickle(compare.WORK / "features_sample.pkl")
    print(f"\nstratified sample: {len(rs)} trades ({rs.trade_id.nunique()} unique)")
    cols = ["room_ok", "openair_ok", "do_ok", "dotouch_ok", "al_ok", "sl_ok", "jts_ok"]
    print(rs.groupby("stratum")[cols].mean().round(4).to_string())
    print(rs.groupby(["mode", "dir"])[cols].mean().round(4).to_string())
    print("sample coverage: open air", int((rs.room_en >= 10).sum()), "| no opposing zone at all",
          int((rs.n_opp_alive == 0).sum()), "| DO", rs.do_en.value_counts().to_dict(),
          "| align", rs.al_en.value_counts().to_dict())

    ra = compare_all(T, zones, m, b3, b30, atr3, fz, fl, ft)
    ra = ra.merge(T[["trade_id", "mode", "dir", "lon_min", "fill_lon", "is_oos", "sig", "arm", "sig_ts"]],
                  on="trade_id")
    ra.to_pickle(compare.WORK / "features_all.pkl")
    print(f"\nfull universe: {len(ra)} trades, mismatches:",
          {c: int((~ra[c]).sum()) for c in cols})
    for c in cols:
        bad = ra[~ra[c]]
        if len(bad):
            print(f"  {c}: e.g.", bad.head(3)[["trade_id", "room_me", "room_en", "do_me", "do_en",
                                                "al_me", "al_en", "sl_me", "sl_en"]].to_dict("records"))


if __name__ == "__main__":
    main()
