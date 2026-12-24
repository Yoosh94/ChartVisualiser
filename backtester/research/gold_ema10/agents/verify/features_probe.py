"""Discrimination checks and hand examples for the three candidate filters.

1. Would a lookahead version have been caught? Re-compute each filter with information from the
   FILL time instead of the signal close and count how many trades change (the stored features
   match the signal-close version exactly, see features_check.py).
2. Timing edge cases: zones created exactly at the signal close, zones created / killed between
   the signal close and the fill, signals closing exactly on a 30m boundary.
3. Hand examples with raw bars (London time).
4. What "open air" selects on (no opposing zone at all vs far zone; planned risk size).

    python agents/verify/features_probe.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import compare  # noqa: E402
import indep  # noqa: E402
from features_check import order_blocks, room_R, do_interaction  # noqa: E402

ROOT = compare.ROOT


def lon(ts):
    return pd.Timestamp(int(ts), unit="s", tz="UTC").tz_convert("Europe/London").strftime("%a %Y-%m-%d %H:%M %Z")


def room_at(tr, b3, atr3, zones, t_col):
    """room_R with zones alive at an arbitrary time column (same geometry as room_R)."""
    t2 = tr.copy()
    t2["sig_ts"] = tr[t_col].to_numpy() - 180          # room_R uses sig_ts + 180 as "now"
    return room_R(t2, b3, atr3, zones)[0]


def main():
    m = compare.load_all()
    b3 = indep.make_bars(m, 3)
    b30 = indep.make_bars(m, 30)
    atr3 = indep.atr_tv(b3["h"], b3["l"], b3["c"], 14)
    u = pd.read_pickle(ROOT / "output" / "universe_3m_ema10.pkl")
    T, O = u["trades"], u["outcomes"]
    fz = pd.read_pickle(ROOT / "features" / "zones.pkl").loc[T.trade_id]
    fl = pd.read_pickle(ROOT / "features" / "levels.pkl").loc[T.trade_id]
    ft = pd.read_pickle(ROOT / "features" / "trend.pkl").loc[T.trade_id]
    zones = order_blocks(b30)
    T = T.assign(sig_close=T.sig_ts + 180, fill_close=T.fill_ts + 60)
    oa = fz.zone_ob_30_room_R.to_numpy() >= 10
    dv = ((T["mode"] == "fixed") & (T.lon_min >= 360) & (T.lon_min < 600)).to_numpy()
    is_ = ~T.is_oos.to_numpy()

    print("=== 1. discrimination: filters recomputed with information up to the FILL instead")
    r_fill = room_at(T, b3, atr3, zones, "fill_close")
    en = fz.zone_ob_30_room_R.to_numpy()
    print(f"zones: room with zones alive at the fill bar's close differs on "
          f"{int((~np.isclose(r_fill, en, rtol=1e-5, atol=1e-6)).sum())} trades, open-air flag on "
          f"{int(((r_fill >= 10) != oa).sum())} (default view {int((((r_fill >= 10) != oa) & dv).sum())})")
    close_ts = b30["ts"] + 1800
    J_sig = np.searchsorted(close_ts, T.sig_close.to_numpy(), "right") - 1
    J_fill = np.searchsorted(close_ts, T.fill_close.to_numpy(), "right") - 1
    J_form = np.searchsorted(b30["ts"], T.sig_ts.to_numpy(), "right") - 1   # the forming bar at the signal
    e21 = indep.ema_tv(b30["c"], 21)
    a30 = indep.atr_tv(b30["h"], b30["l"], b30["c"], 14)

    def align(J):
        sl = (e21[J] - e21[J - 3]) / a30[J]
        s = np.where(sl > 0.15, 1, np.where(sl < -0.15, -1, 0))
        d = T.dir.to_numpy()
        return np.where(s == d, "with", np.where(s == -d, "against", "neutral"))
    stored = ft.trend_30_slope_align.astype(str).to_numpy()
    print(f"trend: J(signal close) == stored J on {np.mean(b30['ts'][J_sig] == ft.trend_30_htf_ts.to_numpy()):.4f}; "
          f"J at the fill differs on {int((J_fill != J_sig).sum())} trades -> align changes on "
          f"{int((align(J_fill) != stored).sum())}; using the still-forming 30m bar would change align on "
          f"{int((align(J_form) != stored).sum())}")
    Tf = T.assign(sig=T.fill_bar)                       # window + opp test through the fill bar
    do_fill, _ = do_interaction(Tf, m, b3, atr3)
    st_do = fl.lvl_ny_DO.astype(str).to_numpy()
    touch = ("bounce", "sweep", "reclaim")
    print(f"levels: extending the window to the fill bar changes lvl_ny_DO on {int((do_fill != st_do).sum())} trades, "
          f"the touch flag on {int((np.isin(do_fill, touch) != np.isin(st_do, touch)).sum())}")

    print("\n=== 2. timing edge cases (handled as 'known at the signal close')")
    _, dist, nz = room_R(T, b3, atr3, zones)
    zs = {s: zones[zones.side == s] for s in (1, -1)}
    at_close = between_new = between_kill = 0
    for d, s, tc, tf_ in zip(T.dir.to_numpy(), T.sig.to_numpy(), T.sig_close.to_numpy(), T.fill_close.to_numpy()):
        z = zs[-d]
        if d == 1:
            above = z.top.to_numpy() > b3["h"][s]
        else:
            above = z.bottom.to_numpy() < b3["l"][s]
        cr, kl = z.created_ts.to_numpy(), z.killed_ts.to_numpy()
        at_close += int(np.any(above & (cr == tc) & (kl > tc)))
        between_new += int(np.any(above & (cr > tc) & (cr <= tf_)))
        between_kill += int(np.any(above & (cr <= tc) & (kl > tc) & (kl <= tf_)))
    print(f"trades with an opposing zone created exactly at the signal close (counted, it is known then): {at_close}")
    print(f"trades with an opposing zone created after the signal close but by the fill (excluded): {between_new}")
    print(f"trades with an opposing zone killed after the signal close but by the fill (still counted alive): {between_kill}")
    on_boundary = (T.sig_close.to_numpy() % 1800 == 0)
    print(f"signals closing exactly on a 30m boundary (J = the bar that just closed): {int(on_boundary.sum())} "
          f"({on_boundary.mean():.1%})")

    print("\n=== 3. what open air selects (IS, fixed, fills 06-10)")
    sel = dv & is_
    no_zone = (nz == 0)
    print(f"open-air trades {int((oa & sel).sum())}: no alive opposing 30m OB beyond the entry at all "
          f"{int((oa & sel & no_zone).sum())}, nearest OB >= 10R away {int((oa & sel & ~no_zone).sum())}")
    risk = np.where(T.dir == 1, T.sig_h - (T.sig_l - 0.1 * T.atr_sig), (T.sig_h + 0.1 * T.atr_sig) - T.sig_l)
    risk_atr = risk / T.atr_sig.to_numpy()
    print(f"planned candle_b10 risk (ATR), median: open air {np.median(risk_atr[oa & sel]):.2f} vs rest "
          f"{np.median(risk_atr[~oa & sel]):.2f}")
    v = T[sel].merge(O[O.stop_type == "candle_b10"][["trade_id", "mfe_eod", "rclose_eod"]], on="trade_id")
    e1 = np.where(v.mfe_eod >= 1, 1.0, v.rclose_eod)
    q = pd.qcut(risk_atr[sel], 5, labels=False)
    rows = []
    for k in range(5):
        a = (q == k) & oa[sel]
        b = (q == k) & ~oa[sel]
        rows.append((k + 1, f"{risk_atr[sel][q == k].min():.2f}-{risk_atr[sel][q == k].max():.2f}",
                     int(a.sum()), round(float(e1[a].mean()), 3) if a.any() else np.nan,
                     int(b.sum()), round(float(e1[b].mean()), 3)))
    print(pd.DataFrame(rows, columns=["risk quintile", "risk ATR", "n open air", "E[TP1] open air",
                                      "n rest", "E[TP1] rest"]).to_string(index=False))
    first_zone = zones.created_ts.min()
    print(f"first opposing-capable OB created {lon(first_zone)}; trades before it: "
          f"{int((T.sig_close <= first_zone).sum())}")

    print("\n=== 4. hand examples")
    pick = {
        "open air, long, BST, fill 06:00-06:15":
            np.flatnonzero(oa & (T.dir == 1).to_numpy() & (T.lon_min >= 360).to_numpy() & (T.lon_min < 375).to_numpy()
                           & (m["lon_off"][T.fill_k.to_numpy()] == 3600) & (T["mode"] == "fixed").to_numpy() & ~no_zone)[0],
        "nearest zone created exactly at the signal close, short":
            None,
    }
    for d, s, tc, i in zip(T.dir.to_numpy(), T.sig.to_numpy(), T.sig_close.to_numpy(), range(len(T))):
        if d != -1:
            continue
        z = zs[1]
        ok = (z.bottom.to_numpy() < b3["l"][s]) & (z.created_ts.to_numpy() == tc)
        if ok.any():
            pick["nearest zone created exactly at the signal close, short"] = i
            break
    for name, i in pick.items():
        t = T.iloc[i]
        d, s = int(t.dir), int(t.sig)
        entry = b3["h"][s] if d == 1 else b3["l"][s]
        risk_i = (entry - (b3["l"][s] - 0.1 * atr3[s])) if d == 1 else ((b3["h"][s] + 0.1 * atr3[s]) - entry)
        print(f"\n-- {name}: {t.trade_id} ({t['mode']}), signal bar {lon(t.sig_ts)} closes {lon(t.sig_close)}, "
              f"fill {lon(t.fill_ts)}")
        print(f"   planned entry {entry:.3f}, candle_b10 risk {risk_i:.3f}; stored room {fz.zone_ob_30_room_R.iloc[i]:.3f}")
        z = zs[-d].copy()
        z["alive"] = (z.created_ts <= t.sig_close) & (z.killed_ts > t.sig_close)
        z["beyond"] = (z.top > entry) if d == 1 else (z.bottom < entry)
        z["dist"] = np.maximum(z.bottom - entry, 0) if d == 1 else np.maximum(entry - z.top, 0)
        near = z[z.beyond & (z.created_ts <= t.fill_close + 3 * 3600)].sort_values("dist").head(4)
        for _, r in near.iterrows():
            kill = lon(r.killed_ts) if r.killed_ts < np.iinfo(np.int64).max else "never"
            state = "ALIVE at signal close" if r.alive else ("created later" if r.created_ts > t.sig_close else "killed before")
            print(f"   {'supply' if r.side == -1 else 'demand'} OB {r.bottom:.3f}-{r.top:.3f}: OB candle "
                  f"{lon(b30['ts'][int(r.bar_ob)])}, BOS bar closes {lon(r.created_ts)}, killed {kill}; "
                  f"dist {r.dist:.3f} = {r.dist / risk_i:.2f}R -> {state}")
    # levels: Monday session with a DO touch, and a DST-mismatch session (opens 22:00 London)
    sess_dow = pd.to_datetime(T.sess_ny, unit="D").dt.dayofweek.to_numpy()
    st = fl.lvl_ny_DO.astype(str).to_numpy()
    for name, msk in (("Monday session (opens Sunday evening), DO sweep, long",
                       (sess_dow == 0) & (st == "sweep") & (T.dir == 1).to_numpy()),
                      ("DST-mismatch session (opens 22:00 London), DO bounce, short",
                       (st == "bounce") & (T.dir == -1).to_numpy() & (pd.to_datetime(T.sess_ny, unit="D") == pd.Timestamp("2024-03-12")).to_numpy())):
        i = int(np.flatnonzero(msk)[0])
        t = T.iloc[i]
        s, a, d = int(t.sig), int(t.arm), int(t.dir)
        r0 = int(np.flatnonzero(m["sess_ny"] == m["sess_ny"][b3["i0"][s]])[0])
        f3 = int(np.searchsorted(b3["i0"], r0, "right") - 1)
        start = max(a - 20, f3 + 1)
        tol = 0.1 * atr3[s]
        print(f"\n-- levels, {name}: {t.trade_id}; session's first 1m bar {lon(m['ts'][r0])} "
              f"(raw UTC {pd.Timestamp(int(m['ts'][r0]), unit='s')}) open DO = {m['o'][r0]}; signal close "
              f"{b3['c'][s]:.3f}; tol 0.10*ATR = {tol:.3f}; window bars {lon(b3['ts'][start])} .. {lon(b3['ts'][s])}")
        lo_w = b3["l"][start:s + 1].min() if d == 1 else b3["h"][start:s + 1].max()
        cl_w = b3["c"][start:s + 1].min() if d == 1 else b3["c"][start:s + 1].max()
        print(f"   window {'lowest low' if d == 1 else 'highest high'} {lo_w:.3f}, {'lowest' if d == 1 else 'highest'} "
              f"close {cl_w:.3f} -> stored {st[i]}")
    # trend: a signal closing exactly on a 30m boundary
    i = int(np.flatnonzero(on_boundary & (ft.trend_30_slope_align.astype(str).to_numpy() == "with"))[0])
    t = T.iloc[i]
    J = J_sig[i]
    print(f"\n-- trend: {t.trade_id} signal closes {lon(t.sig_close)}; J = 30m bar {lon(b30['ts'][J])} "
          f"(closes {lon(close_ts[J])}); EMA21[J] {e21[J]:.4f}, EMA21[J-3] {e21[J - 3]:.4f} "
          f"(bar {lon(b30['ts'][J - 3])}), ATR14[J] {a30[J]:.4f} -> slope "
          f"{(e21[J] - e21[J - 3]) / a30[J]:.4f} (stored {ft.trend_30_slope_atr.iloc[i]:.4f}), dir {int(t.dir):+d} "
          f"-> {ft.trend_30_slope_align.iloc[i]}")


if __name__ == "__main__":
    main()
